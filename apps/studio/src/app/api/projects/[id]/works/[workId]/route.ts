import { isLocalizedError, msg } from "@ys/core";
import { getProjectWorkDetail, handleProjectWorkAction } from "@ys/pipeline/service";
import { errorResponse, readJson, textResponse } from "../../../../../../lib/api";
import { getJob, repo, startJob, store } from "../../../../../../lib/server";

export async function GET(req: Request, ctx: { params: Promise<{ id: string; workId: string }> }) {
  const { id, workId } = await ctx.params;
  try {
    const detail = await getProjectWorkDetail(
      { store: store(), episodeRepo: repo(), getJob },
      id,
      workId,
    );
    if (!detail) return textResponse(req, msg("api.notFound"), 404);
    return Response.json(detail);
  } catch (e) {
    const notFound = isLocalizedError(e) && e.text.key === "err.work.invalidId";
    return errorResponse(req, e, notFound ? 404 : 500);
  }
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string; workId: string }> }) {
  const { id, workId } = await ctx.params;
  try {
    const body = await readJson<{ approve?: unknown; action?: unknown }>(req);
    const result = await handleProjectWorkAction(
      { store: store(), getJob, startJob },
      id,
      workId,
      body,
    );
    return Response.json(result);
  } catch (e) {
    const explicit = typeof (e as { ysHttpStatus?: unknown })?.ysHttpStatus === "number"
      ? (e as { ysHttpStatus: number }).ysHttpStatus
      : undefined;
    const notFound = isLocalizedError(e) && e.text.key === "err.work.invalidId";
    const busy = isLocalizedError(e) && e.text.key === "err.lock.busy";
    return errorResponse(req, e, notFound ? 404 : busy ? 409 : explicit ?? (isLocalizedError(e) ? 400 : 500));
  }
}
