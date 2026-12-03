import { listGallery } from "@ys/pipeline/light";
import { errorResponse } from "../../../lib/api";
import { store } from "../../../lib/server";

export async function GET(req: Request) {
  const query = new URL(req.url).searchParams;
  const projectId = query.get("projectId") || undefined;
  try {
    const items = await listGallery(store(), { kind: "photo", projectId });
    return Response.json({ items });
  } catch (e) {
    return errorResponse(req, e);
  }
}
