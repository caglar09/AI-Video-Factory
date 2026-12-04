import { queryGallery, ProjectRepo } from "@ys/pipeline/light";
import { isLocalizedError, msg } from "@ys/core";
import { apiError, errorResponse } from "../../../lib/api";
import { store } from "../../../lib/server";

const KINDS = ["all", "photo", "character", "game-asset", "model3d", "video"] as const;
type GalleryKind = (typeof KINDS)[number];

export async function GET(req: Request) {
  const query = new URL(req.url).searchParams;
  const projectId = query.get("projectId") || undefined;
  const kind = (query.get("kind") || "all") as GalleryKind;
  const limit = Math.min(100, Math.max(1, Number(query.get("limit")) || 24));
  const offset = Math.max(0, Number(query.get("offset")) || 0);
  if (!KINDS.includes(kind)) return apiError(req, msg("err.work.unknownKind", { kind }), 400);
  try {
    if (projectId && !(await new ProjectRepo(store()).get(projectId))) return apiError(req, msg("err.work.projectMissing", { id: projectId }), 404);
    const page = await queryGallery(store(), {
      kinds: kind === "all" ? ["photo", "character", "game-asset", "model3d", "video"] : undefined,
      kind: kind === "all" ? undefined : kind,
      projectId,
      characterId: query.get("characterId") || undefined,
      stylePack: query.get("stylePack") || undefined,
      status: query.get("status") === "completed" ? "completed" : undefined,
      q: query.get("q") || undefined,
      from: query.get("from") || undefined,
      to: query.get("to") || undefined,
      offset,
      limit,
    });
    return Response.json({ ...page, nextOffset: offset + page.items.length < page.total ? offset + page.items.length : null });
  } catch (e) {
    const notFound = isLocalizedError(e) && e.text.key === "err.work.invalidId";
    return errorResponse(req, e, notFound ? 404 : 500);
  }
}
