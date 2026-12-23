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
  /** Deftere yazılan tutarla aynıdır; yalnız "budget" satırında yapılmayan çağrının tahminidir ve harcama sayılmaz. */
  costMicros?: number;
  priceKnown?: boolean;
}

export const attemptsKey = (record: { id: string; projectId?: string }) => record.projectId
  ? `projects/${record.projectId}/works/${record.id}/attempts.json`
  : `episodes/${record.id}/attempts.json`;

/** Dosya yoksa null. Bozuk dosya da null sayılır: teknik kayıt ne işi ne de İşler ekranını durdurur. */
export async function readAttempts(store: AssetStore, key: string): Promise<AttemptRecord[] | null> {
  try {
    const records = await getJson<AttemptRecord[]>(store, key);
    return Array.isArray(records) ? records : null;
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

const LIMIT = 500;
const FLUSH_MS = 2000;

/** İş kilidinin sahibi yazar. Depo atomik yayınlar; kesilen yazma önceki dosyayı bozmaz. */
export async function openAttempts(store: AssetStore, key: string) {
  // Okunamayan (bozuk değil) dosyanın üstüne yazılmaz: eski kayıt kaybolmasın, iş de bu yüzden durmasın.
  let writable = true;
  const existing = await readAttempts(store, key).catch(() => { writable = false; return null; });
  let records = existing ?? [];
  let fresh = existing === null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let tail = Promise.resolve();
  let dirty = false;

  function flush(): Promise<void> {
    clearTimeout(timer);
    timer = undefined;
    const writing = tail.then(async () => {
      if (!dirty || !writable) return;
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
    /**
     * Aşama sonu: yazılamayan kayıt bellekte kalır, sonraki yazmada yeniden denenir; biten iş bu yüzden hata vermez.
     * Hiç model çağrısı olmayan adım da boş dosya bırakır: dosyasız iş yalnız eski sürümde yapılan iştir.
     */
    settle: () => {
      if (fresh && !records.length) dirty = true;
      fresh = false;
      return flush().catch(() => {});
    },
  };
}
