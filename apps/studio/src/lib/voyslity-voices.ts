import "server-only";
import { createHash } from "node:crypto";
import { fetchVoicePreview, listVoysLityVoices, VoysLityBusyError, VOYSLITY_VOICE_ID, voicePreviewAllowed, type VoysLityVoice } from "@ys/media-gateway";
import type { AssetStore } from "@ys/storage";
import { VOICE_PAGE_SIZE, type VoiceFilters, type VoicePage } from "./voyslity-types";

/*
 * VoysLity ses listesinin Stüdyo tarafı.
 *
 * Kota: dakikada 20 istek sınırı seslendirmeyle ortaktır. Stüdyo dakikada en çok `LIST_PER_MINUTE` liste isteği
 * gönderir, aynı sorguyu önbellekten verir ve 429'u yeniden denemez; kalan pay seslendirmeye kalır (seslendirme 429'da
 * kendisi bekleyip yeniden dener ve kredi harcamaz).
 *
 * Ad: kayıtlı seçimler ses kimliğiyle kalır (önbellek anahtarları, sürümler). Listede görülen adlar ve örnek adresleri
 * depodaki küçük bir dosyada tutulur; hiçbir şemaya ya da istek özetine girmez.
 */

export const LIST_PER_MINUTE = 10;
export const LIST_CACHE_MS = 5 * 60_000;
const LIST_CACHE_MAX = 100;
const PREVIEW_CACHE_MAX = 20;
export const KNOWN_VOICES_MAX = 2000;
export const KNOWN_VOICES_KEY = "library/voices/voyslity.json";
const SAVE_TRIES = 3;

interface Known {
  name: string;
  preview?: string;
}

interface State {
  /** Anahtar değişirse eski anahtarın listesi verilmez. */
  key: string;
  pages: Map<string, { at: number; page: VoicePage }>;
  pending: Map<string, Promise<VoicePage>>;
  calls: number[];
  blockedUntil: number;
  previews: Map<string, { bytes: Uint8Array; mimeType: string }>;
}

const g = globalThis as unknown as { __ysVoyslity?: State };

const fresh = (key: string): State => ({ key, pages: new Map(), pending: new Map(), calls: [], blockedUntil: 0, previews: new Map() });

/** Testler için: bellekteki önbellek ve sayaç sıfırlanır. */
export function resetVoiceLibrary(): void {
  delete g.__ysVoyslity;
}

function state(key: string): State {
  if (g.__ysVoyslity?.key !== key) g.__ysVoyslity = fresh(key);
  return g.__ysVoyslity;
}

/** Sınırlı önbellek: dolunca en eski kayıt düşer. */
function keep<T>(map: Map<string, T>, key: string, value: T, max: number): void {
  map.delete(key);
  map.set(key, value);
  if (map.size > max) map.delete(map.keys().next().value!);
}

async function readKnown(store: AssetStore): Promise<{ raw: Uint8Array | null; voices: Map<string, Known> }> {
  const raw = await store.get(KNOWN_VOICES_KEY);
  const voices = new Map<string, Known>();
  if (raw) {
    try {
      const parsed = JSON.parse(new TextDecoder().decode(raw)) as { voices?: Record<string, { name?: unknown; preview?: unknown }> };
      for (const [id, one] of Object.entries(parsed.voices ?? {})) {
        if (typeof one?.name === "string") voices.set(id, { name: one.name, ...(typeof one.preview === "string" ? { preview: one.preview } : {}) });
      }
    } catch {
      // Bozuk dosya yalnız ad önbelleğidir: boş sayılır, bir sonraki liste yeniden yazar.
    }
  }
  return { raw, voices };
}

/** Adları yazar. Yazılamaması listeyi bozmaz. */
async function remember(store: AssetStore, listed: readonly VoysLityVoice[]): Promise<void> {
  if (!listed.length) return;
  try {
    for (let attempt = 0; attempt < SAVE_TRIES; attempt++) {
      const { raw, voices } = await readKnown(store);
      for (const voice of listed) keep(voices, voice.id, { name: voice.name, ...(voice.previewUrl ? { preview: voice.previewUrl } : {}) }, KNOWN_VOICES_MAX);
      const bytes = new TextEncoder().encode(JSON.stringify({ voices: Object.fromEntries(voices) }));
      if (!store.compareAndSwap) {
        await store.put(KNOWN_VOICES_KEY, bytes, "application/json");
        return;
      }
      if (await store.compareAndSwap(KNOWN_VOICES_KEY, raw, bytes, "application/json")) return;
    }
  } catch (error) {
    console.warn("VoysLity ses adları yazılamadı", error instanceof Error ? error.name : "");
  }
}

export interface VoiceDeps {
  apiKey: string;
  store: AssetStore;
  fetch: typeof fetch;
  now?: () => number;
}

/** Bir sayfa ses; hata `VoysLityError` (dakika sınırında `VoysLityBusyError`). */
export async function searchVoices(filters: VoiceFilters, page: number, deps: VoiceDeps): Promise<VoicePage> {
  const now = deps.now ?? Date.now;
  const current = state(createHash("sha256").update(deps.apiKey).digest("hex"));
  const query = JSON.stringify([filters.search, filters.language, filters.gender, filters.age, filters.quality, filters.useCase, filters.sort, page]);
  const cached = current.pages.get(query);
  if (cached && now() - cached.at < LIST_CACHE_MS) return cached.page;
  const running = current.pending.get(query);
  if (running) return running;

  current.calls = current.calls.filter((at) => now() - at < 60_000);
  const wait = Math.max(current.blockedUntil - now(), current.calls.length >= LIST_PER_MINUTE ? current.calls[0]! + 60_000 - now() : 0);
  if (wait > 0) throw new VoysLityBusyError(wait);
  current.calls.push(now());

  const ask = async (): Promise<VoicePage> => {
    try {
      const found = await listVoysLityVoices({ ...filters, page, pageSize: VOICE_PAGE_SIZE }, { apiKey: deps.apiKey, fetch: deps.fetch });
      await remember(deps.store, found.voices);
      const result: VoicePage = { ...found, voices: found.voices.map(({ previewUrl, ...voice }) => ({ ...voice, preview: Boolean(previewUrl) })) };
      keep(current.pages, query, { at: now(), page: result }, LIST_CACHE_MAX);
      return result;
    } catch (error) {
      if (error instanceof VoysLityBusyError) current.blockedUntil = now() + (error.retryAfterMs ?? 60_000);
      throw error;
    } finally {
      current.pending.delete(query);
    }
  };
  const promise = ask();
  current.pending.set(query, promise);
  return promise;
}

/** Bilinen ses adları; bilinmeyen kimlik yanıtta yoktur. */
export async function voiceNames(ids: readonly string[], store: AssetStore): Promise<Record<string, string>> {
  const { voices } = await readKnown(store);
  return Object.fromEntries(ids.flatMap((id) => { const known = voices.get(id); return known ? [[id, known.name]] : []; }));
}

/**
 * Sesin hazır örneği. Tarayıcı yalnız kimlik gönderir; adres, listede servisten gelip saklanandır ve yeniden denetlenir.
 * Aynı örnek (ve tarayıcının parça istekleri) bellekten verilir.
 */
export async function voicePreview(id: string, deps: Omit<VoiceDeps, "apiKey" | "now">): Promise<{ bytes: Uint8Array; mimeType: string } | undefined> {
  if (!VOYSLITY_VOICE_ID.test(id)) return undefined;
  const current = (g.__ysVoyslity ??= fresh(""));
  const held = current.previews.get(id);
  if (held) return held;
  const address = (await readKnown(deps.store)).voices.get(id)?.preview;
  if (!voicePreviewAllowed(address)) return undefined;
  const sound = await fetchVoicePreview(address, { fetch: deps.fetch });
  if (sound) keep(current.previews, id, sound, PREVIEW_CACHE_MAX);
  return sound;
}
