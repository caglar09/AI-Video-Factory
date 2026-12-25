import { VERTICAL_SAFE, VectorShot } from "@ys/core";
import { describe, expect, it } from "vitest";
import { dialogueRegions } from "../src/dialogue-regions.ts";
import { shotModel } from "../src/Vector.tsx";

describe("diyalog alanları", () => {
  it("dikeyde platform ve altyazı alanı dışında iki paneli üst üste kurar", () => {
    const r = dialogueRegions("split", 1080, 1920);
    expect(r.safe).toEqual({ x: 30, y: VERTICAL_SAFE.top, w: 900, h: 1250 });
    expect(r.panels).toEqual([{ x: 30, y: 250, w: 900, h: 625 }, { x: 30, y: 875, w: 900, h: 625 }]);
  });
  it("yatay panelleri yan yana; öğe alanını konuşandan ayrı tutar", () => {
    const split = dialogueRegions("split", 1920, 1080);
    expect(split.panels[1]!.x).toBe(split.panels[0]!.x + split.panels[0]!.w);
    for (const [w, h] of [[1080, 1920], [1920, 1080]]) {
      const r = dialogueRegions("card_speaker", w!, h!);
      expect(r.free).toBeDefined();
      expect(r.panels).toHaveLength(1);
      expect(w! < h! ? r.free!.y + r.free!.h : r.free!.x + r.free!.w).toBe(w! < h! ? r.panels[0]!.y : r.panels[0]!.x);
      const full = dialogueRegions("full_element", w!, h!);
      expect(full.panels).toEqual([]);
      expect(full.free).toEqual(full.safe);
      expect(dialogueRegions("wide", w!, h!).panels).toEqual([r.safe]);
      expect(dialogueRegions("close", w!, h!).panels).toEqual([r.safe]);
    }
  });
  it("tam öğe karesi sahne katmanlarını kapatır ve güvenli alanı açar", () => {
    const spec = VectorShot.parse({ dialogueLayout: "full_element", layers: [{ asset: "person", x: 900 }], texts: [{ text: "x", x: 0, y: 0 }], key: 0, callout: 0, crowd: {} });
    const m = shotModel(spec, {}, "outline", 1080, 1920, false, 5);
    expect(m.spec.layers).toEqual([]);
    expect(m.spec.texts).toEqual([]);
    expect(m.spec.key).toBeUndefined();
    expect(m.spec.callout).toBeUndefined();
    expect(m.spec.crowd).toBeUndefined();
    expect(m.dialogueRegions?.free).toEqual(m.dialogueRegions?.safe);
    expect(m.fit).toBe(1920 / 1080);
    expect(spec.layers).toHaveLength(1);
    expect(shotModel(VectorShot.parse({}), {}, "outline", 1920, 1080, false, 5).dialogueRegions).toBeUndefined();
  });
});
