import { isLocalizedError, msg } from "@ys/core/messages";
import { loadKeptDraft, onScreen } from "@ys/pipeline/light";
import { loadVersion, versionNumber } from "@ys/pipeline/service";
import { apiError, errorResponse, isMissingEpisode, textResponse } from "../../../../../lib/api";
import { spokenWords } from "../../../../../lib/spoken-words";
import { repo, store } from "../../../../../lib/server";

/**
 * Bölümün zaman çizelgesi, render'ın gördüğü haliyle (altyazı gömülmeyecekse altyazısız): Stüdyo oynatıcısı bölümü render
 * etmeden tarayıcıda oynatır. Gömülü SVG'lerle megabaytlar tutabilir; bölüm yanıtına konmaz, yalnız oynatıcı açılınca istenir.
 * `?words` yalnız anlatımın kelime zamanlarını verir (Bitti'de MP4'ün altındaki altyazı kelimeleri). `?draft=kept` yarıda
 * kalan bir değişiklikten önceki taslağı, `?version=n` o sürümün taslağını verir (yalnız izlemek için).
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!/^[a-z0-9][a-z0-9-]{0,120}$/.test(id)) return textResponse(req, msg("api.badEpisode"), 400);
  try {
    const query = new URL(req.url).searchParams;
    const current = await repo().load(id);
    const version = query.get("version");
    const state = version !== null
      ? await loadVersion(store(), current, versionNumber(version))
      : query.get("draft") === "kept" ? await loadKeptDraft(store(), current) : current;
    if (!state?.timeline) return apiError(req, msg("api.noTimeline"), 404);
    const body = query.has("words") ? { words: spokenWords(state.timeline) } : onScreen(state, state.timeline);
    return Response.json(body, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return errorResponse(req, e, isMissingEpisode(e) || (isLocalizedError(e) && e.text.key === "err.version.missing") ? 404 : 500);
  }
}
