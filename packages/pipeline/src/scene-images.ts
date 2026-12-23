import { GALLERY_ITEM_ID, LocalizedError, msg, type GalleryItem } from "@ys/core";
import type { AssetStore } from "@ys/storage";
import type { PlannedShotState, SceneImageInput, ShotImage } from "./state.ts";
import { readGalleryItems } from "./works.ts";

/*
 * Resmi videoda sahne yapmak (plan §7.11). Yönetmen hazır resimlere uygun çekimi seçer; seçmediğini bu dosya en uygun
 * çekime koyar. Resim çizilmez, hareketlendirilmez ve değiştirilmez: tam ekran, olduğu gibi görünür.
 */

export const SCENE_IMAGES_MAX = 6;
export const SCENE_IMAGE_NOTE_MAX = 200;
/** Yönetmene giden tarifin üst sınırı: uzun çizim tarifleri istemi şişirmesin. */
const ABOUT_MAX = 400;
/** Bu orandan çok kırpılacak resim kırpılmaz, kenarlarında boşlukla sığdırılır. */
const COVER_MIN = 0.7;
const FILM_IMAGES = ["image/png", "image/jpeg", "image/webp"];

/** Yönetmene sunulan hazır resim: `n` istemdeki ve plandaki (`sceneImage`) sıra numarasıdır. */
export interface SceneImage {
  n: number;
  image: ShotImage;
}

const isSceneImage = (item: GalleryItem | undefined): item is GalleryItem => item?.media === "image" && FILM_IMAGES.includes(item.mimeType);

/** İstekteki resim listesini okur: en çok 6, yinelenmeyen, galeride duran resimler. Boş liste yok sayılır. */
export async function readSceneImages(store: AssetStore, raw: unknown, supported: boolean): Promise<SceneImageInput[] | undefined> {
  if (raw === undefined || (Array.isArray(raw) && !raw.length)) return undefined;
  if (!supported) throw new LocalizedError(msg("api.sceneImages.unsupported"));
  if (!Array.isArray(raw) || raw.length > SCENE_IMAGES_MAX) throw new LocalizedError(msg("api.sceneImages.invalid", { max: SCENE_IMAGES_MAX }));
  const images = raw.map((entry: unknown): SceneImageInput => {
    const { itemId, note } = (entry ?? {}) as { itemId?: unknown; note?: unknown };
    if (typeof itemId !== "string" || !GALLERY_ITEM_ID.test(itemId)) throw new LocalizedError(msg("api.sceneImages.missing"));
    if (note !== undefined && (typeof note !== "string" || note.trim().length > SCENE_IMAGE_NOTE_MAX)) throw new LocalizedError(msg("api.sceneImages.note", { max: SCENE_IMAGE_NOTE_MAX }));
    const text = note?.trim();
    return { itemId, ...(text ? { note: text } : {}) };
  });
  if (new Set(images.map((image) => image.itemId)).size !== images.length) throw new LocalizedError(msg("api.sceneImages.invalid", { max: SCENE_IMAGES_MAX }));
  const items = await readGalleryItems(store, images.map((image) => image.itemId));
  if (items.filter(isSceneImage).length !== images.length) throw new LocalizedError(msg("api.sceneImages.missing"));
  return images;
}

/** Galeri kaydını çekimin görseline çevirir; video biçimine yakın resim ekranı doldurur, uzağı kırpılmadan sığdırılır. */
export function shotImageOf(item: GalleryItem, frame: { width: number; height: number }, note?: string): ShotImage {
  const ratio = item.width && item.height ? item.width / item.height / (frame.width / frame.height) : 0;
  const about = [note, item.title, item.prompt].filter(Boolean).join(" · ").slice(0, ABOUT_MAX);
  return { itemId: item.id, key: item.key, mimeType: item.mimeType, fit: Math.min(ratio, 1 / ratio) >= COVER_MIN ? "cover" : "contain", ...(about ? { about } : {}) };
}

/** Tek galeri resmini okur (Önizleme'de çekimin görselini değiştirmek). */
export async function loadShotImage(store: AssetStore, itemId: unknown, frame: { width: number; height: number }): Promise<ShotImage> {
  const [item] = typeof itemId === "string" ? await readGalleryItems(store, [itemId]) : [];
  if (!isSceneImage(item)) throw new LocalizedError(msg("api.sceneImages.missing"));
  return shotImageOf(item, frame);
}

/** Videonun hazır resimleri; o zamandan beri silinmiş resim atlanır, sayısı döner. */
export async function loadSceneImages(store: AssetStore, input: { sceneImages?: SceneImageInput[]; width: number; height: number }): Promise<{ images: SceneImage[]; missing: number }> {
  const asked = input.sceneImages ?? [];
  const items = new Map((await readGalleryItems(store, asked.map((image) => image.itemId))).filter(isSceneImage).map((item) => [item.id, item]));
  const images = asked.flatMap(({ itemId, note }) => (items.has(itemId) ? [shotImageOf(items.get(itemId)!, input, note)] : []));
  return { images: images.map((image, i) => ({ n: i + 1, image })), missing: asked.length - images.length };
}

/** Yönetmene giden liste: numara ve tarif. */
export const pictureBriefs = (images: readonly SceneImage[]) => images.map(({ n, image }) => ({ n, about: image.about ?? "" }));

/** Karşılaştırılan sözcük kökleri: en az dört harfli sözcüklerin ilk beş harfi (Türkçe ekler eşleşmeyi bozmasın). */
const stems = (text: string): Set<string> => new Set((text.toLocaleLowerCase("tr").match(/\p{L}{4,}/gu) ?? []).map((word) => word.slice(0, 5)));

type PlacedShot = Pick<PlannedShotState, "id" | "sceneId" | "description" | "imagePrompt" | "startMs" | "endMs" | "sceneImage">;

/**
 * Resimleri çekimlere yerleştirir: her resim bir kez, her çekime en çok bir resim. Önce yönetmenin seçimi geçerlidir;
 * seçilmeyen (ya da aynı çekimi isteyen ikinci) resim, tarifi ona en çok benzeyen boş çekime gider, benzeyen yoksa en uzun
 * boş çekime. `taken` yerinde kalacak eski yerleşimdir. Çekim kalmazsa artan resim sayısı `left` olarak döner.
 */
export function placeSceneImages(
  shots: readonly PlacedShot[],
  images: readonly SceneImage[],
  { taken = {}, narration = {} }: { taken?: Record<string, ShotImage>; narration?: Record<string, string> } = {},
): { placed: Record<string, ShotImage>; left: number } {
  const placed = { ...taken };
  const waiting = images.filter(({ n, image }) => {
    const shot = shots.find((s) => s.sceneImage === n && !placed[s.id]);
    if (shot) placed[shot.id] = image;
    return !shot;
  });
  let left = 0;
  for (const { image } of waiting) {
    const words = [...stems(image.about ?? "")];
    const score = (shot: PlacedShot) => {
      const own = stems(`${shot.description} ${shot.imagePrompt}`);
      const scene = stems(narration[shot.sceneId] ?? "");
      return words.reduce((sum, word) => sum + (own.has(word) ? 2 : 0) + (scene.has(word) ? 1 : 0), 0);
    };
    const [best] = shots
      .filter((shot) => !placed[shot.id])
      .map((shot) => ({ shot, score: score(shot), ms: shot.endMs - shot.startMs }))
      .sort((a, b) => b.score - a.score || b.ms - a.ms);
    if (best) placed[best.shot.id] = image;
    else left++;
  }
  return { placed, left };
}
