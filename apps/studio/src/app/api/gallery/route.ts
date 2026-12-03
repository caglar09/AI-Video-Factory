import { listGallery } from "@ys/pipeline/light";
import { ProjectRepo } from "@ys/pipeline/light";
import { isLocalizedError, msg } from "@ys/core";
import { apiError, errorResponse } from "../../../lib/api";
import { store } from "../../../lib/server";

export async function GET(req: Request) {
  const query = new URL(req.url).searchParams;
  const projectId = query.get("projectId") || undefined;
  const kind = query.get("kind") || "all";
  if (!(["all", "photo", "character", "game-asset"] as const).includes(kind as "all" | "photo" | "character" | "game-asset")) return apiError(req, msg("err.work.unknownKind", { kind }), 400);
  try {
    if (projectId && !(await new ProjectRepo(store()).get(projectId))) return apiError(req, msg("err.work.projectMissing", { id: projectId }), 404);
    const kinds = kind === "all" ? ["photo", "character", "game-asset"] as const : [kind as "photo" | "character" | "game-asset"];
    const groups = await Promise.all(kinds.map((itemKind) => listGallery(store(), { kind: itemKind, projectId })));
    const items = groups.flat().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return Response.json({ items });
  } catch (e) {
    const notFound = isLocalizedError(e) && e.text.key === "err.work.invalidId";
    return errorResponse(req, e, notFound ? 404 : 500);
  }
}
