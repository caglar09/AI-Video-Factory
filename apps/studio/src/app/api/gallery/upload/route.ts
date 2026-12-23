import { isLocalizedError, msg } from "@ys/core/messages";
import { GALLERY_UPLOAD_MAX_MB, isGalleryUploadExt, storeGalleryUpload } from "@ys/pipeline/service";
import { apiError, errorResponse, isMissingEpisode } from "../../../../lib/api";
import { repo, store } from "../../../../lib/server";

/** Gövdeyi sınırla okur: sınır aşılınca okuma kesilir (belleğe sınırsız dosya alınmaz). */
async function readLimited(req: Request, limit: number): Promise<Uint8Array | undefined> {
  const reader = req.body?.getReader();
  if (!reader) return new Uint8Array();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) {
      await reader.cancel();
      return undefined;
    }
    parts.push(value);
  }
  return Buffer.concat(parts);
}

/**
 * Resim yükleme (plan §7.16, F9): araç panellerinin örnek resmi. Gövde dosyanın kendisidir (JSON değil; proxy yalnız bu
 * uç noktada PNG, JPEG ve WebP türlerine açar, köken denetimi aynı), adı `x-file-name` başlığında, proje `?project=`
 * ile (yoksa projesiz). Footage ucunun denetimleri: uzantı izin listesinde, ilk baytlar imzaya uymalı, en çok 20 MB,
 * bildirilen boydan kısa gövde saklanmaz. `?from=<çıktı>` kaydı o çıktıdan türemiş yazar (3D açısı, F11). Cevap galeri kaydıdır.
 */
export async function POST(req: Request) {
  let name: string;
  try {
    name = decodeURIComponent(req.headers.get("x-file-name") ?? "").replace(/[\\/]/g, "_").trim().slice(-120);
  } catch {
    name = "";
  }
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  if (!isGalleryUploadExt(ext)) return apiError(req, msg("api.upload.type", { name: name || "?" }));
  const limit = GALLERY_UPLOAD_MAX_MB * 1024 * 1024;
  const tooLarge = () => apiError(req, msg("api.upload.tooLarge", { name, mb: GALLERY_UPLOAD_MAX_MB }), 413);
  if (Number(req.headers.get("content-length")) > limit) return tooLarge();
  const bytes = await readLimited(req, limit);
  if (!bytes) return tooLarge();
  const declared = req.headers.get("content-length");
  if (declared !== null && Number(declared) !== bytes.length) return apiError(req, msg("api.footage.truncated", { name, got: bytes.length, sent: declared }));
  try {
    const query = new URL(req.url).searchParams;
    // Videodan alınan kare (F20): video var olmalı, saniye sayı olmalı.
    const episodeId = query.get("episode");
    let video: { episodeId: string; atSec: number; output?: "short" } | undefined;
    if (episodeId) {
      const atSec = Number(query.get("at") ?? "0");
      if (!/^[a-z0-9][a-z0-9-]{0,120}$/.test(episodeId) || !Number.isFinite(atSec) || atSec < 0) return apiError(req, msg("api.badEpisode"));
      const output = query.get("output");
      if (output !== null && output !== "short") return apiError(req, msg("api.badEpisode"));
      try {
        const episode = await repo().load(episodeId);
        if (output === "short" && !episode.short) return apiError(req, msg("api.badEpisode"));
      } catch (e) {
        return errorResponse(req, e, isMissingEpisode(e) ? 404 : 500);
      }
      video = { episodeId, atSec: Math.round(atSec * 100) / 100, ...(output === "short" ? { output } : {}) };
    }
    const item = await storeGalleryUpload(store(), { name, bytes, projectId: query.get("project") || undefined, ...(query.get("from") ? { parentId: query.get("from")! } : {}), ...(video ? { video } : {}) });
    return Response.json({ item });
  } catch (e) {
    const status = typeof (e as { ysHttpStatus?: unknown })?.ysHttpStatus === "number" ? (e as { ysHttpStatus: number }).ysHttpStatus : isLocalizedError(e) ? 400 : 500;
    return errorResponse(req, e, status);
  }
}
