import { describe, expect, it } from "vitest";
import { STYLE_PACKS, stylePackOf, suitsCharacter } from "../src/styles.ts";

const ids = (fit: string) => STYLE_PACKS.filter((p) => p.character.fit === fit).map((p) => p.id);

describe("paketin tek karaktere uygunluğu", () => {
  it("zayıf ve yalnız fotoğrafa uyan paketler", () => {
    expect(ids("weak").sort()).toEqual([
      "blueprint", "cave-painting", "constructivist", "cyanotype", "frosted-glass", "greek-vase", "ink-wash",
      "isometric", "pictogram", "sand-art", "scratchboard", "silkscreen-travel", "swiss-poster", "technical-cutaway",
    ]);
    expect(ids("photo")).toEqual(["photoreal-cinematic", "semi-real-portrait", "animated-film-3d", "game-hero-3d", "fantasy-hero"]);
  });

  it("fotoğrafa uyan paket çizgi çizimde öne gelmez", () => {
    const photoreal = stylePackOf("photoreal-cinematic")!;
    expect([suitsCharacter(photoreal), suitsCharacter(photoreal, true)]).toEqual([true, false]);
    expect(suitsCharacter(stylePackOf("clay")!, true)).toBe(true);
    expect(suitsCharacter(stylePackOf("pictogram")!)).toBe(false);
  });

  it("karakter tarifi sahne, zemin ve konu sözü taşımaz", () => {
    const scene = /\b(background|backdrop|city|night|rainy?|wet|sunset|landscape|mountains?|misty|fog|moonlight|set|diorama|studio|space|grid|composition|poster|depth of field|cinematic|still|scene|wave|cloud|radiating|vase|wildlife|animal|specimen|figures|profile|projection|views)\b/i;
    const described = STYLE_PACKS.filter((p) => p.character.look);
    expect(described.length).toBeGreaterThanOrEqual(28);
    for (const p of described.filter((p) => !["animated-film-3d", "karagoz-shadow"].includes(p.id))) expect(p.character.look, p.id).not.toMatch(scene);
    // Araştırmada sahne ya da zemin sözü bulunan paketlerin hepsinin tarifi var.
    for (const id of ["synthwave", "cyberpunk", "silkscreen-travel", "ink-wash", "clay", "vinyl-toy", "chalkboard", "cave-painting", "greek-vase"]) expect(stylePackOf(id)!.character.look, id).toBeTruthy();
  });
});
