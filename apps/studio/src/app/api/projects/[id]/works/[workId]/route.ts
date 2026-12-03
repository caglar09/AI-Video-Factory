import { ProjectRepo } from "@ys/pipeline/light";
import { acquireLockForKey } from "@ys/pipeline/light";
import { apiError, errorResponse, readJson, textResponse } from "../../../../../../lib/api";
import { getJob, store } from "../../../../../../lib/server";
import { isLocalizedError, msg } from "@ys/core";

export async function GET(req: Request, ctx: { params: Promise<{ id: string; workId: string }> }) {
  const { id, workId } = await ctx.params;
  try {
    const work = await new ProjectRepo(store()).getWork(id, workId);
    if (!work) return textResponse(req, msg("api.notFound"), 404);
    return Response.json({ work, job: getJob(workId) ?? null });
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
    const body = await readJson<{ approve?: unknown }>(req);
    const repo = new ProjectRepo(storage);
    const current = await repo.getWork(id, workId);
    if (!current || current.kind !== "game-asset") return apiError(req, msg("api.notFound"), 404);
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
