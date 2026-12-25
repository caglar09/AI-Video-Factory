import { describe, expect, it } from "vitest";
import { resolveLayout, STAGE, VectorShot, type VectorAsset } from "@ys/core";

const asset = (id: string, kind: VectorAsset["kind"], meta: VectorAsset["meta"] = {}, w = 400, h = 400): VectorAsset => ({ id, kind, svg: "<svg/>", width: w, height: h, meta });
const assets: Record<string, VectorAsset> = {
  room: asset("room", "background", { floorY: 700 }, 1920, 1080),
  ali: asset("ali", "character", { realHeight: 1.7 }, 400, 800),
  "p-horse": asset("p-horse", "prop", { realHeight: 1.75, grounded: true }, 500, 400),
  "p-chair": asset("p-chair", "prop", { realHeight: 0.9, grounded: true }, 300, 400),
  "p-loom": asset("p-loom", "prop", { realHeight: 1.2, grounded: true, surface: 0.4 }, 500, 400),
  "p-flying-machine": asset("p-flying-machine", "prop", { realHeight: 1, grounded: false }, 600, 300),
  "p-podium": asset("p-podium", "prop", { realHeight: 0.6, grounded: true }, 400, 200),
};
const shot = (base: string, x: number, more: Record<string, unknown> = {}, rider: Record<string, unknown> = {}) =>
  VectorShot.parse({ background: "room", layers: [{ asset: base, x, ...more }, { asset: "ali", x, on: 0, ...rider }] });
const place = (...args: Parameters<typeof shot>) => {
  const [base, rider] = resolveLayout(shot(...args), assets).sort((a, b) => a.index - b.index);
  return { base: base!, rider: rider! };
};
const move = (toX: number) => ({ anims: [{ type: "move", toX, start: 0, end: 1 }] });

describe("üstünde durulamayan nesneye konan kişi", () => {
  it("oturmaz: nesnenin yanında (çeyrek genişlik), önünde, aynı zeminde ayakta durur", () => {
    const { base, rider } = place("p-horse", 900);
    expect(rider).toMatchObject({ sitting: false, grounded: true, beside: 0 });
    expect(rider.on).toBeUndefined();
    expect(Math.abs(rider.x - base.x)).toBeCloseTo(base.width / 4);
    expect(rider.y).toBeCloseTo(base.y + 2);
    expect(rider.z).toBeGreaterThan(base.z);
  });

  it("hareket eden nesnede arkadan gelen yanda, duranda yönetmenin yanında; ikisi de yoksa sahnenin geniş yanında", () => {
    const side = (at: { base: { x: number }; rider: { x: number } }) => Math.sign(at.rider.x - at.base.x);
    expect(side(place("p-horse", 500, move(1500)))).toBe(-1);
    expect(side(place("p-horse", 1400, move(400)))).toBe(1);
    expect(side(place("p-horse", 900, {}, { x: 1100 }))).toBe(1);
    expect(side(place("p-horse", 900, {}, { x: 700 }))).toBe(-1);
    expect(side(place("p-horse", 1400))).toBe(-1);
    expect(side(place("p-horse", 500))).toBe(1);
    // Yana kayarak giren nesne: geldiği yön arkasıdır.
    expect(side(place("p-horse", 900, { anims: [{ type: "slide_in", from: "right", start: 0, end: 0.3 }] }))).toBe(1);
    expect(side(place("p-horse", 900, { anims: [{ type: "slide_in", start: 0, end: 0.3 }] }))).toBe(-1);
    // Dikey giriş yön vermez: yönetmenin koyduğu yan.
    expect(side(place("p-horse", 900, { anims: [{ type: "slide_in", from: "bottom", start: 0, end: 0.3 }] }, { x: 1100 }))).toBe(1);
  });

  it("sahnenin içinde kalır", () => {
    const { rider } = place("p-horse", 200, move(1500));
    expect(rider.x - rider.width / 2).toBeGreaterThanOrEqual(0);
    expect(rider.x).toBeLessThan(STAGE.width);
  });

  it("oturak, yüzeyli eşya, kürsü ve havadaki taşıt eskisi gibi", () => {
    for (const base of ["p-chair", "p-loom", "p-flying-machine"]) expect(place(base, 900).rider, base).toMatchObject({ sitting: true, on: 0 });
    expect(place("p-podium", 900).rider).toMatchObject({ sitting: false, on: 0 });
  });

  it("kenardan içeri alınan nesne yanındaki kişiyi de götürür", () => {
    const { base, rider } = place("p-horse", 60);
    expect(Math.abs(rider.x - base.x)).toBeCloseTo(base.width / 4);
  });
});
