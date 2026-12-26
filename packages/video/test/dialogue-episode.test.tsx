// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { Timeline, VectorAsset, VectorShot, typographyForStyle, type TimelineElement } from "@ys/core";
import { readFileSync } from "node:fs";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { dominantVisual } from "../src/cut.ts";
import { splitPanelSpecs } from "../src/dialogue-regions.ts";
import { lintShot } from "../src/lint.ts";
import { dressVisuals } from "../src/setDressing.ts";
import { shotFrame, shotModel } from "../src/Vector.tsx";

const clock = vi.hoisted(() => ({ frame: 0, width: 1080, height: 1920 }));
vi.mock("remotion", async (orig) => ({
  ...(await orig<typeof import("remotion")>()),
  useCurrentFrame: () => clock.frame,
  useVideoConfig: () => ({ fps: 30, width: clock.width, height: clock.height, durationInFrames: 300 }),
  staticFile: (p: string) => `/public/${p}`,
  Sequence: (p: { children: ReactNode }) => <section>{p.children}</section>,
  Audio: () => <audio />,
}));
vi.mock("pixi.js", () => ({ Application: class {}, Graphics: class {} }));

const { Episode } = await import("../src/index.ts");

afterEach(() => {
  cleanup();
  [clock.frame, clock.width, clock.height] = [0, 1080, 1920];
});

const svg = (name: string) => readFileSync(`packages/video/test/fixtures/office-comedy/${name}.svg`, "utf8");
const actor = (id: string, name: string) =>
  VectorAsset.parse({ id, kind: "character", svg: svg(name), width: 400, height: 800, meta: { proportion: "bigHead" } });
const rect = '<svg viewBox="0 0 100 100"><rect width="100" height="100" fill="#884422"/></svg>';
const assets = {
  a: actor("a", "editor"),
  b: actor("b", "manager"),
  box: VectorAsset.parse({ id: "box", kind: "prop", svg: rect, width: 100, height: 100, meta: { realHeight: 0.4, grounded: true } }),
  coin: VectorAsset.parse({ id: "coin", kind: "prop", svg: rect, width: 100, height: 100, meta: { realHeight: 0.05, grounded: false } }),
  shelf: VectorAsset.parse({ id: "shelf", kind: "prop", svg: rect, width: 100, height: 200, meta: { realHeight: 1.8, grounded: true } }),
  room: VectorAsset.parse({ id: "room", kind: "background", svg: '<svg viewBox="0 0 1920 1080"><rect width="1920" height="1080" fill="#aaaaaa"/></svg>', width: 1920, height: 1080, meta: { floorY: 700 } }),
};
const shot = (dialogueLayout: string, people: string[], extra: Record<string, unknown> = {}) =>
  VectorShot.parse({ dialogueLayout, background: "room", layers: people.map((asset, i) => ({ asset, x: 700 + i * 500, depth: 0.3 })), ...extra });
const visual = (shotId: string, vector: VectorShot, fromFrame = 0, durationInFrames = 90) =>
  ({ shotId, kind: "motion_graphic" as const, assetUrl: "", fromFrame, durationInFrames, ambience: "none" as const, playbackRate: 1, vector });
const words = [
  { text: "Merhaba", startMs: 400, endMs: 800, speaker: "a" },
  { text: "selam", startMs: 3200, endMs: 3900, speaker: "b" },
  { text: "evet", startMs: 5200, endMs: 5900, speaker: "a" },
];
const element: TimelineElement = { id: "e1", kind: "card", text: "Kısa bir cümle", fromFrame: 90, durationInFrames: 90, lane: 0, lanes: 1 };
const timeline = (extra: object = {}) => ({
  episodeId: "e", fps: 30, width: clock.width, height: clock.height, lang: "tr", palette: ["#20243f", "#3a4a66", "#ffd84d"], lineStyle: "outline",
  visuals: [
    visual("s1-sh1", shot("split", ["a", "b"], { texts: [{ text: "Ada", style: "label", x: 700, y: 200 }] })),
    visual("s2-sh1", shot("card_speaker", ["a"], { elementRoom: true }), 90),
  ],
  audio: [], captions: words, speech: words, elements: [element], vectorAssets: assets, ...extra,
}) as unknown as Timeline;

const draw = (frame: number, data: Timeline) => {
  clock.frame = frame;
  return render(<Episode timeline={data} />).container;
};

describe("diyalog bölümünün çizimi", () => {
  it.each([[1080, 1920], [1920, 1080]])("bölünmüş ekran iki yarı ve ayraçla dolar (%i×%i)", (width, height) => {
    [clock.width, clock.height] = [width, height];
    const view = draw(15, timeline());
    expect([...view.querySelectorAll("[data-panel]")]).toHaveLength(2);
    const seam = view.querySelector<HTMLElement>("[data-seam]")!;
    expect(seam.style.width).toBe(height > width ? `${width}px` : "8px");
    const band = view.querySelector<HTMLElement>("[data-caption-band]");
    if (height > width) expect(band!.textContent).toContain("Merhaba");
    else expect(band).toBeNull();
  });

  it("dikey bölünmüş ekranın bandı altyazı arasında da durur", () => {
    const band = draw(3, timeline()).querySelector<HTMLElement>("[data-caption-band]")!;
    expect(band.textContent).toBe("");
    expect(band.style.background).not.toBe("");
  });

  it("öğeli karede öğe seçilen yazı tipiyle çizilir; geçişin ilk yarısında altyazı bandı giden çekimindir", () => {
    const typography = typographyForStyle({ pack: "office-comedy" }, "tr");
    const view = draw(130, timeline({ typography }));
    expect(view.querySelector("[data-element]")!.textContent).toContain("Kısa bir cümle");
    cleanup();
    // Öğeli (bölünmemiş) karede bant şeritsizdir.
    const plain = draw(165, timeline()).querySelector<HTMLElement>("[data-caption-band]")!;
    expect([plain.textContent, plain.style.background]).toEqual(["evet", ""]);
    cleanup();
    // Geçişin ilk karesi: altta bölünmüş ekran sürer, bant da onunkidir.
    expect(draw(91, timeline()).querySelector("[data-caption-band]")).not.toBeNull();
    const visuals = timeline().visuals;
    expect(dominantVisual(visuals, [], 91)).toBe(visuals[1]);
  });
});

describe("diyalog çekiminin denetimi", () => {
  const size = { width: 1080, height: 1920 };

  it("bölünmüş ekranın yarıları ayrı denetlenir; katman numaraları asıl çekiminkidir", () => {
    const say = { text: "Buradayım", kind: "speech" as const };
    const spec = shot("split", ["a", "b"], { layers: [{ asset: "a", x: 700 }, { asset: "b", x: 1200, say }, { asset: "yok", x: 900 }] });
    const issues = lintShot(visual("s", spec), assets, size);
    expect(issues.filter((i) => i.code === "missing_asset").map((i) => i.layer)).toEqual([2, 2]);
    // Tek kişiyle bölünme olmaz: çekim bütün kare olarak denetlenir.
    expect(lintShot(visual("s", shot("split", ["a"])), assets, size)).toEqual([]);
    expect(lintShot(visual("s", shot("wide", ["a"], { layers: [{ asset: "a", x: 700, say }] })), assets, size)).toEqual([]);
  });

  it("panelde uzun balon küçülerek güvenli alana sığar; her yer yüzle doluysa çizilmez", () => {
    const say = { text: "Buradayım ve bunu uzun uzun anlatacağım", kind: "speech" as const };
    const spec = shot("split", ["a"], { layers: [{ asset: "a", x: 700, say }, { asset: "box", x: 900, heldBy: 0 }], callout: 1 });
    const model = shotModel(spec, assets, "outline", 1080, 960, false, 3, [], false, 0);
    const frame = () => shotFrame(model, { shotId: "p", frame: 45, fps: 30, durationInFrames: 90, width: 1080, height: 960, insets: true, overlay: false });
    const [bubble] = frame().bubbles;
    expect(bubble!.box.w * model.fit).toBeLessThanOrEqual(model.dialogue!.safe.w + 1);
    // Güvenli alan bir yüzün içinde kalırsa boş yer yoktur.
    const tight = shotModel(spec, assets, "outline", 1080, 960, false, 3, [], false, 0);
    tight.dialogue = { ...tight.dialogue!, safe: { x: 470, y: 380, w: 60, h: 40 } };
    expect(shotFrame(tight, { shotId: "p", frame: 45, fps: 30, durationInFrames: 90, width: 1080, height: 960, insets: true, overlay: false }).bubbles).toEqual([]);
  });

  it("bölünmüş ekranın yazı ve tutulan eşya başvuruları yarılara dağıtılır", () => {
    const spec = shot("split", ["a", "b"], {
      layers: [{ asset: "a", x: 700 }, { asset: "b", x: 1100 }, { asset: "box", x: 900, heldBy: 9 }],
      texts: [{ text: "Başlık", style: "title", x: 100, y: 100 }],
    });
    const panels = splitPanelSpecs(spec, assets);
    expect(panels.map((p) => [p.indices, p.spec.texts.length])).toEqual([[[0, 2], 1], [[1, 2], 0]]);
  });

  it("set eşyası diyalog çekiminde karenin kendi ölçüsüyle yerleşir", () => {
    const out = dressVisuals([visual("s1-sh1", shot("wide", ["a"]))], assets, { room: ["shelf"] }, 30, size);
    expect(out).toHaveLength(1);
  });

  it("ölçüsüz denetim 1920×1080 sayar; bölünmüş ekranda katmansız bulgu da taşınır; boş panelde etiket kafa aramaz", () => {
    const missing = shot("split", ["a", "b"], { background: "yok" });
    expect(lintShot(visual("s", missing), assets).filter((i) => i.code === "missing_asset").map((i) => i.layer)).toEqual([undefined, undefined]);
    const empty = shot("split", [], { texts: [{ text: "Ada", style: "label", x: 700, y: 200 }] });
    const model = shotModel(empty, assets, "outline", 1080, 960, false, 3, [], false, 0);
    // Kişisiz panelde etiket kafaya bağlanmaz: yönetmenin verdiği yerde durur.
    expect(shotFrame(model, { shotId: "p", frame: 45, fps: 30, durationInFrames: 90, width: 1080, height: 960, insets: true, overlay: false }).texts).toHaveLength(1);
  });

  it("bölünmüş panelde ad etiketi köşededir; panelde olmayan kişinin etiketi gösterilmez", () => {
    const cem = VectorAsset.parse({ ...assets.b, id: "c", meta: { proportion: "bigHead", check: { kind: "character", name: "Cem", guess: "a man", recognizable: 8, passed: true } } });
    const spec = shot("split", ["a"], { texts: [{ text: "Ada", style: "label", x: 700, y: 200 }, { text: "Cem", style: "label", x: 800, y: 200 }] });
    const model = shotModel(spec, { ...assets, c: cem }, "outline", 1080, 960, false, 3, [], false, 0);
    const out = shotFrame(model, { shotId: "p", frame: 45, fps: 30, durationInFrames: 90, width: 1080, height: 960, insets: true, overlay: false });
    expect(out.texts.map((t) => t.text.text)).toEqual(["Ada"]);
    expect(out.texts[0]!.x).toBeLessThan(540);
  });

  it("büyütme balonu diyalogda güvenli alanın içindeki yere konur", () => {
    const spec = shot("wide", ["a"], { layers: [{ asset: "a", x: 700 }, { asset: "coin", x: 800, heldBy: 0 }], callout: 1 });
    const model = shotModel(spec, assets, "outline", 1920, 1080, false, 3);
    const out = shotFrame(model, { shotId: "p", frame: 60, fps: 30, durationInFrames: 90, width: 1920, height: 1080, insets: true, overlay: false });
    const safe = model.dialogue!.safe;
    expect(out.inset!.at[0]).toBeGreaterThan(safe.x);
    expect(out.inset!.at[0]).toBeLessThan(safe.x + safe.w);
  });
});
