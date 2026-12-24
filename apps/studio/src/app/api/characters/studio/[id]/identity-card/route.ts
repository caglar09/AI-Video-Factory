import { approveCard, cardSlotsOf, isCardUsable, isLocalizedError, LocalizedError, missingSlots, msg } from "@ys/core";
import { CharacterRepository, characterWorkRunning, removePhotoLook, settleCharacterReviews } from "@ys/pipeline/light";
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
    const body = await readJson<{ status?: unknown; items?: unknown }>(req);
    const { items } = body;
    if (body.status !== "ready" || (items !== undefined && !(Array.isArray(items) && items.every((item) => typeof item === "string")))) return apiError(req, msg("api.badJson"));
    const repository = new CharacterRepository(store());
    if (!await repository.readIdentityCard(id)) return apiError(req, msg("err.character.notFound", { id }), 404);
    // Onay, okunan baytların üstüne yazılır: çalışan iş (CLI, MCP, Stüdyo) ya da arada değişen kart onayı sessizce ezemez.
    const saved = await repository.updateIdentityCard(id, async (card) => {
      if (await characterWorkRunning(store(), id, { isBusy: async (workId) => getJob(workId)?.status === "running" })) {
        throw Object.assign(new LocalizedError(msg("api.busy")), { ysHttpStatus: 409 });
      }
      // Set eksik olabilir; önden görünüm şarttır. Eksik listesi cevapta döner.
      if (!isCardUsable(card)) throw new LocalizedError(msg("err.card.notReady", { name: (await repository.get(id))?.name ?? id }));
      // Onay görüleni kapsar: ekran gönderdiği resimleri adıyla yazar (ad vermeyen istemci eskisi gibi onaylar).
      if (items && !cardSlotsOf(card).every((slot) => (items as string[]).includes(slot.itemId))) {
        throw Object.assign(new LocalizedError(msg("err.character.cardMoved")), { ysHttpStatus: 409 });
      }
      return approveCard(card, new Date().toISOString());
    });
    if (!saved) return apiError(req, msg("err.character.cardChanged"), 409);
    // Onay durağında bekleyen karakter işi burada biter.
    await settleCharacterReviews(store(), id);
    return Response.json({ card: saved, missing: missingSlots(saved, "full") });
  } catch (error) {
    const notFound = isLocalizedError(error) && error.text.key === "err.character.invalidId";
    return errorResponse(req, error, notFound ? 404 : (error as { ysHttpStatus?: number }).ysHttpStatus ?? 400);
  }
}

/** "Fotoğraf görünümünü kaldır": kimlik kartı ayrılır, bekleyen işi kapanır; çizim, karakter ve galeri kalır. */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    return Response.json(await removePhotoLook(store(), id, { isBusy: async (workId) => getJob(workId)?.status === "running" }));
  } catch (error) {
    return errorResponse(req, error, (error as { ysHttpStatus?: number }).ysHttpStatus ?? 500);
  }
}
