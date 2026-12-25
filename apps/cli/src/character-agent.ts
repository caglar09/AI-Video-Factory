import { agentSpendOf } from "@ys/agents";
import { usd } from "@ys/core";
import type { CostLedger } from "@ys/media-gateway";
import { loadAgentSettings, type CharacterWorkDependencies } from "@ys/pipeline/light";
import type { AssetStore } from "@ys/storage";

/** Karakter kalite ajanlarının ayarlarını ve LLM ledger kayıtlarını bağlar. */
export async function characterAgentDependencies(store: AssetStore, ledger: CostLedger, workId: string, log: (line: string) => void): Promise<Pick<CharacterWorkDependencies, "agentDeps" | "onAgentResult" | "onAgentFailure">> {
  const settings = await loadAgentSettings(store);
  let call = 0;
  const record = (name: string, model: string | undefined, costUsd: number, durationMs: number, error?: string) => ledger.record({
    at: new Date().toISOString(), episodeId: workId, stage: "review", refId: name,
    providerId: `claude:${model ?? "?"}`, capability: "llm", estimateMicros: usd(costUsd), cacheHit: false,
    requestHash: `character:${workId}:review:${++call}`, durationMs, ...(error ? { error: error.slice(0, 300) } : {}),
  });
  return {
    agentDeps: { ...settings, log },
    // Yedek zincirinde her model kendi satırına yazılır.
    onAgentResult: async (result) => {
      for (const s of agentSpendOf(result)) await record(s.agent ?? result.name, s.model, s.costUsd, result.durationMs);
    },
    onAgentFailure: async (error) => {
      for (const s of agentSpendOf(error)) await record(s.agent ?? error.agent ?? error.name ?? "asset-gate", s.model, s.costUsd, 0, error.message);
    },
  };
}
