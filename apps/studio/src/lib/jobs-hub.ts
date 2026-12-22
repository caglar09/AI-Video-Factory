import "server-only";
import { attemptsKey, isWorkMember, readMembers, readAttempts, safeLogActivity, CHARACTER_BANK_ID, CharacterRepository, INBOX_PROJECT_ID, isShownProject, ProjectRepo, summaryStatus, workStatus, type WorkStatusId } from "@ys/pipeline/light";
import { errorText, formatText } from "@ys/core/messages";
import { deleteEpisodeById, deleteWorkById } from "@ys/pipeline/service";
import { HUB_DELETABLE, HUB_GROUPS, HUB_LIMIT, type HubDeleteResult, type HubDeleteTarget, type DraftReason, type HubData, type HubFilter, type HubItem } from "./jobs-hub-types";
import { translator, type Locale } from "./i18n";
import { collectRunningAndLocked, workTitle } from "./projects";
import { bankJobHref } from "./bank-job-link";
import { episodeBusy, forgetJob, getJob, repo, store, workDirOf } from "./server";
import { cardState } from "./card-state";
import { explainWorkFailure, workErrorSummaryText } from "./work-failure";

const ACTIVITY_TAIL = 12;

const rank = (status: WorkStatusId): number => ({ running: 0, error: 1, stalled: 1, waiting: 2, draft: 3, done: 4 })[status];

/** Bütün projelerin işlerini (ve projeye bağlanmamış videoları) tek listede, durumlarıyla toplar. Süzgeç sayılar çıkarıldıktan sonra uygulanır. */
async function collectHub(locale: Locale, now: number) {
  const storage = store();
  const projectRepo = new ProjectRepo(storage);
  const characterRepo = new CharacterRepository(storage);
  const [list, projects, characters] = await Promise.all([repo().summaries(), projectRepo.list(), characterRepo.list().catch(() => [])]);
  const episodes = list.episodes.filter((episode) => episode.input.topic !== "render demo");
  const episodesById = new Map(episodes.map((episode) => [episode.id, episode]));
  const charactersById = new Map(characters.map((character) => [character.id, character]));
  const worksByProject = await Promise.all(projects.map((project) => projectRepo.listWorks(project.id)));
  const { runningWorkIds, lockedWorkIds } = await collectRunningAndLocked(worksByProject.flat());

  const visibleProjects = projects.filter((project, index) => isShownProject(project, worksByProject[index]!));
  const memberships = await Promise.all(visibleProjects.map(async (project) => ({ project, members: await readMembers(storage, project.id) })));
  const items: HubItem[] = [];
  const linked = new Set<string>();
  for (const [index, project] of projects.entries()) {
    for (const work of worksByProject[index]!) {
      const episodeId = work.kind === "video" && typeof work.input.episodeId === "string" ? work.input.episodeId : undefined;
      if (episodeId) linked.add(episodeId);
      const episode = episodeId ? episodesById.get(episodeId) : undefined;
      const info = workStatus(work, { jobStatus: runningWorkIds.has(work.id) ? "running" : undefined, locked: lockedWorkIds.has(work.id), episode, now });
      const workPage = `/projects/${work.projectId}/works/${work.id}`;
      const failure = episode?.lastError ?? work.lastError;
      const card = cardState(episode ?? work, info.status);
      const failureView = card === "error" && failure ? await failureOf(storage, episode ?? work, failure, locale) : undefined;
      const projectIds = memberships.filter(({ project, members }) => isWorkMember(project, members, work)).map(({ project }) => project.id);
      const draftReason: DraftReason | undefined = (episode ?? work).stoppedAt ? "abandoned" : info.status !== "draft" ? undefined
        : episodeId && !episode ? "videoMissing"
          : Object.keys(episode?.done ?? work.done).length ? "abandoned" : "notStarted";
      items.push({
        id: work.id,
        kind: work.kind,
        status: (episode ?? work).stoppedAt ? "draft" : info.status,
        cardState: card,
        projectIds,
        title: workTitle(work, episodesById, charactersById),
        projectId: project.id,
        // Projesiz işte proje adı gösterilmez.
        ...(isShownProject(project, worksByProject[index]!) ? { projectName: project.name } : {}),
        ...(info.stage ? { stage: info.stage } : {}),
        ...(info.gate ? { gate: info.gate } : {}),
        ...(draftReason ? { draftReason } : {}),
        ...(failureView ?? {}),
        at: work.heartbeatAt ?? work.lastError?.at ?? work.createdAt,
        href: episode ? `/episodes/${episodeId}` : workPage,
        logHref: episode ? `/episodes/${episodeId}#activity` : workPage,
        activity: safeLogActivity((work.activity ?? []).slice(-ACTIVITY_TAIL)),
      });
    }
  }
  for (const episode of episodes) {
    if (linked.has(episode.id)) continue;
    const info = summaryStatus(episode, now);
    const status: WorkStatusId = episode.stoppedAt || info.status === "idle" ? "draft" : info.status;
    const card = cardState(episode, status);
    const failureView = card === "error" && episode.lastError ? await failureOf(storage, episode, episode.lastError, locale) : undefined;
    items.push({
      id: episode.id,
      kind: "video",
      status,
      cardState: card,
      projectIds: [],
      title: episode.title || episode.input.topic,
      ...(info.stage ? { stage: info.stage } : {}),
      ...(episode.waitingFor ? { gate: episode.waitingFor } : {}),
      ...(status === "draft" ? { draftReason: Object.keys(episode.done).length ? "abandoned" as const : "notStarted" as const } : {}),
      ...(failureView ?? {}),
      at: episode.heartbeatAt ?? episode.createdAt,
      href: `/episodes/${episode.id}`,
      logHref: `/episodes/${episode.id}#activity`,
      activity: [],
    });
  }
  // Karakter bankasına çizim işi iş kaydı olmadan çalışan bir Studio işidir; listede ve sayaçta görünmeli.
  const bank = getJob(CHARACTER_BANK_ID);
  // Kullanıcının kendi iptal ettiği çizim hata sayılmaz.
  if (bank && !bank.cancelled && (bank.status === "running" || bank.status === "error")) {
    const failed = bank.status === "error";
    items.push({ id: CHARACTER_BANK_ID, kind: "character", status: failed ? "error" : "running", cardState: failed ? "error" : "running", title: translator(locale)((failed ? "jobs.hub.bankFailedTitle" : bank.label) as never), at: bank.endedAt ?? new Date(now).toISOString(), href: failed ? bankJobHref(bank.bankForm) : "/characters?new=1&kind=video", ...(failed ? { error: translator(locale)("jobs.hub.bankFailed") } : {}), activity: [] });
  }
  items.sort((a, b) => rank(a.status) - rank(b.status) || b.at.localeCompare(a.at));
  return { items, projects: visibleProjects.map(({ id, name }) => ({ id, name })) };
}

/** Süzgeç sayılar hesaplandıktan sonra uygulanır, kesme (HUB_LIMIT) süzgeçten sonra yapılır. */
function applyFilter(all: Awaited<Scan>, filter: HubFilter, limit = HUB_LIMIT, project?: string): HubData {
  const items = !project ? all.items : all.items.filter((item) => project === INBOX_PROJECT_ID
    ? !item.projectIds?.length : item.projectIds?.includes(project));
  const matching = filter === "all" ? items : items.filter((item) => HUB_GROUPS[filter].includes(item.status));
  const count = (...ids: WorkStatusId[]) => items.filter((item) => ids.includes(item.status)).length;
  const approvalCount = items.filter((item) => item.cardState === "waiting").length;
  return { items: matching.slice(0, limit), truncated: matching.length > limit, projects: all.projects, approvalCount,
    counts: { running: count("running"), waiting: count("waiting"), error: count("error", "stalled"), draft: count("draft"), done: count("done"), total: items.length } };
}

export async function loadJobsHub(locale: Locale, filter: HubFilter = "all", now = Date.now(), limit = HUB_LIMIT, project?: string): Promise<HubData> {
  return applyFilter(await collectHub(locale, now), filter, limit, project);
}

type Scan = ReturnType<typeof collectHub>;
// Dil başına ayrı bellek: iki dilde açık sekme birbirinin listesini sürekli düşürmesin.
const cache = new Map<Locale, { until: number; scan: Scan }>();
/** Tarama bu süreyi aşarsa istek hata verir (tarama arka planda sürer, sonraki istek biten sonucu kullanır). */
export const HUB_SCAN_MS = 30_000;
const withTimeout = <T>(promise: Promise<T>, ms: number): Promise<T> => new Promise<T>((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error("jobs hub scan timed out")), ms);
  promise.then((value) => { clearTimeout(timer); resolve(value); }, (error) => { clearTimeout(timer); reject(error); });
});
/**
 * Sayaç ve işler sayfası aynı anda sorduğunda tarama tekrarlanmasın diye tam listeyi 2 sn bellekte tutar.
 * Süren tarama da paylaşılır; 2 sn tarama bittiğinde başlar (yavaş taramada hep eski kalmasın).
 */
export async function loadJobsHubCached(locale: Locale, filter: HubFilter = "all", limit = HUB_LIMIT, project?: string): Promise<HubData> {
  let entry = cache.get(locale);
  if (!entry || entry.until < Date.now()) {
    const fresh = { until: Number.POSITIVE_INFINITY, scan: collectHub(locale, Date.now()) };
    entry = fresh;
    cache.set(locale, fresh);
    // Tarama biter bitmez süre başlar; hata olursa bellek atılır, bir sonraki istek yeniden dener.
    fresh.scan.then(() => { fresh.until = Date.now() + 2000; }, () => { cache.delete(locale); });
  }
  return applyFilter(await withTimeout(entry.scan, HUB_SCAN_MS), filter, limit, project);
}

/** Yalnız testler için: bellekteki listeyi atar. */
export function resetJobsHubCache(): void {
  cache.clear();
}

/**
 * Seçilen işleri siler. Durum her işte yeniden okunur (liste eskimiş olabilir): yalnız hata, durmuş ve taslak işler
 * silinir; çalışan, onay bekleyen ve biten iş reddedilir. Listede olmayan kimlik "bulunamadı" sayılır (silinmiş de olabilir). Bir işin hatası
 * diğerlerini durdurmaz; her iş için sonuç döner.
 */
export async function deleteHubItems(locale: Locale, targets: readonly HubDeleteTarget[]): Promise<HubDeleteResult[]> {
  const { items } = await collectHub(locale, Date.now());
  const byKey = new Map(items.map((item) => [`${item.projectId ?? ""}/${item.id}`, item]));
  const deps = { store: store(), repo: repo(), workDirOf, forgetJob, isBusy: episodeBusy, getJob };
  const results: HubDeleteResult[] = [];
  for (const target of targets) {
    const item = byKey.get(`${target.projectId ?? ""}/${target.id}`);
    if (!item) { results.push({ id: target.id, ok: false, title: target.id, error: translator(locale)("jobs.hub.delete.notFound") }); continue; }
    if (!HUB_DELETABLE.includes(item.status)) { results.push({ id: target.id, ok: false, title: item.title, error: translator(locale)("jobs.hub.delete.notAllowed") }); continue; }
    try {
      // Karakter bankası çizimi bir bölüm ya da iş kaydı değil, yalnız Studio işidir: silmek listeden düşürmektir.
      if (!target.projectId && target.id === CHARACTER_BANK_ID) forgetJob(CHARACTER_BANK_ID);
      else if (target.projectId) await deleteWorkById(deps, target.projectId, target.id);
      else await deleteEpisodeById(deps, target.id);
      results.push({ id: target.id, ok: true });
    } catch (error) {
      results.push({ id: target.id, ok: false, title: item.title, error: formatText(locale, errorText(error)) });
    }
  }
  cache.clear();
  return results;
}

async function failureOf(
  storage: ReturnType<typeof store>,
  record: { id: string; projectId?: string },
  failure: { at: string; stage: string; message: string; text?: import("@ys/core").Msg; provider?: string },
  locale: Locale,
) {
  const attempts = await readAttempts(storage, attemptsKey(record));
  const matching = attempts?.filter((entry) => entry.stage === failure.stage && entry.at <= failure.at && (entry.outcome === "failed" || entry.outcome === "budget")) ?? [];
  const last = matching.at(-1);
  if (!last) return { error: workErrorSummaryText(failure, locale) };
  const explanation = explainWorkFailure({
    httpStatus: last.httpStatus,
    code: last.outcome === "budget" ? "budget" : last.code,
    stage: last.stage,
    service: last.providerId ?? failure.provider,
    reason: last.message,
    repeated: matching.some((entry) => entry.id !== last.id && entry.providerId === last.providerId && entry.code === last.code),
  }, locale);
  return { error: explanation.sentence, failureAction: explanation.action };
}
