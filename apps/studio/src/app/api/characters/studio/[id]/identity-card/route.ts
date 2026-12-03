import { CharacterIdentityCard, isLocalizedError, msg } from "@ys/core";
import { CharacterRepository, ProjectRepo } from "@ys/pipeline/light";
import { apiError, errorResponse, readJson } from "../../../../../../lib/api";
import { getJob, store } from "../../../../../../lib/server";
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
    const projects = new ProjectRepo(store());
    for (const project of await projects.list()) {
      const running = (await projects.listWorks(project.id)).some((work) => work.kind === "character" && work.input.characterId === id && getJob(work.id)?.status === "running");
      if (running) return apiError(req, msg("api.busy"), 409);
    }
    const ready = CharacterIdentityCard.parse({ ...card, status: "ready", updatedAt: new Date().toISOString() });
    return Response.json({ card: await repository.saveIdentityCard(id, ready) });
  } catch (error) {
    const notFound = isLocalizedError(error) && error.text.key === "err.character.invalidId";
    return errorResponse(req, error, notFound ? 404 : 400);
  }
}
