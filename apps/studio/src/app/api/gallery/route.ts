import { listGallery } from "@ys/pipeline/light";
import { ProjectRepo } from "@ys/pipeline/light";
import { isLocalizedError, msg } from "@ys/core";
import { apiError, errorResponse } from "../../../lib/api";
import { store } from "../../../lib/server";

export async function GET(req: Request) {
  const query = new URL(req.url).searchParams;
  const projectId = query.get("projectId") || undefined;
  try {
    if (projectId && !(await new ProjectRepo(store()).get(projectId))) return apiError(req, msg("err.work.projectMissing", { id: projectId }), 404);
    const [photos, gameAssets] = await Promise.all([
      listGallery(store(), { kind: "photo", projectId }),
      listGallery(store(), { kind: "game-asset", projectId }),
    ]);
    const items = [...photos, ...gameAssets].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return Response.json({ items });
  } catch (e) {
    const notFound = isLocalizedError(e) && e.text.key === "err.work.invalidId";
    return errorResponse(req, e, notFound ? 404 : 500);
  }
}
