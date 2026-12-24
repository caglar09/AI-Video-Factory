import "server-only";
import { cardSlotsOf, type GalleryItem, type SharedCharacter, type WorkKindId } from "@ys/core";
import {
  CharacterRepository, galleryEntries, isAutoVideoProject, isListedProject, libraryIdOf, membershipIndex, ProjectRepo, readGalleryItems, seriesOf,
  type EpisodeSummary, type GalleryIndexItem, type Project,
} from "@ys/pipeline/light";
import { getJson } from "@ys/storage";
import { characterSummary } from "./character-library";
import type { Locale } from "./i18n";
import { scanJobsCached } from "./jobs-hub";
import { episodeStyle } from "./library";
import { pageRows, searchText, type LibraryRow } from "./library-query";
import { NO_PROJECT, type LibraryData, type LibraryEntry, type LibraryOptions, type LibraryQuery } from "./library-types";
import { characterHref, model3dThumbHref, resultHref, videoHref } from "./routes";
import { store } from "./server";

/** Galerideki tür (çip) karşılıkları; karakter çipi karakter kayıtlarını gösterir, görünüm resimleri yalnız istenince. */
const GALLERY_KINDS: Record<Exclude<LibraryQuery["kind"], "all">, WorkKindId[]> = {
  video: ["video"], photo: ["photo"], character: ["character"], "game-asset": ["game-asset"], model3d: ["model3d"],
};
const UPLOAD_WORK = "upload-";

/** Listede adıyla görünen projeler: sistem projesi, silinmiş ve eski gizli otomatik proje "projesiz" sayılır. */
async function shownProjects(repo: ProjectRepo): Promise<Project[]> {
  const listed = (await repo.list()).filter(isListedProject);
  const flags = await Promise.all(listed.map(async (project) => project.kind === "standard" || !isAutoVideoProject(project, await repo.listWorks(project.id))));
  return listed.filter((_, at) => flags[at]);
}

/** Tarih süzgeci: başlangıç günü dahil, bitiş günü dahil (galeri sorgusuyla aynı kural). */
const inDays = (at: string, query: LibraryQuery): boolean => (!query.from || at >= query.from) && (!query.to || at.slice(0, 10) <= query.to);

interface Row extends LibraryRow {
  build: () => LibraryEntry | Promise<LibraryEntry>;
  /** Galeri satırı: kaydı sayfa seçildikten sonra okunur. */
  item?: string;
}

/**
 * Kütüphanenin bir sayfası ve süzgeç seçenekleri. Galeri satırları kayıt okumadan süzülür; kayıtlar yalnız gösterilecek
 * sayfa için okunur. Bitmiş videolar İşler taramasından (aynı kısa bellek), karakterler depodan gelir. Üyelik her
 * istekte taze okunur: bağlamadan sonra kartın proje satırı hemen doğru çıkar.
 */
export async function loadLibrary(locale: Locale, query: LibraryQuery): Promise<LibraryData> {
  const storage = store();
  const projectRepo = new ProjectRepo(storage);
  const characterRepo = new CharacterRepository(storage);
  const wantVideos = query.kind === "all" || query.kind === "video";
  const wantCharacters = !query.uploads && (query.kind === "all" || query.kind === "character");
  const [projects, index, characters, gallery, scan] = await Promise.all([
    shownProjects(projectRepo),
    membershipIndex(storage),
    characterRepo.list(),
    galleryEntries(storage, { characterId: query.character, stylePack: query.style }),
    scanJobsCached(locale),
  ]);
  const shown = new Set(projects.map((project) => project.id));
  const visible = (ids: string[]) => ids.filter((id) => shown.has(id));
  const names = new Map(projects.map((project) => [project.id, project.name]));
  const characterNames = new Map(characters.map((character) => [character.id, character.name]));
  const term = query.q ? searchText(query.q) : undefined;
  const matches = (text: string, ids: string[]) => !term || searchText(text).includes(term) || ids.some((id) => searchText(names.get(id)!).includes(term));
  const inProject = (ids: string[]) => !query.project || (query.project === NO_PROJECT ? ids.length === 0 : ids.includes(query.project));

  const rows: Row[] = [];
  // Galeri: türe, yüklemeye, projeye ve aramaya göre süzülür; kayıt sonra yalnız sayfadakiler için okunur.
  const galleryKinds = query.kind === "all"
    ? (["photo", "game-asset", "model3d", "video", ...(query.views ? ["character" as const] : [])] as WorkKindId[])
    : query.kind === "character" && !query.views ? [] : GALLERY_KINDS[query.kind];
  let records = new Map<string, GalleryItem>();
  for (const entry of gallery.entries) {
    if (!galleryKinds.includes(entry.kind) || !inDays(entry.createdAt, query) || query.series) continue;
    if (query.uploads && !entry.workId.startsWith(UPLOAD_WORK)) continue;
    const ids = visible(index.itemProjects({ id: entry.id, source: { projectId: entry.projectId, workId: entry.workId } }));
    const people = entry.characterIds.map((id) => characterNames.get(id) ?? id).join(" ");
    if (!inProject(ids) || !matches(`${entry.searchText} ${people}`, ids)) continue;
    rows.push({ uid: entry.id, at: entry.createdAt, title: entry.name, item: entry.id, build: () => itemEntry(records.get(entry.id), entry, ids) });
  }

  // Bitmiş videolar: iş kaydı olan video o işle bağlanır; iş kaydı olmayan eski video bağlanamaz.
  const episodes: EpisodeSummary[] = [];
  if (wantVideos && !query.uploads) {
    for (const item of scan.items) {
      if (item.kind !== "video" || !item.episodeId) continue;
      const source = scan.sources.get(`${item.projectId ?? ""}/${item.id}`);
      const episode = source?.episode;
      if (!episode || !episode.render || !episode.done.render) continue;
      episodes.push(episode);
      const work = source.work;
      const ids = work ? visible(index.workProjects({ id: work.id, projectId: work.projectId })) : [];
      const title = episode.title || episode.input.topic;
      const at = episode.render.at;
      if (!inDays(at, query) || !inProject(ids) || !matches(`${title} ${episode.input.topic} ${seriesOf(episode) ?? ""}`, ids)) continue;
      if (query.style && episodeStyle(episode) !== query.style) continue;
      if (query.character && !(await castOf(episode.id)).some((id) => id === query.character || id === videoIdOf(characters.find((entry) => entry.id === query.character)))) continue;
      if (query.series && (query.series === "-" ? seriesOf(episode) : searchText(seriesOf(episode) ?? "") !== searchText(query.series))) continue;
      rows.push({
        uid: `video~${episode.id}`, at, title,
        build: () => ({
          uid: `video~${episode.id}`, type: "video", kind: "video", id: episode.id, title, at,
          ...(episode.thumbnail ? { image: `/api/assets/${episode.thumbnail}` } : {}),
          href: videoHref(episode.id), projects: ids,
          ...(work ? { link: { type: "work" as const, id: work.id } } : {}),
          download: { href: `/api/episodes/${encodeURIComponent(episode.id)}/video?download`, name: `${title}.mp4` },
          usable: false,
          remove: work ? { id: work.id, projectId: work.projectId } : { id: episode.id },
        }),
      });
    }
  }

  // Karakterler: tek kart; resim önden görünüm, yoksa çizgi çizimi, yoksa ilk örnek fotoğraf.
  if (wantCharacters && !query.series) {
    for (const character of characters) {
      const at = character.updatedAt ?? character.createdAt ?? "";
      const ids = visible(index.characterProjects(character.id));
      if (!inDays(at, query) || !inProject(ids) || !matches(`${character.name} ${character.description} ${character.distinctive.join(" ")}`, ids)) continue;
      if (query.style && character.stylePack !== query.style) continue;
      if (query.character && character.id !== query.character) continue;
      rows.push({ uid: `character~${character.id}`, at, title: character.name, build: () => characterEntry(characterRepo, character, at, ids) });
    }
  }

  const page = pageRows(rows, query.sort, query.cursor);
  // Sayfadaki galeri satırlarının kayıtları tek seferde okunur.
  records = new Map((await readGalleryItems(storage, page.rows.flatMap((row) => row.item ? [row.item] : []))).map((item) => [item.id, item]));
  const entries = (await Promise.all(page.rows.map((row) => row.build()))).filter((entry) => entry.uid !== "");
  return { entries, next: page.next, total: page.total, options: options(projects, characters, gallery.styles, episodes) };
}

/** Karakterin video aracındaki kimliği: çizgi çiziminin kütüphane kimliği (bölüm girdisi karakteri bununla anar). */
/** Videodaki karakterler: özet kadroyu taşımaz, o yüzden yalnız karakter süzgecinde bölüm durumu okunur. */
async function castOf(id: string): Promise<string[]> {
  const input = (await getJson<{ input?: { presenter?: string; bankCast?: string[]; cardCharacters?: string[] } }>(store(), `episodes/${id}/state.json`).catch(() => null))?.input;
  return [input?.presenter, ...(input?.bankCast ?? []), ...(input?.cardCharacters ?? [])].filter((entry): entry is string => Boolean(entry));
}

function videoIdOf(character: SharedCharacter | undefined): string | undefined {
  const key = character?.vector?.bankKey ?? (character?.source.type === "bank" ? character.source.key : undefined);
  return key ? libraryIdOf(key) : undefined;
}

/** Okunamayan kayıt boş kimlikle döner ve listeden düşer (indeks ile dosya arasında silinmiş olabilir). */
function itemEntry(item: GalleryItem | undefined, entry: GalleryIndexItem, projects: string[]): LibraryEntry {
  if (!item) return { uid: "", type: "item", kind: entry.kind, id: entry.id, title: "", at: entry.createdAt, href: "", projects, usable: false };
  const ext = item.key.split(".").pop()!;
  const title = item.title ?? entry.name;
  return {
    uid: item.id, type: "item", kind: item.source.kind, id: item.id, title, at: item.createdAt,
    ...(item.mimeType.startsWith("image/") ? { image: `/api/assets/${item.key}` } : {}),
    ...(item.media === "model3d" ? { image: model3dThumbHref(item.key), contain: true } : {}),
    ...(item.source.kind === "game-asset" ? { contain: true } : {}),
    href: resultHref(item.id), projects, link: { type: "item", id: item.id },
    download: { href: `/api/assets/${item.key}`, name: `${title || item.source.kind}.${ext}` },
    media: item.media,
    usable: item.media === "image" && (item.source.kind === "photo" || item.source.kind === "character"),
  };
}

async function characterEntry(repo: CharacterRepository, character: SharedCharacter, at: string, projects: string[]): Promise<LibraryEntry> {
  const card = await repo.getIdentityCard(character.id);
  const ids = [...(card ? cardSlotsOf(card).map((slot) => slot.itemId) : []), ...character.referenceItemIds.slice(0, 1)];
  const keys = new Map((await readGalleryItems(store(), ids)).map((item) => [item.id, item.key]));
  const summary = characterSummary(character, card, { drawing: false, keyOf: (id) => keys.get(id) });
  return {
    uid: `character~${character.id}`, type: "character", kind: "character", id: character.id, title: character.name, at,
    ...(summary.image ? { image: `/api/assets/${summary.image}` } : {}),
    ...(summary.drawn ? { contain: true } : {}),
    href: characterHref(character.id), projects, link: { type: "character", id: character.id },
    usable: summary.usable || Boolean(summary.videoId),
    ...(summary.videoId ? { video: summary.videoId } : {}),
  };
}

function options(projects: Project[], characters: SharedCharacter[], styles: string[], episodes: EpisodeSummary[]): LibraryOptions {
  const series = [...new Set(episodes.flatMap((episode) => seriesOf(episode) ?? []))].sort((a, b) => a.localeCompare(b, "tr"));
  const allStyles = new Set([...styles, ...episodes.map(episodeStyle), ...characters.flatMap((character) => character.stylePack ? [character.stylePack] : [])]);
  return {
    projects: projects.map(({ id, name }) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "tr")),
    characters: characters.map(({ id, name }) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "tr")),
    styles: [...allStyles].sort(),
    series,
  };
}

