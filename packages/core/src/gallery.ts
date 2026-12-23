import { z } from "zod";
import { WORK_KINDS } from "./work-kinds.ts";

export const GALLERY_ITEM_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const GalleryMedia = z.enum(["image", "svg", "video", "audio", "model3d", "atlas"]);
export type GalleryMedia = z.infer<typeof GalleryMedia>;

export const GalleryItem = z.object({
  id: z.string().min(1),
  media: GalleryMedia,
  key: z.string().regex(/^gallery\/blobs\/[a-f0-9]{64}\.[a-z0-9]+$/),
  mimeType: z.string().min(1),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  durationMs: z.number().nonnegative().optional(),
  bytes: z.number().int().nonnegative(),
  source: z.object({ kind: z.enum(WORK_KINDS), projectId: z.string().min(1), workId: z.string().min(1), stage: z.string().min(1) }),
  title: z.string().optional(),
  prompt: z.string().optional(),
  stylePack: z.string().optional(),
  characterIds: z.array(z.string()),
  tags: z.array(z.string()),
  providerId: z.string().optional(),
  costMicros: z.number().int().nonnegative().optional(),
  /** Servis fiyat bildirmiyor: `costMicros` 0 "ücretsiz" demek değildir. */
  priceKnown: z.literal(false).optional(),
  parentId: z.string().optional(),
  /** Videodan alınan kare (F20): hangi videonun kaçıncı saniyesi. */
  video: z.object({ episodeId: z.string().min(1), atSec: z.number().nonnegative(), output: z.literal("short").optional() }).optional(),
  createdAt: z.string().datetime(),
});
export type GalleryItem = z.infer<typeof GalleryItem>;

/** Kullanıcının yüklediği resmin kaydındaki aşama adı (F9): bir üretimin çıktısı değildir, işi yoktur. */
export const GALLERY_UPLOAD_STAGE = "upload";

/**
 * Kayıt bir yükleme mi (üretim değil)? Tekrar üretme, "Buna benzer" ve iş sayfası bağlantısı yüklenen resimde gösterilmez
 * (F11, F24). Planın `source: "upload"` yazımı şemaya uymaz (`source.kind` bir iş türüdür), işaret `source.stage`'dedir.
 */
export const isUploadItem = (item: Pick<GalleryItem, "source">): boolean => item.source.stage === GALLERY_UPLOAD_STAGE;
