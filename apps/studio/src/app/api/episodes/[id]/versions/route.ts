import { msg } from "@ys/core/messages";
import { listVersions } from "@ys/pipeline/service";
import { exportIdentity } from "@ys/pipeline/light";
import { errorResponse, isMissingEpisode, textResponse } from "../../../../../lib/api";
import { repo, store } from "../../../../../lib/server";

/**
 * Bölümün sürümleri, hazır sesleri ve üretilen videoları (üç sekmeli ekran bunu okur). Yalnız okur; geçiş, dönüş ve
 * sabitleme bölüm eylemleridir (`action` ucu).
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!/^[a-z0-9][a-z0-9-]{0,120}$/.test(id)) return textResponse(req, msg("api.badEpisode"), 400);
  try {
    const view = await listVersions(store(), await repo().load(id));
    return Response.json({ ...view, renders: view.renders.map(({ path, ...render }) => ({ ...render, id: exportIdentity({ ...render, path }) })) }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return errorResponse(req, e, isMissingEpisode(e) ? 404 : 500);
  }
}
