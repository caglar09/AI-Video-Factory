import { createHash, randomUUID } from "node:crypto";
import { LocalizedError, msg } from "@ys/core";
import { getJson, putJson, type AssetStore } from "@ys/storage";
import { stateFileKey } from "./summaries.ts";
import type { EpisodeState } from "./state.ts";

/**
 * Video sürümleri. İçerik (ses, çizim/plan, metin) değişip yeni bir taslak oynatılabilir olunca yeni sürüm açılır; son
 * `VERSIONS.auto` otomatik sürüm ve sabitlenenler saklanır. Güncel sürüm bölümün kendi durumudur; yerini yenisine
 * bıraktığı anda diskteki son hâli `versions/<dosya>.json`'a yazılır (bütün yazanlar `EpisodeRepo.save`'den geçer).
 * Üretilen her MP4 kendi klasöründe kalır ve `renders` listesinde durur; sürüm düşse de MP4 silinmez.
 */
export const VERSIONS = { auto: 10, pinned: 3 } as const;

const versionsPrefix = (id: string) => `episodes/${id}/versions/`;
export const versionIndexKey = (id: string) => `${versionsPrefix(id)}index.json`;
export const versionKey = (id: string, file: string) => `${versionsPrefix(id)}${file}.json`;

export interface VersionEntry {
  n: number;
  /** Anlık görüntü dosyasının adı; sürüm güncelken dosya henüz yoktur (`saved` değil). */
  file: string;
  at: string;
  /** İçeriğin parmak izi (`contentOf`). */
  fp: string;
  saved?: boolean;
  /** Anlık görüntü videosu olan bir durum. */
  rendered?: boolean;
  pinned?: boolean;
  /** Sürümün sesi (`voiceIdOf`); ses yoksa "". Eski dizinlerde yoktur, anlık görüntüden tamamlanır. */
  voice?: string;
}

export interface RenderRecord {
  exportId?: string;
  kind: "main" | "short";
  path: string;
  at: string;
  /** Aşağıdakiler yalnız sürümler kayda başladıktan sonra üretilen videolarda bilinir. */
  version?: number;
  voice?: { providerId?: string; voiceId?: string };
  sec?: number;
}

export interface VersionIndex {
  schema: 1;
  next: number;
  /**
   * Diskteki durumun içeriği ve videosu; her kayıtta büyük durum dosyasını yeniden okumamak için. Yalnız durum diske
   * yazıldıktan sonra konur (`commitVersion`): yazımı düşen kayıttan sonra önceki durum yeniden okunur.
   */
  head?: { fp: string; rendered: boolean };
  versions: VersionEntry[];
  renders: RenderRecord[];
}

/** Oynatılabilir taslak: timeline var ve onu üreten aşama geçerli. */
export const playable = (state: EpisodeState): boolean => Boolean(state.timeline && state.done?.timeline);

/** Videoda görünen ve duyulanın parmak izi; oynatılabilir taslak yoksa "". */
export const contentOf = (state: EpisodeState): string =>
  playable(state) ? createHash("sha256").update(JSON.stringify([state.timeline, state.input.captions !== false])).digest("hex") : "";

/** Videoyu seslendiren ses: servis (model kimliğin içindedir), ses adı ve servis ayarı. Ses yoksa "". */
export function voiceIdOf(state: EpisodeState): string {
  if (!state.voice || !Object.keys(state.voice).length) return "";
  // Diyalog: kimlik konuşan başına sestir; birinin sesi değişince sürüm ayrı bir "hazır ses" olur.
  const speakers = state.input.dialogue?.speakers;
  if (speakers) return JSON.stringify(["dialogue", speakers.map((s) => [s.id, s.voice.providerId, s.voice.voiceId ?? ""])]);
  const choice = state.input.voiceChoice;
  return JSON.stringify([state.voiceProviderId ?? choice?.providerId ?? "", choice?.voiceId ?? state.input.voiceId ?? "", state.voiceSalt ?? ""]);
}

function parseIndex(raw: Uint8Array | null): VersionIndex | undefined {
  if (!raw) return { schema: 1, next: 1, versions: [], renders: [] };
  try {
    const index = JSON.parse(new TextDecoder().decode(raw)) as VersionIndex;
    return index.schema === 1 && Array.isArray(index.versions) && Array.isArray(index.renders) ? index : undefined;
  } catch {
    return undefined;
  }
}

/** Sürüm dizini; dosya yoksa boş, okunamıyorsa undefined (üstüne yazılmaz, hiçbir şey budanmaz). */
export async function readVersions(store: AssetStore, id: string): Promise<VersionIndex | undefined> {
  return parseIndex(await store.get(versionIndexKey(id)));
}

/** Dizini koşullu yazar: araya başka yazar girerse yeniden okunup değişiklik yeniden uygulanır. */
export async function updateVersions(store: AssetStore, id: string, change: (index: VersionIndex) => Promise<boolean>): Promise<VersionIndex | undefined> {
  const key = versionIndexKey(id);
  for (let attempt = 0; attempt < 4; attempt++) {
    const raw = await store.get(key);
    const index = parseIndex(raw);
    if (!index || !(await change(index))) return index;
    const bytes = new TextEncoder().encode(JSON.stringify(index));
    if (!store.compareAndSwap) {
      await store.put(key, bytes, "application/json");
      return index;
    }
    if (await store.compareAndSwap(key, raw, bytes, "application/json")) return index;
  }
  throw new LocalizedError(msg("err.versions.changed"));
}

const previousState = (store: AssetStore, id: string) => getJson<EpisodeState>(store, stateFileKey(id)).catch(() => null);

/** Yerini yenisine bırakan durumu kendi sürümüne yazar; dosyanın adını döner. */
async function capture(store: AssetStore, index: VersionIndex, previous: EpisodeState, fp: string): Promise<string> {
  let entry = index.versions.findLast((e) => e.fp === fp);
  if (!entry) {
    entry = { n: index.next++, file: randomUUID(), at: new Date().toISOString(), fp, voice: voiceIdOf(previous) };
    index.versions.push(entry);
  }
  // Videolu görüntünün üstüne videosuz (ör. yeniden render bekleyen) aynı içerik yazılmaz: video bağı kaybolmasın.
  if (!entry.rendered || previous.done.render) {
    const { keptDraft: _mark, ...snapshot } = previous;
    await putJson(store, versionKey(previous.id, entry.file), snapshot);
    entry.saved = true;
    if (previous.done.render) entry.rendered = true;
  }
  return entry.file;
}

export interface TrackedVersion {
  /** Okunduysa kayıttan önceki durum; undefined: içerik değişmedi, okunmadı. */
  previous?: EpisodeState | null;
  /** Önceki durumun yazıldığı sürüm dosyası. */
  file?: string;
  /** Yeni sürüm açıldı: budama gerekebilir. */
  added?: boolean;
  /** Durum diske yazılınca dizine konacak baş. */
  head?: VersionIndex["head"];
}

/**
 * Durum kaydından hemen önce. Diskteki içerik (ya da videosu) gidiyorsa sürümüne yazar, yeni oynatılabilir içerik için
 * sürüm açar. Sürüm dosyası yazılamazsa (ör. disk dolu) hata yükselir: çağıran durumu kaydetmez, eski sonuç kalır.
 * Dizin bozuksa sürüm tutulmaz; yalnız önceki durum döner.
 */
export async function trackVersion(store: AssetStore, state: EpisodeState): Promise<TrackedVersion> {
  const fp = contentOf(state), rendered = Boolean(state.done.render);
  const result: TrackedVersion = {};
  const index = await updateVersions(store, state.id, async (index) => {
    delete result.file;
    delete result.added;
    delete result.head;
    if (index.head && index.head.fp === fp && index.head.rendered === rendered) return false;
    const previous = await previousState(store, state.id);
    result.previous = previous;
    const lost = previous?.done && playable(previous) ? previous : undefined;
    // Henüz hiç taslağı olmamış bölüme dizin açılmaz.
    if (!fp && !lost && !index.versions.length && !index.renders.length) return false;
    if (lost) {
      const before = contentOf(lost);
      if (before !== fp || (lost.done.render && !rendered)) result.file = await capture(store, index, lost, before);
      // Video geçerliliğini yitiriyor: sürümlerden önce üretilmiş olsa da listede kalsın.
      if (lost.done.render && !rendered) {
        if (lost.render) addRender(index, "main", lost.render);
        if (lost.short) addRender(index, "short", lost.short);
      }
    }
    if (fp && index.versions.at(-1)?.fp !== fp) {
      index.versions.push({ n: index.next++, file: randomUUID(), at: new Date().toISOString(), fp, voice: voiceIdOf(state) });
      result.added = true;
    }
    // Görüntüsü hiç yazılamamış (önceki durum okunamadı) ve artık güncel olmayan sürümün gösterecek bir şeyi yok.
    index.versions = index.versions.filter((e, i) => e.saved || i === index.versions.length - 1);
    delete index.head;
    result.head = { fp, rendered };
    return true;
  });
  if (!index) result.previous = await previousState(store, state.id);
  return result;
}

/** Durum diske yazıldıktan sonra: dizin artık diskteki içeriği biliyor. */
export async function commitVersion(store: AssetStore, id: string, { head }: TrackedVersion): Promise<void> {
  if (!head) return;
  await updateVersions(store, id, async (index) => {
    index.head = head;
    return true;
  });
}

/** Sürüm düşünce silinebilecek, yalnız bu bölümün üretilmiş dosyaları; kütüphane ve ortak önbellek dışarıda. */
const prunable = (id: string) => [`assets/stills/${id}/`, `assets/sfx/${id}/`, `assets/music/${id}/`, `assets/footage/${id}/cuts/`];

function collect(value: unknown, prefixes: string[], into: Set<string>): void {
  if (typeof value === "string") {
    if (prefixes.some((p) => value.startsWith(p))) into.add(value);
  } else if (value && typeof value === "object") {
    for (const item of Object.values(value)) collect(item, prefixes, into);
  }
}

/** Kaydın gösterdiği dosyaları toplar; kayıt yoksa ya da okunamıyorsa false. */
async function references(store: AssetStore, key: string, prefixes: string[], into: Set<string>): Promise<boolean> {
  try {
    const value = await getJson<unknown>(store, key);
    if (value === null) return false;
    collect(value, prefixes, into);
    return true;
  } catch {
    return false;
  }
}

/**
 * Sınırı aşan en eski otomatik sürümleri düşürür; yalnız düşen sürümlerin gösterip başka hiçbir kaydın (güncel durum,
 * kalan sürümler, saklanan taslak, düzeltme geri alma kayıtları) göstermediği dosyaları siler. Bir kayıt okunamıyorsa
 * hiçbir şey silinmeden durur.
 */
export async function pruneVersions(store: AssetStore, state: EpisodeState): Promise<void> {
  const prefixes = prunable(state.id);
  let files: string[] = [];
  const index = await updateVersions(store, state.id, async (index) => {
    files = [];
    const current = [index.versions.at(-1)?.file, state.keptDraft?.file];
    const old = index.versions.filter((e) => !e.pinned).slice(0, -VERSIONS.auto).filter((e) => !current.includes(e.file));
    if (!old.length) return false;
    // Her sesin son sürümü hazır ses olarak kalır.
    for (const entry of index.versions.filter((e) => e.saved && e.voice === undefined)) {
      const snapshot = await getJson<EpisodeState>(store, versionKey(state.id, entry.file)).catch(() => null);
      if (!snapshot) return false;
      entry.voice = voiceIdOf(snapshot);
    }
    const latest = new Map(index.versions.flatMap((e) => (e.voice ? [[e.voice, e] as const] : [])));
    const voiced = new Set(latest.values());
    const drop = old.filter((e) => !voiced.has(e));
    if (!drop.length) return true;
    const dropped = new Set(drop.map((e) => versionKey(state.id, e.file)));
    const kept = new Set<string>(), candidates = new Set<string>();
    collect(state, prefixes, kept);
    const records = (await store.list(`episodes/${state.id}/`)).filter((k) => k.endsWith(".json") && !k.endsWith("/run.lock.json"));
    const remaining = index.versions.filter((e) => e.saved && !drop.includes(e)).map((e) => versionKey(state.id, e.file));
    for (const key of new Set([...records.filter((k) => !dropped.has(k)), ...remaining])) {
      if (!(await references(store, key, prefixes, kept))) return false;
    }
    for (const key of dropped) if (!(await references(store, key, prefixes, candidates))) return false;
    index.versions = index.versions.filter((e) => !drop.includes(e));
    files = [...dropped, ...[...candidates].filter((k) => !kept.has(k))];
    return true;
  });
  // Dizin yazıldıktan sonra silinir: yarıda kesilirse sahipsiz dosya kalır, kayıt olmayan bir dosyayı göstermez.
  if (index) for (const key of files) await store.delete(key);
}

/** Videoyu listeye ekler; zaten varsa false. */
function addRender(index: VersionIndex, kind: RenderRecord["kind"], output: { path: string; at: string; exportId?: string }, extra: Partial<RenderRecord> = {}): boolean {
  const same = (r: RenderRecord) => (output.exportId ? r.exportId === output.exportId && r.kind === kind : r.path === output.path && r.at === output.at);
  if (index.renders.some(same)) return false;
  index.renders.push({ kind, path: output.path, at: output.at, ...(output.exportId ? { exportId: output.exportId } : {}), ...extra });
  return true;
}

/** Üretilen videoyu listeye ekler. `current`: bu durumun içeriğinden az önce üretildi (sürümü, sesi ve süresi bilinir). */
export async function recordRender(store: AssetStore, state: EpisodeState, kind: RenderRecord["kind"], output: { path: string; at: string; exportId?: string }, current?: { sec?: number }): Promise<void> {
  await updateVersions(store, state.id, async (index) => {
    const extra: Partial<RenderRecord> = {};
    if (current) {
      const fp = contentOf(state);
      const version = index.versions.findLast((e) => e.fp === fp)?.n;
      const voiceId = state.input.voiceChoice?.voiceId ?? state.input.voiceId;
      Object.assign(extra, {
        ...(version ? { version } : {}),
        voice: { ...(state.voiceProviderId ? { providerId: state.voiceProviderId } : {}), ...(voiceId ? { voiceId } : {}) },
        ...(current.sec ? { sec: current.sec } : {}),
      });
    }
    return addRender(index, kind, output, extra);
  });
}
