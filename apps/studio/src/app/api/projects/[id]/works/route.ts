import { PhotoWorkInput, isLocalizedError, msg } from "@ys/core";
import { ProjectRepo } from "@ys/pipeline/light";
import { apiError, errorResponse, readJson } from "../../../../../lib/api";
import { startJob, store } from "../../../../../lib/server";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    const repo = new ProjectRepo(store());
    if (!(await repo.get(id))) return apiError(_req, msg("err.work.projectMissing", { id }), 404);
    return Response.json({ works: await repo.listWorks(id) });
  } catch (e) {
    const notFound = isLocalizedError(e) && e.text.key === "err.work.invalidId";
    return errorResponse(_req, e, notFound ? 404 : 500);
  }
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    const body = await readJson<{ input?: unknown; workId?: unknown }>(req);
    const repo = new ProjectRepo(store());
    const resumeId = typeof body.workId === "string" ? body.workId : undefined;
    const work = resumeId ? await repo.getWork(id, resumeId) : await repo.createWork(id, "photo", PhotoWorkInput.parse(body.input));
    if (!work || work.kind !== "photo") return apiError(req, msg("err.work.projectMissing", { id }), 404);
    try {
      const job = startJob(work.id, "job.photo", ["photo", "run", id, work.id]);
      return Response.json({ work, job }, { status: resumeId ? 200 : 201 });
    } catch (e) {
      if (!resumeId) await repo.deleteWork(id, work.id);
      return errorResponse(req, e, 409);
    }
  } catch (e) {
    const missingProject = isLocalizedError(e) && (e.text.key === "err.work.projectMissing" || e.text.key === "err.work.invalidId");
    return errorResponse(req, e, missingProject ? 404 : 400);
  }
}
