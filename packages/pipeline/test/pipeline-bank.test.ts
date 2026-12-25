import { beforeEach, describe, expect, it, vi } from "vitest";
import { stylePackOf } from "@ys/core";
import sharp from "sharp";
import { AssetRejectedError, CHARACTER_BANK_ID, listLibraryCharacters, type EpisodeState } from "../src/index.ts";
import { listRejectedDrawings } from "../src/drawings.ts";
import { callsOf, onAgent, refs, resetFakes } from "./pipeline-fakes.ts";
import { CAST, CHARACTER_SVG, harness, makeState, SCRIPT, STYLE, voiceOf, vshot, type Harness } from "./pipeline-harness.ts";

vi.mock("@ys/agents", async (orig) => (await import("./pipeline-fakes.ts")).mockAgents(await orig()));
vi.mock("@ys/video/render", async () => {
  const f = await import("./pipeline-fakes.ts");
  return f.renderModule();
});
vi.mock("../src/reference.ts", async (orig) => {
  const f = await import("./pipeline-fakes.ts");
  return {
    ...(await orig<object>()),
    findReferences: (...a: any[]) => f.refs.find(...a),
    findVectorSources: (...a: any[]) => f.refs.vectors(...a),
    rasterizeSvg: (...a: any[]) => f.refs.rasterize(...a),
  };
});

/**
 * Karakter bankası pipeline'da: seçilen sunucu/karakterler ve seri maskotları kadroya yeniden çizilmeden girer, sunucu
 * yönetmene bildirilir; bankada bölümden bağımsız karakter çizilir. Ajanlar sahtedir.
 */

const DIR = "library/vector/character/";
const ID = { host: "a".repeat(32), kid: "b".repeat(32), mascot: "c".repeat(32), other: "d".repeat(32) };

function putCharacter(h: Harness, id: string, name: string, extra: object = {}) {
  h.store.putText(`${DIR}${id}.svg`, CHARACTER_SVG);
  h.store.putJsonSync(`${DIR}${id}.svg.json`, {
    realHeight: 1.7,
    check: { kind: "character", name, recognizable: 9, passed: true },
    identity: { name, description: `${name} look`, pack: "flat-explainer", artStyle: STYLE.artStyle, lineStyle: "outline", episodes: [], ...extra },
  });
}

const textOf = (h: Harness, key: string) => new TextDecoder().decode(h.store.map.get(key)!);

const beforeCast = (input: object = {}, extra: Partial<EpisodeState> = {}) =>
  makeState(
    { motionMode: "vector", lineStyle: "outline", ...input },
    { style: STYLE, script: SCRIPT, done: { style: "x", story: "x", script: "x" }, approvals: { script: "x" }, ...extra },
  );

beforeEach(() => {
  resetFakes();
  refs.find.mockResolvedValue({ images: [], sources: [], keys: [] });
  refs.vectors.mockResolvedValue([]);
  refs.rasterize.mockResolvedValue({ data: new Uint8Array([1]), mimeType: "image/png" });
});

describe("karakter bankası: kadro", () => {
  it("sunucu, seçilen karakter ve seri maskotu kadroya yeniden çizilmeden girer; casting onları yeniden uydurmaz", async () => {
    const h = harness();
    putCharacter(h, ID.host, "Ada", { role: "presenter" });
    putCharacter(h, ID.kid, "Can", { role: "curious kid" });
    putCharacter(h, ID.mascot, "Pofuduk", { mascotOf: ["Bilim Kısa"] });
    putCharacter(h, ID.other, "Başka stil", { artStyle: "other", lineStyle: "ink" });
    onAgent("castingDirector", () => CAST);
    const id = await h.seed(beforeCast({ series: "bilim kısa", presenter: ID.host, bankCast: [ID.kid, ID.other, "yok"] }));
    const state = await h.pipeline.run(id, { only: "cast" });

    const fixed = callsOf("castingDirector")[0]!.args[4];
    expect(fixed).toEqual([
      { name: "Ada", role: "on-screen presenter who speaks the narration to the viewer" },
      { name: "Can", role: "curious kid" },
      { name: "Pofuduk", role: "recurring character" },
    ]);
    const added = state.cast!.characters.slice(1);
    expect(added.map((c) => [c.id, c.name, c.reuse])).toEqual([
      ["c2", "Ada", ID.host],
      ["c3", "Can", ID.kid],
      ["c4", "Pofuduk", ID.mascot],
    ]);
    expect(added[0]).toMatchObject({ kind: "person", visualDescription: "Ada look", scenes: ["s1", "s2"] });
    expect(h.logs).toContain("Karakter bankasından kadroya: Ada, Can, Pofuduk");
    expect(h.logs).toContain("  Başka stil: bu bölümün stilinde değil, kadroya eklenmedi");
    expect(h.logs).toContain("Karakter bankasında yok: yok");
  });

  it("casting aynı kişiyi zaten seçtiyse ikinci kez eklenmez; yeni kimlik kullanılan numarayı atlar", async () => {
    const h = harness();
    putCharacter(h, ID.host, "Ada");
    putCharacter(h, ID.kid, "Can");
    onAgent("castingDirector", () => ({
      characters: [{ ...CAST.characters[0]!, reuse: ID.host }, { ...CAST.characters[0]!, id: "c3", name: "Üçüncü" }],
      locations: CAST.locations,
    }));
    const id = await h.seed(beforeCast({ presenter: ID.host, bankCast: [ID.kid] }));
    const state = await h.pipeline.run(id, { only: "cast" });
    // Ada zaten c1 (casting seçti); Can için c3 dolu olduğundan c4.
    expect(state.cast!.characters.map((c) => [c.id, c.name])).toEqual([["c1", "Rider"], ["c3", "Üçüncü"], ["c4", "Can"]]);
    expect(h.logs).toContain("Karakter bankasından kadroya: Can");
  });

  it("çizgi olmayan videoda serinin çizim maskotu kadroya girmez ve bu yazılır", async () => {
    const h = harness();
    putCharacter(h, ID.mascot, "Pofuduk", { mascotOf: ["Bilim Kısa"] });
    onAgent("castingDirector", () => ({ characters: [{ ...CAST.characters[0]! }], locations: CAST.locations }));
    const id = await h.seed(beforeCast({ motionMode: "still", series: "Bilim Kısa" }));
    const state = await h.pipeline.run(id, { only: "cast" });
    expect(state.cast!.characters.map((c) => c.name)).not.toContain("Pofuduk");
    expect(h.logs.join("\n")).toContain("Serinin çizim karakteri bu videoda yer almayacak: Pofuduk");
  });

  it("bankasız bölüm ve vektör olmayan mod kütüphaneye bakmaz", async () => {
    const h = harness();
    onAgent("castingDirector", () => CAST);
    const id = await h.seed(beforeCast({ motionMode: "still" }));
    await h.pipeline.run(id, { only: "cast" });
    expect(callsOf("castingDirector")[0]!.args[4]).toEqual([]);
  });
});

describe("karakter bankası: sunucu yönetmende", () => {
  it("sunucunun kadro kimliği yönetmene verilir; sunucusuz bölümde verilmez", async () => {
    const h = harness();
    onAgent("vectorDirector", () => ({ shots: [{ startWord: 0, description: "d", ambience: "none", spec: vshot({ layers: [] }) }], newProps: [], newBackgrounds: [] }));
    const cast = { characters: [...CAST.characters, { ...CAST.characters[0]!, id: "c2", name: "Ada", reuse: ID.host }], locations: CAST.locations };
    const voiced = (input: object) =>
      makeState(
        { motionMode: "vector", ...input },
        { style: STYLE, script: SCRIPT, cast: cast as never, voice: { s1: voiceOf("s1"), s2: voiceOf("s2") }, done: { style: "x", story: "x", script: "x", cast: "x" } },
      );
    await h.pipeline.run(await h.seed(voiced({ presenter: ID.host })), { only: "shots" });
    expect((callsOf("vectorDirector")[0]!.args[0] as { presenter?: string }).presenter).toBe("c2");
    resetFakes();
    onAgent("vectorDirector", () => ({ shots: [{ startWord: 0, description: "d", ambience: "none", spec: vshot({ layers: [] }) }], newProps: [], newBackgrounds: [] }));
    await h.pipeline.run(await h.seed(voiced({ presenter: "kadroda-yok" })), { only: "shots" });
    expect((callsOf("vectorDirector")[0]!.args[0] as { presenter?: string }).presenter).toBeUndefined();
    resetFakes();
    onAgent("vectorDirector", () => ({ shots: [{ startWord: 0, description: "d", ambience: "none", spec: vshot({ layers: [] }) }], newProps: [], newBackgrounds: [] }));
    await h.pipeline.run(await h.seed(voiced({})), { only: "shots" });
    expect((callsOf("vectorDirector")[0]!.args[0] as { presenter?: string }).presenter).toBeUndefined();
  });

  it("bölüm açılırken bankadan seçim stile uygulanır", async () => {
    const h = harness();
    putCharacter(h, ID.host, "Ada", { lineStyle: "ink" });
    const state = await h.pipeline.create({ ...makeState({ motionMode: "vector" }).input, stylePack: "auto", presenter: ID.host });
    expect(state.input).toMatchObject({ stylePack: "flat-explainer", lineStyle: "ink", presenter: ID.host });
  });
});

describe("karakter bankası: yeni karakter", () => {
  it("bölümden bağımsız çizilir, kapıdan geçer, rol ve banka işaretiyle kütüphaneye yazılır; sanal bölüm kaydedilmez", async () => {
    const h = harness();
    onAgent("assetPlanner", () => ({ subject: "a presenter", moved: [], cues: [] }));
    onAgent("vectorDesigner", () => ({ svg: CHARACTER_SVG, realHeight: 1.75, grounded: true }));
    onAgent("assetGuess", () => ({ guess: "a woman", confidence: 8 }));
    onAgent("assetGate", () => ({ recognizable: 9, fidelity: null, defects: [] }));
    const added = await h.pipeline.createBankCharacter({ name: "Ada", description: "young host", role: " presenter ", pack: "flat-explainer" });
    expect(added).toMatchObject({ name: "Ada", role: "presenter", bank: true, pack: "flat-explainer", lineStyle: stylePackOf("flat-explainer")!.lineStyle, artStyle: STYLE.artStyle });
    expect(callsOf("vectorDesigner")[0]!.args[0]).toMatchObject({ kind: "character", name: "Ada", description: "young host" });
    expect(h.store.map.has(`episodes/${CHARACTER_BANK_ID}/state.json`)).toBe(false);
    const imageReference = { data: new Uint8Array([7, 8]), mimeType: "image/png" };
    const roleless = await h.pipeline.createBankCharacter({ name: "Bora", description: "old man", pack: "flat-explainer", lineStyle: "ink", referenceIdentity: "gallery-key", referenceImages: [imageReference] });
    expect(roleless).toMatchObject({ lineStyle: "ink", bank: true });
    expect(roleless.role).toBeUndefined();
    expect(callsOf("assetPlanner").at(-1)!.args[0]).toMatchObject({ references: [imageReference] });
    expect(refs.find).not.toHaveBeenCalled();
  });

  it("bilinmeyen paket ve kapıdan geçemeyen çizim hata verir", async () => {
    const h = harness();
    await expect(h.pipeline.createBankCharacter({ name: "A", description: "x", pack: "yok" })).rejects.toThrow("Bilinmeyen stil: yok");
    onAgent("assetPlanner", () => ({ subject: "x", moved: [], cues: [] }));
    onAgent("vectorDesigner", () => ({ svg: CHARACTER_SVG, realHeight: 1.7, grounded: true }));
    onAgent("assetGuess", () => ({ guess: "?", confidence: 2 }));
    onAgent("assetGate", () => ({ recognizable: 3, fidelity: null, defects: ["belirsiz"] }));
    await expect(h.pipeline.createBankCharacter({ name: "A", description: "x", pack: "flat-explainer" })).rejects.toBeInstanceOf(AssetRejectedError);
  });

  it("kayıtlı ajan modelleri bankada da okunur; işin kendi seçimi kaydı ezer (araçlar arası ayar tutarlılığı)", async () => {
    const stub = () => {
      onAgent("assetPlanner", () => ({ subject: "a presenter", moved: [], cues: [] }));
      onAgent("vectorDesigner", () => ({ svg: CHARACTER_SVG, realHeight: 1.75, grounded: true }));
      onAgent("assetGuess", () => ({ guess: "a woman", confidence: 8 }));
      onAgent("assetGate", () => ({ recognizable: 9, fidelity: null, defects: [] }));
    };
    const stored = harness();
    stored.store.putJsonSync("settings/models.json", { "asset-planner": "claude-haiku-5-5" });
    stub();
    await stored.pipeline.createBankCharacter({ name: "Ada", description: "x", pack: "flat-explainer" });
    expect(callsOf("assetPlanner").at(-1)!.args.at(-1)).toMatchObject({ models: { "asset-planner": "claude-haiku-5-5" } });

    const job = harness({ agentDeps: { models: { "asset-planner": "claude-sonnet-5-5" } } });
    job.store.putJsonSync("settings/models.json", { "asset-planner": "claude-haiku-5-5" });
    stub();
    await job.pipeline.createBankCharacter({ name: "Bora", description: "x", pack: "flat-explainer" });
    expect(callsOf("assetPlanner").at(-1)!.args.at(-1)).toMatchObject({ models: { "asset-planner": "claude-sonnet-5-5" } });
  });

  it("kayıtlı OpenAI uyumlu bağlantı (OmniRoute) ve görev yönlendirmesi bankada da uygulanır", async () => {
    const h = harness({ agentDeps: { models: { "vector-designer:character": "openai:omniroute:cc/claude-opus-5-5" } } });
    h.store.putJsonSync("settings/config.json", {
      values: {},
      openaiProviders: [{ id: "omniroute", label: "OmniRoute", baseUrl: "http://localhost:20128", enabled: true, capabilities: { chat: true }, models: { chat: ["cc/claude-opus-5-5", "cc/claude-sonnet-5-5"] }, billing: { kind: "free" }, qualityPrior: 0.8 }],
    });
    h.store.putJsonSync("settings/routing.json", { tasks: { "asset-check": { models: ["openai:omniroute:cc/claude-sonnet-5-5"], allowPaidFallback: false } } });
    onAgent("assetPlanner", () => ({ subject: "a presenter", moved: [], cues: [] }));
    onAgent("vectorDesigner", () => ({ svg: CHARACTER_SVG, realHeight: 1.75, grounded: true }));
    onAgent("assetGuess", () => ({ guess: "a woman", confidence: 8 }));
    onAgent("assetGate", () => ({ recognizable: 9, fidelity: null, defects: [] }));
    await h.pipeline.createBankCharacter({ name: "Ada", description: "x", pack: "flat-explainer" });
    const deps = callsOf("assetGuess").at(-1)!.args.at(-1) as { openaiProviders: { id: string }[]; models: Record<string, string> };
    expect(deps.openaiProviders.map((p) => p.id)).toEqual(["omniroute"]);
    expect(deps.models["asset-guess"]).toBe("openai:omniroute:cc/claude-sonnet-5-5");
    expect(deps.models["asset-gate"]).toBe("openai:omniroute:cc/claude-sonnet-5-5");
    expect((callsOf("vectorDesigner").at(-1)!.args.at(-1) as typeof deps).models["vector-designer:character"]).toBe("openai:omniroute:cc/claude-opus-5-5");
  });
});

describe("karakter bankası: örnek fotoğraflar, reddedilen çizim ve notla düzeltme", () => {
  const photo = async (red: number) => ({ mimeType: "image/png", data: new Uint8Array(await sharp({ create: { width: 2000, height: 100, channels: 3, background: { r: red, g: 0, b: 0 } } }).png().toBuffer()) });
  const stub = (recognizable: number, defects: string[] = [], fidelity = 9) => {
    onAgent("assetPlanner", () => ({ subject: "a traveller", moved: [], cues: [] }));
    onAgent("vectorDesigner", () => ({ svg: CHARACTER_SVG, realHeight: 1.75, grounded: true }));
    onAgent("assetGuess", () => ({ guess: "a man", confidence: 8 }));
    onAgent("assetGate", () => ({ recognizable, fidelity, limbs: 9, defects }));
  };
  const base = { name: "Evliya", description: "gezgin", pack: "flat-explainer" };
  const onlyFile = (h: Harness, suffix: string) => [...h.store.map.keys()].filter((key) => key.startsWith(DIR) && key.endsWith(suffix));

  it("örnekler küçültülüp planlayıcı, tasarımcı ve kapıya ayrı gider; sadakat puanı ve web araması olmaz, anahtar ayrılır", async () => {
    const h = harness();
    // Kapı sadakat verse bile örnekten puan alınmaz.
    stub(9, [], 2);
    const added = await h.pipeline.createBankCharacter({ ...base, examples: [await photo(200)], exampleIdentity: "gallery/a" });
    for (const agent of ["assetPlanner", "vectorDesigner", "assetGate"] as const) {
      const brief = callsOf(agent)[0]!.args[0] as { references?: unknown; examples?: { mimeType: string; data: Uint8Array }[] };
      expect(brief.references).toBeUndefined();
      expect(brief.examples![0]!.mimeType).toBe("image/jpeg");
      expect((await sharp(brief.examples![0]!.data).metadata()).width).toBe(1024);
    }
    expect(refs.find).not.toHaveBeenCalled();
    expect(h.store.json<{ check: { fidelity?: number; passed: boolean } }>(`${added.key}.json`)!.check).toMatchObject({ passed: true });
    expect(h.store.json<{ check: { fidelity?: number } }>(`${added.key}.json`)!.check.fidelity).toBeUndefined();

    // Örnek değişince eski çizim ve plan kullanılmaz.
    const other = await h.pipeline.createBankCharacter({ ...base, examples: [await photo(10)], exampleIdentity: "gallery/b" });
    expect(other.key).not.toBe(added.key);
    expect(callsOf("assetPlanner")).toHaveLength(2);
  });

  it("kapıdan geçemeyen çizimin yanına puanlar ve istek yazılır; düzeltme son denemenin üstünden sürer", async () => {
    const h = harness();
    stub(5, ["arms like tubes"]);
    const imageKey = `gallery/blobs/${"e".repeat(64)}.png`;
    const example = await photo(90);
    h.store.map.set(imageKey, example.data);
    const stored = [{ key: imageKey, mimeType: "image/png" }];
    await expect(h.pipeline.createBankCharacter({ ...base, role: " gezgin ", examples: [example], exampleIdentity: imageKey, request: { characterId: "evliya-1", examples: stored, references: stored, agentModels: { "asset-planner": "claude-haiku-5-5" } } })).rejects.toBeInstanceOf(AssetRejectedError);
    const [rejected] = onlyFile(h, ".rejected.svg");
    const id = rejected!.slice(DIR.length).split(".")[0]!;
    const record = () => h.store.json<any>(`${rejected}.json`)!;
    expect(record().check).toMatchObject({ passed: false, recognizable: 5, defects: ["arms like tubes"], rejectedKey: rejected });
    expect(record().draw).toMatchObject({ role: "gezgin", characterId: "evliya-1", notes: [], examples: stored });

    // Düzeltme de geçemez: aynı anahtara yeni en iyi deneme yazılır, not birikir.
    const designed = callsOf("vectorDesigner").length;
    await expect(h.pipeline.fixBankDrawing(id, "  kollar kalın olsun ")).rejects.toBeInstanceOf(AssetRejectedError);
    const first = callsOf("vectorDesigner")[designed]!.args[0] as { previous?: string; fix?: string; references?: unknown[]; examples?: unknown[] };
    expect(first.previous).toContain("<svg");
    expect(first.fix).toContain("- Human reviewer: kollar kalın olsun");
    expect(first.fix).toContain('"a man"');
    expect(first.fix).toContain("- arms like tubes");
    expect(first.references).toHaveLength(1);
    expect(first.examples).toHaveLength(1);
    expect(record().draw.notes).toEqual(["kollar kalın olsun"]);
    expect(onlyFile(h, ".rejected.svg")).toEqual([rejected]);
    expect(callsOf("assetPlanner")).toHaveLength(1);
    expect(callsOf("assetPlanner")[0]!.args.at(-1)).toBeDefined();

    stub(9);
    const fixed = await h.pipeline.fixBankDrawing(id);
    expect(fixed.characterId).toBe("evliya-1");
    expect(fixed.character).toMatchObject({ key: `${DIR}${id}.svg`, role: "gezgin", bank: true });
    expect((callsOf("vectorDesigner").at(-1)!.args.at(-1) as { models: object }).models).toMatchObject({ "asset-planner": "claude-haiku-5-5" });
    await expect(h.pipeline.fixBankDrawing(id)).rejects.toThrow("Bu çizim zaten karakter bankasında.");
  });

  it("uzuvdan kalan çizimde kol ve bacaklar baştan istenir, kontur koddan gelir ve uzun not kesilmeden reddedilir", async () => {
    const h = harness();
    const limb = (side: string) => `<g id="arm-${side}"><path d="M1,1L2,2Z" fill="#c33"/><g id="forearm-${side}"><path d="M1,1L2,2Z" fill="#c33"/></g></g>`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 760">${["leg-l", "leg-r", "body", "head"].map((id) => `<g id="${id}"><path d="M0,0Z" fill="#333"/></g>`).join("")}${limb("l")}${limb("r")}</svg>`;
    stub(9);
    onAgent("vectorDesigner", () => ({ svg, realHeight: 1.75, grounded: true }));
    onAgent("assetGate", () => ({ recognizable: 9, fidelity: 9, limbs: 5, defects: ["tube arms"] }));
    await expect(h.pipeline.createBankCharacter({ ...base, pack: "ottoman-miniature" })).rejects.toThrow("uzuvlar 5/10; uzuvlar eşiğin altında (en az 7)");
    const briefs = () => callsOf("vectorDesigner").map((call) => call.args[0] as { previous?: string; rebuildLimbs?: boolean });
    expect(briefs().map((brief) => brief.rebuildLimbs)).toEqual([false, true, true]);
    // Tasarımcı kodun eklediği kontur kopyalarını görmez; saklanan çizimde kopya vardır.
    expect(briefs()[1]!.previous).not.toContain("weld-");
    const [rejected] = onlyFile(h, ".rejected.svg");
    expect(new TextDecoder().decode(h.store.map.get(rejected!)!)).toContain('id="weld-arm-l"');

    const id = rejected!.slice(DIR.length).split(".")[0]!;
    await expect(h.pipeline.fixBankDrawing(id, "x".repeat(2001))).rejects.toThrow("Not çok uzun: 2001 karakter. En fazla 2000 karakter yazılabilir.");
    const designed = briefs().length;
    await expect(h.pipeline.fixBankDrawing(id, "x".repeat(2000))).rejects.toBeInstanceOf(AssetRejectedError);
    // Notla düzeltmenin ilk çizimi de uzuvları baştan ister (kayıttaki uzuv notu düşük).
    expect(briefs()[designed]).toMatchObject({ rebuildLimbs: true });
    expect(briefs()[designed]!.previous).not.toContain("weld-");
  });

  it("bulunamayan çizim ve silinmiş örnek düzeltilemez; kaydı olmayan eski çizim de notsuz sürdürülür", async () => {
    const h = harness();
    await expect(h.pipeline.fixBankDrawing("f".repeat(32))).rejects.toThrow("Reddedilen çizim bulunamadı");
    stub(5);
    const gone = [{ key: `gallery/blobs/${"9".repeat(64)}.png`, mimeType: "image/png" }];
    await expect(h.pipeline.createBankCharacter({ ...base, request: { examples: gone } })).rejects.toBeInstanceOf(AssetRejectedError);
    const [rejected] = onlyFile(h, ".rejected.svg");
    const id = rejected!.slice(DIR.length).split(".")[0]!;
    await expect(h.pipeline.fixBankDrawing(id)).rejects.toThrow(gone[0]!.key);

    const { check: _check, draw: _draw, ...legacy } = h.store.json<any>(`${rejected}.json`)!;
    h.store.putJsonSync(`${rejected}.json`, legacy);
    stub(9);
    await expect(h.pipeline.fixBankDrawing(id)).resolves.toMatchObject({ character: { name: "Evliya" }, characterId: undefined });
  });
});

describe("karakter bankası: hazır çizimi içe alma", () => {
  const base = { name: "Ada", description: "young host", pack: "office-comedy" };
  const voices = { tr: { providerId: "openai:ses:model", voiceId: "abc" } };
  const gate = (recognizable: number, defects: string[] = []) => {
    onAgent("assetGuess", () => ({ guess: "a woman", confidence: 8 }));
    onAgent("assetGate", () => ({ recognizable, fidelity: null, limbs: 9, defects }));
  };
  /** İskeletli, 400×800 tuvalli hazır çizim. */
  const DRAWING = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 800">${["leg-l", "leg-r", "body", "arm-l", "arm-r", "head"].map((id) => `<g id="${id}"><rect x="10" y="10" width="20" height="20" fill="#333333"/></g>`).join("")}</svg>`;

  it("yeniden çizmeden kapıdan geçirir; boy, oran, sesler ve banka kimliği yazılır; aynı dosya kapıyı yeniden çalıştırmaz", async () => {
    const h = harness();
    gate(9);
    const added = await h.pipeline.importBankCharacter({ ...base, role: " sunucu ", svg: DRAWING, voices });
    expect(added).toMatchObject({ name: "Ada", role: "sunucu", bank: true, pack: "office-comedy", voices });
    expect(callsOf("vectorDesigner")).toEqual([]);
    const meta = JSON.parse(textOf(h, `${added.key}.json`)) as Record<string, any>;
    expect(meta).toMatchObject({ realHeight: 1.7, grounded: true, proportion: "bigHead", check: { passed: true, recognizable: 9, limbs: 9, attempts: 1 } });
    expect(textOf(h, added.key)).toContain('id="arm-l"');
    expect(h.logs.join("\n")).toContain("Ada: çizim bankaya alındı");

    // İkinci alışta kapı çalışmaz; verilmeyen sesler ve bölüm geçmişi korunur.
    h.store.putJsonSync(`${added.key}.json`, { ...meta, identity: { ...meta.identity, episodes: ["e1"], mascotOf: ["Seri"] } });
    resetFakes();
    const again = await h.pipeline.importBankCharacter({ ...base, name: "Ada K", svg: DRAWING, height: 1.2 });
    expect(again).toMatchObject({ key: added.key, name: "Ada K", voices, episodes: ["e1"], mascotOf: ["Seri"] });
    expect(callsOf("assetGate")).toEqual([]);
    expect(JSON.parse(textOf(h, `${added.key}.json`))).toMatchObject({ realHeight: 1.2 });
  });

  it("başka paketin iskeletinde büyük baş oranı yazılmaz", async () => {
    const h = harness();
    gate(9);
    const added = await h.pipeline.importBankCharacter({ ...base, pack: "flat-explainer", lineStyle: "ink", svg: DRAWING });
    expect(JSON.parse(textOf(h, `${added.key}.json`))).not.toHaveProperty("proportion");
    expect(added.lineStyle).toBe("ink");
    expect(added.voices).toBeUndefined();
  });

  it("tuvali ya da iskeleti uymayan dosya ajan çağırmadan reddedilir", async () => {
    const h = harness();
    await expect(h.pipeline.importBankCharacter({ ...base, svg: DRAWING.replace("0 0 400 800", "0 0 300 800") })).rejects.toThrow("0 0 300 800");
    await expect(h.pipeline.importBankCharacter({ ...base, svg: DRAWING.replace(' viewBox="0 0 400 800"', ' width="300" height="800"') })).rejects.toThrow("0 0 300 800");
    await expect(h.pipeline.importBankCharacter({ ...base, svg: DRAWING.replace('id="leg-r"', 'id="x"') })).rejects.toThrow("iskelet parçası eksik: leg-r");
    expect(callsOf("assetGate")).toEqual([]);
  });

  it("kapıdan geçemeyen çizim bankaya girmez, reddedilenlerde durur", async () => {
    const h = harness();
    gate(3, ["belirsiz"]);
    await expect(h.pipeline.importBankCharacter({ ...base, svg: DRAWING, role: "sunucu" })).rejects.toThrow(/kalite kapısından geçemedi[\s\S]*belirsiz/);
    expect(await listLibraryCharacters(h.store)).toEqual([]);
    const [rejected] = await listRejectedDrawings(h.store);
    expect(rejected).toMatchObject({ name: "Ada", role: "sunucu" });
    gate(3);
    await expect(h.pipeline.importBankCharacter({ ...base, svg: DRAWING })).rejects.toThrow("Kusurlar: -");
  });
});

