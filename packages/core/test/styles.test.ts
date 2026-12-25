import { describe, expect, it } from "vitest";
import { BIG_HEAD_RIG, BIG_HEAD_RIG_SIDE, LineStyle, RIG, RIG_SIDE, rigArm, rigFor, VectorAssetMeta } from "../src/vector.ts";
import { STYLE_GROUPS, STYLE_PACK_IDS, STYLE_PACKS, styleFromPack, stylePackOf } from "../src/styles.ts";
import { Texture, textureLayer } from "../src/texture.ts";

describe("stil paketleri", () => {
  it("saklanmayan oran eski iskeleti, büyük baş ise kendi eklemlerini seçer", () => {
    expect(rigFor({ meta: VectorAssetMeta.parse({}) })).toBe(RIG);
    expect(rigFor({ meta: VectorAssetMeta.parse({ proportion: "bigHead" }) })).toBe(BIG_HEAD_RIG);
    expect(rigFor({ meta: {} }, true)).toBe(RIG_SIDE);
    expect(rigFor({ meta: { proportion: "bigHead" } }, true)).toBe(BIG_HEAD_RIG_SIDE);
    expect(rigFor({ meta: { proportion: "bigHead", figure: {} } })).toBe(RIG);
    expect(rigArm(RIG)).toEqual({ upper: 100, reach: 112 });
    expect(rigArm(BIG_HEAD_RIG)).toEqual({ upper: 70, reach: 87 });
    expect(VectorAssetMeta.safeParse({ proportion: "unknown" }).success).toBe(false);
  });
  it("has at least 77 packs with unique names and IDs, valid colours and known line styles", () => {
    expect(STYLE_PACKS.length).toBeGreaterThanOrEqual(77);
    expect(new Set(STYLE_PACKS.map((p) => p.name.tr)).size).toBe(STYLE_PACKS.length);
    expect(new Set(STYLE_PACKS.map((p) => p.name.en)).size).toBe(STYLE_PACKS.length);
    expect(new Set(STYLE_PACKS.map((p) => p.id)).size).toBe(STYLE_PACKS.length);
    expect(new Set(STYLE_PACKS.map((p) => p.artStyle)).size).toBe(STYLE_PACKS.length);
    for (const p of STYLE_PACKS) {
      expect(p.palette.length, p.id).toBeGreaterThanOrEqual(3);
      for (const c of p.palette) expect(c, p.id).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(LineStyle.safeParse(p.lineStyle).success, p.id).toBe(true);
      expect(p.name.tr && p.name.en && p.designNotes && p.suits, p.id).toBeTruthy();
      expect(Texture.safeParse(p.texture).success, p.id).toBe(true);
    }
    // Dokular paketleri ayırır: çoğu pakette bir doku var.
    expect(STYLE_PACKS.filter((p) => p.texture !== "none").length).toBeGreaterThanOrEqual(STYLE_PACKS.length / 2);
  });

  it("puts every pack in exactly one group; the photoreal mark and the photoreal group are the same packs", () => {
    expect(STYLE_PACKS).toHaveLength(77);
    const sizes = Object.fromEntries(STYLE_GROUPS.map((group) => [group, STYLE_PACKS.filter((p) => p.group === group).length]));
    expect(Object.values(sizes).reduce((a, b) => a + b, 0)).toBe(STYLE_PACKS.length);
    expect(Math.min(...Object.values(sizes))).toBeGreaterThan(0);
    for (const p of STYLE_PACKS) expect(p.group === "realistic", p.id).toBe(p.realistic === true);
  });

  it("resolves every registered pack into an independent production style book", () => {
    expect(STYLE_PACK_IDS).toEqual(STYLE_PACKS.map((p) => p.id));
    for (const id of STYLE_PACK_IDS) {
      const pack = stylePackOf(id)!;
      expect(pack.id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      const style = styleFromPack(pack);
      expect(style).toEqual({
        pack: id,
        artStyle: pack.artStyle,
        promptPrefix: pack.promptPrefix,
        palette: pack.palette,
        lighting: pack.lighting,
        lensLanguage: pack.lensLanguage,
        negativeRules: pack.negativeRules,
        designNotes: pack.designNotes,
      });
      for (const field of [style.artStyle, style.promptPrefix, style.lighting, style.lensLanguage, style.designNotes, pack.suits]) {
        expect(field.trim(), id).not.toBe("");
      }
      expect(style.negativeRules, id).toContain("text, letters, captions or watermarks in the image");
      expect(style.negativeRules, id).toContain("borders, frames, panels or page edges");
      style.palette.push("#abcdef");
      style.negativeRules.push("test-only rule");
      expect(pack.palette, id).not.toContain("#abcdef");
      expect(pack.negativeRules, id).not.toContain("test-only rule");
    }
    expect(stylePackOf(undefined)).toBeUndefined();
    expect(stylePackOf("auto")).toBeUndefined();
    expect(stylePackOf("custom")).toBeUndefined();
  });

  it("doku katmanı: her tür tuvali kaplayan SVG ve saydamlık; tanımlar önekli; none katmansız", () => {
    expect(textureLayer("none")).toBeUndefined();
    for (const kind of Texture.options.filter((k) => k !== "none")) {
      const layer = textureLayer(kind, "x1")!;
      expect(layer.svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080"'), kind).toBe(true);
      expect(layer.svg, kind).toContain('id="x1-');
      expect(layer.svg, kind).not.toMatch(/id="(?!x1-)/);
      expect(layer.opacity, kind).toBeGreaterThan(0);
      expect(layer.opacity, kind).toBeLessThanOrEqual(1);
    }
    expect(textureLayer("paper")!.svg).toContain('id="ys-tex-fib"');
  });

  it("3D görünümlü paketlerde karakterler 3D figürdür; yüzey paketin görünümüne uyar", () => {
    expect(STYLE_PACKS.filter((p) => p.figure).map((p) => [p.id, p.figure])).toEqual([
      ["soft-3d", "matte"],
      ["clay", "clay"],
      ["vinyl-toy", "glossy"],
      ["low-poly", "faceted"],
    ]);
  });

  it("paketin stil kitabı paket kimliğini ve tasarımcı notlarını taşır", () => {
    const style = styleFromPack(stylePackOf("noir")!);
    expect(style).toMatchObject({ pack: "noir", artStyle: "film noir illustration in high contrast" });
    expect(style.designNotes).toContain("red accent");
    expect(stylePackOf("yok")).toBeUndefined();
  });
});
