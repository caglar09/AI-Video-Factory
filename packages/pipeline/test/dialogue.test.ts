import { readFile, writeFile } from "node:fs/promises";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DIALOGUE_LIMITS, formatText, isLocalizedError, msg } from "@ys/core";
import { BudgetExceededError, CostApprovalRequiredError, UnknownResultError, type ProviderAdapter } from "@ys/media-gateway";
import { wavFile } from "@ys/video/sfx";
import { approve, EpisodeRepo, editLine, editNarration, replanShots, setLang, setScriptNote, setSpeakerVoice, setVoice, changeVoice, voiceCopy, episodePrefixes, revoiceScene } from "../src/actions.ts";
import { briefedLines, dialogueScript, dialogueSeconds, dialogueStory, lineSpans, readDialogue, speakerAssets } from "../src/dialogue.ts";
import { decodePcm, JOIN, joinLines, levelLine, msOfSamples, pcmOfWav } from "../src/dialogue-audio.ts";
import { createNormalEpisode, dispatchEpisodeAction } from "../src/service.ts";
import { listLibraryCharacters, listVersions, loadVersion, readyVoices, setCharacterVoice, useVoice, voiceIdOf, type EpisodeState } from "../src/index.ts";
import { agentCalls, callsOf, media, onAgent, resetFakes } from "./pipeline-fakes.ts";
import { harness, makeState, ROOM_SVG, vshot, type Harness } from "./pipeline-harness.ts";

vi.mock("@ys/agents", async (orig) => (await import("./pipeline-fakes.ts")).mockAgents(await orig()));
vi.mock("@ys/video/render", async () => (await import("./pipeline-fakes.ts")).renderModule());
vi.mock("../src/media.ts", async (orig) => {
  const f = await import("./pipeline-fakes.ts");
  return {
    ...(await orig<object>()),
    probeDurationMs: (...a: any[]) => f.media.probe(...a),
    normalizeClip: (...a: any[]) => f.media.normalize(...a),
    detectSilences: (...a: any[]) => f.media.silences(...a),
  };
});
// ffmpeg yok: sahte TTS zaten birleştirme biçiminde WAV verir, "çözme" kopyadır.
vi.mock("@ys/video/tools", () => ({
  runMediaTool: vi.fn(async (_tool: string, args: string[]) => {
    const input = args[args.indexOf("-i") + 1]!;
    await writeFile(args.at(-1)!, await readFile(input));
    return { stdout: "", stderr: "" };
  }),
}));

/**
 * Diyaloglu video (adım 1): hazır replikler, konuşan başına ses, replik başına istek. Bütün çağrılar sahtedir.
 */

/** İskeletli, 400×800 tuvalli hazır çizim (her karakter için ayrı bayt). */
const drawing = (fill: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 800">${["leg-l", "leg-r", "body", "arm-l", "arm-r", "head"].map((id) => `<g id="${id}"><rect x="10" y="10" width="20" height="20" fill="${fill}"/></g>`).join("")}</svg>`;

const PROVIDER = { id: "tts:fake", capabilities: ["tts"], limits: {} } as unknown as ProviderAdapter;
const PICKY = { id: "tts:picky", capabilities: ["tts_timestamps"], limits: { requiresVoiceId: true } } as unknown as ProviderAdapter;
const VIDEO = { id: "vid:fake", capabilities: ["i2v"], limits: {} } as unknown as ProviderAdapter;
const PROVIDERS = [PROVIDER, PICKY, VIDEO];
const voice = (voiceId: string) => ({ providerId: "tts:fake", voiceId });

/** Metnin uzunluğuna göre ses veren sahte TTS: 0,3 sn konuşma, başında ve sonunda 0,2 sn sessizlik. */
function tone(text: string, amplitude: number): Uint8Array {
  const n = (ms: number) => Math.round((ms / 1000) * JOIN.rate);
  const out = new Int16Array(n(700 + text.length));
  for (let i = n(200); i < out.length - n(200); i++) out[i] = Math.round(Math.sin(i / 8) * amplitude);
  return wavFile(out, JOIN.rate);
}

function speak(h: Harness, words?: { text: string; startMs: number; endMs: number }[]) {
  h.gateway.plan.mockImplementation((req: { capability: string }) => (req.capability === "tts" ? [{ adapter: { id: "tts:fake" } }] : []));
  h.gateway.generate.mockImplementation(async (req, run) => {
    h.gateway.requests.push({ req, run });
    const key = `assets/tts/${req.voiceId}-${Buffer.from(req.text!).toString("hex").slice(0, 40)}.wav`;
    await h.store.put(key, tone(req.text!, req.voiceId === "quiet" ? 1500 : 12000));
    return { files: [{ key, mimeType: "audio/wav" }], providerId: "tts:fake", cacheHit: false, ...(words ? { words } : {}) };
  });
}

function agents() {
  onAgent("castingDirector", () => ({ characters: [], locations: [{ id: "l1", name: "Room", visualDescription: "a bright room", scenes: ["s1"] }] }));
  onAgent("assetGuess", () => ({ guess: "a room", confidence: 8 }));
  onAgent("assetGate", () => ({ recognizable: 9, fidelity: null, limbs: 9, floorReads: true, defects: [] }));
  onAgent("assetPlanner", () => ({ subject: "a bright room", moved: [], pose: "front", silhouette: "", parts: [], cues: [], avoid: [], referencesMatch: null, betterQuery: "" }));
  onAgent("vectorDesigner", () => ({ svg: ROOM_SVG, realHeight: 3, grounded: true, floorY: 700 }));
  onAgent("vectorDirector", (input: { cast: { characters: { id: string }[] } }) => ({
    shots: [{ startWord: 0, description: "they talk", ambience: "none", spec: vshot({ background: "l1", layers: input.cast.characters.map((c, i) => ({ asset: c.id, x: 700 + i * 500, depth: 0.3 })) }) }],
    newProps: [],
    newBackgrounds: [],
  }));
}

beforeEach(() => {
  resetFakes();
  agents();
});

/** Bankada iki karakter: Ada (varsayılan TR ve EN sesli) ve Bo (yalnız TR). */
async function bank(h: Harness) {
  const base = { description: "young host", pack: "office-comedy" };
  const ada = await h.pipeline.importBankCharacter({ ...base, name: "Ada", svg: drawing("#111111"), voices: { tr: voice("ada-tr"), en: voice("ada-en") } });
  const bo = await h.pipeline.importBankCharacter({ ...base, name: "Bo", svg: drawing("#222222"), voices: { tr: voice("quiet") } });
  agentCalls.length = 0;
  return { ada, bo, adaId: (await listLibraryCharacters(h.store)).find((c) => c.name === "Ada")!.id, boId: (await listLibraryCharacters(h.store)).find((c) => c.name === "Bo")!.id };
}

const LINES = [
  { speaker: "Ada", text: "Merhaba, C++ konuşalım.", note: "selam" },
  { speaker: "Bo", text: "Olur." },
  { speaker: "Ada", text: "Başlıyoruz." },
];

const deps = (h: Harness) => ({ store: h.store, repo: new EpisodeRepo(h.store), providers: PROVIDERS, startJob: async () => {} });

/** Servis yoluyla açılan diyalog bölümü. */
async function open(h: Harness, dialogue: unknown, body: Record<string, unknown> = {}) {
  const made = await createNormalEpisode(deps(h), { topic: "Deneme", lang: "tr", dialogue, qa: false, setDressing: false, ...body }, { startRun: false, autoApprove: true });
  return made.id;
}

async function produced(h: Harness, lines: unknown[] = LINES, speakers?: unknown[], elements?: unknown[]) {
  const { adaId, boId } = await bank(h);
  speak(h);
  const id = await open(h, { speakers: speakers ?? [{ character: adaId }, { character: boId }], lines, ...(elements ? { elements } : {}) });
  const state = await h.pipeline.run(id, { until: "timeline" });
  return { id, state, adaId, boId };
}

const texts = (h: Harness) => h.gateway.requests.map((r) => r.req.text);

describe("diyalog girdisi", () => {
  const read = (h: Harness, raw: unknown, lang = "tr") => readDialogue(raw, { store: h.store, lang, providers: PROVIDERS });

  it("ekran öğelerini aynen ve kararlı kimliklerle alır; sahne ve replik bağlarını doğrular", async () => {
    const h = harness();
    const raw = { speakers: [{ name: "A", voice: voice("a") }], scenes: [{ lines: [{ text: "bir" }] }, { lines: [{ text: "iki" }] }] };
    expect(await read(h, raw)).not.toHaveProperty("elements");
    expect((await read(h, { ...raw, elements: [] })).elements).toEqual([]);
    const elements = [
      { id: "ignored", text: "  Başlık\n ", kind: "card", speaker: "sp1", scene: "s2", line: "l2", note: " gizli " },
      { text: "Liste", kind: "list", items: [" bir ", "iki"] },
      { text: "Şerit", kind: "strip", line: "l1" },
      { text: "Etiket", kind: "label" },
      { text: "Serbest" },
    ];
    const result = await read(h, { ...raw, elements });
    expect(result.elements).toEqual(elements.map((e, i) => ({ ...e, id: `e${i + 1}` })));
    expect(dialogueScript(result).scenes.map((s) => s.narration)).toEqual(["bir", "iki"]);
    const atLimit = { text: "x".repeat(DIALOGUE_LIMITS.elementTextMax), items: Array(DIALOGUE_LIMITS.elementItems).fill("a") };
    expect((await read(h, { ...raw, elements: Array(DIALOGUE_LIMITS.elements).fill(atLimit) })).elements).toHaveLength(DIALOGUE_LIMITS.elements);
  });

  it("öğe sahibi replik gibi ad veya kimlikle seçilir ve kimlik saklanır", async () => {
    const h = harness();
    const name = "A very long speaker name indeed";
    const raw = { speakers: [{ id: "p1", name, voice: voice("a") }, { id: "p2", name: "Diğer", voice: voice("b") }], lines: [{ speaker: name, text: "bir" }], elements: [{ text: "x", speaker: `  ${name.toUpperCase()}  ` }, { text: "y", speaker: "p2" }] };
    const result = await read(h, raw);
    expect(result.elements?.map((e) => e.speaker)).toEqual(["p1", "p2"]);
  });

  it("bozuk ekran öğelerini ve bilinmeyen bağları yerelleştirilmiş hatayla reddeder", async () => {
    const h = harness();
    const raw = { speakers: [{ name: "A", voice: voice("a") }], scenes: [{ lines: [{ text: "bir" }] }, { lines: [{ text: "iki" }] }] };
    const valid = { text: "x" };
    const cases: [unknown, string, string, string, boolean][] = [
      [null, "err.dialogue.elementsList", "liste", "list", false],
      [{}, "err.dialogue.elementsList", "liste", "list", false],
      [Array(DIALOGUE_LIMITS.elements + 1).fill(valid), "err.dialogue.elementsCount", "100", "100", false],
      [null, "err.dialogue.elementRow", "nesne", "object", true],
      [[], "err.dialogue.elementRow", "nesne", "object", true],
      [{}, "err.dialogue.elementText", "metni", "text", true],
      [{ text: "  " }, "err.dialogue.elementText", "metni", "text", true],
      [{ text: 1 }, "err.dialogue.elementText", "metni", "text", true],
      [{ text: "x".repeat(DIALOGUE_LIMITS.elementTextMax + 1) }, "err.dialogue.elementText", "1000", "1000", true],
      [{ ...valid, kind: "bad" }, "err.dialogue.elementKind", "türü", "kind", true],
      ...["x", [], [" "], ["x".repeat(DIALOGUE_LIMITS.elementTextMax + 1)], Array(DIALOGUE_LIMITS.elementItems + 1).fill("x")].map((items): [unknown, string, string, string, boolean] => [{ ...valid, items }, "err.dialogue.elementItems", "listesi", "list items", true]),
      ...[null, "x".repeat(DIALOGUE_LIMITS.noteMax + 1)].map((note): [unknown, string, string, string, boolean] => [{ ...valid, note }, "err.dialogue.elementNote", "notu", "note", true]),
      ...["Bilinmeyen", "sp9", "", 5, "x".repeat(DIALOGUE_LIMITS.nameMax + 1)].map((speaker): [unknown, string, string, string, boolean] => [{ ...valid, speaker }, "err.dialogue.elementSpeaker", "konuşanı", "speaker", true]),
      ...["s9", 2].map((scene): [unknown, string, string, string, boolean] => [{ ...valid, scene }, "err.dialogue.elementScene", "sahnesi", "scene", true]),
      ...[{ line: "l9" }, { line: 4 }, { scene: "s1", line: "l2" }].map((ref): [unknown, string, string, string, boolean] => [{ ...valid, ...ref }, "err.dialogue.elementLine", "repliği", "line", true]),
    ];
    for (const [value, key, tr, en, isRow] of cases) {
      const elements = isRow ? [valid, value] : value;
      const error = await read(h, { ...raw, elements }).then(() => undefined, (e: unknown) => e);
      expect(isLocalizedError(error)).toBe(true);
      const detail = (error as { text: ReturnType<typeof msg> }).text;
      expect(detail.key).toBe(key);
      expect(formatText("tr", detail)).toContain(tr);
      expect(formatText("en", detail)).toContain(en);
      if (isRow) {
        expect(formatText("tr", detail)).toContain("2.");
        expect(formatText("en", detail)).toContain("element 2");
      }
    }
  });

  it("konuşanın sesi istekten, yoksa karakterin videonun dilindeki varsayılanından gelir; kimlik başı yeter", async () => {
    const h = harness();
    const { adaId, boId } = await bank(h);
    const d = await read(h, { speakers: [{ character: adaId.slice(0, 8) }, { id: "narr", name: "Anlatıcı", voice: { providerId: "tts:fake" } }, { character: boId, name: "Bobo", voice: voice("x") }], lines: [{ speaker: "narr", text: " Bir. " }, { speaker: "bobo", text: "İki." }] });
    expect(d.speakers).toEqual([
      { id: "sp1", name: "Ada", characterId: adaId, voice: voice("ada-tr") },
      { id: "narr", name: "Anlatıcı", voice: { providerId: "tts:fake" } },
      { id: "sp3", name: "Bobo", characterId: boId, voice: voice("x") },
    ]);
    expect(d.scenes).toEqual([{ lines: [{ speaker: "narr", text: "Bir." }, { speaker: "sp3", text: "İki." }] }]);
    expect((await read(h, { speakers: [{ character: adaId }], lines: [{ text: "Hi." }] }, "en-GB")).speakers[0]!.voice).toEqual(voice("ada-en"));
  });

  it("tek konuşanda replik konuşan adı istemez; sahneler yeriyle verilebilir", async () => {
    const h = harness();
    const { adaId } = await bank(h);
    const d = await read(h, { speakers: [{ character: adaId }], scenes: [{ location: "bahçe", lines: [{ text: "Bir.", note: "not" }] }, { lines: [{ speaker: "sp1", text: "İki." }] }] });
    expect(d.scenes).toEqual([
      { location: "bahçe", lines: [{ speaker: "sp1", text: "Bir.", note: "not" }] },
      { lines: [{ speaker: "sp1", text: "İki." }] },
    ]);
  });

  it("yanlış girdi düz bir hatayla reddedilir", async () => {
    const h = harness();
    const { adaId, boId } = await bank(h);
    const ada = { character: adaId };
    const line = { speaker: "Ada", text: "x" };
    const one = (patch: object) => ({ speakers: [ada], lines: [line], ...patch });
    for (const [raw, what] of [
      [null, "dialogue"],
      [[], "dialogue"],
      [{ speakers: "x" }, "1–4"],
      [{ speakers: [] }, "1–4"],
      [{ speakers: Array(DIALOGUE_LIMITS.speakers + 1).fill(ada) }, "1–4"],
      [one({ speakers: [null] }), "speaker"],
      [one({ speakers: [{ ...ada, id: "a b" }] }), "speaker.id"],
      [one({ speakers: [{ ...ada, id: 5 }] }), "speaker.id"],
      [one({ speakers: [{ character: "yok12345" }] }), "yok12345"],
      [one({ speakers: [{ character: adaId.slice(0, 3) }] }), adaId.slice(0, 3)],
      [one({ speakers: [{ voice: voice("a") }] }), "speaker.name"],
      [one({ speakers: [{ ...ada, name: "x".repeat(61) }] }), "speaker.name"],
      [one({ speakers: [ada, { name: "ada", voice: voice("a") }] }), "ada"],
      [one({ speakers: [ada, { id: "sp1", name: "B", voice: voice("a") }] }), "B"],
      [one({ speakers: [ada, { ...ada, name: "B" }] }), "Ada"],
      [one({ speakers: [{ name: "N" }] }), "N"],
      [one({ speakers: [{ ...ada, voice: "x" }] }), "speaker.voice"],
      [one({ speakers: [{ ...ada, voice: { providerId: "yok" } }] }), "yok"],
      [one({ speakers: [{ ...ada, voice: { providerId: "tts:picky" } }] }), "tts:picky"],
      [{ speakers: [ada] }, "200"],
      [{ speakers: [ada], scenes: [] }, "200"],
      [{ speakers: [ada], scenes: Array(DIALOGUE_LIMITS.scenes + 1).fill({ lines: [line] }) }, "200"],
      [{ speakers: [ada], scenes: [{ lines: [] }] }, "200"],
      [{ speakers: [ada], scenes: [{ lines: "x" }] }, "200"],
      [{ speakers: [ada], lines: Array(DIALOGUE_LIMITS.lines + 1).fill(line) }, "200"],
      [one({ lines: [{ speaker: "Cem", text: "x" }] }), "Cem"],
      [{ speakers: [ada, { character: boId }], lines: [{ text: "x" }] }, "?"],
      [one({ lines: [{ speaker: "Ada" }] }), "line.text"],
      [one({ lines: [{ speaker: "Ada", text: "x".repeat(DIALOGUE_LIMITS.textMax + 1) }] }), "line.text"],
    ] as const) {
      const got = await read(h, raw).then(() => "kabul edildi", (e: Error) => e.message);
      expect(got, JSON.stringify(raw)?.slice(0, 160)).toContain(what);
    }
  });

  it("dilde varsayılanı olmayan karakter için başka ses seçilmez", async () => {
    const h = harness();
    const { boId } = await bank(h);
    await expect(read(h, { speakers: [{ character: boId }], lines: [{ text: "Hi." }] }, "en")).rejects.toThrow(/Bo.*en/);
    await setCharacterVoice(h.store, boId, "en", voice("bo-en"));
    expect((await read(h, { speakers: [{ character: boId }], lines: [{ text: "Hi." }] }, "en")).speakers[0]!.voice).toEqual(voice("bo-en"));
    await setCharacterVoice(h.store, boId, "en", undefined);
    await setCharacterVoice(h.store, boId, "tr", undefined);
    await setCharacterVoice(h.store, boId, "en", voice("bo-en"));
    await setCharacterVoice(h.store, boId, "en", undefined);
    expect((await listLibraryCharacters(h.store)).find((c) => c.id === boId)!.voices).toBeUndefined();
    await expect(setCharacterVoice(h.store, "yok", "en", undefined)).rejects.toThrow("yok");
    await expect(setCharacterVoice(h.store, boId, "İngilizce", voice("x"))).rejects.toThrow("lang");
  });

  it("süre, senaryo, hikâye ve konuşanların ekrandaki karşılığı girdiden kurulur", () => {
    const input = {
      speakers: [{ id: "a", name: "Ada", characterId: "k1", voice: voice("a") }, { id: "n", name: "Anlatıcı", voice: voice("n") }],
      scenes: [{ location: "bahçe", lines: [{ speaker: "a", text: "bir iki üç" }, { speaker: "n", text: "dört", note: "gizli" }] }, { lines: [{ speaker: "a", text: "beş" }] }],
    };
    expect(dialogueSeconds(input)).toBe(5);
    expect(dialogueSeconds({ speakers: input.speakers, scenes: [{ lines: Array(200).fill({ speaker: "a", text: "a ".repeat(200) }) }] })).toBe(1800);
    const script = dialogueScript(input);
    expect(script.scenes.map((s) => [s.id, s.beatId, s.narration, s.location, s.lines!.map((l) => l.id)])).toEqual([
      ["s1", "b1", "bir iki üç dört", "bahçe", ["l1", "l2"]],
      ["s2", "b2", "beş", "", ["l3"]],
    ]);
    expect(dialogueStory("Konu", script)).toMatchObject({ title: "Konu", hook: "bir iki üç dört", beats: [{ id: "b1" }, { id: "b2" }] });
    const state = { input: { dialogue: input }, cast: { characters: [{ id: "c1", reuse: "k1" }] } } as never;
    expect(speakerAssets(state)).toEqual({ a: "c1", n: "speaker:n" });
    expect(speakerAssets({ input: {} as never, cast: undefined })).toEqual({});
    const lines = script.scenes[0]!.lines!;
    expect(lineSpans(state, lines)).toEqual([{ from: 0, to: 2, name: "Ada", asset: "c1" }, { from: 3, to: 3, name: "Anlatıcı" }]);
    expect(briefedLines(state, lines)).toEqual([{ speaker: "Ada", text: "bir iki üç" }, { speaker: "Anlatıcı", text: "dört" }]);
    expect(briefedLines({ input: {} as never }, lines)[0]!.speaker).toBe("a");
  });
});

it("ilk plan ve kullanıcı yeniden planı eksik konuşanları ve geçersiz yerleşimi düzeltir", async () => {
  const h = harness();
  const { id, state } = await produced(h);
  expect(state.shots![0]!.vector!.dialogueLayout).toBe("split");
  expect(state.shots![0]!.characterIds).toHaveLength(2);
  const repo = new EpisodeRepo(h.store);
  await repo.update(id, (s) => replanShots(s, [s.shots![0]!.id], "Yerleşimi yenile"));
  onAgent("vectorDirector", () => ({ shots: [{ startWord: 0, description: "talk", ambience: "none", spec: vshot({ layers: [], dialogueLayout: "full_element" }) }], newProps: [], newBackgrounds: [] }));
  const after = await h.pipeline.run(id, { only: "keyframes" });
  expect(after.shots![0]!.vector!.dialogueLayout).toBe("split");
  expect(after.shots![0]!.characterIds).toEqual(state.shots![0]!.characterIds);
});

it("yönetmenin öğeli yerleşimi yalnız bağlı replikte kullanılabilir", async () => {
  const h = harness();
  onAgent("vectorDirector", (input: { cast: { characters: { id: string }[] } }) => ({
    shots: [{ startWord: 0, description: "talk", ambience: "none", spec: vshot({ layers: input.cast.characters.map((c) => ({ asset: c.id, x: 900 })), dialogueLayout: "card_speaker" }) }],
    newProps: [], newBackgrounds: [],
  }));
  const { state } = await produced(h, [{ speaker: "Ada", text: "Merhaba." }], undefined, [{ text: "öğe", scene: "s1", line: "l1" }]);
  expect(state.shots![0]!.vector!.dialogueLayout).toBe("card_speaker");
  expect(state.shots![0]!.characterIds).toHaveLength(1);
  expect((callsOf("vectorDirector")[0]!.args[0] as { elements: unknown }).elements).toEqual([{ id: "e1", text: "öğe", from: 0, to: 0 }]);
});

it("maddesiz ekran metni denetçiye tek satır olarak verilir", async () => {
  const h = harness();
  const { adaId } = await bank(h);
  speak(h);
  const id = await open(h, { speakers: [{ character: adaId }], lines: [{ speaker: "Ada", text: "Merhaba nasılsın bugün." }], elements: [{ text: "kısa not" }] }, { qa: true });
  await h.pipeline.run(id, { until: "timeline" });
  const [frames] = callsOf("storyCritic").at(-1)!.args as [{ shown?: string[] }[]];
  expect(frames.flatMap((f) => f.shown ?? [])).toContain(JSON.stringify("kısa not"));
});

it("taslak denetçileri karedeki yapımcı metnini kasıtlı bilir; okunmayacak kadar küçülen öğe bildirilir", async () => {
  const h = harness();
  const { adaId } = await bank(h);
  speak(h);
  const long = "uzun bir açıklama ".repeat(50).trim();
  const items = Array.from({ length: 12 }, (_, i) => `madde ${i + 1}`);
  const id = await open(h, { speakers: [{ character: adaId }], lines: [{ speaker: "Ada", text: "Merhaba nasılsın bugün." }], elements: [{ text: long, items }] }, { qa: true });
  const state = await h.pipeline.run(id, { until: "timeline" });
  const [asked] = callsOf("sceneCritic")[0]!.args as [{ intent: string }[]];
  const shown = JSON.stringify([long, ...items].join(" · "));
  expect(asked[0]!.intent).toContain("On-screen element drawn by code on purpose");
  expect(asked[0]!.intent).toContain(shown);
  const [frames] = callsOf("storyCritic")[0]!.args as [{ shown?: string[] }[]];
  expect(frames[0]!.shown).toEqual([shown]);
  expect(JSON.stringify(state.activity)).toContain("log.lint.smallElements");
});

describe("replik seslerini birleştirme", () => {
  const block = (ms: number, amplitude: number) => new Int16Array(Math.round((ms / 1000) * JOIN.rate)).map((_, i) => Math.round(Math.sin(i / 8) * amplitude));
  const pad = (lead: number, body: Int16Array, tail: number) => {
    const out = new Int16Array(Math.round((lead / 1000) * JOIN.rate) + body.length + Math.round((tail / 1000) * JOIN.rate));
    out.set(body, Math.round((lead / 1000) * JOIN.rate));
    return out;
  };
  const rms = (s: Int16Array) => 20 * Math.log10(Math.sqrt(s.reduce((n, v) => n + (v / 32768) ** 2, 0) / s.length));

  it("farklı düzeydeki replikler aynı düzeye gelir, baş ve son sessizlik kırpılır", () => {
    const quiet = levelLine(pad(500, block(1000, 1500), 500));
    const loud = levelLine(pad(500, block(1000, 20000), 500));
    expect(quiet.trimmedMs).toBe(440);
    expect(msOfSamples(quiet.samples.length)).toBeCloseTo(1180, -1);
    expect(Math.abs(rms(quiet.samples) - rms(loud.samples))).toBeLessThan(0.5);
    expect(quiet.gainDb).toBeGreaterThan(0);
    expect(loud.gainDb).toBeLessThan(0);
  });

  it("kazanç sınırlıdır; tepe aşılmaz; sessiz dosya olduğu gibi kalır", () => {
    expect(levelLine(block(100, 300)).gainDb).toBe(JOIN.maxGainDb);
    const spiky = block(1000, 1000);
    spiky[10] = 32767;
    expect(levelLine(spiky).gainDb).toBeCloseTo(JOIN.peakDb, 1);
    const silent = new Int16Array(100);
    expect(levelLine(silent)).toEqual({ samples: silent, trimmedMs: 0, gainDb: 0 });
  });

  it("araya duraklama koyar ve başlangıçları verir; boş liste boş sestir", () => {
    const joined = joinLines([block(100, 100), block(200, 100)]);
    expect(joined.offsetsMs).toEqual([0, 100 + JOIN.gapMs]);
    expect(joined.durationMs).toBe(300 + JOIN.gapMs);
    expect(pcmOfWav(joined.wav).length).toBe(Math.round((joined.durationMs / 1000) * JOIN.rate));
    expect(joinLines([]).durationMs).toBe(0);
  });

  it("WAV'da öbür bloklar atlanır, data yoksa hata verir", async () => {
    const wav = wavFile(Int16Array.from([1, -2, 3]), JOIN.rate);
    const withList = new Uint8Array(wav.length + 10);
    withList.set(wav.subarray(0, 36));
    withList.set(new TextEncoder().encode("LIST"), 36);
    new DataView(withList.buffer).setUint32(40, 1, true);
    withList.set(wav.subarray(36), 46);
    expect([...pcmOfWav(withList)]).toEqual([1, -2, 3]);
    expect([...(await decodePcm(wav, "wav"))]).toEqual([1, -2, 3]);
    expect(() => pcmOfWav(wav.subarray(0, 30))).toThrow("wav");
  });
});

describe("diyaloglu bölüm üretimi", () => {
  it("replikler kelimesi kelimesine senaryo olur; her replik konuşanın sesiyle istenir; zamanlar konuşanı taşır", async () => {
    const h = harness();
    const { state, id } = await produced(h);
    expect(state.input).toMatchObject({ motionMode: "vector", look: "drawing", stylePack: "office-comedy" });
    expect(state.input.voiceId).toBeUndefined();
    expect(state.script!.scenes[0]!.narration).toBe("Merhaba, C++ konuşalım. Olur. Başlıyoruz.");
    for (const name of ["storyArchitect", "screenwriter", "scriptDoctor"] as const) expect(callsOf(name)).toEqual([]);
    expect(state.story!.title).toBe("Deneme");
    expect(h.gateway.requests.map((r) => [r.req.voiceId, r.req.text, r.run.refId])).toEqual([
      ["ada-tr", "Merhaba, si pılas pılas konuşalım.", "s1-l1"],
      ["quiet", "Olur.", "s1-l2"],
      ["ada-tr", "Başlıyoruz.", "s1-l3"],
    ]);
    const scene = state.voice!.s1!;
    expect(scene.lines).toEqual([
      { id: "l1", speaker: "sp1", text: "Merhaba, C++ konuşalım.", spoken: "Merhaba, si pılas pılas konuşalım.", voice: voice("ada-tr") },
      { id: "l2", speaker: "sp2", text: "Olur.", voice: voice("quiet") },
      { id: "l3", speaker: "sp1", text: "Başlıyoruz.", voice: voice("ada-tr") },
    ]);
    expect(scene).toMatchObject({ text: state.script!.scenes[0]!.narration, estimatedTiming: true, spoken: "Merhaba, si pılas pılas konuşalım. Olur. Başlıyoruz." });
    expect(scene.key).toMatch(new RegExp(`^assets/voice/${id}/[0-9a-f]{32}\\.wav$`));
    expect(episodePrefixes(id)).toContain(`assets/voice/${id}/`);
    expect(scene.words.map((w) => [w.text, w.speaker])).toEqual([["Merhaba,", "sp1"], ["C++", "sp1"], ["konuşalım.", "sp1"], ["Olur.", "sp2"], ["Başlıyoruz.", "sp1"]]);
    expect(scene.words.every((w, i) => i === 0 || w.startMs >= scene.words[i - 1]!.startMs)).toBe(true);
    // Zaman çizelgesinde konuşan ekrandaki varlıktır; açıklama videoya girmez.
    const speakers = [...new Set(state.timeline!.speech!.map((w) => w.speaker))];
    expect(speakers).toEqual(state.cast!.characters.map((c) => c.id));
    expect(JSON.stringify(state.timeline)).not.toContain("selam");
    // Yönetmen replik aralıklarını konuşanla görür.
    expect((callsOf("vectorDirector")[0]!.args[0] as { lines: unknown }).lines).toEqual([
      { from: 0, to: 2, name: "Ada", asset: "c1" },
      { from: 3, to: 3, name: "Bo", asset: "c2" },
      { from: 4, to: 4, name: "Ada", asset: "c1" },
    ]);
    // Aynı girdilerle yeniden seslendirme istek yapmaz.
    await h.pipeline.run(id, { only: "voice" });
    expect(h.gateway.requests).toHaveLength(3);
    expect(voiceIdOf(state)).toBe(JSON.stringify(["dialogue", [["sp1", "tts:fake", "ada-tr"], ["sp2", "tts:fake", "quiet"]]]));
  });

  it("tek konuşan: aynı akış, sağlayıcı zamanlamasıyla", async () => {
    const h = harness();
    const { adaId } = await bank(h);
    speak(h, [{ text: "Tek.", startMs: 250, endMs: 450 }]);
    const id = await open(h, { speakers: [{ character: adaId }], lines: [{ text: "Tek." }] });
    const state = await h.pipeline.run(id, { until: "timeline" });
    expect(state.voice!.s1!.estimatedTiming).toBe(false);
    expect(state.voice!.s1!.words).toEqual([{ text: "Tek.", startMs: expect.any(Number), endMs: expect.any(Number), speaker: "sp1" }]);
    expect(state.timeline!.speech!.every((w) => w.speaker === "c1")).toBe(true);
    expect(media.silences).not.toHaveBeenCalled();
  });

  it("görünmeyen anlatıcı ekranda kimseyi konuşturmaz", async () => {
    const h = harness();
    const { adaId } = await bank(h);
    speak(h);
    const id = await open(h, { speakers: [{ character: adaId }, { id: "narr", name: "Anlatıcı", voice: voice("n") }], lines: [{ speaker: "narr", text: "Bir gün." }, { speaker: "Ada", text: "Merhaba." }] });
    const state = await h.pipeline.run(id, { until: "timeline" });
    expect([...new Set(state.timeline!.speech!.map((w) => w.speaker))]).toEqual(["speaker:narr", "c1"]);
  });

  it("karakterin sonradan değişen sesi açık bölümü etkilemez", async () => {
    const h = harness();
    const { id, adaId } = await produced(h);
    await setCharacterVoice(h.store, adaId, "tr", voice("yeni"));
    expect((await h.load(id)).input.dialogue!.speakers[0]!.voice).toEqual(voice("ada-tr"));
  });

  it("replik değişince yalnız o replik yeniden istenir (öbürleri aynı istektir); açıklama sesi bozmaz", async () => {
    const h = harness();
    const { id } = await produced(h);
    const repo = new EpisodeRepo(h.store);
    await repo.update(id, (s) => { s.approvals = {}; editLine(s, "s1", "l2", { note: "yeni not" }); });
    expect((await h.load(id)).voice!.s1).toBeDefined();
    await repo.update(id, (s) => { editLine(s, "s1", "l2", { note: "" }); editLine(s, "s1", "l2", { text: "Olur.", speaker: "sp2" }); });
    expect((await h.load(id)).script!.scenes[0]!.lines![1]).toEqual({ id: "l2", speaker: "sp2", text: "Olur." });
    await repo.update(id, (s) => editLine(s, "s1", "l2", { text: "Tabii olur.", before: "Olur." }));
    const edited = await h.load(id);
    expect([edited.voice!.s1, edited.timeline, edited.done.voice]).toEqual([undefined, undefined, undefined]);
    expect(edited.script!.scenes[0]!.narration).toBe("Merhaba, C++ konuşalım. Tabii olur. Başlıyoruz.");
    const before = h.gateway.requests.length;
    const state = await h.pipeline.run(id, { until: "timeline" });
    // Aynı istekler ağ geçidi önbelleğinden gelir (burada sahte geçit): metni, sesi ve kaydı değişmeyenlerin isteği birebir aynı.
    const asked = h.gateway.requests.slice(before).map((r) => r.req);
    expect(asked[0]).toEqual(h.gateway.requests[0]!.req);
    expect(asked[1]!.text).toBe("Tabii olur.");
    expect(state.voice!.s1!.lines![1]!.text).toBe("Tabii olur.");
    // Senaryo aşaması yeniden çalışınca elle düzeltme durur.
    await h.pipeline.run(id, { only: "script" });
    expect((await h.load(id)).script!.scenes[0]!.lines![1]!.text).toBe("Tabii olur.");
    await h.pipeline.run(id, { only: "story" });
    expect((await h.load(id)).story!.hook).toContain("Tabii olur.");
  });

  it("yanlış replik düzenlemesi reddedilir", async () => {
    const h = harness();
    const { id } = await produced(h);
    const state = await h.load(id);
    state.approvals = { script: "t" };
    expect(() => editLine(state, "s1", "l1", { text: "x" })).toThrow();
    state.approvals = {};
    expect(() => editLine(state, "yok", "l1", {})).toThrow("l1");
    expect(() => editLine(state, "s1", "l9", {})).toThrow("l9");
    expect(() => editLine(state, "s1", "l1", { text: " " })).toThrow();
    expect(() => editLine(state, "s1", "l1", { text: 4 })).toThrow();
    expect(() => editLine(state, "s1", "l1", { note: "x".repeat(DIALOGUE_LIMITS.noteMax + 1) })).toThrow();
    expect(() => editLine(state, "s1", "l1", { speaker: "sp9" })).toThrow("sp9");
    expect(() => editLine(state, "s1", "l1", { text: "x", before: "eski" })).toThrow("bu arada değişti");
    editLine(state, "s1", "l1", { speaker: "sp2" });
    expect(state.script!.scenes[0]!.lines![0]).toMatchObject({ speaker: "sp2", text: LINES[0]!.text });
    expect(() => editNarration(state, "s1", "x")).toThrow("replik");
    expect(() => setLang(state, "en")).toThrow();
    expect(() => setScriptNote(state, "kısalt")).toThrow();
    expect(() => changeVoice(state, "x")).toThrow();
    expect(() => setVoice(state, { providerId: "tts:fake" })).toThrow();
  });

  it("bir konuşanın sesi değişince yalnız onun replikleri başka istek olur; sürümlerden eski sese dönülür", async () => {
    const h = harness();
    const { id } = await produced(h);
    const repo = new EpisodeRepo(h.store);
    const first = await h.load(id);
    await repo.update(id, (s) => setSpeakerVoice(s, "sp2", voice("baska")));
    const before = h.gateway.requests.length;
    const second = await h.pipeline.run(id, { until: "timeline" });
    const asked = h.gateway.requests.slice(before).map((r) => [r.req.text, r.req.voiceId]);
    expect(asked).toEqual([["Merhaba, si pılas pılas konuşalım.", "ada-tr"], ["Olur.", "baska"], ["Başlıyoruz.", "ada-tr"]]);
    expect(second.voice!.s1!.lines![1]!.voice).toEqual(voice("baska"));

    const ready = await readyVoices(h.store, second);
    expect(ready.map((v) => [v.current, v.speakers?.map((s) => s.voiceId)])).toEqual([[true, ["ada-tr", "baska"]], [false, ["ada-tr", "quiet"]]]);
    const generated = h.gateway.requests.length;
    const back = await useVoice({ store: h.store }, id, ready[1]!.version);
    expect(h.gateway.requests).toHaveLength(generated);
    expect(back.input.dialogue!.speakers[1]!.voice).toEqual(voice("quiet"));
    expect(back.voice).toEqual(first.voice);
    expect((await listVersions(h.store, back)).versions.length).toBeGreaterThan(2);

    // Metni sonradan değişen replik eski sesleri eskitir.
    await repo.update(id, (s) => { s.approvals = {}; editLine(s, "s1", "l3", { text: "Hadi." }); });
    expect((await readyVoices(h.store, await h.load(id))).every((v) => v.stale === "text")).toBe(true);
  });

  it("ekran öğeleri bölümde, düzenlemede, ses kopyasında ve sürümde kalır; ses girdisine girmez", async () => {
    const h = harness();
    const { id, state } = await produced(h, LINES, undefined, [{ text: " Görsel metin ", kind: "card", speaker: "sp1", scene: "s1", line: "l1", note: "gizli not" }]);
    const elements = state.input.dialogue!.elements;
    expect(elements).toEqual([{ id: "e1", text: " Görsel metin ", kind: "card", speaker: "sp1", scene: "s1", line: "l1", note: "gizli not" }]);
    expect(state.script!.scenes[0]!.narration).not.toContain("Görsel metin");
    expect(JSON.stringify(h.gateway.requests)).not.toContain("Görsel metin");
    expect(JSON.stringify(h.gateway.requests)).not.toContain("gizli not");
    const identity = voiceIdOf(state);
    const without = structuredClone(state);
    delete without.input.dialogue!.elements;
    expect(voiceIdOf(without)).toBe(identity);
    state.approvals = {};
    editLine(state, "s1", "l1", { note: "değişti" });
    expect(state.input.dialogue!.elements).toEqual(elements);
    expect(voiceCopy(state, voice("copy"), "sp2").input.dialogue!.elements).toEqual(elements);
    editLine(state, "s1", "l1", { text: "Yeni söz" });
    expect(state.input.dialogue!.elements).toEqual(elements);
    const repo = new EpisodeRepo(h.store);
    await repo.update(id, (s) => setSpeakerVoice(s, "sp2", voice("başka")));
    const second = await h.pipeline.run(id, { until: "timeline" });
    expect(second.input.dialogue!.elements).toEqual(elements);
    const versions = await listVersions(h.store, second);
    const old = versions.versions.find((v) => !v.current)!;
    expect((await loadVersion(h.store, second, old.n)).input.dialogue!.elements).toEqual(elements);
    const ready = await readyVoices(h.store, second);
    const back = await useVoice({ store: h.store }, id, ready[1]!.version);
    expect(back.input.dialogue!.elements).toEqual(elements);
  });

  it("aynı ses yeniden verilirse ya da konuşan yoksa değişiklik olmaz", async () => {
    const h = harness();
    const { id } = await produced(h);
    const state = await h.load(id);
    setSpeakerVoice(state, "sp1", voice("ada-tr"));
    expect(state.voice!.s1).toBeDefined();
    expect(() => setSpeakerVoice(state, "sp9", voice("a"))).toThrow("sp9");
    expect(() => setSpeakerVoice(state, undefined, voice("a"))).toThrow();
    expect(() => setSpeakerVoice(state, "sp1", {})).toThrow();
    expect(() => setSpeakerVoice(makeState(), "sp1", voice("a"))).toThrow();
    // Konuşanın sesi silinen diyalogda sahne yeniden okunur, kopyada yalnız o konuşan değişir.
    const copy = voiceCopy(state, voice("kopya"), "sp2");
    expect(copy.input.dialogue!.speakers.map((s) => s.voice.voiceId)).toEqual(["ada-tr", "kopya"]);
    expect(state.input.dialogue!.speakers[1]!.voice.voiceId).toBe("quiet");
    revoiceScene(state, "s1");
    expect(state.voice!.s1).toBeUndefined();
  });

  it("replik başka konuşana verilirse eski sürümün sesi oturmaz; ses adı olmayan konuşan da sürümde görünür", async () => {
    const h = harness();
    const { id } = await produced(h);
    const repo = new EpisodeRepo(h.store);
    await repo.update(id, (s) => setSpeakerVoice(s, "sp2", { providerId: "tts:fake" }));
    const second = await h.pipeline.run(id, { until: "timeline" });
    const ready = await readyVoices(h.store, second);
    expect(ready[0]!.speakers![1]).toEqual({ speaker: "sp2", providerId: "tts:fake" });
    // Sonradan eklenen konuşanın (o sürümde yoktu) sesi eski sürüme dönünce durur.
    await repo.update(id, (s) => { s.input.dialogue!.speakers.push({ id: "sp3", name: "Cem", voice: voice("c") }); });
    const back = await useVoice({ store: h.store }, id, ready[1]!.version);
    expect(back.input.dialogue!.speakers.map((s) => s.voice.voiceId)).toEqual(["ada-tr", "quiet", "c"]);
    await repo.update(id, (s) => { s.approvals = {}; editLine(s, "s1", "l2", { speaker: "sp1" }); });
    expect((await readyVoices(h.store, await h.load(id))).every((v) => v.stale === "text")).toBe(true);
  });

  it("yeniden seslendirmede tohum değişir; sesi elle değişen sahne yeniden okunur; bilinmeyen ses türü de okunur", async () => {
    const h = harness();
    const { id } = await produced(h);
    const repo = new EpisodeRepo(h.store);
    await repo.update(id, (s) => { s.voiceRedraws = { s1: 1 }; s.input.dialogue!.speakers[1]!.voice = voice("z"); delete s.done.voice; });
    h.gateway.plan.mockImplementation(() => [{ adapter: { id: "tts:fake" } }]);
    const generate = h.gateway.generate.getMockImplementation()!;
    h.gateway.generate.mockImplementation(async (req, run) => {
      const res = await generate(req, run);
      return { ...res, files: [{ key: res.files[0]!.key, mimeType: "audio/x-odd" }] };
    });
    const before = h.gateway.requests.length;
    const state = await h.pipeline.run(id, { only: "voice" });
    expect(h.gateway.requests.slice(before).map((r) => [r.req.capability, r.req.seed])).toEqual(Array(3).fill(["tts_timestamps", 1]));
    expect(state.voice!.s1!.lines![1]!.voice).toEqual(voice("z"));
  });

  it("elle seçilmiş yazı tipi hikâye yeniden kurulunca korunur", async () => {
    const h = harness();
    const { id } = await produced(h);
    const fonts = { heading: { family: "Inter" } } as never;
    await new EpisodeRepo(h.store).update(id, (s) => { s.fonts = fonts; });
    await h.pipeline.run(id, { only: "story" });
    expect((await h.load(id)).fonts).toEqual(fonts);
  });

  it("seçilen ses başarısız olursa başka sese düşülmez; durdurucu hatalar olduğu gibi geçer", async () => {
    const h = harness();
    const { adaId } = await bank(h);
    speak(h);
    const fresh = () => open(h, { speakers: [{ character: adaId }], lines: [{ text: "Bir." }] });
    h.gateway.generate.mockRejectedValueOnce(new Error("404 ses yok"));
    const id = await fresh();
    await expect(h.pipeline.run(id, { until: "voice" })).rejects.toThrow(/Ada.*tts:fake.*404 ses yok/s);
    for (const stop of [new BudgetExceededError(msg("gw.budget", { episode: "e" })), new UnknownResultError({ stage: "voice", refId: "s1-l1", at: "t" })]) {
      h.gateway.generate.mockRejectedValueOnce(stop);
      await expect(h.pipeline.run(await fresh(), { until: "voice" })).rejects.toBe(stop);
    }
    h.gateway.generate.mockRejectedValueOnce(new CostApprovalRequiredError("tts:fake", "tts", 1, 0));
    const waiting = await h.pipeline.run(await fresh(), { until: "voice" });
    expect(waiting.waitingFor).toBe("cost");
    const aborted = new AbortController();
    h.gateway.generate.mockImplementationOnce(async () => { aborted.abort(); throw new Error("iptal"); });
    await expect(h.pipeline.run(await fresh(), { until: "voice", signal: aborted.signal })).rejects.toThrow("iptal");
  });

  it("servis bağlı değilse, ses dosyası yoksa ya da kota yetmiyorsa para harcanmadan durulur", async () => {
    const h = harness();
    const { adaId } = await bank(h);
    const fresh = () => open(h, { speakers: [{ character: adaId }], lines: [{ text: "Bir iki üç." }] });
    h.gateway.plan.mockImplementation(() => []);
    await expect(h.pipeline.run(await fresh(), { until: "voice" })).rejects.toThrow("tts:fake");
    expect(h.gateway.generate).not.toHaveBeenCalled();
    speak(h);
    h.gateway.quota.mockResolvedValue({ unit: "chars", used: 0, limit: 5, resetsAt: "2027-01-01", plan: undefined });
    await expect(h.pipeline.run(await fresh(), { until: "voice" })).rejects.toThrow("tts:fake");
    h.gateway.quota.mockResolvedValue({ unit: "chars", used: 0, limit: 5, plan: "free" });
    await expect(h.pipeline.run(await fresh(), { until: "voice" })).rejects.toThrow("free");
    expect(h.gateway.generate).not.toHaveBeenCalled();
    h.gateway.quota.mockResolvedValue({ unit: "chars", used: 0, limit: 5000 });
    h.gateway.generate.mockResolvedValueOnce({ files: [{ key: "assets/yok.bin", mimeType: "audio/x-odd" }], providerId: "tts:fake" });
    await expect(h.pipeline.run(await fresh(), { until: "voice" })).rejects.toThrow("assets/yok.bin");
  });

  it("konuşanı silinmiş replik açık bir hatadır", async () => {
    const h = harness();
    const { id } = await produced(h);
    await new EpisodeRepo(h.store).update(id, (s) => { s.input.dialogue!.speakers.pop(); delete s.voice; delete s.done.voice; });
    await expect(h.pipeline.run(id, { only: "voice" })).rejects.toThrow("sp2");
  });

  it("maliyet tahmininde konuşan başına ses fiyatlanır, aşama tek satırdır; hikâye ve senaryo ajanı yoktur", async () => {
    const h = harness();
    const { adaId, boId } = await bank(h);
    const id = await open(h, { speakers: [{ character: adaId }, { character: boId }], lines: LINES });
    const { estimateEpisode } = await import("../src/estimate.ts");
    const tts = (adapterId: string, capability: string, price: object) =>
      ({ id: adapterId, local: false, capabilities: [capability], limits: {}, qualityPrior: 0.8, price, generate: async () => ({ files: [] }) }) as never;
    const providers = [tts("tts:fake", "tts", { unit: "per_1k_chars", usd: 1 }), tts("tts:open", "tts_timestamps", { unit: "unknown" })];
    const state = await h.load(id);
    const chars = LINES.reduce((n, l) => n + l.text.length, 0);
    const voiceRows = (s: EpisodeState) => estimateEpisode(s, { providers, latency: {} }).rows.filter((r) => r.stage === "voice");
    const rows = estimateEpisode(state, { providers, latency: {} }).rows;
    expect(rows.filter((r) => r.stage === "story" || r.stage === "script")).toEqual([]);
    expect(voiceRows(state)).toMatchObject([{ providerId: "tts:fake", quantity: chars }]);
    expect(voiceRows(state)[0]!.costUsd).toBeCloseTo(chars / 1000, 6);
    // Senaryo henüz yoksa girdideki replikler sayılır; repliği olmayan konuşan fiyata girmez.
    delete state.script;
    state.input.dialogue!.speakers.push({ id: "sp3", name: "Cem", voice: voice("c") });
    expect(voiceRows(state)).toMatchObject([{ providerId: "tts:fake", quantity: chars }]);
    // Fiyatı bilinmeyen bir servis varsa satır da bilinmiyor görünür.
    state.input.dialogue!.speakers[1]!.voice = { providerId: "tts:open", voiceId: "o" };
    expect(voiceRows(state)).toMatchObject([{ providerId: "tts:fake + tts:open", priceKnown: false }]);
  });
});

describe("repliği olmayan bölüm eskisi gibidir", () => {
  it("ses isteği sahne başınadır ve aynı alanları taşır; sürüm kimliği, sözler ve altyazı konuşan taşımaz", async () => {
    const h = harness();
    speak(h);
    const script = { title: "t", scenes: [{ id: "s1", beatId: "b1", narration: "Kervan yola çıktı.", visualIntent: "x", emotion: "calm", location: "yol" }] };
    const state = makeState({ lang: "tr", voiceChoice: voice("nova") }, { script, done: { style: "t", story: "t", script: "t", cast: "t", concept: "t" }, approvals: { script: "t", concept: "t" } } as never);
    await h.pipeline.save(state);
    const voiced = await h.pipeline.run(state.id, { only: "voice" });
    expect(h.gateway.requests.map((r) => r.req)).toEqual([{ capability: "tts", quality: "standard", text: "Kervan yola çıktı.", voiceId: "nova", voicePinned: true, providerId: "tts:fake", language: "tr" }]);
    expect(voiced.voice!.s1!.lines).toBeUndefined();
    expect(voiced.voice!.s1!.words.some((w) => "speaker" in w)).toBe(false);
    expect(voiceIdOf(voiced)).toBe(JSON.stringify(["tts:fake", "nova", ""]));
    expect(voiced.input.dialogue).toBeUndefined();
  });
});

describe("diyalog eylemleri (servis)", () => {
  const act = (h: Harness, id: string, action: Record<string, unknown>) => dispatchEpisodeAction({ ...deps(h), isBusy: async () => false, forgetJob: () => {} } as never, id, action as never);

  it("replik düzenleme yeni özeti yalnız güncel görülene verir", async () => {
    const h = harness();
    const { id } = await produced(h);
    await new EpisodeRepo(h.store).update(id, (s) => { s.approvals = {}; });
    const { gateDigests } = await import("../src/actions.ts");
    const seen = gateDigests(await h.load(id)).script;
    expect(await act(h, id, { type: "edit-line", sceneId: "s1", lineId: "l2", text: "Peki.", seen })).toEqual({ ok: true, seen: gateDigests(await h.load(id)).script });
    expect(await act(h, id, { type: "edit-line", sceneId: "s1", lineId: "l2", text: "Peki peki.", seen: "eski" })).toEqual({ ok: true });
    expect(await act(h, id, { type: "edit-line", sceneId: "s1", lineId: "l2", text: "Son." })).toEqual({ ok: true });
    await expect(h.pipeline.importBankCharacter({ name: "C", description: "d", pack: "office-comedy", svg: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="20"/>' })).rejects.toThrow();
    await expect(h.pipeline.importBankCharacter({ name: "C", description: "d", pack: "office-comedy", svg: '<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>' })).rejects.toThrow("-");
  });

  it("ekran öğeleri onaydan önce bütün olarak yazılır; bayat ekran, onaylı senaryo ve bozuk öğe reddedilir", async () => {
    const h = harness();
    const { id } = await produced(h);
    await new EpisodeRepo(h.store).update(id, (s) => { s.approvals = {}; });
    const before = await h.load(id);
    await act(h, id, { type: "set-elements", before: [], elements: [{ text: "Başlık", kind: "card", speaker: "sp2", scene: "s1", line: "l2" }, { text: "Liste", items: ["a"] }] });
    const saved = await h.load(id);
    expect(saved.input.dialogue!.elements).toEqual([
      { id: "e1", text: "Başlık", kind: "card", speaker: "sp2", scene: "s1", line: "l2" },
      { id: "e2", text: "Liste", items: ["a"] },
    ]);
    // Anlatım, ses ve zamanlama olduğu gibi kalır.
    expect({ voice: saved.voice, timeline: saved.timeline, done: saved.done }).toEqual({ voice: before.voice, timeline: before.timeline, done: before.done });
    await expect(act(h, id, { type: "set-elements", before: [], elements: [] })).rejects.toThrow("bu arada değişti");
    await expect(act(h, id, { type: "set-elements", elements: [{ text: "x", speaker: "yok" }] })).rejects.toThrow("yok");
    await expect(act(h, id, { type: "set-elements", elements: [{ text: "x", line: "l99" }] })).rejects.toThrow("repliği");
    await act(h, id, { type: "set-elements", before: saved.input.dialogue!.elements, elements: [] });
    expect((await h.load(id)).input.dialogue!.elements).toBeUndefined();
    await act(h, id, { type: "set-elements", before: [], elements: [] });
    await new EpisodeRepo(h.store).update(id, (s) => { delete s.script; });
    await expect(act(h, id, { type: "set-elements", elements: [{ text: "x", line: "l1" }] })).rejects.toThrow("repliği");
    await new EpisodeRepo(h.store).update(id, (s) => { s.approvals = { script: "t" }; });
    await expect(act(h, id, { type: "set-elements", elements: [] })).rejects.toThrow();
    await new EpisodeRepo(h.store).update(id, (s) => { delete s.input.dialogue; s.approvals = {}; });
    await expect(act(h, id, { type: "set-elements", elements: [] })).rejects.toThrow("diyaloglu değil");
  });

  it("konuşanın sesi yerinde ya da kopyada değişir", async () => {
    const h = harness();
    const { id } = await produced(h);
    await act(h, id, { type: "set-voice", speaker: "sp2", providerId: "tts:fake", voiceId: "z" });
    expect((await h.load(id)).input.dialogue!.speakers[1]!.voice).toEqual(voice("z"));
    const copied = (await act(h, id, { type: "copy-voice", speaker: "sp1", providerId: "tts:fake", voiceId: "k" })) as { ids: string[] };
    expect((await h.load(copied.ids[0]!)).input.dialogue!.speakers[0]!.voice).toEqual(voice("k"));
    await expect(act(h, id, { type: "set-voice", providerId: "tts:fake", voiceId: "z" })).rejects.toThrow();
  });

  it("diyalog yalnız çizgi videoda açılır ve sunucu seçimiyle karışmaz; yetmeyen istek bölüm açmaz", async () => {
    const h = harness();
    const { adaId, boId } = await bank(h);
    const dialogue = { speakers: [{ character: adaId }], lines: [{ text: "Bir." }] };
    for (const body of [{ motionMode: "still" }, { look: "realistic" }, { cardCharacters: ["x"] }, { presenter: adaId }]) await expect(open(h, dialogue, body)).rejects.toThrow();
    const id = await open(h, dialogue, { motionMode: "vector", look: "drawing", bankCast: [boId], minutes: 99, voiceId: "x", cardCharacters: [] });
    const state = await h.load(id);
    expect(state.input).toMatchObject({ bankCast: [adaId, boId], targetSec: 5 });
    expect(state.input.voiceId).toBeUndefined();
    const { createEpisode } = await import("../src/service.ts");
    for (const other of [{ footage: {} }, { youtube: {} }, { motion: {} }]) await expect(createEpisode(deps(h), { topic: "t", dialogue, ...other } as never)).rejects.toThrow("dialogue");
    // Sağlayıcı listesi işlev de olabilir.
    const made = await createNormalEpisode({ ...deps(h), providers: () => PROVIDERS }, { topic: "Deneme", dialogue }, { startRun: false });
    expect((await h.load(made.id)).input).toMatchObject({ lang: "tr", autoApprove: false });
  });
});
