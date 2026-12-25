import { randomBytes } from "node:crypto";
import {
  isLocalizedError, LANG_KEY, LocalizedError, msg, SERIES_ID, SERIES_LIMITS, SeriesFormat, SeriesRecord, VoicePick,
  type Msg, type SeriesMember, type VoicesByLang,
} from "@ys/core";
import type { ProviderAdapter } from "@ys/media-gateway";
import type { AssetStore } from "@ys/storage";
import { readFontChoice } from "./font-planning.ts";
import { bankChoice, listLibraryCharacters, type LibraryCharacter } from "./library.ts";
import { acquireLockForKey } from "./lock.ts";
import { sameSeries } from "./series.ts";
import { readVoiceChoice } from "./voice-choice.ts";

/*
 * Seri kayıtları: `series/<kimlik>.json`. Yazmalar tek kilit altında ve sürüm denetimlidir; silmek yalnız kaydı
 * kaldırır, bölümlere dokunmaz (onlar kendi kopyalarını ve seri adını taşır).
 */

const PREFIX = "series/";
const LOCK_KEY = "series/.lock";
const LOCK_WAIT_MS = 10_000;
const LOCK_POLL_MS = 50;
const RECORD_KEY = /^series\/([a-z0-9]{8,32})\.json$/;
const ASPECTS = ["16:9", "9:16", "1:1"] as const;

const failed = (text: Msg, status: number): Error => Object.assign(new LocalizedError(text), { ysHttpStatus: status });
const invalid = (what: string): never => {
  throw new LocalizedError(msg("err.series.invalid", { what }));
};
const recordKey = (id: string) => `${PREFIX}${id}.json`;
const encode = (value: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(value));

export interface SeriesContext {
  store: AssetStore;
  /** Bağlı servisler: yeni ya da değiştirilen her ses bunlardan biri olmalı. Değişmeyen ses yeniden denetlenmez. */
  providers: readonly ProviderAdapter[];
}

/** Bozuk kayıt yok sayılmaz: sayılsaydı aynı adla ikinci bir seri açılabilirdi. */
function parse(bytes: Uint8Array, id: string): SeriesRecord {
  try {
    const record = SeriesRecord.parse(JSON.parse(new TextDecoder().decode(bytes)));
    if (record.id === id) return record;
  } catch {
    // aşağıdaki hata
  }
  throw failed(msg("err.series.unreadable", { id }), 500);
}

/** Bütün seriler, en son değişen önce. */
export async function listSeries(store: AssetStore): Promise<SeriesRecord[]> {
  const out: SeriesRecord[] = [];
  for (const key of await store.list(PREFIX)) {
    const id = RECORD_KEY.exec(key)?.[1];
    if (!id) continue;
    const bytes = await store.get(key);
    // Listeleme ile okuma arasında silinen kayıt hata değildir.
    if (bytes) out.push(parse(bytes, id));
  }
  return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function loadSeries(store: AssetStore, id: string): Promise<SeriesRecord> {
  const bytes = SERIES_ID.test(id) ? await store.get(recordKey(id)) : null;
  if (!bytes) throw failed(msg("err.series.missing", { id }), 404);
  return parse(bytes, id);
}

/** Ad (ya da eski ad) bu serinin mi. */
export const isSeriesName = (series: Pick<SeriesRecord, "name" | "aliases">, name: string | undefined): boolean =>
  [series.name, ...series.aliases].some((own) => sameSeries(own, name));

/** Kimlikle ya da adla seri (CLI ve MCP ikisini de kabul eder). */
export async function findSeries(store: AssetStore, ref: string): Promise<SeriesRecord> {
  const all = await listSeries(store);
  const hit = all.find((s) => s.id === ref) ?? all.find((s) => sameSeries(s.name, ref)) ?? all.find((s) => isSeriesName(s, ref));
  if (!hit) throw failed(msg("err.series.missing", { id: ref }), 404);
  return hit;
}

async function withSeriesLock<T>(store: AssetStore, run: () => Promise<T>, waitMs: number): Promise<T> {
  const deadline = Date.now() + waitMs;
  let release: (() => Promise<void>) | undefined;
  while (!release) {
    try {
      release = await acquireLockForKey(store, "series", LOCK_KEY);
    } catch (error) {
      const key = isLocalizedError(error) ? error.text.key : undefined;
      if (key !== "err.lock.busy" && key !== "err.lock.contended") throw error;
      if (Date.now() >= deadline) throw failed(msg("err.series.busy"), 409);
      await new Promise((resolve) => setTimeout(resolve, LOCK_POLL_MS));
    }
  }
  try {
    return await run();
  } finally {
    await release().catch(() => undefined);
  }
}

const object = (value: unknown, what: string): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : invalid(what);

/** Tek satırlık yazı: boşluklar toparlanır; uzun ya da yazı değilse hata. */
function line(value: unknown, max: number, what: string): string {
  if (value === null) return "";
  if (typeof value !== "string") return invalid(what);
  const out = value.trim().replace(/\s+/g, " ");
  return out.length > max ? invalid(what) : out;
}

const flag = (value: unknown, fallback: boolean, what: string): boolean =>
  value === undefined ? fallback : typeof value === "boolean" ? value : invalid(what);

function readVoices(raw: unknown, base: VoicesByLang, providers: readonly ProviderAdapter[]): VoicesByLang {
  if (raw === undefined) return base;
  const out: VoicesByLang = { ...base };
  for (const [lang, value] of Object.entries(object(raw, "voices"))) {
    if (!LANG_KEY.test(lang)) invalid("voices");
    if (value === null) {
      delete out[lang];
      continue;
    }
    const pick = VoicePick.safeParse(value);
    if (!pick.success) invalid("voices");
    const next = pick.data!;
    const before = base[lang];
    // Değişmeyen ses olduğu gibi kalır: servisi şu an bağlı olmasa da başka ayar kaydedilebilsin.
    if (before && before.providerId === next.providerId && before.voiceId === next.voiceId) continue;
    const { providerId, voiceId } = readVoiceChoice(next, providers);
    if (!providerId) invalid("voices");
    out[lang] = { providerId: providerId!, ...(voiceId ? { voiceId } : {}) };
  }
  return out;
}

/** Kimlik ya da en az 6 haneli başı (bankada tek eşleşiyorsa). */
function characterOf(library: readonly LibraryCharacter[], asked: string): LibraryCharacter | undefined {
  const exact = library.find((c) => c.id === asked);
  if (exact || asked.length < 6) return exact;
  const hits = library.filter((c) => c.id.startsWith(asked));
  return hits.length === 1 ? hits[0] : undefined;
}

/**
 * İstekteki kadro. Listede olmayan eski üye silinmez, pasif olarak saklanır: çıkarılan oyuncu geri dönünce adı ve
 * sesi aynı kalır.
 */
async function readCast(raw: unknown, previous: readonly SeriesMember[], ctx: SeriesContext): Promise<SeriesMember[]> {
  if (!Array.isArray(raw)) return invalid("cast");
  const library = await listLibraryCharacters(ctx.store);
  const cast: SeriesMember[] = [];
  for (const entry of raw) {
    const data = object(entry, "cast");
    const asked = line(data.characterId ?? "", 64, "characterId") || invalid("characterId");
    const kept = previous.find((m) => m.characterId === asked);
    const character = kept ? library.find((c) => c.id === asked) : characterOf(library, asked);
    if (!kept && !character) throw new LocalizedError(msg("err.bank.notFound", { id: asked }));
    const id = kept?.characterId ?? character!.id;
    const before = kept ?? previous.find((m) => m.characterId === id);
    const name = data.name === undefined ? (before?.name ?? character!.name.slice(0, SERIES_LIMITS.memberName)) : line(data.name, SERIES_LIMITS.memberName, "name") || invalid("name");
    if (cast.some((m) => m.characterId === id)) throw new LocalizedError(msg("err.series.duplicateMember", { name }));
    const role = data.role === undefined ? before?.role : line(data.role, SERIES_LIMITS.role, "role") || undefined;
    const voices = readVoices(data.voices, before?.voices ?? character?.voices ?? {}, ctx.providers);
    cast.push({ characterId: id, name, ...(role ? { role } : {}), voices, active: flag(data.active, true, "active") });
  }
  for (const member of previous) {
    if (!cast.some((m) => m.characterId === member.characterId)) cast.push({ ...member, active: false });
  }
  const active = cast.filter((m) => m.active);
  if (!active.length || active.length > SERIES_LIMITS.cast) throw new LocalizedError(msg("err.series.castSize", { max: SERIES_LIMITS.cast }));
  if (cast.length > SERIES_LIMITS.entries) throw new LocalizedError(msg("err.series.castTooBig", { max: SERIES_LIMITS.entries }));
  const seen = new Set<string>();
  for (const member of active) {
    const key = member.name.toLocaleLowerCase("tr");
    if (seen.has(key)) throw new LocalizedError(msg("err.series.duplicateMember", { name: member.name }));
    seen.add(key);
  }
  return cast;
}

type SeriesSetup = Omit<SeriesRecord, "id" | "version" | "aliases" | "createdAt" | "updatedAt">;

/**
 * Stüdyo, CLI ve MCP'den gelen kurulum. Verilmeyen alan `previous`'taki gibi kalır (yeni seride varsayılan). Stil ve
 * çizgi stili istekten alınmaz: etkin oyuncuların çizildiği stildir (hepsi aynı olmalı).
 */
async function readSetup(raw: unknown, previous: SeriesRecord | undefined, ctx: SeriesContext): Promise<SeriesSetup> {
  const data = object(raw, "series");
  const name = data.name === undefined ? previous?.name ?? invalid("name") : line(data.name, SERIES_LIMITS.name, "name") || invalid("name");
  const cast = data.cast === undefined && previous ? previous.cast : await readCast(data.cast, previous?.cast ?? [], ctx);
  const lang = data.lang === undefined ? previous?.lang ?? "tr" : typeof data.lang === "string" && /^[a-z]{2,3}(-[A-Z]{2})?$/.test(data.lang) ? data.lang : invalid("lang");
  const aspect = data.aspect === undefined ? previous?.aspect ?? "9:16" : ASPECTS.find((a) => a === data.aspect) ?? invalid("aspect");
  const setting = data.setting === undefined ? previous?.setting : line(data.setting, SERIES_LIMITS.setting, "setting") || undefined;
  const fontChoice = data.fontChoice === undefined ? previous?.look.fontChoice : readFontChoice(data.fontChoice);
  const format = data.format === undefined ? previous?.format ?? SeriesFormat.parse({}) : (() => {
    const parsed = SeriesFormat.safeParse({ ...previous?.format, ...object(data.format, "format") });
    return parsed.success ? parsed.data : invalid("format");
  })();
  // Kadro değişmediyse stil yeniden hesaplanmaz: silinmiş bir karakter başka ayarın kaydını engellemesin.
  const style = data.cast === undefined && previous ? previous.look : await (async () => {
    const choice = (await bankChoice(ctx.store, cast.filter((m) => m.active).map((m) => m.characterId)))!;
    return { stylePack: choice.pack, lineStyle: choice.lineStyle };
  })();
  return {
    name,
    cast,
    look: { stylePack: style.stylePack, lineStyle: style.lineStyle, ...(fontChoice ? { fontChoice } : {}) },
    lang,
    aspect,
    ...(setting ? { setting } : {}),
    captions: flag(data.captions, previous?.captions ?? true, "captions"),
    music: flag(data.music, previous?.music ?? true, "music"),
    sfx: flag(data.sfx, previous?.sfx ?? true, "sfx"),
    format,
  };
}

async function assertNameFree(store: AssetStore, name: string, own?: string): Promise<void> {
  if ((await listSeries(store)).some((s) => s.id !== own && isSeriesName(s, name))) throw failed(msg("err.series.nameTaken", { name }), 409);
}

async function write(store: AssetStore, record: SeriesRecord, previous: Uint8Array | null): Promise<void> {
  // Kilit alınabildiyse depo karşılaştır-değiştir destekler.
  if (!(await store.compareAndSwap!(recordKey(record.id), previous, encode(SeriesRecord.parse(record)), "application/json"))) {
    throw failed(msg("err.series.changed"), 409);
  }
}

export async function createSeries(raw: unknown, ctx: SeriesContext, waitMs = LOCK_WAIT_MS): Promise<SeriesRecord> {
  return withSeriesLock(ctx.store, async () => {
    const setup = await readSetup(raw, undefined, ctx);
    await assertNameFree(ctx.store, setup.name);
    const now = new Date().toISOString();
    const record: SeriesRecord = { id: randomBytes(8).toString("hex"), version: 1, aliases: [], ...setup, createdAt: now, updatedAt: now };
    await write(ctx.store, record, null);
    return record;
  }, waitMs);
}

/** `version` ekranda görülen sürümdür: başka bir yerde değiştiyse 409. Verilmezse (CLI) güncel kayda uygulanır. */
export async function updateSeries(id: string, raw: unknown, ctx: SeriesContext, version?: number, waitMs = LOCK_WAIT_MS): Promise<SeriesRecord> {
  return withSeriesLock(ctx.store, async () => {
    const previous = await loadSeries(ctx.store, id);
    if (version !== undefined && version !== previous.version) throw failed(msg("err.series.changed"), 409);
    const setup = await readSetup(raw, previous, ctx);
    await assertNameFree(ctx.store, setup.name, id);
    // Eski ad saklanır: o adla açılmış bölümler serinin bölümü olmayı sürdürür.
    const aliases = [...new Set([...previous.aliases, previous.name])].filter((a) => !sameSeries(a, setup.name)).slice(-20);
    const record: SeriesRecord = { id, version: previous.version + 1, aliases, ...setup, createdAt: previous.createdAt, updatedAt: new Date().toISOString() };
    await write(ctx.store, record, await ctx.store.get(recordKey(id)));
    return record;
  }, waitMs);
}

/** Yalnız kaydı siler: bölümler, karakterler ve sesleri olduğu gibi kalır. */
export async function deleteSeries(store: AssetStore, id: string, version?: number, waitMs = LOCK_WAIT_MS): Promise<SeriesRecord> {
  return withSeriesLock(store, async () => {
    const previous = await loadSeries(store, id);
    if (version !== undefined && version !== previous.version) throw failed(msg("err.series.changed"), 409);
    await store.delete(recordKey(id));
    return previous;
  }, waitMs);
}

type SeriesEpisodeLike = { input: { series?: string; seriesSetup?: { id: string } } };

/** Serinin bölümleri: bu kayıttan açılanlar ve adını (ya da eski adını) taşıyanlar. */
export function episodesOfSeries<T extends SeriesEpisodeLike>(series: Pick<SeriesRecord, "id" | "name" | "aliases">, episodes: readonly T[]): T[] {
  return episodes.filter((e) => e.input.seriesSetup?.id === series.id || isSeriesName(series, e.input.series));
}

/** Kaydı olmayan (yalnız adla yazılmış) seri adları: listede görünür, istenirse kayda çevrilir. */
export function nameOnlySeries<T extends { name: string }>(records: readonly Pick<SeriesRecord, "name" | "aliases">[], names: readonly T[]): T[] {
  return names.filter((n) => !records.some((r) => isSeriesName(r, n.name)));
}
