import "server-only";
import { createHash } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  LocalizedError,
  msg,
  redactSecrets,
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
  type CostEntry,
  type CostLedger,
  type ProviderAdapter,
  type Quota,
} from "@ys/media-gateway";
import {
  deadLock,
  EpisodeRepo,
  liveLock,
  loadAgentSettings,
  loadDotenvInto,
  resolveEffectiveEnv,
  resolveEffectiveEnvSync,
  type EstimateContext,
} from "@ys/pipeline/light";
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
  const { models } = await loadAgentSettings(init().store);
  return { providers: init().providers, latency: measuredLatency(entries ?? await ledgerEntries()), models };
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

export interface Job {
  episodeId: string;
  label: string;
  status: "running" | "done" | "error";
  startedAt: string;
  endedAt?: string;
  log: string[];
  child?: ChildProcess;
}

export type JobView = Omit<Job, "child">;

const MAX_LOG = 400;

/**
 * Ağır işi (ajanlar, görsel/video üretimi, render) ayrı bir CLI sürecinde çalıştırır.
 * Stüdyo sunucusu hafif kalır; aynı komut ileride Trigger.dev task'ına taşınabilir.
 */
export async function startJob(episodeId: string, label: string, args: string[]): Promise<JobView> {
  const { jobs } = init();
  const current = jobs.get(episodeId);
  if (current?.status === "running") {
    const { t } = await getI18n();
    throw new LocalizedError(msg("api.jobRunning", { label: t(current.label as MessageKey) }));
  }

  const s = init();
  // Stüdyo'nun .env'den yüklediği anahtarları alt sürece "kabuk değişkeni" gibi aktarma: çocuk .env'yi kendi yükler,
  // böylece panelde yapılan ayarlar başlatılan CLI işinde .env'yi her zaman geçersiz kılar.
  const childEnv: NodeJS.ProcessEnv = { ...process.env };
  for (const key of s.dotenvLoadedKeys) delete childEnv[key];

  const tsx = join(ROOT, "node_modules", "tsx", "dist", "cli.mjs");
  const child = spawn(process.execPath, [tsx, join(ROOT, "apps", "cli", "src", "index.ts"), ...args], {
    cwd: ROOT,
    env: childEnv,
    windowsHide: true,
    // Kendi süreç grubunda (Windows: kendi gizli konsolu): Stüdyo'yu durduran Ctrl+C işe ulaşmasın. 5 Kas: Stüdyo yeniden
    // derlenmek için iki kez durduruldu, ikisinde de render %10'da sessizce öldü; kilitler bırakılmadı, günlüğe satır düşmedi.
    detached: true,
  });
  const job: Job = { episodeId, label, status: "running", startedAt: new Date().toISOString(), log: [], child };
  const push = (chunk: Buffer) => {
    for (const line of chunk.toString("utf8").split(/\r?\n/)) {
      const clean = redactSecrets(line);
      if (!clean.trim()) continue;
      job.log.push(clean);
      if (job.log.length > MAX_LOG) job.log.splice(0, job.log.length - MAX_LOG);
    }
  };
  child.stdout.on("data", push);
  child.stderr.on("data", push);
  // "exit": süreç bitince. "close" ise stdout'u devralan torun süreçler (Chrome) kapanana kadar gecikebiliyor ve iş
  // sonsuza dek "çalışıyor" görünüyordu (30 Eki).
  const finish = (code: number | null, signal?: NodeJS.Signals | null, failure?: string) => {
    if (job.status !== "running") return;
    job.status = code === 0 ? "done" : "error";
    // Sessiz çöküşler (yerel modül, bellek) kayıtta hiçbir satır bırakmıyordu; çıkış kodu Windows'ta onaltılık okunur.
    if (code !== 0) job.log.push(failure ?? `Süreç çıkış kodu: ${code === null ? signal : `${code} (0x${(code >>> 0).toString(16).toUpperCase()})`}`);
    job.endedAt = new Date().toISOString();
    delete job.child;
  };
  child.on("exit", finish);
  child.on("close", finish);
  // Süreç hiç başlatılamazsa (node ya da tsx yolu yok, izin, bellek) "exit" gelmez, "error" gelir. Dinleyicisi olmayan
  // "error" olayı yakalanmamış istisnadır: tek bir işin başlayamaması Stüdyo sunucusunu kapatırdı.
  child.on("error", (e: Error) => finish(null, null, `Süreç başlatılamadı: ${redactSecrets(e.message)}`));
  jobs.set(episodeId, job);
  return view(job);
}

export function cancelJob(episodeId: string): void {
  const job = init().jobs.get(episodeId);
  if (job?.status === "running") {
    job.child?.kill();
    job.log.push("İptal edildi.");
  }
}

const ZOMBIE_GRACE_MS = 60_000;

/**
 * Bölümde iş sürüyor mu: Stüdyo'nun işi ya da durum dosyasına göre (CLI'dan başlayanlar). Stüdyo'nun işi durum dosyasının
 * son kaydından sonra bittiyse (iptal, çökme) dosyadaki "sürüyor" bayattır: süreç aşamayı kapatamadan öldü.
 */
export async function episodeBusy(episodeId: string, state: { heartbeatAt?: string }, fileStatus: string): Promise<boolean> {
  const job = init().jobs.get(episodeId);
  // Kesin bilgi: çalışma kilidi (CLI süreçleri dahil). Sahibi canlıysa "takıldı" görünse de iş sürüyor; ölmüşse
  // dosyadaki "sürüyor" bayattır (iptal, çökme).
  const locked = Boolean(await liveLock(init().store, episodeId));
  if (job?.status === "running") {
    if (locked || fileStatus === "running") return true;
    // Pipeline bitti (kilit bırakıldı, aşama kapandı) ama süreç kapanmadı (açık kalan tarayıcı vb.): ölü iş. Kapatılır ki
    // kullanıcı devam ettirebilsin. Yalnız bu iş başladıktan sonra pipeline gerçekten çalışıp en az ZOMBIE_GRACE_MS önce
    // durduysa: yeni başlayan süreç ilk saniyelerde kilidi henüz almamıştır, onu öldürmek "devam"ı bozuyordu (30 Eki).
    const heartbeat = state.heartbeatAt ? Date.parse(state.heartbeatAt) : NaN;
    const ranAfterStart = heartbeat > Date.parse(job.startedAt);
    if (!ranAfterStart || Date.now() - heartbeat < ZOMBIE_GRACE_MS) return true;
    job.child?.kill();
    job.status = "error";
    job.endedAt = new Date().toISOString();
    job.log.push("Süreç pipeline bittikten sonra kapanmadı; sonlandırıldı.");
    delete job.child;
    return false;
  }
  if (locked) return true;
  if (fileStatus !== "running") return false;
  // Kilidin sahibi öldüyse (çökme, öldürülme) dosyadaki "sürüyor" kesin bayattır.
  if (await deadLock(init().store, episodeId)) return false;
  return !(job?.endedAt && job.endedAt >= (state.heartbeatAt ?? ""));
}

/** Silinen bölümün (bitmiş) işi listeden düşer. */
export function forgetJob(episodeId: string): void {
  init().jobs.delete(episodeId);
}

export function getJob(episodeId: string): JobView | undefined {
  const job = init().jobs.get(episodeId);
  return job && view(job);
}

export function hasRunningJobs(): boolean {
  return [...init().jobs.values()].some((job) => job.status === "running");
}

const view = ({ child: _child, ...rest }: Job): JobView => ({ ...rest, log: [...rest.log] });
