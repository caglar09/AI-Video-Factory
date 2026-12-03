import { Model3dWorkModule, ProjectRepo, runWork } from "@ys/pipeline/light";
import { apiError, errorResponse, readJson, textResponse } from "../../../../../../lib/api";
import { getJob, startJob, store } from "../../../../../../lib/server";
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
  try {
    const body = await readJson<{ action?: unknown }>(req);
    if (body.action !== "approve" && body.action !== "rebuild") return apiError(req, msg("api.badJson"));
    const repo = new ProjectRepo(store());
    const work = await repo.getWork(id, workId);
    if (!work) return textResponse(req, msg("api.notFound"), 404);
    if (work.kind !== "model3d") return apiError(req, msg("api.badJson"));
    if (getJob(workId)?.status === "running") return apiError(req, msg("api.busy"), 409);

    if (body.action === "approve") {
      work.approved = { ...work.approved, preview: work.approved.preview ?? new Date().toISOString() };
      await repo.saveWork(work);
      const updated = await runWork(store(), work, Model3dWorkModule({ store: store() }), { only: "review" });
      return Response.json({ work: updated, job: getJob(workId) ?? null });
    }

    delete work.done.plan;
    delete work.done.build;
    delete work.done.review;
    delete work.approved.preview;
    delete work.waitingFor;
    delete work.lastError;
    delete work.input.model3dRecipe;
    delete work.input.model3dOutput;
    await repo.saveWork(work);
    try {
      const job = startJob(work.id, "job.model3d", ["model3d", "run", id, work.id]);
      return Response.json({ work, job });
    } catch (e) {
      return errorResponse(req, e, 409);
    }
  } catch (e) {
    const notFound = isLocalizedError(e) && e.text.key === "err.work.invalidId";
    return errorResponse(req, e, notFound ? 404 : 400);
  }
}
