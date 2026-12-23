/** Sunucunun kabul ettiği uzantılar (api/footage, @ys/pipeline `FOOTAGE_TYPES`); grafik filmde yalnız resimler (`MOTION_IMAGE_EXTS`). */
export const IMAGE_FILES = [".jpg", ".jpeg", ".png", ".webp"] as const;
export const FOOTAGE_FILES = [".mp4", ".mov", ".webm", ".mkv", ".m4v", ...IMAGE_FILES] as const;

/** Tek dosyayı bekleme alanına yükler; gövde dosyanın kendisidir. Dosya içeriğiyle adlanır, aynı dosya iki kez yer tutmaz. */
export async function uploadFootage(file: File): Promise<{ key: string } | { error: string }> {
  try {
    const response = await fetch("/api/footage", {
      method: "POST",
      headers: { "content-type": file.type || "application/octet-stream", "x-file-name": encodeURIComponent(file.name) },
      body: file,
    });
    const body = (await response.json().catch(() => ({}))) as { key?: string; error?: string };
    return response.ok && body.key ? { key: body.key } : { error: body.error ?? response.statusText };
  } catch (cause) {
    return { error: cause instanceof Error ? cause.message : String(cause) };
  }
}
