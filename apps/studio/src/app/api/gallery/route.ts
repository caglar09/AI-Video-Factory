import { isLocalizedError } from "@ys/core";
import { queryStudioGallery } from "@ys/pipeline/service";
import { errorResponse } from "../../../lib/api";
import { libraryQuery } from "../../../lib/library-query";
import { loadLibrary } from "../../../lib/library-data";
import { getLocale } from "../../../lib/locale";
import { store } from "../../../lib/server";

/**
 * Galeri sayfası (offset ile, araçların "Kütüphaneden seç" listeleri). `?view=library` Kütüphane'nin birleşik listesidir
 * (15): galeri, bitmiş videolar ve karakterler tek sırada, `cursor` ile sayfa sayfa; süzgeç adları `libraryQuery`'de.
 */
export async function GET(req: Request) {
  const query = new URL(req.url).searchParams;
  try {
    if (query.get("view") === "library") return Response.json(await loadLibrary(await getLocale(), libraryQuery(Object.fromEntries(query))));
    const page = await queryStudioGallery(store(), {
      projectId: query.get("projectId") || undefined,
      project: query.get("project") || undefined,
      work: query.get("work") || undefined,
      sort: query.get("sort") || undefined,
      kind: query.get("kind") || "all",
      characterId: query.get("characterId") || undefined,
      stylePack: query.get("stylePack") || undefined,
      status: query.get("status") || undefined,
      q: query.get("q") || undefined,
      from: query.get("from") || undefined,
      to: query.get("to") || undefined,
      offset: Number(query.get("offset")) || 0,
      limit: Number(query.get("limit")) || 24,
    });
    return Response.json(page);
  } catch (e) {
    const explicit = typeof (e as { ysHttpStatus?: unknown })?.ysHttpStatus === "number"
      ? (e as { ysHttpStatus: number }).ysHttpStatus
      : undefined;
    const notFound = isLocalizedError(e) && e.text.key === "err.work.invalidId";
    return errorResponse(req, e, notFound ? 404 : explicit ?? 500);
  }
}
