import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { AGY_BACKEND, type Model3dRecipe } from "@ys/core";
import { InMemoryLedger } from "@ys/media-gateway";
import { saveAcpSettings, saveModelSettings } from "@ys/pipeline/light";
import { FsAssetStore } from "@ys/storage";
import { model3dAgentDependencies } from "../src/model3d-agent.ts";

const RECIPE: Model3dRecipe = {
  title: "Chair",
  summary: "Simple chair",
  parts: [{ name: "seat", kind: "box", position: { x: 0, y: 0.45, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 0.45, y: 0.05, z: 0.45 }, color: "#8b5a2b", roughness: 0.7, metalness: 0.1 }],
};

describe("model3d agent wiring", () => {
  it("loads model/ACP settings and records successful and failed LLM cost entries", async () => {
    const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-model3d-agent-")));
    const backend = { ...AGY_BACKEND, models: [{ id: "fast", name: "Fast" }] };
    await saveAcpSettings(store, { backends: [backend] });
    await saveModelSettings(store, { "model3d-designer": "acp:agy:fast" });
    const ledger = new InMemoryLedger();
    const log = vi.fn();
    const deps = await model3dAgentDependencies(store, ledger, "work-3d", log);
    expect(deps.agentDeps.models["model3d-designer"]).toBe("acp:agy:fast");
    expect(deps.agentDeps.acp).toEqual([backend]);
    deps.agentDeps.log?.("plan 3d");
    expect(log).toHaveBeenCalledWith("plan 3d");
    await deps.onAgentResult({ data: RECIPE, name: "model3d-designer", model: "claude-sonnet-5-5", costUsd: 0.03, durationMs: 40 });
    await deps.onAgentFailure({ costUsd: 0.01, model: "claude-sonnet-5-5", message: "agent failed" });
    await deps.onAgentFailure({ costUsd: 0.002, message: "ACP failed without usage model" });
    expect(ledger.entries).toEqual([
      expect.objectContaining({ episodeId: "work-3d", stage: "plan", refId: "model3d-designer", providerId: "claude:claude-sonnet-5-5", capability: "llm", estimateMicros: 30_000, cacheHit: false, requestHash: "model3d:work-3d:plan:1", durationMs: 40 }),
      expect.objectContaining({ episodeId: "work-3d", stage: "plan", providerId: "claude:claude-sonnet-5-5", capability: "llm", estimateMicros: 10_000, error: expect.any(String), requestHash: "model3d:work-3d:plan:2" }),
      expect.objectContaining({ providerId: "claude:?", estimateMicros: 2_000, requestHash: "model3d:work-3d:plan:3" }),
    ]);
  });

  it("writes one row per paid model of a fallback chain", async () => {
    const ledger = new InMemoryLedger();
    const deps = await model3dAgentDependencies(new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-agent-chain-"))), ledger, "work-9", vi.fn());
    const spent = [{ model: "claude-a", costUsd: 0.11 }, { model: "claude-b", costUsd: 0.07 }];
    await deps.onAgentResult({ data: {} as never, name: "x", model: "claude-b", costUsd: 0.18, durationMs: 4, spent } as never);
    await deps.onAgentFailure({ message: "failed", costUsd: 0.18, model: "claude-b", spent } as never);
    expect(ledger.entries.map((e) => [e.providerId, e.estimateMicros])).toEqual([
      ["claude:claude-a", 110_000], ["claude:claude-b", 70_000], ["claude:claude-a", 110_000], ["claude:claude-b", 70_000],
    ]);
  });
});
