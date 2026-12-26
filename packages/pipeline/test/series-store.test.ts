import { readFile, writeFile } from "node:fs/promises";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { activeMembers, formatText, isLocalizedError, SERIES_LIMITS, type SeriesRecord } from "@ys/core";
import { InMemoryLedger, MediaGateway, type ProviderAdapter } from "@ys/media-gateway";
import { wavFile } from "@ys/video/sfx";
import { acquireLockForKey, createSeries, deleteSeries, EpisodeRepo, findSeries, isSeriesName, listSeries, loadSeries, setCharacterVoice, setMascot, updateSeries, listLibraryCharacters, castVoiceQuote, castVoiceSample, dialogueVoiceQuote, newEpisodeState, summarizeEpisode, episodesOfSeries, nameOnlySeries, SAMPLE_CHARS } from "../src/index.ts";
import { JOIN } from "../src/dialogue-audio.ts";
import { createEpisode, createNormalEpisode } from "../src/service.ts";
import { fillFromSeries } from "../src/series-episode.ts";
import { agentCalls, callsOf, media, onAgent, resetFakes } from "./pipeline-fakes.ts";
import { harness, ROOM_SVG, vshot, type Harness } from "./pipeline-harness.ts";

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
vi.mock("@ys/video/tools", () => ({
  runMediaTool: vi.fn(async (_tool: string, args: string[]) => {
    const input = args[args.indexOf("-i") + 1]!;
    await writeFile(args.at(-1)!, await readFile(input));
    return { stdout: "", stderr: "" };
  }),
}));

/** Seri kaydı ve ondan bölüm açma. Bütün çağrılar sahtedir. */

const drawing = (fill: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 800">${["leg-l", "leg-r", "body", "arm-l", "arm-r", "head"].map((id) => `<g id="${id}"><rect x="10" y="10" width="20" height="20" fill="${fill}"/></g>`).join("")}</svg>`;
const PROVIDER = { id: "tts:fake", capabilities: ["tts"], limits: {} } as unknown as ProviderAdapter;
const PROVIDERS = [PROVIDER];
const voice = (voiceId: string) => ({ providerId: "tts:fake", voiceId });

let h: Harness;
const ctx = () => ({ store: h.store, providers: PROVIDERS });
const deps = () => ({ store: h.store, repo: new EpisodeRepo(h.store), providers: () => PROVIDERS, startJob: async () => {} });

/** Bankada: Walt ve June aynı stilde, Kid başka stilde. */
async function bank() {
  const add = async (name: string, fill: string, pack: string, voices?: Record<string, { providerId: string; voiceId: string }>) =>
    h.pipeline.importBankCharacter({ name, description: `${name} desc`, pack, svg: drawing(fill), ...(voices ? { voices } : {}) });
  await add("Walt", "#111111", "office-comedy", { tr: voice("walt-tr"), en: voice("walt-en") });
  await add("June", "#222222", "office-comedy", { tr: voice("june-tr") });
  await add("Kid", "#333333", "clay");
  const all = await listLibraryCharacters(h.store);
  const id = (name: string) => all.find((c) => c.name === name)!.id;
  agentCalls.length = 0;
  return { walt: id("Walt"), june: id("June"), kid: id("Kid") };
}

const key = async (run: () => unknown): Promise<string> => {
  try {
    await run();
  } catch (e) {
    return isLocalizedError(e) ? e.text.key : String(e);
  }
  return "no error";
};

beforeEach(() => {
  resetFakes();
  h = harness();
  onAgent("assetGuess", () => ({ guess: "a room", confidence: 8 }));
  onAgent("assetGate", () => ({ recognizable: 9, fidelity: null, limbs: 9, floorReads: true, defects: [] }));
  onAgent("assetPlanner", () => ({ subject: "a studio", moved: [], pose: "front", silhouette: "", parts: [], cues: [], avoid: [], referencesMatch: null, betterQuery: "" }));
  onAgent("vectorDesigner", () => ({ svg: ROOM_SVG, realHeight: 3, grounded: true, floorY: 700 }));
});

describe("seri kaydı", () => {
  it("varsayılanlarla kurulur, sesleri karakterden kopyalar ve stili oyunculardan alır", async () => {
    const { walt, june } = await bank();
    const made = await createSeries({ name: "  News   Desk ", cast: [{ characterId: walt }, { characterId: june.slice(0, 8), name: "Junie", role: " calm " }] }, ctx());
    expect(made).toMatchObject({ name: "News Desk", version: 1, aliases: [], lang: "tr", aspect: "9:16", captions: true, music: true, sfx: true, format: { tempo: "normal", layout: "auto" } });
    expect(made.look).toEqual({ stylePack: "office-comedy", lineStyle: expect.any(String) });
    expect(made.cast).toEqual([
      { characterId: walt, name: "Walt", voices: { tr: voice("walt-tr"), en: voice("walt-en") }, active: true },
      { characterId: june, name: "Junie", role: "calm", voices: { tr: voice("june-tr") }, active: true },
    ]);
    // Karakterin varsayılanı değişse de serinin sesi aynı kalır.
    await setCharacterVoice(h.store, walt, "tr", voice("other"));
    expect((await loadSeries(h.store, made.id)).cast[0]!.voices.tr).toEqual(voice("walt-tr"));
    expect(await listSeries(h.store)).toEqual([made]);
    expect((await findSeries(h.store, "news desk")).id).toBe(made.id);
    expect((await findSeries(h.store, made.id)).id).toBe(made.id);
  });

  it("çıkarılan oyuncuyu pasif saklar, geri dönünce aynı ad ve sesle döner; eski ad serinin kalır", async () => {
    const { walt, june } = await bank();
    const made = await createSeries({ name: "Desk", setting: "a small studio", cast: [{ characterId: walt }, { characterId: june, name: "Junie", voices: { tr: voice("series-june") } }] }, ctx());
    const without = await updateSeries(made.id, { name: "Night Desk", cast: [{ characterId: walt }] }, ctx(), 1);
    expect(without.version).toBe(2);
    expect(without.aliases).toEqual(["Desk"]);
    expect(activeMembers(without).map((m) => m.name)).toEqual(["Walt"]);
    expect(without.cast[1]).toMatchObject({ name: "Junie", active: false, voices: { tr: voice("series-june") } });
    expect(without.setting).toBe("a small studio");
    expect(isSeriesName(without, "desk")).toBe(true);
    expect((await findSeries(h.store, "Desk")).id).toBe(made.id);

    const back = await updateSeries(made.id, { cast: [{ characterId: walt }, { characterId: june }] }, ctx());
    expect(back.cast[1]).toEqual({ characterId: june, name: "Junie", voices: { tr: voice("series-june") }, active: true });
    // Ad eskiye dönünce takma ad listesinde yinelenmez.
    const roles = await updateSeries(made.id, { cast: [{ characterId: walt, role: "host" }] }, ctx());
    expect(roles.cast[0]!.role).toBe("host");
    expect((await updateSeries(made.id, { cast: [{ characterId: walt }] }, ctx())).cast[0]!.role).toBe("host");
    expect((await updateSeries(made.id, { cast: [{ characterId: walt, role: null }] }, ctx())).cast[0]!.role).toBeUndefined();
    const renamed = await updateSeries(made.id, { name: "Desk", setting: "", fontChoice: null, lang: "en", aspect: "16:9", captions: false, music: false, sfx: false, format: { tempo: "brisk" } }, ctx());
    expect(renamed).toMatchObject({ aliases: ["Night Desk"], lang: "en", aspect: "16:9", captions: false, music: false, sfx: false, format: { tempo: "brisk", layout: "auto" } });
    expect(renamed.setting).toBeUndefined();
    const font = await updateSeries(made.id, { fontChoice: { captionLook: "bold" } }, ctx());
    expect(font.look.fontChoice).toEqual({ captionLook: "bold" });
    expect((await updateSeries(made.id, {}, ctx())).look).toEqual(font.look);
  });

  it("sesi yalnız değişince denetler; null dili kaldırır", async () => {
    const { walt } = await bank();
    const made = await createSeries({ name: "Solo", cast: [{ characterId: walt, voices: { en: null, "de": voice("de-1") } }] }, ctx());
    expect(made.cast[0]!.voices).toEqual({ tr: voice("walt-tr"), de: voice("de-1") });
    // Servis artık bağlı değil: değişmeyen ses yeniden denetlenmez.
    const same = await updateSeries(made.id, { cast: [{ characterId: walt, voices: { tr: voice("walt-tr"), de: voice("de-1") } }] }, { store: h.store, providers: [] });
    expect(same.cast[0]!.voices).toEqual(made.cast[0]!.voices);
    for (const voices of [{ tr: { providerId: "  " } }, { xx1: voice("a") }, { tr: { voiceId: "a" } }, { tr: { providerId: "" } }, { tr: { providerId: "tts:none" } }, "x"]) {
      expect(await key(() => updateSeries(made.id, { cast: [{ characterId: walt, voices }] }, ctx()))).toMatch(/^err\.(series\.invalid|voice\.chosenMissing)$/);
    }
    const bare = await updateSeries(made.id, { cast: [{ characterId: walt, voices: { tr: { providerId: "tts:fake" } } }] }, ctx());
    expect(bare.cast[0]!.voices.tr).toEqual({ providerId: "tts:fake" });
  });

  it("geçersiz kurulumu yazmadan reddeder", async () => {
    const { walt, june, kid } = await bank();
    const cast = [{ characterId: walt }];
    const bad: [unknown, string][] = [
      [null, "err.series.invalid"],
      [{ cast }, "err.series.invalid"],
      [{ name: " ", cast }, "err.series.invalid"],
      [{ name: "x".repeat(SERIES_LIMITS.name + 1), cast }, "err.series.invalid"],
      [{ name: 3, cast }, "err.series.invalid"],
      [{ name: "A" }, "err.series.invalid"],
      [{ name: "A", cast: [1] }, "err.series.invalid"],
      [{ name: "A", cast: [{}] }, "err.series.invalid"],
      [{ name: "A", cast: [{ characterId: null }] }, "err.series.invalid"],
      [{ name: "A", cast: [{ characterId: "nobody-here" }] }, "err.bank.notFound"],
      [{ name: "A", cast: [{ characterId: "ab" }] }, "err.bank.notFound"],
      [{ name: "A", cast: [{ characterId: walt, name: "" }] }, "err.series.invalid"],
      [{ name: "A", cast: [{ characterId: walt, active: "yes" }] }, "err.series.invalid"],
      [{ name: "A", cast: [{ characterId: walt, active: false }] }, "err.series.castSize"],
      [{ name: "A", cast: [{ characterId: walt }, { characterId: walt }] }, "err.series.duplicateMember"],
      [{ name: "A", cast: [{ characterId: walt }, { characterId: june, name: "walt" }] }, "err.series.duplicateMember"],
      [{ name: "A", cast: [{ characterId: walt }, { characterId: kid }] }, "err.bank.mixedStyles"],
      [{ name: "A", cast, lang: "Turkish" }, "err.series.invalid"],
      [{ name: "A", cast, aspect: "4:3" }, "err.series.invalid"],
      [{ name: "A", cast, captions: 1 }, "err.series.invalid"],
      [{ name: "A", cast, format: { tempo: "slow" } }, "err.series.invalid"],
      [{ name: "A", cast, format: 2 }, "err.series.invalid"],
    ];
    for (const [raw, expected] of bad) expect([raw, await key(() => createSeries(raw, ctx()))]).toEqual([raw, expected]);
    expect(await listSeries(h.store)).toEqual([]);
  });

  it("kadro sınırları: en çok 4 etkin, en çok 20 hatırlanan", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) {
      await h.pipeline.importBankCharacter({ name: `P${i}`, description: "p", pack: "office-comedy", svg: drawing(`#4444${i}${i}`) });
    }
    ids.push(...(await listLibraryCharacters(h.store)).map((c) => c.id));
    expect(await key(() => createSeries({ name: "A", cast: ids.map((characterId) => ({ characterId })) }, ctx()))).toBe("err.series.castSize");
    const made = await createSeries({ name: "A", cast: [{ characterId: ids[0] }] }, ctx());
    // Kayıtta zaten hatırlanan çok sayıda eski oyuncu: karakteri silinmiş olsa da saklanır.
    const record = await loadSeries(h.store, made.id);
    record.cast.push(...Array.from({ length: SERIES_LIMITS.entries - 1 }, (_, i) => ({ characterId: `gone-${i}`, name: `G${i}`, voices: {}, active: false })));
    await h.store.put(`series/${made.id}.json`, new TextEncoder().encode(JSON.stringify(record)));
    const kept = await updateSeries(made.id, { cast: [{ characterId: ids[0] }, { characterId: "gone-0", active: false }] }, ctx());
    expect(kept.cast).toHaveLength(SERIES_LIMITS.entries);
    expect(await key(() => updateSeries(made.id, { cast: [{ characterId: ids[0] }, { characterId: ids[1] }] }, ctx()))).toBe("err.series.castTooBig");
  });

  it("ad benzersizdir; sürüm uyuşmazsa 409; silmek yalnız kaydı kaldırır", async () => {
    const { walt } = await bank();
    const cast = [{ characterId: walt }];
    const one = await createSeries({ name: "Desk", cast }, ctx());
    const two = await createSeries({ name: "Other", cast }, ctx());
    expect(await key(() => createSeries({ name: "DESK", cast }, ctx()))).toBe("err.series.nameTaken");
    expect(await key(() => updateSeries(two.id, { name: "desk" }, ctx()))).toBe("err.series.nameTaken");
    await expect(updateSeries(one.id, { lang: "en" }, ctx(), 7)).rejects.toMatchObject({ ysHttpStatus: 409 });
    await expect(deleteSeries(h.store, one.id, 7)).rejects.toMatchObject({ ysHttpStatus: 409 });
    expect((await deleteSeries(h.store, one.id, 1)).name).toBe("Desk");
    await expect(loadSeries(h.store, one.id)).rejects.toMatchObject({ ysHttpStatus: 404 });
    await expect(loadSeries(h.store, "../x")).rejects.toMatchObject({ ysHttpStatus: 404 });
    await expect(findSeries(h.store, "Desk")).rejects.toMatchObject({ ysHttpStatus: 404 });
    await deleteSeries(h.store, two.id);
    expect(await listSeries(h.store)).toEqual([]);
  });

  it("okunamayan kayıt hata verir, yazma yarışı 409, kilit beklenir", async () => {
    const { walt } = await bank();
    const made = await createSeries({ name: "Desk", cast: [{ characterId: walt }] }, ctx());
    await h.store.put("series/notes.txt", new TextEncoder().encode("x"));
    expect(await listSeries(h.store)).toHaveLength(1);
    // Listelemeyle okuma arasında silinen kayıt atlanır.
    const gone = vi.spyOn(h.store, "get").mockResolvedValueOnce(null);
    expect(await listSeries(h.store)).toEqual([]);
    gone.mockRestore();
    const broke = vi.spyOn(h.store, "compareAndSwap").mockRejectedValueOnce(new Error("disk"));
    await expect(deleteSeries(h.store, made.id)).rejects.toThrow("disk");
    broke.mockRestore();
    // Kilit bırakılamasa da yazılan kayıt döner.
    const real = h.store.compareAndSwap.bind(h.store);
    const stuck = vi.spyOn(h.store, "compareAndSwap").mockImplementation(async (k, previous, next) => {
      if (k === "series/.lock" && new TextDecoder().decode(next) === "null") throw new Error("release");
      return real(k, previous, next);
    });
    expect((await updateSeries(made.id, { lang: "de" }, ctx())).lang).toBe("de");
    stuck.mockRestore();
    await h.store.delete("series/.lock");
    const swap = h.store.compareAndSwap.bind(h.store);
    const spy = vi.spyOn(h.store, "compareAndSwap").mockImplementation(async (k, ...rest) => (k === `series/${made.id}.json` ? false : swap(k, ...rest)));
    expect(await key(() => updateSeries(made.id, { lang: "en" }, ctx()))).toBe("err.series.changed");
    spy.mockRestore();
    const release = await acquireLockForKey(h.store, "series", "series/.lock");
    await expect(deleteSeries(h.store, made.id, undefined, 10)).rejects.toMatchObject({ ysHttpStatus: 409 });
    const waiting = createSeries({ name: "Later", cast: [{ characterId: walt }] }, ctx());
    setTimeout(() => void release(), 80);
    expect((await waiting).name).toBe("Later");
    const broken = { ...h.store, compareAndSwap: undefined, get: h.store.get.bind(h.store) };
    expect(await key(() => createSeries({ name: "N", cast: [{ characterId: walt }] }, { store: broken as never, providers: PROVIDERS }))).toBe("err.lock.unsupported");
    await h.store.put(`series/${made.id}.json`, new TextEncoder().encode("{"));
    expect(await key(() => listSeries(h.store))).toBe("err.series.unreadable");
    await h.store.put(`series/${made.id}.json`, new TextEncoder().encode(JSON.stringify({ ...made, id: "0123456789abcdef" })));
    await expect(loadSeries(h.store, made.id)).rejects.toMatchObject({ ysHttpStatus: 500 });
  });
});

/** Metnin uzunluğuna göre ses veren sahte TTS. */
function speak() {
  h.gateway.plan.mockImplementation((req: { capability: string }) => (req.capability === "tts" ? [{ adapter: { id: "tts:fake" } }] : []));
  h.gateway.generate.mockImplementation(async (req, run) => {
    h.gateway.requests.push({ req, run });
    const n = (ms: number) => Math.round((ms / 1000) * JOIN.rate);
    const out = new Int16Array(n(1000));
    for (let i = n(200); i < out.length - n(200); i++) out[i] = Math.round(Math.sin(i / 8) * 9000);
    const k = `assets/tts/${req.voiceId}-${Buffer.from(req.text!).toString("hex").slice(0, 40)}.wav`;
    await h.store.put(k, wavFile(out, JOIN.rate));
    return { files: [{ key: k, mimeType: "audio/wav" }], providerId: "tts:fake", cacheHit: false };
  });
}

describe("seriden bölüm", () => {
  async function series(extra: Record<string, unknown> = {}) {
    const ids = await bank();
    const record = await createSeries({ name: "Desk", cast: [{ characterId: ids.walt }, { characterId: ids.june, name: "Junie" }], ...extra }, ctx());
    return { ...ids, record };
  }
  const make = async (body: Record<string, unknown>) => new EpisodeRepo(h.store).load((await createNormalEpisode(deps(), { topic: "Deneme", qa: false, ...body }, { startRun: false })).id);

  it("kurulumun kopyasını alır: konuşanlar replik adlarından, ses seriden, ayarlar kayıttan", async () => {
    const { walt, june, record } = await series({ setting: "a small studio", aspect: "1:1", captions: false, sfx: false, fontChoice: { captionLook: "bold" }, format: { tempo: "relaxed" } });
    const state = await make({ seriesId: record.id, dialogue: { lines: [{ speaker: "junie", text: "Hello." }, { speaker: "Walt", text: "Hi.", note: "greeting" }, { speaker: "Junie", text: "Bye." }] } });
    expect(state.input).toMatchObject({ series: "Desk", seriesSetup: { id: record.id, version: 1, setting: "a small studio" }, lang: "tr", width: 1080, height: 1080, captions: false, sfx: false, music: true, setDressing: false, stylePack: "office-comedy", fontChoice: { captionLook: "bold" } });
    expect(state.input.dialogue).toEqual({
      speakers: [
        { id: "sp1", name: "Junie", characterId: june, voice: voice("june-tr") },
        { id: "sp2", name: "Walt", characterId: walt, voice: voice("walt-tr") },
      ],
      scenes: [{ location: "a small studio", lines: [{ speaker: "sp1", text: "Hello." }, { speaker: "sp2", text: "Hi.", note: "greeting" }, { speaker: "sp1", text: "Bye." }] }],
      tempo: "relaxed",
    });
    expect(state.input.bankCast).toEqual([june, walt]);
    // Kayıt sonradan değişse de bölüm aynı kalır.
    await updateSeries(record.id, { cast: [{ characterId: walt, voices: { tr: voice("new") } }], setting: "" }, ctx());
    expect((await new EpisodeRepo(h.store).load(state.id)).input.dialogue!.speakers[1]!.voice).toEqual(voice("walt-tr"));
  });

  it("verilen konuşanlar kadroyla eşleşir; istekteki ayar ve ses yalnız bu bölümde geçer", async () => {
    const { walt, june, record } = await series({ lang: "en" });
    const state = await make({
      seriesId: record.id,
      lang: "en",
      vertical: false,
      captions: true,
      dialogue: {
        speakers: [{ id: "a", name: "junie", voice: voice("special") }, { character: walt.slice(0, 8) }],
        scenes: [{ location: "outside", lines: [{ speaker: "a", text: "One." }, { speaker: "Walt", text: "Two." }] }],
        elements: [{ text: "Card", speaker: "junie" }, { text: "Free" }],
        tempo: "brisk",
      },
    });
    expect(state.input).toMatchObject({ lang: "en", width: 1920, height: 1080, captions: true, seriesSetup: { id: record.id, version: 1 } });
    expect(state.input.setDressing).toBe(true);
    expect(state.input.dialogue).toMatchObject({
      speakers: [{ id: "a", name: "Junie", characterId: june, voice: voice("special") }, { id: "sp2", name: "Walt", characterId: walt, voice: voice("walt-en") }],
      scenes: [{ location: "outside", lines: [{ speaker: "a" }, { speaker: "sp2" }] }],
      elements: [{ id: "e1", speaker: "a" }, { id: "e2" }],
      tempo: "brisk",
    });
  });

  it("kadroda olmayan konuşanı ve diyalogsuz isteği reddeder", async () => {
    const { kid, record } = await series();
    const bad: [Record<string, unknown>, string][] = [
      [{ seriesId: record.id }, "err.series.needsDialogue"],
      [{ seriesId: 5, dialogue: {} }, "err.series.missing"],
      [{ seriesId: record.id, dialogue: { lines: [{ speaker: "Zed", text: "x" }] } }, "err.series.notInCast"],
      [{ seriesId: record.id, dialogue: { lines: [{ text: "x" }] } }, "err.series.notInCast"],
      [{ seriesId: record.id, dialogue: { speakers: [{ character: kid }], lines: [{ text: "x" }] } }, "err.series.notInCast"],
      [{ seriesId: record.id, dialogue: { speakers: [1], lines: [{ text: "x" }] } }, "err.series.notInCast"],
      [{ seriesId: record.id, dialogue: {} }, "err.dialogue.speakers"],
      [{ seriesId: record.id, dialogue: { speakers: [{ name: "Walt" }], scenes: [null] } }, "err.dialogue.invalid"],
      [{ seriesId: record.id, dialogue: { speakers: [{ name: "Walt" }], scenes: [{ lines: 3 }] } }, "err.dialogue.lines"],
      [{ seriesId: record.id, dialogue: { speakers: [{ name: "Walt" }], lines: [7, { speaker: "Nope", text: "x" }] } }, "err.dialogue.invalid"],
    ];
    for (const [body, expected] of bad) expect([body, await key(() => make(body))]).toEqual([body, expected]);
    expect(await key(() => createEpisode(deps(), { topic: "x", seriesId: record.id }))).toBe("err.series.needsDialogue");
    expect(await key(() => make({ seriesId: record.id, dialogue: { tempo: "slow", lines: [{ speaker: "Walt", text: "x" }] } }))).toBe("err.dialogue.invalid");
    expect((await new EpisodeRepo(h.store).list())).toEqual([]);
  });

  it("tek oyunculu seride ad yazmak gerekmez", async () => {
    const { walt } = await bank();
    const record = await createSeries({ name: "Solo", cast: [{ characterId: walt }] }, ctx());
    const state = await make({ seriesId: record.id, dialogue: { lines: [{ text: "Alone." }] } });
    expect(state.input.dialogue!.speakers).toEqual([{ id: "sp1", name: "Walt", characterId: walt, voice: voice("walt-tr") }]);
    expect(state.input.dialogue!.tempo).toBeUndefined();
    const plain = fillFromSeries({ dialogue: { speakers: [{ name: "Walt" }] } }, record as SeriesRecord);
    expect((plain.dialogue as { scenes?: unknown }).scenes).toBeUndefined();
  });

  it("kadroya adaş maskot eklenmez, mekân her bölümde aynı olur ve replik arası tempoya uyar", async () => {
    const { walt, kid, record } = await series({ setting: "a small studio", format: { tempo: "brisk" } });
    // Başka stildeki maskot adla eşleşse de seri kadrosu kayıttan gelir.
    await setMascot(h.store, kid, "Desk", true);
    onAgent("castingDirector", () => ({ characters: [], locations: [{ id: "l1", name: "Somewhere else", visualDescription: "invented", scenes: ["s1"] }] }));
    onAgent("vectorDirector", () => ({ shots: [{ startWord: 0, description: "talk", ambience: "none", spec: vshot({ background: "l1" }) }], newProps: [], newBackgrounds: [] }));
    speak();
    media.silences.mockResolvedValue([]);
    const state = await make({ seriesId: record.id, dialogue: { speakers: [{ name: "Walt" }], lines: [{ text: "First line." }, { text: "Second line." }] } });
    state.input.autoApprove = true;
    await new EpisodeRepo(h.store).save(state);
    const run = await h.pipeline.run(state.id, { until: "voice" });
    expect(run.cast!.characters.map((c) => c.reuse)).toEqual([walt]);
    expect(run.cast!.locations).toEqual([{ id: "l1", name: "a small studio", visualDescription: "a small studio", scenes: ["s1"] }]);
    expect(callsOf("castingDirector")).toHaveLength(1);
    // Varsayılan 220 ms yerine canlı tempo: kırpılmış iki replik (780 ms) ve 90 ms ara.
    expect(run.voice!.s1!.durationMs).toBe(1650);
    expect(formatText("tr", { key: "err.series.needsDialogue" } as never)).toContain("diyaloglu");
  });
});

describe("seri görünümü ve ses dinleme", () => {
  it("serinin bölümleri kayıttan açılanlar ve adı taşıyanlardır; kaydı olmayan adlar ayrı görünür", () => {
    const series = { id: "abcdefgh", name: "Desk", aliases: ["Old Desk"] };
    const episodes = [
      { input: { series: "Gone name", seriesSetup: { id: "abcdefgh" } } },
      { input: { series: "old desk" } },
      { input: { series: "DESK" } },
      { input: { series: "Other" } },
      { input: {} },
    ];
    expect(episodesOfSeries(series, episodes)).toEqual(episodes.slice(0, 3));
    expect(nameOnlySeries([series], [{ name: "desk" }, { name: "Other" }])).toEqual([{ name: "Other" }]);
  });

  it("bölüm özeti serinin kimliğini taşır: seri adı değişse de bölüm seride sayılır", () => {
    const state = newEpisodeState({ topic: "t", lang: "en", targetSec: 10, tier: "standard", aiClipRatio: 0, width: 1080, height: 1920, fps: 30, series: "Before", seriesSetup: { id: "abcdefgh", version: 2, setting: "desk" } });
    const summary = summarizeEpisode(state);
    expect(summary.input.seriesSetup).toEqual({ id: "abcdefgh", version: 2 });
    expect(episodesOfSeries({ id: "abcdefgh", name: "After", aliases: [] }, [summary])).toEqual([summary]);
  });

  const tts = (price: ProviderAdapter["price"]): ProviderAdapter =>
    ({
      id: "tts:fake",
      local: false,
      capabilities: ["tts"],
      limits: {},
      qualityPrior: 0.5,
      price,
      generate: async () => ({ files: [{ bytes: new Uint8Array([1]), mimeType: "audio/mpeg" }] }),
    }) as ProviderAdapter;

  it("örnek cümleyi seçilen sesle okur; ücretli çağrı yalnız görülen tutarla", async () => {
    const paid = tts({ unit: "per_1k_chars", usd: 1 });
    const ledger = new InMemoryLedger();
    const gateway = new MediaGateway({ providers: [paid], store: h.store, ledger });
    const quote = await castVoiceQuote(h.store, gateway, [paid], { providerId: "tts:fake", voiceId: "v", lang: "en" });
    expect(quote.sentence).toBe("Hi! This is how I sound in this series.");
    expect(quote.sample.usd).toBeGreaterThan(0);
    const turkish = await castVoiceQuote(h.store, gateway, [paid], { providerId: "tts:fake", lang: "Turkish", text: `  ${"uzun ".repeat(60)}` });
    expect(turkish.sentence.length).toBeLessThanOrEqual(SAMPLE_CHARS);
    expect((await castVoiceQuote(h.store, gateway, [paid], { providerId: "tts:fake", text: 4 })).sentence).toBe("Merhaba! Bu serideki sesim bu.");
    const deps = { store: h.store, gateway, ledger, providers: [paid] };
    await expect(castVoiceSample(deps, { providerId: "tts:fake", lang: "en" })).rejects.toThrow();
    const sample = await castVoiceSample(deps, { providerId: "tts:fake", lang: "en" }, { approvedUsd: quote.sample.usd });
    expect(sample.key).toContain("assets/");
    expect(await ledger.spent("voice-sample")).toBeGreaterThan(0);
    expect(await key(() => castVoiceQuote(h.store, gateway, [paid], { lang: "en" }))).toBe("err.voice.choice");
  });

  it("yeni bölümün ses tutarı konuşanların tutarlarının toplamıdır; fiyatı bilinmeyen servis adıyla döner", async () => {
    const paid = tts({ unit: "per_1k_chars", usd: 1 });
    const unknown = { ...tts({ unit: "unknown" }), id: "tts:unknown" } as ProviderAdapter;
    const gateway = new MediaGateway({ providers: [paid, unknown], store: h.store, ledger: new InMemoryLedger() });
    const ask = (parts: unknown) => dialogueVoiceQuote(h.store, gateway, [paid, unknown], { lang: "en", parts });
    const one = await ask([{ providerId: "tts:fake", text: "uzun ".repeat(100) }]);
    expect(one.usd).toBeGreaterThan(0);
    const two = await ask([{ providerId: "tts:fake", text: "uzun ".repeat(100) }, { providerId: "tts:fake", text: "uzun ".repeat(100) }, { providerId: "tts:fake", text: "  " }, null]);
    expect(two.usd).toBeCloseTo(one.usd * 2);
    expect(await ask([{ providerId: "tts:unknown", text: "a" }, { providerId: "tts:fake", text: 4 }])).toEqual({ usd: 0, priceKnown: false, unknownProviders: ["tts:unknown"] });
    for (const parts of [undefined, "x", Array(5).fill({})]) expect(await key(() => ask(parts))).toBe("err.voice.choice");
  });
});
