import { describe, expect, it } from "vitest";
import { allowsStyle, clashesWithRealistic, DEFAULT_REALISTIC_STYLE_ID, inputForLook, lookForMotion, lookOf, styleForLook, stylePacksFor } from "../src/look.ts";
import { STYLE_PACKS, type StylePack } from "../src/styles.ts";

describe("video looks", () => {
  it("infers the look of old videos without rewriting their motion choices", () => {
    expect(lookOf({ motionMode: "vector", stylePack: DEFAULT_REALISTIC_STYLE_ID })).toBe("drawing");
    expect(lookOf({ motionMode: "still", stylePack: DEFAULT_REALISTIC_STYLE_ID })).toBe("realistic");
    expect(lookOf({ motionMode: "animated" })).toBe("animation");
    expect(lookOf({ look: "animation", motionMode: "vector" })).toBe("animation");
  });

  it("supplies defaults and preserves explicit motion choices", () => {
    expect(inputForLook("drawing")).toEqual({ look: "drawing", motionMode: "vector", aiClipRatio: 0.2, qa: true, stylePack: "auto" });
    expect(inputForLook("animation", { qa: false })).toMatchObject({ motionMode: "mixed", aiClipRatio: 0.2, qa: false });
    expect(inputForLook("realistic", { qa: false })).toMatchObject({ motionMode: "animated", stylePack: DEFAULT_REALISTIC_STYLE_ID, qa: true });
    expect(inputForLook("realistic", { motionMode: "still", stylePack: "custom" })).toMatchObject({ motionMode: "still", stylePack: "custom", qa: true });
    expect(inputForLook("realistic", { stylePack: "flat-explainer" }).stylePack).toBe(DEFAULT_REALISTIC_STYLE_ID);
    expect(inputForLook("animation", { stylePack: "flat-explainer" }).stylePack).toBe("flat-explainer");
  });

  it("a photoreal pack turns Animation into Realistic with its defaults; Drawing and an explicit motion choice stay", () => {
    expect(inputForLook("animation", { stylePack: DEFAULT_REALISTIC_STYLE_ID, qa: false })).toEqual({ look: "realistic", motionMode: "animated", aiClipRatio: 0.2, qa: true, stylePack: DEFAULT_REALISTIC_STYLE_ID });
    expect(inputForLook("animation", { stylePack: DEFAULT_REALISTIC_STYLE_ID, motionMode: "mixed" })).toMatchObject({ look: "realistic", motionMode: "mixed" });
    expect(inputForLook("drawing", { stylePack: DEFAULT_REALISTIC_STYLE_ID })).toMatchObject({ look: "drawing", motionMode: "vector", stylePack: DEFAULT_REALISTIC_STYLE_ID });
  });

  it("keeps the look and the motion choice in step: drawing is vector and vector is drawing", () => {
    expect(lookForMotion("realistic", "vector")).toBe("drawing");
    expect(lookForMotion("drawing", "vector")).toBe("drawing");
    expect(lookForMotion("drawing", "animated")).toBe("animation");
    expect(lookForMotion("drawing", "still", DEFAULT_REALISTIC_STYLE_ID)).toBe("realistic");
    expect(lookForMotion("animation", "still")).toBe("animation");
    expect(inputForLook("realistic", { motionMode: "vector", qa: false })).toMatchObject({ look: "drawing", stylePack: "auto", qa: false });
  });

  it("suggests a photoreal style for realistic, gives the earlier one back, and never replaces the user's own style", () => {
    expect(styleForLook("realistic", "flat-explainer")).toBe(DEFAULT_REALISTIC_STYLE_ID);
    expect(styleForLook("realistic", "auto")).toBe(DEFAULT_REALISTIC_STYLE_ID);
    expect(styleForLook("realistic", DEFAULT_REALISTIC_STYLE_ID)).toBe(DEFAULT_REALISTIC_STYLE_ID);
    expect(styleForLook("realistic", "custom")).toBe("custom");
    expect(styleForLook("animation", DEFAULT_REALISTIC_STYLE_ID, "manga-screentone")).toBe("manga-screentone");
    expect(styleForLook("drawing", DEFAULT_REALISTIC_STYLE_ID)).toBe("auto");
    expect(styleForLook("drawing", "flat-explainer", "manga-screentone")).toBe("flat-explainer");
  });

  it("allows a photoreal pack added later without another list to edit", () => {
    const added: StylePack = { ...STYLE_PACKS[0]!, id: "documentary-real", group: "realistic", realistic: true };
    const packs = [...STYLE_PACKS, added];
    expect(stylePacksFor("realistic", packs).map((pack) => pack.id)).toEqual([DEFAULT_REALISTIC_STYLE_ID, "documentary-real"]);
    expect(stylePacksFor("animation", packs)).toHaveLength(STYLE_PACKS.length - 1);
    expect(stylePacksFor(undefined, packs)).toHaveLength(packs.length);
    expect(stylePacksFor("drawing")).toEqual(stylePacksFor("animation").filter((p) => p.character.fit !== "photo"));
    expect(stylePacksFor("drawing").map((p) => p.id)).not.toContain("semi-real-portrait");
    expect(allowsStyle("realistic", added)).toBe(true);
    expect(allowsStyle("drawing", added)).toBe(false);
  });

  it("only a ready pack without the photoreal mark clashes with realistic", () => {
    expect(clashesWithRealistic("flat-explainer")).toBe(true);
    for (const style of [undefined, "auto", "custom", DEFAULT_REALISTIC_STYLE_ID]) expect(clashesWithRealistic(style)).toBe(false);
  });
});
