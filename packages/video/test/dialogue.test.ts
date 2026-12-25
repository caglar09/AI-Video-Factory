import { VectorShot, type Timeline, type WordTiming } from "@ys/core";
import { describe, expect, it } from "vitest";
import { captionPages } from "../src/cut.ts";
import { speakersOf, turnAt, turnShare, turnsOf, withTalk } from "../src/dialogue.ts";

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
