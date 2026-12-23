import { CharacterUpdate, isLocalizedError } from "@ys/core";
import { CharacterRepository } from "@ys/pipeline/light";
import { errorResponse, readJson } from "../../../../../lib/api";
import { store } from "../../../../../lib/server";

/** Karakterin adı ve tarifi ("Tarifi düzenle"). Çizilmiş görseller değişmez. */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    const patch = CharacterUpdate.pick({ name: true, description: true }).parse(await readJson<Record<string, unknown>>(req));
    return Response.json({ character: await new CharacterRepository(store()).update(id, patch) });
  } catch (error) {
    const missing = isLocalizedError(error) && (error.text.key === "err.character.notFound" || error.text.key === "err.character.invalidId");
    return errorResponse(req, error, missing ? 404 : 400);
  }
}
