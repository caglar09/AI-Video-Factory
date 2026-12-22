import { randomUUID } from "node:crypto";
import { LocalizedError, msg, type GalleryItem } from "@ys/core";
import type { AssetStore } from "@ys/storage";
import { sniffFootage } from "./footage.ts";
import { INBOX_PROJECT_ID } from "./members.ts";
import { addGalleryItem, ProjectRepo } from "./works.ts";

/** Galeriye yüklenebilen resimler (plan §7.16): yalnız PNG, JPEG, WebP; tür uzantıdan değil, ilk baytlardan da denetlenir. */
export const GALLERY_UPLOAD_TYPES = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" } as const;
export type GalleryUploadExt = keyof typeof GALLERY_UPLOAD_TYPES;
/** Tek resmin üst sınırı (MB). */
export const GALLERY_UPLOAD_MAX_MB = 20;
/** Yüklenen resmin kaydındaki aşama adı: üretilmemiş, kullanıcının verdiği resim. */
export const GALLERY_UPLOAD_STAGE = "upload";

export const isGalleryUploadExt = (ext: string): ext is GalleryUploadExt => Object.hasOwn(GALLERY_UPLOAD_TYPES, ext);

const u16be = (b: Uint8Array, at: number) => (b[at]! << 8) | b[at + 1]!;
const u16le = (b: Uint8Array, at: number) => b[at]! | (b[at + 1]! << 8);
const u24le = (b: Uint8Array, at: number) => b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16);
const u32be = (b: Uint8Array, at: number) => ((b[at]! << 24) >>> 0) + (b[at + 1]! << 16) + (b[at + 2]! << 8) + b[at + 3]!;
const ascii = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.subarray(from, to));

/** JPEG'de boyut, SOF işaretinde yazar (C0–CF; C4 Huffman, C8 ayrılmış, CC aritmetik tablo değildir). */
function jpegSize(b: Uint8Array): { width: number; height: number } | undefined {
  let at = 2;
  while (at + 9 < b.length) {
    if (b[at] !== 0xff) return undefined;
    const marker = b[at + 1]!;
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { height: u16be(b, at + 5), width: u16be(b, at + 7) };
    at += 2 + u16be(b, at + 2);
  }
  return undefined;
}

/** WebP'nin üç biçimi: kayıplı (VP8), kayıpsız (VP8L), genişletilmiş (VP8X). */
function webpSize(b: Uint8Array): { width: number; height: number } | undefined {
  const chunk = ascii(b, 12, 16);
  if (chunk === "VP8 " && b.length >= 30) return { width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff };
  if (chunk === "VP8L" && b.length >= 25) {
    const bits = b[21]! | (b[22]! << 8) | (b[23]! << 16) | (b[24]! << 24);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (chunk === "VP8X" && b.length >= 30) return { width: u24le(b, 24) + 1, height: u24le(b, 27) + 1 };
  return undefined;
}

/** Resmin boyu, kod çözücü yüklemeden başlıktan okunur. Okunamazsa boyut yazılmaz (kayıtta isteğe bağlıdır). */
export function imageSize(bytes: Uint8Array, ext: GalleryUploadExt): { width: number; height: number } | undefined {
  const size = ext === "png" ? (bytes.length >= 24 ? { width: u32be(bytes, 16), height: u32be(bytes, 20) } : undefined)
    : ext === "webp" ? webpSize(bytes)
    : jpegSize(bytes);
  return size && size.width > 0 && size.height > 0 ? size : undefined;
}

/**
 * Kullanıcının verdiği resmi galeriye yazar (`POST /api/gallery/upload`). Uzantı izin listesinde, ilk baytlar uzantının
 * imzasına uymalı (PNG uzantılı HTML reddedilir), boy 20 MB'ı geçmemeli. Kayıt bir üretimin çıktısı değildir:
 * `source.stage` "upload", iş kimliği yüklemenin kendisidir (`upload-…`), tür "photo". Proje verilirse o projede, yoksa
 * projesiz görünür.
 */
export async function storeGalleryUpload(store: AssetStore, params: { name: string; bytes: Uint8Array; projectId?: string }): Promise<GalleryItem> {
  const name = params.name.replace(/[\\/]/g, "_").trim().slice(-120);
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  if (!isGalleryUploadExt(ext) || !sniffFootage(params.bytes.subarray(0, 16), ext)) throw new LocalizedError(msg("api.upload.type", { name: name || "?" }));
  if (params.bytes.byteLength > GALLERY_UPLOAD_MAX_MB * 1024 * 1024) {
    throw Object.assign(new LocalizedError(msg("api.upload.tooLarge", { name, mb: GALLERY_UPLOAD_MAX_MB })), { ysHttpStatus: 413 });
  }
  let projectId = INBOX_PROJECT_ID;
  if (params.projectId && params.projectId !== INBOX_PROJECT_ID && params.projectId !== "none") {
    const project = await new ProjectRepo(store).get(params.projectId);
    if (!project || project.deletedAt) throw Object.assign(new LocalizedError(msg("err.work.projectMissing", { id: params.projectId })), { ysHttpStatus: 404 });
    projectId = project.id;
  }
  const size = imageSize(params.bytes, ext);
  return addGalleryItem(store, params.bytes, {
    media: "image",
    mimeType: GALLERY_UPLOAD_TYPES[ext],
    ...size,
    source: { kind: "photo", projectId, workId: `upload-${randomUUID().slice(0, 13)}`, stage: GALLERY_UPLOAD_STAGE },
    title: name.replace(/\.[^.]+$/, "") || name,
    characterIds: [],
    tags: [GALLERY_UPLOAD_STAGE],
  });
}
