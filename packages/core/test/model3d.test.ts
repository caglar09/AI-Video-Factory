import { describe, expect, it } from "vitest";
import { AGENT_ROLES, MODEL3D_LIMITS, Model3dBuildOutput, Model3dRecipe, Model3dWorkInput, WORK_KINDS_BY_ID } from "../src/index.ts";

const samplePart = (over: Record<string, unknown> = {}) => ({
  name: "base",
  kind: "box" as const,
  position: { x: 0, y: 0.25, z: 0 },
  rotation: { x: 0, y: 0, z: 0 },
  scale: { x: 1, y: 0.5, z: 0.7 },
  color: "#8b5a2b",
  roughness: 0.75,
  metalness: 0.05,
  ...over,
});

describe("model3d şemaları ve sözleşmesi", () => {
  it("work kind ve ajan rolü tanımlarını yayımlar", () => {
    expect(WORK_KINDS_BY_ID.model3d).toMatchObject({
      id: "model3d",
      status: "ready",
      stages: ["plan", "build", "review"],
      gates: { preview: "review" },
      outputs: ["model3d"],
    });
    expect(AGENT_ROLES["model3d-designer"]).toBe("fast");
  });

  it("geçerli 3D tarifi, iş girdisi ve çıktı kaydını doğrular", () => {
    const recipe = Model3dRecipe.parse({
      title: "Wooden Chest",
      summary: "A sturdy wooden chest with brass bands.",
      parts: [
        samplePart({ group: "body" }),
        samplePart({ name: "lid_trim", kind: "cylinder", group: "lid", color: "#c9a227", metalness: 0.85, roughness: 0.3 }),
      ],
    });
    expect(recipe.parts).toHaveLength(2);
    expect(Model3dWorkInput.parse({ prompt: "  A wooden chest  ", stylePackId: "clay-warm", paletteColors: ["#8b5a2b"] })).toMatchObject({
      prompt: "A wooden chest",
      stylePackId: "clay-warm",
    });
    expect(Model3dBuildOutput.parse({
      fileKey: `gallery/blobs/${"a".repeat(64)}.glb`,
      mimeType: "model/gltf-binary",
      bytes: 2048,
      partsCount: 2,
      groups: ["body", "lid"],
      galleryItemId: "g1",
    }).bytes).toBe(2048);
  });

  it("sınırları aşan, güvensiz ad veya geçersiz renk içeren tarifleri reddeder", () => {
    expect(() => Model3dWorkInput.parse({ prompt: "   " })).toThrow();
    expect(() => Model3dRecipe.parse({ title: "x", summary: "y", parts: [] })).toThrow();
    expect(() => Model3dRecipe.parse({
      title: "Too many parts",
      summary: "Overflow",
      parts: Array.from({ length: MODEL3D_LIMITS.maxParts + 1 }, (_, i) => samplePart({ name: `p${i}` })),
    })).toThrow();
    expect(() => Model3dRecipe.parse({
      title: "Too many groups",
      summary: "Overflow",
      parts: Array.from({ length: MODEL3D_LIMITS.maxGroups + 1 }, (_, i) => samplePart({ name: `p${i}`, group: `g${i}` })),
    })).toThrow();
    for (const bad of [
      samplePart({ name: "bad name!" }),
      samplePart({ kind: "pyramid" }),
      samplePart({ color: "red" }),
      samplePart({ scale: { x: 0, y: 1, z: 1 } }),
      samplePart({ scale: { x: 25, y: 1, z: 1 } }),
      samplePart({ position: { x: 25, y: 0, z: 0 } }),
      samplePart({ rotation: { x: 9, y: 0, z: 0 } }),
      samplePart({ roughness: 1.5 }),
      samplePart({ metalness: -0.1 }),
    ]) {
      expect(() => Model3dRecipe.parse({ title: "Bad", summary: "Bad", parts: [bad] })).toThrow();
    }
  });
});
