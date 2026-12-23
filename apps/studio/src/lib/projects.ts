import { videoHref, workDetailHref } from "./routes";
import "server-only";
import type { GalleryItem } from "@ys/core";
import {
  CharacterRepository,
  listGallery,
  liveLock,
  migrateEpisodes,
  liveLockForKey,
  INBOX_PROJECT_ID,
  projectMemberWorks,
  projectOverview,
  ProjectRepo,
  summarizeProject,
  workStatus,
  type CostEntryLike,
  type EpisodeSummary,
  type ProjectDeleteImpact,
  type ProjectOverview,
  type ProjectSummary,
  type WorkState,
  type WorkStatusInfo,
} from "@ys/pipeline/light";
import { getProjectDeleteImpact } from "@ys/pipeline/service";
import type { Locale } from "./i18n";
import { getJob, ledgerEntries, repo, store } from "./server";
import { loadStudioFeed } from "./studio-feed";
import type { FeedItem } from "./studio-feed-types";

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
  /** Sistem projesi silinemez; onun etki özeti yoktur. */
  impact?: ProjectDeleteImpact;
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
    return episodeExists && epId ? videoHref(epId) : workDetailHref(work.projectId, work.id);
  }
  if (work.kind === "model3d") return workDetailHref(work.projectId, work.id);
  if (work.kind === "game-asset") return workDetailHref(work.projectId, work.id);
  // "İşi aç" log ve ilerleme için iş sayfasına gider; karakter sayfasında log yoktur.
  if (work.kind === "character") return workDetailHref(work.projectId, work.id);
  return hasOutputs ? `/library?projectId=${work.projectId}` : undefined;
}

/** Proje özetleri ve "Projesiz üretimler" (tür sayaçları, durumlar, maliyet ve otomatik video işareti). */
export async function loadProjectOverview(): Promise<ProjectOverview> {
  const storage = store();
  const projectRepo = new ProjectRepo(storage);
  const [list, entries, projects] = await Promise.all([repo().summaries(), ledgerEntries(), projectRepo.list()]);
  const allWorks = (await Promise.all(projects.map((project) => projectRepo.listWorks(project.id)))).flat();
  const { runningWorkIds, lockedWorkIds } = await collectRunningAndLocked(allWorks);
  return projectOverview(storage, {
    episodes: list.episodes,
    costs: entries,
    runningWorkIds,
    lockedWorkIds,
  });
}

/** Kaldığın yerde en çok bu kadar bekleyen satır görünür; kalanı proje sayfasındadır. */
export const HERO_ROWS = 3;

/** Projeler ekranının (12) verisi. `projects` son çalışılandan eskiye sıralıdır; ilki "Kaldığın yer"dir. */
export interface ProjectsView {
  projects: ProjectSummary[];
  inbox: ProjectSummary | null;
  /** "Kaldığın yer"in onay bekleyen, hata veren ve duran işleri, en yeni önce, en çok `HERO_ROWS`. */
  pending: FeedItem[];
  /** Satırlara sığmayan bekleyen iş sayısı. */
  morePending: number;
  /** Hiçbir iş kaydına bağlı olmayan eski videolar (§6.19); yoksa 0 ve hiçbir satır çizilmez. */
  oldVideos: number;
}

/** Projeler ekranı: özetler, son çalışılan projenin bekleyenleri ve bağsız eski video sayısı. */
export async function loadProjectsView(locale: Locale): Promise<ProjectsView> {
  const [{ projects, inbox }, oldVideos] = await Promise.all([
    loadProjectOverview(),
    migrateEpisodes(store(), { dryRun: true }).then((preview) => preview.linkedEpisodes, () => 0),
  ]);
  const sorted = [...projects].sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt));
  const hero = sorted[0];
  if (!hero) return { projects: sorted, inbox, pending: [], morePending: 0, oldVideos };
  const feed = await loadStudioFeed(locale, { project: hero.project.id });
  // Duran iş (takılan, durdurulan) de satırdır: özet takılanı hata sayar, satırda yoksa "1 bekleyen daha" diye boşa sayılırdı.
  const open = feed.items.filter((item) => item.card === "waiting" || item.card === "error" || item.card === "stopped");
  const pending = open.slice(0, HERO_ROWS);
  // Akış en yeni 60 kartı verir; daha eski bekleyenler özetteki sayıdan gelir.
  return { projects: sorted, inbox, pending, morePending: Math.max(open.length, hero.waiting + hero.error) - pending.length, oldVideos };
}

/** Silme onay penceresinin sayıları; proje yoksa ya da silinemiyorsa `null`. */
export async function loadProjectDeleteImpact(id: string): Promise<ProjectDeleteImpact | null> {
  return getProjectDeleteImpact({ store: store(), repo: repo(), getJob }, id);
}

/** Sistem projesi: kaydı ilk projesiz işte açılır, açılmadan önce de sayfası boş görünür. */
async function detailScope(id: string) {
  const storage = store();
  const projectRepo = new ProjectRepo(storage);
  if (id === INBOX_PROJECT_ID) {
    const overview = await loadProjectOverview();
    const project = overview.inbox?.project ?? { id, name: "Projesiz", createdAt: new Date(0).toISOString(), kind: "inbox" as const };
    return { project, works: overview.loose.works, gallery: overview.loose.items };
  }
  const project = await projectRepo.get(id);
  if (!project || project.deletedAt) return null;
  const [works, gallery] = await Promise.all([projectMemberWorks(storage, project), listGallery(storage, { projectId: id })]);
  return { project, works, gallery };
}

/** Tek projenin detay görünümü için özet, işler, çıktılar, maliyetler ve etki özetini tek seferde toplar. */
export async function loadProjectDetail(id: string): Promise<ProjectDetail | null> {
  const storage = store();
  const scope = await detailScope(id);
  if (!scope) return null;
  const { project, works, gallery } = scope;

  const [list, entries, characters, homeWorks, impact] = await Promise.all([
    repo().summaries(),
    ledgerEntries(),
    new CharacterRepository(storage).list().catch(() => []),
    new ProjectRepo(storage).listWorks(id),
    loadProjectDeleteImpact(id),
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
    homeWorks,
  });

  const workItems: ProjectWorkItem[] = works.map((work) => {
    const episodeId = work.kind === "video" && typeof work.input.episodeId === "string" ? work.input.episodeId : undefined;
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

  return { summary, ...(impact ? { impact } : {}), works: workItems, gallery, characters: characters.map(({ id, name }) => ({ id, name })) };
}
