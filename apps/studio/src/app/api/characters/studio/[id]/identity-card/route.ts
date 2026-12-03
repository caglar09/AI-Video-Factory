import { CharacterIdentityCard, isLocalizedError, msg } from "@ys/core";
import { CharacterRepository } from "@ys/pipeline/light";
import { apiError, errorResponse, readJson } from "../../../../../../lib/api";
import { store } from "../../../../../../lib/server";
import { listGallery } from "@ys/pipeline/light";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    const repository = new CharacterRepository(store());
    const card = await repository.getIdentityCard(id);
    if (!card) return apiError(req, msg("err.character.notFound", { id }), 404);
    const ids = [card.views.front, card.views.side, card.views.back, ...card.expressions.map((item) => item.itemId), ...card.poses.map((item) => item.itemId)].filter((value): value is string => !!value);
    const gallery = await listGallery(store(), { characterId: id });
    return Response.json({ card, items: gallery.filter((item) => ids.includes(item.id)) });
  } catch (error) {
    const notFound = isLocalizedError(error) && error.text.key === "err.character.invalidId";
    return errorResponse(req, error, notFound ? 404 : 500);
  }
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    const body = await readJson<{ status?: unknown }>(req);
    if (body.status !== "ready") return apiError(req, msg("api.badJson"));
    const repository = new CharacterRepository(store());
    const card = await repository.getIdentityCard(id);
    if (!card) return apiError(req, msg("err.character.notFound", { id }), 404);
    const ready = CharacterIdentityCard.parse({ ...card, status: "ready", updatedAt: new Date().toISOString() });
    return Response.json({ card: await repository.saveIdentityCard(id, ready) });
  } catch (error) {
    const notFound = isLocalizedError(error) && error.text.key === "err.character.invalidId";
    return errorResponse(req, error, notFound ? 404 : 400);
  }
}
