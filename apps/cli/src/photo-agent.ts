import { agentSpendOf } from "@ys/agents";
import { usd } from "@ys/core";
import type { CostLedger } from "@ys/media-gateway";
import { loadAgentSettings } from "@ys/pipeline/light";
import type { AssetStore } from "@ys/storage";

interface PhotoAgentResult { name: string; model: string; costUsd: number; durationMs: number; data: { prompt: string } }
interface PhotoAgentFailure { model?: string; costUsd: number; message: string }

/** Fotoğraf istem ajanına Modeller/ACP ayarlarını ve ortak LLM maliyet kaydını bağlar. */
export async function photoAgentDependencies(store: AssetStore, ledger: CostLedger, workId: string, log: (line: string) => void) {
  const settings = await loadAgentSettings(store);
  let call = 0;
  const record = (model: string | undefined, costUsd: number, durationMs: number, error?: string) => ledger.record({
    at: new Date().toISOString(),
    episodeId: workId,
    stage: "prompt",
    refId: "art-director",
    providerId: model?.startsWith("acp:") ? model : `claude:${model ?? "?"}`,
    capability: "llm",
    estimateMicros: usd(costUsd),
    cacheHit: false,
    requestHash: `photo:${workId}:prompt:${++call}`,
    durationMs,
    ...(error ? { error: error.slice(0, 300) } : {}),
  });
  return {
    agentDeps: { ...settings, log },
    // Yedek zincirinde her model kendi satırına yazılır.
    onAgentResult: async (result: PhotoAgentResult) => {
      for (const s of agentSpendOf(result)) await record(s.model, s.costUsd, result.durationMs);
    },
    onAgentFailure: async (failure: PhotoAgentFailure) => {
      for (const s of agentSpendOf(failure)) await record(s.model, s.costUsd, 0, failure.message);
    },
  };
}
