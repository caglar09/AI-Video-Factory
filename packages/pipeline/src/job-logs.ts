import { maskHome, redactFailureRaw, redactMsg } from "@ys/core";
import { getJson, type AssetStore } from "@ys/storage";
import { attemptsKey, readAttempts, type AttemptRecord } from "./attempts.ts";
import type { WorkActivityEntry } from "./state.ts";

const EPISODE = /^episodes\/([a-zA-Z0-9_-]+)\/state\.json$/;
const WORK = /^projects\/([a-zA-Z0-9_-]+)\/works\/([a-zA-Z0-9_-]+)\/state\.json$/;
const ID = /^[a-zA-Z0-9_-]+$/;
const errorAttempt = (attempt: AttemptRecord) => attempt.outcome === "failed" || attempt.outcome === "budget";

type LogSource = { id: string; projectId?: string; key: string };
type LogState = { input?: { episodeId?: unknown }; activity?: WorkActivityEntry[] };

export interface JobLog {
  id: string;
  projectId?: string;
  attempts: AttemptRecord[] | null;
  activity: WorkActivityEntry[];
}

export function safeLogActivity(activity: WorkActivityEntry[], errors = false): WorkActivityEntry[] {
  return activity.filter((line) => !errors || line.level === "error").map((line) => ({
    ...line,
    msg: redactFailureRaw(line.msg),
    text: line.text && maskHome(redactMsg(line.text)),
    model: line.model && redactFailureRaw(line.model),
    provider: line.provider && redactFailureRaw(line.provider),
  }));
}

export async function jobLog(store: AssetStore, id: string, projectId?: string, errors = false): Promise<JobLog | null> {
  if (!ID.test(id) || (projectId !== undefined && !ID.test(projectId))) return null;
  if (projectId) return readLog(store, { id, projectId, key: `projects/${projectId}/works/${id}/state.json` }, errors);
  const episode = await readLog(store, { id, key: `episodes/${id}/state.json` }, errors);
  if (episode) return episode;
  const work = (await jobSources(store, false)).find((entry) => entry.id === id);
  return work ? readLog(store, work, errors) : null;
}

async function jobSources(store: AssetStore, episodes = true): Promise<LogSource[]> {
  const [works, video] = await Promise.all([store.list("projects/"), episodes ? store.list("episodes/") : []]);
  return [...works, ...video].sort().flatMap((key) => {
    const work = WORK.exec(key);
    if (work) return [{ key, projectId: work[1], id: work[2]! }];
    const episode = EPISODE.exec(key);
    return episode ? [{ key, id: episode[1]! }] : [];
  });
}

function safeAttempt(attempt: AttemptRecord): AttemptRecord {
  return {
    ...attempt,
    message: attempt.message && redactFailureRaw(attempt.message).slice(0, 300),
    raw: attempt.raw && redactFailureRaw(attempt.raw),
    providerId: attempt.providerId && redactFailureRaw(attempt.providerId),
    model: attempt.model && redactFailureRaw(attempt.model),
    item: attempt.item && redactFailureRaw(attempt.item),
    fallbackTo: attempt.fallbackTo && redactFailureRaw(attempt.fallbackTo),
  };
}

async function readLog(store: AssetStore, source: LogSource, errors: boolean): Promise<JobLog | null> {
  const state = await getJson<LogState>(store, source.key);
  if (!state) return null;
  const linkedId = state.input?.episodeId;
  const linked = typeof linkedId === "string" && ID.test(linkedId);
  const episode = linked ? await getJson<LogState>(store, `episodes/${linkedId}/state.json`) : null;
  const attempts = await readAttempts(store, attemptsKey(episode ? { id: linkedId as string } : source));
  return {
    id: source.id, projectId: source.projectId,
    attempts: attempts && (errors ? attempts.filter(errorAttempt) : attempts).map(safeAttempt),
    activity: safeLogActivity(episode?.activity ?? state.activity ?? [], errors),
  };
}

export async function jobLogs(store: AssetStore, options: { cursor?: string; limit: number; errors: boolean }) {
  const sources = (await jobSources(store)).filter(({ key }) => key > (options.cursor ?? ""));
  const page = sources.slice(0, options.limit);
  const items = await Promise.all(page.map((entry) =>
    // Okunamayan tek iş bütün listeyi düşürmez; o iş tek başına istenince hata görünür.
    readLog(store, entry, options.errors).catch((): JobLog => ({ id: entry.id, projectId: entry.projectId, attempts: null, activity: [] }))));
  return { items: items.filter((item) => item !== null), nextCursor: sources.length > page.length ? page.at(-1)?.key : undefined };
}

/** Ayrıntı uçları tam logu, durum çağrıları yalnız son denemenin kısa özetini taşır. */
export function attemptSummary(attempts: AttemptRecord[] | null | undefined) {
  if (!attempts) return null;
  const last = attempts.at(-1);
  return {
    count: attempts.length,
    errors: attempts.filter(errorAttempt).length,
    latest: last ? {
      at: last.at, stage: last.stage, providerId: last.providerId, model: last.model,
      outcome: last.outcome, httpStatus: last.httpStatus, code: last.code,
      durationMs: last.durationMs, fallbackTo: last.fallbackTo,
    } : null,
  };
}
