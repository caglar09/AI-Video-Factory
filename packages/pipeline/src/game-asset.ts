import { spendLimits } from "./cost-approval.ts";
import { gameAssetIdempotencyKey, LocalizedError, msg, parseGameAssetProductionInput } from "@ys/core";
import { BudgetExceededError, CostApprovalRequiredError, hashRequest, NoProviderError, type GenerationRequest, type MediaGateway } from "@ys/media-gateway";
import type { AssetStore } from "@ys/storage";
import { acquireLockForKey } from "./lock.ts";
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
  // Açık seçim öğeye yazılır: harcama onayında durursa onaydan sonra yalnız bunlar sürer.
  if (deps.retryItems) {
    for (const item of state.items) {
      if (deps.retryItems.includes(item.index) && item.status !== "done") item.retry = true;
      else delete item.retry;
    }
    await repo.saveWork(state);
  }
  const unresolved = !deps.retryItems && !state.items.some((item) => item.retry) && state.items.find((item) => item.status === "unknown");
  if (unresolved) throw new LocalizedError(msg("err.gameAsset.unknown", { index: unresolved.index + 1 }));
  const failed = !deps.retryItems && !state.items.some((item) => item.retry) && state.items.find((item) => item.status === "failed");
  if (failed) throw new LocalizedError(msg("err.gameAsset.failed", { index: failed.index + 1 }));
  for (const item of state.items) {
    if (item.status === "done" || (deps.retryItems ? !item.retry : item.status !== "pending" && !item.retry)) continue;
    if (deps.signal?.aborted) throw deps.signal.reason ?? new LocalizedError(msg("err.work.cancelled"));
    const previousStatus = item.status;
    const chosen = item.retry;
    delete item.retry;
    item.status = "submitted";
    await repo.saveWork(state);
    let result;
    try {
      const request = deps.requests[item.index]!;
      // Yeniden çizimde tohum gönderilmez: aynı tohum aynı kusurlu resmi döndürür, ücreti yine alınır.
      result = await deps.gateway.generate(item.redraw ? { ...request, seed: undefined } : request, {
        policy: { tier: "economy", useLocal: true }, episodeId: state.id, stage: "generate", refId: item.idempotencyKey,
        ...limits, fallbackProviderIds: input.fallbackProviderIds, noFallback: true, signal: deps.signal,
        // Yeniden çizimde istem aynıdır: önbellekteki eski resim dönmesin.
        ...(item.redraw ? { noCache: true } : {}),
      });
    } catch (error) {
      // Sağlayıcı çağrılmadı: öğe eski durumuna döner, "sonucu bilinmiyor" sayılmaz.
      if (error instanceof BudgetExceededError || error instanceof CostApprovalRequiredError) item.status = previousStatus;
      else if (error instanceof NoProviderError) item.status = "failed";
      else item.status = "unknown";
      // Seçim yalnız harcama sorusunda saklanır; başka her duruşta düşer, kendiliğinden gönderim olmaz.
      if (error instanceof CostApprovalRequiredError) item.retry = chosen;
      else for (const other of state.items) delete other.retry;
      await repo.saveWork(state);
      throw error;
    }
    item.paidImageCostMicroUsd += result.costMicros;
    // Galeri kaydı yalnız bu çizimin tutarını taşır; öğe ve iş toplamları birikir.
    item.drawCostMicroUsd = result.costMicros;
    if (result.priceKnown === false) item.drawPriceUnknown = true;
    else delete item.drawPriceUnknown;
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
    if (item.outputKey) delete item.redraw;
    await repo.saveWork(state);
    if (!item.outputKey) throw new LocalizedError(msg("err.photo.noOutput"));
  }
  if (state.items.some((item) => item.status !== "done" && item.status !== "review")) throw new LocalizedError(msg("err.gameAsset.incomplete"));
}

/**
 * İncelemede "Yeniden çiz": inceleme bekleyen işi seçilen öğeler için üretime geri açar. Eski resimler yenisi gelene kadar
 * durur; öteki öğeler ve ödemeleri değişmez. İş inceleme beklemiyorsa (üretim yarıda kaldıysa) hiçbir şey yapmaz.
 */
export async function reopenGameAssetItems(store: AssetStore, projectId: string, workId: string, indices: readonly number[]): Promise<boolean> {
  const release = await acquireLockForKey(store, `${projectId}/${workId}`, `projects/${projectId}/works/${workId}/lock`);
  try {
    const repo = new ProjectRepo(store);
    const work = await repo.getWork(projectId, workId);
    if (!work || work.kind !== "game-asset" || work.waitingFor !== "review" || !indices.length) return false;
    for (const item of work.items ?? []) {
      if (!indices.includes(item.index)) continue;
      item.status = "pending";
      item.redraw = true;
      delete item.excluded;
    }
    for (const stage of ["generate", "transparency", "review", "atlas", "export"]) delete work.done[stage];
    delete work.approved.review;
    delete work.waitingFor;
    delete work.lastError;
    delete work.input.atlasId;
    delete work.input.atlasManifestKey;
    delete work.input.atlasSheetKey;
    delete work.input.atlasPreviewKey;
    await repo.saveWork(work);
    return true;
  } finally {
    await release();
  }
}
