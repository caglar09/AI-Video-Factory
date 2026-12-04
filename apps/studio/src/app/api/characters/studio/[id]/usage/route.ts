import { isLocalizedError, msg } from "@ys/core";
import { CharacterRepository, libraryIdOf, ProjectRepo } from "@ys/pipeline/light";
import { getJson } from "@ys/storage";
import { apiError, errorResponse } from "../../../../../../lib/api";
import { repo, store } from "../../../../../../lib/server";

const WORK_SCAN_LIMIT = 500;
const CACHE_TTL_MS = 30_000;
type Usage = { key: string; href: string; title: string; kind: string };
type UsageResult = { uses: Usage[]; truncated: boolean };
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
    const projects = await new ProjectRepo(store()).list();
    const names = new Map(projects.map((project) => [project.id, project.name]));
    const keys = (await store().list("projects/")).filter((key) => /^projects\/[^/]+\/works\/[^/]+\/state\.json$/.test(key));
    const selected = keys.slice(0, WORK_SCAN_LIMIT);
    const uses: Usage[] = [];
    // Her seferinde en çok dört küçük iş kaydı belleğe alınır.
    for (let i = 0; i < selected.length; i += 4) {
      const rows = await Promise.all(selected.slice(i, i + 4).map((key) => getJson<{ id: string; projectId: string; kind: string; input: { characterId?: string; characterIds?: string[]; name?: string; topic?: string } }>(store(), key).catch(() => null)));
      for (const work of rows) {
        if (!work) continue;
        const input = work.input;
        if (input.characterId !== id && input.characterId !== videoId && !input.characterIds?.includes(id) && !(videoId && input.characterIds?.includes(videoId))) continue;
        const name = input.name ?? input.topic;
        uses.push({ key: `${work.projectId}-${work.id}`, href: `/projects/${work.projectId}/works/${work.id}`, title: `${names.get(work.projectId) ?? work.projectId} · ${work.kind}${name ? ` · ${name}` : ""} · ${work.id.slice(0, 8)}`, kind: work.kind });
      }
    }
    if (videoId) {
      const episodes = await repo().list({ includeTimeline: false });
      uses.push(...episodes.filter((episode) => episode.input.presenter === videoId || episode.input.bankCast?.includes(videoId)).map((episode) => ({
        key: `episode-${episode.id}`, href: `/episodes/${episode.id}`, title: episode.story?.title ?? episode.input.topic, kind: "video",
      })));
    }
    const result = { uses, truncated: keys.length > selected.length };
    cached = { id, until: Date.now() + CACHE_TTL_MS, result };
    return Response.json(result);
  } catch (error) {
    const notFound = isLocalizedError(error) && error.text.key === "err.character.invalidId";
    return errorResponse(req, error, notFound ? 404 : 500);
  }
}
