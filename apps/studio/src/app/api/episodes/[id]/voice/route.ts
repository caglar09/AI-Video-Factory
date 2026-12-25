import { loadPronunciationBook, readVoiceChoice, runStatusOf, sampleSentence, voiceImpact, voiceQuote, voiceSample, voiceServices } from "@ys/pipeline/light";
import { msg } from "@ys/core/messages";
import { apiError, errorResponse, readJson } from "../../../../../lib/api";
import { catalog, episodeBusy, ledger, listenGateway, repo, store } from "../../../../../lib/server";

/*
 * "Sesi değiştir" bölümünün okuma, tutar ve örnek dinleme uçları. Video burada değişmez; uygulamak `action` ucundadır
 * (`set-voice` / `copy-voice`). Anahtar ya da servisin ham yanıtı istemciye gitmez.
 */

const validId = (id: string) => /^[a-z0-9][a-z0-9-]{0,120}$/.test(id);
const NO_STORE = { headers: { "cache-control": "no-store" } };

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!validId(id)) return apiError(req, msg("api.badEpisode"));
  try {
    const state = await repo().load(id);
    const impact = voiceImpact(state, await loadPronunciationBook(store()));
    return Response.json(
      {
        impact,
        services: voiceServices(catalog().providers),
        ...(state.input.voiceChoice ? { choice: state.input.voiceChoice } : {}),
        voiceId: state.input.voiceId ?? "",
        // Örnek dinlemek için anlatım gerekir; senaryosu yoksa düğme kapalıdır.
        ...(impact !== "none" && state.script?.scenes.some((s) => s.narration.trim()) ? { sentence: sampleSentence(state) } : {}),
      },
      NO_STORE,
    );
  } catch (error) {
    return errorResponse(req, error);
  }
}

/** `quote`: yalnız tutar, çağrı yok. `sample`: örnek cümleyi seçilen sesle okur (aynısı önbellekten gelir). */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!validId(id)) return apiError(req, msg("api.badEpisode"));
  try {
    const body = await readJson<{ type?: unknown; providerId?: unknown; voiceId?: unknown; usd?: unknown; unpriced?: unknown }>(req);
    const badUsd = body.usd !== undefined && !(typeof body.usd === "number" && body.usd >= 0 && body.usd < 1000);
    if ((body.type !== "quote" && body.type !== "sample") || badUsd) return apiError(req, msg("err.voice.choice"));
    const state = await repo().load(id);
    const choice = readVoiceChoice(body, catalog().providers);
    const gateway = listenGateway();
    if (body.type === "quote") return Response.json(await voiceQuote(state, store(), gateway, choice), NO_STORE);
    if (await episodeBusy(id, state, runStatusOf(state).status)) return apiError(req, msg("api.busy"), 409);
    const approvedUnpriced = Array.isArray(body.unpriced) ? body.unpriced.filter((v): v is string => typeof v === "string") : undefined;
    return Response.json(await voiceSample({ state, store: store(), gateway, ledger: ledger(), choice, approvedUsd: body.usd as number | undefined, approvedUnpriced }), NO_STORE);
  } catch (error) {
    return errorResponse(req, error);
  }
}
