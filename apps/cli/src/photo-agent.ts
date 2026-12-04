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
    onAgentResult: (result: PhotoAgentResult) => record(result.model, result.costUsd, result.durationMs),
    onAgentFailure: (failure: PhotoAgentFailure) => record(failure.model, failure.costUsd, 0, failure.message),
  };
}
