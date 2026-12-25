import { castVoiceQuote, castVoiceSample } from "@ys/pipeline/light";
import { msg } from "@ys/core/messages";
import { apiError, readJson } from "../../../../lib/api";
import { seriesError } from "../../../../lib/series-api";
import { catalog, ledger, listenGateway, store } from "../../../../lib/server";

/* Bölüm açılmadan bir konuşanın sesini dinleme. `quote`: yalnız tutar, çağrı yok. `sample`: cümleyi okur. */

export async function POST(req: Request) {
  try {
    const body = await readJson<{ type?: unknown; providerId?: unknown; voiceId?: unknown; lang?: unknown; text?: unknown; usd?: unknown; unpriced?: unknown }>(req);
    const badUsd = body.usd !== undefined && !(typeof body.usd === "number" && body.usd >= 0 && body.usd < 1000);
    if ((body.type !== "quote" && body.type !== "sample") || badUsd) return apiError(req, msg("err.voice.choice"));
    const providers = catalog().providers;
    if (body.type === "quote") {
      return Response.json(await castVoiceQuote(store(), listenGateway(), providers, body), { headers: { "cache-control": "no-store" } });
    }
    const approvedUnpriced = Array.isArray(body.unpriced) ? body.unpriced.filter((v): v is string => typeof v === "string") : undefined;
    return Response.json(await castVoiceSample({ store: store(), gateway: listenGateway(), ledger: ledger(), providers }, body, { approvedUsd: body.usd as number | undefined, approvedUnpriced }));
  } catch (error) {
    return seriesError(req, error);
  }
}
