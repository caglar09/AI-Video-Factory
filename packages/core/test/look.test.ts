import { describe, expect, it } from "vitest";
import { DEFAULT_REALISTIC_STYLE_ID, inputForLook, lookOf } from "../src/look.ts";

describe("video looks", () => {
  it("infers the look of old videos without rewriting their motion choices", () => {
    expect(lookOf({ motionMode: "vector", stylePack: DEFAULT_REALISTIC_STYLE_ID })).toBe("drawing");
    expect(lookOf({ motionMode: "still", stylePack: DEFAULT_REALISTIC_STYLE_ID })).toBe("realistic");
    expect(lookOf({ motionMode: "animated" })).toBe("animation");
    expect(lookOf({ look: "animation", motionMode: "vector" })).toBe("animation");
  });

  it("supplies defaults and preserves explicit motion choices", () => {
    expect(inputForLook("drawing")).toEqual({ look: "drawing", motionMode: "vector", aiClipRatio: 0.2, qa: true });
    expect(inputForLook("animation", { qa: false })).toMatchObject({ motionMode: "mixed", aiClipRatio: 0.2, qa: false });
    expect(inputForLook("realistic", { qa: false })).toMatchObject({ motionMode: "animated", stylePack: DEFAULT_REALISTIC_STYLE_ID, qa: true });
    expect(inputForLook("realistic", { motionMode: "still", stylePack: "custom" })).toMatchObject({ motionMode: "still", stylePack: "custom", qa: true });
    expect(inputForLook("realistic", { stylePack: "flat-explainer" }).stylePack).toBe(DEFAULT_REALISTIC_STYLE_ID);
    expect(inputForLook("animation", { stylePack: "flat-explainer" }).stylePack).toBe("flat-explainer");
  });
});
