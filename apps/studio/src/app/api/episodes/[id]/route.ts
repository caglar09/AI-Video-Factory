import { isLocalizedError } from "@ys/core/messages";
import { loadStyleSamples, summarizeEpisode, summaryProgress, summaryStatus } from "@ys/pipeline/light";
import {
  assertValidEpisodeId,
  deleteEpisodeById,
  getEpisodeDetail,
  resolveLiveEpisodeStatus,
} from "@ys/pipeline/service";
import { castCardsOf } from "../../../../lib/cast-cards";
import { panelPayload, responseRevision, selectedPanel } from "../../../../lib/episode-payload";
import { errorResponse, isMissingEpisode, textResponse } from "../../../../lib/api";
import { episodeBusy, estimateContext, forgetJob, getJob, ledgerRevision, ledgerSnapshot, quotaOf, repo, store, workDirOf } from "../../../../lib/server";
import type { EpisodeResponse } from "../../../../lib/types";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    assertValidEpisodeId(id);
  } catch (e) {
    return textResponse(req, (e as { text: Parameters<typeof textResponse>[1] }).text, 400);
  }
  try {
    if (req.headers.get("x-ys-status") === "1") {
      const [summary, costs] = await Promise.all([repo().summary(id), ledgerRevision()]);
      const { status } = await resolveLiveEpisodeStatus({
        id,
        state: summary,
        status: { ...summaryStatus(summary) },
        getJob,
        isBusy: episodeBusy,
      });
      const panel = selectedPanel(req.headers.get("x-ys-panel"), status, Boolean(summary.input.youtube));
      const job = getJob(id) ?? null;
      const revision = responseRevision(summary.revision, costs, job, panel, !summary.done.voice);
      return Response.json({ revision, summary, status, progress: summaryProgress(summary) ?? null }, { headers: { "cache-control": "no-store" } });
    }
    const detail = await getEpisodeDetail(
      { store: store(), repo: repo(), ledgerSnapshot, estimateContext, quotaOf, getJob, isBusy: episodeBusy },
      id,
    );
    const body: EpisodeResponse = {
      sourceRevision: detail.sourceRevision,
      gateDigests: detail.gateDigests,
      outputVersions: detail.outputVersions,
      hasAuditTimeline: detail.hasAuditTimeline,
      state: detail.state,
      library: detail.library,
      job: detail.job,
      status: detail.status,
      spentUsd: detail.spentUsd,
      claudeUsd: detail.claudeUsd,
      estimates: detail.estimates,
      actual: detail.actual,
      progress: detail.progress,
      quota: detail.quota,
    };
    if (req.headers.has("x-ys-panel")) {
      const panel = selectedPanel(req.headers.get("x-ys-panel"), detail.status, Boolean(detail.state.input.youtube));
      body.revision = responseRevision(detail.sourceRevision, detail.costRevision, detail.job, panel, !detail.state.done.voice);
      body.counts = summarizeEpisode(detail.state).counts;
      const { input } = detail.state;
      if (panel === "concept" && input.motionMode !== "vector") body.castCards = await castCardsOf(store(), detail.state.cardCast);
      const pack = detail.state.style?.pack ?? input.stylePack;
      if (panel === "concept" && pack) body.styleSample = (await loadStyleSamples(store()))[pack]?.background;
      return Response.json(panelPayload(body, panel), { headers: { "cache-control": "no-store" } });
    }
    return Response.json(body);
  } catch (e) {
    // Yalnız "bölüm yok" 404'tür; okunamayan defter ya da tahmin hatası "bulunamadı" gibi görünmesin.
    return errorResponse(req, e, isMissingEpisode(e) ? 404 : 500);
  }
}

/**
 * Bölümü siler (yarım kalmış ya da bitmiş): önce render klasörü (video, Short, kareler, render önbelleği), sonra
 * depodaki dosyaları. İş sürerken (Stüdyo işi ya da CLI kilidi) silinmez: çalışan süreç durumu bellekten yeniden yazardı.
 */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    await deleteEpisodeById(
      { store: store(), repo: repo(), workDirOf, forgetJob, isBusy: episodeBusy },
      id,
    );
    return Response.json({ ok: true });
  } catch (e) {
    if (isLocalizedError(e) && e.text.key === "api.badEpisode") return errorResponse(req, e, 400);
    if (isLocalizedError(e) && e.text.key === "api.busy") return errorResponse(req, e, 409);
    if (typeof e === "object" && e !== null && (e as { ysHttpStatus?: unknown }).ysHttpStatus === 404) {
      return errorResponse(req, e, 404);
    }
    return errorResponse(req, e, 500);
  }
}
