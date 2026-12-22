import { videoHref, workDetailHref } from "./routes";
import "server-only";
import type { GalleryItem, Msg, WorkKindId } from "@ys/core";
import {
  CHARACTER_BANK_ID,
  CharacterRepository,
  isShownProject,
  ProjectRepo,
  queryGallery,
  summaryStatus,
  workStatus,
  type EpisodeSummary,
  type Project,
  type WorkState,
  type WorkStatusId,
} from "@ys/pipeline/light";
import { bankJobHref } from "./bank-job-link";
import { collectRunningAndLocked } from "./projects";
import { getJob, ledgerEntries, repo, store } from "./server";

const DASHBOARD_LIMIT = 8;
const OUTPUT_LIMIT = 6;
const PROJECT_LIMIT = 6;

export interface DashboardAttentionItem {
  id: string;
  kind: WorkKindId;
  status: WorkStatusId;
  title: string;
  /** Dil sözlüğündeki başlık (verilmişse title yerine bunu göster). */
  titleKey?: string;
  /** Dil sözlüğündeki hata metni anahtarı. */
  errorKey?: string;
  href: string;
  projectName?: string;
  gate?: string;
  stage?: string;
  error?: string;
  errorText?: Msg;
  at: string;
}

export interface DashboardProjectRow {
  project: Project;
  totalWorks: number;
  counts: Record<WorkKindId, number>;
  waiting: number;
  error: number;
  running: number;
}

export interface DashboardData {
  projectCount: number;
  totalWorks: number;
  monthMicros: number;
  monthUnpriced?: number;
  waitingCount: number;
  runningCount: number;
  errorCount: number;
  waitingItems: DashboardAttentionItem[];
  errorItems: DashboardAttentionItem[];
  runningItems: DashboardAttentionItem[];
  recentOutputs: GalleryItem[];
  projects: DashboardProjectRow[];
  indexNotices: number;
}

function workTitle(work: WorkState, episodesById: Map<string, EpisodeSummary>, charactersById: Map<string, { name: string }>): string {
  if (work.kind === "video") {
    const episodeId = String(work.input.episodeId);
    const ep = episodesById.get(episodeId);
    return ep?.title || ep?.input.topic || episodeId;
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
  const characterId = typeof work.input.characterId === "string" && work.input.characterId.trim() ? work.input.characterId : undefined;
  return (characterId && charactersById.get(characterId)?.name) || characterId || work.id;
}

function workHref(work: WorkState, episodeExists: boolean): string {
  if (work.kind === "video") {
    return episodeExists ? videoHref(String(work.input.episodeId)) : workDetailHref(work.projectId, work.id);
  }
  return workDetailHref(work.projectId, work.id);
}

/**
 * Ana sayfa gösterge paneli verilerini Studio okuma kurallarına uygun şekilde (zaman çizelgesi olmadan,
 * indeksten en fazla 6 çıktı ve sınırlı proje/dikkat listeleriyle) toplar.
 */
export async function loadDashboardData(now = new Date()): Promise<DashboardData> {
  const storage = store();
  const projectRepo = new ProjectRepo(storage);
  const [summaryList, entries, projects, galleryPage, characters] = await Promise.all([
    repo().summaries(),
    ledgerEntries(),
    projectRepo.list(),
    queryGallery(storage, { limit: OUTPUT_LIMIT }).catch(() => ({ items: [] as GalleryItem[] })),
    new CharacterRepository(storage).list().catch(() => []),
  ]);
  const charactersById = new Map(characters.map((character) => [character.id, character]));

  const episodes = summaryList.episodes.filter((e) => e.input.topic !== "render demo");
  const episodesById = new Map(episodes.map((e) => [e.id, e]));
  const worksByProject = await Promise.all(projects.map((p) => projectRepo.listWorks(p.id)));

  const monthPrefix = now.toISOString().slice(0, 7);
  let monthMicros = 0;
  let monthUnpriced = 0;
  for (const entry of entries) {
    if (entry.cacheHit || !entry.at.startsWith(monthPrefix)) continue;
    monthMicros += entry.estimateMicros;
    if (entry.priceKnown === false) monthUnpriced++;
  }

  const allWorks = worksByProject.flat();
  const { runningWorkIds, lockedWorkIds } = await collectRunningAndLocked(allWorks);

  const waitingItems: DashboardAttentionItem[] = [];
  const errorItems: DashboardAttentionItem[] = [];
  const runningItems: DashboardAttentionItem[] = [];
  const linkedEpisodeIds = new Set<string>();

  const projectRows: DashboardProjectRow[] = projects.map((project, index) => {
    const works = worksByProject[index]!;
    const counts: Record<WorkKindId, number> = { video: 0, photo: 0, character: 0, "game-asset": 0, model3d: 0 };
    let waiting = 0;
    let error = 0;
    let running = 0;

    for (const work of works) {
      counts[work.kind]++;
      const episodeId = work.kind === "video" ? String(work.input.episodeId) : undefined;
      if (episodeId) linkedEpisodeIds.add(episodeId);
      const episode = episodeId ? episodesById.get(episodeId) : undefined;
      const st = workStatus(work, {
        jobStatus: runningWorkIds.has(work.id) ? "running" : undefined,
        locked: lockedWorkIds.has(work.id),
        episode,
        now: now.getTime(),
      });
      const item: DashboardAttentionItem = {
        id: work.id,
        kind: work.kind,
        status: st.status,
        title: workTitle(work, episodesById, charactersById),
        href: workHref(work, Boolean(episode)),
        ...(isShownProject(project, works) ? { projectName: project.name } : {}),
        gate: st.gate,
        stage: st.stage,
        error: work.lastError?.message,
        ...(work.lastError?.text ? { errorText: work.lastError.text } : {}),
        at: work.lastError?.at ?? work.createdAt,
      };
      if (st.status === "waiting") {
        waiting++;
        waitingItems.push(item);
      } else if (st.status === "error" || st.status === "stalled") {
        error++;
        errorItems.push({ ...item, href: workDetailHref(work.projectId, work.id) });
      } else if (st.status === "running") {
        running++;
        runningItems.push(item);
      }
    }

    return {
      project,
      totalWorks: works.length,
      counts,
      waiting,
      error,
      running,
    };
  });

  // Henüz bir projeye bağlanmamış videoların bekleyen onay/hata/çalışma durumları da kaybolmasın.
  let unlinkedWorks = 0;
  for (const ep of episodes) {
    if (linkedEpisodeIds.has(ep.id)) continue;
    unlinkedWorks++;
    const st = summaryStatus(ep, now.getTime());
    const item: DashboardAttentionItem = {
      id: ep.id,
      kind: "video",
      status: st.status === "idle" ? "draft" : st.status,
      title: ep.title || ep.input.topic,
      href: videoHref(ep.id),
      gate: ep.waitingFor,
      stage: st.stage,
      at: ep.heartbeatAt ?? ep.createdAt,
    };
    if (st.status === "waiting") waitingItems.push(item);
    else if (st.status === "error" || st.status === "stalled") errorItems.push(item);
    else if (st.status === "running") runningItems.push(item);
  }

  // Karakter bankasına çizim işi iş kaydı olmadan çalışır; hata verdiyse (kullanıcı iptal etmediyse) hata sayısına girer.
  const bank = getJob(CHARACTER_BANK_ID);
  if (bank && !bank.cancelled && bank.status === "error") {
    errorItems.push({ id: CHARACTER_BANK_ID, kind: "character", status: "error", title: "", titleKey: "jobs.hub.bankFailedTitle", errorKey: "jobs.hub.bankFailed", href: bankJobHref(bank.bankForm), at: bank.endedAt ?? now.toISOString() });
  }

  const byNewest = (a: DashboardAttentionItem, b: DashboardAttentionItem) => b.at.localeCompare(a.at);
  waitingItems.sort(byNewest);
  errorItems.sort(byNewest);
  runningItems.sort(byNewest);

  // Sistem projesi, silinmiş ve eski otomatik projeler kart olarak görünmez; işleri yukarıdaki listelerde kalır.
  const listed = projectRows.filter((_, index) => isShownProject(projects[index]!, worksByProject[index]!));
  const shownProjects = listed.slice(0, PROJECT_LIMIT);

  return {
    projectCount: listed.length,
    totalWorks: allWorks.length + unlinkedWorks,
    monthMicros,
    ...(monthUnpriced ? { monthUnpriced } : {}),
    waitingCount: waitingItems.length,
    runningCount: runningItems.length,
    errorCount: errorItems.length,
    waitingItems: waitingItems.slice(0, DASHBOARD_LIMIT),
    errorItems: errorItems.slice(0, DASHBOARD_LIMIT),
    runningItems: runningItems.slice(0, DASHBOARD_LIMIT),
    recentOutputs: galleryPage.items,
    projects: shownProjects,
    indexNotices: summaryList.notices.length,
  };
}
