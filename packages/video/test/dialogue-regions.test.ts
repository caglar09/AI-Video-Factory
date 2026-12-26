import { VERTICAL_SAFE, VectorAsset, VectorShot, type Timeline } from "@ys/core";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { captionBand, dialogueFrame, placeInSlot, splitPanels, splitPanelSpecs } from "../src/dialogue-regions.ts";
import { faceBox, shotFrame, shotModel, textBoxOf, type ShotModel } from "../src/Vector.tsx";

type Rect = { x: number; y: number; w: number; h: number };
const hits = (a: Rect, b: Rect) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const svg = (name: string) => readFileSync(`packages/video/test/fixtures/office-comedy/${name}.svg`, "utf8");
const actor = (id: string, name = "editor", proportion: "bigHead" | undefined = "bigHead") =>
  VectorAsset.parse({ id, kind: "character", svg: svg(name), width: 400, height: 800, meta: { realHeight: 1.7, grounded: true, ...(proportion ? { proportion } : {}) } });
const prop = (id: string) =>
  VectorAsset.parse({ id, kind: "prop", svg: '<svg viewBox="0 0 200 200"><rect width="200" height="200" fill="#888"/></svg>', width: 200, height: 200, meta: { realHeight: 0.4, grounded: true } });
const sign = VectorAsset.parse({ ...prop("sign"), meta: { realHeight: 0.4, grounded: false } });
const cast = { a: actor("a"), b: actor("b", "manager"), c: actor("c"), box: prop("box"), sign };
const shot = (dialogueLayout: VectorShot["dialogueLayout"], members: string[], extra: Partial<Record<string, unknown>> = {}) =>
  VectorShot.parse({ dialogueLayout, layers: members.map((asset, i) => ({ asset, x: 760 + i * 220, depth: 0.3 })), ...extra });
const modelOf = (spec: VectorShot, width: number, height: number, panel?: 0 | 1) =>
  shotModel(spec, cast, "outline", width, height, false, 5, [], height > width, panel);
/** Çizim pikselinde: kişinin baş kutusu ve gövde kutusu. */
function screenOf(m: ShotModel, width: number, height: number, frame = 60) {
  const f = shotFrame(m, { shotId: "s", frame, fps: 30, durationInFrames: 150, width, height, insets: true, overlay: false });
  const ox = (width - 1920 * m.fit) / 2, oy = (height - 1080 * m.fit) / 2;
  const onScreen = (b: Rect): Rect => ({ x: ox + b.x * m.fit, y: oy + b.y * m.fit, w: b.w * m.fit, h: b.h * m.fit });
  const people = m.placed.filter((pl) => m.safe[m.spec.layers[pl.index]!.asset]!.kind === "character");
  const zoom = m.cam.zoomFrom;
  const view = (x: number, y: number): [number, number] => [(m.cam.focusX! * (1 - zoom) + zoom * x), (m.cam.focusY! * (1 - zoom) + zoom * y)];
  return {
    f,
    heads: people.map((pl) => onScreen(faceBox(m, f.motions, f.k, pl, true))),
    bodies: people.map((pl) => {
      const [l, t] = view(pl.x - pl.width / 2, pl.y - pl.height);
      const [r, b] = view(pl.x + pl.width / 2, pl.y);
      return onScreen({ x: l, y: t, w: r - l, h: b - t });
    }),
    texts: f.texts.map((t) => onScreen(textBoxOf(t))),
    bubbles: f.bubbles.map((b) => onScreen(b.box)),
  };
}
const inside = (box: Rect, area: Rect, slack = 2) => {
  expect(box.x).toBeGreaterThanOrEqual(area.x - slack);
  expect(box.y).toBeGreaterThanOrEqual(area.y - slack);
  expect(box.x + box.w).toBeLessThanOrEqual(area.x + area.w + slack);
  expect(box.y + box.h).toBeLessThanOrEqual(area.y + area.h + slack);
};
const SIZES = [[1080, 1920], [1920, 1080]] as const;

describe("diyalog alanları", () => {
  it("bölünmüş ekran kareyi kenardan kenara doldurur", () => {
    expect(splitPanels(1080, 1920)).toEqual([{ x: 0, y: 0, w: 1080, h: 960 }, { x: 0, y: 960, w: 1080, h: 960 }]);
    expect(splitPanels(1920, 1080)).toEqual([{ x: 0, y: 0, w: 960, h: 1080 }, { x: 960, y: 0, w: 960, h: 1080 }]);
  });
  it("panelin yüz ve yazı alanı platform arayüzünün dışında", () => {
    const top = dialogueFrame("split", 1080, 960, 0);
    const bottom = dialogueFrame("split", 1080, 960, 1);
    // Ortadaki altyazı bandı (875–1045) iki panelin de alanının dışında.
    expect(top.safe).toEqual({ x: 30, y: VERTICAL_SAFE.top, w: 900, h: 875 - VERTICAL_SAFE.top });
    expect(bottom.safe).toEqual({ x: 30, y: 1045 - 960, w: 900, h: 1920 - VERTICAL_SAFE.bottom - 1045 });
    expect([top.panel, top.textScale, bottom.textScale]).toEqual([true, 2, 2]);
    const left = dialogueFrame("split", 960, 1080, 0);
    expect(left.safe).toEqual(dialogueFrame("split", 960, 1080, 1).safe);
    expect(left.safe.x + left.safe.w).toBeLessThan(960);
    expect(left.textScale).toBe(1);
  });
  it("öğe alanı yalnız öğeli yerleşimlerde; dikeyde altyazı ayraç bandına çıkar", () => {
    for (const [w, h] of SIZES) {
      expect(dialogueFrame("card_speaker", w, h).free).toBeDefined();
      expect(dialogueFrame("full_element", w, h).free).toBeDefined();
      expect(dialogueFrame("full_element", w, h).slots(1)).toEqual([]);
      expect(dialogueFrame("wide", w, h).free).toBeUndefined();
      expect(dialogueFrame("close", w, h).slots(2)).toEqual(dialogueFrame("wide", w, h).slots(2));
      expect(dialogueFrame("split", w, h).slots(1)).toEqual(dialogueFrame("wide", w, h).slots(1));
    }
    const split = shot("split", ["a", "b"]);
    const card = shot("card_speaker", ["a"]);
    expect(captionBand(split, cast, 1080, 1920)).toEqual({ x: 0, y: 875, w: 1080, h: 170 });
    const free = dialogueFrame("card_speaker", 1080, 1920).free!;
    expect(captionBand(card, cast, 1080, 1920)!.y).toBeGreaterThanOrEqual(free.y + free.h);
    // Yerleşim uygulanamıyorsa (kişi sayısı tutmuyor) altyazı yerinde kalır.
    for (const spec of [shot("split", ["a"]), shot("card_speaker", ["a", "b"]), shot("wide", ["a", "b"]), undefined])
      expect(captionBand(spec, cast, 1080, 1920)).toBeUndefined();
    expect(captionBand(split, cast, 1920, 1080)).toBeUndefined();
  });
  it("kişi kutusu baş ve kalçayı yerine koyar; baş genişse küçülür, bacak bileğin yakınından kesilmez", () => {
    const shape = { top: 0, hip: 0.7, head: 0.3 };
    const slot = { x: 500, top: 400, hip: 1100, maxHead: 600 };
    const full = placeInSlot(slot, shape, 1500);
    expect([full.x, Math.round(full.y), Math.round(full.height)]).toEqual([500, 1400, 1000]);
    expect(placeInSlot({ ...slot, maxHead: 150 }, shape, 1500).height).toBe(500);
    // 1400'deki alt kenar ayakların biraz üstüne denk gelirdi: kişi küçülür, ayakları görünür.
    const small = placeInSlot(slot, shape, 1300);
    expect(small.height).toBeCloseTo(900 / 0.96, 6);
    expect(small.y - 1300).toBeLessThan(0.05 * small.height);
  });
  it("tam öğe karesi yalnız odayı bırakır", () => {
    const spec = shot("full_element", ["a"], { texts: [{ text: "x", x: 0, y: 0 }], key: 0, callout: 0, crowd: {} });
    const m = modelOf(spec, 1080, 1920);
    expect(m.spec.layers).toEqual([]);
    expect(m.spec.texts).toEqual([]);
    expect([m.spec.key, m.spec.callout, m.spec.crowd]).toEqual([undefined, undefined, undefined]);
    expect(m.dialogue?.soften).toBe(true);
    expect(m.fit).toBe(1920 / 1080);
    expect(spec.layers).toHaveLength(1);
    expect(modelOf(VectorShot.parse({}), 1920, 1080).dialogue).toBeUndefined();
  });
  it("yürüme ve oturma kalkar; yönetmenin koordinatı yalnız sırayı belirler", () => {
    const spec = VectorShot.parse({ dialogueLayout: "wide", layers: [
      { asset: "b", x: 1700, depth: 0.9, on: 2, anims: [{ type: "walk", toX: 200 }, { type: "talk" }] },
      { asset: "a", x: 100, depth: 0.1 },
      { asset: "box", x: 960, depth: 0.5 },
    ] });
    const m = modelOf(spec, 1920, 1080);
    expect(m.spec.layers[0]).toMatchObject({ anims: [{ type: "talk" }] });
    expect(m.spec.layers[0]!.on).toBeUndefined();
    const at = (index: number) => m.placed.find((pl) => pl.index === index)!;
    expect(at(1).x).toBeLessThan(at(0).x);
    // İki çizimin baş ölçüsü farklı olabilir: kalçalar aynı çizgide, boylar yakın.
    expect(Math.abs(at(0).height / at(1).height - 1)).toBeLessThan(0.05);
  });
  it("tutulan nesne kişiyle büyür; yüzü örten ve yakın çekimdeki nesne arkaya geçer", () => {
    const layers = [{ asset: "a", x: 800, depth: 0.3 }, { asset: "box", x: 800, depth: 0, heldBy: 0 }, { asset: "sign", x: 960, y: 500, depth: 0 }, { asset: "box", x: 100, depth: 0 }];
    const plain = shotModel(VectorShot.parse({ layers }), cast, "outline", 1920, 1080, false, 5);
    for (const layout of ["wide", "close"] as const) {
      const m = modelOf(VectorShot.parse({ dialogueLayout: layout, layers }), 1920, 1080);
      const person = m.placed.find((pl) => pl.index === 0)!;
      const at = (index: number) => m.placed.find((pl) => pl.index === index)!;
      expect(at(1).height / person.height).toBeCloseTo(plain.placed.find((pl) => pl.index === 1)!.height / plain.placed.find((pl) => pl.index === 0)!.height, 6);
      expect(at(1).z).toBeGreaterThan(person.z);
      expect(at(2).z).toBeLessThan(person.z);
      // Kenardaki nesne kimsenin yüzünü örtmez: geniş çekimde yerinde kalır, yakında arkaya geçer.
      expect(at(3).z < person.z).toBe(layout === "close");
      expect(m.placed.map((pl) => pl.z)).toEqual([...m.placed.map((pl) => pl.z)].sort((a, b) => a - b));
    }
  });
  // 26 Ara, "Kaktüs" s1-sh7: yönetmenin anlatılan eşyası kahve makinesi, replik ise demliği anlatıyor.
  const kettle = (extra: Record<string, unknown> = {}, size = 0.36) => {
    const thing = (id: string, width: number, height: number, realHeight: number) => VectorAsset.parse({ ...prop(id), svg: `<svg viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="#468"/></svg>`, width, height, meta: { realHeight, grounded: false } });
    const counter = VectorAsset.parse({ ...thing("counter", 500, 200, 0.9), meta: { realHeight: 0.9, grounded: true, surface: 0.97 } });
    const stage = { ...cast, counter, machine: thing("machine", 300, 400, size), pot: thing("pot", 300, 400, 0.45), lid: thing("lid", 300, 100, 0.05) };
    const layers = [
      { asset: "counter", x: 1250, depth: 0.55 },
      { asset: "machine", x: 1150, on: 0, height: 170 },
      { asset: "pot", x: 1350, on: 0, height: 170 },
      { asset: "a", x: 800, depth: 0.3 },
    ];
    const spec = VectorShot.parse({ dialogueLayout: "card_speaker", elementRoom: true, key: 1, layers, camera: { zoomFrom: 1, zoomTo: 1.1, panX: 0.1, focusX: 1100, focusY: 600 }, ...extra });
    const m = shotModel(spec, stage, "outline", 1080, 1920, false, 3.2, [], true);
    const box = (index: number) => {
      const pl = m.placed.find((o) => o.index === index)!;
      const x = (v: number) => (m.cam.focusX! * (1 - m.cam.zoomFrom) + m.cam.zoomFrom * v) * m.fit + (1080 - 1920 * m.fit) / 2;
      const y = (v: number) => (m.cam.focusY! * (1 - m.cam.zoomFrom) + m.cam.zoomFrom * v) * m.fit + (1920 - 1080 * m.fit) / 2;
      return { x: x(pl.x - pl.width / 2), y: y(pl.y - pl.height), w: x(pl.x + pl.width / 2) - x(pl.x - pl.width / 2), h: y(pl.y) - y(pl.y - pl.height) };
    };
    return { m, box, head: screenOf(m, 1080, 1920).heads[0]! };
  };
  const whole = (b: Rect) => b.x >= 0 && b.x + b.w <= 1080;
  it("anlatılan eşyaya yer açmak yanındakini kadrajdan atmaz; yalnız o başın yanına geçer", () => {
    const { box, head } = kettle();
    const [counter, machine, pot] = [box(0), box(1), box(2)];
    expect(whole(pot)).toBe(true);
    expect(hits(pot, head)).toBe(0);
    expect(whole(machine)).toBe(true);
    expect(hits(machine, head)).toBe(0);
    expect(hits(machine, pot)).toBe(0);
    expect(machine.x).toBeGreaterThanOrEqual(counter.x);
    expect(machine.x + machine.w).toBeLessThanOrEqual(counter.x + counter.w);
  });
  it.each([
    ["boşluğa sığmayan anlatılan eşya", { size: 0.55 }],
    ["üstünde başka eşya duran anlatılan eşya", { size: 0.36, lid: true }],
  ])("%s: görünen eşya başın arkasına itilecekse hiçbiri kaydırılmaz", (_, { size, lid }: { size: number; lid?: boolean }) => {
    const layers = [
      { asset: "counter", x: 1250, depth: 0.55 },
      { asset: "machine", x: 1150, on: 0, height: 170 },
      { asset: "pot", x: 1350, on: 0, height: 170 },
      { asset: "a", x: 800, depth: 0.3 },
      ...(lid ? [{ asset: "lid", x: 1150, on: 1 }] : []),
    ];
    const { box, head } = kettle({ layers }, size);
    expect(whole(box(1))).toBe(true);
    expect(box(1).x).toBeGreaterThan(head.x + head.w - box(1).w / 2);
  });
  it.each(["close", "wide"] as const)("%s: başın arkasındaki anlatılan eşya büyük başın yanına kayar", (layout) => {
    const small = (id: string) => VectorAsset.parse({ ...prop(id), meta: { realHeight: 0.18, grounded: true } });
    const counter = VectorAsset.parse({ ...prop("counter"), svg: '<svg viewBox="0 0 600 240"><rect width="600" height="240" fill="#864"/></svg>', width: 600, height: 240, meta: { realHeight: 0.9, grounded: true, surface: 1 } });
    const stage = { ...cast, counter, cup: small("cup"), pot: small("pot") };
    const model = (layers: unknown[], key?: number) => shotModel(VectorShot.parse({ dialogueLayout: layout, layers, key }), stage, "outline", 1080, 1920, false, 5, [], true);
    /** Eşyanın ekrandaki kutusu ve konuşanın baş kutusu. */
    const seen = (m: ShotModel, index: number) => {
      const zoom = m.cam.zoomFrom;
      const pl = m.placed.find((o) => o.index === index)!;
      const x = (v: number) => (m.cam.focusX! * (1 - zoom) + zoom * v) * m.fit + (1080 - 1920 * m.fit) / 2;
      const y = (v: number) => (m.cam.focusY! * (1 - zoom) + zoom * v) * m.fit + (1920 - 1080 * m.fit) / 2;
      return { x: x(pl.x - pl.width / 2), y: y(pl.y - pl.height), w: x(pl.x + pl.width / 2) - x(pl.x - pl.width / 2), h: y(pl.y) - y(pl.y - pl.height) };
    };
    const clear = (m: ShotModel, index: number) => {
      const box = seen(m, index);
      expect(hits(box, screenOf(m, 1080, 1920).heads[0]!)).toBe(0);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.w).toBeLessThanOrEqual(1080);
    };
    const speaker = { asset: "a", x: 960, depth: 0.3 };
    const base = { asset: "counter", x: 960, depth: 0.7 };
    // Gövde payının dışında ama saçın arkasında kalan tek eşya.
    const alone = modelOf(VectorShot.parse({ dialogueLayout: layout, layers: [speaker] }), 1080, 1920);
    const [head] = screenOf(alone, 1080, 1920).heads;
    const zoom = alone.cam.zoomFrom;
    const stageX = (screen: number) => ((screen - (1080 - 1920 * alone.fit) / 2) / alone.fit - alone.cam.focusX! * (1 - zoom)) / zoom;
    const hair = stageX(head!.x + head!.w) - 8;
    clear(model([speaker, base, { asset: "cup", x: hair, on: 1 }]), 2);
    // İki eşya birlikte sığmıyorsa anlatılan (key) eşya görünür.
    const both = [speaker, base, { asset: "cup", x: 700, on: 1 }, { asset: "pot", x: 960, on: 1 }];
    clear(model(both, 3), 3);
  });
  it("tek konuşan, elindeki büyük eşya sığsın diye başı kesilecek kadar kaydırılmaz", () => {
    const urn = VectorAsset.parse({ ...prop("urn"), meta: { realHeight: 1.1, grounded: true } });
    const stage = { ...cast, urn };
    const m = shotModel(VectorShot.parse({ dialogueLayout: "close", layers: [{ asset: "a", x: 960, depth: 0.3 }, { asset: "urn", x: 960, heldBy: 0 }] }), stage, "outline", 1080, 1920, false, 5, [], true);
    const [head] = screenOf(m, 1080, 1920).heads;
    expect(head!.x).toBeGreaterThan(0);
    expect(head!.x + head!.w).toBeLessThan(1080);
  });
  describe.each(SIZES)("%s × %s", (width, height) => {
    const tall = height > width;
    const frame = { x: 0, y: 0, w: width, h: height };
    it.each([["wide", ["a"]], ["wide", ["a", "b"]], ["wide", ["a", "b", "c"]], ["close", ["a"]], ["card_speaker", ["a"]]] as const)("%s %s: yüzler güvenli alanda, gövdeler karenin altına iner", (layout, members) => {
      const m = modelOf(shot(layout, [...members]), width, height);
      for (const at of [0, 75, 149]) {
        const { heads, bodies } = screenOf(m, width, height, at);
        expect(heads).toHaveLength(members.length);
        for (const head of heads) inside(head, m.dialogue!.safe);
        // Dikeyde altyazı alttan 440 px yukarıda durur: hiçbir çene onun altına inmez (öğeli karede altyazı yukarıdadır).
        if (tall && layout !== "card_speaker") for (const head of heads) expect(head.y + head.h).toBeLessThanOrEqual(1345);
        // Başlar birbirinin yüzünü kapatmaz; üçlüde saçlar hafifçe binebilir.
        for (let i = 0; i < heads.length; i++)
          for (let j = i + 1; j < heads.length; j++) expect(hits(heads[i]!, heads[j]!)).toBeLessThanOrEqual((members.length === 2 ? 0 : 0.22) * heads[i]!.w * heads[i]!.h);
        for (const body of bodies) {
          // Kişinin altında boş zemin kalmaz: kutu karenin alt kenarına yakın ya da altında biter.
          // Dikey üçlüde arkadaki ikisi biraz yukarıda durur.
          expect(body.y + body.h).toBeGreaterThanOrEqual(height * (tall && members.length === 3 ? 0.8 : 0.84));
          expect(hits(body, frame)).toBeGreaterThan(0);
        }
      }
    });
    it("yakın çekimde baş büyük, geniş çekimde daha küçük; öğeli karede konuşan öğe alanına girmez", () => {
      const head = (layout: "wide" | "close" | "card_speaker") => screenOf(modelOf(shot(layout, ["a"]), width, height), width, height).heads[0]!;
      expect(head("close").w).toBeGreaterThan(head("wide").w * 1.2);
      expect(head("close").w).toBeGreaterThan(width * (tall ? 0.55 : 0.22));
      expect(hits(head("card_speaker"), dialogueFrame("card_speaker", width, height).free!)).toBe(0);
    });
    it("yetişkin oranlı kişi de yuvasına oturur ve bileğinden kesilmez", () => {
      const adult = { a: actor("a", "editor", undefined) };
      for (const layout of ["wide", "close"] as const) {
        const m = shotModel(shot(layout, ["a"]), adult, "outline", width, height, false, 5, [], tall);
        const pl = m.placed[0]!;
        const zoom = m.cam.zoomFrom;
        const bottom = (m.cam.focusY! * (1 - zoom) + zoom * pl.y) * m.fit + (height - 1080 * m.fit) / 2;
        const shown = 1 - (bottom - height) / (pl.height * zoom * m.fit);
        expect(shown <= 0.75 || shown >= 0.945).toBe(true);
      }
    });
    it("balon ve ad etiketi güvenli alanda, yüzleri ve birbirini örtmez", () => {
      for (const members of [["a"], ["a", "b"]]) {
        const spec = VectorShot.parse({ dialogueLayout: "wide", layers: members.map((asset, i) => ({ asset, x: 760 + i * 220, ...(i === 0 ? { say: { text: "Merhaba", start: 0, end: 1 } } : {}) })), texts: [{ text: "Konuşan", style: "label", x: 760, y: 300 }] });
        const m = modelOf(spec, width, height);
        const { heads, texts, bubbles } = screenOf(m, width, height);
        expect(bubbles).toHaveLength(1);
        expect(texts).toHaveLength(1);
        for (const box of [...bubbles, ...texts]) {
          inside(box, m.dialogue!.safe);
          for (const head of heads) expect(hits(box, head)).toBe(0);
        }
        expect(hits(bubbles[0]!, texts[0]!)).toBe(0);
      }
    });
    it("bilgi kartı güvenli alana sığar", () => {
      const m = modelOf(shot("wide", ["a"], { texts: [{ text: "Uzun bir başlık satırı burada durur ve sığmak zorundadır", style: "title", x: 0, y: 0 }] }), width, height);
      const [card] = screenOf(m, width, height).texts;
      expect(card!.x).toBeGreaterThanOrEqual(m.dialogue!.safe.x - 2);
      expect(card!.y).toBeGreaterThanOrEqual(m.dialogue!.safe.y - 2);
    });
    it("bölünmüş panelin kişisi kendi yarısında; yüzü güvenli alanda, gövdesi panelin altına iner", () => {
      const panels = splitPanelSpecs(shot("split", ["a", "b"], { texts: [{ text: "Bir", style: "label", x: 700, y: 200 }] }), cast as unknown as Timeline["vectorAssets"]);
      const boxes = splitPanels(width, height);
      panels.forEach((panel, i) => {
        const box = boxes[i]!;
        const m = modelOf(panel.spec, box.w, box.h, i as 0 | 1);
        expect(m.fit).toBeCloseTo(Math.max(box.w / 1920, box.h / 1080), 6);
        const { heads, bodies, texts } = screenOf(m, box.w, box.h);
        inside(heads[0]!, m.dialogue!.safe);
        for (const text of texts) inside(text, m.dialogue!.safe);
        expect(bodies[0]!.y + bodies[0]!.h).toBeGreaterThanOrEqual(box.h);
        // İki yarıdaki kişi aynı boydadır: alttaki ayakları görünsün diye küçültülmez.
        const other = modelOf(panels[1 - i]!.spec, box.w, box.h, (1 - i) as 0 | 1);
        const ratio = bodies[0]!.h / screenOf(other, box.w, box.h).bodies[0]!.h;
        expect(ratio).toBeGreaterThan(0.9);
        expect(ratio).toBeLessThan(1.1);
      });
    });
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
  it("panelde dikey bakış öteki panel yönüne kayar", () => {
    const m = modelOf(shot("split", ["a"]), 1080, 960, 0);
    const args = { shotId: "p", frame: 60, fps: 30, durationInFrames: 150, width: 1080, height: 960, insets: false, overlay: false };
    const plain = shotFrame(m, { ...args, speech: { voiceOf: () => undefined, panelGaze: 0 } });
    const down = shotFrame(m, { ...args, speech: { voiceOf: () => undefined, panelGaze: 0, panelGazeY: 1 } });
    expect(down.motions.get(0)!.pose!.eyes!.ty - plain.motions.get(0)!.pose!.eyes!.ty).toBe(3);
  });
});
