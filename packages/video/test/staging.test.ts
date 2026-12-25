import { POINT_REACH, resolveLayout, VectorShot, type VectorAsset } from "@ys/core";
import { describe, expect, it } from "vitest";
import { BURST, CLASH, dropEmptyBubbles, emptyBubble, IN_HAND, PORTABLE_M, stageAfter, stageBefore } from "../src/staging.ts";
import { POINT } from "../src/Vector.tsx";

const asset = (id: string, kind: VectorAsset["kind"], meta: VectorAsset["meta"] = {}, w = 400, h = 400): VectorAsset => ({ id, kind, svg: "<svg/>", width: w, height: h, meta });
const ASSETS = {
  hero: asset("hero", "character", {}, 400, 800),
  pal: asset("pal", "character", {}, 400, 800),
  horse: asset("horse", "character", { realHeight: 2.2 }, 800, 800),
  book: asset("book", "prop", { realHeight: 0.25 }),
  plate: asset("plate", "prop", { realHeight: 0.3 }),
  car: asset("car", "prop", { realHeight: 1.4 }),
  wagon: asset("wagon", "prop", { realHeight: 1.4, grounded: true }),
  engine: asset("engine", "prop", { realHeight: 0.5, surface: 0.9, grounded: true }),
  thing: asset("thing", "prop"),
  desk: asset("desk", "prop", { realHeight: 0.75, surface: 1, grounded: true }, 1000, 500),
  // Yere basmayan (tasarımcının "elde tutulur" dediği) nesneler.
  tome: asset("tome", "prop", { realHeight: 0.32, grounded: false }),
  anvil: asset("anvil", "prop", { realHeight: 1.2, grounded: false }),
  "p-question-mark": asset("p-question-mark", "prop", { realHeight: 0.6, grounded: false }),
  map: asset("map", "prop", { realHeight: 0.5, grounded: false, exact: true }),
  blob: asset("blob", "prop", { grounded: false }),
  // Ayaklı beyaz tahta (adından tanınır).
  "p-whiteboard": asset("p-whiteboard", "prop", { realHeight: 1.8, grounded: true }, 600, 900),
  // Yönü bilinen çizim: başı sola bakan at.
  pony: asset("pony", "prop", { realHeight: 1.6, grounded: true, facing: "left" }, 800, 800),
};
const shot = (layers: unknown[], texts: unknown[] = []) => VectorShot.parse({ layers, texts });
const types = (s: VectorShot, i: number) => s.layers[i]!.anims.map((a) => `${a.type}@${a.start}-${a.end}`);

describe("sahneleme: yerleşimden önce", () => {
  it("boş elle okuma/gösterme yakındaki en yakın taşınabilir nesneyi ele alır", () => {
    expect(IN_HAND.has("reading") && IN_HAND.has("show")).toBe(true);
    const { spec, problems } = stageBefore(
      shot([
        { asset: "hero", x: 760, depth: 0.3, anims: [{ type: "reading" }] },
        { asset: "plate", x: 1500 },
        { asset: "book", x: 1180 },
      ]),
      ASSETS,
      10,
    );
    expect(spec.layers[2]!.heldBy).toBe(0);
    expect(spec.layers[1]!.heldBy).toBeUndefined();
    expect(problems).toEqual([{ layer: 0, code: "action_without_prop", detail: "reading without holding anything: now holds layer 2", replan: false }]);
  });

  it("masadaki küçük nesne de ele alınır ve masadan kalkar; ekran yazısı verilen masada kalır", () => {
    const desk = { asset: "desk", x: 900, depth: 0.3 };
    const { spec, problems } = stageBefore(shot([desk, { asset: "hero", x: 760, depth: 0.4, anims: [{ type: "reading" }] }, { asset: "book", x: 950, on: 0 }]), ASSETS, 10);
    expect(spec.layers[2]).toMatchObject({ heldBy: 1 });
    expect(spec.layers[2]!.on).toBeUndefined();
    expect(problems).toEqual([{ layer: 1, code: "action_without_prop", detail: "reading without holding anything: now holds layer 2", replan: false }]);
    const screen = stageBefore(shot([desk, { asset: "hero", x: 760, depth: 0.4, anims: [{ type: "reading" }] }, { asset: "book", x: 950, on: 0, screen: { kind: "text", lines: ["x"] } }]), ASSETS, 10);
    expect(screen.spec.layers[2]!.heldBy).toBeUndefined();
  });

  it("kendini, elindekini, olmayan ya da çizilmemiş katmanı gösteren işaret anahtar nesneye döner; anahtar yoksa hedef silinir (Linux s7-sh1)", () => {
    const point = (target: number) => ({ asset: "hero", x: 760, depth: 0.3, anims: [{ type: "point", target }, { type: "talk" }] });
    const layers = (target: number) => [point(target), { asset: "book", x: 0, heldBy: 0 }, { asset: "thing", x: 1300 }, { asset: "ghost", x: 1500 }];
    const fixed = "points at itself, at what it holds or at a missing layer: now points at the key prop, layer 2";
    for (const target of [0, 1, 3, 9]) {
      const { spec, problems } = stageBefore(VectorShot.parse({ layers: layers(target), key: 2 }), ASSETS, 10);
      expect(spec.layers[0]!.anims.map((a) => [a.type, a.target])).toEqual([
        ["point", 2],
        ["talk", undefined],
      ]);
      expect(problems).toEqual([{ layer: 0, code: "point_at_nothing", detail: fixed, replan: false }]);
    }
    // Anahtar yok ya da kendisi (elindeki kitap): hedef silinir, render yanındakini gösterir.
    for (const key of [undefined, 1]) {
      const { spec, problems } = stageBefore(VectorShot.parse({ layers: layers(0), key }), ASSETS, 10);
      expect(spec.layers[0]!.anims[0]).not.toHaveProperty("target");
      expect(problems[0]!.detail).toBe("points at itself, at what it holds or at a missing layer: now points at what stands beside it");
    }
    // Yerleşimin işaret erimi render'ın nişan aldığı kenarla aynı.
    expect(POINT_REACH.edge).toBe(POINT.edge);
    // Geçerli hedefe dokunulmaz.
    const ok = stageBefore(VectorShot.parse({ layers: layers(2), key: 2 }), ASSETS, 10);
    expect(ok.problems).toEqual([]);
    expect(ok.spec.layers[0]!.anims[0]!.target).toBe(2);
  });

  it("elinde zaten bir şey varsa dokunulmaz; jestsiz ve nesne katmanı da", () => {
    const held = shot([{ asset: "hero", x: 760, anims: [{ type: "show" }] }, { asset: "book", x: 0, heldBy: 0 }, { asset: "plate", x: 800, anims: [{ type: "show" }] }]);
    const out = stageBefore(held, ASSETS, 10);
    expect(out.problems).toEqual([]);
    expect(out.spec.layers).toEqual(held.layers);
  });

  it("taşınamayan, yüzey olan, üstünde bir şey duran, ekran yazısı verilmiş, uzak, boyu bilinmeyen nesne ele alınmaz: jest düşer", () => {
    const { spec, problems } = stageBefore(
      shot([
        { asset: "hero", x: 960, depth: 0.3, anims: [{ type: "show", start: 0.2, end: 0.8 }, { type: "talk" }] },
        { asset: "car", x: 1000 },
        { asset: "engine", x: 900, depth: 0.3 },
        { asset: "desk", x: 700, depth: 0.3 },
        { asset: "plate", x: 700, on: 3 },
        { asset: "plate", x: 720, on: 4, screen: { kind: "text", lines: ["menü"] } },
        { asset: "book", x: 2100 },
        { asset: "thing", x: 1000 },
        { asset: "pal", x: 1100, depth: 0.3 },
        { asset: "book", x: 1000, heldBy: 8 },
        { asset: "yok", x: 1000 },
      ]),
      ASSETS,
      10,
    );
    expect(PORTABLE_M).toBeLessThan(1.4);
    expect(types(spec, 0)).toEqual(["talk@0-1"]);
    expect(spec.layers.slice(1, 8).every((l) => l.heldBy === undefined)).toBe(true);
    expect(problems).toEqual([{ layer: 0, code: "action_without_prop", detail: "show without holding anything and nothing small to hold nearby: gesture dropped", replan: true }]);
  });

  it("bir kişinin üstüne binen kişi (at sırtı) yeniden plan ister; sandalyede oturan istemez", () => {
    const { problems } = stageBefore(
      shot([
        { asset: "horse", x: 700, depth: 0.45 },
        { asset: "hero", x: 700, on: 0 },
        { asset: "desk", x: 1300, depth: 0.3 },
        { asset: "pal", x: 1300, on: 2 },
        { asset: "pal", x: 1300, on: 3 },
        { asset: "hero", x: 1500, on: 5 },
        { asset: "hero", x: 1700, on: 9 },
      ]),
      ASSETS,
      10,
    );
    expect(problems.map((p) => [p.code, p.layer, p.replan])).toEqual([
      ["unsupported_staging", 1, true],
      ["unsupported_staging", 4, true],
    ]);
  });

  it("çakışan kol jestleri sıraya girer: önceki sonrakinin başında biter, olmazsa sonraki öncekinin ardına kayar, o da olmazsa düşer", () => {
    const run = (anims: object[], dur = 10) => stageBefore(shot([{ asset: "hero", x: 960, anims }]), ASSETS, dur);
    // Düşünürken gösterir: düşünme gösterme başlayınca biter.
    let out = run([{ type: "think" }, { type: "point", start: 0.5 }]);
    expect(types(out.spec, 0)).toEqual(["think@0-0.5", "point@0.5-1"]);
    expect(out.problems).toEqual([{ layer: 0, code: "gesture_clash", detail: "think and point overlapped 5.0 s: think now ends when point starts", replan: false }]);
    // Aynı anda başlayan iki jest: ikincisi ilkinin ardına.
    out = run([{ type: "wave", end: 0.3 }, { type: "point" }]);
    expect(types(out.spec, 0)).toEqual(["wave@0-0.3", "point@0.3-1"]);
    expect(out.problems[0]!.detail).toBe("wave and point overlapped 3.0 s: point now starts after wave");
    // Tamamen öbürünün içinde kalan kısa jest düşer.
    out = run([{ type: "explain" }, { type: "shrug", start: 0.03, end: 0.9 }, { type: "nod" }]);
    expect(types(out.spec, 0)).toEqual(["explain@0-1", "nod@0-1"]);
    expect(out.problems[0]!.detail).toBe("shrug overlapped explain for its whole length: dropped");
    // Düşen jest sonrakilerle karşılaştırılmaz; kısa örtüşme (geçiş) çakışma değildir.
    out = run([{ type: "explain" }, { type: "shrug", start: 0.03, end: 0.9 }, { type: "wave", start: 0.97 }]);
    expect(types(out.spec, 0)).toEqual(["explain@0-1", "wave@0.97-1"]);
    expect(CLASH.sec).toBe(0.5);
    out = run([{ type: "explain", end: 0.52 }, { type: "wave", start: 0.5, end: 0.8 }]);
    expect(out.problems).toEqual([]);
  });

  it("patlama jesti (sevinç, el sallama, irkilme) en çok BURST saniye sürer; kısası ve öbür jestler değişmez", () => {
    const { spec, problems } = stageBefore(
      shot([{ asset: "hero", x: 960, anims: [{ type: "cheer" }, { type: "surprised", start: 0.5, end: 0.7 }, { type: "talk" }] }]),
      ASSETS,
      10,
    );
    expect(BURST.cheer).toBe(3.5);
    expect(types(spec, 0)).toEqual(["cheer@0-0.35", "surprised@0.5-0.7", "talk@0-1"]);
    expect(problems).toEqual([{ layer: 0, code: "gesture_too_long", detail: "cheer held for 10.0 s: shortened to 3.5 s", replan: false }]);
  });
});

describe("sahneleme: havada asılı nesne", () => {
  const pointer = (extra: unknown[] = []) => ({ asset: "hero", x: 760, depth: 0.3, anims: [{ type: "point", target: 1, start: 0.1, end: 0.6 }, { type: "talk" }, ...extra] });

  it("gösterilen, boşta asılı küçük nesne gösterenin eline verilir: göğüs hizasında tutulur, baş üstüne kaldırılmaz (Evliya s3-sh3)", () => {
    const { spec, problems } = stageBefore(shot([pointer(), { asset: "tome", x: 960, depth: 0.3 }]), ASSETS, 5);
    expect(spec.layers[1]!.heldBy).toBe(0);
    expect(types(spec, 0)).toEqual(["talk@0-1"]);
    expect(problems).toEqual([]);
    // Yönetmen kaldırıp göstermesini istediyse o jest kalır.
    const asked = stageBefore(shot([pointer([{ type: "show", start: 0.6, end: 1 }]), { asset: "tome", x: 960, depth: 0.3 }]), ASSETS, 5);
    expect(types(asked.spec, 0)).toEqual(["talk@0-1", "show@0.6-1"]);
  });

  it("duvara/havaya konanlar (y), simgeler, haritalar, gösterilmeyenler ve yerde duranlar olduğu gibi kalır", () => {
    for (const prop of [
      { asset: "tome", x: 960, y: 400 },
      { asset: "p-question-mark", x: 960, depth: 0.3 },
      { asset: "map", x: 960, depth: 0.3 },
      { asset: "book", x: 960, depth: 0.3 },
    ]) {
      const planned = shot([pointer(), prop]);
      const { spec, problems } = stageBefore(planned, ASSETS, 5);
      expect(spec.layers).toEqual(planned.layers);
      expect(problems).toEqual([]);
    }
    const unpointed = shot([{ asset: "hero", x: 760, anims: [{ type: "talk" }] }, { asset: "tome", x: 960, depth: 0.3 }]);
    expect(stageBefore(unpointed, ASSETS, 5).spec.layers).toEqual(unpointed.layers);
  });

  it("ele verilemeyen (büyük, uzak, el dolu, üstünde bir şey var, gösteren nesne) bildirilir", () => {
    const cases: unknown[][] = [
      [pointer(), { asset: "anvil", x: 960, depth: 0.3 }],
      // Boyu bilinmeyen nesne ele verilmez.
      [pointer(), { asset: "blob", x: 960, depth: 0.3 }],
      [pointer(), { asset: "tome", x: 1850, depth: 0.3 }],
      [pointer(), { asset: "tome", x: 960, depth: 0.3 }, { asset: "plate", x: 0, heldBy: 0 }],
      [pointer(), { asset: "tome", x: 960, depth: 0.3 }, { asset: "plate", x: 960, on: 1 }],
      [{ asset: "car", x: 760, anims: [{ type: "point", target: 1 }] }, { asset: "tome", x: 960, depth: 0.3 }],
    ];
    for (const layers of cases) {
      const planned = shot(layers);
      const { spec, problems } = stageBefore(planned, ASSETS, 5);
      expect(spec.layers[1]!.heldBy).toBeUndefined();
      expect(problems).toEqual([
        { layer: 1, code: "floating_prop", detail: "hangs in mid-air and cannot be taken in hand: put it on furniture or in a character's hand", replan: true },
      ]);
    }
  });
});

describe("sahneleme: yerleşimden sonra", () => {
  const after = (s: VectorShot, aims: (i: number) => boolean = () => false) => stageAfter(s, resolveLayout(s, ASSETS), ASSETS, aims, 10);

  it("gösterecek bir şeyi olmayan işaret anlatmaya döner (hedefi silinir); hedefi olan kalır", () => {
    const { spec, problems } = after(shot([{ asset: "hero", x: 960, anims: [{ type: "point", target: 4, start: 0.2 }, { type: "talk" }] }]));
    expect(spec.layers[0]!.anims).toEqual([
      { type: "explain", start: 0.2, end: 1 },
      { type: "talk", start: 0, end: 1 },
    ]);
    expect(problems).toEqual([{ layer: 0, code: "point_at_nothing", detail: "points with nothing beside it and no label to point at: explains instead", replan: false }]);
    const kept = shot([{ asset: "hero", x: 960, anims: [{ type: "point" }] }]);
    expect(after(kept, () => true)).toEqual({ spec: kept, problems: [] });
  });

  it("elleri hiçbir eşyaya değmeyen klavye/yazı jesti düşer ve yeniden plan ister; masadaki kalır", () => {
    const far = after(shot([{ asset: "hero", x: 960, depth: 0.3, anims: [{ type: "typing" }, { type: "nod" }] }]));
    expect(types(far.spec, 0)).toEqual(["nod@0-1"]);
    expect(far.problems).toEqual([{ layer: 0, code: "action_without_prop", detail: "typing with no desk within reach: gesture dropped", replan: true }]);
    const atDesk = shot([{ asset: "desk", x: 960, depth: 0.3 }, { asset: "hero", x: 960, depth: 0.3, anims: [{ type: "writing" }] }]);
    expect(after(atDesk).problems).toEqual([]);
    // Ellerin önündeki eşyanın üstü yoksa (araba, duvardaki laptop) masa sayılmaz: kişi havaya yazıyordu (4 Kas).
    for (const thing of ["car", "thing"]) {
      const air = after(shot([{ asset: thing, x: 960, depth: 0.3 }, { asset: "hero", x: 960, depth: 0.3, anims: [{ type: "writing" }] }]));
      expect(air.problems.map((p) => p.code)).toEqual(["action_without_prop"]);
    }
  });

  it("yazı jesti kolunun yettiği panoyla da kalır, klavye kalmaz; ikisi birden varsa yalnız klavye düşer", () => {
    const board = (anims: object[]) => after(shot([{ asset: "p-whiteboard", x: 1200, depth: 0.3 }, { asset: "hero", x: 900, depth: 0.3, anims }]));
    const writes = board([{ type: "writing" }]);
    expect(writes.problems).toEqual([]);
    expect(types(writes.spec, 1)).toEqual(["writing@0-1"]);
    const both = board([{ type: "typing", end: 0.5 }, { type: "writing", start: 0.5 }]);
    expect(types(both.spec, 1)).toEqual(["writing@0.5-1"]);
    expect(both.problems).toEqual([{ layer: 1, code: "action_without_prop", detail: "typing with no desk within reach: gesture dropped", replan: true }]);
    const none = after(shot([{ asset: "hero", x: 900, depth: 0.3, anims: [{ type: "writing" }] }]));
    expect(none.problems[0]!.detail).toBe("writing with no desk or board within reach: gesture dropped");
  });

  it("nesneye ve yerleşmemiş katmana dokunulmaz", () => {
    const s = shot([{ asset: "thing", x: 960, anims: [{ type: "point" }] }, { asset: "yok", x: 300, anims: [{ type: "point" }] }]);
    expect(after(s)).toEqual({ spec: s, problems: [] });
  });
});

describe("sahneleme: boş konuşma balonu", () => {
  const guess = (id: string, g: string) => asset(id, "prop", { check: { kind: "prop", name: id, guess: g } as never });
  const BUBBLES = {
    ...ASSETS,
    empty: guess("empty", "an empty speech bubble"),
    lines: guess("lines", "a comic-style speech bubble with placeholder text lines"),
    idea: guess("idea", "a glowing yellow light bulb inside a speech bubble (idea icon)"),
    dots: guess("dots", "An orange speech bubble with three teal dots inside, a typing/ellipsis indicator"),
    laptop: guess("laptop", "A laptop with an empty chat window and two speech bubbles on its screen"),
  };
  it("kapı tahmininin ana adı balon ve içi boşsa boş balon; resimli balon, balonlu ekran ve karakter değil", () => {
    expect(emptyBubble(BUBBLES.empty)).toBe(true);
    expect(emptyBubble(BUBBLES.lines)).toBe(true);
    expect(emptyBubble(BUBBLES.idea)).toBe(false);
    expect(emptyBubble(BUBBLES.dots)).toBe(false);
    expect(emptyBubble(BUBBLES.laptop)).toBe(false);
    expect(emptyBubble(asset("c", "character", { check: { kind: "character", name: "c", guess: "an empty speech bubble" } as never }))).toBe(false);
    expect(emptyBubble(BUBBLES.book)).toBe(false);
    expect(emptyBubble(undefined)).toBe(false);
  });

  it("boş balon atılır, başvurular yeniden eşlenir, sahne yeniden planlanır; balonsuz çekime dokunulmaz", () => {
    const s = shot([
      { asset: "hero", x: 500, anims: [{ type: "point", target: 2 }] },
      { asset: "empty", x: 900, y: 600, height: 200 },
      { asset: "book", x: 1200, anims: [] },
    ]);
    const { spec, problems } = dropEmptyBubbles({ ...s, key: 2 }, BUBBLES);
    expect(spec.layers.map((l) => l.asset)).toEqual(["hero", "book"]);
    expect(spec.layers[0]!.anims[0]!.target).toBe(1);
    expect(spec.key).toBe(1);
    expect(problems).toEqual([{ layer: 1, code: "empty_bubble", detail: expect.stringContaining('"say"'), replan: true }]);
    const plain = shot([{ asset: "hero", x: 500 }]);
    expect(dropEmptyBubbles(plain, BUBBLES)).toEqual({ spec: plain, problems: [] });
  });
});

describe("birlikte hareket", () => {
  const ride = (base: Record<string, unknown>, rider: Record<string, unknown> = {}, id = "wagon") => {
    const spec = shot([{ asset: id, x: 500, ...base }, { asset: "hero", x: 500, on: 0, ...rider }]);
    const placed = resolveLayout(spec, ASSETS);
    return { placed, out: stageAfter(spec, placed, ASSETS, () => true, 10).spec };
  };
  const anims = (s: VectorShot, i: number) => s.layers[i]!.anims.map((a) => [a.type, a.toX, a.start, a.end]);
  const move = { type: "move", toX: 1500, start: 0.1, end: 0.9 };

  it("yanındaki kişi nesnenin yolunu yürür; kendi yürüyüşü gider, konuşması kalır", () => {
    const { placed, out } = ride({ anims: [{ type: "shake", start: 0, end: 0.1 }, move] }, { anims: [{ type: "talk" }, { type: "walk", toX: 100 }] });
    const x = placed.find((p) => p.index === 1)!.x;
    const [walk] = out.layers[1]!.anims.filter((a) => a.type === "walk");
    expect(out.layers[1]!.anims.map((a) => a.type)).toEqual(["talk", "walk"]);
    expect(walk!.toX! - x).toBeCloseTo(1000);
    // Nesnenin öteki animasyonu olduğu gibi kalır.
    expect(out.layers[0]!.anims[0]).toMatchObject({ type: "shake", start: 0, end: 0.1 });
    expect([walk!.start, walk!.end]).toEqual([0.1, out.layers[0]!.anims[1]!.end]);
  });

  it("kısa yolda yürüyüş hızına kısalan süre nesneye de yazılır: ayrışmazlar", () => {
    const { out } = ride({ anims: [{ type: "move", toX: 600, start: 0, end: 1 }] });
    expect(out.layers[0]!.anims[0]!.end).toBeLessThan(1);
    expect(out.layers[1]!.anims[0]!.end).toBe(out.layers[0]!.anims[0]!.end);
  });

  it("oturan kişi adım atmadan taşınır; kayarak giren nesneyle birlikte girer", () => {
    expect(anims(ride({ anims: [move] }, {}, "engine").out, 1)[0]![0]).toBe("move");
    expect(ride({ anims: [{ type: "slide_in", from: "left", start: 0, end: 0.2 }] }).out.layers[1]!.anims).toEqual([{ type: "slide_in", from: "left", start: 0, end: 0.2 }]);
  });

  it("duran nesnenin yanındaki kişi yürüyüp ayrılmaz; oturanın anlatımına dokunulmaz", () => {
    expect(anims(ride({}, { anims: [{ type: "walk", toX: 1500 }, { type: "nod" }] }).out, 1).map((a) => a[0])).toEqual(["nod"]);
    const seated = { anims: [{ type: "move", toX: 900 }] };
    expect(anims(ride({}, seated, "engine").out, 1)[0]![1]).toBe(900);
  });
});

describe("sahneleme: yönü olan çizim gittiği yöne bakar", () => {
  const flipOf = (layer: Record<string, unknown>) => stageBefore(shot([{ x: 900, depth: 0.3, ...layer }]), ASSETS, 5).spec.layers[0]!.flip;

  it("gittiği yöne bakmıyorsa aynalanır, bakıyorsa düz çizilir", () => {
    expect(flipOf({ asset: "pony", anims: [{ type: "move", toX: 1500 }] })).toBe(true);
    expect(flipOf({ asset: "pony", flip: true, anims: [{ type: "move", toX: 100 }] })).toBe(false);
    expect(flipOf({ asset: "pony", anims: [{ type: "slide_in" }] })).toBe(true);
    expect(flipOf({ asset: "pony", anims: [{ type: "slide_in", from: "right" }] })).toBe(false);
    expect(flipOf({ asset: "pony", anims: [{ type: "fade_in" }, { type: "walk", toX: 1500 }] })).toBe(true);
  });

  it("yönü bilinmeyen çizim, yerinde duran, yukarıdan giren ve karakter yönetmenin verdiği gibi kalır", () => {
    expect(flipOf({ asset: "wagon", anims: [{ type: "move", toX: 1500 }] })).toBe(false);
    expect(flipOf({ asset: "wagon", flip: true, anims: [{ type: "move", toX: 1500 }] })).toBe(true);
    expect(flipOf({ asset: "pony", flip: true, anims: [] })).toBe(true);
    expect(flipOf({ asset: "pony", flip: true, anims: [{ type: "move", toX: 900 }] })).toBe(true);
    expect(flipOf({ asset: "pony", flip: true, anims: [{ type: "slide_in", from: "top" }] })).toBe(true);
    expect(flipOf({ asset: "horse", anims: [{ type: "move", toX: 1500 }] })).toBe(false);
  });
});
