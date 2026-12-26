import "server-only";
import { cardSlotsOf, drawingKeyOf, isCardApproved, isCardShaky, isCardUsable, isDrawnCharacter, type GalleryItem } from "@ys/core";
import { STYLE_CUSTOM, stylePackOf } from "@ys/core/styles";
import { CharacterRepository, libraryIdOf, listCustomStyles, listGallery, listLibraryCharacters, listSeries, ProjectRepo, projectDefaults, summarizeSeries } from "@ys/pipeline/light";
import type { StudioCharacter, StudioDrawing, StudioProject, VideoChoices } from "../app/studio/types";
import type { RefItem } from "../ui/kit/reference-drop";
import type { Locale } from "./i18n";
import { scanJobsCached } from "./jobs-hub";
import { loadCastCharacters, loadVoiceServices } from "./series-screen";
import { repo, store } from "./server";

/**
 * Stüdyo'nun sunucu verisi: seçicideki projeler ve varsayılanları, karakter kutuları (kart durumu, §7.8).
 * Karakter kutusunun durumu kartından ve süren ya da hata veren karakter işinden çıkar. `video`, video panelinin
 * seçimleridir: kaydedilmiş kendi stilleri ve seriler, diyalog için seri kayıtları, çizimler ve ses servisleri.
 */
export async function loadStudioData(locale: Locale): Promise<{ projects: StudioProject[]; characters: StudioCharacter[]; video: VideoChoices; refOf: (id: string) => RefItem | undefined }> {
  const storage = store();
  const characterRepo = new CharacterRepository(storage);
  const [scan, records, list, gallery, library, styles, episodes, cast, seriesRecords, services] = await Promise.all([
    scanJobsCached(locale),
    new ProjectRepo(storage).list(),
    characterRepo.list().catch(() => []),
    listGallery(storage).catch(() => [] as GalleryItem[]),
    listLibraryCharacters(storage).catch(() => []),
    listCustomStyles(storage).catch(() => []),
    repo().summaries().catch(() => ({ episodes: [] })),
    loadCastCharacters(),
    listSeries(storage).catch(() => []),
    // Servis listesi kurulamazsa diyalog formu "ses servisi yok" der; Stüdyo açılır.
    Promise.resolve().then(loadVoiceServices).catch(() => []),
  ]);
  // Çizgi videoda kullanılabilen çizimler: stili hâlâ kurulabilenler (paketi kalkmış çizim seçilemez).
  const drawings = new Map(library.flatMap(({ id, key, pack, lineStyle, figurePreview, mascotOf }): [string, StudioDrawing][] =>
    pack && stylePackOf(pack) ? [[id, { id, pack, lineStyle, image: `/api/assets/${figurePreview ?? key}`, mascotOf }]] : []));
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
    // Ana resmin seçilmesini bekleyen iş de "Hazırlanıyor"dur, hata değil.
    // Yalnız çizgi çizimi olan karakterin görünüm işi hiç olmamıştır: hata değil, "yalnız çizgi videoda".
    const drawingOnly = work !== "error" && work !== "stopped" && Boolean(character.vector || character.source.type === "bank");
    const state = usable ? (isCardApproved(card) && !isCardShaky(card!) ? "ready" : "incomplete")
      : work === "running" || work === "waiting" ? "preparing" : drawingOnly ? "drawn" : "failed";
    const drawn = drawings.get(character.vector ? libraryIdOf(character.vector.bankKey) : character.id);
    // Çizim karakterinin resmi, fotoğraf görünümü olsa da çizimidir.
    const image = isDrawnCharacter(character) ? drawn?.image ?? `/api/assets/${drawingKeyOf(character)}` : key && `/api/assets/${key}`;
    const style = character.customStyleId ? { style: STYLE_CUSTOM, customStyleId: character.customStyleId }
      : character.stylePack && stylePackOf(character.stylePack) ? { style: character.stylePack } : {};
    return { id: character.id, name: character.name, ...(image ? { image } : {}), state, usable, order, ...(drawn ? { drawn } : {}), ...style };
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
      ...(defaults.customStyleId ? { defaultCustomStyleId: defaults.customStyleId } : {}),
      ...(defaults.characterIds?.length ? { defaultCharacterIds: defaults.characterIds } : {}),
      ...(defaults.aspect ? { aspect: defaults.aspect } : {}),
      ...(defaults.lang ? { lang: defaults.lang } : {}),
      ...(defaults.voiceId !== undefined ? { voiceId: defaults.voiceId } : {}),
      ...(defaults.look ? { look: defaults.look } : {}),
    };
  });
  const images = new Map(gallery.filter((item) => item.media === "image").map((item) => [item.id, item]));
  const refOf = (id: string): RefItem | undefined => {
    const item = images.get(id);
    return item && { id: item.id, image: `/api/assets/${item.key}`, ...(item.title ? { title: item.title.slice(0, 120) } : {}) };
  };
  const video: VideoChoices = {
    customs: styles.map(({ id, recipe }) => ({ id, name: recipe.name, palette: recipe.palette, ...(recipe.realistic ? { realistic: true } : {}) })),
    series: summarizeSeries(episodes.episodes.filter((episode) => episode.input.topic !== "render demo")),
    dialogue: { cast, series: seriesRecords, services },
  };
  return { projects, characters, video, refOf };
}
