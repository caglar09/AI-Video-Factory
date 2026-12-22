import "server-only";
import { cardSlotsOf, isCardApproved, isCardShaky, isCardUsable, type GalleryItem } from "@ys/core";
import { CharacterRepository, listGallery, loadStyleSamples, ProjectRepo, projectDefaults } from "@ys/pipeline/light";
import type { StudioCharacter, StudioProject } from "../app/studio/types";
import type { RefItem } from "../ui/kit/reference-drop";
import type { StyleSamples } from "../ui/kit/style-picker";
import type { Locale } from "./i18n";
import { scanJobsCached } from "./jobs-hub";
import { store } from "./server";

/**
 * Stüdyo'nun sunucu verisi: seçicideki projeler ve varsayılanları, karakter kutuları (kart durumu, §7.8) ve stil örnekleri.
 * Karakter kutusunun durumu kartından ve süren ya da hata veren karakter işinden çıkar.
 */
export async function loadStudioData(locale: Locale): Promise<{ projects: StudioProject[]; characters: StudioCharacter[]; samples: StyleSamples; refOf: (id: string) => RefItem | undefined }> {
  const storage = store();
  const characterRepo = new CharacterRepository(storage);
  const [scan, records, list, gallery, samples] = await Promise.all([
    scanJobsCached(locale),
    new ProjectRepo(storage).list(),
    characterRepo.list().catch(() => []),
    listGallery(storage).catch(() => [] as GalleryItem[]),
    loadStyleSamples(storage).catch(() => ({})),
  ]);
  const keyOf = new Map(gallery.map((item) => [item.id, item.key]));
  // Karakter işinin en yeni kartı: süren iş "Hazırlanıyor", hata veren iş "Hata" demektir.
  const works = new Map<string, string>();
  for (const item of [...scan.items].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const work = scan.sources.get(`${item.projectId ?? ""}/${item.id}`)?.work;
    if (item.kind === "character" && typeof work?.input.characterId === "string") works.set(work.input.characterId, item.cardState);
  }
  // Son değişen önce; eski kayıtlarda tarih olmayabilir.
  const changed = (character: (typeof list)[number]) => character.updatedAt ?? character.createdAt ?? "";
  const sorted = [...list].sort((a, b) => changed(b).localeCompare(changed(a)));
  const characters = await Promise.all(sorted.map(async (character, order): Promise<StudioCharacter> => {
    const card = await characterRepo.getIdentityCard(character.id).catch(() => null);
    const front = card ? cardSlotsOf(card).find((slot) => slot.slotId === "front")?.itemId : undefined;
    const key = (front && keyOf.get(front)) || keyOf.get(character.referenceItemIds[0] ?? "");
    const usable = isCardUsable(card);
    const work = works.get(character.id);
    const state = usable ? (isCardApproved(card) && !isCardShaky(card!) ? "ready" : "incomplete") : work === "running" ? "preparing" : "failed";
    return { id: character.id, name: character.name, ...(key ? { image: `/api/assets/${key}` } : {}), state, usable, order };
  }));
  const imageOf = new Map(characters.map((character) => [character.id, character.image]));
  const shown = new Set(scan.projects?.map((project) => project.id));
  const projects = records.filter((project) => shown.has(project.id)).map((project): StudioProject => {
    const defaults = projectDefaults(project);
    const image = defaults.characterIds?.map((id) => imageOf.get(id)).find(Boolean);
    return {
      id: project.id,
      name: project.name,
      ...(image ? { image } : {}),
      ...(defaults.stylePack ? { defaultStylePackId: defaults.stylePack } : {}),
      ...(defaults.characterIds?.length ? { defaultCharacterIds: defaults.characterIds } : {}),
      ...(defaults.aspect ? { aspect: defaults.aspect } : {}),
    };
  });
  const images = new Map(gallery.filter((item) => item.media === "image").map((item) => [item.id, item]));
  const refOf = (id: string): RefItem | undefined => {
    const item = images.get(id);
    return item && { id: item.id, image: `/api/assets/${item.key}`, ...(item.title ? { title: item.title.slice(0, 120) } : {}) };
  };
  return { projects, characters, samples, refOf };
}
