import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_REALISTIC_STYLE_ID, styleFromPack, stylePackOf } from "@ys/core";
import type { CastOut } from "@ys/agents";
import type { EpisodeState } from "../src/index.ts";
import { callsOf, onAgent, refs, resetFakes } from "./pipeline-fakes.ts";
import { CAST, harness, makeState, SCRIPT, STYLE, type Harness } from "./pipeline-harness.ts";
import { png, putReadyCard } from "./card-fixtures.ts";

vi.mock("@ys/agents", async (orig) => (await import("./pipeline-fakes.ts")).mockAgents(await orig()));
vi.mock("@ys/video/render", async () => (await import("./pipeline-fakes.ts")).renderModule());
vi.mock("../src/reference.ts", async (orig) => {
  const f = await import("./pipeline-fakes.ts");
  return { ...(await orig<object>()), findReferences: (...a: any[]) => f.refs.find(...a), findVectorSources: (...a: any[]) => f.refs.vectors(...a), rasterizeSvg: (...a: any[]) => f.refs.rasterize(...a) };
});

/** Kimlik kartlı karakterler gerçekçi (raster) hatta: kadro, konsept (çizilmez) ve her karede kart referansları. Sahte ajan ve geçit. */

const beforeCast = (input: object = {}, extra: Partial<EpisodeState> = {}) =>
  makeState({ motionMode: "still", ...input }, { style: STYLE, script: SCRIPT, done: { style: "x", story: "x", script: "x" }, approvals: { script: "x" }, ...extra });

const shot = (id: string, extra: object = {}) =>
  ({ id, sceneId: "s1", startMs: 0, endMs: 3000, kind: "still_motion", imagePrompt: `prompt ${id}`, motionPrompt: "m", camera: "static", characterIds: [], locationId: "", ...extra }) as never;

beforeEach(() => {
  resetFakes();
  refs.find.mockResolvedValue({ images: [], sources: [], keys: [] });
});

async function twoCards(h: Harness) {
  return { elif: await putReadyCard(h.store, "Elif"), kaan: await putReadyCard(h.store, "Kaan") };
}

describe("kadro", () => {
  it("kartlı karakterler kadroya yeniden çizilmeden girer; casting onları uydurmaz; kart bağı state.cardCast'te", async () => {
    const h = harness();
    const { elif, kaan } = await twoCards(h);
    onAgent("castingDirector", () => CAST);
    const id = await h.seed(beforeCast({ cardCharacters: [elif.id, kaan.id, elif.id] }));
    const state = await h.pipeline.run(id, { only: "cast" });
    expect(callsOf("castingDirector")[0]!.args[4]).toEqual([
      { name: "Elif", role: "recurring character with a fixed identity card" },
      { name: "Kaan", role: "recurring character with a fixed identity card" },
    ]);
    expect(state.cast!.characters.map((c) => [c.id, c.name, c.kind])).toEqual([["c1", "Rider", "person"], ["c2", "Elif", "person"], ["c3", "Kaan", "person"]]);
    expect(state.cast!.characters[1]).toMatchObject({ visualDescription: "Elif look. mole on left cheek", scenes: ["s1", "s2"] });
    expect(state.cardCast).toEqual({ c2: elif.id, c3: kaan.id });
    expect(h.logs).toContain("Gerçekçi görünümden kadroya: Elif, Kaan");
  });

  it("casting aynı adlı karakteri kendi eklediyse yeni giriş açılmaz, kart onun üzerine bağlanır", async () => {
    const h = harness();
    const { elif } = await twoCards(h);
    const cast = { ...CAST, characters: [{ id: "c1", name: "elif", kind: "person", role: "r", visualDescription: "invented", scenes: ["s1"] }] } as CastOut;
    onAgent("castingDirector", () => cast);
    const id = await h.seed(beforeCast({ cardCharacters: [elif.id] }));
    const state = await h.pipeline.run(id, { only: "cast" });
    expect(state.cast!.characters).toHaveLength(1);
    expect(state.cardCast).toEqual({ c1: elif.id });
    expect(h.logs.some((l) => l.startsWith("Kimlik kartından kadroya"))).toBe(false);
  });

  it("kartlı karakter, castingin kullandığı kimliği atlayıp ilk boş kimliği alır", async () => {
    const h = harness();
    const { elif } = await twoCards(h);
    const cast = { ...CAST, characters: [{ id: "c2", name: "Rider", kind: "person", role: "r", visualDescription: "young rider", scenes: ["s1"] }] } as CastOut;
    onAgent("castingDirector", () => cast);
    const state = await h.pipeline.run(await h.seed(beforeCast({ cardCharacters: [elif.id] })), { only: "cast" });
    expect(state.cast!.characters.map((c) => [c.id, c.name])).toEqual([["c2", "Rider"], ["c3", "Elif"]]);
    expect(state.cardCast).toEqual({ c3: elif.id });
  });

  it("kart seçilmediyse kadro eskisi gibi, cardCast boş kalır", async () => {
    const h = harness();
    onAgent("castingDirector", () => CAST);
    const state = await h.pipeline.run(await h.seed(beforeCast()), { only: "cast" });
    expect(state.cardCast).toEqual({});
    expect(callsOf("castingDirector")[0]!.args[4]).toEqual([]);
  });

  it("kart yoksa aşama yerelleştirilmiş hatayla durur", async () => {
    const h = harness();
    const draft = await new (await import("../src/characters.ts")).CharacterRepository(h.store).create({ name: "Taslak", description: "kart yok" });
    onAgent("castingDirector", () => CAST);
    const id = await h.seed(beforeCast({ cardCharacters: [draft.id] }));
    await expect(h.pipeline.run(id, { only: "cast" })).rejects.toThrow(/gerçekçi görünümünde kullanılabilir bir ön görünüş yok/);
    // Hata önbellekte kalmaz: kart onaylanınca aynı bölümde yeniden denenir.
    await expect(h.pipeline.run(id, { only: "cast" })).rejects.toThrow(/gerçekçi görünümünde kullanılabilir bir ön görünüş yok/);
  });
});

describe("konsept", () => {
  it("kartlı karakter t2i ile çizilmez: aday ve seçim kartın ön görünüşü; diğerleri eskisi gibi çizilir", async () => {
    const h = harness();
    const { elif } = await twoCards(h);
    const id = await h.seed(beforeCast({ cardCharacters: [elif.id] }, {
      cast: { ...CAST, characters: [...CAST.characters, { id: "c2", name: "Elif", kind: "person", role: "r", visualDescription: "x", scenes: ["s1"] }] } as CastOut,
      cardCast: { c2: elif.id },
    }));
    const state = await h.pipeline.run(id, { only: "concept" });
    const front = state.concept!.selected.c2!;
    expect(front.key).toMatch(/^gallery\/blobs\//);
    expect(state.concept!.candidates.c2).toEqual([front]);
    // c1 (kartsız) 3 aday, l1 2 aday çizildi; c2 için istek yok.
    expect(state.concept!.candidates.c1).toHaveLength(3);
    expect(h.gateway.requests.filter((r) => r.run.refId === "c2")).toHaveLength(0);
  });

  it("kartın görselleri silinmişse konsept hata verir", async () => {
    const h = harness();
    const { elif } = await twoCards(h);
    const id = await h.seed(beforeCast({ cardCharacters: [elif.id] }, { cast: CAST, cardCast: { c1: elif.id } }));
    // Galeri görselleri silinmişse kart yüklenemez ve konsept yerelleştirilmiş hatayla durur.
    for (const key of [...h.store.map.keys()].filter((k) => k.startsWith("gallery/blobs/"))) h.store.map.delete(key);
    await expect(h.pipeline.run(id, { only: "concept" })).rejects.toThrow();
  });
});

describe("kareler", () => {
  async function ready(h: Harness, input: object = {}, extra: Partial<EpisodeState> = {}) {
    const { elif, kaan } = await twoCards(h);
    h.store.map.set("assets/c1.png", await png("#a63"));
    h.store.map.set("assets/l1.png", await png("#888", 1600, 900));
    const cast = {
      characters: [
        { id: "c1", name: "Rider", kind: "person", role: "r", visualDescription: "young rider", scenes: ["s1"] },
        { id: "c2", name: "Elif", kind: "person", role: "r", visualDescription: "x", scenes: ["s1"] },
        { id: "c3", name: "Kaan", kind: "person", role: "r", visualDescription: "x", scenes: ["s1"] },
      ],
      locations: CAST.locations,
    } as CastOut;
    const selected = { c1: { key: "assets/c1.png", mimeType: "image/png" }, l1: { key: "assets/l1.png", mimeType: "image/png" } };
    const id = await h.seed(makeState({ motionMode: "still", qa: false, cardCharacters: [elif.id, kaan.id], ...input }, { style: STYLE, cast, cardCast: { c2: elif.id, c3: kaan.id }, concept: { candidates: {}, selected }, ...extra }));
    return { id, elif, kaan };
  }
  const withLimit = (h: Harness, limit: number | undefined) => ((h.gateway as any).refLimit = vi.fn(async () => limit));

  it("sağlayıcı sınırı 3: kart görselleri çekime göre seçilir, JPEG'e küçülür, plan state.refPlans'e yazılır", async () => {
    const h = harness();
    const lim = withLimit(h, 3);
    const { id } = await ready(h, {}, { shots: [shot("a", { characterIds: ["c2"], locationId: "l1", imagePrompt: "she stands in profile by the window" })] });
    const state = await h.pipeline.run(id, { only: "keyframes" });
    const req = h.gateway.requests.find((r) => r.run.refId === "a")!.req;
    expect(req.capability).toBe("i2i_multiref");
    expect(req.refs!.map((r) => r.role)).toEqual(["character", "character", "location"]);
    expect(req.refs!.every((r) => r.mimeType === "image/jpeg")).toBe(true);
    expect((await sharp(req.refs![0]!.bytes).metadata()).format).toBe("jpeg");
    expect(req.prompt).toContain("[1] Character B (character: keep face, hair, body and clothing exactly as in the reference; side view)");
    expect(req.prompt).toContain("Do not add watermarks");
    expect(state.refPlans!.a).toMatchObject({ mode: "single", limit: 3, sent: 3 });
    expect(lim).toHaveBeenCalledWith(expect.objectContaining({ capability: "i2i_multiref", prompt: "" }), expect.objectContaining({ tier: "economy" }));
    expect(h.logs.some((l) => l.includes("Kare a: single, 3/3 referans"))).toBe(true);
  });

  it("sınır 1: iki karakter tek ortak sayfa olarak gider", async () => {
    const h = harness();
    withLimit(h, 1);
    const { id } = await ready(h, { providerId: "p:x" }, { shots: [shot("a", { characterIds: ["c2", "c3"], locationId: "l1" })] });
    const state = await h.pipeline.run(id, { only: "keyframes" });
    const req = h.gateway.requests.find((r) => r.run.refId === "a")!.req;
    expect(req.refs).toHaveLength(1);
    expect(state.refPlans!.a!.mode).toBe("shared-sheet");
    expect(((h.gateway as any).refLimit as any).mock.calls[0][0].providerId).toBe("p:x");
  });

  it("sınır öğrenilemezse (sağlayıcı yok ya da geçitte yöntem yok) varsayılan 3", async () => {
    const h = harness();
    const { id } = await ready(h, {}, { shots: [shot("a", { characterIds: ["c2"] })] });
    expect((await h.pipeline.run(id, { only: "keyframes" })).refPlans!.a!.limit).toBe(3);
    const h2 = harness();
    withLimit(h2, undefined);
    const ready2 = await ready(h2, {}, { shots: [shot("a", { characterIds: ["c2"] })] });
    expect((await h2.pipeline.run(ready2.id, { only: "keyframes" })).refPlans!.a!.limit).toBe(3);
  });

  it("karma çekim: kartsız karakter seçili konsept görseliyle girer; kadroda olmayan ve konseptsiz karakter atlanır", async () => {
    const h = harness();
    withLimit(h, 4);
    const { id } = await ready(h, { tier: "premium" }, { shots: [shot("a", { characterIds: ["c2", "c1", "cX", "c3"], locationId: "l1" })] });
    const state = await h.pipeline.run(id, { only: "keyframes" });
    const req = h.gateway.requests.find((r) => r.run.refId === "a")!.req;
    expect(req.quality).toBe("hero");
    expect(state.refPlans!.a!.items.some((x) => x.endsWith(":concept"))).toBe(true);
    expect(req.refs!.length).toBeLessThanOrEqual(4);
  });

  it("konsept görseli olmayan kartsız karakter ve görselsiz mekân atlanır", async () => {
    const h = harness();
    withLimit(h, 3);
    const { id } = await ready(h, {}, { shots: [shot("a", { characterIds: ["c2", "c1"], locationId: "l1" })] });
    const state = await h.load(id);
    state.concept!.selected = {};
    await h.pipeline.save(state);
    const done = await h.pipeline.run(id, { only: "keyframes" });
    expect(done.refPlans!.a!.items.every((x) => !x.endsWith(":concept") && !x.startsWith("location"))).toBe(true);
  });

  it("konsept ya da kadro kaydı olmayan bölümde de kareler üretilir; referans uydurulmaz", async () => {
    for (const missing of ["concept", "cast"] as const) {
      const h = harness();
      withLimit(h, 3);
      const { id } = await ready(h, {}, { shots: [shot("a", { characterIds: ["c2", "c1"], locationId: "l1" })] });
      const state = await h.load(id);
      delete state[missing];
      await h.pipeline.save(state);
      const done = await h.pipeline.run(id, { only: "keyframes" });
      const items = done.refPlans!.a!.items;
      expect(items.every((x) => !x.endsWith(":concept") && !x.startsWith("location"))).toBe(true);
      expect(items.length > 0).toBe(missing === "concept");
    }
  });

  it("kartlı karakter yoksa eski davranış: seçili konsept görselleri, plan yazılmaz", async () => {
    const h = harness();
    const { id } = await ready(h, {}, { cardCast: {}, shots: [shot("a", { characterIds: ["c1"], locationId: "l1" })] });
    const state = await h.pipeline.run(id, { only: "keyframes" });
    expect(state.refPlans).toBeUndefined();
    expect(h.gateway.requests.find((r) => r.run.refId === "a")!.req.prompt).toContain("Reference images in order: [1] Character A");
  });

  it("konsept deneme kareleri de kartları kullanır", async () => {
    const h = harness();
    withLimit(h, 3);
    const { id } = await ready(h, {}, { script: SCRIPT });
    const loaded = await h.load(id);
    loaded.concept!.selected.c2 = loaded.concept!.selected.c1!;
    loaded.concept!.selected.c3 = loaded.concept!.selected.c1!;
    await h.pipeline.save(loaded);
    const state = await h.pipeline.previewConcept(id, 1);
    expect(state.concept!.previews).toHaveLength(1);
    expect(state.refPlans!.s1).toMatchObject({ mode: "single", sent: 3, locationDropped: true });
  });
});

describe("kimlik denetimi", () => {
  async function ready(h: Harness, extra: Partial<EpisodeState> = {}, input: object = {}) {
    const elif = await putReadyCard(h.store, "Elif");
    h.store.map.set("assets/l1.png", await png("#888", 1600, 900));
    h.store.map.set("assets/c1.png", await png("#a63"));
    const cast = {
      characters: [
        { id: "c1", name: "Rider", kind: "person", role: "r", visualDescription: "young rider", scenes: ["s1"] },
        { id: "c2", name: "Elif", kind: "person", role: "r", visualDescription: "auburn hair, green eyes", scenes: ["s1"] },
      ],
      locations: CAST.locations,
    } as CastOut;
    const selected = { c1: { key: "assets/c1.png", mimeType: "image/png" }, l1: { key: "assets/l1.png", mimeType: "image/png" } };
    return h.seed(makeState({ motionMode: "still", cardCharacters: [elif.id], ...input }, { style: STYLE, cast, cardCast: { c2: elif.id }, concept: { candidates: {}, selected }, shots: [shot("a", { characterIds: ["c2"], locationId: "l1", description: "Elif at the window" })], ...extra }));
  }
  const inspector = () => onAgent("frameInspector", () => ({ score: 9, issues: [], fix: "" }));
  const verdict = (score: number, present = true, differences: string[] = ["hair is black, reference is auburn"]) => ({ characters: [{ name: "Elif", present, score, differences }], fix: "keep Elif's auburn hair" });

  it("kimlik tutmayan kare, denetçinin önerisiyle yeniden çizilir; geçen deneme tutulur ve puanlar kaydedilir", async () => {
    const h = harness();
    inspector();
    let n = 0;
    onAgent("identityChecker", () => (n++ === 0 ? verdict(4) : verdict(9, true, [])));
    const state = await h.pipeline.run(await ready(h), { only: "keyframes" });
    expect(state.qa!.a).toMatchObject({ passed: true, attempts: 2, score: 9, identity: [{ name: "Elif", present: true, score: 9 }] });
    const prompts = h.gateway.requests.filter((r) => r.run.refId === "a").map((r) => r.req.prompt!);
    expect(prompts).toHaveLength(2);
    // Çizim modeline gerçek ad gitmez: denetçinin notundaki ad da takma adla değişir.
    expect(prompts[1]).toContain("keep Character B's auburn hair");
    expect(prompts[1]).toContain("Avoid: Character B: hair is black, reference is auburn");
    const call = callsOf("identityChecker")[0]!.args[0] as { characters: { name: string; description: string; sheet: { mimeType: string } }[]; description: string };
    expect(call.characters).toEqual([expect.objectContaining({ name: "Elif", description: "auburn hair, green eyes" })]);
    expect(call.characters[0]!.sheet.mimeType).toBe("image/jpeg");
    expect(call.description).toBe("Elif at the window");
  });

  it("kare denetimi 1 hak verse de kimlik için en çok 2 yeniden çizim (3 deneme); hak bitince en iyisi tutulur ve zayıf kimlik günlüğe yazılır", async () => {
    const h = harness();
    inspector();
    const scores = [3, 5, 6];
    onAgent("identityChecker", () => verdict(scores.shift()!));
    const state = await h.pipeline.run(await ready(h), { only: "keyframes" });
    expect(h.gateway.requests.filter((r) => r.run.refId === "a")).toHaveLength(3);
    expect(state.qa!.a).toMatchObject({ passed: false, attempts: 3, score: 6 });
    expect(state.keyframes!.a!.key).toMatch(/a-2\.png$/);
    expect(h.logs.some((l) => l.includes("Kare a: kimlik zayıf (Elif 6/10)"))).toBe(true);
  });

  it("karede olmayan karakter cezalanmaz; boş fark listesinde genel not konur", async () => {
    const h = harness();
    inspector();
    onAgent("identityChecker", () => verdict(0, false));
    const state = await h.pipeline.run(await ready(h), { only: "keyframes" });
    expect(state.qa!.a).toMatchObject({ passed: true, attempts: 1, identity: [{ name: "Elif", present: false, score: 10 }] });
    const h2 = harness();
    inspector();
    onAgent("identityChecker", () => verdict(2, true, []));
    const state2 = await h2.pipeline.run(await ready(h2), { only: "keyframes" });
    expect(state2.qa!.a!.issues.map((i) => i.detail)).toContain("Elif: does not match the reference sheet");
  });

  it("kimlik denetçisi çökerse günlüğe yazılır, kare denetimi geçerli kalır", async () => {
    const h = harness();
    inspector();
    onAgent("identityChecker", () => {
      throw new Error("ajan kapalı");
    });
    const state = await h.pipeline.run(await ready(h), { only: "keyframes" });
    expect(state.qa!.a).toMatchObject({ passed: true, attempts: 1 });
    expect(state.qa!.a!.identity).toBeUndefined();
    expect(h.logs.some((l) => l.includes("kimlik denetimi yapılamadı (ajan kapalı)"))).toBe(true);
  });

  it("kartlı karakter olmayan çekimde kimlik ajanı çağrılmaz; denetim kapalıysa hiç", async () => {
    const h = harness();
    inspector();
    onAgent("identityChecker", () => verdict(9));
    await h.pipeline.run(await ready(h, { shots: [shot("b", { characterIds: ["c1"], locationId: "l1" })] }), { only: "keyframes" });
    expect(callsOf("identityChecker")).toHaveLength(0);
    const h2 = harness();
    onAgent("identityChecker", () => verdict(9));
    await h2.pipeline.run(await ready(h2, {}, { qa: false }), { only: "keyframes" });
    expect(callsOf("identityChecker")).toHaveLength(0);
  });

  it("kart sayfası bölüm boyunca bir kez kurulur; kurulamazsa sonraki çekim yeniden dener", async () => {
    const h = harness();
    inspector();
    onAgent("identityChecker", () => verdict(9, true, []));
    const id = await ready(h, { shots: [shot("a", { characterIds: ["c2"], locationId: "l1" }), shot("b", { characterIds: ["c2"], locationId: "l1" })] });
    await h.pipeline.run(id, { only: "keyframes" });
    const sheets = callsOf("identityChecker").map((c) => (c.args[0] as { characters: { sheet: unknown }[] }).characters[0]!.sheet);
    expect(sheets[0]).toBe(sheets[1]);
  });

  it("sayfa kurulamayan karakter önbellekte kalmaz: kart hazır olunca kurulur", async () => {
    const h = harness();
    const elif = await putReadyCard(h.store, "Elif");
    const sheet = (id: string) => (h.pipeline as unknown as { identitySheet(id: string): Promise<{ mimeType: string }> }).identitySheet(id);
    const realGet = h.store.get.bind(h.store);
    const get = vi.spyOn(h.store, "get").mockRejectedValue(new Error("disk"));
    await expect(sheet(elif.id)).rejects.toThrow();
    get.mockImplementation(realGet);
    expect((await sheet(elif.id)).mimeType).toBe("image/jpeg");
    get.mockRestore();
  });

  describe("klip kimlik denetimi", () => {
    async function clipState(h: Harness, input: object = {}, extra: Partial<EpisodeState> = {}) {
      h.store.map.set("assets/kf.png", await png("#444"));
      return ready(h, { shots: [shot("a", { kind: "ai_clip", characterIds: ["c2"], locationId: "l1" })], keyframes: { a: { key: "assets/kf.png", mimeType: "image/png" } } as never, ...extra }, input);
    }
    const frame = async () => new Uint8Array(await sharp({ create: { width: 8, height: 8, channels: 3, background: "#fff" } }).jpeg().toBuffer());

    it("son kare kimliği tutarsa klip korunur; tutmazsa atılır ve çekim resim kalır", async () => {
      const calls: number[] = [];
      const h = harness({ clipFrame: async (_b, ext, sec) => (calls.push(sec), ext, frame()) });
      onAgent("identityChecker", () => verdict(9, true, []));
      let state = await h.pipeline.run(await clipState(h), { only: "clips" });
      expect(state.clips!.a).toBeTruthy();
      expect(calls).toHaveLength(1);
      const h2 = harness({ clipFrame: async () => frame() });
      onAgent("identityChecker", () => verdict(3));
      state = await h2.pipeline.run(await clipState(h2), { only: "clips" });
      expect(state.clips!.a).toBeUndefined();
      expect(h2.logs.some((l) => l.includes("klip atıldı"))).toBe(true);
    });

    it("denetim çalışmazsa klip korunur; kartsız çekimde ve qa kapalıyken denetim yok", async () => {
      const h = harness({ clipFrame: async () => { throw new Error("ffmpeg yok"); } });
      onAgent("identityChecker", () => verdict(1));
      let state = await h.pipeline.run(await clipState(h), { only: "clips" });
      expect(state.clips!.a).toBeTruthy();
      expect(h.logs.some((l) => l.includes("kimlik denetimi yapılamadı (ffmpeg yok)"))).toBe(true);
      const h2 = harness({ clipFrame: async () => frame() });
      state = await h2.pipeline.run(await clipState(h2, { qa: false }), { only: "clips" });
      expect(state.clips!.a).toBeTruthy();
      const h3 = harness({ clipFrame: async () => frame() });
      state = await h3.pipeline.run(await clipState(h3, {}, { cardCast: {} }), { only: "clips" });
      expect(state.clips!.a).toBeTruthy();
      expect(callsOf("identityChecker")).toHaveLength(0);
    });

    it("varsayılan kare çıkarıcı webm uzantısını da seçer (ffmpeg olmadan hata günlüğe düşer, klip kalır)", async () => {
      const h = harness();
      onAgent("identityChecker", () => verdict(1));
      const state = await h.pipeline.run(await clipState(h), { only: "clips" });
      expect(state.clips!.a).toBeTruthy();
    });
  });

  it("stili karttan kilitle: karakterin kayıtlı stili bölüm stilinin ön ekinin yerine geçer", async () => {
    const h = harness();
    inspector();
    onAgent("identityChecker", () => verdict(9, true, []));
    const id = await ready(h);
    const { CharacterRepository } = await import("../src/characters.ts");
    const repo = new CharacterRepository(h.store);
    const c = (await repo.list())[0]!;
    await repo.update(c.id, { artStyle: "  photoreal film still  " });
    await h.pipeline.run(id, { only: "keyframes" });
    expect(h.gateway.requests.find((r) => r.run.refId === "a")!.req.prompt).toMatch(/^photoreal film still\./);
  });
  it("uses the realistic pack prefix even when a card has a drawing style", async () => {
    const h = harness();
    inspector();
    onAgent("identityChecker", () => verdict(9, true, []));
    const style = styleFromPack(stylePackOf(DEFAULT_REALISTIC_STYLE_ID)!);
    const id = await ready(h, { style }, { look: "realistic" });
    const repo = new (await import("../src/characters.ts")).CharacterRepository(h.store);
    for (const character of await repo.list()) await repo.update(character.id, { artStyle: "flat cartoon" });
    await h.pipeline.run(id, { only: "keyframes" });
    expect(h.gateway.requests.find((r) => r.run.refId === "a")!.req.prompt?.startsWith(style.promptPrefix)).toBe(true);
  });

});
