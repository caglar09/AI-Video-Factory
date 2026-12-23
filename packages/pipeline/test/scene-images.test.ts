import { beforeEach, describe, expect, it, vi } from "vitest";
import { GalleryItem, msg, trText } from "@ys/core";
import { redrawShots, replanShots, setArchiveShot, setShotImage, setShotMotion } from "../src/actions.ts";
import { previewNarrationEdit } from "../src/editing.ts";
import { estimateEpisode } from "../src/estimate.ts";
import { loadSceneImages, loadShotImage, placeSceneImages, readSceneImages, shotImageOf, type SceneImage } from "../src/scene-images.ts";
import type { EpisodeState, PlannedShotState, ShotImage } from "../src/state.ts";
import { styleSamples } from "../src/style-comparison.ts";
import { buildTimeline } from "../src/timing.ts";
import { callsOf, onAgent, render, resetFakes, scored } from "./pipeline-fakes.ts";
import { CAST, harness, makeState, MemStore, scene, SCRIPT, STYLE, voiceOf, vshot, type Harness } from "./pipeline-harness.ts";

vi.mock("@ys/agents", async (orig) => (await import("./pipeline-fakes.ts")).mockAgents(await orig()));
vi.mock("@ys/video/render", async () => (await import("./pipeline-fakes.ts")).renderModule());
vi.mock("@ys/video/lint", () => ({ lintShot: () => [] }));

/*
 * Resmi videoda sahne yapmak (plan §7.11): yönetmenin seçtiği ve seçmediği resim, çizgi ve gerçek görüntülü video,
 * Önizleme'den değiştirme. Ajanlar, ağ geçidi ve Remotion sahtedir; resim üretilmez.
 */

const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const FRAME = { width: 1920, height: 1080 };

function gallery(store: MemStore, n: number, extra: Partial<GalleryItem> = {}): GalleryItem {
  const item = GalleryItem.parse({
    id: uid(n), media: "image", key: `gallery/blobs/${String(n).repeat(64).slice(0, 64)}.png`, mimeType: "image/png", width: 1600, height: 900, bytes: 4,
    source: { kind: "photo", projectId: "projesiz", workId: "w", stage: "generate" }, characterIds: [], tags: [], createdAt: "2026-12-23T00:00:00.000Z", ...extra,
  });
  store.putJsonSync(`gallery/items/${item.id}.json`, item);
  store.putText(item.key, `resim ${n}`);
  return item;
}

const image = (n: number, extra: Partial<ShotImage> = {}): ShotImage => ({ itemId: uid(n), key: `k${n}`, mimeType: "image/png", fit: "cover", ...extra });
const pictures = (...abouts: string[]): SceneImage[] => abouts.map((about, i) => ({ n: i + 1, image: image(i + 1, { about }) }));
const shot = (id: string, extra: Partial<PlannedShotState> = {}): PlannedShotState => ({
  id, sceneId: id.split("-")[0]!, kind: "still_motion", startMs: 0, endMs: 3000, description: "", imagePrompt: "", motionPrompt: "", camera: "push_in", ...extra,
});

beforeEach(() => resetFakes());

describe("istekteki resimler", () => {
  it("kimliği, notu, sayısı ve türü denetlenir; boş liste yok sayılır", async () => {
    const store = new MemStore();
    gallery(store, 1);
    gallery(store, 2, { media: "svg", mimeType: "image/svg+xml", key: `gallery/blobs/${"b".repeat(64)}.svg` });
    const read = (raw: unknown, supported = true) => readSceneImages(store, raw, supported);
    expect(await read(undefined)).toBeUndefined();
    expect(await read([], false)).toBeUndefined();
    expect(await read([{ itemId: uid(1), note: "  açılışta " }])).toEqual([{ itemId: uid(1), note: "açılışta" }]);
    expect(await read([{ itemId: uid(1), note: " " }])).toEqual([{ itemId: uid(1) }]);
    const refused = async (raw: unknown, key: Parameters<typeof msg>[0], supported = true) =>
      await expect(read(raw, supported)).rejects.toThrow(trText(msg(key, { max: key === "api.sceneImages.note" ? 200 : 6 } as never)));
    await refused([{ itemId: uid(1) }], "api.sceneImages.unsupported", false);
    await refused("resim", "api.sceneImages.invalid");
    await refused(Array.from({ length: 7 }, (_, i) => ({ itemId: uid(i) })), "api.sceneImages.invalid");
    await refused([{ itemId: uid(1) }, { itemId: uid(1) }], "api.sceneImages.invalid");
    await refused([null], "api.sceneImages.missing");
    await refused([{ itemId: "../state" }], "api.sceneImages.missing");
    await refused([{ itemId: uid(1), note: 5 }], "api.sceneImages.note");
    await refused([{ itemId: uid(1), note: "x".repeat(201) }], "api.sceneImages.note");
    await refused([{ itemId: uid(2) }], "api.sceneImages.missing");
    await refused([{ itemId: uid(9) }], "api.sceneImages.missing");
  });

  it("video biçimine yakın resim ekranı doldurur, uzağı ve ölçüsüzü sığdırılır; tarif istek, ad ve çizim tarifidir", async () => {
    const store = new MemStore();
    const item = gallery(store, 1, { title: "Liman", prompt: "old harbour at dawn" });
    expect(shotImageOf(item, FRAME, "sonda")).toEqual({ itemId: item.id, key: item.key, mimeType: "image/png", fit: "cover", about: "sonda · Liman · old harbour at dawn" });
    expect(shotImageOf({ ...item, width: 900, height: 1600 }, FRAME).fit).toBe("contain");
    expect(shotImageOf({ ...item, width: 900, height: 1600 }, { width: 1080, height: 1920 }).fit).toBe("cover");
    const bare = shotImageOf(gallery(store, 3, { width: undefined, height: undefined }), FRAME);
    expect(bare.fit).toBe("contain");
    expect(bare).not.toHaveProperty("about");
    expect(await loadShotImage(store, uid(1), FRAME)).toMatchObject({ itemId: uid(1), about: "Liman · old harbour at dawn" });
    for (const id of [uid(8), 5]) await expect(loadShotImage(store, id, FRAME)).rejects.toThrow(trText(msg("api.sceneImages.missing")));
    // Sonradan silinen resim atlanır; kalanların numarası kaymadan yeniden verilir.
    expect(await loadSceneImages(store, { ...FRAME, sceneImages: [{ itemId: uid(7) }, { itemId: uid(1) }] })).toEqual({ images: [{ n: 1, image: expect.objectContaining({ itemId: uid(1) }) }], missing: 1 });
    expect(await loadSceneImages(store, FRAME)).toEqual({ images: [], missing: 0 });
  });
});

describe("yerleştirme", () => {
  it("önce yönetmenin seçimi; seçilmeyen tarifi en çok benzeyen boş çekime, benzeyen yoksa en uzununa gider", () => {
    const shots = [
      shot("s1-sh1", { sceneImage: 1, description: "A rider leaves" }),
      shot("s1-sh2", { sceneImage: 1, description: "limanda gemiler" }),
      shot("s2-sh1", { imagePrompt: "ships in the harbour" }),
      shot("s2-sh2", { endMs: 9000 }),
    ];
    const { placed, left } = placeSceneImages(shots, pictures("atlı", "old harbour", "kedi"));
    expect(Object.fromEntries(Object.entries(placed).map(([id, i]) => [id, i.about]))).toEqual({ "s1-sh1": "atlı", "s2-sh1": "old harbour", "s2-sh2": "kedi" });
    expect(left).toBe(0);
  });

  it("anlatım da eşleşir; yerinde kalan resme dokunulmaz; çekim kalmazsa artan sayılır", () => {
    const shots = [shot("s1-sh1"), shot("s2-sh1")];
    const narration = { s2: "Limanın eski günleri" };
    expect(Object.keys(placeSceneImages(shots, pictures("liman fotoğrafı"), { narration }).placed)).toEqual(["s2-sh1"]);
    const kept = image(9);
    const full = placeSceneImages(shots, pictures("bir", "iki"), { taken: { "s1-sh1": kept } });
    expect(full.placed["s1-sh1"]).toBe(kept);
    expect(full.left).toBe(1);
    expect(placeSceneImages([], [{ n: 1, image: image(1) }])).toEqual({ placed: {}, left: 1 });
  });
});

const planned = (over: object = {}) => ({ startWord: 0, characterIds: [], locationId: "", kind: "ai_clip", description: "d", imagePrompt: "ip", motionPrompt: "mp", camera: "push_in", ambience: "none", ...over });
const twoScenes = (first: object[], second: object[]) => ({ scenes: [{ sceneId: "s1", shots: first }, { sceneId: "s2", shots: second }] });
const voices = { s1: voiceOf("s1"), s2: voiceOf("s2") };

describe("gerçek görüntülü video", () => {
  const ready = (input: object) => makeState({ motionMode: "animated", qa: false, ...input }, { script: SCRIPT, style: STYLE, voice: voices, cast: CAST, concept: { candidates: {}, selected: {} } });

  it("yönetmenin seçtiği çekim resmin kendisidir: çizilmez, klibe çevrilmez, tutara girmez", async () => {
    const h = harness();
    const item = gallery(h.store, 1, { title: "Eski liman" });
    onAgent("director", () => twoScenes([planned(), planned({ startWord: 2, sceneImage: 1 })], [planned()]));
    const id = await h.seed(ready({ sceneImages: [{ itemId: item.id, note: "sonda" }, { itemId: uid(5) }] }));
    let state = await h.pipeline.run(id, { only: "shots" });
    expect(callsOf("director")[0]!.args[3]).toMatchObject({ sceneImages: [{ n: 1, about: "sonda · Eski liman" }] });
    expect(state.shotImages).toEqual({ "s1-sh2": expect.objectContaining({ itemId: item.id, key: item.key, fit: "cover" }) });
    expect(state.shots!.map((s) => s.kind)).toEqual(["ai_clip", "still_motion", "ai_clip"]);
    expect(h.logs).toContain(trText(msg("log.sceneImages.missing", { n: 1 })));
    state = await h.pipeline.run(id, { only: "keyframes" });
    state = await h.pipeline.run(id, { only: "clips" });
    expect(Object.keys(state.keyframes!)).toEqual(["s1-sh1", "s2-sh1"]);
    expect(Object.keys(state.clips!)).toEqual(["s1-sh1", "s2-sh1"]);
    const timeline = buildTimeline(state, (key) => key);
    expect(timeline.visuals[1]).toMatchObject({ shotId: "s1-sh2", assetUrl: item.key, kind: "still_motion", fit: "cover", motion: { type: "ken_burns" }, ambience: "none" });
    expect(styleSamples(timeline, new Set(Object.keys(state.shotImages!)))).toMatchObject({ eligible: 2, excludedArchive: 1 });
  });

  it("yönetmen koymadıysa kod en uygun çekime koyar; bir çekim her zaman resmi kullanır, sığmayan söylenir", async () => {
    const h = harness();
    const items = [1, 2, 3].map((n) => gallery(h.store, n));
    onAgent("director", () => twoScenes([planned()], [planned()]));
    const id = await h.seed(ready({ motionMode: "still", sceneImages: items.map((i) => ({ itemId: i.id })) }));
    const state = await h.pipeline.run(id, { only: "shots" });
    expect(Object.keys(state.shotImages!).sort()).toEqual(["s1-sh1", "s2-sh1"]);
    expect(h.logs.some((l) => l.includes(trText(msg("log.sceneImages.left", { n: 1 }))))).toBe(true);
  });

  it("resimsiz videoda yönetmene resim listesi gitmez, eski yerleşim silinir", async () => {
    const h = harness();
    onAgent("director", () => twoScenes([planned({ sceneImage: 0 })], [planned()]));
    const id = await h.seed({ ...ready({}), shotImages: { "s1-sh1": image(1) } });
    const state = await h.pipeline.run(id, { only: "shots" });
    expect(callsOf("director")[0]!.args[3]).not.toHaveProperty("sceneImages");
    expect(state).not.toHaveProperty("shotImages");
  });

  it("tahmin resimle dolan çekimi ne çizer ne klibe çevirir", () => {
    const ctx = { providers: [], latency: {} } as unknown as Parameters<typeof estimateEpisode>[1];
    const quantity = (state: EpisodeState) => estimateEpisode(state, ctx).rows.find((r) => r.stage === "keyframes")!.quantity;
    const shots = [shot("s1-sh1"), shot("s1-sh2"), shot("s2-sh1")];
    expect(quantity({ ...ready({}), shots, shotImages: { "s1-sh2": image(1) } })).toBe(2);
    expect(quantity({ ...ready({}), shots })).toBe(3);
    const guess = (sceneImages?: { itemId: string }[]) => quantity(ready({ ...(sceneImages ? { sceneImages } : {}) }));
    expect(guess([{ itemId: uid(1) }])).toBe(guess() - 1);
  });
});

describe("çizgi video", () => {
  const vector = (description: string, over: object = {}) => ({ startWord: 0, description, ambience: "none", spec: vshot({ layers: [] }), ...over });
  const out = (...shots: object[]) => ({ shots, newProps: [], newBackgrounds: [] });
  const ready = (input: object, extra: Partial<EpisodeState> = {}) =>
    makeState({ motionMode: "vector", qa: false, ...input }, { script: SCRIPT, style: STYLE, voice: voices, cast: { characters: [], locations: [] }, concept: { candidates: {}, selected: {} }, vectorProps: {}, ...extra });
  const putVoices = (h: Harness) => { for (const v of Object.values(voices)) h.store.putText(v.key, "ses"); };

  it("resim tam ekran çekim olur; iki sahne aynı resmi isterse ilki alır; taslak karesi için dosyası hazırlanır", async () => {
    const h = harness();
    putVoices(h);
    const item = gallery(h.store, 1, { width: 900, height: 1600 });
    onAgent("vectorDirector", (input: { scene: { id: string } }) => out(vector(`${input.scene.id} plan`, { sceneImage: 1 })));
    const id = await h.seed(ready({ sceneImages: [{ itemId: item.id }] }));
    let state = await h.pipeline.run(id, { only: "shots" });
    expect((callsOf("vectorDirector")[0]!.args[0] as { sceneImages: unknown }).sceneImages).toEqual([{ n: 1, about: "" }]);
    expect(Object.keys(state.shotImages!)).toEqual(["s1-sh1"]);
    state = await h.pipeline.run(id, { only: "keyframes" });
    const { timeline } = render.stills.mock.calls.at(-1)![0] as { timeline: { visuals: object[] } };
    expect(timeline.visuals[0]).toMatchObject({ assetUrl: item.key, kind: "still_motion", fit: "contain", motion: { type: "none" } });
    expect(timeline.visuals[0]).not.toHaveProperty("vector");
    expect(state.stills).toHaveProperty("s1-sh1");
  });

  it("notla yeniden planlanan sahnenin resmi sahnede kalır, öteki sahnelere dokunulmaz", async () => {
    const h = harness();
    putVoices(h);
    onAgent("vectorDirector", () => out(vector("yeni bir"), vector("yeni iki", { startWord: 2, sceneImage: 1 })));
    const plan = (description: string) => ({ ...planned({ kind: "still_motion", description }), vector: vshot({ layers: [] }) });
    const h1 = image(1, { about: "liman" });
    const other = image(2);
    const id = await h.seed(ready({}, {
      shotPlan: twoScenes([plan("eski")], [plan("öteki")]) as never,
      shots: [shot("s1-sh1", { vector: vshot({ layers: [] }) }), shot("s2-sh1", { startMs: 3000, endMs: 5000, vector: vshot({ layers: [] }) })],
      shotImages: { "s1-sh1": h1, "s2-sh1": other },
      replans: { s1: { note: "daha hareketli", shots: [], at: "t" } },
    }));
    for (const key of ["k1", "k2"]) h.store.putText(key, "resim");
    const state = await h.pipeline.run(id, { only: "keyframes" });
    expect((callsOf("vectorDirector")[0]!.args[0] as { sceneImages: unknown }).sceneImages).toEqual([{ n: 1, about: "liman" }]);
    expect(state.shotImages).toEqual({ "s1-sh2": h1, "s2-sh1": other });
  });

  it("geri alınan yeniden planda resim eski çekimine döner; denetçiye hazır resim olduğu söylenir", async () => {
    const h = harness();
    putVoices(h);
    h.store.putText("k1", "resim");
    onAgent("sceneCritic", (items: { shotId: string; intent: string }[]) => ({ shots: items.map((i) => scored(i.shotId, i.intent.includes("kötü") ? 1 : i.shotId.startsWith("s1") ? 5 : 9)), lessons: [] }));
    onAgent("vectorDirector", () => out(vector("kötü bir"), vector("kötü iki", { startWord: 2, sceneImage: 1 })));
    const plan = (description: string) => ({ ...planned({ kind: "still_motion", description }), vector: vshot({ layers: [] }) });
    const id = await h.seed(ready({ qa: true }, {
      shotPlan: twoScenes([plan("eski")], [plan("öteki")]) as never,
      shots: [shot("s1-sh1", { description: "eski", vector: vshot({ layers: [] }) }), shot("s2-sh1", { startMs: 3000, endMs: 5000, vector: vshot({ layers: [] }) })],
      shotImages: { "s1-sh1": image(1) },
    }));
    const state = await h.pipeline.run(id, { only: "keyframes" });
    expect(state.shots!.filter((s) => s.sceneId === "s1").map((s) => s.description)).toEqual(["eski"]);
    expect(state.shotImages).toEqual({ "s1-sh1": image(1) });
    const intents = callsOf("sceneCritic").flatMap((c) => (c.args[0] as { intent: string }[]).map((i) => i.intent));
    expect(intents.some((i) => i.startsWith("Intentional finished picture supplied by the producer"))).toBe(true);
  });
});

describe("Önizleme'de değiştirme", () => {
  const drawn = { key: "kare.png", mimeType: "image/png" };
  const state = (extra: Partial<EpisodeState> = {}, input: object = {}) =>
    makeState({ motionMode: "animated", ...input }, {
      style: STYLE, script: { scenes: [scene("s1")] } as never, voice: { s1: voiceOf("s1") }, shots: [shot("s1-sh1", { kind: "ai_clip" })], keyframes: { "s1-sh1": drawn },
      clips: { "s1-sh1": { key: "klip.mp4", mimeType: "video/mp4", durationSec: 3 } }, done: { keyframes: "t", clips: "t", timeline: "t", render: "t" }, approvals: { preview: "t" }, ...extra,
    });
  const archive = { key: "arsiv.jpg", mimeType: "image/jpeg", source: { id: "a" } } as never;

  it("resim konunca önizleme yeniden onaylanır, kaldırılınca çizilmiş kare ve klip döner", () => {
    const s = state({ archives: { "s1-sh1": archive } });
    setShotImage(s, "s1-sh1", image(1));
    expect(buildTimeline(s, (k) => k).visuals[0]).toMatchObject({ assetUrl: "k1" });
    expect(s.archives).toEqual({});
    // Çekimin anlatım niyeti zaman çizgisinde kalır.
    const intent = { subject: "a", action: "hold" as const, payoff: "p", narration: { startWord: 0, endWord: 1 }, reveal: 0.3, holdSec: 1 };
    s.shots![0]!.intent = intent;
    expect(buildTimeline(s, (k) => k).visuals[0]).toMatchObject({ intent });
    expect(s.approvals!.preview).toBeUndefined();
    expect(s.done).toMatchObject({ keyframes: "t", clips: "t" });
    expect(s.done.timeline).toBeUndefined();
    expect(() => setShotMotion(s, ["s1-sh1"], false)).toThrow();
    setShotImage(s, "s1-sh1");
    expect(buildTimeline(s, (k) => k).visuals[0]).toMatchObject({ assetUrl: "klip.mp4" });
    setArchiveShot(s, "s1-sh1", archive);
    setShotImage(s, "s1-sh1");
    expect(s.done.keyframes).toBe("t");
  });

  it("karesi hiç çizilmemiş çekimden resim kalkınca kare aşaması açılır; çizgide açılmaz", () => {
    const s = state({ keyframes: {}, clips: {}, shotImages: { "s1-sh1": image(1) } });
    setShotImage(s, "s1-sh1");
    expect(s.done.keyframes).toBeUndefined();
    const v = state({ keyframes: {}, shotImages: { "s1-sh1": image(1) } }, { motionMode: "vector" });
    setShotImage(v, "s1-sh1");
    expect(v.done.keyframes).toBe("t");
    const none = state();
    setShotImage(none, "s1-sh1");
    expect(none.done.keyframes).toBe("t");
  });

  it("olmayan çekim ve kendi çekimlerin reddedilir", () => {
    expect(() => setShotImage(state(), "yok", image(1))).toThrow();
    expect(() => setShotImage(state({}, { footage: { sources: [] } }), "s1-sh1", image(1))).toThrow();
  });

  it("yeniden çizim resmi kaldırır; notla yeniden kurmada yalnız işaretli çekiminki kalkar", () => {
    const s = state({ shotImages: { "s1-sh1": image(1) } });
    redrawShots(s, ["s1-sh1"]);
    expect(s.shotImages).toEqual({});
    const v = state({ shots: [shot("s1-sh1"), shot("s1-sh2")], shotImages: { "s1-sh1": image(1), "s1-sh2": image(2) } }, { motionMode: "vector" });
    replanShots(v, ["s1-sh1"], "çiz");
    expect(v.shotImages).toEqual({ "s1-sh2": image(2) });
  });

  it("anlatım değişince elle konan resimler söylenir, videoyla verilenler söylenmez (yeniden yerleşir)", () => {
    const s = state({ shotImages: { "s1-sh1": image(1), "s1-sh2": image(2) }, archives: { "s1-sh3": archive } }, { sceneImages: [{ itemId: uid(1) }] });
    expect(previewNarrationEdit(s, "s1", "yeni anlatım").archiveChoices).toEqual(["s1-sh3", "s1-sh2"]);
  });
});
