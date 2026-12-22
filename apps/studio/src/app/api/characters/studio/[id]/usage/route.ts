import { isLocalizedError, msg } from "@ys/core";
import { CharacterRepository, libraryIdOf } from "@ys/pipeline/light";
import { apiError, errorResponse } from "../../../../../../lib/api";
import { repo, store } from "../../../../../../lib/server";
import { scanWorkUsage } from "../../../../../../lib/usage";

const CACHE_TTL_MS = 30_000;
type Usage = { key: string; href: string; title: string; kind: string; status?: string };
type UsageResult = { uses: Usage[]; jobs: Usage[]; truncated: boolean };
let cached: { id: string; until: number; result: UsageResult } | undefined;

/** Kullanımları istek üzerine tarar, iş sayısını sınırlar ve sonucu kısa süre bellekte tutar. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    const repository = new CharacterRepository(store());
    const character = await repository.get(id);
    if (!character) return apiError(req, msg("err.character.notFound", { id }), 404);
    if (cached?.id === id && cached.until > Date.now()) return Response.json(cached.result);

    const videoId = character.source.type === "bank" ? character.id : character.vector ? libraryIdOf(character.vector.bankKey) : undefined;
    const scanned = await scanWorkUsage(store(), (work) => {
      const characterId = work.input.characterId;
      const characterIds = Array.isArray(work.input.characterIds) ? work.input.characterIds : [];
      return (characterId === id || characterId === videoId || characterIds.includes(id) || Boolean(videoId && characterIds.includes(videoId)));
    });
    // Karakterin kendi üretim işleri (kimlik kartı denemeleri) "kullanıldığı yer" değildir; log için ayrı listelenir.
    const jobs: Usage[] = scanned.uses.filter((use) => use.kind === "character");
    const uses: Usage[] = scanned.uses.filter((use) => use.kind !== "character");
    if (videoId) {
      const episodes = await repo().list({ includeTimeline: false });
      uses.push(...episodes.filter((episode) => episode.input.presenter === videoId || episode.input.bankCast?.includes(videoId)).map((episode) => ({
        key: `episode-${episode.id}`, href: `/episodes/${episode.id}`, title: episode.story?.title ?? episode.input.topic, kind: "video",
      })));
    }
    const result = { uses, jobs, truncated: scanned.truncated };
    cached = { id, until: Date.now() + CACHE_TTL_MS, result };
    return Response.json(result);
  } catch (error) {
    const notFound = isLocalizedError(error) && error.text.key === "err.character.invalidId";
    return errorResponse(req, error, notFound ? 404 : 500);
  }
}
