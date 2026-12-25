import { agentSpendOf } from "@ys/agents";
import { usd, type Model3dRecipe } from "@ys/core";
import type { CostLedger } from "@ys/media-gateway";
import { loadAgentSettings } from "@ys/pipeline/light";
import type { AssetStore } from "@ys/storage";

interface Model3dAgentResult { name: string; model: string; costUsd: number; durationMs: number; data: Model3dRecipe }
interface Model3dAgentFailure { model?: string; costUsd: number; message: string }

/** 3D model ajanına Modeller/ACP ayarlarını ve ortak LLM maliyet kaydını bağlar. */
export async function model3dAgentDependencies(store: AssetStore, ledger: CostLedger, workId: string, log: (line: string) => void) {
  const settings = await loadAgentSettings(store);
  let call = 0;
  const record = (model: string | undefined, costUsd: number, durationMs: number, error?: string) => ledger.record({
    at: new Date().toISOString(),
    episodeId: workId,
    stage: "plan",
    refId: "model3d-designer",
    providerId: `claude:${model ?? "?"}`,
    capability: "llm",
    estimateMicros: usd(costUsd),
    cacheHit: false,
    requestHash: `model3d:${workId}:plan:${++call}`,
    durationMs,
    ...(error ? { error: error.slice(0, 300) } : {}),
  });
  return {
    agentDeps: { ...settings, log },
    // Yedek zincirinde her model kendi satırına yazılır.
    onAgentResult: async (result: Model3dAgentResult) => {
      for (const s of agentSpendOf(result)) await record(s.model, s.costUsd, result.durationMs);
    },
    onAgentFailure: async (failure: Model3dAgentFailure) => {
      for (const s of agentSpendOf(failure)) await record(s.model, s.costUsd, 0, failure.message);
    },
  };
}
