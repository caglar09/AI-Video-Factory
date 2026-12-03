import { rm } from "node:fs/promises";
import { msg } from "@ys/core/messages";
import { groupCosts, mediaSpentMicros } from "@ys/media-gateway";
import { deleteEpisode, episodeRevision, estimateEpisode, exportIdentity, lineStyleOf, listLibraryCharacters, motionModeOf, progressOf, ProjectRepo, runStatusOf, summarizeEpisode, summaryProgress, summaryStatus, type MotionMode } from "@ys/pipeline/light";
import { panelPayload, responseRevision, selectedPanel } from "../../../../lib/episode-payload";
import { apiError, errorResponse, isMissingEpisode, textResponse } from "../../../../lib/api";
import { episodeBusy, estimateContext, forgetJob, getJob, ledgerRevision, ledgerSnapshot, quotaOf, repo, store, workDirOf } from "../../../../lib/server";
import type { EpisodeResponse, QuotaView } from "../../../../lib/types";

const MODES: MotionMode[] = ["animated", "mixed", "still", "vector"];
const EPISODE_ID = /^[a-z0-9][a-z0-9-]{0,120}$/;

async function liveStatus(id: string, state: { heartbeatAt?: string }, status: EpisodeResponse["status"]) {
  if (getJob(id)?.status === "running") await episodeBusy(id, state, status.status);
  const job = getJob(id) ?? null;
  if (job?.status === "running" && status.status === "stalled" && await episodeBusy(id, state, "stalled")) status.status = "running";
  if (status.status === "stalled" && await episodeBusy(id, state, "stalled")) status.status = "running";
  else if (status.status === "running" && !await episodeBusy(id, state, "running")) status.status = job?.status === "error" ? "error" : "idle";
  return { job, status };
}

async function deleteVideoWorksForEpisode(id: string) {
  const projects = new ProjectRepo(store());
  for (const project of await projects.list()) {
    const linked = (await projects.listWorks(project.id)).filter((work) => work.kind === "video" && work.input.episodeId === id);
    for (const work of linked) await projects.deleteWork(project.id, work.id);
    if (linked.some((work) => work.input.projectCreatedForEpisode === true) && (await projects.listWorks(project.id)).length === 0) {
      await projects.delete(project.id);
    }
  }
}

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!EPISODE_ID.test(id)) return textResponse(req, msg("api.badEpisode"), 400);
  try {
    if (req.headers.get("x-ys-status") === "1") {
      const [summary, costs] = await Promise.all([repo().summary(id), ledgerRevision()]);
      const { status, job } = await liveStatus(id, summary, { ...summaryStatus(summary) });
      const panel = selectedPanel(req.headers.get("x-ys-panel"), status, Boolean(summary.input.youtube));
      const revision = responseRevision(summary.revision, costs, job, panel, !summary.done.voice);
      return Response.json({ revision, summary, status, progress: summaryProgress(summary) ?? null }, { headers: { "cache-control": "no-store" } });
    }
    // Harcama, dökümler ve tüm sağlayıcıların gecikmeleri aynı tek snapshot'tan hesaplanır.
    const [state, costSnapshot] = await Promise.all([repo().load(id), ledgerSnapshot()]);
    const allEntries = costSnapshot.entries;
    const entries = allEntries.filter((e) => e.episodeId === id);
    const estimateCtx = await estimateContext(allEntries);
    const estimates = Object.fromEntries(MODES.map((m) => [m, estimateEpisode(state, estimateCtx, m)])) as EpisodeResponse["estimates"];

    // Ses henüz bitmediyse kullanılacak sağlayıcının kotası yetiyor mu?
    let quota: QuotaView | null = null;
    if (!state.done.voice) {
      const row = estimates[motionModeOf(state.input)].rows.find((r) => r.stage === "voice");
      const providerId = state.voiceProviderId ?? row?.providerId;
      const q = providerId ? await quotaOf(providerId) : undefined;
      if (providerId && q && row) {
        const voiced = new Set(Object.keys(state.voice ?? {}));
        const needed =
          state.script?.scenes.filter((s) => !voiced.has(s.id)).reduce((n, s) => n + s.narration.length, 0) ?? row.quantity;
        quota = { providerId, quota: q, needed };
      }
    }

    const { status, job } = await liveStatus(id, state, runStatusOf(state));
    // Konsept sekmesinde "Kütüphaneden kullan": aynı stil ve çizgi stilindeki onaylı karakterler.
    const library =
      motionModeOf(state.input) === "vector" && state.style && state.cast && !state.approvals?.concept
        ? await listLibraryCharacters(store(), { artStyle: state.style.artStyle, lineStyle: lineStyleOf(state), realism: state.input.realism !== false })
        : [];
    // Timeline gömülü SVG'lerle megabaytlar tutabilir; Studio bunu kullanmaz. Render depodaki tam durumu okur.
    const { timeline: _timeline, ...studioState } = state;
    const body: EpisodeResponse = {
      sourceRevision: episodeRevision(state),
      outputVersions: { main: state.render ? exportIdentity(state.render) : undefined, short: state.short ? exportIdentity(state.short) : undefined },
      state: studioState,
      library,
      job,
      status,
      spentUsd: mediaSpentMicros(entries, id) / 1_000_000,
      claudeUsd: entries.filter((e) => e.capability === "llm" && !e.cacheHit).reduce((n, e) => n + e.estimateMicros, 0) / 1_000_000,
      estimates,
      actual: {
        byStage: groupCosts(entries, (e) => e.stage ?? "—"),
        byProvider: groupCosts(entries, (e) => e.providerId),
      },
      progress: progressOf(state) ?? null,
      quota,
    };
    if (req.headers.has("x-ys-panel")) {
      const panel = selectedPanel(req.headers.get("x-ys-panel"), status, Boolean(state.input.youtube));
      body.revision = responseRevision(body.sourceRevision!, costSnapshot.revision, job, panel, !state.done.voice);
      body.counts = summarizeEpisode(state).counts;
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
  if (!EPISODE_ID.test(id)) return apiError(req, msg("api.badEpisode"));
  let state;
  try {
    state = await repo().load(id);
  } catch (e) {
    if (isMissingEpisode(e)) await deleteVideoWorksForEpisode(id).catch(() => undefined);
    return errorResponse(req, e, 404);
  }
  try {
    if (await episodeBusy(id, state, runStatusOf(state).status)) return apiError(req, msg("api.busy"), 409);
    forgetJob(id);
    await rm(workDirOf(id), { recursive: true, force: true });
    await deleteEpisode(store(), id);
    await deleteVideoWorksForEpisode(id);
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(req, e, 500);
  }
}
