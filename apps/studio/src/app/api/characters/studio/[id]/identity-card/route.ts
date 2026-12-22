import { approveCard, cardSlotsOf, isCardUsable, isLocalizedError, missingSlots, msg } from "@ys/core";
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
    const ids = cardSlotsOf(card).map((slot) => slot.itemId);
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
    // Set eksik olabilir; önden görünüm şarttır. Eksik listesi cevapta döner.
    if (!isCardUsable(card)) return apiError(req, msg("err.card.notReady", { name: (await repository.get(id))?.name ?? id }), 400);
    const saved = await repository.saveIdentityCard(id, approveCard(card, new Date().toISOString()));
    return Response.json({ card: saved, missing: missingSlots(saved, "full") });
  } catch (error) {
    const notFound = isLocalizedError(error) && error.text.key === "err.character.invalidId";
    return errorResponse(req, error, notFound ? 404 : 400);
  }
}
