import { expect, it } from "vitest";
import { GameAssetInput } from "../src/work-kinds.ts";

it("validates a game asset batch and supplies the agreed dimensions", () => {
  const input = GameAssetInput.parse({ projectId: "project-1", assetType: "icon", names: ["potion"], count: 1, styleDescription: "pixel art", maxCostMicroUsd: 100 });
  expect(input).toMatchObject({ size: 256, atlasSize: 2048, padding: 2, backgroundColor: "#ff00ff" });
  for (const bad of [
    { projectId: "../invalid" }, { assetType: "unknown" }, { names: [] }, { count: 31 }, { backgroundColor: "invalid" },
  ]) expect(GameAssetInput.safeParse({ ...input, ...bad }).success).toBe(false);
});

it("reads legacy 2a input but requires production details when starting a new workflow", async () => {
  const { parseGameAssetProductionInput, isLocalizedError } = await import("../src/index.ts");
  const legacy = { styleDescription: "pixel", maxCostMicroUsd: 100, count: 1 };
  expect(GameAssetInput.parse(legacy)).toMatchObject(legacy);
  expect(parseGameAssetProductionInput({ ...legacy, projectId: "project-1", assetType: "icon", names: ["potion"] }).projectId).toBe("project-1");
  expect(() => parseGameAssetProductionInput(legacy)).toThrowError(expect.objectContaining({ text: expect.objectContaining({ key: "err.gameAsset.inputRequired" }) }));
  try { parseGameAssetProductionInput(legacy); } catch (error) { expect(isLocalizedError(error)).toBe(true); }
});
