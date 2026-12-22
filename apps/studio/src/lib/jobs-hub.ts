import "server-only";
import type { WorkKindId } from "@ys/core";
import { CharacterRepository, ProjectRepo, summaryStatus, workStatus, type WorkActivityEntry, type WorkStatusId } from "@ys/pipeline/light";
import type { Locale } from "./i18n";
import { collectRunningAndLocked, workTitle } from "./projects";
import { repo, store } from "./server";
import { workErrorSummaryText } from "./work-failure";

/** İşler sayfasındaki tek satır: her iş, türü ne olursa olsun aynı alanlarla anlatılır. */
export interface HubItem {
  id: string;
  kind: WorkKindId;
  status: WorkStatusId;
  title: string;
  projectId?: string;
  projectName?: string;
  stage?: string;
  gate?: string;
  /** Hatanın kısa, seçili dildeki özeti. */
  error?: string;
  at: string;
  /** İşin kendi sayfası (video için bölüm, diğerleri için iş sayfası). */
  href: string;
  /** Günlüğün tamamının olduğu sayfa. */
  logHref: string;
  /** Son günlük satırları (video bölümlerinin günlüğü bölüm sayfasındadır). */
  activity: WorkActivityEntry[];
}

export interface HubData {
  items: HubItem[];
  counts: { running: number; waiting: number; error: number; done: number; total: number };
}

const ITEM_LIMIT = 200;
const ACTIVITY_TAIL = 12;

const rank = (status: WorkStatusId): number => ({ running: 0, error: 1, stalled: 1, waiting: 2, draft: 3, done: 4 })[status];

/** Bütün projelerin işlerini (ve projeye bağlanmamış videoları) tek listede, durumlarıyla toplar. */
export async function loadJobsHub(locale: Locale, now = Date.now()): Promise<HubData> {
  const storage = store();
  const projectRepo = new ProjectRepo(storage);
  const [list, projects, characters] = await Promise.all([repo().summaries(), projectRepo.list(), new CharacterRepository(storage).list().catch(() => [])]);
  const episodes = list.episodes.filter((episode) => episode.input.topic !== "render demo");
  const episodesById = new Map(episodes.map((episode) => [episode.id, episode]));
  const charactersById = new Map(characters.map((character) => [character.id, character]));
  const worksByProject = await Promise.all(projects.map((project) => projectRepo.listWorks(project.id)));
  const { runningWorkIds, lockedWorkIds } = await collectRunningAndLocked(worksByProject.flat());

  const items: HubItem[] = [];
  const linked = new Set<string>();
  projects.forEach((project, index) => {
    for (const work of worksByProject[index]!) {
      const episodeId = work.kind === "video" && typeof work.input.episodeId === "string" ? work.input.episodeId : undefined;
      if (episodeId) linked.add(episodeId);
      const episode = episodeId ? episodesById.get(episodeId) : undefined;
      const info = workStatus(work, { jobStatus: runningWorkIds.has(work.id) ? "running" : undefined, locked: lockedWorkIds.has(work.id), episode, now });
      const workPage = `/projects/${work.projectId}/works/${work.id}`;
      items.push({
        id: work.id,
        kind: work.kind,
        status: info.status,
        title: workTitle(work, episodesById, charactersById),
        projectId: project.id,
        projectName: project.name,
        ...(info.stage ? { stage: info.stage } : {}),
        ...(info.gate ? { gate: info.gate } : {}),
        ...(work.lastError ? { error: workErrorSummaryText(work.lastError, locale) } : {}),
        at: work.heartbeatAt ?? work.lastError?.at ?? work.createdAt,
        href: episode ? `/episodes/${episodeId}` : workPage,
        logHref: workPage,
        activity: (work.activity ?? []).slice(-ACTIVITY_TAIL),
      });
    }
  });
  for (const episode of episodes) {
    if (linked.has(episode.id)) continue;
    const info = summaryStatus(episode, now);
    items.push({
      id: episode.id,
      kind: "video",
      status: info.status === "idle" ? "draft" : info.status,
      title: episode.title || episode.input.topic,
      ...(info.stage ? { stage: info.stage } : {}),
      ...(episode.waitingFor ? { gate: episode.waitingFor } : {}),
      at: episode.heartbeatAt ?? episode.createdAt,
      href: `/episodes/${episode.id}`,
      logHref: `/episodes/${episode.id}`,
      activity: [],
    });
  }
  items.sort((a, b) => rank(a.status) - rank(b.status) || b.at.localeCompare(a.at));
  const count = (...ids: WorkStatusId[]) => items.filter((item) => ids.includes(item.status)).length;
  return {
    items: items.slice(0, ITEM_LIMIT),
    counts: { running: count("running"), waiting: count("waiting"), error: count("error", "stalled"), done: count("done"), total: items.length },
  };
}

