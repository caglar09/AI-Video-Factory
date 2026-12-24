import { describe, expect, it } from "vitest";
import { characterValuesOf, gameAssetValuesOf, model3dValuesOf, photoValuesOf } from "../../src/app/studio/prefill.ts";

describe("character record's own style", () => {
  const id = "c".repeat(32);
  const record = { name: "Mira", description: "", stylePack: "flat-explainer", customStyleId: id };

  it("wins over the record's pack when the old work names no style", () => {
    expect(characterValuesOf({}, record, () => undefined)).toMatchObject({ style: "custom", customStyleId: id, photo: true, drawn: false });
    expect(characterValuesOf({ stylePackId: "pixel" }, record, () => undefined)).toMatchObject({ style: "pixel" });
  });

  it("opens a drawn character with drawing selected", () => {
    const source = { type: "bank" as const, key: `library/vector/character/${id}.svg` };
    expect(characterValuesOf({}, { name: "Evliya", description: "", source }, () => undefined)).toMatchObject({ photo: false, drawn: true, style: "auto" });
  });
});

describe("redoing a work made with an own style", () => {
  const id = "a".repeat(32);
  const own = { style: "custom", customStyleId: id };
  it("fills every panel with that style", () => {
    expect(photoValuesOf({ customStyleId: id }, () => undefined)).toMatchObject(own);
    expect(model3dValuesOf({ customStyleId: id }, () => undefined)).toMatchObject(own);
    expect(gameAssetValuesOf({ customStyleId: id })).toMatchObject({ ...own, styleText: "" });
    expect(characterValuesOf({ customStyleId: id }, { name: "Mira", description: "", stylePack: "flat-explainer" }, () => undefined)).toMatchObject(own);
  });
});
