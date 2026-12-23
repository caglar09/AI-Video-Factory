import { fixesView, motionView } from "@ys/pipeline/light";
import { msg } from "@ys/core/messages";
import { apiError, errorResponse } from "../../../../../lib/api";
import { estimateContext, repo, store } from "../../../../../lib/server";

const validId = (id: string) => /^[a-z0-9][a-z0-9-]{0,120}$/.test(id);

/** Önizleme'nin tek listesi ve "Hareketli/Sabit" işaretleri (plan §6.5, §7.18). Yalnız okur; model ya da sağlayıcı çağrılmaz. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!validId(id)) return apiError(req, msg("api.badEpisode"));
  try {
    const state = await repo().load(id);
    const view = await fixesView(state, store());
    const motion = motionView(state, await estimateContext());
    return Response.json({ ...view, ...(motion ? { motion } : {}) }, { headers: { "cache-control": "no-store" } });
  } catch (error) { return errorResponse(req, error); }
}
