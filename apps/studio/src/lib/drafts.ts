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
const DAY_MS = 24 * 60 * 60 * 1000;
export const DRAFT_MAX_AGE_MS = 30 * DAY_MS;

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
 * kabul eder (seçimlik alan). Kayıtta olmayan, bilinmeyen ya da türü değişmiş alan dönmez.
 */
export function knownFields<V extends DraftValues>(defaults: V, stored: unknown): Partial<V> {
  const out: DraftValues = {};
  if (kindOf(stored) !== "object") return out as Partial<V>;
  for (const [key, fallback] of Object.entries(defaults)) {
    if (!Object.hasOwn(stored as object, key)) continue;
    const value = (stored as DraftValues)[key];
    const kind = kindOf(value);
    if (kind && (fallback === null || kind === kindOf(fallback))) out[key] = value;
  }
  return out as Partial<V>;
}

/** Varsayılanların üstüne taslağın tanınan alanları; taslakta olmayan alan varsayılanını gösterir. */
export function recognized<V extends DraftValues>(defaults: V, stored: unknown): V {
  return { ...defaults, ...knownFields(defaults, stored) };
}

function parse(raw: string | null, now: number): StoredDraft | "broken" | undefined {
  if (raw === null) return undefined;
  try {
    const value = JSON.parse(raw) as Partial<StoredDraft> | null;
    const at = typeof value?.at === "string" ? Date.parse(value.at) : NaN;
    if (!value || typeof value !== "object" || !Number.isFinite(at) || typeof value.v !== "number") return "broken";
    // Saati ileri alınmış makinede yazılan kayıt hiç eskimezdi: bir günden ileri tarihli kayıt bozuk sayılır.
    if (now - at > DRAFT_MAX_AGE_MS || at - now > DAY_MS) return "broken";
    return { v: value.v, at: value.at!, values: kindOf(value.values) === "object" ? value.values as DraftValues : {}, refs: Array.isArray(value.refs) ? value.refs.filter((r): r is string => typeof r === "string") : [] };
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

/** `saved`: taslakta yazılı, tanınan alanlar (kalanı o anki varsayılandan gelir). */
export interface LoadedDraft<V> { values: V; saved: Partial<V>; refs: string[]; at?: string }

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
    return { values: { ...defaults }, saved: {}, refs: [] };
  }
  if (!stored) return { values: { ...defaults }, saved: {}, refs: [] };
  const saved = knownFields(defaults, stored.values);
  return { values: { ...defaults, ...saved }, saved, refs: stored.refs, at: stored.at };
}

/** Taslağı yazar. Depo doluysa ya da kapalıysa yazılamaz; `undefined` döner, panel çalışmaya devam eder. */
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
  /** Son yazım tutmadı (depo dolu, gizli kip, kapalı): panel "Taslak bu tarayıcıda saklanamıyor" der. */
  unsaved: boolean;
  set: (patch: Partial<V>, refs?: readonly string[]) => void;
  /** Öbür sekmenin yazdığını alır. */
  reload: () => void;
  /** Gönderimden sonra taslak silinir, değerler varsayılana döner. */
  clear: () => void;
}

const sameValues = (a: DraftValues, b: DraftValues) => {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => Object.is(a[k], b[k]));
};

interface Held<V> { key: string; saved: Partial<V>; refs: string[]; ready: boolean }

/**
 * Panelin taslağı. Her değişiklik hemen yazılır (sayfa kapanırsa kaybolmasın). Proje değişince o projenin taslağı okunur.
 * Taslakta yalnız kullanıcının değiştirdiği (ya da taslakta yazılı olan) alanlar durur; kalan alanlar her çizimde o anki
 * varsayılandan gelir, böylece proje değişince ya da varsayılan sonradan gelince yenisi görünür. Başka sekme aynı
 * anahtarı yazarsa `stale` olur; bu sekme yazmaya devam ederse son yazan kazanır.
 */
export function useDraft<V extends DraftValues>(tool: string, project: string | undefined, defaults: V): DraftHandle<V> {
  const key = draftKey(tool, project);
  const keyRef = useRef(key);
  keyRef.current = key;
  const defaultsRef = useRef(defaults);
  defaultsRef.current = defaults;
  const [state, setState] = useState<Held<V>>({ key, saved: {}, refs: [], ready: false });
  const [stale, setStale] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  const lastWritten = useRef<string | null>(null);
  const shown = useRef<V>(defaults);

  const read = (at: string): Held<V> => {
    const loaded = readDraft(draftStorage(), at, defaultsRef.current);
    return { key: at, saved: loaded.saved, refs: loaded.refs, ready: true };
  };

  const load = useCallback(() => {
    lastWritten.current = draftStorage()?.getItem(key) ?? null;
    setState(read(key));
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

  // Yazılacak anahtar her zaman şimdiki projeninki: proje değişip okuma efekti henüz çalışmadıysa o projenin taslağı
  // önce okunur, değişiklik onun üstüne yazılır (eski projenin taslağına gitmez).
  // `unsaved` güncelleyicinin içinde ayarlanmaz (React güncelleyiciyi iki kez çağırabilir; yazma aynı değeri yazar, zararsız):
  // sonuç ref'e yazılır, durum değişince efekt onu gösterir.
  const failed = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  const set = useCallback((patch: Partial<V>, refs?: readonly string[]) => {
    // Panel kapandıktan sonra gelen yazım (geç biten yükleme ya da gönderim) eldeki eski değerlerle değil, depodakinin
    // üstüne yazılır: yeniden açılan panelde yazılan ezilmez.
    if (!alive.current) {
      const base = read(keyRef.current);
      writeDraft(draftStorage(), base.key, { ...base.saved, ...patch }, refs ?? base.refs);
      return;
    }
    setState((current) => {
      const at = keyRef.current;
      const base = current.key === at ? current : read(at);
      const next = { ...base, saved: { ...base.saved, ...patch }, refs: refs ? [...refs] : base.refs };
      const raw = writeDraft(draftStorage(), at, next.saved, next.refs);
      lastWritten.current = raw ?? null;
      failed.current = raw === undefined;
      return next;
    });
  }, []);

  useEffect(() => {
    if (unsaved !== failed.current) setUnsaved(failed.current);
  }, [state, unsaved]);

  const clear = useCallback(() => {
    removeDraft(draftStorage(), key);
    lastWritten.current = null;
    failed.current = false;
    setState({ key, saved: {}, refs: [], ready: true });
    setStale(false);
  }, [key]);

  // Proje değiştiyse eski anahtarın değerleri gösterilmez; okuma efektte yapılır.
  const current = state.key === key ? state : { key, saved: {}, refs: [], ready: false };
  const merged = { ...defaults, ...current.saved };
  // Varsayılan nesnesi her çizimde yeni olabilir: değerler değişmediyse aynı nesne döner (efekt bağımlılığı döngüye girmesin).
  if (!sameValues(shown.current, merged)) shown.current = merged;
  return { values: shown.current, refs: current.refs, ready: current.ready, stale, unsaved, set, reload: load, clear };
}
