import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { usd } from "@ys/core";
import { InMemoryLedger } from "@ys/media-gateway";
import { FsAssetStore } from "@ys/storage";
import { characterAgentDependencies } from "../src/character-agent.ts";

describe("character agent ledger", () => {
  it("records successful and failed gate calls as LLM spend outside the media cap", async () => {
    const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-character-agent-")));
    const ledger = new InMemoryLedger();
    const log = vi.fn();
    const deps = await characterAgentDependencies(store, ledger, "work-1", log);
    await deps.onAgentResult!({ name: "asset-guess", model: "fake", costUsd: 0.02, durationMs: 7 });
    await deps.onAgentFailure!({ message: "failed", costUsd: 0.03, model: "fake", name: "asset-gate" });
    await deps.onAgentFailure!({ message: "agent failed", costUsd: 0.01, model: "fake", agent: "asset-guess" });
    await deps.onAgentResult!({ name: "asset-gate", model: undefined, costUsd: 0, durationMs: 0 } as never);
    await deps.onAgentFailure!({ message: "unknown agent", costUsd: 0, model: undefined });
    expect(await ledger.spent("work-1")).toBe(0);
    expect(await ledger.list("work-1")).toMatchObject([
      { stage: "review", refId: "asset-guess", capability: "llm", estimateMicros: usd(0.02) },
      { stage: "review", refId: "asset-gate", capability: "llm", estimateMicros: usd(0.03), error: "failed" },
      { stage: "review", refId: "asset-guess", capability: "llm", estimateMicros: usd(0.01), error: "agent failed" },
      { stage: "review", refId: "asset-gate", capability: "llm", estimateMicros: 0 },
      { stage: "review", refId: "asset-gate", capability: "llm", estimateMicros: 0, error: "unknown agent" },
    ]);
    expect(log).not.toHaveBeenCalled();
  });
});
