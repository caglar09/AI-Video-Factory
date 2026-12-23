import { isLocalizedError } from "@ys/core";
import { renameGalleryItem } from "@ys/pipeline/light";
import { errorResponse, readJson } from "../../../../lib/api";
import { store } from "../../../../lib/server";

/** Çıktının adını değiştirir: `{ title }`. Stüdyo kartının "Adını değiştir" seçeneği kullanır. */
export async function PATCH(req: Request, ctx: { params: Promise<{ itemId: string }> }) {
  const { itemId } = await ctx.params;
  try {
    const body = await readJson<{ title?: unknown }>(req);
    const item = await renameGalleryItem(store(), itemId, typeof body.title === "string" ? body.title : "");
    return Response.json({ item });
  } catch (e) {
    const missing = isLocalizedError(e) && e.text.key === "err.gallery.notFound";
    return errorResponse(req, e, missing ? 404 : isLocalizedError(e) ? 400 : 500);
  }
}
