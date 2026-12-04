import { isLocalizedError, msg } from "@ys/core";
import { CharacterRepository, listGallery } from "@ys/pipeline/light";
import { apiError, errorResponse, readJson } from "../../../../../../lib/api";
import { store } from "../../../../../../lib/server";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    const body = await readJson<{ itemId?: unknown }>(req);
    if (typeof body.itemId !== "string" || !body.itemId) return apiError(req, msg("api.badJson"));
    const repository = new CharacterRepository(store());
    const character = await repository.get(id);
    if (!character) return apiError(req, msg("err.character.notFound", { id }), 404);
    const item = (await listGallery(store()))
      .find((candidate) => candidate.id === body.itemId);
    if (!item || item.media !== "image" || item.source.kind !== "photo") return apiError(req, msg("err.photo.referenceMissing", { id: body.itemId }), 404);
    const referenceItemIds = [...new Set([...character.referenceItemIds, item.id])];
    return Response.json({ character: await repository.update(id, { referenceItemIds }) });
  } catch (error) {
    const notFound = isLocalizedError(error) && error.text.key === "err.character.invalidId";
    return errorResponse(req, error, notFound ? 404 : 400);
  }
}
