import { VideoWorkInput } from "@ys/core/video-presets";
import {
  ACTIVITY_LIMIT,
  liveLock,
  liveLockForKey,
  Model3dWorkModule,
  ProjectRepo,
  acquireLockForKey,
  runWork,
  summarizeEpisode,
  workStatus,
  type EpisodeState,
} from "@ys/pipeline/light";
import { isValidGlb } from "@ys/pipeline/model3d-glb";
import { apiError, errorResponse, isMissingEpisode, readJson, textResponse } from "../../../../../../lib/api";
import { getJob, repo, startJob, store } from "../../../../../../lib/server";
import { Model3dBuildOutput, isLocalizedError, msg } from "@ys/core";

export async function GET(req: Request, ctx: { params: Promise<{ id: string; workId: string }> }) {
  const { id, workId } = await ctx.params;
  try {
    const storage = store();
    const work = await new ProjectRepo(storage).getWork(id, workId);
    if (!work) return textResponse(req, msg("api.notFound"), 404);
    const job = getJob(workId) ?? null;
    const locked = Boolean(await liveLockForKey(storage, `${id}/${workId}`, `projects/${id}/works/${workId}/lock`).catch(() => false));
    if (work.kind === "video") {
      const parsed = VideoWorkInput.safeParse(work.input);
      if (parsed.success) {
        const episodeId = parsed.data.episodeId;
        let episode: EpisodeState | null = null;
        try { episode = await repo().load(episodeId); }
        catch (err) { if (!isMissingEpisode(err)) throw err; }
        const episodeJob = getJob(episodeId) ?? job;
        const episodeLocked = Boolean(await liveLock(storage, episodeId).catch(() => false));
        const status = workStatus(work, {
          jobStatus: episodeJob?.status === "running" ? "running" : undefined,
          locked: locked || episodeLocked,
          ...(episode ? { episode: summarizeEpisode(episode) } : {}),
        });
        const activity = episode && Array.isArray(episode.activity) ? episode.activity.slice(-ACTIVITY_LIMIT) : [];
        return Response.json({ work, job: episodeJob, status, activity, episodeMissing: !episode });
      }
    }
    const status = workStatus(work, { jobStatus: job?.status === "running" ? "running" : undefined, locked });
    return Response.json({ work, job, status });
  } catch (e) {
    const notFound = isLocalizedError(e) && e.text.key === "err.work.invalidId";
    return errorResponse(req, e, notFound ? 404 : 500);
  }
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string; workId: string }> }) {
  const { id, workId } = await ctx.params;
  const storage = store();
  let release: (() => Promise<void>) | undefined;
  try {
    const body = await readJson<{ approve?: unknown; action?: unknown }>(req);
    const repo = new ProjectRepo(storage);
    const current = await repo.getWork(id, workId);
    if (!current) return apiError(req, msg("api.notFound"), 404);

    if (body.action !== undefined && current.kind !== "model3d") {
      return apiError(req, msg("err.work.unsupportedActionKind", { kind: current.kind }), 400);
    }

    if (current.kind === "model3d") {
      if (body.action !== "approve" && body.action !== "rebuild") {
        return apiError(req, msg("err.model3d.unknownAction", { action: String(body.action ?? "") }), 400);
      }
      if (getJob(workId)?.status === "running") return apiError(req, msg("api.busy"), 409);

      if (body.action === "approve") {
        // GLB çıktısı ve geçerliliği onay kaydedilmeden önce doğrulanır; review hata verirse onay geri alınır.
        const output = Model3dBuildOutput.safeParse(current.input.model3dOutput);
        const glbBytes = output.success ? await storage.get(output.data.fileKey) : null;
        if (!glbBytes) return apiError(req, msg("err.model3d.outputMissing"), 400);
        if (!isValidGlb(glbBytes)) return apiError(req, msg("err.model3d.outputInvalid"), 400);

        const previousApproval = current.approved.preview;
        current.approved = { ...current.approved, preview: previousApproval ?? new Date().toISOString() };
        await repo.saveWork(current);
        try {
          const updated = await runWork(storage, current, Model3dWorkModule({ store: storage }), { only: "review" });
          return Response.json({ work: updated, job: getJob(workId) ?? null });
        } catch (error) {
          current.approved = { ...current.approved };
          if (previousApproval === undefined) delete current.approved.preview;
          else current.approved.preview = previousApproval;
          await repo.saveWork(current);
          throw error;
        }
      }

      delete current.done.plan;
      delete current.done.build;
      delete current.done.review;
      delete current.approved.preview;
      delete current.waitingFor;
      delete current.lastError;
      delete current.input.model3dRecipe;
      delete current.input.model3dOutput;
      await repo.saveWork(current);
      try {
        const job = await startJob(current.id, "job.model3d", ["model3d", "run", id, current.id]);
        return Response.json({ work: current, job });
      } catch (e) {
        return errorResponse(req, e, 409);
      }
    }

    if (current.kind !== "game-asset") return apiError(req, msg("api.notFound"), 404);
    if (body.approve !== "review") return apiError(req, msg("err.work.unknownStage", { stage: String(body.approve) }));
    if (getJob(workId)?.status === "running") return apiError(req, msg("api.busy"), 409);
    release = await acquireLockForKey(storage, `${id}/${workId}`, `projects/${id}/works/${workId}/lock`);
    const work = await repo.getWork(id, workId);
    if (!work || work.kind !== "game-asset") return apiError(req, msg("api.notFound"), 404);
    if (work.waitingFor !== "review") return apiError(req, msg("err.gameAsset.notWaiting"), 409);
    work.approved.review = new Date().toISOString();
    delete work.waitingFor;
    await repo.saveWork(work);
    return Response.json({ work });
  } catch (e) {
    const notFound = isLocalizedError(e) && e.text.key === "err.work.invalidId";
    const busy = isLocalizedError(e) && e.text.key === "err.lock.busy";
    return errorResponse(req, e, notFound ? 404 : busy ? 409 : isLocalizedError(e) ? 400 : 500);
  } finally {
    await release?.();
  }
}
