import { describe, expect, it } from "vitest";
import { PhotoWorkInput } from "../src/photo.ts";

describe("PhotoWorkInput", () => {
  it("defaults a single image to square medium economical output", () => {
    expect(PhotoWorkInput.parse({ mode: "single", prompt: "A red bicycle" })).toMatchObject({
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
    expect(PhotoWorkInput.parse({ mode: "single", prompt: "A kite", sizePreset: "large" }).sizePreset).toBe("medium");
  });

  it("requires at least one prompt for batch mode and a pack for style lock", () => {
    expect(PhotoWorkInput.safeParse({ mode: "batch", prompt: "" }).success).toBe(false);
    expect(PhotoWorkInput.safeParse({ mode: "single", prompt: "A kite", styleLock: true }).success).toBe(false);
    expect(PhotoWorkInput.parse({ mode: "batch", prompt: "", batchPrompts: ["A kite", "A boat"] }).batchPrompts).toEqual(["A kite", "A boat"]);
  });

  it("bounds variation and batch sizes and rejects mixed batch input", () => {
    expect(PhotoWorkInput.safeParse({ mode: "variations", prompt: "A kite", count: 0 }).success).toBe(false);
    expect(PhotoWorkInput.safeParse({ mode: "batch", prompt: "A kite", batchPrompts: ["A"], count: 9 }).success).toBe(false);
    expect(PhotoWorkInput.safeParse({ mode: "single", prompt: "A kite", batchPrompts: ["A boat"] }).success).toBe(false);
    expect(PhotoWorkInput.safeParse({ mode: "single", prompt: "A kite", count: 2 }).success).toBe(false);
  });
});
