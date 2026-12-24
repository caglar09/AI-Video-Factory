import { isLocalizedError } from "@ys/core/messages";
import { characterViewCounts, estimateProduction, type EstimateRequestBody } from "@ys/pipeline/service";
import { errorResponse, readJson } from "../../../lib/api";
import { estimateContext, store } from "../../../lib/server";

/** Yeni bölüm veya fotoğraf formu için canlı maliyet tahmini. */
export async function POST(req: Request) {
  let b: EstimateRequestBody;
  try {
    b = await readJson<EstimateRequestBody>(req);
  } catch (e) {
    return errorResponse(req, e);
  }
  try {
    return Response.json(estimateProduction(b, { ...await estimateContext(), characterViews: await characterViewCounts(store(), b) }));
  } catch (e) {
    return errorResponse(req, e, isLocalizedError(e) ? 400 : 500);
  }
}
