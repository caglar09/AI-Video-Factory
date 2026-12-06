import { isLocalizedError, msg } from "@ys/core/messages";
import { isFootageExt } from "@ys/pipeline/light";
import { resolveFootageMaxMb, sanitizeFootageName, storeFootageUpload } from "@ys/pipeline/service";
import { apiError, errorResponse } from "../../../lib/api";
import { store } from "../../../lib/server";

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
 * Footage yüklemesi (22 Kas): gövde dosyanın kendisidir (JSON değil; proxy yalnız bu uç noktada izinli video/resim
 * türlerine açar), adı `x-file-name` başlığında. Uzantı izin listesinden, ilk baytlar uzantının imzasına uymalı;
 * dosya içerik adresli bekleme alanına (uploads/footage/…) yazılır. Ölçüm (ffprobe) bölüm işinde yapılır: Stüdyo
 * Remotion ve ffmpeg yüklemez.
 */
export async function POST(req: Request) {
  let name: string;
  try {
    name = sanitizeFootageName(decodeURIComponent(req.headers.get("x-file-name") ?? ""));
  } catch {
    name = "";
  }
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  if (!isFootageExt(ext)) return apiError(req, msg("api.footage.type", { name: name || "?" }));
  const maxMb = resolveFootageMaxMb();
  const limit = maxMb * 1024 * 1024;
  const tooLarge = () => apiError(req, msg("api.footage.tooLarge", { name, mb: maxMb }), 413);
  if (Number(req.headers.get("content-length")) > limit) return tooLarge();
  const bytes = await readLimited(req, limit);
  if (!bytes) return tooLarge();
  // Bildirilen boydan kısa gövde kesilmiştir (yarıda kopan yükleme, proxy'nin gövde sınırı): kesik video saklanmaz.
  const declared = req.headers.get("content-length");
  if (declared !== null && Number(declared) !== bytes.length) return apiError(req, msg("api.footage.truncated", { name, got: bytes.length, sent: declared }));
  try {
    const uploaded = await storeFootageUpload(store(), { name, bytes, maxMb });
    return Response.json({ key: uploaded.key, name: uploaded.name, size: uploaded.size });
  } catch (e) {
    /* v8 ignore next */
    const status = typeof e === "object" && e !== null && (e as { ysHttpStatus?: unknown }).ysHttpStatus === 413 ? 413 : isLocalizedError(e) ? 400 : 500;
    return errorResponse(req, e, status);
  }
}
