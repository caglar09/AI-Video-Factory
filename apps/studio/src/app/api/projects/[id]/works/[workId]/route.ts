import { isLocalizedError, msg } from "@ys/core";
import { ProjectRepo } from "@ys/pipeline/light";
import { deleteWorkById, getProjectWorkDetail, handleProjectWorkAction } from "@ys/pipeline/service";
import { errorResponse, readJson, textResponse } from "../../../../../../lib/api";
import { episodeBusy, forgetJob, getJob, repo, startJob, store, workDirOf } from "../../../../../../lib/server";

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
    const body = await readJson<{ approve?: unknown; action?: unknown; [field: string]: unknown }>(req);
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

/** İş kaydını (video işinde bağlı bölümü de) siler; çalışan iş silinmez (409). Galerideki çıktılar kalır. */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string; workId: string }> }) {
  const { id, workId } = await ctx.params;
  try {
    await deleteWorkById({ store: store(), repo: repo(), workDirOf, forgetJob, isBusy: episodeBusy, getJob }, id, workId);
    // Otomatik proje son işiyle birlikte gitmiş olabilir; istemci proje sayfasına değil listeye gitsin.
    const projectGone = !(await new ProjectRepo(store()).get(id).catch(() => null));
    return Response.json({ ok: true, projectGone });
  } catch (e) {
    const busy = isLocalizedError(e) && e.text.key === "api.busy";
    const invalid = isLocalizedError(e) && (e.text.key === "err.work.invalidId" || e.text.key === "api.badEpisode");
    const missing = (e as { ysHttpStatus?: unknown })?.ysHttpStatus === 404;
    return errorResponse(req, e, busy ? 409 : missing ? 404 : invalid ? 400 : 500);
  }
}
