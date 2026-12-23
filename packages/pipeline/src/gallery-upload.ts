import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { GALLERY_ITEM_ID, GALLERY_UPLOAD_STAGE, LocalizedError, msg, type GalleryItem } from "@ys/core";
import { getJson, type AssetStore } from "@ys/storage";
import { sniffFootage } from "./footage.ts";
import { INBOX_PROJECT_ID } from "./members.ts";
import { addGalleryItem, ProjectRepo } from "./works.ts";

/** Galeriye yüklenebilen resimler (plan §7.16): yalnız PNG, JPEG, WebP; tür uzantıdan değil, ilk baytlardan da denetlenir. */
export const GALLERY_UPLOAD_TYPES = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" } as const;
export type GalleryUploadExt = keyof typeof GALLERY_UPLOAD_TYPES;
/** Tek resmin üst sınırı (MB). */
export const GALLERY_UPLOAD_MAX_MB = 20;

export const isGalleryUploadExt = (ext: string): ext is GalleryUploadExt => Object.hasOwn(GALLERY_UPLOAD_TYPES, ext);

/** Çözülecek en büyük resim: 8192×8192 (örnek resimler `shrinkRef` ile zaten 1024 px'e küçülür). */
export const GALLERY_UPLOAD_MAX_PIXELS = 67_108_864;

/**
 * Resmi bir kez baştan sona çözer; çözülemezse (imzası doğru ama içi bozuk ya da yarım) `undefined`. Çıktı 32 px'e
 * küçültülür: libvips resmi satır satır okur, tam boy ham görüntü belleğe alınmaz. Boy çözücünün okuduğudur (EXIF
 * yönüyle döndürülmüş), başlığa yazılan uydurma bir boy kayda geçmez.
 */
export async function decodedSize(bytes: Uint8Array): Promise<{ width: number; height: number } | undefined> {
  try {
    const image = sharp(bytes, { limitInputPixels: GALLERY_UPLOAD_MAX_PIXELS, failOn: "error", animated: false });
    const meta = await image.metadata();
    await image.clone().resize(32, 32, { fit: "inside" }).raw().toBuffer();
    return { width: meta.autoOrient.width, height: meta.autoOrient.height };
  } catch {
    return undefined;
  }
}

/**
 * Kullanıcının verdiği resmi galeriye yazar (`POST /api/gallery/upload`). Uzantı izin listesinde, ilk baytlar uzantının
 * imzasına uymalı (PNG uzantılı HTML reddedilir), boy 20 MB'ı geçmemeli, resim baştan sona çözülebilmeli (içi bozuk
 * ya da yarım dosya galeride kırık resim olurdu). Kayıt bir üretimin çıktısı değildir:
 * `source.stage` "upload", iş kimliği yüklemenin kendisidir (`upload-…`), tür "photo". Proje verilirse o projede, yoksa
 * projesiz görünür. `parentId` verilirse (sonuç ekranında 3D modelden alınan açı, F11) kayıt o çıktıdan türemiş yazılır;
 * öyle bir çıktı yoksa 404.
 */
export async function storeGalleryUpload(store: AssetStore, params: { name: string; bytes: Uint8Array; projectId?: string; parentId?: string; video?: GalleryItem["video"] }): Promise<GalleryItem> {
  const name = params.name.replace(/[\\/]/g, "_").trim().slice(-120);
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  if (!isGalleryUploadExt(ext) || !sniffFootage(params.bytes.subarray(0, 16), ext)) throw new LocalizedError(msg("api.upload.type", { name: name || "?" }));
  if (params.bytes.byteLength > GALLERY_UPLOAD_MAX_MB * 1024 * 1024) {
    throw Object.assign(new LocalizedError(msg("api.upload.tooLarge", { name, mb: GALLERY_UPLOAD_MAX_MB })), { ysHttpStatus: 413 });
  }
  const size = await decodedSize(params.bytes);
  if (!size) throw new LocalizedError(msg("api.upload.type", { name }));
  let projectId = INBOX_PROJECT_ID;
  if (params.projectId && params.projectId !== INBOX_PROJECT_ID && params.projectId !== "none") {
    const project = await new ProjectRepo(store).get(params.projectId);
    if (!project || project.deletedAt) throw Object.assign(new LocalizedError(msg("err.work.projectMissing", { id: params.projectId })), { ysHttpStatus: 404 });
    projectId = project.id;
  }
  if (params.parentId !== undefined && (!GALLERY_ITEM_ID.test(params.parentId) || !(await getJson(store, `gallery/items/${params.parentId}.json`).catch(() => null)))) {
    throw Object.assign(new LocalizedError(msg("api.upload.parentMissing", { id: params.parentId.slice(0, 64) })), { ysHttpStatus: 404 });
  }
  return addGalleryItem(store, params.bytes, {
    media: "image",
    mimeType: GALLERY_UPLOAD_TYPES[ext],
    ...size,
    source: { kind: "photo", projectId, workId: `upload-${randomUUID().slice(0, 13)}`, stage: GALLERY_UPLOAD_STAGE },
    title: name.replace(/\.[^.]+$/, "") || name,
    characterIds: [],
    tags: [GALLERY_UPLOAD_STAGE],
    ...(params.parentId ? { parentId: params.parentId } : {}),
    ...(params.video ? { video: params.video } : {}),
  });
}
