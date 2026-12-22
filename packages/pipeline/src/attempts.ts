import { randomUUID } from "node:crypto";
import type { AgentRole, Capability, ModelTaskId } from "@ys/core";
import { getJson, putJson, type AssetStore } from "@ys/storage";

export interface AttemptRecord {
  id: string;
  at: string;
  durationMs: number;
  stage: string;
  item?: string;
  task?: ModelTaskId;
  capability?: Capability;
  agent?: AgentRole;
  providerId?: string;
  model?: string;
  billing?: "free" | "subscription" | "paid" | "unknown";
  outcome: "ok" | "failed" | "budget" | "cached" | "stopped";
  httpStatus?: number;
  code?: string;
  message?: string;
  raw?: string;
  fallbackTo?: string;
  costMicros?: number;
  priceKnown?: boolean;
}

export const attemptsKey = (record: { id: string; projectId?: string }) => record.projectId
  ? `projects/${record.projectId}/works/${record.id}/attempts.json`
  : `episodes/${record.id}/attempts.json`;

export const readAttempts = (store: AssetStore, key: string) => getJson<AttemptRecord[]>(store, key);

const LIMIT = 500;
const FLUSH_MS = 2000;

/** İş kilidinin sahibi yazar. Depo atomik yayınlar; kesilen yazma önceki dosyayı bozmaz. */
export async function openAttempts(store: AssetStore, key: string) {
  let records = await readAttempts(store, key) ?? [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let tail = Promise.resolve();
  let dirty = false;

  function flush(): Promise<void> {
    clearTimeout(timer);
    timer = undefined;
    const writing = tail.then(async () => {
      if (!dirty) return;
      dirty = false;
      try {
        await putJson(store, key, records);
      } catch (error) {
        dirty = true;
        throw error;
      }
    });
    tail = writing.catch(() => {});
    return writing;
  }

  return {
    add(entry: Omit<AttemptRecord, "id" | "at">) {
      records.push({ ...entry, id: randomUUID(), at: new Date().toISOString() });
      dirty = true;
      if (records.length > LIMIT) records = records.slice(-LIMIT);
      timer ??= setTimeout(() => { void flush().catch(() => {}); }, FLUSH_MS);
    },
    flush,
  };
}
