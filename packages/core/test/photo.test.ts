import { describe, expect, it } from "vitest";
import { isLocalizedError } from "../src/messages/index.ts";
import { parsePhotoWorkInput, PhotoWorkInput } from "../src/photo.ts";

describe("PhotoWorkInput", () => {
  it("defaults a single image to square medium economical output", () => {
    expect(PhotoWorkInput.parse({ mode: "single", prompt: "A red bicycle", budgetUsd: 1 })).toMatchObject({
      mode: "single",
      count: 1,
      batchPrompts: [],
      aspectRatio: "1:1",
      sizePreset: "medium",
      tier: "economy",
      quality: "standard",
      styleLock: false,
      improvePrompt: false,
    });
    expect(PhotoWorkInput.parse({ mode: "single", prompt: "A kite", sizePreset: "large", budgetUsd: 1 }).sizePreset).toBe("large");
    expect(PhotoWorkInput.parse({ mode: "single", prompt: "A kite", sizePreset: "small", budgetUsd: 1 }).sizePreset).toBe("small");
    expect(PhotoWorkInput.safeParse({ mode: "single", prompt: "A kite" }).success).toBe(true);
    expect(PhotoWorkInput.safeParse({ mode: "single", prompt: "A kite", budgetUsd: 1, characterId: "../mina" }).success).toBe(false);
  });

  it("requires at least one prompt for batch mode and a pack for style lock", () => {
    expect(PhotoWorkInput.safeParse({ mode: "batch", prompt: "", budgetUsd: 1 }).success).toBe(false);
    expect(PhotoWorkInput.safeParse({ mode: "single", prompt: "", budgetUsd: 1 }).success).toBe(false);
    expect(PhotoWorkInput.safeParse({ mode: "single", prompt: "A kite", styleLock: true, budgetUsd: 1 }).success).toBe(false);
    expect(PhotoWorkInput.parse({ mode: "batch", prompt: "", batchPrompts: ["A kite", "A boat"], budgetUsd: 1 }).batchPrompts).toEqual(["A kite", "A boat"]);
  });

  it("bounds variation and batch sizes and rejects mixed batch input", () => {
    expect(PhotoWorkInput.safeParse({ mode: "variations", prompt: "A kite", count: 0, budgetUsd: 1 }).success).toBe(false);
    expect(PhotoWorkInput.safeParse({ mode: "batch", prompt: "A kite", batchPrompts: ["A"], count: 9, budgetUsd: 1 }).success).toBe(false);
    expect(PhotoWorkInput.safeParse({ mode: "single", prompt: "A kite", batchPrompts: ["A boat"], budgetUsd: 1 }).success).toBe(false);
    expect(PhotoWorkInput.safeParse({ mode: "single", prompt: "A kite", count: 2, budgetUsd: 1 }).success).toBe(false);
  });

  it("accepts multiple characters and gallery references without breaking legacy input", () => {
    expect(PhotoWorkInput.parse({ prompt: "A scene", budgetUsd: 1, characterId: "mira" }).characterId).toBe("mira");
    expect(PhotoWorkInput.parse({ prompt: "A scene", budgetUsd: 1, characterIds: ["mira", "lena"], referenceItemIds: ["photo-1"] })).toMatchObject({ characterIds: ["mira", "lena"], referenceItemIds: ["photo-1"] });
    expect(PhotoWorkInput.safeParse({ prompt: "A scene", budgetUsd: 1, characterIds: ["mira", "mira"] }).success).toBe(false);
    expect(PhotoWorkInput.safeParse({ prompt: "A scene", budgetUsd: 1, referenceItemIds: ["photo-1", "photo-1"] }).success).toBe(false);
    expect(PhotoWorkInput.safeParse({ prompt: "A scene", budgetUsd: 1, characterIds: ["a", "b", "c", "d"], referenceItemIds: ["photo-1"] }).success).toBe(false);
  });

  it("kural hataları çevrilebilir hata olarak fırlar; şema hataları Zod hatası kalır", () => {
    const keyOf = (raw: unknown) => { try { parsePhotoWorkInput(raw); } catch (error) { return isLocalizedError(error) ? error.text.key : "zod"; } return "ok"; };
    expect(keyOf({ mode: "single", prompt: "", budgetUsd: 1 })).toBe("err.photo.promptRequired");
    expect(keyOf({ mode: "single", prompt: "a", styleLock: true })).toBe("err.photo.styleLockNeedsStyle");
    expect(keyOf({ mode: "single", prompt: "a", count: 3 })).toBe("err.photo.singleOne");
    expect(keyOf({ mode: "variations", prompt: "a", count: 1 })).toBe("err.photo.variationMin");
    expect(keyOf({ mode: "single", prompt: "a", batchPrompts: ["b"] })).toBe("err.photo.batchOnly");
    expect(keyOf({ mode: "single", prompt: "a", characterIds: ["x", "x"] })).toBe("err.photo.characterRefsUnique");
    expect(keyOf({ mode: "single", prompt: "a", referenceItemIds: ["x", "x"] })).toBe("err.photo.imageRefsUnique");
    expect(keyOf({ mode: "single", prompt: "a", characterIds: ["a", "b", "c"], referenceItemIds: ["x", "y"] })).toBe("err.photo.maxRefs");
    expect(keyOf({ mode: "nonsense", prompt: "a" })).toBe("zod");
    expect(keyOf({ mode: "single", prompt: "a", budgetUsd: 1 })).toBe("ok");
  });
});
