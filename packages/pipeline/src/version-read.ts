import { existsSync } from "node:fs";
import { LocalizedError, msg, type Text } from "@ys/core";
import { getJson, type AssetStore } from "@ys/storage";
import { plansShots, voiceChangeable } from "./actions.ts";
import { restoreDraft, saveEpisodeState } from "./draft.ts";
import { acquireLock } from "./lock.ts";
import { loadPronunciationBook, pronunciationLanguage, pronunciationTerms } from "./pronunciation-settings.ts";
import type { EpisodeState } from "./state.ts";
import { stateFileKey } from "./summaries.ts";
import { retimeShots } from "./timing.ts";
import { contentOf, playable, readVersions, updateVersions, versionKey, VERSIONS, voiceIdOf, type RenderRecord, type VersionEntry, type VersionIndex } from "./versions.ts";
import { outdatedVoice } from "./voice-choice.ts";

/*
 * Sürümleri okuma, bir sürüme dönme, sabitleme ve sese geçişin denetimi. Hazır sesler ayrıca saklanmaz; sürüm
 * kayıtlarından ve güncel durumdan okunur. Stüdyo sunucusu bu modülü kendi sürecinde yükler: buraya çizim ya da
 * render kodu giremez (`test/service-imports.test.ts`). Taslağı yeniden kuran geçiş `version-actions.ts`'te.
 */

export interface VersionDeps {
  store: AssetStore;
  log?: (text: Text) => void;
}

/** Güncel videoya neden oturmuyor: anlatım, okunuş ya da çekim planı (footage ve filmde kurgu) sonradan değişti. */
export type VoiceStale = "text" | "pronunciation" | "plan";

export interface VoiceRef {
  providerId?: string;
  voiceId?: string;
  /** Diyalog: konuşan başına ses (o zaman tek servis ve ses adı yoktur). */
  speakers?: { speaker: string; providerId: string; voiceId?: string }[];
}

export interface ReadyVoice extends VoiceRef {
  /** Bu sese geçilecek sürüm. */
  version: number;
  at: string;
  current: boolean;
  stale?: VoiceStale;
}

export interface VersionInfo {
  n: number;
  at: string;
  current: boolean;
  pinned: boolean;
  /** Videosu (MP4) olan sürüm. */
  rendered: boolean;
  voice?: VoiceRef;
}

export interface VersionsView {
  versions: VersionInfo[];
  voices: ReadyVoice[];
  renders: RenderRecord[];
}

function voiceRef(id: string): VoiceRef | undefined {
  if (!id) return undefined;
  const [providerId, voiceId] = JSON.parse(id) as [string, string | [string, string, string][]];
  if (Array.isArray(voiceId)) {
    return { speakers: voiceId.map(([speaker, provider, voice]) => ({ speaker, providerId: provider, ...(voice ? { voiceId: voice } : {}) })) };
  }
  return { ...(providerId ? { providerId } : {}), ...(voiceId ? { voiceId } : {}) };
}

const currentEntry = (index: VersionIndex, state: EpisodeState): VersionEntry | undefined =>
  playable(state) ? index.versions.findLast((e) => e.fp === contentOf(state)) : undefined;

const readSnapshot = (store: AssetStore, id: string, entry: VersionEntry) =>
  getJson<EpisodeState>(store, versionKey(id, entry.file)).catch(() => null);

type Book = Awaited<ReturnType<typeof loadPronunciationBook>>;

/** Footage ve filmde süreler kurgudan gelir; aynı kurgu ve ses anahtarları değilse eski zamanlar oturmaz. */
const editOf = (state: EpisodeState): string =>
  JSON.stringify([state.footagePlan, state.motionFilm, state.input.sfx !== false, state.input.music !== false]);

/** Anlık görüntünün sesi güncel videoya oturur mu. */
function staleOf(state: EpisodeState, snapshot: EpisodeState, book: Book): VoiceStale | undefined {
  const terms = pronunciationTerms(state, book), language = pronunciationLanguage(state.input.lang);
  for (const scene of state.script?.scenes ?? []) {
    if (!scene.narration.trim()) continue;
    // Diyalogda replik başka konuşana verildiyse metin aynı görünse de ses eskidir.
    if (scene.lines && JSON.stringify(scene.lines.map((l) => [l.id, l.speaker])) !== JSON.stringify(snapshot.voice?.[scene.id]?.lines?.map((l) => [l.id, l.speaker]))) return "text";
    const why = outdatedVoice(scene.narration, snapshot.voice?.[scene.id], terms, language);
    if (why) return why;
  }
  if (!plansShots(state.input)) return editOf(state) === editOf(snapshot) ? undefined : "plan";
  const fits = state.shots?.length && state.shotPlan && retimeShots(structuredClone(state.shots), state.shotPlan, state.script!.scenes.map((s) => s.id), snapshot.voice!);
  return fits ? undefined : "plan";
}

/** Hazır sesler: her ses için güncel videoya oturan en yeni sürüm (yoksa en yenisi, eskidi diye). */
export async function readyVoices(store: AssetStore, state: EpisodeState): Promise<ReadyVoice[]> {
  if (!voiceChangeable(state.input)) return [];
  const index = await readVersions(store, state.id);
  if (!index) return [];
  const book = await loadPronunciationBook(store);
  const current = currentEntry(index, state);
  const now = current ? voiceIdOf(state) : "";
  const found = new Map<string, ReadyVoice>();
  if (now) found.set(now, { version: current!.n, at: current!.at, ...voiceRef(now), current: true });
  for (const entry of [...index.versions].reverse()) {
    if (!entry.saved || entry === current) continue;
    const known = entry.voice === undefined ? undefined : found.get(entry.voice);
    if (known && !known.stale) continue;
    const snapshot = await readSnapshot(store, state.id, entry);
    const id = snapshot ? voiceIdOf(snapshot) : "";
    if (!id || (found.has(id) && !found.get(id)!.stale)) continue;
    const stale = staleOf(state, snapshot!, book);
    if (found.has(id) && stale) continue;
    found.set(id, { version: entry.n, at: entry.at, ...voiceRef(id), current: false, ...(stale ? { stale } : {}) });
  }
  return [...found.values()].sort((a, b) => b.version - a.version);
}

/** Üç sekmeli ekranın okuyacağı görünüm: sürümler (yeniden eskiye), hazır sesler ve üretilen videolar. */
export async function listVersions(store: AssetStore, state: EpisodeState): Promise<VersionsView> {
  const index = await readVersions(store, state.id);
  if (!index) return { versions: [], voices: [], renders: [] };
  const current = currentEntry(index, state);
  const versions = index.versions.filter((e) => e.saved || e === current).map((e) => {
    const voice = voiceRef(e === current ? voiceIdOf(state) : e.voice ?? "");
    return {
      n: e.n,
      at: e.at,
      current: e === current,
      pinned: Boolean(e.pinned),
      rendered: e === current ? Boolean(state.done.render) : Boolean(e.rendered),
      ...(voice ? { voice } : {}),
    };
  });
  return { versions: versions.reverse(), voices: await readyVoices(store, state), renders: [...index.renders].reverse() };
}

/** Sürümün gösterdiği durum; güncel sürümde bölümün kendisi. */
export async function loadVersion(store: AssetStore, state: EpisodeState, n: number): Promise<EpisodeState> {
  const index = await readVersions(store, state.id);
  const entry = index?.versions.find((e) => e.n === n);
  if (!entry) throw new LocalizedError(msg("err.version.missing", { n }));
  if (entry === currentEntry(index!, state)) return state;
  const snapshot = entry.saved ? await readSnapshot(store, state.id, entry) : null;
  if (!snapshot) throw new LocalizedError(msg("err.version.unreadable", { n }));
  return snapshot;
}

/** Kilit altında durumu okuyup işi yapar. */
export async function locked<T>(store: AssetStore, id: string, run: (state: EpisodeState) => Promise<T>): Promise<T> {
  const release = await acquireLock(store, id);
  try {
    const state = await getJson<EpisodeState>(store, stateFileKey(id));
    if (!state) throw new LocalizedError(msg("err.episode.notFound", { id }));
    return await run(state);
  } finally {
    await release();
  }
}

/** Dönülecek durumun oynatmak ve sürdürmek için gösterdiği depo dosyaları. */
function filesOf(state: EpisodeState): Set<string> {
  const found = new Set<string>();
  const walk = (value: unknown) => {
    if (typeof value === "string") {
      if (value.startsWith("assets/") || value.startsWith("library/")) found.add(value);
    } else if (value && typeof value === "object") Object.values(value).forEach(walk);
  };
  walk([state.timeline, state.voice, state.keyframes, state.clips, state.shotImages, state.archives, state.mathBoards,
    state.footageAssets, state.concept?.selected, state.vectorProps, state.sideViews, state.backgroundViews]);
  return found;
}

/** Eksik dosya varsa hiçbir şey değiştirmeden durur. */
async function requireFiles(store: AssetStore, n: number, keys: Iterable<string>): Promise<void> {
  const missing: string[] = [];
  for (const key of keys) {
    if ((store.version ? await store.version(key) : await store.get(key)) === null) missing.push(key);
  }
  if (missing.length) throw new LocalizedError(msg("err.version.filesMissing", { n, count: missing.length, key: missing[0]! }));
}

/**
 * Sese geçilebilir mi: hiçbir şey değiştirmeden denetler ve kaynak sürümü verir. Stüdyo işi başlatmadan önce,
 * `useVoice` de kilit altında aynı denetimi çalıştırır.
 */
export async function checkVoiceSwitch(store: AssetStore, state: EpisodeState, n: number): Promise<EpisodeState> {
  if (!voiceChangeable(state.input)) throw new LocalizedError(msg("err.action.voiceNone"));
  const source = await loadVersion(store, state, n);
  const voice = voiceIdOf(source);
  if (!voice) throw new LocalizedError(msg("err.version.noVoice", { n }));
  if (playable(state) && voice === voiceIdOf(state)) throw new LocalizedError(msg("err.version.voiceCurrent"));
  const stale = staleOf(state, source, await loadPronunciationBook(store));
  if (stale) throw new LocalizedError(msg(`err.version.stale.${stale}`, { n }));
  if (plansShots(state.input) && !(state.done.keyframes && state.done.clips)) throw new LocalizedError(msg("err.version.notReady"));
  await requireFiles(store, n, Object.values(source.voice!).map((v) => v.key));
  if (!plansShots(state.input)) await requireFiles(store, n, filesOf(source));
  return source;
}

export const hasVideo = (state: EpisodeState): boolean => Boolean(state.done.render && state.render && existsSync(state.render.path));

/**
 * Sürümün tamamına döner (senaryo, ses, çizimler, taslak ve videosu). Bugünkü harcama onayı, bütçe ve günlük kalır;
 * düşmüş onay geri gelmez. Eksik dosya varsa hiçbir şey değişmez.
 */
export async function restoreVersion({ store }: VersionDeps, id: string, n: number): Promise<EpisodeState> {
  return locked(store, id, async (state) => {
    const source = await loadVersion(store, state, n);
    if (source === state) throw new LocalizedError(msg("err.version.current", { n }));
    await requireFiles(store, n, filesOf(source));
    const next = restoreDraft(state, source);
    if (next.done.render && !hasVideo(next)) {
      for (const stage of ["render", "package", "short", "review"] as const) delete next.done[stage];
      delete next.approvals?.preview;
      next.waitingFor = "preview";
    }
    if (next.short && !existsSync(next.short.path)) {
      delete next.short;
      delete next.done.short;
    }
    await saveEpisodeState(store, next);
    return next;
  });
}

/** Sürümü sabitler ya da sabitlemeyi kaldırır; sabitlenen sürüm (en çok `VERSIONS.pinned`) budanmaz. */
export async function setVersionPinned({ store }: VersionDeps, id: string, n: number, pinned: boolean): Promise<void> {
  await locked(store, id, async () => {
    let found = false;
    await updateVersions(store, id, async (index) => {
      const entry = index.versions.find((e) => e.n === n);
      found = Boolean(entry);
      if (!entry || Boolean(entry.pinned) === pinned) return false;
      if (pinned && index.versions.filter((e) => e.pinned).length >= VERSIONS.pinned) throw new LocalizedError(msg("err.version.pinLimit", { max: VERSIONS.pinned }));
      if (pinned) entry.pinned = true;
      else delete entry.pinned;
      return true;
    });
    if (!found) throw new LocalizedError(msg("err.version.missing", { n }));
  });
}
