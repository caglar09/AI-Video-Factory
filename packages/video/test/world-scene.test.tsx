// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { RIG, TimelineVisual, VectorAsset, VectorShot } from "@ys/core";
import { useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const clock = vi.hoisted(() => ({ frame: 0 }));
vi.mock("remotion", async (orig) => ({
  ...(await orig<typeof import("remotion")>()),
  useCurrentFrame: () => clock.frame,
  useVideoConfig: () => ({ fps: 30, width: 1920, height: 1080, durationInFrames: 300 }),
  Img: (p: object) => <img {...p} />,
}));

// 3D tuvaller ayrı testte (world3d-view.test.tsx): burada yalnız sahneye neyle konduğu ve WebGL açılamazsa 2D'ye dönüş.
const seen = vi.hoisted(() => ({ fail: false, stage: undefined as undefined | Record<string, unknown>, room: undefined as undefined | Record<string, unknown> }));
vi.mock("../src/World3D.tsx", () => ({
  WorldRoom: (p: Record<string, unknown> & { onFail: () => void }) => {
    seen.room = p;
    useEffect(() => {
      if (seen.fail) p.onFail();
    }, [p]);
    return <div data-world="room" />;
  },
  WorldStage: (p: Record<string, unknown>) => {
    seen.stage = p;
    return <div data-world="stage" />;
  },
}));

const { VectorScene, worldSetup, worldFrame, cropAt, cameraPoint, rasterPx, shotModel, shotFrame, WORLD_TAG } = await import("../src/Vector.tsx");
const { visualVector } = await import("../src/entrance.ts");

const FIG = { skin: "#e8b796", hair: { style: "short", color: "#3b2a20" }, top: { style: "shirt", color: "#4a78b8" }, bottom: { style: "trousers", color: "#2f3542" }, shoes: "#222222" };
const PARTS = Object.keys(RIG.pivots);
const rig = (fill: string) => `<svg viewBox="0 0 400 800">${PARTS.map((p) => `<g id="${p}"><rect width="10" height="10" fill="${fill}"/></g>`).join("")}</svg>`;
const asset = (id: string, kind: "character" | "prop" | "background", svg: string, width: number, height: number, meta: object = {}) => VectorAsset.parse({ id, kind, svg, width, height, meta });
const ASSETS = {
  ann: asset("ann", "character", rig("#335533"), 400, 800, { figure: FIG, check: { kind: "character", name: "Ann Smith", recognizable: 8, passed: true } }),
  robo: asset("robo", "character", rig("#777777"), 400, 800),
  desk: asset("desk", "prop", '<svg viewBox="0 0 200 100"><rect width="200" height="100" fill="#996633"/></svg>', 200, 100, { realHeight: 0.75, surface: 0.9, grounded: true }),
  laptop: asset("laptop", "prop", '<svg viewBox="0 0 200 150"><rect width="200" height="150" fill="#dddddd"/><rect id="laptop-screen" x="20" y="10" width="160" height="100" fill="#1b2430"/></svg>', 200, 150, { realHeight: 0.25 }),
  tv: asset("tv", "prop", '<svg viewBox="0 0 200 150"><rect width="200" height="150" fill="#dddddd"/><rect id="tv-screen" x="20" y="10" width="160" height="100" fill="#1b2430"/></svg>', 200, 150, { realHeight: 0.6, grounded: true }),
  lamp: asset("lamp", "prop", '<svg viewBox="0 0 50 200"><rect width="50" height="200" fill="#ffcc00"/></svg>', 50, 200, { realHeight: 1.6, grounded: true }),
  room: asset("room", "background", '<svg viewBox="0 0 1920 1080"><rect id="wall" width="1920" height="1080" fill="#aaaaaa"/></svg>', 1920, 1080, { floorY: 700 }),
  map: asset("map", "background", '<svg viewBox="0 0 1920 1080"><rect id="sea" width="1920" height="1080" fill="#3355aa"/></svg>', 1920, 1080, { exact: true }),
};
const visual = (vector: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  TimelineVisual.parse({ shotId: "s1-sh1", kind: "motion_graphic", assetUrl: "", fromFrame: 0, durationInFrames: 300, vector: VectorShot.parse({ background: "room", ...vector }), ...extra });
const SHOT = {
  camera: { zoomFrom: 1.6, zoomTo: 1.8, panX: 0 },
  layers: [
    { asset: "desk", x: 900, depth: 0.2 },
    { asset: "laptop", x: 900, on: 0, screen: { kind: "code", title: "main.ts", lines: ["let a = 1"] } },
    { asset: "ann", x: 900, depth: 0.45, anims: [{ type: "typing", start: 0, end: 1 }] },
    { asset: "robo", x: 1300, depth: 0.4, say: { text: "Merhaba" } },
    { asset: "lamp", x: 400, depth: 0.1, anims: [{ type: "draw_on", start: 0, end: 0.9 }] },
    { asset: "tv", x: 1600, depth: 0.15, flip: true, screen: { kind: "text", title: "Haber", lines: [] } },
  ],
  texts: [
    { text: "Ann Smith", x: 900, y: 300, style: "label" },
    { text: "2003", x: 100, y: 100, style: "title" },
  ],
};

afterEach(() => {
  cleanup();
  clock.frame = 0;
  Object.assign(seen, { fail: false, stage: undefined, room: undefined });
});

describe("3D sahne (world) vektör sahnesinde", () => {
  it("oda ve sahne tuvali çizilir, 2D katmanlar çizilmez; büyüteç kapalı", () => {
    clock.frame = 150;
    const { container } = render(<VectorScene visual={visual(SHOT)} assets={ASSETS} palette={["#112233", "#445566", "#ffcc00"]} world />);
    expect(container.querySelector("[data-world=room]")).not.toBeNull();
    expect(container.querySelector("[data-world=stage]")).not.toBeNull();
    expect(container.querySelector('[id$="-2-head"]')).toBeNull();
    const items = seen.stage!.items as { kind: string; index: number }[];
    expect(items.map((i) => i.kind).sort()).toEqual(["card", "card", "card", "figure", "laptop", "table"]);
    expect((seen.stage!.figures as Map<number, unknown>).has(2)).toBe(true);
    expect(seen.room!.svg).toBe(ASSETS.room.svg);
  });

  it("WebGL açılamazsa aynı çekim 2D çizilir; haritada 3D yok", () => {
    seen.fail = true;
    const { container } = render(<VectorScene visual={visual(SHOT)} assets={ASSETS} palette={[]} world />);
    expect(container.querySelector("[data-world=room]")).toBeNull();
    expect(container.querySelector('[id$="-3-head"]')).not.toBeNull();
    seen.fail = false;
    cleanup();
    const map = render(<VectorScene visual={visual({ ...SHOT, background: "map" })} assets={ASSETS} palette={[]} world />);
    expect(map.container.querySelector("[data-world=room]")).toBeNull();
  });
});

describe("3D sahne kurgusu (worldSetup, worldFrame)", () => {
  const modelOf = (vec: Record<string, unknown>) => {
    const v = visual(vec);
    return { v, model: shotModel(visualVector(v, ASSETS, 30)!, ASSETS, "outline", 1920, 1080, false, 10) };
  };

  it("2D kameranın kırpması: ekranın sol üstü kırpmanın köşesi", () => {
    const cam = { zoomFrom: 1, zoomTo: 2, panX: 0.2, focusX: 700, focusY: 400 };
    for (const k of [0, 0.5, 1]) {
      const c = cropAt(cam, k, false);
      const [x, y] = cameraPoint(cam, k, false, [c.x, c.y]);
      expect(x).toBeCloseTo(0, 6);
      expect(y).toBeCloseTo(0, 6);
    }
  });

  it("hareketin ekseni öznede, yoksa odağa en yakın kişide, kimse yoksa ortada", () => {
    const wide = { ...SHOT, camera: { zoomFrom: 1, zoomTo: 1, panX: 0 } };
    const { model } = modelOf(wide);
    const a = worldSetup(model, "s1-sh1");
    expect(a.layers.size).toBe(6);
    const keyed = modelOf({ ...wide, key: 5 });
    expect(worldSetup(keyed.model, "s1-sh1").move.pivot).not.toEqual(a.move.pivot);
    const empty = modelOf({ layers: [{ asset: "lamp", x: 400, depth: 0.1 }] });
    expect(worldSetup(empty.model, "s1-sh1").move.pivot[2]).toBeLessThan(0);
  });

  it("büyük başta etiketin bağlandığı kafa tepesi saçın hizasındadır", () => {
    const assets = { ...ASSETS, robo: asset("robo", "character", rig("#777777"), 400, 800, { proportion: "bigHead", check: { kind: "character", name: "Bolt", recognizable: 9, passed: true } }) };
    const v = visual({ layers: [{ asset: "robo", x: 960, depth: 0.9 }], texts: [{ text: "Bolt", x: 960, y: 300, style: "label" }] });
    const model = shotModel(v.vector!, assets, "outline", 1920, 1080, false, 10);
    const frame = shotFrame(model, { shotId: v.shotId, frame: 0, fps: 30, durationInFrames: 300, width: 1920, height: 1080, insets: false, overlay: false });
    const setup = { ...worldSetup(model, v.shotId), move: { kind: "truck" as const, amount: 0.4, pivot: [0, 1, -5] as const } };
    const w = worldFrame(setup, { ...model, drawnAt: frame.drawnAt, motions: frame.motions, k: 1, p: 1, dur: 10, shotId: v.shotId });
    const label = frame.texts[0]!;
    expect(w.text(label).x).not.toBeCloseTo(label.x, 3);
  });

  it("kafaya bağlı etiket ve balon kişiyle kayar; bilgi kartı ve uzaktaki yazı yerinde", () => {
    const { v, model } = modelOf(SHOT);
    const setup = { ...worldSetup(model, "s1-sh1"), move: { kind: "truck" as const, amount: 0.4, pivot: [0, 1, -5] as const } };
    const frame = shotFrame(model, { shotId: v.shotId, frame: 299, fps: 30, durationInFrames: 300, width: 1920, height: 1080, insets: false, overlay: false });
    const w = worldFrame(setup, { ...model, drawnAt: frame.drawnAt, motions: frame.motions, k: 1, p: 1, dur: 10, shotId: v.shotId });
    const label = frame.texts.find((t) => !t.card)!;
    const moved = w.text(label);
    expect(moved.x).not.toBeCloseTo(label.x, 3);
    const card = frame.texts.find((t) => t.card)!;
    expect(w.text(card)).toBe(card);
    expect(w.text({ ...label, x: label.x + WORLD_TAG.reach * 4 })).toEqual({ ...label, x: label.x + WORLD_TAG.reach * 4 });
    // Balon etiketin bağlandığı kafanın yanında.
    const [lx, ly] = [label.x, label.y];
    const bubble = { box: { x: lx - 100, y: ly - 80, w: 200, h: 80 }, rows: ["Merhaba"], size: 36, kind: "speech" as const, q: 1, fade: 1 };
    const b = w.bubble({ ...bubble, tail: { base: [[lx - 10, ly], [lx + 10, ly]], tip: [lx, ly] } });
    expect(b.box.x - bubble.box.x).toBeCloseTo(moved.x - label.x, 6);
    expect(b.tail!.tip[0] - lx).toBeCloseTo(moved.x - label.x, 6);
    expect(w.bubble({ ...bubble, box: { ...bubble.box, x: 5000 } }).box.x).toBe(5000);
    // Kuyruksuz balon kutusunun altından bağlanır.
    expect(w.bubble(bubble).box.x - bubble.box.x).toBeCloseTo(moved.x - label.x, 6);
  });

  it("levha çizimi: iskelet kuralları, elle çizimin CSS'i, aynalı ekranın yazısı önceden aynalı; çizim bitmeden ekran yok", () => {
    const { v, model } = modelOf(SHOT);
    const setup = worldSetup(model, "s1-sh1");
    const at = (frameNo: number) => {
      const f = shotFrame(model, { shotId: v.shotId, frame: frameNo, fps: 30, durationInFrames: 300, width: 1920, height: 1080, insets: false, overlay: false });
      return worldFrame(setup, { ...model, drawnAt: f.drawnAt, motions: f.motions, k: frameNo / 299, p: frameNo / 300, dur: 10, shotId: v.shotId, paper: "#fffaf0" });
    };
    const w = at(100);
    const card = (i: number) => w.items.find((it) => it.index === i) as { raster: { svg: string; px: [number, number] } };
    // Kukla (figürsüz karakter): iskeletin o anki kuralları.
    expect(card(3).raster.svg).toContain("<style>");
    expect(card(3).raster.svg).toContain("transform-box:view-box");
    // Elle çizilen lamba: çizim CSS'i.
    expect(card(4).raster.svg).toContain("stroke-dashoffset");
    // Aynalı televizyon: ekran yazısı önceden aynalanır.
    expect(card(5).raster.svg).toContain("scale(-1 1)");
    // Dizüstü yazana dönük: ekran dokusu yok.
    expect(w.items.find((it) => it.index === 1)).toMatchObject({ kind: "laptop", away: true });
    // Çekimin başında elle çizilen nesnenin ekranı yok (ekransız lamba); televizyonun ekranı hep var.
    expect(at(0).items.find((it) => it.index === 5)).toBeDefined();
    // Alan derinliği: bulanık katmanın dokusu bulanık (ekran px'i doku px'ine, yarım px adımla); net olan net.
    const f = shotFrame(model, { shotId: v.shotId, frame: 100, fps: 30, durationInFrames: 300, width: 1920, height: 1080, insets: false, overlay: false });
    const soft = worldFrame(setup, { ...model, drawnAt: f.drawnAt, motions: f.motions, k: 1, p: 1, dur: 10, shotId: v.shotId, blur: new Map([[3, 4.1]]) });
    const robo = soft.items.find((it) => it.index === 3) as unknown as { raster: { blur: number; px: [number, number] } };
    const box = f.drawnAt.get(3)!;
    expect(robo.raster.blur).toBeCloseTo((4 * robo.raster.px[0]) / box.width / model.cam.zoomTo, 1);
    expect((soft.items.find((it) => it.index === 4) as unknown as { raster: { blur?: number } }).raster.blur).toBeUndefined();
  });

  it("çizimli bölümde masa ve dizüstü levha; yazan kuklanın ön kolları dizüstünün önündeki ikinci levhada", () => {
    const drawn = { ...ASSETS, ann: { ...ASSETS.ann, meta: { ...ASSETS.ann.meta, figure: undefined } } };
    const v = visual(SHOT);
    const model = shotModel(visualVector(v, drawn, 30)!, drawn, "outline", 1920, 1080, false, 10);
    expect(model.keys?.get(2)?.device).toBe(1);
    const setup = worldSetup(model, "s1-sh1");
    const at = (frameNo: number) => {
      const f = shotFrame(model, { shotId: v.shotId, frame: frameNo, fps: 30, durationInFrames: 300, width: 1920, height: 1080, insets: false, overlay: false });
      return worldFrame(setup, { ...model, drawnAt: f.drawnAt, motions: f.motions, k: frameNo / 299, p: frameNo / 300, dur: 10, shotId: v.shotId });
    };
    const w = at(150);
    expect(w.items.filter((it) => it.index >= 0 && it.index <= 2).map((it) => it.kind)).toEqual(["card", "card", "card"]);
    const typist = w.items.find((it) => it.index === 2) as unknown as { raster: { svg: string }; pos: number[]; w: number };
    const hands = w.items.find((it) => it.index === -3) as unknown as { kind: string; raster: { svg: string }; pos: number[]; w: number };
    // Kişinin levhasında ön kollar gizli; ikinci levhada yalnız onlar (geri kalanı gizli, masanın üstüne kadar kırpılmış).
    expect(typist.raster.svg).toContain("s1-sh1-2-forearm-l");
    expect(typist.raster.svg).toContain("{visibility:hidden}");
    expect(hands.kind).toBe("card");
    expect(hands.raster.svg).toContain("{visibility:visible}");
    expect(hands.raster.svg).toContain('clip-path="url(#s1-sh1-2-kc)"');
    // Dizüstünün hemen önünde; taban kamerada kişinin levhasıyla aynı yere düşer (daha yakın, o oranda küçük).
    const laptop = setup.layers.get(1)!;
    expect(-hands.pos[2]!).toBeCloseTo(laptop.d - 0.03, 6);
    expect(hands.w / typist.w).toBeCloseTo(-hands.pos[2]! / -typist.pos[2]!, 6);
    // Yazmadığı anda ikinci levha yok, ön kollar kendi levhasında.
    const idle = { ...SHOT, layers: SHOT.layers.map((l, i) => (i === 2 ? { ...l, anims: [{ type: "typing", start: 0.6, end: 1 }] } : l)) };
    const iv = visual(idle);
    const im = shotModel(visualVector(iv, drawn, 30)!, drawn, "outline", 1920, 1080, false, 10);
    const f0 = shotFrame(im, { shotId: iv.shotId, frame: 0, fps: 30, durationInFrames: 300, width: 1920, height: 1080, insets: false, overlay: false });
    const w0 = worldFrame(worldSetup(im, "s1-sh1"), { ...im, drawnAt: f0.drawnAt, motions: f0.motions, k: 0, p: 0, dur: 10, shotId: iv.shotId });
    expect(w0.items.some((it) => it.index < 0)).toBe(false);
    expect((w0.items.find((it) => it.index === 2) as { raster: { svg: string } }).raster.svg).not.toContain("{visibility:hidden}");
  });

  it("dizüstü kimse yazmıyorsa ekranıyla kameraya döner (ekranın çizimdeki yeri dokunun kesri)", () => {
    const { v, model } = modelOf({ ...SHOT, layers: SHOT.layers.map((l, i) => (i === 2 ? { ...l, anims: [] } : l)) });
    const setup = worldSetup(model, "s1-sh1");
    const f = shotFrame(model, { shotId: v.shotId, frame: 150, fps: 30, durationInFrames: 300, width: 1920, height: 1080, insets: false, overlay: false });
    const w = worldFrame(setup, { ...model, drawnAt: f.drawnAt, motions: f.motions, k: 0.5, p: 0.5, dur: 10, shotId: v.shotId });
    const lap = w.items.find((it) => it.index === 1) as { uv: number[]; raster: { svg: string } };
    expect(lap.uv[0]).toBeCloseTo(0.1, 1);
    expect(lap.raster.svg).toContain("<svg");
  });

  it("levhanın piksel boyu: en büyük zoom'da ekrandakinin 1,25 katı, en çok 2048", () => {
    expect(rasterPx(100, 50, 2)).toEqual([250, 125]);
    expect(rasterPx(4000, 1000, 1)).toEqual([2048, 512]);
    expect(rasterPx(0, 0, 1)).toEqual([1, 1]);
  });
});

describe("3D sahne: kenar durumları", () => {
  it("arkadaki atmosfer, sis, figüranlar ve konuşma balonu 3D sahnede de çizilir (balon kafayla kayar)", () => {
    clock.frame = 150;
    const crowd = { size: "group", action: "listen", dress: "casual" };
    const { container } = render(
      <VectorScene visual={visual({ ...SHOT, camera: { zoomFrom: 1, zoomTo: 1, panX: 0 }, crowd }, { ambience: "dust" })} assets={ASSETS} palette={[]} ambience="dust" world />,
    );
    expect(container.querySelector("[data-world=stage]")).not.toBeNull();
    expect(container.querySelector("svg[data-bubbles]")).not.toBeNull();
    cleanup();
    const fog = render(<VectorScene visual={visual(SHOT, { ambience: "fog" })} assets={ASSETS} palette={[]} ambience="fog" world />);
    expect(fog.container.querySelector("[data-world=room]")).not.toBeNull();
  });

  it("odaklı kamera, çizilirken gizli ekran, ekranı bulunmayan dizüstü, pozu olmayan figür", () => {
    const vec = {
      camera: { zoomFrom: 1.2, zoomTo: 1.4, panX: 0, focusX: 800, focusY: 500 },
      layers: [
        { asset: "desk", x: 900, depth: 0.2 },
        { asset: "laptop2", x: 900, on: 0 },
        { asset: "ann", x: 400, depth: 0.45 },
        { asset: "tv", x: 1600, depth: 0.15, screen: { kind: "text", title: "Haber", lines: [] }, anims: [{ type: "draw_on", start: 0, end: 0.9 }] },
      ],
    };
    const assets = { ...ASSETS, laptop2: asset("laptop2", "prop", '<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="5" fill="#888"/></svg>', 10, 10, { realHeight: 0.25 }) };
    const v = visual(vec);
    const model = shotModel(visualVector(v, assets, 30)!, assets, "outline", 1920, 1080, false, 10);
    const setup = worldSetup(model, "s1-sh1");
    const f = shotFrame(model, { shotId: v.shotId, frame: 60, fps: 30, durationInFrames: 300, width: 1920, height: 1080, insets: false, overlay: false });
    const motions = new Map(f.motions);
    motions.set(2, { ...motions.get(2)!, pose: undefined });
    const w = worldFrame(setup, { ...model, drawnAt: f.drawnAt, motions, k: 0.2, p: 0.2, dur: 10, shotId: v.shotId });
    const tv = w.items.find((it) => it.index === 3) as { raster: { svg: string } };
    expect(tv.raster.svg).not.toContain("<g transform=");
    const lap = w.items.find((it) => it.index === 1)!;
    expect(lap.kind).toBe("laptop");
    expect("uv" in lap).toBe(false);
    expect(w.figures.get(2)!.pose).toEqual({});
  });

  it("katman işaretlemesinin önbelleği sınırlı: çok sayıda çizim sorunsuz döner", async () => {
    const { layerMarkup } = await import("../src/Vector.tsx");
    const v = visual({ layers: [{ asset: "lamp", x: 400, depth: 0.1, anims: [{ type: "draw_on", start: 0, end: 1 }] }] });
    const model = shotModel(visualVector(v, ASSETS, 30)!, ASSETS, "outline", 1920, 1080, false, 10);
    const f = shotFrame(model, { shotId: v.shotId, frame: 10, fps: 30, durationInFrames: 300, width: 1920, height: 1080, insets: false, overlay: false });
    for (let i = 0; i < 300; i++) expect(layerMarkup({ layer: model.spec.layers[0]!, asset: ASSETS.lamp, motion: f.motions.get(0)!, prefix: `p${i}-`, draw: 0.5, w: 50, h: 200 }).plan).toBeDefined();
  });
});

describe("3D sahne: odaksız kamera", () => {
  it("kameranın odağı verilmemişse kare ortası sayılır (en yakın kişi ona göre seçilir)", () => {
    const v = visual(SHOT);
    const model = shotModel(visualVector(v, ASSETS, 30)!, ASSETS, "outline", 1920, 1080, false, 10);
    const bare = worldSetup({ ...model, cam: { zoomFrom: 1.6, zoomTo: 1.6, panX: 0 }, subject: undefined, spec: { ...model.spec, key: undefined } }, "s1-sh1");
    expect(bare.move.pivot[2]).toBeLessThan(0);
  });
});

describe("3D sahne: büyüteç", () => {
  it("büyüteç yerinde kalır, göstergesi nesnenin hareketli kameradaki yerine kayar; tabanda kayma yok", () => {
    const v = visual(SHOT);
    const model = shotModel(visualVector(v, ASSETS, 30)!, ASSETS, "outline", 1920, 1080, false, 10);
    const f = shotFrame(model, { shotId: v.shotId, frame: 150, fps: 30, durationInFrames: 300, width: 1920, height: 1080, insets: false, overlay: false });
    const setup = worldSetup(model, "s1-sh1");
    const inset = { asset: model.safe.tv!, target: [1500, 600] as [number, number], at: [300, 300] as [number, number] };
    const still = worldFrame({ ...setup, move: { kind: "none", amount: 0, pivot: [0, 1, -5] } }, { ...model, drawnAt: f.drawnAt, motions: f.motions, k: 0.5, p: 0.5, dur: 10, shotId: v.shotId });
    expect(still.inset(inset).target[0]).toBeCloseTo(1500, 6);
    const moving = worldFrame({ ...setup, move: { kind: "truck", amount: 0.4, pivot: [0, 1, -5] } }, { ...model, drawnAt: f.drawnAt, motions: f.motions, k: 1, p: 1, dur: 10, shotId: v.shotId });
    const out = moving.inset(inset);
    expect(out.at).toEqual([300, 300]);
    expect(out.target[0]).not.toBeCloseTo(1500, 3);
  });

  it("figüran kendi derinliğinde: tabanda yerinde, kayan kamerada odayla birlikte kayar, yaklaşan kamerada büyür", () => {
    const v = visual(SHOT);
    const model = shotModel(visualVector(v, ASSETS, 30)!, ASSETS, "outline", 1920, 1080, false, 10);
    const f = shotFrame(model, { shotId: v.shotId, frame: 150, fps: 30, durationInFrames: 300, width: 1920, height: 1080, insets: false, overlay: false });
    const setup = worldSetup(model, "s1-sh1");
    const at = { x: 1500, y: 650, h: 300, w: 130 };
    const frameOf = (move: Parameters<typeof worldFrame>[0]["move"]) =>
      worldFrame({ ...setup, move }, { ...model, drawnAt: f.drawnAt, motions: f.motions, k: 1, p: 1, dur: 10, shotId: v.shotId });
    const still = frameOf({ kind: "none", amount: 0, pivot: [0, 1, -5] }).stand(1.7, at);
    for (const key of ["x", "y", "h", "w"] as const) expect(still[key]).toBeCloseTo(at[key], 6);
    // Kamera sağa kayınca figüran sola kayar; boyu aynı kalır.
    const slid = frameOf({ kind: "truck", amount: 0.4, pivot: [0, 1, -5] }).stand(1.7, at);
    expect(slid.x).toBeLessThan(at.x - 10);
    expect(slid.h).toBeCloseTo(at.h, 0);
    // Yaklaşan kamerada büyür, eni boyuyla aynı oranda.
    const pushed = frameOf({ kind: "push", amount: 0.12, pivot: [0, 1, -5] }).stand(1.7, at);
    expect(pushed.h).toBeGreaterThan(at.h);
    expect(pushed.w / pushed.h).toBeCloseTo(at.w / at.h, 6);
    // Duvar düzlemi: tabanda dönüşüm yok, kayan kamerada sola kayar, yaklaşanda büyür.
    const parse = (css: string) => css.match(/-?[\d.]+/g)!.map(Number);
    expect(parse(frameOf({ kind: "none", amount: 0, pivot: [0, 1, -5] }).wall).map((v) => Math.round(v * 1000) / 1000)).toEqual([0, 0, 1]);
    expect(parse(frameOf({ kind: "truck", amount: 0.4, pivot: [0, 1, -5] }).wall)[0]).toBeLessThan(-10);
    expect(parse(frameOf({ kind: "push", amount: 0.12, pivot: [0, 1, -5] }).wall)[2]).toBeGreaterThan(1);
  });

  it("3D sahnede büyüteç çizilir (küçük anlatılan nesne)", () => {
    clock.frame = 200;
    const vec = { layers: [{ asset: "ann", x: 1300, depth: 0.5 }, { asset: "cup", x: 0, heldBy: 0 }, { asset: "panorama", x: 960, y: 1080, height: 1080 }] };
    const assets = {
      ...ASSETS,
      cup: asset("cup", "prop", '<svg viewBox="0 0 100 100"><rect id="cup" width="100" height="100" fill="#00ff00"/></svg>', 100, 100, { realHeight: 0.3 }),
      panorama: asset("panorama", "prop", '<svg viewBox="0 0 1920 1080"><rect id="panorama" width="1920" height="1080" fill="#999999"/></svg>', 1920, 1080, { grounded: false }),
    };
    const { container } = render(<VectorScene visual={visual(vec)} assets={assets} palette={[]} world />);
    expect(container.querySelector("[data-world=stage]")).not.toBeNull();
    expect(container.querySelector('[data-callout="cup"]')).not.toBeNull();
  });
});

describe("3D sahne: kamera hareketi anlatımdan", () => {
  const setupOf = (vec: Record<string, unknown>) => {
    const v = visual(vec);
    return worldSetup(shotModel(visualVector(v, ASSETS, 30)!, ASSETS, "outline", 1920, 1080, false, 10), "s1-sh1");
  };
  it("yönetmenin hareketi uygulanır; yürüyen varsa onun yönünde kayar; yakın çekimde nesneye yaklaşır", () => {
    const wide = { camera: { zoomFrom: 1, zoomTo: 1, panX: 0 } };
    expect(setupOf({ ...wide, camera: { ...wide.camera, move: "orbit_left" }, layers: [{ asset: "ann", x: 900, depth: 0.4 }] }).move).toMatchObject({ kind: "arc" });
    expect(setupOf({ ...wide, camera: { ...wide.camera, move: "orbit_left" }, layers: [{ asset: "ann", x: 900, depth: 0.4 }] }).move.amount).toBeLessThan(0);
    const walk = setupOf({ ...wide, layers: [{ asset: "ann", x: 1300, depth: 0.4, anims: [{ type: "walk", start: 0, end: 1, toX: 600 }] }, { asset: "robo", x: 400, depth: 0.4 }] });
    expect(walk.move.kind).toBe("truck");
    expect(walk.move.amount).toBeLessThan(0);
    const close = setupOf({ camera: { zoomFrom: 1.8, zoomTo: 2, panX: 0, focusX: 1600, focusY: 700 }, key: 1, layers: [{ asset: "ann", x: 900, depth: 0.4 }, { asset: "tv", x: 1600, depth: 0.3 }] });
    expect(close.move.kind).toBe("push");
    // Katmanı kalmamış anahtar nesne konu sayılmaz (kişiye yakın çekim: yörünge).
    const v = visual({ camera: { zoomFrom: 1.8, zoomTo: 2, panX: 0 }, layers: [{ asset: "ann", x: 900, depth: 0.4 }] });
    const model = shotModel(visualVector(v, ASSETS, 30)!, ASSETS, "outline", 1920, 1080, false, 10);
    expect(worldSetup({ ...model, subject: undefined, spec: { ...model.spec, key: 7 } }, "s1-sh1").move.kind).not.toBe("push");
  });
});
