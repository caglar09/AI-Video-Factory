import { GalleryItem, isLocalizedError, msg } from "@ys/core";
import { CharacterRepository } from "@ys/pipeline/light";
import { getJson } from "@ys/storage";
import { apiError, errorResponse } from "../../../lib/api";
import { store } from "../../../lib/server";
import { scanWorkUsage } from "../../../lib/usage";

const CACHE_TTL_MS = 30_000;
const ITEM_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
let cached: { id: string; until: number; result: { uses: Awaited<ReturnType<typeof scanWorkUsage>>["uses"]; truncated: boolean } } | undefined;

export async function GET(req: Request) {
  const query = new URL(req.url).searchParams;
  const id = query.get("itemId") ?? "";
  const episodeId = query.get("episodeId") ?? "";
  const cacheId = id ? `item:${id}` : `episode:${episodeId}`;
  try {
    const storage = store();
    if (!id && !episodeId) return apiError(req, msg("err.gallery.notFound", { id }), 404);
    if (cached?.id === cacheId && cached.until > Date.now()) return Response.json(cached.result);
    const value = id && ITEM_ID.test(id) ? await getJson<unknown>(storage, `gallery/items/${id}.json`) : null;
    const item = value ? GalleryItem.parse(value) : undefined;
    if (id && !item) return apiError(req, msg("err.gallery.notFound", { id }), 404);
    const scanned = await scanWorkUsage(storage, (work) => episodeId
      ? work.input.episodeId === episodeId
      : work.id === item!.source.workId && work.projectId === item!.source.projectId || work.input.referenceItemId === id || (Array.isArray(work.input.referenceItemIds) && work.input.referenceItemIds.includes(id)));
    if (item) {
      const characters = await new CharacterRepository(storage).list();
      scanned.uses.push(...characters.filter((character) => character.referenceItemIds.includes(id)).map((character) => ({
        key: `character-${character.id}`,
        href: `/characters/${encodeURIComponent(character.id)}`,
        title: character.name,
        kind: "character",
      })));
    }
    const result = { ...scanned, truncated: scanned.truncated };
    cached = { id: cacheId, until: Date.now() + CACHE_TTL_MS, result };
    return Response.json(result);
  } catch (error) {
    return errorResponse(req, error, isLocalizedError(error) && error.text.key === "err.work.invalidId" ? 400 : 500);
  }
}
