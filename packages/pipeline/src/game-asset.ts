import { spendLimits } from "./cost-approval.ts";
import { gameAssetIdempotencyKey, LocalizedError, msg, parseGameAssetProductionInput } from "@ys/core";
import { BudgetExceededError, CostApprovalRequiredError, hashRequest, NoProviderError, type GenerationRequest, type MediaGateway } from "@ys/media-gateway";
import type { AssetStore } from "@ys/storage";
import { ProjectRepo, type WorkState } from "./works.ts";

export async function runGameAssetItems(state: WorkState, deps: {
  store: AssetStore;
  gateway: Pick<MediaGateway, "generate">;
  requests: GenerationRequest[];
  retryItems?: number[];
  signal?: AbortSignal;
}): Promise<void> {
  const input = parseGameAssetProductionInput(state.input);
  const limits = spendLimits(input.maxCostMicroUsd === undefined ? undefined : input.maxCostMicroUsd / 1_000_000, input.costApproval);
  const repo = new ProjectRepo(deps.store);
  const keys = deps.requests.map((request, index) => gameAssetIdempotencyKey(state.id, index, hashRequest(request)));
  if (keys.length !== input.count || deps.requests.some((request) => request.capability !== "t2i" && request.capability !== "i2i_multiref")) throw new LocalizedError(msg("err.gameAsset.changed"));
  state.items ??= keys.map((idempotencyKey, index) => ({ index, idempotencyKey, status: "pending", paidImageCostMicroUsd: 0 }));
  if (state.items.length !== keys.length || state.items.some((item, index) => item.index !== index || item.idempotencyKey !== keys[index])) throw new LocalizedError(msg("err.gameAsset.changed"));
  for (const item of state.items) {
    if (item.status === "submitted") item.status = "unknown";
  }
  await repo.saveWork(state);
  const unresolved = !deps.retryItems && state.items.find((item) => item.status === "unknown");
  if (unresolved) throw new LocalizedError(msg("err.gameAsset.unknown", { index: unresolved.index + 1 }));
  const failed = !deps.retryItems && state.items.find((item) => item.status === "failed");
  if (failed) throw new LocalizedError(msg("err.gameAsset.failed", { index: failed.index + 1 }));
  for (const item of state.items) {
    if (item.status === "done" || (deps.retryItems ? !deps.retryItems.includes(item.index) : item.status !== "pending")) continue;
    if (deps.signal?.aborted) throw deps.signal.reason ?? new LocalizedError(msg("err.work.cancelled"));
    const previousStatus = item.status;
    item.status = "submitted";
    await repo.saveWork(state);
    let result;
    try {
      result = await deps.gateway.generate(deps.requests[item.index]!, {
        policy: { tier: "economy", useLocal: true }, episodeId: state.id, stage: "generate", refId: item.idempotencyKey,
        ...limits, fallbackProviderIds: input.fallbackProviderIds, noFallback: true, signal: deps.signal,
      });
    } catch (error) {
      // Sağlayıcı çağrılmadı: öğe eski durumuna döner, "sonucu bilinmiyor" sayılmaz.
      if (error instanceof BudgetExceededError || error instanceof CostApprovalRequiredError) item.status = previousStatus;
      else if (error instanceof NoProviderError) item.status = "failed";
      else item.status = "unknown";
      await repo.saveWork(state);
      throw error;
    }
    item.paidImageCostMicroUsd += result.costMicros;
    if (result.priceKnown === false) item.priceKnown = state.priceKnown = false;
    state.paidImageCostMicroUsd = (state.paidImageCostMicroUsd ?? 0) + result.costMicros;
    const outputKey = result.files[0]?.key;
    if (item.outputKey !== outputKey) {
      delete item.transparencyKey;
      delete item.transparencyStatus;
      delete item.transparencyIssues;
      delete item.userAccepted;
    }
    item.outputKey = outputKey;
    item.outputMimeType = result.files[0]?.mimeType;
    item.providerId = result.providerId;
    item.status = item.outputKey ? "done" : "failed";
    await repo.saveWork(state);
    if (!item.outputKey) throw new LocalizedError(msg("err.photo.noOutput"));
  }
  if (state.items.some((item) => item.status !== "done" && item.status !== "review")) throw new LocalizedError(msg("err.gameAsset.incomplete"));
}
