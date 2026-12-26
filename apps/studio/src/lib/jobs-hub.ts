import { characterDrawingHref, newCharacterHref, videoHref, videoStopHref, workDetailHref } from "./routes";
import "server-only";
import { attemptsKey, isWorkMember, readMembers, readAttempts, safeLogActivity, CHARACTER_BANK_ID, CharacterRepository, deleteDrawing, listRejectedDrawings, INBOX_PROJECT_ID, isShownProject, ProjectRepo, summaryGate, summaryStatus, workStatus, type WorkStatusId } from "@ys/pipeline/light";
import { exhaustedPhotoIndices } from "@ys/core";
import { errorText, formatText, LocalizedError, msg } from "@ys/core/messages";
import { deleteEpisodeById, deleteWorkById } from "@ys/pipeline/service";
import type { EpisodeSummary, RejectedDrawing, WorkState } from "@ys/pipeline/light";
import { HUB_DELETABLE, HUB_GROUPS, HUB_LIMIT, type HubDeleteResult, type HubDeleteTarget, type DraftReason, type HubData, type HubFilter, type HubItem } from "./jobs-hub-types";
import { type Translate, translator, type Locale } from "./i18n";
import { collectRunningAndLocked, workTitle } from "./projects";
import { bankJobHref } from "./bank-job-link";
import { drawingBusy, drawingPicture } from "./drawing-screen";
import { drawingScores, drawingSentence } from "./drawing-reasons";
import { episodeBusy, forgetJob, getJob, repo, store, workDirOf } from "./server";
import { cardState } from "./card-state";
import { explainStoredFailure, workErrorSummaryText } from "./work-failure";

const ACTIVITY_TAIL = 12;
/** Reddedilen çizim kartının kimlik öneki (`drawing-<32 onaltılık>`). */
const DRAWING_ITEM = "drawing-";
/** Kaydı olmayan çizim kartları: süren banka işi ve reddedilen çizimler. */
export const isDrawingJob = (id: string): boolean => id === CHARACTER_BANK_ID || /^drawing-[a-f0-9]{32}$/.test(id);

/** Taramadaki kart: oluşturulma anı her kartta vardır (Stüdyo akışı onunla sıralar). */
export type ScanItem = HubItem & { createdAt: string; cardState: NonNullable<HubItem["cardState"]> };

/** Listedeki bir kartın kaynağı: iş kaydı, bağlı ya da tek başına video özeti. */
export interface HubSource { work?: WorkState; episode?: EpisodeSummary }

/** Banka çiziminde gösterilecek en çok satır. */
const BANK_LOG_TAIL = 50;
/** Node'un kendi uyarıları iş logu değildir. */
const NODE_NOISE = /^\((node:\d+\)|Use `node )/;
const BANK_LOG_ERROR = /başarısız|düştü|hazırlanamadı|çizilemedi|hata|error|çıkış kodu/i;

/** Banka çiziminin kalıcı kaydı yoktur (durum dosyası yazılmaz): olaylar alt sürecin çıktısından gelir. */
function bankActivity(job: NonNullable<ReturnType<typeof getJob>>, fallbackAt: string): HubItem["activity"] {
  const lines = job.log.flatMap((line, index) => NODE_NOISE.test(line) ? [] : [{
    at: job.logAt?.[index] ?? fallbackAt, stage: "concept", level: BANK_LOG_ERROR.test(line) ? "error" as const : "info" as const,
    // Servisin hata gövdesi istemi yankılayabilir: satırdaki JSON gövdesi atılır, uzun satır kısaltılır.
    msg: line.trim().replace(/\{\s*"[\s\S]*$/, "…").slice(0, 500),
  }]);
  return safeLogActivity(lines.slice(-BANK_LOG_TAIL));
}

/** Reddedilen çizimin logu: çalışan işin çıktısı duruyorsa o, ardından kayıttaki puanlar ve kusurlar. */
function drawingActivity(t: Translate, drawing: RejectedDrawing, job: ReturnType<typeof getJob>, at: string): HubItem["activity"] {
  const { check } = drawing;
  const line = (level: "info" | "warn" | "error", text: string) => ({ at, stage: "concept", level, msg: text });
  const record = check
    ? [
        line("error", t("jobs.hub.drawing.failed", {
          n: check.attempts,
          scores: drawingScores(check).map(({ kind, score, min }) => `${t(`drawing.score.${kind}`)} ${t("drawing.score.value", { score, min })}`).join(", "),
        })),
        ...check.defects.map((defect) => line("warn", t("jobs.hub.drawing.defect", { defect }))),
      ]
    : [line("info", t("jobs.hub.drawing.legacy"))];
  return [...(job ? bankActivity(job, at) : [line("info", t("jobs.hub.drawing.gone"))]), ...safeLogActivity(record)];
}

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
  const items: ScanItem[] = [];
  // Stüdyo akışı kartı zenginleştirirken kaydın kendisine bakar (çıktı, ilerleme, tutar sorusu); liste cevabına girmez.
  const sources = new Map<string, HubSource>();
  const linked = new Set<string>();
  for (const [index, project] of projects.entries()) {
    for (const work of worksByProject[index]!) {
      const episodeId = work.kind === "video" && typeof work.input.episodeId === "string" ? work.input.episodeId : undefined;
      if (episodeId) linked.add(episodeId);
      const episode = episodeId ? episodesById.get(episodeId) : undefined;
      const info = workStatus(work, { jobStatus: runningWorkIds.has(work.id) ? "running" : undefined, locked: lockedWorkIds.has(work.id), episode, now });
      const workPage = workDetailHref(work.projectId, work.id);
      const failure = episode?.lastError ?? work.lastError;
      const card = cardState(episode ?? work, info.status);
      const failureView = card === "error" && failure ? await failureOf(storage, episode ?? work, failure, locale) : undefined;
      const projectIds = memberships.filter(({ project, members }) => isWorkMember(project, members, work)).map(({ project }) => project.id);
      const draftReason: DraftReason | undefined = (episode ?? work).stoppedAt ? "abandoned" : info.status !== "draft" ? undefined
        : episodeId && !episode ? "videoMissing"
          : Object.keys(episode?.done ?? work.done).length ? "abandoned" : "notStarted";
      sources.set(`${project.id}/${work.id}`, { work, ...(episode ? { episode } : {}) });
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
        // Düz sürdürmenin yetmediği işler: yarım oyun varlığı öğeleri ve çizim hakkı dolan fotoğraf (aynı hatayı verirdi).
        ...((work.kind === "game-asset" && work.items?.some(({ status }) => status === "unknown" || status === "failed" || status === "submitted"))
          || (work.kind === "photo" && exhaustedPhotoIndices(work.input).length) ? { itemRetry: true } : {}),
        at: work.heartbeatAt ?? work.lastError?.at ?? work.createdAt,
        createdAt: work.createdAt,
        ...(episodeId ? { episodeId } : {}),
        href: episode ? videoHref(episode.id) : workPage,
        logHref: episode ? videoStopHref(episode.id, "details") : workPage,
        activity: safeLogActivity((work.activity ?? []).slice(-ACTIVITY_TAIL)),
      });
    }
  }
  for (const episode of episodes) {
    if (linked.has(episode.id)) continue;
    const info = summaryStatus(episode, now);
    const gate = summaryGate(episode, info);
    const status: WorkStatusId = episode.stoppedAt || info.status === "idle" ? "draft" : info.status;
    const card = cardState(episode, status);
    const failureView = card === "error" && episode.lastError ? await failureOf(storage, episode, episode.lastError, locale) : undefined;
    sources.set(`/${episode.id}`, { episode });
    items.push({
      id: episode.id,
      kind: "video",
      episodeId: episode.id,
      status,
      cardState: card,
      projectIds: [],
      title: episode.title || episode.input.topic,
      ...(info.stage ? { stage: info.stage } : {}),
      ...(gate ? { gate } : {}),
      ...(status === "draft" ? { draftReason: Object.keys(episode.done).length ? "abandoned" as const : "notStarted" as const } : {}),
      ...(failureView ?? {}),
      at: episode.heartbeatAt ?? episode.createdAt,
      createdAt: episode.createdAt,
      href: videoHref(episode.id),
      logHref: videoStopHref(episode.id, "details"),
      activity: [],
    });
  }
  // Kalite kontrolünden geçemeyen banka çizimleri depoda durur: Stüdyo yeniden başlasa da karttan açılır.
  const drawings = await listRejectedDrawings(storage).catch(() => []);
  const t = translator(locale);
  // Karakter bankasına çizim işi iş kaydı olmadan çalışan bir Studio işidir; listede ve sayaçta görünmeli.
  const bank = getJob(CHARACTER_BANK_ID);
  const fixed = bank?.bankForm?.drawing;
  // Başarısız işin kalıcı kaydı varsa genel "tamamlanamadı" kartı yinelenmez; işin çıktısı o kaydın loguna girer.
  const produced = bank?.status === "error"
    ? drawings.find((drawing) => drawing.request && drawing.request.at >= bank.startedAt && drawing.request.at <= bank.endedAt!)
    : undefined;
  // Kullanıcının kendi iptal ettiği çizim hata sayılmaz.
  if (bank && !bank.cancelled && !produced && (bank.status === "running" || bank.status === "error")) {
    const failed = bank.status === "error";
    const at = bank.endedAt ?? new Date(now).toISOString();
    const name = (fixed ? drawings.find((drawing) => drawing.id === fixed)?.name : undefined) ?? bank.bankForm?.name;
    const href = failed || fixed ? bankJobHref(bank.bankForm) : newCharacterHref({ kind: "video" });
    items.push({ id: CHARACTER_BANK_ID, kind: "character", status: failed ? "error" : "running", cardState: failed ? "error" : "running", title: name ?? t((failed ? "jobs.hub.bankFailedTitle" : bank.label) as never), at, createdAt: bank.startedAt, href, ...(failed ? { error: t("jobs.hub.bankFailed") } : {}), activity: bankActivity(bank, at) });
  }
  for (const drawing of drawings) {
    // Düzeltmesi süren çizimin kartı, süren iştir.
    if (bank?.status === "running" && fixed === drawing.id) continue;
    const at = drawing.at ?? new Date(0).toISOString();
    items.push({ id: `${DRAWING_ITEM}${drawing.id}`, kind: "character", status: "error", cardState: "error", projectIds: [], title: drawing.name, error: drawingSentence(t, drawing.check), at, createdAt: at, href: characterDrawingHref(drawing.id), picture: drawingPicture(drawing), activity: drawingActivity(t, drawing, drawing.id === produced?.id || drawing.id === fixed ? bank : undefined, at) });
  }
  items.sort((a, b) => rank(a.status) - rank(b.status) || b.at.localeCompare(a.at));
  return { items, sources, projects: visibleProjects.map(({ id, name }) => ({ id, name })) };
}

interface HubQuery {
  /** Proje kimliği; `projesiz` hiçbir projede olmayan işler. */
  project?: string;
  /** Bağlantıyla gelinen iş: ilk sayfada olmasa da listeye girer. */
  job?: string;
}

/** Süzgeç sayılar hesaplandıktan sonra uygulanır, kesme (HUB_LIMIT) süzgeçten sonra yapılır. */
function applyFilter(all: Awaited<Scan>, filter: HubFilter, limit = HUB_LIMIT, { project, job }: HubQuery = {}): HubData {
  const inProject = !project ? all.items : all.items.filter((item) => project === INBOX_PROJECT_ID
    ? !item.projectIds?.length : item.projectIds?.includes(project));
  const matching = filter === "all" ? inProject : inProject.filter((item) => HUB_GROUPS[filter].includes(item.status));
  const items = matching.slice(0, limit);
  if (job && !items.some((item) => item.id === job)) {
    const wanted = matching.find((item) => item.id === job);
    if (wanted) items.splice(limit - 1, 1, wanted);
  }
  const count = (...ids: WorkStatusId[]) => inProject.filter((item) => ids.includes(item.status)).length;
  const approvalCount = inProject.filter((item) => item.cardState === "waiting").length;
  return { items, truncated: matching.length > limit, projects: all.projects, approvalCount,
    counts: { running: count("running"), waiting: count("waiting"), error: count("error", "stalled"), draft: count("draft"), done: count("done"), total: inProject.length } };
}

export async function loadJobsHub(locale: Locale, filter: HubFilter = "all", now = Date.now(), limit = HUB_LIMIT, query?: HubQuery): Promise<HubData> {
  return applyFilter(await collectHub(locale, now), filter, limit, query);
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
export async function loadJobsHubCached(locale: Locale, filter: HubFilter = "all", limit = HUB_LIMIT, query?: HubQuery): Promise<HubData> {
  return applyFilter(await scanJobsCached(locale), filter, limit, query);
}

/** Bellekteki tam tarama (İşler, sayaç ve Stüdyo akışı aynı taramayı paylaşır). */
export async function scanJobsCached(locale: Locale): Promise<Awaited<Scan>> {
  let entry = cache.get(locale);
  if (!entry || entry.until < Date.now()) {
    const fresh = { until: Number.POSITIVE_INFINITY, scan: collectHub(locale, Date.now()) };
    entry = fresh;
    cache.set(locale, fresh);
    // Tarama biter bitmez süre başlar; hata olursa bellek atılır, bir sonraki istek yeniden dener.
    fresh.scan.then(() => { fresh.until = Date.now() + 2000; }, () => { cache.delete(locale); });
  }
  return withTimeout(entry.scan, HUB_SCAN_MS);
}

/** Yalnız testler için: bellekteki listeyi atar. */
export function resetJobsHubCache(): void {
  cache.clear();
}

/**
 * Seçilen işleri siler (`done`: bitenler de, `waiting`: onay bekleyenler de). Durum her işte yeniden okunur (liste eskimiş olabilir):
 * hata, durmuş ve taslak işler silinir; biten ve onay bekleyen iş yalnız bayrağıyla, çalışan iş hiç silinmez. Listede olmayan kimlik "bulunamadı" sayılır (silinmiş de olabilir). Bir işin hatası
 * diğerlerini durdurmaz; her iş için sonuç döner.
 */
export async function deleteHubItems(locale: Locale, targets: readonly HubDeleteTarget[], { done = false, waiting = false }: { done?: boolean; waiting?: boolean } = {}): Promise<HubDeleteResult[]> {
  const { items } = await collectHub(locale, Date.now());
  const byKey = new Map(items.map((item) => [`${item.projectId ?? ""}/${item.id}`, item]));
  const storage = store();
  const checkDeleteStatus = (status: string) => {
    if (!HUB_DELETABLE.includes(status === "idle" ? "draft" : status as WorkStatusId) && !(done && status === "done") && !(waiting && targets.length === 1 && status === "waiting")) {
      throw new Error(translator(locale)(status === "running" ? "work.delete.running" : "jobs.hub.delete.notAllowed"));
    }
  };
  const deps = { store: storage, repo: repo(), workDirOf, forgetJob, isBusy: episodeBusy, getJob, checkDeleteStatus };
  const results: HubDeleteResult[] = [];
  for (const target of targets) {
    const item = byKey.get(`${target.projectId ?? ""}/${target.id}`);
    if (!item) { results.push({ id: target.id, ok: false, title: target.id, error: translator(locale)("jobs.hub.delete.notFound") }); continue; }
    // Tek işin onaylanmış "Sil"i bitmiş ve onay bekleyen işi de siler; İşler'in toplu seçimi onay bekleyeni seçtirmez.
    if (!HUB_DELETABLE.includes(item.status) && !(done && item.status === "done") && !(waiting && targets.length === 1 && item.status === "waiting")) {
      results.push({ id: target.id, ok: false, title: item.title, error: translator(locale)(item.status === "running" ? "work.delete.running" : "jobs.hub.delete.notAllowed") });
      continue;
    }
    try {
      // Karakter bankası çizimi bir bölüm ya da iş kaydı değil, yalnız Studio işidir: silmek listeden düşürmektir.
      if (!target.projectId && target.id === CHARACTER_BANK_ID) {
        if (getJob(CHARACTER_BANK_ID)?.status === "running") throw new LocalizedError(msg("api.busy"));
        forgetJob(CHARACTER_BANK_ID);
      }
      else if (!target.projectId && target.id.startsWith(DRAWING_ITEM)) {
        const id = target.id.slice(DRAWING_ITEM.length);
        if (drawingBusy(id)) throw new LocalizedError(msg("api.busy"));
        await deleteDrawing(storage, id);
      }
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
  failure: Parameters<typeof explainStoredFailure>[0],
  locale: Locale,
) {
  // Okunamayan tek deneme dosyası bütün listeyi düşürmez: cümle yalnız kayıtlı hatadan kurulur.
  const attempts = await readAttempts(storage, attemptsKey(record)).catch(() => null);
  const summarize = (language: Locale) => {
    const { sentence, action, button } = explainStoredFailure(failure, attempts, language);
    const detail = workErrorSummaryText(failure, language);
    const recipe = button === translator(language)("job-failure.button.recipe");
    return { error: sentence, ...(detail !== sentence ? { failureDetail: detail } : {}), failureAction: action, failureButton: button, ...(recipe ? { failureRecipe: true } : {}) };
  };
  const primary = summarize(locale);
  const alternate = summarize(locale === "tr" ? "en" : "tr");
  const byLocale = (view: ReturnType<typeof summarize>) => ({ error: view.error, ...(view.failureDetail ? { detail: view.failureDetail } : {}), button: view.failureButton });
  return { ...primary, failureByLocale: { [locale]: byLocale(primary), [locale === "tr" ? "en" : "tr"]: byLocale(alternate) } };
}
