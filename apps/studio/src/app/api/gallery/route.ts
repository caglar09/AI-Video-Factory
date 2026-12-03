import { listGallery, ProjectRepo } from "@ys/pipeline/light";
import { WORK_KINDS, isLocalizedError, msg, type WorkKindId } from "@ys/core";
import { apiError, errorResponse } from "../../../lib/api";
import { store } from "../../../lib/server";

export async function GET(req: Request) {
  const query = new URL(req.url).searchParams;
  const projectId = query.get("projectId") || undefined;
  const rawKind = query.get("kind");
  const kind = rawKind ? (WORK_KINDS.includes(rawKind as WorkKindId) ? (rawKind as WorkKindId) : null) : "photo";
  if (!kind) return apiError(req, msg("err.work.unknownKind", { kind: rawKind! }), 400);
  try {
    if (projectId && !(await new ProjectRepo(store()).get(projectId))) return apiError(req, msg("err.work.projectMissing", { id: projectId }), 404);
    const items = await listGallery(store(), { kind, projectId });
    return Response.json({ items });
  } catch (e) {
    const notFound = isLocalizedError(e) && e.text.key === "err.work.invalidId";
    return errorResponse(req, e, notFound ? 404 : 500);
  }
}
