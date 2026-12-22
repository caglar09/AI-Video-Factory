import { isLocalizedError } from "@ys/core";
import { updateLinks, type LinkRequest } from "@ys/pipeline/light";
import { errorResponse, readJson } from "../../../lib/api";
import { store } from "../../../lib/server";

/** İş, çıktı ve karakterleri projelere bağlar ya da projeden çıkarır; hiçbir dosya silinmez. */
export async function POST(req: Request) {
  try {
    const body = await readJson<LinkRequest>(req);
    return Response.json({ ok: true, projects: await updateLinks(store(), body) });
  } catch (e) {
    const status = (e as { ysHttpStatus?: unknown })?.ysHttpStatus;
    return errorResponse(req, e, typeof status === "number" ? status : isLocalizedError(e) ? 400 : 500);
  }
}
