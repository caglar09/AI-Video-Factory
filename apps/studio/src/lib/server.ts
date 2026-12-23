import "server-only";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import {
  LocalizedError,
  msg,
  setRuntimeEnv,
  type ConfigSettings,
  type ConfigSource,
  type Msg,
  type OpenAiProviderConfig,
  type OpenAiProviderWarning,
} from "@ys/core";
import { createDb, DbCostLedger } from "@ys/db";
import {
  createProvidersFromEnv,
  InMemoryLedger,
  JsonlLedger,
  MediaGateway,
  measuredLatency,
  routingFromSettings,
  type CostEntry,
  type CostLedger,
  type ProviderAdapter,
  type Quota,
} from "@ys/media-gateway";
import {
  createMediaRouting,
  EpisodeRepo,
  loadAgentSettings,
  loadDotenvInto,
  resolveEffectiveEnv,
  resolveEffectiveEnvSync,
  type EstimateContext,
} from "@ys/pipeline/light";
import {
  cancelCliJob,
  checkEpisodeBusy,
  spawnCliJob,
  toCliJobView,
  type CliJob,
  type CliJobView,
} from "@ys/pipeline/service";
import { createStoreFromEnv, type AssetStore } from "@ys/storage";
import { getI18n } from "./locale";
import type { MessageKey } from "./i18n";

/** Monorepo kökü: stüdyo apps/studio içinden çalışır, veriler kökteki .data altındadır. */
// Çalışma anında çözülen veri klasörü; derleyicinin tüm projeyi pakete izlemesini engeller.
export const ROOT = resolve(/*turbopackIgnore: true*/ process.env.YS_ROOT ?? join(process.cwd(), "..", ".."));

/** Bölümün render klasörü (CLI'nin çalışma klasörü `.data/episodes`): video, Short, kareler, render önbelleği. */
export const workDirOf = (episodeId: string) => join(ROOT, ".data", "episodes", episodeId);

interface Studio {
  store: AssetStore;
  repo: EpisodeRepo;
  ledger: CostLedger;
  providers: ProviderAdapter[];
  skipped: Msg[];
  gateway: MediaGateway;
  jobs: Map<string, Job>;
  quotas: Map<string, { at: number; quota: Quota | undefined }>;
  dotenv: Record<string, string>;
  dotenvLoadedKeys: Set<string>;
  config: ConfigSettings;
  sources: Record<string, ConfigSource>;
  effectiveEnv: Record<string, string | undefined>;
  openaiProviders: OpenAiProviderConfig[];
  openaiProviderWarnings: OpenAiProviderWarning[];
}

const g = globalThis as unknown as { __ys?: Studio };

function init(): Studio {
  if (g.__ys) {
    // HMR eski repository örneğini tutabilir; işler ve diğer canlı kaynaklar korunur.
    if (typeof g.__ys.repo.summaries !== "function") g.__ys.repo = new EpisodeRepo(g.__ys.store);
    return g.__ys;
  }
  const envFile = join(ROOT, ".env");
  const { dotenv, loadedKeys } = loadDotenvInto(envFile, process.env);
  const store = createStoreFromEnv(process.env, join(ROOT, ".data", "assets"));
  // CLI ile aynı defter: LEDGER=db ise Postgres, değilse JSONL dosyası.
  const ledger: CostLedger =
    process.env.LEDGER === "db" && process.env.DATABASE_URL
      ? new DbCostLedger(createDb(process.env.DATABASE_URL))
      : new JsonlLedger(join(ROOT, ".data", "ledger.jsonl"));
  const effective = resolveEffectiveEnvSync({
    rootDir: ROOT,
    baseEnv: process.env,
    dotenv,
    dotenvLoadedKeys: loadedKeys,
  });
  setRuntimeEnv(effective.env, undefined, { rootDir: ROOT, dotenv, dotenvLoadedKeys: loadedKeys });
  const { providers, skipped } = createProvidersFromEnv(effective.env, undefined, undefined, undefined, {
    providers: effective.openaiProviders,
    warnings: effective.openaiProviderWarnings,
  });
  // Stüdyonun gateway'i sadece kota sorgusu için; üretim CLI sürecinde yapılır.
  const gateway = new MediaGateway({ providers, store, ledger: new InMemoryLedger() });
  g.__ys = {
    store,
    repo: new EpisodeRepo(store),
    ledger,
    providers,
    skipped,
    gateway,
    jobs: new Map(),
    quotas: new Map(),
    dotenv,
    dotenvLoadedKeys: loadedKeys,
    config: effective.config,
    sources: effective.sources,
    effectiveEnv: effective.env,
    openaiProviders: effective.openaiProviders,
    openaiProviderWarnings: effective.openaiProviderWarnings,
  };
  return g.__ys;
}

export const store = () => init().store;
/** `.env` üzerinden bu sürece girmiş anahtar adları: alt süreçler dosyayı kendileri yükler. */
export const studioDotenvKeys = () => init().dotenvLoadedKeys;
export const ledger = () => init().ledger;
export const repo = () => init().repo;
export const catalog = () => ({ providers: init().providers, skipped: init().skipped });
export const studioConfigState = () => {
  const s = init();
  return {
    config: s.config,
    sources: s.sources,
    dotenv: s.dotenv,
    effectiveEnv: s.effectiveEnv,
    openaiProviders: s.openaiProviders,
    openaiProviderWarnings: s.openaiProviderWarnings,
  };
};

/** Panel ayarları değiştiğinde sağlayıcı kataloğunu Stüdyo yeniden başlatılmadan yeniler. */
export async function reloadCatalog(): Promise<{
  providers: ProviderAdapter[];
  skipped: Msg[];
  config: ConfigSettings;
  sources: Record<string, ConfigSource>;
  effectiveEnv: Record<string, string | undefined>;
  openaiProviders: OpenAiProviderConfig[];
  openaiProviderWarnings: OpenAiProviderWarning[];
}> {
  const s = init();
  const effective = await resolveEffectiveEnv({
    store: s.store,
    rootDir: ROOT,
    baseEnv: process.env,
    dotenv: s.dotenv,
    dotenvLoadedKeys: s.dotenvLoadedKeys,
  });
  setRuntimeEnv(effective.env, undefined, { rootDir: ROOT, dotenv: s.dotenv, dotenvLoadedKeys: s.dotenvLoadedKeys });
  const { providers, skipped } = createProvidersFromEnv(effective.env, undefined, undefined, undefined, {
    providers: effective.openaiProviders,
    warnings: effective.openaiProviderWarnings,
  });
  s.providers = providers;
  s.skipped = skipped;
  s.gateway = new MediaGateway({ providers, store: s.store, ledger: new InMemoryLedger() });
  s.quotas.clear();
  s.config = effective.config;
  s.sources = effective.sources;
  s.effectiveEnv = effective.env;
  s.openaiProviders = effective.openaiProviders;
  s.openaiProviderWarnings = effective.openaiProviderWarnings;
  return {
    providers,
    skipped,
    config: s.config,
    sources: s.sources,
    effectiveEnv: s.effectiveEnv,
    openaiProviders: s.openaiProviders,
    openaiProviderWarnings: s.openaiProviderWarnings,
  };
}

/** Okunuş penceresinin "Dinle"si: görev sırasını uygular ve harcamayı gerçek deftere yazar (kota gateway'i yazmaz). */
export function listenGateway(): MediaGateway {
  const s = init();
  return new MediaGateway({ providers: s.providers, store: s.store, ledger: s.ledger, routing: createMediaRouting(s.store, s.providers) });
}

export async function ledgerEntries(episodeId?: string): Promise<CostEntry[]> {
  return init().ledger.list(episodeId);
}

type SnapshotLedger = CostLedger & { snapshot(): Promise<{ entries: CostEntry[]; revision: string }>; revision(): Promise<string> };
function hasSnapshots(value: CostLedger): value is SnapshotLedger {
  const candidate = value as SnapshotLedger;
  // Next paket katmanları global örneği paylaşır; farklı kurucuların instanceof sonucu aynı değildir.
  return typeof candidate.snapshot === "function" && typeof candidate.revision === "function";
}

export async function ledgerSnapshot(): Promise<{ entries: CostEntry[]; revision: string }> {
  const value = init().ledger;
  if (hasSnapshots(value)) return value.snapshot();
  const entries = await value.list();
  return { entries, revision: createHash("sha256").update(JSON.stringify(entries)).digest("hex") };
}

export async function ledgerRevision(): Promise<string> {
  const value = init().ledger;
  return hasSnapshots(value) ? value.revision() : (await ledgerSnapshot()).revision;
}

export async function episodeSpentUsd(episodeId: string): Promise<number> {
  return (await init().ledger.spent(episodeId)) / 1_000_000;
}

/** Tahmin motorunun girdisi: etkin sağlayıcılar, defterden ölçülen gecikmeler ve ajan model seçimleri. */
export async function estimateContext(entries?: readonly CostEntry[]): Promise<EstimateContext> {
  const { models, routing } = await loadAgentSettings(init().store);
  const providers = init().providers;
  return { providers, latency: measuredLatency(entries ?? await ledgerEntries()), models, routing: routingFromSettings(routing, providers) };
}

const QUOTA_TTL_MS = 60_000;

/** Sağlayıcı kotası; arayüz sık yenilendiği için 60 sn önbelleklenir. */
export async function quotaOf(providerId: string): Promise<Quota | undefined> {
  const { quotas, gateway } = init();
  const hit = quotas.get(providerId);
  if (hit && Date.now() - hit.at < QUOTA_TTL_MS) return hit.quota;
  const quota = await gateway.quota(providerId);
  quotas.set(providerId, { at: Date.now(), quota });
  return quota;
}

// ---------------- arka plan işleri ----------------

export type Job = CliJob;
export type JobView = CliJobView;

/**
 * Ağır işi (ajanlar, görsel/video üretimi, render) ayrı bir CLI sürecinde çalıştırır.
 * Stüdyo sunucusu hafif kalır; aynı komut ileride Trigger.dev task'ına taşınabilir.
 */
export async function startJob(episodeId: string, label: string, args: string[]): Promise<JobView> {
  const { jobs, dotenvLoadedKeys } = init();
  const current = jobs.get(episodeId);
  if (current?.status === "running") {
    const { t } = await getI18n();
    throw new LocalizedError(msg("api.jobRunning", { label: t(current.label as MessageKey) }));
  }

  const job = spawnCliJob({
    rootDir: ROOT,
    store: init().store,
    episodeId,
    label,
    args,
    dotenvLoadedKeys,
  });
  jobs.set(episodeId, job);
  return toCliJobView(job);
}

export function cancelJob(episodeId: string): void {
  cancelCliJob(init().jobs.get(episodeId));
}

/**
 * Bölümde iş sürüyor mu: Stüdyo'nun işi ya da durum dosyasına göre (CLI'dan başlayanlar). Stüdyo'nun işi durum dosyasının
 * son kaydından sonra bittiyse (iptal, çökme) dosyadaki "sürüyor" bayattır: süreç aşamayı kapatamadan öldü.
 */
export async function episodeBusy(episodeId: string, state: { heartbeatAt?: string }, fileStatus: string): Promise<boolean> {
  return checkEpisodeBusy({
    store: init().store,
    episodeId,
    state,
    fileStatus,
    job: init().jobs.get(episodeId),
  });
}

/** Silinen bölümün (bitmiş) işi listeden düşer. */
export function forgetJob(episodeId: string): void {
  init().jobs.delete(episodeId);
}

export function getJob(episodeId: string): JobView | undefined {
  const job = init().jobs.get(episodeId);
  return job && toCliJobView(job);
}

/** Çalışan işlerin özeti (sayfa yenilense de görünür kalan "etkin işler" listesi için). */
export function listRunningJobs(): { episodeId: string; label: string; startedAt: string; lastLog?: string }[] {
  return [...init().jobs.values()]
    .filter((job) => job.status === "running")
    .map((job) => ({ episodeId: job.episodeId, label: job.label, startedAt: job.startedAt, ...(job.log.length ? { lastLog: job.log[job.log.length - 1] } : {}) }));
}

export function hasRunningJobs(): boolean {
  return [...init().jobs.values()].some((job) => job.status === "running");
}
