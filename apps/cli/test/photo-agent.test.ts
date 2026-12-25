import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { AGY_BACKEND } from "@ys/core";
import { InMemoryLedger } from "@ys/media-gateway";
import { saveAcpSettings, saveModelSettings } from "@ys/pipeline/light";
import { FsAssetStore } from "@ys/storage";
import { photoAgentDependencies } from "../src/photo-agent.ts";

describe("photo prompt agent wiring", () => {
  it("loads model/ACP settings and records successful and failed LLM cost entries", async () => {
    const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-photo-agent-")));
    const backend = { ...AGY_BACKEND, models: [{ id: "cheap", name: "Cheap" }] };
    await saveAcpSettings(store, { backends: [backend] });
    await saveModelSettings(store, { "art-director": "acp:agy:cheap" });
    const ledger = new InMemoryLedger();
    const log = vi.fn();
    const deps = await photoAgentDependencies(store, ledger, "work-1", log);
    expect(deps.agentDeps.models["art-director"]).toBe("acp:agy:cheap");
    expect(deps.agentDeps.acp).toEqual([backend]);
    deps.agentDeps.log?.("prompt agent");
    expect(log).toHaveBeenCalledWith("prompt agent");
    await deps.onAgentResult({ data: { prompt: "p" }, name: "art-director", model: "claude-haiku-5-5", costUsd: 0.02, durationMs: 50 });
    await deps.onAgentResult({ data: { prompt: "p2" }, name: "art-director", model: "acp:agy:cheap", costUsd: 0, durationMs: 30 });
    await deps.onAgentFailure({ costUsd: 0.01, model: "claude-haiku-5-5", message: "agent call failed" });
    await deps.onAgentFailure({ costUsd: 0, model: "acp:agy:cheap", message: "acp failed" });
    await deps.onAgentFailure({ costUsd: 0.001, message: "ACP call failed without usage model" });
    expect(ledger.entries).toEqual([
      expect.objectContaining({ episodeId: "work-1", stage: "prompt", refId: "art-director", providerId: "claude:claude-haiku-5-5", capability: "llm", estimateMicros: 20_000, cacheHit: false, requestHash: "photo:work-1:prompt:1", durationMs: 50 }),
      expect.objectContaining({ episodeId: "work-1", stage: "prompt", refId: "art-director", providerId: "acp:agy:cheap", capability: "llm", estimateMicros: 0, cacheHit: false, requestHash: "photo:work-1:prompt:2", durationMs: 30 }),
      expect.objectContaining({ episodeId: "work-1", stage: "prompt", providerId: "claude:claude-haiku-5-5", capability: "llm", estimateMicros: 10_000, error: expect.any(String), requestHash: "photo:work-1:prompt:3" }),
      expect.objectContaining({ episodeId: "work-1", stage: "prompt", providerId: "acp:agy:cheap", capability: "llm", estimateMicros: 0, error: expect.any(String), requestHash: "photo:work-1:prompt:4" }),
      expect.objectContaining({ providerId: "claude:?", estimateMicros: 1_000, requestHash: "photo:work-1:prompt:5" }),
    ]);
  });

  it("writes one row per paid model of a fallback chain", async () => {
    const ledger = new InMemoryLedger();
    const deps = await photoAgentDependencies(new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-agent-chain-"))), ledger, "work-9", vi.fn());
    const spent = [{ model: "claude-a", costUsd: 0.11 }, { model: "claude-b", costUsd: 0.07 }];
    await deps.onAgentResult({ data: {} as never, name: "x", model: "claude-b", costUsd: 0.18, durationMs: 4, spent } as never);
    await deps.onAgentFailure({ message: "failed", costUsd: 0.18, model: "claude-b", spent } as never);
    expect(ledger.entries.map((e) => [e.providerId, e.estimateMicros])).toEqual([
      ["claude:claude-a", 110_000], ["claude:claude-b", 70_000], ["claude:claude-a", 110_000], ["claude:claude-b", 70_000],
    ]);
  });
});
