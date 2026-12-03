import { CharacterWorkInput, LocalizedError, PhotoWorkInput, isLocalizedError, msg, type WorkKindId } from "@ys/core";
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
    const body = await readJson<{ input?: unknown; workId?: unknown; kind?: unknown; budgetUsd?: unknown }>(req);
    const repo = new ProjectRepo(store());
    const resumeId = typeof body.workId === "string" ? body.workId : undefined;
    const kind: WorkKindId = body.kind === "character" ? "character" : "photo";
    let work = resumeId ? await repo.getWork(id, resumeId) : null;
    if (!resumeId) {
      const input = kind === "character" ? CharacterWorkInput.parse(body.input) : PhotoWorkInput.parse(body.input);
      if (kind === "photo" && input.budgetUsd === undefined) throw new LocalizedError(msg("err.photo.budgetRequired"));
      work = await repo.createWork(id, kind, input);
    }
    if (!work || !(work.kind === "photo" || work.kind === "character")) return apiError(req, msg("err.work.projectMissing", { id }), 404);
    if (resumeId) {
      if (work.kind === "character") CharacterWorkInput.parse(work.input);
      else {
        const budgetUsd = PhotoWorkInput.shape.budgetUsd.parse(body.budgetUsd !== undefined ? body.budgetUsd : work.input.budgetUsd);
        if (budgetUsd === undefined) throw new LocalizedError(msg("err.photo.budgetRequired"));
        if (body.budgetUsd !== undefined) {
          work.input = { ...work.input, budgetUsd };
          await repo.saveWork(work);
        }
      }
    }
    try {
      const job = startJob(work.id, work.kind === "photo" ? "job.photo" : "job.character", [work.kind, "run", id, work.id]);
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
