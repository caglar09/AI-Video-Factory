import sharp from "sharp";
import type { RefInput } from "@ys/media-gateway";
import { CharacterRepository } from "./characters.ts";
import { listGallery, ProjectRepo } from "./works.ts";
import { CharacterWorkInput, isCardUsable, isUploadItem, LocalizedError, msg, usableSlotsOf, type CharacterIdentityCard, type GalleryItem } from "@ys/core";
import type { AssetStore } from "@ys/storage";

/** Kimlik kartından bir görsel: hangi yuvadan geldiği ve baytları. */
export interface CardImage {
  /** front | side (eski yan) | right | left | back | expression-N | pose-N | custom-N */
  slot: string;
  /** Yuvanın okunur adı (ön, happy, walking…). */
  label: string;
  /** Özel görünümün kullanıcı tarifi. */
  description?: string;
  kind: "view" | "expression" | "pose" | "custom";
  key: string;
  mimeType: string;
  bytes: Uint8Array;
}

export interface CardCharacter {
  /** Karakter kaydının kimliği (SharedCharacter). */
  id: string;
  name: string;
  description: string;
  distinctive: string[];
  images: CardImage[];
  /** Karakterin kayıtlı görsel stili (varsa bölümün stili yerine kare isteminde kullanılır: "stili karttan kilitle"). */
  artStyle?: string;
}

/** Sağlayıcıya giden referansın uzun kenarı: büyük PNG'ler bazı sağlayıcılarda boyut sınırına takılır. */
export const REF_MAX_SIDE = 1024;
/** Karakter sayfasının her paneli ve sayfanın en çok genişliği. */
export const SHEET = { panelHeight: 768, maxWidth: 2048, quality: 88, perCharacter: 3, background: "#ffffff" } as const;
/** Referans sınırı bilinmiyorsa (sağlayıcı yok ya da sınırsız) varsayılan bütçe. */
export const DEFAULT_REF_LIMIT = 3;

const SIDE = /\b(profile|side view|side-on|from the side|in profile|sideways)\b|yandan|profil/i;
/**
 * Sağ/sol yalnız görünüşü anlatan kalıplardan okunur: "masanın solunda", "soldan sağa yürür", "soldan vuran ışık" yön
 * istemez. Emin olunamayan ifade (yalın "soldan", "from his left") yönsüz kalır: yanlış yön yüzü referanstan düşürebilir.
 */
const towards = (side: "left" | "right", turkish: string) => {
  const english = [
    `${side} profile`, `${side}[- ]side view`, `${side} side,? in profile`,
    `(seen|viewed|shot|filmed) from (the |his |her |their )?${side}`,
    // "facing right into the camera": buradaki "right" yön değil.
    `(facing (screen[- ])?${side}|${side}[- ]facing)(?!\\s+(into|at|in front|towards?)\\b)`,
    `turned to (the |his |her |their )?${side}(?!\\s+(hand|arm|leg|foot|eye|ear|shoulder|of)\\b)`,
  ].map((pattern) => `${pattern}\\b`);
  // Türkçe ekler sözcüğe bitişik: sonda sınır aranmaz.
  const local = [
    `${turkish} profil`,
    `${turkish} yandan(?!\\s+(vuran|gelen|düşen|süzülen|aydınlat))`,
    `${turkish}a (dönük|bak)`,
    `${turkish}dan (görün|çekim|çekil|bakınca|bakış)`,
  ];
  // Baştaki sınır Türkçe harfleri de tanır ("parasoldan" sol sayılmaz).
  return new RegExp(`(?<![\\p{L}\\p{N}])(${[...english, ...local].join("|")})`, "iu");
};
const LEFT = towards("left", "sol");
const RIGHT = towards("right", "sağ");
const BACK = /\b(from behind|seen from behind|back to (the )?camera|rear view|walking away|walks? away|turned away)\b|arkadan/i;
const FRONT = /\b(close-?up|portrait|facing (the )?camera|looks? (at|into) the camera|front view|looking at the camera)\b|yakın plan/i;
/** Kart ifadeleri (happy, sad, angry, surprised) ve yaygın eş anlamlıları. */
const MOOD_WORDS: Record<string, RegExp> = {
  happy: /\b(happy|smil\w*|laugh\w*|cheer\w*|joy\w*|delight\w*|grin\w*)\b/i,
  sad: /\b(sad|cry\w*|tears?|grie\w*|sorrow\w*|melanchol\w*|upset)\b/i,
  angry: /\b(angry|anger|furious|shout\w*|yell\w*|rage|frown\w*|annoyed)\b/i,
  surprised: /\b(surpris\w*|shock\w*|astonish\w*|gasp\w*|startl\w*|amaz\w*)\b/i,
};
const POSE_WORDS: Record<string, RegExp> = {
  standing: /\b(stand\w*)\b/i,
  walking: /\b(walk\w*|stroll\w*|stride\w*|march\w*)\b/i,
  sitting: /\b(sit\w*|seated)\b/i,
  gesturing: /\b(gestur\w*|point\w*|explain\w*|wav\w*)\b/i,
};

/** Özel görünüm tarifinde eşleşme sayılmayan sık sözcükler. */
const COMMON_WORDS = new Set(["with", "from", "that", "this", "into", "over", "their", "view", "shot", "look", "character", "person", "wearing"]);
const wordsOf = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** Özel görünüm: adının bütün sözcükleri ya da tarifinin iki anlamlı sözcüğü çekim açıklamasında geçiyor mu. */
function customMatches(image: CardImage, hint: ReadonlySet<string>): boolean {
  const name = wordsOf(image.label);
  if (name.length && name.every((word) => hint.has(word))) return true;
  const told = new Set(wordsOf(image.description ?? "").filter((word) => word.length >= 4 && !COMMON_WORDS.has(word)));
  return [...told].filter((word) => hint.has(word)).length >= 2;
}

/** Çekim açıklamasına göre kart görsellerinin sırası: en uygun ilk (görünüş, ifade, poz, özel). Eşit puanda kart sırası korunur. */
export function rankCardImages(images: readonly CardImage[], hint: string): CardImage[] {
  const text = hint ?? "";
  // Sağ/sol ayrımı yalnız yeni kartta: eski kartın sırası (yalnız "side") değişmez.
  const slots = new Set(images.map((image) => image.slot));
  const twoSided = slots.has("left") || slots.has("right");
  const left = twoSided && LEFT.test(text);
  const right = twoSided && RIGHT.test(text);
  const side = SIDE.test(text) || left || right;
  const back = BACK.test(text);
  const front = FRONT.test(text);
  const wanted = left && !right ? "left" : "right";
  const hasWanted = wanted === "left" ? slots.has("left") : slots.has("right") || slots.has("side");
  const words = new Set(wordsOf(text));
  const score = (image: CardImage): number => {
    if (image.kind === "view") {
      if (image.slot === "side" || image.slot === "right" || image.slot === "left") {
        if (!side) return image.slot === "left" ? 0.25 : 0.6;
        // İstenen yön yoksa öteki yan görünüş kullanılır.
        return !hasWanted || (image.slot === "left") === (wanted === "left") ? 4 : 0.25;
      }
      if (image.slot === "back") return back ? 4 : 0.3;
      return side || back ? 1 : front ? 3 : 2;
    }
    if (image.kind === "custom") return customMatches(image, words) ? 3.6 : 0.05;
    const table = image.kind === "expression" ? MOOD_WORDS : POSE_WORDS;
    const matched = table[image.label.toLowerCase()]?.test(text) ?? false;
    // Yan/arka çekimde ön ifade görseli yanıltır; yalnız ön ya da belirsiz çekimde öne geçer.
    if (image.kind === "expression") return matched && !side && !back ? 3.5 : 0.2;
    return matched ? 2.5 : 0.1;
  };
  return images.map((image, index) => ({ image, index, score: score(image) })).sort((a, b) => b.score - a.score || a.index - b.index).map((x) => x.image);
}

/** Referansı sağlayıcıya göndermeden önce küçültür (uzun kenar `REF_MAX_SIDE`) ve JPEG yapar; çıktı kesindir (önbellek anahtarı sabit kalır). */
export async function shrinkRef(bytes: Uint8Array): Promise<{ bytes: Uint8Array; mimeType: string }> {
  const out = await sharp(bytes, { limitInputPixels: 67_108_864 })
    .rotate()
    .flatten({ background: SHEET.background })
    .resize({ width: REF_MAX_SIDE, height: REF_MAX_SIDE, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: SHEET.quality })
    .toBuffer();
  return { bytes: new Uint8Array(out), mimeType: "image/jpeg" };
}

/** Birkaç görseli yan yana tek JPEG sayfaya birleştirir (aynı yükseklik, beyaz zemin); sayfa `SHEET.maxWidth`'i aşmaz. */
export async function joinSheet(images: readonly Uint8Array[]): Promise<{ bytes: Uint8Array; mimeType: string }> {
  const panels = await Promise.all(
    images.map(async (bytes) => {
      const flat = await sharp(bytes, { limitInputPixels: 67_108_864 })
        .rotate()
        .flatten({ background: SHEET.background })
        .resize({ height: SHEET.panelHeight, fit: "inside", withoutEnlargement: false })
        .toBuffer();
      const meta = await sharp(flat).metadata();
      return { input: flat, width: meta.width! };
    }),
  );
  const width = panels.reduce((sum, p) => sum + p.width, 0);
  let x = 0;
  const layers = panels.map((p) => {
    const layer = { input: p.input, left: x, top: 0 };
    x += p.width;
    return layer;
  });
  let sheet = sharp({ create: { width, height: SHEET.panelHeight, channels: 3, background: SHEET.background } }).composite(layers);
  if (width > SHEET.maxWidth) sheet = sharp(await sheet.png().toBuffer()).resize({ width: SHEET.maxWidth });
  return { bytes: new Uint8Array(await sheet.jpeg({ quality: SHEET.quality }).toBuffer()), mimeType: "image/jpeg" };
}

export interface ShotRefPlan {
  refs: RefInput[];
  /** İstem metni: referansların sırası ve her birinin işi. */
  text: string;
  /** Neyin nasıl gönderildiği (günlük ve Stüdyo için). */
  summary: { mode: "single" | "sheet" | "shared-sheet"; limit: number; sent: number; items: string[]; locationDropped: boolean };
}

export interface ShotRefInput {
  characters: { alias: string; card: CardCharacter }[];
  location?: { name: string; bytes: Uint8Array; mimeType: string };
  /** Çekimin görsel açıklaması (görünüş ve ifade seçimi için). */
  hint: string;
  /** Sağlayıcının referans sınırı. */
  limit: number;
}

const CHAR_RULE = "keep face, hair, body and clothing exactly as in the reference";
const SHEET_RULE = "a reference sheet of the same person from several angles: draw one single new scene, never the sheet itself";

/**
 * Bir çekimin referanslarını sağlayıcı sınırına sığdırır.
 * - Sınır 2+ ve karakterler sığıyorsa: karakter başına en uygun görsel; kalan yuvalar önce mekâna, sonra ikinci görünüşe.
 *   Mekâna yuva kalmazsa metinle anlatılır.
 * - Sınır 1 ve tek karakter: karakterin en uygun 2-3 görseli tek sayfada (mekân yalnız metinle).
 * - Karakterler sığmıyorsa: hepsi tek ortak sayfada, soldan sağa istem sırasıyla.
 * Hepsi küçültülür (`REF_MAX_SIDE`).
 */
export async function planShotRefs(input: ShotRefInput): Promise<ShotRefPlan> {
  const limit = Math.max(1, Math.floor(input.limit));
  const chars = input.characters.filter((c) => c.card.images.length > 0);
  const ranked = chars.map((c) => ({ ...c, picks: rankCardImages(c.card.images, input.hint) }));
  const refs: RefInput[] = [];
  const parts: string[] = [];
  const items: string[] = [];
  let mode: ShotRefPlan["summary"]["mode"] = "single";
  let locationDropped = Boolean(input.location);

  const push = (role: RefInput["role"], file: { bytes: Uint8Array; mimeType: string }, label: string) => {
    refs.push({ role, bytes: file.bytes, mimeType: file.mimeType });
    parts.push(`[${refs.length}] ${label}`);
  };

  const locationRef = async () => {
    push("location", await shrinkRef(input.location!.bytes), `${input.location!.name} (location: keep architecture, materials and props)`);
    items.push(`location:${input.location!.name}`);
    locationDropped = false;
  };

  if (ranked.length === 0) {
    if (input.location) await locationRef();
  } else if (limit >= 2 && ranked.length <= limit) {
    // Her karakter için en uygun görsel; kalan yuvalar önce mekâna, sonra ikinci/üçüncü görünüşe gider.
    let free = limit - ranked.length - (input.location ? 1 : 0);
    const chosen = ranked.map((c) => [c.picks[0]!]);
    for (let round = 1; free > 0 && round < SHEET.perCharacter; round++) {
      for (const [index, c] of ranked.entries()) {
        const next = c.picks[round];
        if (free > 0 && next) {
          chosen[index]!.push(next);
          free -= 1;
        }
      }
    }
    for (const [index, c] of ranked.entries()) {
      for (const image of chosen[index]!) {
        push("character", await shrinkRef(image.bytes), `${c.alias} (character: ${CHAR_RULE}; ${image.label} ${image.kind === "custom" ? "look" : image.kind})`);
        items.push(`${c.card.id}:${image.slot}`);
      }
    }
    // Karakterlerden sonra yuva kaldıysa mekân; kalmadıysa metinle anlatılır.
    if (input.location && limit > refs.length) await locationRef();
  } else if (ranked.length === 1) {
    mode = "sheet";
    const c = ranked[0]!;
    const picks = c.picks.slice(0, SHEET.perCharacter);
    push("character", await joinSheet(picks.map((p) => p.bytes)), `${c.alias} (${SHEET_RULE}; ${CHAR_RULE})`);
    items.push(...picks.map((p) => `${c.card.id}:${p.slot}`));
  } else {
    mode = "shared-sheet";
    const picks = ranked.flatMap((c) => c.picks.slice(0, 2));
    const order = ranked.map((c, i) => `panel group ${i + 1} = ${c.alias}`).join(", ");
    push("character", await joinSheet(picks.map((p) => p.bytes)), `a reference sheet of several people, left to right: ${order} (${SHEET_RULE}; ${CHAR_RULE})`);
    items.push(...ranked.flatMap((c) => c.picks.slice(0, 2).map((p) => `${c.card.id}:${p.slot}`)));
  }
  const text = parts.length ? `Reference images in order: ${parts.join("; ")}. Do not add watermarks, logos or "AI generated" labels.` : "";
  return { refs, text, summary: { mode, limit, sent: refs.length, items, locationDropped } };
}

/** Karakterin gerçekçi görünümündeki görselleri (görünüşler, ifadeler, pozlar) galeriden yükler; kart yoksa ya da ön görünüşü yoksa yerelleştirilmiş hata. */
export async function loadCardCharacter(store: AssetStore, characterId: string): Promise<CardCharacter> {
  const repo = new CharacterRepository(store);
  const character = await repo.get(characterId);
  if (!character) throw new LocalizedError(msg("err.character.notFound", { id: characterId }));
  const card = await repo.getIdentityCard(characterId);
  // Taslak görünüm de kullanılabilir (onay zorunlu değil); ama en az ön görünüşü olmalı.
  if (!isCardUsable(card)) throw new LocalizedError(msg("err.card.notReady", { name: character.name }));
  const slots = cardSlots(card!);
  const gallery = new Map((await listGallery(store)).map((item) => [item.id, item]));
  const images: CardImage[] = [];
  for (const slot of slots) {
    const item = gallery.get(slot.itemId);
    const bytes = item && (await store.get(item.key));
    if (!item || !bytes) {
      // Ön görünüş yoksa karakter kullanılamaz (hata karakterin adını söyler); eksik yan/arka/ifade/poz görseli atlanır.
      if (slot.slot === "front") throw new LocalizedError(msg("err.card.notReady", { name: character.name }));
      continue;
    }
    images.push({ slot: slot.slot, label: slot.label, ...(slot.description ? { description: slot.description } : {}), kind: slot.kind, key: item.key, mimeType: item.mimeType, bytes });
  }
  const front = gallery.get(slots.find((slot) => slot.slot === "front")!.itemId)!;
  const artStyle = await lockStyleOf(store, character, front);
  return { id: character.id, name: character.name, description: character.description, distinctive: character.distinctive, images, ...(artStyle ? { artStyle } : {}) };
}

/**
 * Videoda bölüm stilinin yerine geçen stil, karttaki resimlerin çizildiği stildir: fotoğraf olan resimlere karakterin
 * çizim stili yazılmaz. Karakterde kayıtlı stil yoksa bölümün stili kalır. Ön görünüşü çizen işin stili kazanır; resmin
 * hangi işten geldiği bilinmiyorsa kayıtlı stil geçer.
 */
async function lockStyleOf(store: AssetStore, character: { artStyle?: string }, front: GalleryItem): Promise<string | undefined> {
  const saved = character.artStyle?.trim();
  // Yüklenen fotoğraf çizim değildir.
  if (!saved || isUploadItem(front)) return undefined;
  const work = await new ProjectRepo(store).getWork(front.source.projectId, front.source.workId).catch(() => null);
  const input = work?.kind === "character" ? CharacterWorkInput.safeParse(work.input).data : undefined;
  if (!input) return saved;
  if (input.photoLook === "realistic") return undefined;
  if (input.artStyle !== undefined) return input.artStyle || undefined;
  return input.photoLook || input.stylePackId || input.customStyleId ? saved : undefined;
}

/** Kartın referans olabilen yuvaları kullanım sırasıyla: yönler, ifadeler, pozlar, özel görünümler. */
export function cardSlots(card: CharacterIdentityCard): { slot: string; label: string; description?: string; kind: CardImage["kind"]; itemId: string }[] {
  return usableSlotsOf(card).map((s) => ({
    // Eski yan görünüş "side" adını korur: kayıtlı referans planları ve sıralama aynı kalır.
    slot: s.slotId === "right" && s.label === "side" ? "side" : s.slotId,
    label: s.label,
    ...(s.description ? { description: s.description } : {}),
    kind: s.group === "direction" ? "view" : s.group,
    itemId: s.itemId,
  }));
}
