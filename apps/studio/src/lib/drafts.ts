"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Araç panellerinin taslağı (plan §7.8, Q5): panele yazılan hiçbir şey kaybolmaz. Yer `localStorage`, araç ve proje
 * başına tek taslak: anahtar `ys.draft.<araç>.<proje ya da none>`, değer `{v, at, values, refs}`. Yüklenen resimler
 * galeriye hemen yazıldığı için `refs`'te yalnız galeri kimlikleri durur. 30 günden eski taslak silinir. Bozuk kayıt boş
 * taslak verir; şema sürümü değişse de taslak atılmaz, tanınan alanlar alınır.
 */
export const DRAFT_VERSION = 1;
export const DRAFT_PREFIX = "ys.draft.";
export const DRAFT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export type DraftValues = Record<string, unknown>;
export interface StoredDraft { v: number; at: string; values: DraftValues; refs: string[] }

/** Anahtar parçası: araç ya da proje kimliği. Nokta ve boşluk anahtarı bozar, izin verilmez. */
const PART = /^[a-z0-9][a-z0-9-]{0,120}$/;

export function draftKey(tool: string, project?: string): string {
  if (!PART.test(tool)) throw new Error(`draft tool: ${tool}`);
  return `${DRAFT_PREFIX}${tool}.${project && PART.test(project) ? project : "none"}`;
}

type Kind = "string" | "number" | "boolean" | "array" | "object" | "null";
const kindOf = (value: unknown): Kind | undefined => {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  const type = typeof value;
  return type === "string" || type === "number" || type === "boolean" || type === "object" ? type : undefined;
};

/**
 * Kayıttaki değerlerden yalnız tanınanlar: varsayılanlarda olan ve aynı türde olan alanlar. `null` varsayılan her türü
 * kabul eder (seçimlik alan). Bilinmeyen ya da türü değişmiş alan varsayılanına döner.
 */
export function recognized<V extends DraftValues>(defaults: V, stored: unknown): V {
  if (kindOf(stored) !== "object") return { ...defaults };
  const out: DraftValues = { ...defaults };
  for (const [key, fallback] of Object.entries(defaults)) {
    if (!Object.hasOwn(stored as object, key)) continue;
    const value = (stored as DraftValues)[key];
    const kind = kindOf(value);
    if (kind && (fallback === null || kind === kindOf(fallback))) out[key] = value;
  }
  return out as V;
}

function parse(raw: string | null, now: number): StoredDraft | "broken" | undefined {
  if (raw === null) return undefined;
  try {
    const value = JSON.parse(raw) as Partial<StoredDraft> | null;
    const at = typeof value?.at === "string" ? Date.parse(value.at) : NaN;
    if (!value || typeof value !== "object" || !Number.isFinite(at) || typeof value.v !== "number") return "broken";
    if (now - at > DRAFT_MAX_AGE_MS) return "broken";
    return { v: value.v, at: value.at!, values: (value.values ?? {}) as DraftValues, refs: Array.isArray(value.refs) ? value.refs.filter((r): r is string => typeof r === "string") : [] };
  } catch {
    return "broken";
  }
}

/** Tarayıcı deposuna erişim; sunucuda, gizli kipte ya da kapatılmışsa erişim hata verir, o zaman taslak tutulmaz. */
export function draftStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

export interface LoadedDraft<V> { values: V; refs: string[]; at?: string }

/** Taslağı okur. Yoksa varsayılanlar; bozuk ya da eskiyse kayıt silinir ve varsayılanlar döner. */
export function readDraft<V extends DraftValues>(storage: Storage | undefined, key: string, defaults: V, now = Date.now()): LoadedDraft<V> {
  let raw: string | null = null;
  try {
    raw = storage?.getItem(key) ?? null;
  } catch {
    raw = null;
  }
  const stored = parse(raw, now);
  if (stored === "broken") {
    removeDraft(storage, key);
    return { values: { ...defaults }, refs: [] };
  }
  if (!stored) return { values: { ...defaults }, refs: [] };
  return { values: recognized(defaults, stored.values), refs: stored.refs, at: stored.at };
}

/** Taslağı yazar. Depo doluysa ya da kapalıysa yazılamaz; false döner, panel çalışmaya devam eder. */
export function writeDraft(storage: Storage | undefined, key: string, values: DraftValues, refs: readonly string[] = [], now = Date.now()): string | undefined {
  const raw = JSON.stringify({ v: DRAFT_VERSION, at: new Date(now).toISOString(), values, refs: [...refs] } satisfies StoredDraft);
  try {
    if (!storage) return undefined;
    storage.setItem(key, raw);
    return raw;
  } catch {
    return undefined;
  }
}

export function removeDraft(storage: Storage | undefined, key: string): void {
  try {
    storage?.removeItem(key);
  } catch {
    // Silinemeyen taslak bir sonraki okumada yine bozuk sayılır.
  }
}

/** Bütün eski ya da bozuk taslakları siler (30 gün). */
export function pruneDrafts(storage: Storage | undefined, now = Date.now()): void {
  if (!storage) return;
  const keys: string[] = [];
  try {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key?.startsWith(DRAFT_PREFIX)) keys.push(key);
    }
    for (const key of keys) if (parse(storage.getItem(key), now) === "broken") storage.removeItem(key);
  } catch {
    // Depo okunamıyorsa temizlik bir dahaki açılışa kalır.
  }
}

/**
 * Dönüşte gelen karakter seçime eklenir (§7.8): seçili değilse sona eklenir, sınır doluysa en eskisi düşer. `known`
 * verilirse (var olan karakterler) silinmiş karakterler seçimden düşer ve `dropped` ile söylenir.
 */
export function withPickedCharacter(selected: readonly string[], pick: string | undefined, options: { max?: number; known?: ReadonlySet<string> } = {}): { ids: string[]; dropped: string[] } {
  const { max = Infinity, known } = options;
  const dropped = known ? selected.filter((id) => !known.has(id)) : [];
  let ids = selected.filter((id) => !dropped.includes(id));
  if (pick && !ids.includes(pick) && (!known || known.has(pick))) ids = [...ids, pick];
  if (pick && known && !known.has(pick)) dropped.push(pick);
  return { ids: ids.slice(Math.max(0, ids.length - max)), dropped };
}

export interface DraftHandle<V extends DraftValues> {
  values: V;
  refs: string[];
  /** Kayıt okundu mu: sunucuda ve ilk çizimde varsayılanlar görünür, sonra taslak gelir. */
  ready: boolean;
  /** Aynı araç başka sekmede de açık ve orada yazıldı: son yazan kazanır, burası uyarılır. */
  stale: boolean;
  set: (patch: Partial<V>, refs?: readonly string[]) => void;
  /** Öbür sekmenin yazdığını alır. */
  reload: () => void;
  /** Gönderimden sonra taslak silinir, değerler varsayılana döner. */
  clear: () => void;
}

/**
 * Panelin taslağı. Her değişiklik hemen yazılır (sayfa kapanırsa kaybolmasın). Proje değişince o projenin taslağı okunur.
 * Başka sekme aynı anahtarı yazarsa `stale` olur; bu sekme yazmaya devam ederse son yazan kazanır.
 */
export function useDraft<V extends DraftValues>(tool: string, project: string | undefined, defaults: V): DraftHandle<V> {
  const key = draftKey(tool, project);
  const defaultsRef = useRef(defaults);
  const [state, setState] = useState<{ key: string; values: V; refs: string[]; ready: boolean }>({ key, values: defaults, refs: [], ready: false });
  const [stale, setStale] = useState(false);
  const lastWritten = useRef<string | null>(null);

  const load = useCallback(() => {
    const storage = draftStorage();
    const loaded = readDraft(storage, key, defaultsRef.current);
    lastWritten.current = storage?.getItem(key) ?? null;
    setState({ key, values: loaded.values, refs: loaded.refs, ready: true });
    setStale(false);
  }, [key]);

  useEffect(() => {
    pruneDrafts(draftStorage());
    load();
  }, [load]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === key && event.newValue !== lastWritten.current) setStale(true);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [key]);

  const set = useCallback((patch: Partial<V>, refs?: readonly string[]) => {
    setState((current) => {
      const next = { ...current, values: { ...current.values, ...patch }, refs: refs ? [...refs] : current.refs };
      lastWritten.current = writeDraft(draftStorage(), current.key, next.values, next.refs) ?? null;
      return next;
    });
  }, []);

  const clear = useCallback(() => {
    removeDraft(draftStorage(), key);
    lastWritten.current = null;
    setState({ key, values: { ...defaultsRef.current }, refs: [], ready: true });
    setStale(false);
  }, [key]);

  // Proje değiştiyse eski anahtarın değerleri gösterilmez; okuma efektte yapılır.
  const current = state.key === key ? state : { key, values: defaultsRef.current, refs: [], ready: false };
  return { values: current.values, refs: current.refs, ready: current.ready, stale, set, reload: load, clear };
}
