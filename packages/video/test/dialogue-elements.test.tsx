// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { VectorAsset, VectorShot, typographyForStyle, type Timeline, type TimelineElement } from "@ys/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { chunkKeys } from "../src/chunks.ts";
import { dominantVisual } from "../src/cut.ts";
import { ScreenElements } from "../src/ScreenElements.tsx";
import { dialogueFrame } from "../src/dialogue-regions.ts";
import { ELEMENT, elementArea, elementBox, elementColors, elementSize, smallElements } from "../src/element-layout.ts";
import { lintShot } from "../src/lint.ts";
import { stillFrame } from "../src/moment.ts";
import { sfxEvents } from "../src/sfx.ts";
import { shotModel } from "../src/Vector.tsx";

const clock = vi.hoisted(() => ({ frame: 0, width: 1080, height: 1920 }));
vi.mock("remotion", async (orig) => ({
  ...(await orig<typeof import("remotion")>()),
  useCurrentFrame: () => clock.frame,
  useVideoConfig: () => ({ fps: 30, width: clock.width, height: clock.height, durationInFrames: 300 }),
  staticFile: (p: string) => `/public/${p}`,
}));
afterEach(cleanup);

const person = (id: string) =>
  VectorAsset.parse({ id, kind: "character", svg: '<svg viewBox="0 0 400 800"><g id="body"/></svg>', width: 400, height: 800, meta: {} });
const assets = { a: person("a"), b: person("b"), c: person("c") };
const vector = (dialogueLayout: string, people: string[], extra: Record<string, unknown> = {}) =>
  VectorShot.parse({ dialogueLayout, elementRoom: true, layers: people.map((asset, i) => ({ asset, x: 600 + i * 300 })), ...extra });
const visual = (v: VectorShot, fromFrame = 0, durationInFrames = 90) =>
  ({ shotId: `s1-sh${fromFrame}`, kind: "motion_graphic" as const, assetUrl: "", fromFrame, durationInFrames, ambience: "none" as const, playbackRate: 1, vector: v });
const element = (extra: Partial<TimelineElement> = {}): TimelineElement =>
  ({ id: "e1", kind: "card", text: "Kısa bir cümle", fromFrame: 0, durationInFrames: 90, lane: 0, lanes: 1, ...extra });
const SIZES = [[1080, 1920], [1920, 1080]] as const;

describe("öğeli yerleşimin geometrisi", () => {
  it.each(SIZES)("%i × %i: başlar öğe alanının dışında kalır", (width, height) => {
    for (const [layout, count] of [["wide", 1], ["wide", 2], ["wide", 3], ["card_speaker", 1], ["full_element", 0]] as const) {
      const frame = dialogueFrame(layout, width, height, undefined, count);
      const free = frame.free!;
      expect(free.w).toBeGreaterThan(0);
      for (const slot of frame.slots(count)) {
        const beside = slot.x - slot.maxHead / 2 >= free.x + free.w;
        expect(beside || slot.top >= free.y + free.h).toBe(true);
      }
    }
  });

  it("öğe yoksa geniş yerleşimin öğe alanı da yoktur", () => {
    expect(dialogueFrame("wide", 1080, 1920).free).toBeUndefined();
    expect(elementArea(undefined, assets, 1080, 1920)).toEqual(dialogueFrame("full_element", 1080, 1920).free);
    expect(elementArea(visual(vector("wide", ["a"], { elementRoom: false })), assets, 1080, 1920)).toEqual(dialogueFrame("wide", 1080, 1920).safe);
  });

  it("aynı anda görünenler alanı eşit sıralara böler", () => {
    const area = { x: 0, y: 0, w: 100, h: 224 };
    expect([elementBox(area, 0, 2, 1), elementBox(area, 1, 2, 1)]).toEqual([{ x: 0, y: 0, w: 100, h: 100 }, { x: 0, y: 124, w: 100, h: 100 }]);
  });
});

describe("öğe yazısı ve rengi", () => {
  const box = { x: 0, y: 0, w: 870, h: 515 };
  const size = (e: TimelineElement, b = box, alone = false) => elementSize(e, b, 1080, 1920, undefined, alone);

  it("kısa metin en büyük boyda, uzun metin küçülerek sığar; tek başına duran karede büyür", () => {
    expect(size(element())).toBe(ELEMENT.max.card);
    expect(size(element(), box, true)).toBe(Math.round(ELEMENT.max.card * ELEMENT.alone));
    const long = element({ text: "kelime ".repeat(80).trim(), owner: "Ada", items: ["bir", "iki"], kind: "list" });
    expect(size(long)).toBeLessThan(ELEMENT.max.list);
    expect(size(element({ text: "x".repeat(200) }))).toBeLessThan(30);
    expect(size(element({ kind: "label", text: "Etiket" }))).toBe(ELEMENT.max.label);
    // Yatayda daha küçük en büyük boy; taban altına inmez.
    expect(elementSize(element(), box, 1920, 1080, undefined, false)).toBe(Math.round(ELEMENT.max.card * ELEMENT.wide));
    expect(size(element({ text: "a ".repeat(3000) }))).toBeLessThanOrEqual(ELEMENT.min);
    const typography = typographyForStyle(undefined, "tr");
    expect(elementSize(element(), box, 1080, 1920, typography, false)).toBeGreaterThan(30);
  });

  it("palette'ten okunur kâğıt, mürekkep ve vurgu seçilir", () => {
    expect(elementColors(["#20243f", "#513b68", "#f4c76a", "#f4e7ce"])).toEqual({ paper: "#f4e7ce", ink: "#20243f", accent: "#f4c76a", onAccent: "#20243f" });
    expect(elementColors(["#777777", "#808080"])).toMatchObject({ paper: "#fbfaf6", ink: "#15171c" });
    expect(elementColors(["kırmızı"])).toEqual({ paper: "#fbfaf6", ink: "#15171c", accent: "#ffd84d", onAccent: "#15171c" });
    expect(elementColors(["#ffffff", "#000000", "#1d4ed8"]).onAccent).toBe("#ffffff");
  });

  it("okunmayacak kadar küçülen öğe bildirilir", () => {
    const base = { width: 1080, height: 1920, vectorAssets: assets, visuals: [visual(vector("wide", ["a", "b"]))] };
    const timeline = (elements?: TimelineElement[]) => ({ ...base, ...(elements ? { elements } : {}) }) as unknown as Timeline;
    expect(smallElements(timeline())).toEqual([]);
    expect(smallElements(timeline([element(), element({ id: "e2", text: "kelime ".repeat(300) }), element({ id: "e3", text: "kelime ".repeat(300), fromFrame: 200 })]))).toEqual(["e2"]);
  });
});

describe("öğelerin çizimi", () => {
  const show = (elements: TimelineElement[], lineStyle: Timeline["lineStyle"] = "outline", layout = "card_speaker") =>
    render(<ScreenElements elements={elements} visuals={[visual(vector(layout, ["a"]))]} assets={assets} palette={["#20243f", "#f4c76a", "#f4e7ce"]} lineStyle={lineStyle} />);

  it("metin, sahibi ve maddeler kelimesi kelimesine; açılış ve kapanış kareye bağlı", () => {
    clock.frame = 45;
    const view = show([element({ kind: "list", text: "Yapılacaklar", items: ["Taslağı bitir", "Odayı ayırt"], owner: "Ada" })]);
    const box = view.container.querySelector<HTMLElement>('[data-element="e1"]')!;
    expect(box.textContent).toBe("AdaYapılacaklarTaslağı bitirOdayı ayırt");
    expect(box.style.opacity).toBe("1");
    expect(view.container.querySelectorAll("[data-item]")).toHaveLength(2);
    cleanup();
    clock.frame = 0;
    expect(show([element()]).container.querySelector<HTMLElement>("[data-element]")!.style.opacity).toBe("0");
    cleanup();
    clock.frame = 89;
    expect(Number(show([element()]).container.querySelector<HTMLElement>("[data-element]")!.style.opacity)).toBeLessThan(0.5);
    cleanup();
    // Videonun sonunda kalan öğe sönmez.
    clock.frame = 299;
    expect(show([element({ durationInFrames: 300 })]).container.querySelector<HTMLElement>("[data-element]")!.style.opacity).toBe("1");
  });

  it("türler ve çizgi stilleri", () => {
    clock.frame = 45;
    for (const lineStyle of ["outline", "flat", "sketch", "ink"] as const) {
      const view = show(["card", "strip", "label"].map((kind, lane) => element({ id: kind, kind: kind as "card", owner: "Ada", lane, lanes: 3 })), lineStyle);
      expect([...view.container.querySelectorAll("[data-kind]")].map((n) => n.getAttribute("data-kind"))).toEqual(["card", "strip", "label"]);
      cleanup();
    }
  });

  it("zamanı gelmemiş öğe çizilmez; yatayda ve görselsiz karede güvenli alana yerleşir", () => {
    clock.frame = 200;
    expect(show([element()]).container.innerHTML).toBe("");
    cleanup();
    [clock.width, clock.height, clock.frame] = [1920, 1080, 210];
    const view = show([element({ fromFrame: 200 })]);
    expect(view.container.querySelector("[data-element]")).not.toBeNull();
    [clock.width, clock.height] = [1080, 1920];
  });
});

describe("öğeyi bilen denetimler", () => {
  it("inceleme karesi öğe açıldıktan sonra, kapanmadan önce alınır", () => {
    const v = visual(vector("card_speaker", ["a"]), 0, 300);
    const free = stillFrame(v, assets, 30);
    expect(stillFrame(v, assets, 30, undefined, [element({ durationInFrames: 300 })])).toBe(free);
    expect(stillFrame(v, assets, 30, undefined, [element({ durationInFrames: 90 })])).toBeLessThan(90);
    expect(stillFrame(v, assets, 30, undefined, [element({ durationInFrames: 90 })])).toBeGreaterThanOrEqual(46);
    expect(stillFrame(v, assets, 30, undefined, [element({ fromFrame: 280, durationInFrames: 20 })])).toBe(289);
    expect(stillFrame(v, assets, 30, undefined, [element({ fromFrame: 400 })])).toBe(free);
  });

  it("açılan öğenin sesi vardır", () => {
    const events = sfxEvents({ episodeId: "e", fps: 30, visuals: [], vectorAssets: {}, elements: [element({ fromFrame: 10 }), element({ kind: "strip", fromFrame: 20 })] } as unknown as Timeline);
    expect(events).toEqual([{ frame: 10, sound: "pop" }, { frame: 20, sound: "whoosh" }]);
  });

  it.each(SIZES)("%i × %i: öğe alanında yüz, yazı ve büyütme balonu kalmaz", (width, height) => {
    for (const [layout, people] of [["wide", ["a", "b", "c"]], ["card_speaker", ["a"]]] as const) {
      const spec = vector(layout, [...people]);
      expect(lintShot(visual(spec), assets, { width, height }).filter((i) => i.code === "face_covered" || i.code === "text_on_face")).toEqual([]);
      expect(shotModel(spec, assets, "outline", width, height, false, 3).dialogue!.free).toBeDefined();
    }
  });

  it("öğe alanından geçen yüz lint'e düşer", () => {
    // Yatayda öğe solda durur: soldan kayarak giren kişinin yüzü onun arkasından geçer.
    const spec = vector("wide", ["a", "b"]);
    spec.layers[0]!.anims = [{ type: "slide_in", from: "left", start: 0, end: 1 } as never];
    expect(lintShot(visual(spec), assets, { width: 1920, height: 1080 }).some((i) => i.code === "face_covered" && i.detail.includes("element"))).toBe(true);
  });

  it("parça önbelleği öğeyi yalnız göründüğü parçada sayar", async () => {
    const timeline = (elements?: TimelineElement[]) =>
      ({ episodeId: "e", fps: 30, width: 1080, height: 1920, durationInFrames: 180, visuals: [visual(vector("wide", ["a"])), visual(vector("wide", ["a"]), 90)], captions: [], vectorAssets: assets, palette: [], audio: [], ...(elements ? { elements } : {}) }) as unknown as Timeline;
    const ranges = [{ from: 0, to: 90 }, { from: 90, to: 180 }];
    const keys = (t: Timeline) => chunkKeys(t, ranges, "/yok", "c");
    const [plain, shown] = [await keys(timeline()), await keys(timeline([element()]))];
    expect(shown[0]).not.toBe(plain[0]);
    expect(shown[1]).toBe(plain[1]);
  });

  it("geçişin ilk yarısında altyazı bandı giden çekimindir", () => {
    const shots = [visual(vector("wide", ["a"])), visual(vector("card_speaker", ["a"]), 90)];
    const cuts = [undefined, { kind: "wipe" as const, frames: 18, dir: 1 as const }];
    expect([0, 89, 90, 98, 99, 179].map((f) => dominantVisual(shots, cuts, f)!.fromFrame)).toEqual([0, 0, 0, 0, 90, 90]);
    expect(dominantVisual(shots, cuts, 400)).toBeUndefined();
  });

  it("boş öğe karesi kusursuzdur", () => {
    expect(lintShot(visual(vector("full_element", [])), assets, { width: 1080, height: 1920 })).toEqual([]);
  });
});
