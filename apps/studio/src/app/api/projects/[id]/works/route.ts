import { PhotoWorkInput, msg } from "@ys/core";
import { ProjectRepo } from "@ys/pipeline/light";
import { apiError, errorResponse, readJson } from "../../../../../lib/api";
import { startJob, store } from "../../../../../lib/server";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    return Response.json({ works: await new ProjectRepo(store()).listWorks(id) });
  } catch (e) {
    return errorResponse(_req, e);
  }
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    const body = await readJson<{ input?: unknown }>(req);
    const parsed = PhotoWorkInput.safeParse(body.input);
    if (!parsed.success) return apiError(req, msg("api.photo.invalid"));
    const repo = new ProjectRepo(store());
    const work = await repo.createWork(id, "photo", parsed.data);
    const job = startJob(work.id, "job.photo", ["photo", "run", id, work.id]);
    return Response.json({ work, job }, { status: 201 });
  } catch (e) {
    return errorResponse(req, e);
  }
}
