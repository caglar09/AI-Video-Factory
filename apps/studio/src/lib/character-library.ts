import "server-only";
import { cardSlotsOf, isCardApproved, isCardShaky, isCardUsable, missingSlots, type CharacterIdentityCard, type GalleryItem, type SharedCharacter } from "@ys/core";
import { CHARACTER_BANK_ID, CharacterRepository, libraryIdOf, listGallery, listLibraryCharacters } from "@ys/pipeline/light";
import type { CharacterEntry, CharacterPhotoState, CharacterSummary, CharacterVectorState, CharacterWorkRef } from "./character-library-types";
import type { Locale } from "./i18n";
import { scanJobsCached } from "./jobs-hub";
import { getJob, store } from "./server";

/** Çizgi çiziminin depo anahtarı: eski banka kaydının kendisi ya da stüdyo kaydına bağlanan çizim. */
const drawingOf = (character: SharedCharacter): string | undefined => character.vector?.bankKey ?? (character.source.type === "bank" ? character.source.key : undefined);

const PHOTO_BY_WORK: Record<CharacterWorkRef["state"], CharacterPhotoState> = { running: "running", waiting: "waiting", stopped: "stopped", error: "failed" };

/**
 * Tek karakterin kart özeti. Bitmemiş son iş kartın durumunun önüne geçer (yarım kalan iş "Devam et" ister);
 * iş yoksa durum karttan çıkar. Eski 11 resimlik onaylı kart sol görünüm olmadan da "Hazır"dır (`isCardShaky` solu saymaz).
 */
export function characterSummary(character: SharedCharacter, card: CharacterIdentityCard | null, { work, drawing, keyOf }: { work?: CharacterWorkRef; drawing: boolean; keyOf: (id: string) => string | undefined }): CharacterSummary {
  const usable = isCardUsable(card);
  const approved = isCardApproved(card);
  const cardState: CharacterPhotoState = !usable ? "none" : approved && !isCardShaky(card!) ? "ready" : "incomplete";
  const vectorKey = drawingOf(character);
  const vector: CharacterVectorState = vectorKey ? "ready" : drawing ? "drawing" : "none";
  const slots = card ? cardSlotsOf(card) : [];
  const front = (slots.find((slot) => slot.slotId === "front") ?? slots.find((slot) => slot.slotId === "right"))?.itemId;
  const frontKey = front ? keyOf(front) : undefined;
  const photoKey = character.referenceItemIds[0] ? keyOf(character.referenceItemIds[0]) : undefined;
  const image = frontKey ?? vectorKey ?? photoKey;
  return {
    photo: work ? PHOTO_BY_WORK[work.state] : cardState,
    vector,
    approved,
    usable,
    missing: card ? missingSlots(card, "full").length : 0,
    ...(work ? { work } : {}),
    ...(image ? { image } : {}),
    ...(image && !frontKey && image === vectorKey ? { drawn: true } : {}),
    // Video aracı karakteri çizgi çiziminin kimliğiyle seçer (eski banka kaydında bu, kaydın kendi kimliğidir).
    ...(vectorKey ? { videoId: libraryIdOf(vectorKey) } : {}),
  };
}

/**
 * Karakterler sayfasının ve `GET /api/characters/all`'ın listesi: banka ve stüdyo kayıtları depoda kimlikle birleşir
 * (`CharacterRepository.list`, aynı adlı iki kayıt iki kart kalır), her birine kart, özet, rol ve seri eklenir.
 */
export async function loadCharacterLibrary(locale: Locale): Promise<CharacterEntry[]> {
  const storage = store();
  const repository = new CharacterRepository(storage);
  const [characters, gallery, library, scan] = await Promise.all([
    repository.list(),
    listGallery(storage).catch(() => [] as GalleryItem[]),
    listLibraryCharacters(storage),
    // İş taraması okunamazsa kartlar yine karttan çizilir.
    scanJobsCached(locale).catch(() => undefined),
  ]);
  const keyOf = new Map(gallery.map((item) => [item.id, item.key]));
  // Karakterin en yeni karakter işi; bitmişse kartın kendi durumu geçerlidir.
  const works = new Map<string, CharacterWorkRef | null>();
  for (const item of [...(scan?.items ?? [])].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const work = scan!.sources.get(`${item.projectId ?? ""}/${item.id}`)?.work;
    if (item.kind !== "character" || !work || typeof work.input.characterId !== "string") continue;
    works.set(work.input.characterId, item.cardState === "done" ? null : { id: work.id, projectId: work.projectId, state: item.cardState, ...(item.gate ? { gate: item.gate } : {}) });
  }
  const bank = getJob(CHARACTER_BANK_ID);
  const drawingFor = bank?.status === "running" ? bank.bankForm?.characterId : undefined;
  const byKey = new Map(library.map((item) => [item.key, item]));
  return Promise.all(characters.map(async (character): Promise<CharacterEntry> => {
    const identityCard = await repository.getIdentityCard(character.id);
    const legacy = byKey.get(drawingOf(character) ?? "");
    const work = works.get(character.id) ?? undefined;
    const summary = characterSummary(character, identityCard, { work, drawing: drawingFor === character.id, keyOf: (id) => keyOf.get(id) });
    return {
      ...character,
      identityCard,
      summary,
      ...(legacy?.role ? { role: legacy.role } : {}),
      ...(legacy?.mascotOf.length ? { series: legacy.mascotOf } : {}),
    };
  }));
}
