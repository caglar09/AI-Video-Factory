import "server-only";
import { cardSlotsOf, isDrawnCharacter } from "@ys/core";
import { attemptsKey, isCharacterMember, listGallery, readAttempts, readMembers } from "@ys/pipeline/light";
import type { CharacterSummary } from "./character-library-types";
import { loadCharacterLibrary } from "./character-library";
import type { Locale } from "./i18n";
import { nextStep, type NextStep } from "./next-step";
import type { ProjectDetail } from "./projects";
import { repo, store } from "./server";
import { explainStoredFailure } from "./work-failure";

export interface ProjectCharacter {
  id: string;
  name: string;
  /** Kartın ana resmi (depo anahtarı). */
  image?: string;
  /** Kartın dolu görünümlerinin resimleri (ızgara ilk 8'ini gösterir). */
  looks: string[];
  status: "ready" | "half" | "drawn" | "none";
  state: CharacterSummary["photo"];
  /** Projeye bağlı ya da bu projede kurulmuş; yalnız bunlar ızgarada kart olur. */
  member: boolean;
}

/** Video kartının resim alanı: biten videoda ilk kare (depo anahtarı), öncesinde senaryonun ilk cümlesi. */
export interface VideoPreview { image?: string; text?: string }
export interface ProjectScreen { characters: ProjectCharacter[]; videos: Record<string, VideoPreview>; reasons: Record<string, string>; next?: NextStep }

const statusOf = (summary: CharacterSummary): ProjectCharacter["status"] =>
  summary.usable ? (summary.photo === "ready" ? "ready" : "half") : summary.vector === "ready" ? "drawn" : "none";

/** Proje sayfasının karakterleri ve ücretsiz "Sıradaki adım" önerisi (§7.13). */
export async function loadProjectScreen(detail: ProjectDetail, locale: Locale): Promise<ProjectScreen> {
  const { project } = detail.summary;
  const storage = store();
  const [members, entries, gallery] = await Promise.all([readMembers(storage, project.id), loadCharacterLibrary(locale), listGallery(storage).catch(() => [])]);
  const keyOf = new Map(gallery.map((item) => [item.id, item.key]));
  const built = new Set(detail.works.flatMap(({ work }) => work.kind === "character" && typeof work.input.characterId === "string" ? [work.input.characterId] : []));
  const characters: ProjectCharacter[] = entries.map((entry) => ({
    id: entry.id,
    name: entry.name,
    ...(entry.summary.image ? { image: entry.summary.image } : {}),
    // Çizim karakterinin kartında fotoğraf görünümleri çiziminin yerine geçmez.
    looks: (entry.identityCard && !isDrawnCharacter(entry) ? cardSlotsOf(entry.identityCard) : []).flatMap((slot) => keyOf.get(slot.itemId) ?? []),
    status: statusOf(entry.summary),
    state: entry.summary.photo,
    member: built.has(entry.id) || isCharacterMember(project, members, entry.id),
  }));

  const videoWorks = detail.works.filter(({ work }) => work.kind === "video");
  const states = await Promise.all(videoWorks.map(({ work }) => typeof work.input.episodeId === "string" ? repo().load(work.input.episodeId).catch(() => null) : null));
  const previews = Object.fromEntries(videoWorks.map(({ work }, index): [string, VideoPreview] => {
    const state = states[index];
    const image = state?.render ? Object.values(state.keyframes ?? {})[0]?.key : undefined;
    const text = state?.script?.scenes[0]?.narration;
    return [work.id, { ...(image ? { image } : {}), ...(text ? { text } : {}) }];
  }));
  // Yarım kalan satırın nedeni Stüdyo kartlarıyla aynı düz cümledir; ham servis metni iş sayfasında ve logda durur.
  const reasons = Object.fromEntries(await Promise.all(detail.works.flatMap(({ work }) => {
    const failure = work.lastError;
    return failure ? [readAttempts(storage, attemptsKey(work)).catch(() => null).then((attempts): [string, string] => [work.id, explainStoredFailure(failure, attempts, locale).sentence])] : [];
  })));
  const pending = detail.works.some(({ work, status }) => status.status === "waiting" || status.status === "error" || status.status === "stalled" || Boolean(work.stoppedAt));
  if (pending) return { characters, videos: previews, reasons };
  const videos = videoWorks.map(({ work }, index) => {
    const state = states[index];
    return { id: typeof work.input.episodeId === "string" ? work.input.episodeId : work.id, finishedAt: state?.render?.at, // Dikey videonun Short'u çıkarılmaz (kendisi Short'tur).
      hasShort: Boolean(state?.short) || Boolean(state && state.input.height > state.input.width), series: state?.input.series };
  });
  const images = detail.gallery.filter((item) => item.source.kind === "photo" && item.media === "image");
  // Fotoğraf başka projenin ya da projesiz bir videoda da kullanılmış olabilir: bütün bölümler taranır, yalnız fotoğraf varsa.
  const all = images.length ? await repo().list({ includeTimeline: false }).catch(() => []) : [];
  const used = new Set(all.flatMap((state) => state.input.sceneImages?.map((image) => image.itemId) ?? []));
  const next = nextStep({
    projectId: project.id,
    pending,
    works: detail.works.length,
    characters: characters.filter((character) => character.member).map(({ id, name, status }) => ({ id, name, incomplete: status === "half" })),
    videos,
    photos: images.map((item) => ({ id: item.id, used: used.has(item.id) })),
  });
  return { characters, videos: previews, reasons, ...(next ? { next } : {}) };
}
