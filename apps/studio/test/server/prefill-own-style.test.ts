import { describe, expect, it } from "vitest";
import { characterValuesOf, gameAssetValuesOf, photoValuesOf } from "../../src/app/studio/prefill.ts";

describe("redoing a work made with an own style", () => {
  const id = "a".repeat(32);
  const own = { style: "custom", customStyleId: id };
  it("fills every panel with that style", () => {
    expect(photoValuesOf({ customStyleId: id }, () => undefined)).toMatchObject(own);
    expect(gameAssetValuesOf({ customStyleId: id })).toMatchObject({ ...own, styleText: "" });
    expect(characterValuesOf({ customStyleId: id }, { name: "Mira", description: "", stylePack: "flat-explainer" }, () => undefined)).toMatchObject(own);
  });
});
