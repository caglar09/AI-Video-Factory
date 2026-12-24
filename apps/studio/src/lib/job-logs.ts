import "server-only";
import { jobLog, type AttemptRecord, type WorkActivityEntry } from "@ys/pipeline/light";
import type { Locale } from "./i18n";
import { scanJobsCached } from "./jobs-hub";
import { store } from "./server";

export interface AllLogItem {
  /** Sayfalama imleci ve listedeki anahtar. */
  key: string;
  id: string;
  projectId?: string;
  title: string;
  at: string;
  attempts: AttemptRecord[] | null;
  activity: WorkActivityEntry[];
}

export interface AllLogs { items: AllLogItem[]; nextCursor?: string }

/**
 * "Bütün loglar" (16): İşler listesindeki işler, en yenisi önce. Liste İşler taramasından geldiği için bir videonun
 * denemeleri iki kez (iş kaydı ve bölüm) görünmez.
 */
export async function allLogs(locale: Locale, { cursor, limit, errors }: { cursor?: string; limit: number; errors: boolean }): Promise<AllLogs> {
  const { items } = await scanJobsCached(locale);
  const ordered = items
    .map((item) => ({ item, key: `${item.at}|${item.projectId ?? ""}/${item.id}` }))
    .sort((a, b) => (a.key < b.key ? 1 : -1))
    .filter(({ key }) => !cursor || key < cursor);
  const page = ordered.slice(0, limit);
  const logs = await Promise.all(page.map(async ({ item, key }): Promise<AllLogItem> => {
    // Okunamayan tek iş bütün listeyi düşürmez; o iş tek başına açılınca hata görünür.
    const log = await jobLog(store(), item.id, item.projectId, errors).catch(() => null);
    return {
      key, id: item.id, ...(item.projectId ? { projectId: item.projectId } : {}), title: item.title, at: item.at,
      attempts: log?.attempts ?? null, activity: log?.activity ?? item.activity,
    };
  }));
  return { items: logs, ...(ordered.length > page.length ? { nextCursor: page.at(-1)!.key } : {}) };
}
