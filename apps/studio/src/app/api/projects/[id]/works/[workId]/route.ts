import { ProjectRepo } from "@ys/pipeline/light";
import { errorResponse, textResponse } from "../../../../../../lib/api";
import { getJob, store } from "../../../../../../lib/server";
import { msg } from "@ys/core";

export async function GET(req: Request, ctx: { params: Promise<{ id: string; workId: string }> }) {
  const { id, workId } = await ctx.params;
  try {
    const work = await new ProjectRepo(store()).getWork(id, workId);
    if (!work) return textResponse(req, msg("api.notFound"), 404);
    return Response.json({ work, job: getJob(workId) ?? null });
  } catch (e) {
    return errorResponse(req, e);
  }
}
