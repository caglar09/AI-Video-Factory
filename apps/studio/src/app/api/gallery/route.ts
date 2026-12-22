import { isLocalizedError } from "@ys/core";
import { queryStudioGallery } from "@ys/pipeline/service";
import { errorResponse } from "../../../lib/api";
import { store } from "../../../lib/server";

export async function GET(req: Request) {
  const query = new URL(req.url).searchParams;
  try {
    const page = await queryStudioGallery(store(), {
      projectId: query.get("projectId") || undefined,
      project: query.get("project") || undefined,
      work: query.get("work") || undefined,
      sort: query.get("sort") || undefined,
      kind: query.get("kind") || "all",
      characterId: query.get("characterId") || undefined,
      stylePack: query.get("stylePack") || undefined,
      status: query.get("status") || undefined,
      q: query.get("q") || undefined,
      from: query.get("from") || undefined,
      to: query.get("to") || undefined,
      offset: Number(query.get("offset")) || 0,
      limit: Number(query.get("limit")) || 24,
    });
    return Response.json(page);
  } catch (e) {
    const explicit = typeof (e as { ysHttpStatus?: unknown })?.ysHttpStatus === "number"
      ? (e as { ysHttpStatus: number }).ysHttpStatus
      : undefined;
    const notFound = isLocalizedError(e) && e.text.key === "err.work.invalidId";
    return errorResponse(req, e, notFound ? 404 : explicit ?? 500);
  }
}
