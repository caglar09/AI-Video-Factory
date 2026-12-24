import { spawn, type ChildProcess } from "node:child_process";
import { hasUnknown } from "@ys/media-gateway";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { isLocalizedError, LocalizedError, msg, redactFailureRaw } from "@ys/core";
import { getJson, putJson, type AssetStore } from "@ys/storage";
import { saveEpisodeSnapshot } from "./summaries.ts";
import type { EpisodeState } from "./state.ts";
import { runStatusOf } from "./estimate.ts";
import { workStatus, type WorkState } from "./works.ts";
import { acquireLockForKey, deadLock, liveLock } from "./lock.ts";

/** Alt süreç belleğinde tutulacak en fazla günlük satırı. */
export const MAX_JOB_LOG = 400;
const ZOMBIE_GRACE_MS = 60_000;

export interface CliJob {
  jobId: string;
  episodeId: string;
  label: string;
  status: "running" | "done" | "error";
  startedAt: string;
  endedAt?: string;
  log: string[];
  /** Alt süreçten gelen log satırlarının anı (`log` ile aynı sırada); iptal ve çıkış satırlarında boş kalır. */
  logAt?: string[];
  /** Kullanıcı iptal etti: süreç hata koduyla bitse de başarısızlık sayılmaz. */
  cancelled?: boolean;
  /** Karakter bankası çizim işinin formu (yalnız alanlar; model ve resim anahtarları yok): başarısız deneme formu yeniden doldurur. */
  bankForm?: BankJobForm;
  child?: ChildProcess;
}

export interface BankJobForm {
  characterId?: string;
  name?: string;
  description?: string;
  role?: string;
  pack?: string;
  lineStyle?: string;
  reference?: string;
  /** `bank fix`: sürdürülen reddedilmiş çizim. */
  drawing?: string;
}

const BANK_FLAGS: Record<string, keyof BankJobForm> = { "--character-id": "characterId", "--name": "name", "--desc": "description", "--role": "role", "--pack": "pack", "--line": "lineStyle", "--reference": "reference" };

/** `bank add` / `bank fix` bağımsız değişkenlerinden form alanlarını okur; başka bir komutsa undefined. */
export function bankFormOf(args: string[]): BankJobForm | undefined {
  if (args[0] !== "bank") return undefined;
  if (args[1] === "fix") return { drawing: args[2] };
  if (args[1] !== "add") return undefined;
  const form: BankJobForm = {};
  for (let i = 2; i < args.length - 1; i += 1) {
    const key = BANK_FLAGS[args[i]!];
    if (key) { form[key] = args[i + 1]!; i += 1; }
  }
  return form;
}

export type CliJobView = Omit<CliJob, "child">;

export type SpawnFn = typeof spawn;

export interface SpawnCliJobOptions {
  rootDir: string;
  episodeId: string;
  label: string;
  args: string[];
  dotenvLoadedKeys?: ReadonlySet<string>;
  baseEnv?: Readonly<Record<string, string | undefined>>;
  spawnImpl?: SpawnFn;
  store?: AssetStore;
}

/**
 * Alt sürecin `.env` dosyasını kendi başına ve panel ayarlarının gerisinde yükleyebilmesi için
 * üst süreçte `.env` üzerinden enjekte edilen anahtarları temizler.
 */
export function buildCleanChildEnv(
  dotenvLoadedKeys?: ReadonlySet<string>,
  baseEnv: Readonly<Record<string, string | undefined>> = process.env,
): Record<string, string | undefined> {
  const childEnv: Record<string, string | undefined> = { ...baseEnv };
  if (dotenvLoadedKeys) {
    for (const key of dotenvLoadedKeys) delete childEnv[key];
  }
  return childEnv;
}

/**
 * CLI işini ana süreçten bağımsız (`detached: true`) başlatır ve gizli verileri redakte ederek
 * stdout/stderr satırlarını bellekte toplar.
 */
export function spawnCliJob(options: SpawnCliJobOptions): CliJob {
  const childEnv = buildCleanChildEnv(options.dotenvLoadedKeys, options.baseEnv);
  const tsx = join(options.rootDir, "node_modules", "tsx", "dist", "cli.mjs");
  const cliEntry = join(options.rootDir, "apps", "cli", "src", "index.ts");
  const runSpawn = options.spawnImpl ?? spawn;
  const child = runSpawn(process.execPath, [tsx, cliEntry, ...options.args], {
    cwd: options.rootDir,
    env: childEnv as NodeJS.ProcessEnv,
    windowsHide: true,
    detached: true,
  });

  const bankForm = bankFormOf(options.args);
  const job: CliJob = {
    jobId: `${options.episodeId}-${randomUUID().slice(0, 8)}`,
    episodeId: options.episodeId,
    label: options.label,
    status: "running",
    startedAt: new Date().toISOString(),
    log: [],
    logAt: [],
    ...(bankForm ? { bankForm } : {}),
    child,
  };

  const push = (chunk: Buffer) => {
    for (const line of chunk.toString("utf8").split(/\r?\n/)) {
      const clean = redactFailureRaw(line);
      if (!clean.trim()) continue;
      job.logAt![job.log.push(clean) - 1] = new Date().toISOString();
      if (job.log.length > MAX_JOB_LOG) {
        job.logAt!.splice(0, job.log.length - MAX_JOB_LOG);
        job.log.splice(0, job.log.length - MAX_JOB_LOG);
      }
    }
  };

  child.stdout?.on("data", push);
  child.stderr?.on("data", push);

  const finish = (code: number | null, signal?: NodeJS.Signals | null, failure?: string) => {
    if (job.status !== "running") return;
    job.status = code === 0 ? "done" : "error";
    if (code !== 0) {
      job.log.push(
        failure ?? `Süreç çıkış kodu: ${code === null ? signal : `${code} (0x${(code >>> 0).toString(16).toUpperCase()})`}`,
      );
    }
    job.endedAt = new Date().toISOString();
    delete job.child;
    if (job.cancelled && options.store) {
      void persistCliStop(options.store, options.args, job).catch((error) => {
        job.log.push(redactFailureRaw(String(error)));
      });
    }
  };

  child.on("exit", finish);
  child.on("close", finish);
  child.on("error", (e: Error) => finish(null, null, `Süreç başlatılamadı: ${redactFailureRaw(e.message)}`));
  return job;
}

/** Çalışan bir CLI işini sonlandırır. */
export function cancelCliJob(job: CliJob | undefined): void {
  if (job?.status === "running") {
    job.cancelled = true;
    killTree(job.child);
    job.log.push("İptal edildi.");
  }
}

/**
 * Alt süreci ve torunlarını (tsx → node → Claude Code) sonlandırır: iş `detached` olduğundan kendi süreç grubunun lideridir,
 * yalnız `child.kill()` torunları ve yeniden deneme döngüsünü ayakta bırakabiliyordu. Kapanmazsa 3 sn sonra SIGKILL.
 */
export function killTree(child: ChildProcess | undefined, platform = process.platform): void {
  if (!child) return;
  const pid = child.pid;
  if (platform === "win32") {
    if (pid) {
      try { spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }).on("error", () => child.kill()); return; } catch { /* aşağıda tek süreç kapatılır */ }
    }
    child.kill();
    return;
  }
  const signalGroup = (signal: NodeJS.Signals) => {
    try {
      if (pid) process.kill(-pid, signal);
      else child.kill(signal);
    } catch {
      child.kill(signal);
    }
  };
  signalGroup("SIGTERM");
  const timer = setTimeout(() => signalGroup("SIGKILL"), 3000);
  timer.unref?.();
  child.once("exit", () => clearTimeout(timer));
}

/** Dışarıya `child` referansı ve değiştirilebilir log dizisi sızdırmayan görünüm üretir. */
export const toCliJobView = ({ child: _child, ...rest }: CliJob): CliJobView => ({ ...rest, log: [...rest.log] });

/**
 * Bölümde çalışan bir iş olup olmadığını canlı kilit, durum dosyası ve bellek içi iş kaydı üzerinden
 * denetler. Pipeline bittiği halde kapanmayan zombi süreçleri sonlandırır.
 */
export async function checkEpisodeBusy(params: {
  store: AssetStore;
  episodeId: string;
  state: { heartbeatAt?: string };
  fileStatus: string;
  job?: CliJob;
}): Promise<boolean> {
  const { store, episodeId, state, fileStatus, job } = params;
  // Bozuk kilit dosyası kilit yok sayılır; karar durum dosyasındaki 15 dakikalık canlılık kuralına (fileStatus) kalır.
  let invalidLock = false;
  const locked = Boolean(await liveLock(store, episodeId).catch((error) => {
    if (isLocalizedError(error) && error.text.key === "err.lock.invalid") { invalidLock = true; return undefined; }
    throw error;
  }));
  if (job?.status === "running") {
    if (locked || fileStatus === "running") return true;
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
  if (!invalidLock && await deadLock(store, episodeId)) return false;
  return !(job?.endedAt && job.endedAt >= (state.heartbeatAt ?? ""));
}

/** Ctrl+C ve Studio'nun SIGTERM'i artık aynı iptal yolunu kullanır. */
export async function withCliCancellation<T>(run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  const stop = () => controller.abort(new LocalizedError(msg("err.work.cancelled")));
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    return await run(controller.signal);
  } finally {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
  }
}

/** Zorla kapatılan çocuk aşamayı tamamlayamadıysa durdurmayı kendi kilidi altında saklar. */
export async function persistCliStop(store: AssetStore, args: string[], job: Pick<CliJob, "episodeId" | "endedAt" | "startedAt">): Promise<void> {
  const [command, action, project] = args;
  const id = job.episodeId;
  const episode = command === "episode";
  const work = ["photo", "character", "model3d", "game-asset"].includes(command ?? "") && action === "run";
  const valid = (value: string | undefined) => /^[a-zA-Z0-9_-]+$/.test(value ?? "");
  if (!valid(id) || (!episode && !(work && valid(project)))) return;
  const prefix = episode ? `episodes/${id}` : `projects/${project}/works/${id}`;
  const release = await acquireLockForKey(store, id, `${prefix}/${episode ? "run.lock.json" : "lock"}`);
  try {
    const state = await getJson<EpisodeState | WorkState>(store, `${prefix}/state.json`);
    const at = job.endedAt!;
    if (!state || state.stoppedAt || (state.heartbeatAt ?? "") > at) return;
    // Durdurma, iş biterken ya da onay kapısına varınca geldiyse kart "Bitti" ya da "Onay bekliyor" kalır.
    const { status } = "projectId" in state ? workStatus(state) : runStatusOf(state);
    if (status === "done" || status === "waiting") return;
    state.stoppedAt = at;
    delete state.lastError;
    if ("projectId" in state) {
      delete state.activeStage;
      await putJson(store, `${prefix}/state.json`, state);
    } else {
      for (const stat of Object.values(state.stats ?? {})) stat.endedAt ??= at;
      await saveEpisodeSnapshot(store, state);
    }
  } finally {
    await release();
  }
}

/** Kullanıcının açık "yeniden dene" isteği: sonucu bilinmeyen kayıt varsa CLI'ye bunu silmesi söylenir. */
export async function retryUnknownArgs(store: AssetStore, workId: string): Promise<string[]> {
  return (await hasUnknown(store, workId)) ? ["--retry-unknown"] : [];
}
