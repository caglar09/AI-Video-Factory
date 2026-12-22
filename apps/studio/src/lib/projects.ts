import "server-only";
import type { GalleryItem } from "@ys/core";
import {
  CharacterRepository,
  listGallery,
  liveLock,
  liveLockForKey,
  projectDeleteImpact,
  ProjectRepo,
  projectSummaries,
  summarizeProject,
  workStatus,
  type CostEntryLike,
  type EpisodeSummary,
  type ProjectDeleteImpact,
  type ProjectSummary,
  type WorkState,
  type WorkStatusInfo,
} from "@ys/pipeline/light";
import { getJob, ledgerEntries, repo, store } from "./server";

export interface ProjectWorkItem {
  work: WorkState;
  status: WorkStatusInfo;
  title: string;
  href?: string;
  episodeDeleted: boolean;
  costMicros: number;
  /** Fiyatı bilinmeyen çağrı sayısı. */
  unpriced?: number;
  outputs: GalleryItem[];
}

export interface ProjectDetail {
  summary: ProjectSummary;
  impact: ProjectDeleteImpact;
  works: ProjectWorkItem[];
  gallery: GalleryItem[];
  characters: { id: string; name: string }[];
}

export async function collectRunningAndLocked(works: readonly WorkState[]) {
  const storage = store();
  const runningWorkIds = new Set<string>();
  const lockedWorkIds = new Set<string>();
  await Promise.all(
    works.map(async (work) => {
      if (getJob(work.id)?.status === "running") runningWorkIds.add(work.id);
      // Tek bir kilit dosyası okunamazsa yalnız o iş etkilenir, liste düşmez; okunamayan iş kilidi yalnız bir aşaması açıksa "çalışıyor" sayılır (bitmiş, hatalı ve taslak iş "Çalışıyor" ya da "Durdu" görünmez).
      if (await liveLockForKey(storage, `${work.projectId}/${work.id}`, `projects/${work.projectId}/works/${work.id}/lock`).catch(() => Boolean(work.activeStage))) lockedWorkIds.add(work.id);
      if (work.kind === "video" && typeof work.input.episodeId === "string") {
        const episodeId = work.input.episodeId;
        if (getJob(episodeId)?.status === "running") runningWorkIds.add(work.id);
        if (await liveLock(storage, episodeId).catch(() => Boolean(work.activeStage))) lockedWorkIds.add(work.id);
      }
    }),
  );
  return { runningWorkIds, lockedWorkIds };
}

export function workTitle(
  work: WorkState,
  episodesById: Map<string, EpisodeSummary>,
  charactersById: Map<string, { name: string }>,
): string {
  if (work.kind === "video") {
    const epId = typeof work.input.episodeId === "string" ? work.input.episodeId : undefined;
    const ep = epId ? episodesById.get(epId) : undefined;
    return ep?.title || ep?.input.topic || epId || work.id;
  }
  if (work.kind === "model3d") {
    const recipe = work.input.model3dRecipe as { title?: unknown } | undefined;
    if (typeof recipe?.title === "string" && recipe.title.trim()) return recipe.title;
    if (typeof work.input.prompt === "string" && work.input.prompt.trim()) return work.input.prompt;
    return work.id;
  }
  if (work.kind === "photo") {
    if (typeof work.input.prompt === "string" && work.input.prompt.trim()) return work.input.prompt;
    const batch = Array.isArray(work.input.batchPrompts) ? work.input.batchPrompts : [];
    const first = batch.find((item): item is string => typeof item === "string" && Boolean(item.trim()));
    return first ?? work.id;
  }
  if (work.kind === "game-asset") {
    const names = Array.isArray(work.input.names)
      ? work.input.names.filter((item): item is string => typeof item === "string" && Boolean(item.trim()))
      : [];
    if (names.length > 0) return names.join(", ");
    if (typeof work.input.description === "string" && work.input.description.trim()) return work.input.description;
    return work.id;
  }
  const characterId = typeof work.input.characterId === "string" ? work.input.characterId : undefined;
  return (characterId && charactersById.get(characterId)?.name) || characterId || work.id;
}

function workHref(work: WorkState, episodeExists: boolean, hasOutputs: boolean): string | undefined {
  if (work.kind === "video") {
    const epId = typeof work.input.episodeId === "string" ? work.input.episodeId : undefined;
    return episodeExists && epId ? `/episodes/${epId}` : `/projects/${work.projectId}/works/${work.id}`;
  }
  if (work.kind === "model3d") return `/projects/${work.projectId}/works/${work.id}`;
  if (work.kind === "game-asset") return `/projects/${work.projectId}/works/${work.id}`;
  // "İşi aç" log ve ilerleme için iş sayfasına gider; karakter sayfasında log yoktur.
  if (work.kind === "character") return `/projects/${work.projectId}/works/${work.id}`;
  return hasOutputs ? `/library?projectId=${work.projectId}` : undefined;
}

/** Tüm projelerin özetlerini (tür sayaçları, durumlar, maliyet ve otomatik video işareti) toplar. */
export async function loadProjectSummaries(): Promise<ProjectSummary[]> {
  const storage = store();
  const projectRepo = new ProjectRepo(storage);
  const [list, entries, projects] = await Promise.all([repo().summaries(), ledgerEntries(), projectRepo.list()]);
  const allWorks = (await Promise.all(projects.map((project) => projectRepo.listWorks(project.id)))).flat();
  const { runningWorkIds, lockedWorkIds } = await collectRunningAndLocked(allWorks);
  return projectSummaries(storage, {
    episodes: list.episodes,
    costs: entries,
    runningWorkIds,
    lockedWorkIds,
  });
}

/** Silme onay penceresi ve DELETE denetimi için etki özetini hesaplar. */
export async function loadProjectDeleteImpact(id: string): Promise<ProjectDeleteImpact | null> {
  const storage = store();
  const projectRepo = new ProjectRepo(storage);
  const project = await projectRepo.get(id);
  if (!project) return null;
  const [works, list] = await Promise.all([projectRepo.listWorks(id), repo().summaries()]);
  const { runningWorkIds, lockedWorkIds } = await collectRunningAndLocked(works);
  return projectDeleteImpact(storage, id, {
    episodes: list.episodes,
    runningWorkIds,
    lockedWorkIds,
  });
}

/** Tek projenin detay görünümü için özet, işler, çıktılar, maliyetler ve etki özetini tek seferde toplar. */
export async function loadProjectDetail(id: string): Promise<ProjectDetail | null> {
  const storage = store();
  const projectRepo = new ProjectRepo(storage);
  const project = await projectRepo.get(id);
  if (!project) return null;

  const [works, gallery, list, entries, characters] = await Promise.all([
    projectRepo.listWorks(id),
    listGallery(storage, { projectId: id }),
    repo().summaries(),
    ledgerEntries(),
    new CharacterRepository(storage).list().catch(() => []),
  ]);
  const { runningWorkIds, lockedWorkIds } = await collectRunningAndLocked(works);
  const episodesById = new Map(list.episodes.map((episode) => [episode.id, episode]));
  const charactersById = new Map(characters.map((character) => [character.id, character]));

  const galleryByWork = new Map<string, GalleryItem[]>();
  for (const item of gallery) {
    const bucket = galleryByWork.get(item.source.workId);
    if (bucket) bucket.push(item);
    else galleryByWork.set(item.source.workId, [item]);
  }

  const summary = summarizeProject(project, works, gallery, {
    episodes: list.episodes,
    costs: entries,
    runningWorkIds,
    lockedWorkIds,
  });

  const episodeIds = new Set<string>();
  const workItems: ProjectWorkItem[] = works.map((work) => {
    const episodeId = work.kind === "video" && typeof work.input.episodeId === "string" ? work.input.episodeId : undefined;
    if (episodeId) episodeIds.add(episodeId);
    const episode = episodeId ? episodesById.get(episodeId) : undefined;
    const status = workStatus(work, {
      jobStatus: runningWorkIds.has(work.id) ? "running" : undefined,
      locked: lockedWorkIds.has(work.id),
      episode,
    });
    const outputs = galleryByWork.get(work.id) ?? [];
    let costMicros = 0;
    let unpriced = 0;
    for (const entry of entries as readonly CostEntryLike[]) {
      if (entry.cacheHit) continue;
      if (
        entry.workId === work.id ||
        entry.episodeId === work.id ||
        (episodeId !== undefined && entry.episodeId === episodeId)
      ) {
        costMicros += entry.estimateMicros;
        if (entry.priceKnown === false) unpriced++;
      }
    }
    return {
      work,
      status,
      title: workTitle(work, episodesById, charactersById),
      href: workHref(work, Boolean(episode), outputs.length > 0),
      episodeDeleted: work.kind === "video" && !episode,
      costMicros,
      ...(unpriced ? { unpriced } : {}),
      outputs,
    };
  });

  const impact: ProjectDeleteImpact = {
    project,
    worksCount: works.length,
    galleryItemsCount: gallery.length,
    videoWorksCount: works.filter((w) => w.kind === "video").length,
    episodeIds: [...episodeIds],
    hasRunningWork: summary.running > 0,
  };

  return { summary, impact, works: workItems, gallery, characters: characters.map(({ id, name }) => ({ id, name })) };
}
