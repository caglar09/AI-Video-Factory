import { VERTICAL_SAFE, VectorAsset, VectorShot, type Timeline } from "@ys/core";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dialogueRegions, portraitWide, splitPanelSpecs } from "../src/dialogue-regions.ts";
import { cameraPoint, faceBox, faceCorners, rigToCanvas, shotFrame, shotModel, textBoxOf, type Motion } from "../src/Vector.tsx";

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
  it("dikey geniş çekimde bir, iki ve üç kişiyi güvenli banda taşır", () => {
    const assets = { a: { kind: "character" }, b: { kind: "character" }, c: { kind: "character" }, prop: { kind: "prop" } } as unknown as Timeline["vectorAssets"];
    const empty = VectorShot.parse({ layers: [{ asset: "prop", x: 500 }] });
    expect(portraitWide(empty, assets)).toBe(empty);
    for (const n of [1, 2, 3]) {
      const spec = VectorShot.parse({ layers: ["a", "b", "c"].slice(0, n).map((asset) => ({ asset, x: 1 })) });
      const result = portraitWide(spec, assets);
      expect(result.layers.map((l) => l.x)).toEqual(n === 1 ? [920] : n === 2 ? [794, 1046] : [770, 920, 1070]);
      expect(result.layers.map((l) => l.depth)).toEqual(n === 1 ? [0.2] : n === 2 ? [0.2, 0.2] : [0.75, 0.45, 0.75]);
    }
    const annotated = VectorShot.parse({ layers: [{ asset: "a", x: 1, say: { text: "Merhaba" } }] });
    expect(portraitWide(annotated, assets).layers[0]!.depth).toBe(0.4);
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
  it.each([1, 2, 3])("dikey geniş planda %s kişinin başı güvenli alanda ve diğer başlardan ayrıdır", (count) => {
    const editor = readFileSync("packages/video/test/fixtures/office-comedy/editor.svg", "utf8");
    const manager = readFileSync("packages/video/test/fixtures/office-comedy/manager.svg", "utf8");
    const actor = (id: string, svg: string) => VectorAsset.parse({ id, kind: "character", svg, width: 400, height: 800, meta: { realHeight: 1.7, grounded: true, proportion: "bigHead" } });
    const assets = { a: actor("a", editor), b: actor("b", manager), c: actor("c", editor) };
    const spec = VectorShot.parse({ dialogueLayout: "wide", layers: ["a", "b", "c"].slice(0, count).map((asset, i) => ({ asset, x: 760 + i * 220, depth: 0.3 })) });
    const m = shotModel(spec, assets, "outline", 1080, 1920, false, 5, [], true);
    const ox = (1080 - 1920 * m.fit) / 2, oy = (1920 - 1080 * m.fit) / 2;
    const safe = m.dialogueRegions!.safe;
    for (const frame of [0, 30, 60, 90, 120, 149]) {
      const f = shotFrame(m, { shotId: "wide", frame, fps: 30, durationInFrames: 150, width: 1080, height: 1920, insets: false, overlay: false });
      const heads = m.placed.map((pl) => faceBox(m, f.motions, f.k, pl, true)).map((b) => ({ x: ox + b.x * m.fit, y: oy + b.y * m.fit, w: b.w * m.fit, h: b.h * m.fit }));
      for (const head of heads) {
        expect(head.x).toBeGreaterThanOrEqual(safe.x - 1);
        expect(head.x + head.w).toBeLessThanOrEqual(safe.x + safe.w + 1);
        expect(head.y).toBeGreaterThanOrEqual(safe.y - 1);
        expect(head.y + head.h).toBeLessThanOrEqual(safe.y + safe.h + 1);
      }
      for (let i = 0; i < heads.length; i++) for (let j = i + 1; j < heads.length; j++) {
        const a = heads[i]!, b = heads[j]!;
        expect(Math.min(a.x + a.w, b.x + b.w) <= Math.max(a.x, b.x) || Math.min(a.y + a.h, b.y + b.h) <= Math.max(a.y, b.y), JSON.stringify({ frame, heads })).toBe(true);
      }
    }
  });
  it("dikey geniş planda balon ve ad etiketi yüzleri ve birbirini örtmez", () => {
    const actor = (id: string, name: string) => VectorAsset.parse({ id, kind: "character", width: 400, height: 800,
      svg: readFileSync(`packages/video/test/fixtures/office-comedy/${name}.svg`, "utf8"), meta: { realHeight: 1.7, grounded: true, proportion: "bigHead" } });
    const assets = { a: actor("a", "editor"), b: actor("b", "manager") };
    const spec = VectorShot.parse({ dialogueLayout: "wide", layers: [{ asset: "a", x: 760, depth: 0.3, say: { text: "Merhaba", start: 0, end: 1 } }, { asset: "b", x: 980, depth: 0.3 }], texts: [{ text: "Konuşan", style: "label", x: 760, y: 300 }] });
    const m = shotModel(spec, assets, "outline", 1080, 1920, false, 5, [], true);
    const f = shotFrame(m, { shotId: "wide", frame: 60, fps: 30, durationInFrames: 150, width: 1080, height: 1920, insets: true, overlay: false });
    expect(f.bubbles).toHaveLength(1);
    expect(f.texts).toHaveLength(1);
    const boxes = [f.bubbles[0]!.box, textBoxOf(f.texts[0]!)];
    const heads = m.placed.map((pl) => faceBox(m, f.motions, f.k, pl, true));
    const intersects = (a: { x: number; y: number; w: number; h: number }, b: typeof a) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
    expect(intersects(boxes[0]!, boxes[1]!)).toBe(false);
    expect(f.bubbles[0]!.tail).toBeUndefined();
    for (const box of boxes) for (const head of heads) expect(intersects(box, head)).toBe(false);
  });
});
