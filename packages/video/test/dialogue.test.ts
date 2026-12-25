import { VectorAsset, VectorShot, type Timeline, type WordTiming } from "@ys/core";
import { describe, expect, it } from "vitest";
import { captionPages } from "../src/cut.ts";
import { DIALOGUE, speakShare, speakersOf, turnAt, turnShare, turnsOf, withTalk } from "../src/dialogue.ts";
import { shotFrame, shotModel, type Voice } from "../src/Vector.tsx";

const words: WordTiming[] = [
  { text: "Selam", startMs: 0, endMs: 400, speaker: "c1" },
  { text: "Deniz", startMs: 400, endMs: 900, speaker: "c1" },
  { text: "Merhaba", startMs: 2000, endMs: 2400, speaker: "c2" },
];
const single: WordTiming[] = [{ text: "tek", startMs: 0, endMs: 1 }];

describe("diyalog", () => {
  it("söz sırasını konuşan değiştikçe kurar; konuşanı olmayan sözde sıra yoktur", () => {
    expect(turnsOf(words)).toEqual([{ speaker: "c1", startMs: 0 }, { speaker: "c2", startMs: 2000 }]);
    expect(turnsOf(single)).toEqual([]);
    expect(speakersOf(words)).toEqual(["c1", "c2"]);
    expect(speakersOf(single)).toEqual([]);
  });

  it("yeni söz başlarken pay yumuşakça geçer", () => {
    const turns = turnsOf(words);
    expect(turnAt([], 0)).toBeUndefined();
    expect(turnAt(turns, 1000)).toEqual({ from: "c1", to: "c1", k: 1 });
    const middle = turnAt(turns, 2000)!;
    expect(middle).toEqual({ from: "c1", to: "c2", k: 0.5 });
    expect([turnShare(middle, "c1"), turnShare(middle, "c2"), turnShare(middle, "c3")]).toEqual([0.5, 0.5, 0]);
    expect(turnShare(turnAt(turns, 2500)!, "c2")).toBe(1);
  });

  it("altyazı sayfası konuşan değişince biter; tek anlatıcıda değişmez", () => {
    expect(captionPages(words).map((p) => p.text.trim())).toEqual(["Selam Deniz", "Merhaba"]);
    const plain = words.map(({ speaker: _, ...w }) => w);
    expect(captionPages(plain)[0]!.text).toContain("Selam Deniz");
  });

  it("konuşanların karakter katmanına çekim boyu talk eklenir, öbür karakterlerinki kaldırılır, nesnelere dokunulmaz", () => {
    const assets = { c1: { kind: "character" }, c2: { kind: "character" }, box: { kind: "prop" } } as unknown as Timeline["vectorAssets"];
    const spec = VectorShot.parse({
      layers: [
        { asset: "c1", x: 1, anims: [{ type: "talk", start: 0.2, end: 0.4 }, { type: "nod" }] },
        { asset: "c2", x: 2, anims: [{ type: "talk" }] },
        { asset: "box", x: 3, anims: [{ type: "talk" }] },
      ],
    });
    const out = withTalk(spec, assets, ["c1"]);
    expect(out.layers[0]!.anims.map((a) => [a.type, a.start, a.end])).toEqual([["nod", 0, 1], ["talk", 0, 1]]);
    expect(out.layers[1]!.anims).toEqual([]);
    expect(out.layers[2]!.anims).toHaveLength(1);
    expect(withTalk(spec, assets, [])).toBe(spec);
  });
});

describe("diyalogda dinleyen", () => {
  const person = (id: string) =>
    VectorAsset.parse({ id, kind: "character", svg: '<svg viewBox="0 0 400 800"><g id="body"/></svg>', width: 400, height: 800, meta: {} });
  const cast = { a: person("a"), b: person("b") };
  const silent: Voice = { viseme: "X", nod: 0, brow: 0, stroke: 0, strokeIndex: 0 };
  /** b'nin verilen dinleme payıyla pozu (a konuşur). */
  const poseOf = (listen: number, expression: string, frame = 30, anims: object[] = []) => {
    const spec = withTalk(
      VectorShot.parse({ layers: [{ asset: "a", x: 620 }, { asset: "b", x: 1300, expression, anims }] }),
      cast,
      ["a", "b"],
    );
    const model = shotModel(spec, cast, "outline", 1920, 1080, false, 5);
    const listening = (asset: string) => (asset === "b" ? listen : 1 - listen);
    const speech = { voiceOf: () => silent, turn: { from: "a", to: "a", k: 1 }, listening };
    const f = shotFrame(model, { shotId: "s", frame, fps: 30, durationInFrames: 150, speech, width: 1920, height: 1080, insets: true, overlay: false });
    return f.motions.get(1)!.pose!;
  };

  it("söz payı geçişte yumuşak yükselir; geçişten kısa sözlerde de sıçramaz", () => {
    const turns = turnsOf(words);
    expect([speakShare([], 0, "c1"), speakShare(turns, 0, "c1"), speakShare(turns, 0, "c2")]).toEqual([0, 1, 0]);
    expect(speakShare(turns, 2000, "c2")).toBeCloseTo(0.5);
    expect(speakShare(turns, 2000 + DIALOGUE.restSec * 500, "c2")).toBe(1);
    const quick = [{ speaker: "c1", startMs: 0 }, { speaker: "c2", startMs: 1000 }, { speaker: "c1", startMs: 1200 }, { speaker: "c2", startMs: 1300 }];
    let previous = speakShare(quick, 0, "c2");
    for (let ms = 1; ms < 2500; ms += 1) {
      const now = speakShare(quick, ms, "c2");
      expect(Math.abs(now - previous)).toBeLessThan(0.01);
      previous = now;
    }
  });

  it("konuşan serbest durur, susan ifadesinin dinlenme pozuna payıyla geçer", () => {
    const speaking = poseOf(0, "angry"), half = poseOf(0.5, "angry"), listening = poseOf(1, "angry");
    for (const part of ["arm-l", "forearm-l", "forearm-r"] as const) {
      expect(Math.abs(listening[part]!.rotate - speaking[part]!.rotate)).toBeGreaterThan(5);
      expect(half[part]!.rotate).toBeGreaterThan(Math.min(speaking[part]!.rotate, listening[part]!.rotate));
      expect(half[part]!.rotate).toBeLessThan(Math.max(speaking[part]!.rotate, listening[part]!.rotate));
    }
    expect(poseOf(1, "sad").torso!.sy).toBeLessThan(poseOf(0, "sad").torso!.sy);
    const wringing = [10, 20, 30, 40].map((frame) => poseOf(1, "worried", frame)["hand-l"]!.rotate);
    expect(new Set(wringing.map((v) => Math.round(v))).size).toBeGreaterThan(1);
    // Nötr ifadede tohumdan bir poz seçilir; hangisi olursa olsun pay sıfırda konuşanınkiyle aynıdır.
    expect(poseOf(1, "neutral").torso!.sy).toBe(1);
  });

  it("dinleyene yazılan explain susarken söner, konuşurken oynar; öbür jestler sürer", () => {
    const explain = [{ type: "explain" }];
    expect(poseOf(1, "neutral", 60, explain)["forearm-r"]!.rotate).toBeCloseTo(poseOf(1, "neutral", 60)["forearm-r"]!.rotate);
    expect(poseOf(1, "neutral", 60, explain)["forearm-l"]!.rotate).toBeCloseTo(poseOf(1, "neutral", 60)["forearm-l"]!.rotate);
    expect(Math.abs(poseOf(0, "neutral", 60, explain)["forearm-l"]!.rotate - poseOf(0, "neutral", 60)["forearm-l"]!.rotate) +
      Math.abs(poseOf(0, "neutral", 60, explain)["forearm-r"]!.rotate - poseOf(0, "neutral", 60)["forearm-r"]!.rotate)).toBeGreaterThan(20);
    const cheer = [{ type: "cheer" }];
    expect(Math.abs(poseOf(1, "neutral", 60, cheer)["arm-r"]!.rotate)).toBeGreaterThan(40);
  });

  it("dinleyen gözünü konuşandan ayırmaz", () => {
    const eyes = [15, 45, 75, 105, 135].map((frame) => poseOf(1, "neutral", frame).eyes!.tx);
    expect(Math.max(...eyes) - Math.min(...eyes)).toBeLessThan(0.01);
    expect(eyes[0]).toBeLessThan(0);
  });
});
