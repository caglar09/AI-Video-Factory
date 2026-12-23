import type { GalleryItem } from "@ys/core";

const DECODE_WAIT_MS = 3000;

/** Oynatıcıda görünen karenin PNG'si ve saniyesi. Video henüz çözülmediyse ya da tarayıcı kareyi veremezse hata atar. */
export async function grabFrame(video: HTMLVideoElement): Promise<{ blob: Blob; atSec: number }> {
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const context = canvas.width && canvas.height ? canvas.getContext("2d") : null;
  if (!context) throw new Error("frame unavailable");
  const atSec = video.currentTime;
  const draw = () => {
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    // Video karesi opaktır: saydam piksel, henüz kare çözülmediğini gösterir (hiç oynatılmamış video, kapak resmi görünürken).
    return context.getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data[3]! > 0;
  };
  if (!draw()) {
    // Aynı saniyeye atlamak tarayıcıya kareyi çözdürür.
    await new Promise<void>((resolve) => {
      const done = () => { clearTimeout(timer); video.removeEventListener("seeked", done); resolve(); };
      const timer = setTimeout(done, DECODE_WAIT_MS);
      video.addEventListener("seeked", done);
      video.currentTime = atSec;
    });
    if (!draw()) throw new Error("frame unavailable");
  }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("frame unavailable");
  return { blob, atSec };
}

/** Kareyi kütüphaneye yükler; kayıt videosuna ve saniyesine bağlıdır. Sunucunun hata cümlesiyle reddeder. */
export async function saveFrame(frame: { blob: Blob; atSec: number }, meta: { episodeId: string; name: string; projectId?: string; output?: "short" }): Promise<GalleryItem> {
  const query = new URLSearchParams({ episode: meta.episodeId, at: frame.atSec.toFixed(2), ...(meta.projectId ? { project: meta.projectId } : {}), ...(meta.output ? { output: meta.output } : {}) });
  // Başlık iki nokta ve eğik çizgi taşımasın: dosya adından çıkarılır.
  const name = `${meta.name.replace(/[\\/:]/g, " ").trim().slice(0, 100)}.png`;
  const response = await fetch(`/api/gallery/upload?${query}`, { method: "POST", headers: { "content-type": "image/png", "x-file-name": encodeURIComponent(name) }, body: frame.blob });
  const body = (await response.json().catch(() => ({}))) as { item?: GalleryItem; error?: string };
  if (!response.ok || !body.item) throw new Error(body.error ?? `HTTP ${response.status}`);
  return body.item;
}
