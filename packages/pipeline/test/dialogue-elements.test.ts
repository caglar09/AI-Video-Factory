import { VectorAsset, VectorShot, type DialogueElement } from "@ys/core";
import { describe, expect, it } from "vitest";
import { elementScenes, scheduleElements, type ElementScene, type ElementShot } from "../src/dialogue-elements.ts";
import type { EpisodeState } from "../src/state.ts";
import { shortTimeline } from "../src/short.ts";
import { buildTimeline, sceneOffsets } from "../src/timing.ts";

/** Sahne başına 10 kelime, kelime 1 sn; iki replik (0–4, 5–9). */
const scene = (id: string, from: number, first: number): ElementScene => ({
  id,
  lines: [{ id: `l${first}`, from: 0, to: 4 }, { id: `l${first + 1}`, from: 5, to: 9 }],
  words: Array.from({ length: 10 }, (_, i) => ({ startMs: from + i * 1000, endMs: from + i * 1000 + 800 })),
});
const scenes = [scene("s1", 0, 1), scene("s2", 10_000, 3)];
const shot = (sceneId: string, startMs: number, endMs: number, choices: ElementShot["choices"] = []): ElementShot => ({ scene: sceneId, startMs, endMs, choices });
const plain = [shot("s1", 0, 5000), shot("s1", 5000, 10_000), shot("s2", 10_000, 20_000)];
const element = (id: string, extra: Partial<DialogueElement> = {}): DialogueElement => ({ id, text: "bir iki", ...extra });
const run = (elements: DialogueElement[], shots: ElementShot[] = plain, total = 20_000) => scheduleElements(elements, scenes, shots, total);

describe("ekran öğesinin zamanı", () => {
  it("replikli öğe o repliğin başında, replik bitene kadar durur; yönetmenin anı replik içindeyse geçerlidir", () => {
    const [plainLine] = run([element("e1", { line: "l2" })]);
    expect([plainLine!.scene, plainLine!.word, plainLine!.startMs, plainLine!.endMs]).toEqual(["s1", 5, 5000, 10_000]);
    const inside = run([element("e1", { line: "l2" })], [shot("s1", 0, 10_000, [{ id: "e1", word: 7 }])])[0]!;
    expect([inside.word, inside.startMs]).toEqual([7, 7000]);
    const outside = run([element("e1", { line: "l2" })], [shot("s1", 0, 10_000, [{ id: "e1", word: 1 }])])[0]!;
    expect(outside.word).toBe(5);
    expect(run([element("e1", { line: "l2" })], [shot("s1", 0, 10_000, [{ id: "e1" }])])[0]!.word).toBe(5);
  });

  it("sahneli ve bağsız öğe yönetmenin seçtiği çekime, seçilmemişse repliklere yayılır", () => {
    const chosen = run([element("e1", { scene: "s2" })], [shot("s1", 0, 10_000, [{ id: "e1" }]), shot("s2", 10_000, 15_000), shot("s2", 15_000, 20_000, [{ id: "e1" }])])[0]!;
    expect([chosen.scene, chosen.word, chosen.startMs]).toEqual(["s2", 5, 15_000]);
    const loose = run([element("e1")], [shot("s1", 0, 10_000), shot("s2", 10_000, 20_000, [{ id: "e1", word: 2 }])])[0]!;
    expect([loose.scene, loose.word]).toEqual(["s2", 2]);
    // Seçilmemişler: aynı sahneye bağlılar o sahnenin, bağsızlar bütün bölümün repliklerine sırayla.
    expect(run([element("e1", { scene: "s2" }), element("e2", { scene: "s2" })]).map((e) => [e.scene, e.word])).toEqual([["s2", 0], ["s2", 5]]);
    expect(run([element("e1"), element("e2")]).map((e) => [e.scene, e.word])).toEqual([["s1", 0], ["s2", 0]]);
    // Olmayan replik yok sayılır (metin yine gösterilir).
    expect(run([element("e1", { line: "l99" })])).toHaveLength(1);
  });

  it("okunacak kadar durur: replik kısaysa uzar, kesmeye yakın başlar ve biter, bölüm sonunda erken açılır", () => {
    const long = element("e1", { line: "l1", text: Array(20).fill("a").join(" ") });
    const stretched = run([long])[0]!;
    expect(stretched.endMs - stretched.startMs).toBeGreaterThanOrEqual(1000 + 250 * 20);
    // Kesmeden 100 ms sonra başlayacak öğe çekimle açılır.
    expect(run([element("e1", { line: "l2" })], [shot("s1", 0, 4900), shot("s1", 4900, 10_000)])[0]!.startMs).toBe(4900);
    // Sonraki çekime 300 ms taşıyorsa kesmede biter; çekimin sonuna 1 sn kaldıysa sonuna dek durur.
    const spill = run([element("e1", { line: "l1", text: "a a a a a a a a a a a a a a" })], [shot("s1", 0, 4600), shot("s1", 4600, 20_000)])[0]!;
    expect(spill.endMs).toBeGreaterThanOrEqual(4500);
    expect(run([element("e1", { line: "l1" })], [shot("s1", 0, 5600), shot("s1", 5600, 10_000)])[0]!.endMs).toBe(5600);
    expect(run([element("e1", { line: "l1" })], [shot("s1", 0, 4600), shot("s1", 4600, 10_000)])[0]!.endMs).toBe(4600);
    const last = run([element("e1", { line: "l4", text: Array(20).fill("a").join(" ") })])[0]!;
    expect(last.endMs).toBe(20_000);
    expect(last.startMs).toBe(14_000);
  });

  it("türü yapımcı, yoksa yönetmen, o da yoksa içerik belirler", () => {
    const kinds = (e: DialogueElement, chosen?: string) =>
      run([e], [shot("s1", 0, 10_000, chosen ? [{ id: "e1", kind: chosen as "card" }] : [])])[0]!.kind;
    expect(kinds(element("e1", { kind: "label" }), "card")).toBe("label");
    expect(kinds(element("e1"), "card")).toBe("card");
    expect(kinds(element("e1", { items: ["x"] }))).toBe("list");
    expect(kinds(element("e1", { text: "a b c" }))).toBe("label");
    expect(kinds(element("e1", { text: "a b c d e f" }), "uydurma")).toBe("strip");
    expect(kinds(element("e1", { text: "a b c d e f g h i j k" }))).toBe("card");
  });

  it("aynı anda görünenler ayrı sıralara konur, sonraki küme baştan başlar", () => {
    const out = run([element("e1", { line: "l1" }), element("e2", { line: "l1" }), element("e3", { line: "l4" }), element("e4", { line: "l1", items: ["a"], speaker: "ada" })]);
    expect(out.map((e) => [e.id, e.lane, e.lanes])).toEqual([["e1", 0, 3], ["e2", 1, 3], ["e3", 0, 1], ["e4", 2, 3]]);
    expect(out[3]).toMatchObject({ speaker: "ada", items: ["a"] });
  });

  it("repliklerin dışında kalan kelime son replikle gösterilir", () => {
    const tail: ElementScene = { ...scenes[0]!, lines: [{ id: "l1", from: 0, to: 4 }] };
    const [shown] = scheduleElements([element("e1", { scene: "s1" })], [tail], [shot("s1", 0, 10_000, [{ id: "e1", word: 8 }])], 10_000);
    expect(shown!.word).toBe(8);
  });

  it("sahne yoksa öğe de yoktur", () => {
    expect(scheduleElements([element("e1")], [], [], 0)).toEqual([]);
    expect(elementScenes({ input: {} as never, cast: undefined, script: undefined, voice: undefined }, {})).toEqual([]);
    const script = { scenes: [{ id: "s1", narration: "a", lines: [{ id: "l1", speaker: "ada", text: "a" }] }, { id: "s2", narration: "b" }] };
    expect(elementScenes({ input: {} as never, cast: undefined, script: script as never, voice: undefined }, { s1: 0, s2: 0 })).toEqual([]);
  });
});

describe("zaman çizelgesindeki öğeler", () => {
  const person = (id: string) => VectorAsset.parse({ id, kind: "character", svg: "<svg/>", width: 400, height: 800, meta: {} });
  const assets = { c1: person("c1"), c2: person("c2") };
  const vector = (dialogueLayout: string, people: string[], extra: Record<string, unknown> = {}) =>
    VectorShot.parse({ dialogueLayout, layers: people.map((asset) => ({ asset, x: 960 })), texts: [{ text: "Başlık", style: "title", x: 100, y: 100 }, { text: "Ada", style: "label", x: 900, y: 300 }], three: [], callout: 0, ...extra });
  const words = (n: number) => Array.from({ length: n }, (_, i) => ({ text: "a", startMs: i * 1000, endMs: i * 1000 + 800, speaker: "ada" }));
  const state = (elements: DialogueElement[] | undefined, shots: VectorShot[]) => ({
    id: "e",
    input: {
      fps: 30, width: 1080, height: 1920, lang: "tr", captions: true,
      dialogue: { speakers: [{ id: "ada", name: "Ada", voice: { providerId: "x" } }], scenes: [], ...(elements ? { elements } : {}) },
    },
    script: { scenes: [{ id: "s1", narration: "a", lines: [{ id: "l1", speaker: "ada", text: Array(20).fill("a").join(" ") }] }] },
    voice: { s1: { key: "v.wav", durationMs: 30_000, words: words(30) } },
    keyframes: {},
    shots: shots.map((v, i) => ({ id: `s1-sh${i + 1}`, sceneId: "s1", startMs: i * 5000, endMs: (i + 1) * 5000, vector: v, camera: "static", description: "d" })),
  }) as unknown as EpisodeState;

  it("öğe kare aralığı ve sahibiyle yazılır; göründüğü çekimler ona yer bırakır", () => {
    const shots = [
      vector("split", ["c1", "c2"], { elements: [{ id: "e1", word: 0 }] }),
      vector("close", ["c1"], { elements: [{ id: "e2", word: 5 }] }),
      vector("card_speaker", ["c1", "c2"], { elements: [{ id: "e3", word: 10 }] }),
      vector("full_element", [], { elements: [{ id: "e4", word: 15 }] }),
      vector("card_speaker", ["c1"]),
      vector("card_speaker", ["c1", "c2"]),
    ];
    const elements: DialogueElement[] = [
      { id: "e1", text: "bir", speaker: "ada" },
      { id: "e2", text: "iki", scene: "s1" },
      { id: "e3", text: "üç", scene: "s1" },
      { id: "e4", text: "dört", items: ["x"], scene: "s1", speaker: "yok" },
    ];
    const timeline = buildTimeline(state(elements, shots), (k) => k, assets);
    expect(timeline.elements!.map((e) => [e.id, e.fromFrame, e.owner ?? null])).toEqual([["e1", 0, "Ada"], ["e2", 158, null], ["e3", 308, null], ["e4", 458, null]]);
    expect(timeline.elements![0]).toMatchObject({ kind: "label", lane: 0, lanes: 1, text: "bir" });
    // Sıradaki açılırken öncekinin okuma süresi dolmuştur: üst üste durmazlar. Çekimle birlikte açılan öğe geçişin
    // (8 kare) bitmesini bekler.
    expect(timeline.elements!.map((e) => e.durationInFrames)).toEqual([150, 142, 142, 142]);
    expect(timeline.visuals.map((v) => [v.vector!.dialogueLayout, v.vector!.elementRoom ?? false])).toEqual([
      ["wide", true], ["card_speaker", true], ["wide", true], ["full_element", true], ["close", false], ["wide", false],
    ]);
    expect(timeline.visuals[0]!.vector!.texts.map((t) => t.text)).toEqual(["Ada"]);
    expect(timeline.visuals[0]!.vector!.callout).toBeUndefined();
    expect(timeline.visuals[4]!.vector!.texts).toHaveLength(2);
  });

  it("dikey kısa kesit öğeleri de aralığına kırpar", () => {
    const timeline = buildTimeline(state([{ id: "e1", text: "bir", scene: "s1" }], [vector("close", ["c1"], { elements: [{ id: "e1", word: 2 }] })]), (k) => k, assets);
    const [shown] = timeline.elements!;
    const short = shortTimeline(timeline, 3000, 4000);
    expect(short.elements).toEqual([{ ...shown, fromFrame: 0, durationInFrames: 30 }]);
    expect(shortTimeline(timeline, 25_000, 30_000).elements).toEqual([]);
  });

  it("yerleşimsiz görsele dokunulmaz; öğesi olmayan bölünmüş çekim bölünmüş kalır", () => {
    const still = VectorShot.parse({ layers: [{ asset: "c1", x: 960 }] });
    const shots = [still, vector("split", ["c1", "c2"]), vector("close", ["c1"], { elements: [{ id: "e1", word: 12 }] })];
    const timeline = buildTimeline(state([{ id: "e1", text: "bir", scene: "s1" }], shots), (k) => k, assets);
    expect(timeline.visuals.map((v) => v.vector!.dialogueLayout)).toEqual([undefined, "split", "card_speaker"]);
  });

  it("geçişten sonra neredeyse süresi kalmayan öğe yerinden oynamaz", () => {
    const base = state([{ id: "e1", text: "bir", scene: "s2" }], []);
    const voice = Object.fromEntries(["s1", "s2", "s3"].map((id) => [id, { key: `${id}.wav`, durationMs: id === "s2" ? 1250 : 8000, words: [{ text: "a", startMs: 0, endMs: 1000, speaker: "ada" }] }]));
    const at = sceneOffsets(["s1", "s2", "s3"], voice as unknown as EpisodeState["voice"] & object);
    const short = {
      ...base,
      input: { ...base.input, fps: 20 },
      script: { scenes: ["s1", "s2", "s3"].map((id, i) => ({ id, narration: "a", lines: [{ id: `l${i + 1}`, speaker: "ada", text: "a" }] })) },
      voice,
      shots: ["s1", "s2", "s3"].map((id, i) => ({ id: `${id}-sh1`, sceneId: id, startMs: at[id]!, endMs: at[id]! + voice[id]!.durationMs, vector: vector("close", ["c1"], id === "s2" ? { elements: [{ id: "e1", word: 0 }] } : {}), camera: "static", description: "d" })),
    } as unknown as EpisodeState;
    const timeline = buildTimeline(short, (k) => k, assets);
    const [shown] = timeline.elements!;
    // Çekimle açılır: geçişten (18 kare) sonra geriye 18 kareden az kalacağı için beklemez.
    expect(shown!.fromFrame).toBe(timeline.visuals[1]!.fromFrame);
  });

  it("öğesiz diyalogda zaman çizelgesi değişmez", () => {
    const timeline = buildTimeline(state(undefined, [vector("close", ["c1"])]), (k) => k, assets);
    expect(timeline).not.toHaveProperty("elements");
    expect(timeline.visuals[0]!.vector!.dialogueLayout).toBe("close");
  });
});
