import { VERTICAL_SAFE, VectorAsset, VectorShot, type Timeline } from "@ys/core";
import { describe, expect, it } from "vitest";
import { dialogueRegions, splitPanelSpecs } from "../src/dialogue-regions.ts";
import { cameraPoint, faceCorners, rigToCanvas, shotFrame, shotModel, type Motion } from "../src/Vector.tsx";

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
  it("bölünmüş panelin katman ve hedef başvuruları doğru kalır", () => {
    const assets = { a: { kind: "character" }, b: { kind: "character" }, prop: { kind: "prop" } } as unknown as Timeline["vectorAssets"];
    const spec = VectorShot.parse({ dialogueLayout: "split", layers: [{ asset: "a", x: 700 }, { asset: "b", x: 1100, anims: [{ type: "point", target: 2 }] }, { asset: "prop", x: 900, heldBy: 1 }], texts: [{ text: "Bir", style: "label", x: 700, y: 200 }, { text: "İki", style: "label", x: 1100, y: 200 }], key: 2, callout: 1 });
    const result = splitPanelSpecs(spec, assets);
    expect(result.map((p) => [p.person, p.indices])).toEqual([["a", [0]], ["b", [1, 2]]]);
    expect(result[0]!.spec.key).toBeUndefined();
    expect(result[1]!.spec.layers[1]!.heldBy).toBe(0);
    expect(result[1]!.spec.layers[0]!.anims[0]!.target).toBe(1);
    expect(result[1]!.spec.key).toBe(1);
    expect(result[1]!.spec.callout).toBe(0);
    expect(result.map((p) => p.spec.texts.map((t) => t.text))).toEqual([["Bir"], ["İki"]]);
    expect(splitPanelSpecs(VectorShot.parse({ layers: [{ asset: "a", x: 1 }] }), assets)).toEqual([]);
  });
  it.each([[1080, 1920], [1920, 1080]])("yakın çekimde baş güvenli alana sığar (%s × %s)", (width, height) => {
    const actor = VectorAsset.parse({ id: "a", kind: "character", width: 400, height: 800,
      svg: '<svg viewBox="0 0 400 800"><g id="head"><ellipse cx="200" cy="180" rx="130" ry="140"/><g id="eyes"><circle cx="150" cy="180" r="10"/><circle cx="250" cy="180" r="10"/></g><g id="mouth"><path d="M170 250H230"/></g></g></svg>',
      meta: { realHeight: 1.7, grounded: true, proportion: "bigHead" } });
    const spec = VectorShot.parse({ dialogueLayout: "close", layers: [{ asset: "a", x: 800, depth: 0.3 }] });
    const m = shotModel(spec, { a: actor }, "outline", width!, height!, false, 5);
    const pl = m.placed[0]!, layer = m.spec.layers[pl.index]!;
    const motion: Motion = { tr: { x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 }, flip: false, squash: 1 };
    const left = (width! - 1920 * m.fit) / 2, top = (height! - 1080 * m.fit) / 2;
    const screen = faceCorners(m.safe.a!, true, true).map((point) => cameraPoint(m.cam, 0, m.centre, rigToCanvas(pl, layer, motion, point)))
      .map(([x, y]) => [left + x * m.fit, top + y * m.fit]);
    const safe = m.dialogueRegions!.safe;
    expect(Math.min(...screen.map(([x]) => x!))).toBeGreaterThanOrEqual(safe.x - 1);
    expect(Math.max(...screen.map(([x]) => x!))).toBeLessThanOrEqual(safe.x + safe.w + 1);
    expect(Math.min(...screen.map(([, y]) => y!))).toBeGreaterThanOrEqual(safe.y - 1);
    expect(Math.max(...screen.map(([, y]) => y!))).toBeLessThanOrEqual(safe.y + safe.h + 1);
  });
  it("panel tam dolarken dikey bakış öteki panel yönüne kayar", () => {
    const actor = VectorAsset.parse({ id: "a", kind: "character", width: 400, height: 800,
      svg: '<svg viewBox="0 0 400 800"><g id="head"><ellipse cx="200" cy="180" rx="130" ry="140"/><g id="eyes"><circle cx="150" cy="180" r="10"/><circle cx="250" cy="180" r="10"/></g><g id="mouth"><path d="M170 250H230"/></g></g></svg>', meta: { realHeight: 1.7, grounded: true, proportion: "bigHead" } });
    const spec = VectorShot.parse({ dialogueLayout: "close", layers: [{ asset: "a", x: 800, depth: 0.3 }] });
    const m = shotModel(spec, { a: actor }, "outline", 900, 625, false, 5, [], false, true);
    expect(m.fit).toBe(625 / 1080);
    const args = { shotId: "p", frame: 60, fps: 30, durationInFrames: 150, width: 900, height: 625, insets: false, overlay: false };
    const plain = shotFrame(m, { ...args, speech: { voiceOf: () => undefined, panelGaze: 0 } });
    const down = shotFrame(m, { ...args, speech: { voiceOf: () => undefined, panelGaze: 0, panelGazeY: 1 } });
    expect(down.motions.get(0)!.pose!.eyes!.ty - plain.motions.get(0)!.pose!.eyes!.ty).toBe(3);
  });
});
