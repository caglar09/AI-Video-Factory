import { listGallery, ProjectRepo } from "@ys/pipeline/light";
import { isLocalizedError, msg } from "@ys/core";
import { apiError, errorResponse } from "../../../lib/api";
import { store } from "../../../lib/server";

const KINDS = ["all", "photo", "character", "game-asset", "model3d", "video"] as const;
type GalleryKind = (typeof KINDS)[number];
const ALL_KINDS = ["photo", "character", "game-asset", "model3d", "video"] as const;

export async function GET(req: Request) {
  const query = new URL(req.url).searchParams;
  const projectId = query.get("projectId") || undefined;
  const kind = (query.get("kind") || "all") as GalleryKind;
  const limit = query.has("limit") ? Math.min(100, Math.max(1, Number(query.get("limit")) || 24)) : Number.MAX_SAFE_INTEGER;
  const offset = Math.max(0, Number(query.get("offset")) || 0);
  if (!KINDS.includes(kind)) return apiError(req, msg("err.work.unknownKind", { kind }), 400);
  try {
    if (projectId && !(await new ProjectRepo(store()).get(projectId))) return apiError(req, msg("err.work.projectMissing", { id: projectId }), 404);
    const items = await listGallery(store(), {
      kinds: kind === "all" ? ALL_KINDS : undefined,
      kind: kind === "all" ? undefined : kind,
      projectId,
      characterId: query.get("characterId") || undefined,
      stylePack: query.get("stylePack") || undefined,
      q: query.get("q") || undefined,
      from: query.get("from") || undefined,
      to: query.get("to") || undefined,
    });
    return Response.json({ items: items.slice(offset, offset + limit), total: items.length, nextOffset: offset + limit < items.length ? offset + limit : null });
  } catch (e) {
    const notFound = isLocalizedError(e) && e.text.key === "err.work.invalidId";
    return errorResponse(req, e, notFound ? 404 : 500);
  }
}
