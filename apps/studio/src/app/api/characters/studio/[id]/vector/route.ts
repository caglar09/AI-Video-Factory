import { isCardUsable, isLocalizedError, msg, stylePackOf, usableSlotsOf } from "@ys/core";
import { CHARACTER_BANK_ID, CharacterRepository, listGallery } from "@ys/pipeline/light";
import { apiError, errorResponse, readJson } from "../../../../../../lib/api";
import { startJob, store } from "../../../../../../lib/server";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    const body = await readJson<{ confirmed?: unknown; pack?: unknown }>(req);
    if (body.confirmed !== true) return apiError(req, msg("api.character.confirmRequired"));
    const repository = new CharacterRepository(store());
    const character = await repository.get(id);
    if (!character) return apiError(req, msg("err.character.notFound", { id }), 404);
    if (character.vector) return Response.json({ character, existing: true });
    const card = await repository.getIdentityCard(id);
    if (!card || !isCardUsable(card)) return apiError(req, msg("err.card.notReady", { name: character.name }), 409);
    const pack = typeof body.pack === "string" ? body.pack : character.stylePack;
    if (!pack || !stylePackOf(pack)) return apiError(req, msg("err.character.badPack", { pack: String(pack ?? "") }), 400);
    const slots = usableSlotsOf(card);
    const gallery = await listGallery(store(), { characterId: id });
    const front = slots.find((slot) => slot.slotId === "front")!;
    if (!gallery.some((item) => item.id === front.itemId)) return apiError(req, msg("err.character.referenceMissing", { id: front.itemId }), 409);
    const ids = slots.map((slot) => slot.itemId);
    const referenceImages = gallery.filter((item) => ids.includes(item.id)).map(({ key, mimeType }) => ({ key, mimeType }));
    // Kimlik kartı görsellerini doğrudan referans olarak aktar; arama sorgusu kullanıcı girdisinden gelsin.
    const searchReference = character.reference?.trim() || character.name;
    const job = await startJob(CHARACTER_BANK_ID, "job.bankAdd", [
      "bank", "add", "--name", character.name, "--desc", [character.description, ...character.distinctive].filter(Boolean).join(". "),
      "--pack", pack, "--character-id", id, "--reference-images", JSON.stringify(referenceImages),
      "--reference", searchReference,
      ...(character.lineStyle ? ["--line", character.lineStyle] : []),
    ]);
    return Response.json({ job }, { status: 202 });
  } catch (error) {
    const notFound = isLocalizedError(error) && error.text.key === "err.character.invalidId";
    return errorResponse(req, error, notFound ? 404 : 409);
  }
}
