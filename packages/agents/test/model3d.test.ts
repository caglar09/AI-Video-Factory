import { describe, expect, it, vi } from "vitest";
import { AgentError, designModel3d, Model3dOut, toOutputSchema, type QueryFn } from "../src/index.ts";

const RECIPE = {
  title: "Wooden Chest",
  summary: "Oak chest with brass trim.",
  parts: [
    {
      name: "chest_body",
      kind: "box",
      group: "body",
      position: { x: 0, y: 0.25, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 0.9, y: 0.5, z: 0.6 },
      color: "#8b5a2b",
      roughness: 0.78,
      metalness: 0.05,
    },
    {
      name: "chest_lid",
      kind: "cylinder",
      group: "lid",
      position: { x: 0, y: 0.5, z: 0 },
      rotation: { x: 0, y: 0, z: 1.5708 },
      scale: { x: 0.6, y: 0.9, z: 0.6 },
      color: "#c9a227",
      roughness: 0.35,
      metalness: 0.8,
    },
  ],
};

describe("model3d-designer ajanı", () => {
  it("stil ve paletle ilkel JSON tarifi üretir ve maliyet kancalarını çağırır", async () => {
    let seen: Record<string, unknown> | undefined;
    let seenPrompt = "";
    const queryFn = ((p: { prompt: string; options: Record<string, unknown> }) => {
      seen = p.options;
      seenPrompt = p.prompt;
      return (async function* () {
        yield {
          type: "result",
          subtype: "success",
          duration_ms: 15,
          total_cost_usd: 0.01,
          modelUsage: { "claude-sonnet-5-5": { costUSD: 0.01 } },
          structured_output: RECIPE,
        };
      })();
    }) as unknown as QueryFn;

    const onResult = vi.fn();
    const out = await designModel3d(
      { prompt: "Wooden treasure chest", styleName: "Warm Clay", artStyle: "Matte clay miniature", palette: ["#8b5a2b", "#c9a227"] },
      { queryFn },
      { onResult },
    );
    expect(out).toEqual(RECIPE);
    expect(onResult).toHaveBeenCalledTimes(1);
    expect(seen?.systemPrompt).toContain("Never output code");

    await designModel3d({ prompt: "Chair", artStyle: "Minimalist" }, { queryFn });
    expect(seenPrompt).toContain("Style: custom — Minimalist");
    await designModel3d({ prompt: "Chair", styleName: "Voxel" }, { queryFn });
    expect(seenPrompt).toContain("Style: Voxel");
  });

  it("ücretli ajan hatasında onFailure çağırır, ücretsiz hatada çağırmaz ve şeması uyumludur", async () => {
    const schema = toOutputSchema(Model3dOut) as { required: string[] };
    expect(schema.required.sort()).toEqual(["parts", "summary", "title"]);

    const failPaid = (() => (async function* () {
      yield { type: "result", subtype: "error_max_turns", duration_ms: 1, total_cost_usd: 0.02 };
    })()) as unknown as QueryFn;
    const onFailure = vi.fn();
    await expect(designModel3d({ prompt: "Chair" }, { queryFn: failPaid }, { onFailure })).rejects.toThrow(AgentError);
    expect(onFailure).toHaveBeenCalledTimes(1);

    const failFree = (() => (async function* () {
      yield { type: "result", subtype: "error_max_turns", duration_ms: 1, total_cost_usd: 0 };
    })()) as unknown as QueryFn;
    onFailure.mockClear();
    await expect(designModel3d({ prompt: "Chair" }, { queryFn: failFree }, { onFailure })).rejects.toThrow(AgentError);
    expect(onFailure).not.toHaveBeenCalled();
  });
});
