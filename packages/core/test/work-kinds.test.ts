import { describe, expect, it } from "vitest";
import { GameAssetInput, WORK_KINDS_BY_ID, gameAssetIdempotencyKey } from "../src/index.ts";

describe("game asset work contract", () => {
  it("enables game assets after 2b and validates the bounded input", () => {
    const base = { projectId: "project-1", assetType: "icon", names: ["asset"] };
    expect(WORK_KINDS_BY_ID["game-asset"].status).toBe("ready");
    expect(GameAssetInput.parse({ ...base, styleLockId: "style-1", count: 30, maxCostMicroUsd: 100 }).count).toBe(30);
    expect(GameAssetInput.parse({ ...base, styleDescription: "  watercolor  ", maxCostMicroUsd: 100 })).toMatchObject({ styleDescription: "watercolor", count: 1 });
    for (const input of [
      { maxCostMicroUsd: 1 },
      { styleLockId: "s", styleDescription: "d", maxCostMicroUsd: 1 },
      { styleLockId: "s", maxCostMicroUsd: 0 },
      { styleLockId: "s", count: 31, maxCostMicroUsd: 1 },
    ]) expect(() => GameAssetInput.parse({ ...base, ...input })).toThrow();
  });

  it("makes stable item keys and rejects invalid parts", () => {
    expect(gameAssetIdempotencyKey("work-1", 0, "a".repeat(64))).toBe(`game-asset:work-1:0:${"a".repeat(64)}`);
    for (const args of [["../work", 0, "a".repeat(64)], ["work", -1, "a".repeat(64)], ["work", 0, "bad"]] as [string, number, string][]) {
      expect(() => gameAssetIdempotencyKey(...args)).toThrow("Invalid game asset idempotency input");
    }
  });
});
