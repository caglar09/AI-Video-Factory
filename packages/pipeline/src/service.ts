import { createHash } from "node:crypto";
import { constants as fsConstants, existsSync, lstatSync, realpathSync } from "node:fs";
import { open, readFile, rm, stat } from "node:fs/promises";
import { basename, delimiter, isAbsolute, join, relative, resolve, sep } from "node:path";
import {
  AgentModelOverrides,
  BudgetTier,
  isLocalizedError,
  LineStyle,
  LocalizedError,
  msg,
  readRuntimeEnv,
  redactSecrets,
  STYLE_AUTO,
  STYLE_CUSTOM,
  stylePackOf,
  type AgentModelOverrides as AgentModelSelection,
} from "@ys/core";
import { VIDEO_PRESETS, videoPresetOf, type VideoPresetId } from "@ys/core/video-presets";
import type { CostEntry, CostGroup, ProviderAdapter, Quota } from "@ys/media-gateway";
import { groupCosts, mediaSpentMicros, rankProviders, type AspectRatio } from "@ys/media-gateway";
import type { AssetStore } from "@ys/storage";
import {
  acceptAsset,
  approve,
  changeVoice,
  deleteEpisode,
  editFootagePlan,
  redrawShots,
  rejectAsset,
  remakeFilm,
  replanShots,
  reuseCharacter,
  revokeApproval,
  selectCandidate,
  setArchiveShot,
  setCaptions,
  setMotion,
  setMusic,
  setRealism,
  setSeries,
  setSfx,
  setShort,
  setWorld,
  type EpisodeRepo,
} from "./actions.ts";
import { importArchiveImage } from "./archive.ts";
import { loadCustomStyle } from "./custom-styles.ts";
import { saveNarrationEdit, undoNarrationEdit } from "./editing.ts";
import {
  estimateEpisode,
  progressOf,
  runStatusOf,
  type EpisodeEstimate,
  type EstimateContext,
  type Progress,
  type RunStatus,
} from "./estimate.ts";
import { FOOTAGE_TYPES, isFootageExt, sniffFootage, UPLOAD_KEY, type FootageExt } from "./footage.ts";
import { listLibraryCharacters, withBankChoice, type LibraryCharacter } from "./library.ts";
import { acquireLock } from "./lock.ts";
import { MOTION } from "./motion.ts";
import { cleanSeries } from "./series.ts";
import {
  draftBelow,
  lineStyleOf,
  motionModeOf,
  STAGES,
  type EpisodeInput,
  type EpisodeState,
  type Gate,
  type MotionMode,
  type Stage,
} from "./state.ts";
import { episodeRevision } from "./summaries.ts";
import { exportIdentity } from "./quality.ts";
import { getOrCreateGeneralProject, ProjectRepo } from "./works.ts";
import { youtubeInput } from "./youtube.ts";
import { createYoutubeShorts } from "./youtube-shorts.ts";
import type { CliJobView } from "./cli-jobs.ts";

export * from "./cli-jobs.ts";
export { EpisodeRepo } from "./actions.ts";

export const EPISODE_ID_RE = /^[a-z0-9][a-z0-9-]{0,120}$/;
export const MOTION_MODES: readonly MotionMode[] = ["animated", "mixed", "still", "vector"];
const NORMAL_MODES: readonly MotionMode[] = ["animated", "mixed", "still", "vector"];

/** Bölüm kimliğini doğrular; geçersizse yerelleştirilmiş hata fırlatır. */
export function assertValidEpisodeId(id: string): void {
  if (!EPISODE_ID_RE.test(id)) throw new LocalizedError(msg("api.badEpisode"));
}

/** Sunucu veya CLI kilidi bilgisini durum dosyasındaki çalışma durumuyla birleştirir. */
export async function resolveLiveEpisodeStatus(params: {
  id: string;
  state: { heartbeatAt?: string };
  status: { status: RunStatus; stage?: Stage };
  getJob: (id: string) => CliJobView | undefined;
  isBusy: (id: string, state: { heartbeatAt?: string }, fileStatus: string) => Promise<boolean>;
}): Promise<{ job: CliJobView | null; status: { status: RunStatus; stage?: Stage } }> {
  const { id, state, status, getJob, isBusy } = params;
  if (getJob(id)?.status === "running") await isBusy(id, state, status.status);
  const job = getJob(id) ?? null;
  if (job?.status === "running" && status.status === "stalled" && await isBusy(id, state, "stalled")) {
    status.status = "running";
  }
  if (status.status === "stalled" && await isBusy(id, state, "stalled")) {
    status.status = "running";
  } else if (status.status === "running" && !await isBusy(id, state, "running")) {
    status.status = job?.status === "error" ? "error" : "idle";
  }
  return { job, status };
}

export interface CreateEpisodeBody {
  topic?: unknown;
  lang?: unknown;
  minutes?: unknown;
  tier?: unknown;
  motionMode?: unknown;
  voiceId?: unknown;
  styleHint?: unknown;
  customStyleId?: unknown;
  budgetUsd?: unknown;
  vertical?: unknown;
  qa?: unknown;
  realism?: unknown;
  sideViews?: unknown;
  world?: unknown;
  reverseViews?: unknown;
  setDressing?: unknown;
  captions?: unknown;
  sfx?: unknown;
  music?: unknown;
  short?: unknown;
  presenter?: unknown;
  bankCast?: unknown;
  lineStyle?: unknown;
  stylePack?: unknown;
  series?: unknown;
  videoPreset?: unknown;
  providerId?: unknown;
  agentModels?: unknown;
  projectId?: unknown;
  footage?: { uploads?: unknown; sec?: unknown; narration?: unknown; transcribe?: unknown; texts?: unknown };
  youtube?: { url?: unknown; count?: unknown; minSec?: unknown; maxSec?: unknown; transcribe?: unknown; rights?: unknown };
  motion?: { uploads?: unknown; sec?: unknown; vertical?: unknown; colors?: unknown; narration?: unknown };
}

export interface CreateEpisodeDeps {
  store: AssetStore;
  repo: EpisodeRepo;
  providers: readonly ProviderAdapter[] | (() => readonly ProviderAdapter[]);
  startJob: (episodeId: string, label: string, args: string[]) => Promise<unknown>;
}

export interface CreateEpisodeResult {
  id: string;
  workId: string;
  projectId: string;
  job?: unknown;
}

const num = (v: unknown) => (v === undefined || v === null || v === "" ? undefined : Number(v));

const IMAGE_FOOTAGE_EXTS = new Set<FootageExt>(["jpg", "jpeg", "png", "webp"]);
const MCP_IMAGE_MIME: Record<string, "image/png" | "image/jpeg" | "image/webp"> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

/** MCP görsel okumalarında tek yanıt için varsayılan boyut sınırı (5 MB). */
export const MAX_MCP_IMAGE_BYTES = 5 * 1024 * 1024;

/** Kabuk veya runtime yapılandırmasından footage yükleme sınırını (MB) okur. */
export function resolveFootageMaxMb(): number {
  return Number(readRuntimeEnv("YS_FOOTAGE_MAX_MB")) || 1024;
}

/** Yüklenen dosya adını yol ayraçlarından arındırıp en fazla 120 karaktere kısaltır. */
export function sanitizeFootageName(rawName: string): string {
  return rawName.replace(/[\\/]/g, "_").trim().slice(-120);
}

/**
 * Ham baytları uzantı izin listesi, boyut sınırı ve magic byte imzasıyla doğrulayıp
 * içerik adresli bekleme alanına (`uploads/footage/<sha24>.<ext>`) yazar.
 */
export async function storeFootageUpload(
  store: AssetStore,
  params: { name: string; bytes: Uint8Array; maxMb?: number; imagesOnly?: boolean },
): Promise<{ key: string; name: string; size: number; ext: FootageExt }> {
  const name = sanitizeFootageName(params.name);
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  if (!isFootageExt(ext) || (params.imagesOnly && !IMAGE_FOOTAGE_EXTS.has(ext))) {
    throw new LocalizedError(msg("api.footage.type", { name: name || "?" }));
  }
  const maxMb = params.maxMb ?? resolveFootageMaxMb();
  const limit = maxMb * 1024 * 1024;
  if (params.bytes.byteLength > limit) {
    const err = new LocalizedError(msg("api.footage.tooLarge", { name, mb: maxMb }));
    throw Object.assign(err, { ysHttpStatus: 413 });
  }
  if (!sniffFootage(params.bytes.subarray(0, 16), ext)) {
    throw new LocalizedError(msg("api.footage.type", { name }));
  }
  const key = `uploads/footage/${createHash("sha256").update(params.bytes).digest("hex").slice(0, 24)}.${ext}`;
  await store.put(key, params.bytes, FOOTAGE_TYPES[ext]);
  return { key, name, size: params.bytes.byteLength, ext };
}

function canonicalDir(dirPath: string): string {
  try {
    return realpathSync(dirPath);
  } catch {
    return resolve(dirPath);
  }
}

function isPathInsideDir(baseDir: string, targetPath: string): boolean {
  const rel = relative(baseDir, targetPath);
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

/** Kabuk ortamındaki `YS_MCP_ALLOWED_DIRS` değerinden geçerli mutlak izinli dizinleri çözer. */
export function resolveAllowedDirs(raw: string | undefined): string[] {
  if (!raw?.trim()) return [];
  const dirs: string[] = [];
  for (const part of raw.split(delimiter)) {
    const trimmed = part.trim();
    if (!trimmed || !isAbsolute(trimmed)) continue;
    dirs.push(canonicalDir(trimmed));
  }
  return dirs;
}

/** Verilen yerel dosya yolunu önce sözlüksel olarak, ardından `realpath` ile çözüp izinli dizinler altında olduğunu doğrular. */
export function resolveAllowedFilePath(rawPath: string, allowedDirs: readonly string[]): string {
  if (!allowedDirs.length) throw new LocalizedError(msg("mcp.files.noAllowedDirs"));
  const candidate = rawPath.trim();
  if (!candidate || !isAbsolute(candidate)) {
    throw new LocalizedError(msg("mcp.files.outsideAllowedDirs", { path: rawPath || "?" }));
  }
  const lexicalPath = resolve(candidate);
  const lexicalAllowed = allowedDirs.some(
    (dir) => isPathInsideDir(resolve(dir), lexicalPath) || isPathInsideDir(canonicalDir(dir), lexicalPath),
  );
  if (!lexicalAllowed) {
    throw new LocalizedError(msg("mcp.files.outsideAllowedDirs", { path: rawPath }));
  }
  let realPath: string;
  try {
    realPath = realpathSync(lexicalPath);
  } catch {
    try {
      if (lstatSync(lexicalPath).isSymbolicLink()) {
        throw new LocalizedError(msg("mcp.files.outsideAllowedDirs", { path: rawPath }));
      }
    } catch (e) {
      if (isLocalizedError(e)) throw e;
    }
    throw new LocalizedError(msg("mcp.files.notFound", { path: rawPath }));
  }
  if (!allowedDirs.some((dir) => isPathInsideDir(canonicalDir(dir), realPath))) {
    throw new LocalizedError(msg("mcp.files.outsideAllowedDirs", { path: rawPath }));
  }
  return realPath;
}

/** İzinli yerel klasörlerdeki medya dosyalarını `O_RDONLY | O_NOFOLLOW` ile açıp doğrulayarak depo bekleme alanına kopyalar. */
export async function importLocalFootageFiles(
  store: AssetStore,
  filePaths: readonly string[],
  allowedDirs: readonly string[],
  opts: { imagesOnly?: boolean; maxMb?: number; maxCount?: number } = {},
): Promise<{ key: string; name: string; size: number; ext: FootageExt }[]> {
  if (opts.maxCount !== undefined && filePaths.length > opts.maxCount) {
    throw new LocalizedError(msg(opts.imagesOnly ? "api.motion.uploads" : "api.footage.uploads"));
  }
  const maxMb = opts.maxMb ?? resolveFootageMaxMb();
  const limit = maxMb * 1024 * 1024;
  const imported: { key: string; name: string; size: number; ext: FootageExt }[] = [];
  for (const filePath of filePaths) {
    const realPath = resolveAllowedFilePath(filePath, allowedDirs);
    const name = basename(realPath);
    let handle: Awaited<ReturnType<typeof open>>;
    try {
      handle = await open(realPath, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
    } catch {
      throw new LocalizedError(msg("mcp.files.notFound", { path: filePath }));
    }
    try {
      const info = await handle.stat();
      if (!info.isFile()) {
        throw new LocalizedError(msg("mcp.files.notFound", { path: filePath }));
      }
      if (info.size > limit) {
        throw new LocalizedError(msg("api.footage.tooLarge", { name, mb: maxMb }));
      }
      const bytes = new Uint8Array(await handle.readFile());
      imported.push(await storeFootageUpload(store, { name, bytes, maxMb, imagesOnly: opts.imagesOnly }));
    } finally {
      await handle.close();
    }
  }
  return imported;
}

function enforceMaxBudget(budget: number, maxBudgetUsd?: number): void {
  if (maxBudgetUsd !== undefined && budget > maxBudgetUsd) {
    throw new LocalizedError(msg("api.budget.exceedsMax", { max: maxBudgetUsd }));
  }
}

function markStartFailure(error: unknown): Error {
  const err = error instanceof Error ? error : new Error(String(error));
  return Object.assign(err, { ysHttpStatus: 500 });
}

async function persistAndStartEpisode(
  deps: CreateEpisodeDeps,
  state: EpisodeState,
  options: {
    projectId?: string;
    preset?: VideoPresetId;
    autoProject?: boolean;
    characterIds?: string[];
    stylePack?: string;
    lineStyle?: EpisodeInput["lineStyle"];
    providerId?: string;
    agentModels?: AgentModelSelection;
    startRun?: boolean;
  },
  label: string,
  args: string[],
): Promise<CreateEpisodeResult> {
  const projects = new ProjectRepo(deps.store);
  let projectId = options.projectId;
  let createdProjectId: string | undefined;
  let workId: string | undefined;
  try {
    if (!projectId && options.preset && options.autoProject) {
      const project = await projects.create(`${state.input.topic.slice(0, 72)} ${state.id.slice(-6)}`, { kind: "auto-video" });
      projectId = createdProjectId = project.id;
    }
    projectId ??= (await getOrCreateGeneralProject(deps.store)).id;
    const work = await projects.createWork(projectId, "video", {
      episodeId: state.id,
      ...(options.preset ? { preset: options.preset, characterIds: options.characterIds! } : {}),
      ...(options.stylePack ? { stylePack: options.stylePack } : {}),
      ...(options.lineStyle ? { lineStyle: options.lineStyle } : {}),
      ...(options.providerId ? { providerId: options.providerId } : {}),
      ...(options.agentModels ? { agentModels: options.agentModels } : {}),
      projectCreatedForEpisode: Boolean(options.preset && options.autoProject && !options.projectId),
    });
    workId = work.id;
    await deps.repo.save(state);
    const job = options.startRun === false ? undefined : await deps.startJob(state.id, label, args);
    return { id: state.id, workId, projectId, ...(job !== undefined ? { job } : {}) };
  } catch (error) {
    await Promise.allSettled([
      deleteEpisode(deps.store, state.id),
      ...(createdProjectId ? [projects.delete(createdProjectId)] : projectId && workId ? [projects.deleteWork(projectId, workId)] : []),
    ]);
    throw markStartFailure(error);
  }
}

/** YouTube analizinden bölüm oluşturur, bütçe tavanını doğrular ve istenirse çalışmayı başlatır. */
export async function createYoutubeEpisode(
  deps: CreateEpisodeDeps,
  body: CreateEpisodeBody,
  options: { projectId?: string; startRun?: boolean; maxBudgetUsd?: number } = {},
): Promise<CreateEpisodeResult> {
  const projectId = options.projectId ?? (await resolveProjectId(deps.store, body.projectId));
  const y = body.youtube ?? {};
  if (y.rights !== true) throw new LocalizedError(msg("api.youtube.rights"));
  const budget = Number(body.budgetUsd ?? 5);
  if (!Number.isFinite(budget) || budget <= 0) throw new LocalizedError(msg("api.budget"));
  enforceMaxBudget(budget, options.maxBudgetUsd);
  const counts = [num(y.count), num(y.minSec), num(y.maxSec)].map((n) => (n !== undefined && Number.isFinite(n) ? n : undefined));
  const youtube = youtubeInput({
    url: typeof y.url === "string" ? y.url : "",
    count: counts[0],
    minSec: counts[1],
    maxSec: counts[2],
    transcribe: y.transcribe !== false,
  });
  const lang = typeof body.lang === "string" && /^[a-z]{2,3}(-[A-Z]{2})?$/.test(body.lang) ? body.lang : "tr";
  const state = createNewEpisodeState({
    topic: typeof body.topic === "string" && body.topic.trim() ? body.topic.trim().slice(0, 300) : "YouTube",
    lang,
    targetSec: 60,
    tier: BudgetTier.catch("standard").parse(body.tier),
    aiClipRatio: 0,
    budgetUsd: budget,
    autoApprove: false,
    captions: body.captions !== false,
    sfx: body.sfx !== false,
    music: body.music !== false,
    youtube,
    width: 1080,
    height: 1920,
    fps: 30,
  });
  return persistAndStartEpisode(deps, state, { projectId, startRun: options.startRun }, "job.youtube", ["episode", "run", state.id]);
}

/** Yüklenmiş medya kaynaklarından dikey Short (footage) bölümü oluşturur. */
export async function createFootageEpisode(
  deps: CreateEpisodeDeps,
  body: CreateEpisodeBody,
  options: { projectId?: string; startRun?: boolean; maxBudgetUsd?: number } = {},
): Promise<CreateEpisodeResult> {
  const projectId = options.projectId ?? (await resolveProjectId(deps.store, body.projectId));
  const f = body.footage;
  const raw: unknown[] = Array.isArray(f?.uploads) ? f.uploads : [];
  const uploads = raw.flatMap((u) => {
    const { key, name } = (u ?? {}) as { key?: unknown; name?: unknown };
    return typeof key === "string" && UPLOAD_KEY.test(key) && typeof name === "string" ? [{ key, name: name.slice(-120) }] : [];
  });
  if (!uploads.length || uploads.length !== raw.length || uploads.length > 20) throw new LocalizedError(msg("api.footage.uploads"));
  for (const u of uploads) if (!(await deps.store.list(u.key)).includes(u.key)) throw new LocalizedError(msg("api.footage.uploads"));
  const sec = Number(f!.sec ?? 30);
  if (!Number.isFinite(sec) || sec < 15 || sec > 180) throw new LocalizedError(msg("api.footage.sec"));
  const budget = Number(body.budgetUsd ?? 5);
  if (!Number.isFinite(budget) || budget <= 0) throw new LocalizedError(msg("api.budget"));
  enforceMaxBudget(budget, options.maxBudgetUsd);
  const texts = (Array.isArray(f!.texts) ? f!.texts : [])
    .filter((t): t is string => typeof t === "string" && Boolean(t.trim()))
    .map((t) => t.trim().slice(0, 60))
    .slice(0, 8);
  const lang = typeof body.lang === "string" && /^[a-z]{2,3}(-[A-Z]{2})?$/.test(body.lang) ? body.lang : "tr";
  const state = createNewEpisodeState({
    topic: typeof body.topic === "string" && body.topic.trim() ? body.topic.trim().slice(0, 300) : "Short",
    lang,
    targetSec: Math.round(sec),
    tier: BudgetTier.catch("standard").parse(body.tier),
    aiClipRatio: 0,
    budgetUsd: budget,
    voiceId: typeof body.voiceId === "string" && body.voiceId ? body.voiceId : undefined,
    autoApprove: false,
    captions: body.captions !== false,
    sfx: body.sfx !== false,
    music: body.music !== false,
    footage: { sources: [], pending: uploads, narration: f!.narration !== false, transcribe: f!.transcribe !== false, texts },
    width: 1080,
    height: 1920,
    fps: 30,
  });
  return persistAndStartEpisode(deps, state, { projectId, startRun: options.startRun }, "job.script", ["episode", "run", state.id, "--until", "script"]);
}

/** Hareketli grafik (motion) film bölümü oluşturur ve istenirse senaryo aşamasını başlatır. */
export async function createMotionEpisode(
  deps: CreateEpisodeDeps,
  body: CreateEpisodeBody,
  options: { projectId?: string; startRun?: boolean; maxBudgetUsd?: number } = {},
): Promise<CreateEpisodeResult> {
  const projectId = options.projectId ?? (await resolveProjectId(deps.store, body.projectId));
  const m = body.motion ?? {};
  if (typeof body.topic !== "string" || !body.topic.trim()) throw new LocalizedError(msg("api.topic"));
  const raw: unknown[] = Array.isArray(m.uploads) ? m.uploads : [];
  const uploads = raw.flatMap((u) => {
    const { key, name } = (u ?? {}) as { key?: unknown; name?: unknown };
    return typeof key === "string" && UPLOAD_KEY.test(key) && /\.(jpe?g|png|webp)$/.test(key) && typeof name === "string"
      ? [{ key, name: name.slice(-120) }]
      : [];
  });
  if (uploads.length !== raw.length || uploads.length > MOTION.images) throw new LocalizedError(msg("api.motion.uploads"));
  for (const u of uploads) if (!(await deps.store.list(u.key)).includes(u.key)) throw new LocalizedError(msg("api.motion.uploads"));
  const sec = Number(m.sec ?? 30);
  if (!Number.isFinite(sec) || sec < MOTION.minSec || sec > MOTION.maxSec) throw new LocalizedError(msg("api.motion.sec"));
  const budget = Number(body.budgetUsd ?? 5);
  if (!Number.isFinite(budget) || budget <= 0) throw new LocalizedError(msg("api.budget"));
  enforceMaxBudget(budget, options.maxBudgetUsd);
  const colors = (Array.isArray(m.colors) ? m.colors : [])
    .filter((c): c is string => typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c))
    .slice(0, 6);
  const lang = typeof body.lang === "string" && /^[a-z]{2,3}(-[A-Z]{2})?$/.test(body.lang) ? body.lang : "tr";
  const vertical = m.vertical === true;
  const state = createNewEpisodeState({
    topic: body.topic.trim().slice(0, 2000),
    lang,
    targetSec: Math.round(sec),
    tier: BudgetTier.catch("standard").parse(body.tier),
    aiClipRatio: 0,
    budgetUsd: budget,
    voiceId: typeof body.voiceId === "string" && body.voiceId ? body.voiceId : undefined,
    autoApprove: false,
    captions: body.captions !== false,
    sfx: body.sfx !== false,
    music: body.music !== false,
    motion: { colors, images: [], ...(uploads.length ? { pending: uploads } : {}), narration: m.narration === true },
    width: vertical ? 1080 : 1920,
    height: vertical ? 1920 : 1080,
    fps: 30,
  });
  return persistAndStartEpisode(deps, state, { projectId, startRun: options.startRun }, "job.script", ["episode", "run", state.id, "--until", "script"]);
}

async function resolveProjectId(store: AssetStore, rawProjectId: unknown): Promise<string | undefined> {
  const projectId = typeof rawProjectId === "string" && rawProjectId ? rawProjectId : undefined;
  if (rawProjectId !== undefined && !projectId) throw new LocalizedError(msg("api.project.id"));
  if (projectId && !await new ProjectRepo(store).get(projectId)) {
    throw new LocalizedError(msg("err.work.projectMissing", { id: projectId }));
  }
  return projectId;
}

/** Konudan üretilen normal bölümü doğrular, kaydeder ve istenirse senaryo aşamasını başlatır. */
export async function createNormalEpisode(
  deps: CreateEpisodeDeps,
  body: CreateEpisodeBody,
  options: { startRun?: boolean; maxBudgetUsd?: number } = {},
): Promise<CreateEpisodeResult> {
  const projectId = await resolveProjectId(deps.store, body.projectId);
  const preset = body.videoPreset === undefined ? undefined : videoPresetOf(body.videoPreset);
  if (body.videoPreset !== undefined && !preset) throw new LocalizedError(msg("api.video.preset"));
  const providerId = typeof body.providerId === "string" && body.providerId ? body.providerId : undefined;
  if (providerId) {
    const available = typeof deps.providers === "function" ? deps.providers() : deps.providers;
    if (!preset || !available.some((provider) => provider.id === providerId && provider.capabilities.includes("i2v"))) {
      throw new LocalizedError(msg("api.provider.unavailable", { provider: providerId }));
    }
  }
  const parsedAgentModels = AgentModelOverrides.safeParse(body.agentModels ?? {});
  if (!parsedAgentModels.success) {
    throw new LocalizedError(msg("api.agentModel.invalid", { agent: String(parsedAgentModels.error.issues[0]?.path[0] ?? "?") }));
  }
  const agentModels = Object.keys(parsedAgentModels.data).length ? parsedAgentModels.data : undefined;
  const presetSettings = preset ? VIDEO_PRESETS[preset] : undefined;
  const vertical = body.vertical !== undefined ? Boolean(body.vertical) : presetSettings?.vertical ?? false;
  const captions = body.captions !== undefined ? body.captions !== false : presetSettings?.captions ?? true;
  const short = body.short !== undefined ? body.short !== false : presetSettings?.short ?? true;
  if (typeof body.topic !== "string" || !body.topic.trim()) throw new LocalizedError(msg("api.topic"));
  const minutes = Number(body.minutes ?? 3);
  const budget = Number(body.budgetUsd ?? 20);
  if (!Number.isFinite(minutes) || minutes < 0.5 || minutes > 30) throw new LocalizedError(msg("api.minutes"));
  if (!Number.isFinite(budget) || budget <= 0) throw new LocalizedError(msg("api.budget"));
  enforceMaxBudget(budget, options.maxBudgetUsd);
  const motionMode = NORMAL_MODES.find((m) => m === body.motionMode) ?? "animated";
  const lang = typeof body.lang === "string" && /^[a-z]{2,3}(-[A-Z]{2})?$/.test(body.lang) ? body.lang : "tr";
  if (body.customStyleId !== undefined) {
    if (typeof body.customStyleId !== "string" || !await loadCustomStyle(deps.store, body.customStyleId)) {
      throw new LocalizedError(msg("api.style.missing"));
    }
    if (body.presenter || (Array.isArray(body.bankCast) && body.bankCast.length)) {
      throw new LocalizedError(msg("api.style.bank"));
    }
  }
  let input: EpisodeInput = {
    topic: body.topic.trim(),
    lang,
    targetSec: Math.round(minutes * 60),
    tier: BudgetTier.catch("standard").parse(body.tier),
    motionMode,
    aiClipRatio: 0.2,
    budgetUsd: budget,
    ...(providerId ? { providerId } : {}),
    ...(agentModels ? { agentModels } : {}),
    voiceId: typeof body.voiceId === "string" && body.voiceId ? body.voiceId : undefined,
    customStyleId: typeof body.customStyleId === "string" ? body.customStyleId : undefined,
    styleHint: typeof body.styleHint === "string" ? body.styleHint.trim().slice(0, 300) || undefined : undefined,
    autoApprove: false,
    qa: body.qa !== false,
    realism: body.realism !== false,
    sideViews: body.sideViews === true,
    ...(body.world === true && motionMode === "vector" ? { world: true } : {}),
    reverseViews: body.reverseViews !== false,
    setDressing: body.setDressing !== false,
    captions,
    sfx: body.sfx !== false,
    music: body.music !== false,
    short,
    lineStyle: body.lineStyle ? LineStyle.optional().catch(undefined).parse(body.lineStyle) : undefined,
    series: typeof body.series === "string" ? cleanSeries(body.series) : undefined,
    stylePack: body.customStyleId ? STYLE_CUSTOM : (body.stylePack === STYLE_CUSTOM || stylePackOf(typeof body.stylePack === "string" ? body.stylePack : undefined) ? String(body.stylePack) : STYLE_AUTO),
    width: vertical ? 1080 : 1920,
    height: vertical ? 1920 : 1080,
    fps: 30,
    presenter: typeof body.presenter === "string" && body.presenter ? body.presenter : undefined,
    bankCast: Array.isArray(body.bankCast) ? body.bankCast.filter((id): id is string => typeof id === "string" && Boolean(id)).slice(0, 5) : undefined,
  };
  input = await withBankChoice(deps.store, input);
  const state = createNewEpisodeState(input);
  return persistAndStartEpisode(
    deps,
    state,
    {
      projectId,
      ...(preset ? { preset, characterIds: [...(input.presenter ? [input.presenter] : []), ...(input.bankCast ?? [])], autoProject: !projectId } : {}),
      stylePack: input.stylePack,
      lineStyle: input.lineStyle,
      ...(providerId ? { providerId } : {}),
      ...(agentModels ? { agentModels } : {}),
      startRun: options.startRun,
    },
    "job.script",
    ["episode", "run", state.id, "--until", "script"],
  );
}

/** Tüm bölüm türlerini (normal, footage, youtube, motion) doğrulayıp oluşturur. */
export async function createEpisode(
  deps: CreateEpisodeDeps,
  body: CreateEpisodeBody,
  options: { startRun?: boolean; maxBudgetUsd?: number } = {},
): Promise<CreateEpisodeResult> {
  const projectId = await resolveProjectId(deps.store, body.projectId);
  if (body.footage !== undefined) return createFootageEpisode(deps, body, { ...options, projectId });
  if (body.youtube !== undefined) return createYoutubeEpisode(deps, body, { ...options, projectId });
  if (body.motion !== undefined) return createMotionEpisode(deps, body, { ...options, projectId });
  return createNormalEpisode(deps, body, options);
}

async function runMakeYoutubeShorts(
  deps: Pick<EpisodeActionDeps, "store" | "startJob">,
  id: string,
  params: { candidates: unknown; review?: boolean; music?: boolean; startRun?: boolean },
): Promise<{ ok: true; ids: string[]; review: boolean; jobs: unknown[] }> {
  const picks = Array.isArray(params.candidates)
    ? params.candidates.filter((c): c is string => typeof c === "string" && /^c\d{1,2}$/.test(c)).slice(0, 12)
    : [];
  if (!picks.length) throw new LocalizedError(msg("api.youtube.candidates"));
  const review = params.review === true;
  const created = await createYoutubeShorts(deps.store, id, picks, { review, music: params.music !== false });
  const jobs: unknown[] = [];
  if (!review && params.startRun !== false) {
    for (const s of created) jobs.push(await deps.startJob(s.id, "job.produce", ["episode", "run", s.id]));
  }
  return { ok: true, ids: created.map((s) => s.id), review, jobs };
}

/** YouTube analizinden seçilen adaylar için dikey Short bölümleri üretir ve isteğe bağlı çalıştırır. */
export async function makeYoutubeShorts(
  deps: Pick<EpisodeActionDeps, "store" | "repo" | "isBusy" | "startJob">,
  params: {
    episodeId: string;
    candidates: unknown;
    review?: boolean;
    music?: boolean;
    startRun?: boolean;
    maxBudgetUsd?: number;
  },
): Promise<{ ok: true; episodeId: string; ids: string[]; review: boolean; jobs: unknown[] }> {
  assertValidEpisodeId(params.episodeId);
  const state = await deps.repo.load(params.episodeId);
  if (await deps.isBusy(params.episodeId, state, runStatusOf(state).status)) {
    throw new LocalizedError(msg("api.busy"));
  }
  enforceMaxBudget(state.input.budgetUsd, params.maxBudgetUsd);
  const res = await runMakeYoutubeShorts(deps, params.episodeId, params);
  return { ok: true, episodeId: params.episodeId, ids: res.ids, review: res.review, jobs: res.jobs };
}
// actions.ts'deki newEpisodeState'i doğrudan dışa aktarmak yerine dahili alias kullanıyoruz (barrel çakışmasını önler).
import { newEpisodeState as createNewEpisodeState } from "./actions.ts";

export interface EstimateRequestBody {
  kind?: string;
  lang?: string;
  minutes?: number;
  tier?: string;
  quality?: string;
  motionMode?: MotionMode;
  voiceId?: string;
  budgetUsd?: number;
  vertical?: boolean;
  qa?: boolean;
  sideViews?: boolean;
  reverseViews?: boolean;
  setDressing?: boolean;
  mode?: "single" | "variations" | "batch";
  count?: number;
  batchPrompts?: string[];
  aspectRatio?: AspectRatio;
  characterId?: string;
  characterIds?: string[];
  referenceItemIds?: string[];
  providerId?: string;
  agentModels?: unknown;
}

export interface PhotoEstimateResult {
  capability: "i2i_multiref" | "t2i";
  count: number;
  providerId: string | null;
  unitUsd: number | null;
  totalUsd: number | null;
  providers: { id: string; unitUsd: number }[];
  agentModels: AgentModelSelection;
}

/** Ücretsiz maliyet ve süre tahmini (bölüm veya fotoğraf modu). */
export function estimateProduction(
  body: EstimateRequestBody,
  baseCtx: EstimateContext,
): PhotoEstimateResult | Record<MotionMode, EpisodeEstimate> {
  const agentModels = AgentModelOverrides.safeParse(body.agentModels ?? {});
  if (!agentModels.success) {
    throw new LocalizedError(msg("api.agentModel.invalid", { agent: String(agentModels.error.issues[0]?.path[0] ?? "?") }));
  }
  const ctx: EstimateContext = {
    ...baseCtx,
    models: { ...baseCtx.models, ...agentModels.data },
  };
  if (body.kind === "photo") {
    const mode = body.mode === "variations" || body.mode === "batch" ? body.mode : "single";
    const batchCount = Array.isArray(body.batchPrompts) ? body.batchPrompts.filter((x) => typeof x === "string" && x.trim()).length : 0;
    const count = mode === "batch" ? Math.max(1, batchCount) : mode === "variations" ? Math.max(1, Math.min(8, Number(body.count) || 1)) : 1;
    const charIds = new Set([
      ...(Array.isArray(body.characterIds) ? body.characterIds.filter((x): x is string => typeof x === "string" && x.length > 0) : []),
      ...(typeof body.characterId === "string" && body.characterId ? [body.characterId] : []),
    ]);
    const refItems = Array.isArray(body.referenceItemIds) ? body.referenceItemIds.filter((x): x is string => typeof x === "string" && x.length > 0) : [];
    const refCount = charIds.size + refItems.length;
    const capability = refCount > 0 ? "i2i_multiref" : "t2i";
    const tier = BudgetTier.catch("economy").parse(body.tier);
    const quality = body.quality === "hero" || body.quality === "draft" || body.quality === "standard" ? body.quality : "standard";
    const aspectRatio: AspectRatio | undefined = body.aspectRatio === "16:9" || body.aspectRatio === "9:16" || body.aspectRatio === "1:1" ? body.aspectRatio : undefined;
    const ranked = rankProviders(
      ctx.providers,
      {
        capability,
        quality,
        aspectRatio,
        ...(refCount > 0 ? { refs: Array.from({ length: refCount }, () => ({ role: "character" as const, bytes: new Uint8Array(), mimeType: "image/png" })) } : {}),
      },
      { tier, useLocal: true, allow: typeof body.providerId === "string" && body.providerId ? [body.providerId] : undefined },
    );
    const top = ranked[0];
    return {
      capability,
      count,
      providerId: top?.adapter.id ?? null,
      unitUsd: top ? top.estimateMicros / 1_000_000 : null,
      totalUsd: top ? (top.estimateMicros * count) / 1_000_000 : null,
      providers: ranked.map(({ adapter, estimateMicros }) => ({ id: adapter.id, unitUsd: estimateMicros / 1_000_000 })),
      agentModels: agentModels.data,
    };
  }
  const state = createNewEpisodeState({
    topic: "tahmin",
    lang: body.lang || "tr",
    targetSec: Math.round((body.minutes || 3) * 60),
    tier: BudgetTier.catch("standard").parse(body.tier),
    motionMode: body.motionMode ?? "animated",
    aiClipRatio: 0.2,
    budgetUsd: body.budgetUsd || 20,
    ...(typeof body.providerId === "string" && body.providerId ? { providerId: body.providerId } : {}),
    voiceId: body.voiceId || undefined,
    qa: body.qa !== false,
    sideViews: body.sideViews === true,
    reverseViews: body.reverseViews !== false,
    setDressing: body.setDressing !== false,
    width: body.vertical ? 1080 : 1920,
    height: body.vertical ? 1920 : 1080,
    fps: 30,
  });
  return Object.fromEntries(NORMAL_MODES.map((m) => [m, estimateEpisode(state, ctx, m)])) as Record<MotionMode, EpisodeEstimate>;
}

export interface EpisodeDetailDeps {
  store: AssetStore;
  repo: EpisodeRepo;
  ledgerSnapshot: () => Promise<{ entries: CostEntry[]; revision: string }>;
  estimateContext: (entries?: readonly CostEntry[]) => Promise<EstimateContext>;
  quotaOf: (providerId: string) => Promise<Quota | undefined>;
  getJob: (id: string) => CliJobView | undefined;
  isBusy: (id: string, state: { heartbeatAt?: string }, fileStatus: string) => Promise<boolean>;
}

export interface EpisodeDetailResult {
  sourceRevision: string;
  costRevision: string;
  outputVersions: { main?: string; short?: string };
  state: Omit<EpisodeState, "timeline">;
  library: LibraryCharacter[];
  job: CliJobView | null;
  spentUsd: number;
  claudeUsd: number;
  estimates: Record<MotionMode, EpisodeEstimate>;
  actual: { byStage: CostGroup[]; byProvider: CostGroup[] };
  progress: Progress | null;
  status: { status: RunStatus; stage?: Stage };
  quota: { providerId: string; quota: Quota; needed: number } | null;
}

/** Bölüm durumunu, tahminlerini, harcamasını, kotasını ve canlı iş bilgisini tek anlık görüntüden toplar. */
export async function getEpisodeDetail(deps: EpisodeDetailDeps, id: string): Promise<EpisodeDetailResult> {
  assertValidEpisodeId(id);
  const [state, costSnapshot] = await Promise.all([deps.repo.load(id), deps.ledgerSnapshot()]);
  const allEntries = costSnapshot.entries;
  const entries = allEntries.filter((e) => e.episodeId === id);
  const estimateCtx = await deps.estimateContext(allEntries);
  const estimates = Object.fromEntries(NORMAL_MODES.map((m) => [m, estimateEpisode(state, estimateCtx, m)])) as Record<MotionMode, EpisodeEstimate>;

  let quota: { providerId: string; quota: Quota; needed: number } | null = null;
  if (!state.done.voice) {
    const row = estimates[motionModeOf(state.input)].rows.find((r) => r.stage === "voice");
    const providerId = state.voiceProviderId ?? row?.providerId;
    const q = providerId ? await deps.quotaOf(providerId) : undefined;
    if (providerId && q && row) {
      const voiced = new Set(Object.keys(state.voice ?? {}));
      const needed =
        state.script?.scenes.filter((s) => !voiced.has(s.id)).reduce((n, s) => n + s.narration.length, 0) ?? row.quantity;
      quota = { providerId, quota: q, needed };
    }
  }

  const { status, job } = await resolveLiveEpisodeStatus({
    id,
    state,
    status: runStatusOf(state),
    getJob: deps.getJob,
    isBusy: deps.isBusy,
  });

  const library =
    motionModeOf(state.input) === "vector" && state.style && state.cast && !state.approvals?.concept
      ? await listLibraryCharacters(deps.store, {
          artStyle: state.style.artStyle,
          lineStyle: lineStyleOf(state),
          realism: state.input.realism !== false,
        })
      : [];

  const { timeline: _timeline, ...studioState } = state;
  return {
    sourceRevision: episodeRevision(state),
    costRevision: costSnapshot.revision,
    outputVersions: {
      main: state.render ? exportIdentity(state.render) : undefined,
      short: state.short ? exportIdentity(state.short) : undefined,
    },
    state: studioState,
    library,
    job,
    spentUsd: mediaSpentMicros(entries, id) / 1_000_000,
    claudeUsd: entries.filter((e) => e.capability === "llm" && !e.cacheHit).reduce((n, e) => n + e.estimateMicros, 0) / 1_000_000,
    estimates,
    actual: {
      byStage: groupCosts(entries, (e) => e.stage ?? "—"),
      byProvider: groupCosts(entries, (e) => e.providerId),
    },
    progress: progressOf(state) ?? null,
    status,
    quota,
  };
}

export async function deleteVideoWorksForEpisode(store: AssetStore, id: string): Promise<void> {
  const projects = new ProjectRepo(store);
  for (const project of await projects.list()) {
    const linked = (await projects.listWorks(project.id)).filter((work) => work.kind === "video" && work.input.episodeId === id);
    for (const work of linked) await projects.deleteWork(project.id, work.id);
    if (linked.some((work) => work.input.projectCreatedForEpisode === true) && (await projects.listWorks(project.id)).length === 0) {
      await projects.delete(project.id);
    }
  }
}

export interface DeleteEpisodeDeps {
  store: AssetStore;
  repo: EpisodeRepo;
  workDirOf: (id: string) => string;
  forgetJob: (id: string) => void;
  isBusy: (id: string, state: { heartbeatAt?: string }, fileStatus: string) => Promise<boolean>;
}

/** Bölümü, render klasörünü ve bağlı video işlerini temizler; çalışan iş varsa reddeder. */
export async function deleteEpisodeById(deps: DeleteEpisodeDeps, id: string): Promise<void> {
  assertValidEpisodeId(id);
  let state: EpisodeState;
  try {
    state = await deps.repo.load(id);
  } catch (e) {
    await deleteVideoWorksForEpisode(deps.store, id).catch(() => undefined);
    if (e instanceof Error) Object.assign(e, { ysHttpStatus: 404 });
    throw e;
  }
  if (await deps.isBusy(id, state, runStatusOf(state).status)) {
    throw new LocalizedError(msg("api.busy"));
  }
  deps.forgetJob(id);
  await rm(deps.workDirOf(id), { recursive: true, force: true });
  await deleteEpisode(deps.store, id);
  await deleteVideoWorksForEpisode(deps.store, id);
}

export type EpisodeAction =
  | { type: "generate-script" }
  | { type: "rewrite-script" }
  | { type: "edit-narration"; sceneId: string; narration: string; fingerprint?: string }
  | { type: "undo-narration-edit"; editId: string; fingerprint: string }
  | { type: "approve-script" }
  | { type: "revoke-script" }
  | { type: "select"; entityId: string; index: number }
  | { type: "regenerate-concept" }
  | { type: "preview" }
  | { type: "set-motion"; motionMode: MotionMode; aiClipRatio?: number }
  | { type: "approve-concept" }
  | { type: "approve-preview" }
  | { type: "change-voice"; voiceId: string }
  | { type: "redraw"; shotIds: string[] }
  | { type: "replan"; shotIds: string[]; note: string }
  | { type: "resume" }
  | { type: "audit-render"; target?: "main" | "short" }
  | { type: "audit-voice" }
  | { type: "compare-style" }
  | { type: "use-archive"; shotId: string; candidateId: string }
  | { type: "remove-archive"; shotId: string }
  | { type: "accept-asset"; key: string }
  | { type: "reject-asset"; key: string; note?: string }
  | { type: "set-realism"; enabled: boolean }
  | { type: "set-captions"; enabled: boolean }
  | { type: "set-sfx"; enabled: boolean }
  | { type: "set-world"; enabled: boolean }
  | { type: "set-music"; enabled: boolean }
  | { type: "set-short"; enabled: boolean }
  | { type: "reuse-character"; castId: string; key: string }
  | { type: "set-series"; series?: string }
  | { type: "edit-footage"; plan: unknown }
  | { type: "remake-film"; note: unknown }
  | { type: "make-shorts"; candidates: unknown; review?: unknown; music?: unknown }
  | { type: "cancel" };

export interface EpisodeActionDeps {
  store: AssetStore;
  repo: EpisodeRepo;
  isBusy: (id: string, state: { heartbeatAt?: string }, fileStatus: string) => Promise<boolean>;
  startJob: (episodeId: string, label: string, args: string[]) => Promise<unknown>;
  cancelJob: (episodeId: string) => void;
}

/** Stüdyo ve diğer istemcilerden gelen bölüm kararlarını ve iş başlatmalarını tek yerden yürütür. */
export async function dispatchEpisodeAction(
  deps: EpisodeActionDeps,
  id: string,
  action: EpisodeAction,
): Promise<{ ok: true; ids?: string[] }> {
  assertValidEpisodeId(id);
  const episodes = deps.repo;

  if (action.type !== "cancel") {
    const state = await episodes.load(id);
    if (await deps.isBusy(id, state, runStatusOf(state).status)) throw new LocalizedError(msg("api.busy"));
  }

  switch (action.type) {
    case "generate-script":
      await deps.startJob(id, "job.script", ["episode", "run", id, "--until", "script"]);
      break;
    case "rewrite-script":
      await deps.startJob(id, "job.rewriteScript", ["episode", "rewrite-script", id]);
      break;
    case "edit-narration":
      await saveNarrationEdit({ id, store: deps.store, repo: episodes, sceneId: action.sceneId, narration: action.narration, fingerprint: action.fingerprint });
      break;
    case "undo-narration-edit":
      await undoNarrationEdit({ id, store: deps.store, repo: episodes, editId: action.editId, fingerprint: action.fingerprint });
      break;
    case "approve-script": {
      const state = await episodes.update(id, (s) => approve(s, "script"));
      if (state.input.footage || state.input.motion) await deps.startJob(id, "job.produce", ["episode", "run", id]);
      else await deps.startJob(id, "job.concept", ["episode", "run", id, "--until", "concept"]);
      break;
    }
    case "edit-footage":
      await episodes.update(id, (s) => editFootagePlan(s, action.plan));
      break;
    case "remake-film":
      await episodes.update(id, (s) => remakeFilm(s, typeof action.note === "string" ? action.note : ""));
      await deps.startJob(id, "job.script", ["episode", "run", id, "--until", "script"]);
      break;
    case "revoke-script":
      await episodes.update(id, (s) => revokeApproval(s, "script"));
      break;
    case "select":
      await episodes.update(id, (s) => selectCandidate(s, action.entityId, action.index));
      break;
    case "regenerate-concept":
      await deps.startJob(id, "job.regenerate", ["episode", "run", id, "--only", "concept"]);
      break;
    case "preview":
      await deps.startJob(id, "job.preview", ["episode", "preview", id]);
      break;
    case "set-motion":
      if (!MOTION_MODES.includes(action.motionMode)) throw new LocalizedError(msg("api.badMotion"));
      await episodes.update(id, (s) => setMotion(s, action.motionMode, action.aiClipRatio));
      break;
    case "approve-concept":
      await episodes.update(id, (s) => approve(s, "concept"));
      await deps.startJob(id, "job.produce", ["episode", "run", id]);
      break;
    case "approve-preview":
      await episodes.update(id, (s) => approve(s, "preview"));
      await deps.startJob(id, "job.render", ["episode", "run", id]);
      break;
    case "change-voice":
      await episodes.update(id, (s) => changeVoice(s, action.voiceId));
      break;
    case "redraw":
      await episodes.update(id, (s) => redrawShots(s, action.shotIds));
      await deps.startJob(id, "job.redraw", ["episode", "run", id]);
      break;
    case "replan":
      await episodes.update(id, (s) => replanShots(s, Array.isArray(action.shotIds) ? action.shotIds : [], typeof action.note === "string" ? action.note : ""));
      await deps.startJob(id, "job.replan", ["episode", "run", id]);
      break;
    case "accept-asset":
    case "reject-asset": {
      const release = await acquireLock(deps.store, id);
      try {
        const s = await episodes.load(id);
        if (action.type === "accept-asset") await acceptAsset(deps.store, s, action.key);
        else await rejectAsset(deps.store, s, action.key, action.note);
        await episodes.save(s);
      } finally {
        await release();
      }
      break;
    }
    case "reuse-character": {
      const release = await acquireLock(deps.store, id);
      try {
        const s = await episodes.load(id);
        await reuseCharacter(deps.store, s, action.castId, action.key);
        await episodes.save(s);
      } finally {
        await release();
      }
      break;
    }
    case "set-series":
      await episodes.update(id, (s) => setSeries(s, typeof action.series === "string" ? action.series : undefined));
      break;
    case "set-realism":
      await episodes.update(id, (s) => setRealism(s, action.enabled));
      break;
    case "set-captions":
      await episodes.update(id, (s) => setCaptions(s, action.enabled === true));
      break;
    case "set-sfx":
      await episodes.update(id, (s) => setSfx(s, action.enabled === true));
      break;
    case "set-world":
      await episodes.update(id, (s) => setWorld(s, action.enabled === true));
      break;
    case "set-music":
      await episodes.update(id, (s) => setMusic(s, action.enabled === true));
      break;
    case "set-short":
      await episodes.update(id, (s) => setShort(s, action.enabled === true));
      break;
    case "resume":
      await deps.startJob(id, "job.resume", ["episode", "run", id]);
      break;
    case "use-archive":
    case "remove-archive": {
      const release = await acquireLock(deps.store, id);
      try {
        const state = await episodes.load(id);
        if (!state.shots?.some((s) => s.id === action.shotId)) throw new LocalizedError(msg("err.action.noShots"));
        const image = action.type === "use-archive" ? await importArchiveImage(action.candidateId, { store: deps.store }) : undefined;
        setArchiveShot(state, action.shotId, image);
        await episodes.save(state);
      } finally {
        await release().catch(() => {});
      }
      break;
    }
    case "audit-render": {
      const state = await episodes.load(id);
      if (action.target !== undefined && action.target !== "main" && action.target !== "short") {
        throw new LocalizedError(msg("api.badAction", { type: "audit target" }));
      }
      if (action.target === "short" ? !state.short : !state.render || (!state.render.auditRanges?.length && !state.timeline)) {
        throw new LocalizedError(msg("err.missing", { what: action.target === "short" ? "short" : "timeline/render" }));
      }
      await deps.startJob(id, "job.audit", ["episode", "audit", id, ...(action.target === "short" ? ["--short"] : [])]);
      break;
    }
    case "audit-voice":
      await deps.startJob(id, "job.voiceAudit", ["episode", "audit-voice", id]);
      break;
    case "compare-style": {
      const state = await episodes.load(id);
      if (!state.render?.styleReference || !state.render.styleSampling) {
        throw new LocalizedError(msg("err.missing", { what: "render/style reference" }));
      }
      await deps.startJob(id, "job.compareStyle", ["episode", "compare-style", id]);
      break;
    }
    case "make-shorts": {
      const res = await runMakeYoutubeShorts(deps, id, {
        candidates: action.candidates,
        review: action.review === true,
        music: action.music !== false,
        startRun: true,
      });
      return { ok: true, ids: res.ids };
    }
    case "cancel":
      deps.cancelJob(id);
      break;
    default:
      throw new LocalizedError(msg("api.badAction", { type: String((action as { type?: unknown }).type) }));
  }

  return { ok: true };
}

/** Aşama adını doğrular; geçersizse yerelleştirilmiş hata fırlatır. */
export function parseStageName(raw: string): Stage {
  if (!(STAGES as readonly string[]).includes(raw)) {
    throw new LocalizedError(msg("api.badStage", { stage: raw }));
  }
  return raw as Stage;
}

export interface ApproveEpisodeParams {
  episodeId: string;
  gate?: string;
  entityId?: string;
  index?: number;
  force?: boolean;
  startRun?: boolean;
}

export interface ApproveEpisodeResult {
  ok: true;
  episodeId: string;
  approvals: Partial<Record<Gate, string>>;
  waitingFor: Gate | null;
  selected?: Record<string, { key: string; mimeType: string }>;
  job?: unknown;
}

/**
 * MCP veya otomasyon istemcisi için aday seçimi ve onay kapısı kararı uygular.
 * Önizleme kapısında kalite barajının altında kalan sahne varsa açık `force: true` şartı arar.
 */
export async function approveEpisodeGate(
  deps: Pick<EpisodeActionDeps, "repo" | "isBusy" | "startJob">,
  params: ApproveEpisodeParams,
): Promise<ApproveEpisodeResult> {
  assertValidEpisodeId(params.episodeId);
  const hasGate = params.gate !== undefined;
  const hasSelect = params.entityId !== undefined;
  if (!hasGate && !hasSelect) throw new LocalizedError(msg("api.approve.missingTarget"));

  let gate: Gate | undefined;
  if (hasGate) {
    if (params.gate !== "script" && params.gate !== "concept" && params.gate !== "preview") {
      throw new LocalizedError(msg("api.badGate", { gate: String(params.gate) }));
    }
    gate = params.gate;
  }

  if (hasSelect && (typeof params.index !== "number" || !Number.isInteger(params.index) || params.index < 0)) {
    throw new LocalizedError(msg("api.approve.missingIndex"));
  }

  const current = await deps.repo.load(params.episodeId);
  if (await deps.isBusy(params.episodeId, current, runStatusOf(current).status)) {
    throw new LocalizedError(msg("api.busy"));
  }

  const updated = await deps.repo.update(params.episodeId, (s) => {
    if (hasSelect) selectCandidate(s, params.entityId!, params.index!);
    if (gate === "preview") {
      const below = draftBelow(s);
      if (below.length > 0 && params.force !== true) {
        throw new LocalizedError(msg("api.preview.draftBelow", { scenes: below.map((b) => b.sceneId).join(", ") }));
      }
    }
    if (gate) approve(s, gate);
  });

  let job: unknown;
  if (params.startRun === true && gate) {
    if (gate === "script") {
      const isDirect = Boolean(updated.input.footage || updated.input.motion);
      job = await deps.startJob(
        params.episodeId,
        isDirect ? "job.produce" : "job.concept",
        isDirect ? ["episode", "run", params.episodeId] : ["episode", "run", params.episodeId, "--until", "concept"],
      );
    } else {
      job = await deps.startJob(
        params.episodeId,
        gate === "concept" ? "job.produce" : "job.render",
        ["episode", "run", params.episodeId],
      );
    }
  }

  return {
    ok: true,
    episodeId: params.episodeId,
    approvals: updated.approvals ?? {},
    waitingFor: updated.waitingFor ?? null,
    ...(updated.concept ? { selected: updated.concept.selected } : {}),
    ...(job !== undefined ? { job } : {}),
  };
}

export interface EpisodeOutputsResult {
  episodeId: string;
  mp4: string | null;
  short: string | null;
  thumbnail: string | null;
  srt: string | null;
  packageFile: string | null;
  packageText: string | null;
  package: EpisodeState["package"] | null;
}

function resolveOptionalPath(rootDir: string, rawPath: string | undefined): string | null {
  if (!rawPath) return null;
  const abs = isAbsolute(rawPath) ? rawPath : resolve(rootDir, rawPath);
  return existsSync(abs) ? abs : null;
}

/** Bölümün diskteki çıktı yollarını (mutlak) ve redakte edilmiş yayın paketi metnini döner. */
export async function getEpisodeOutputs(
  deps: { repo: EpisodeRepo; rootDir: string; workDirOf: (id: string) => string },
  episodeId: string,
): Promise<EpisodeOutputsResult> {
  assertValidEpisodeId(episodeId);
  const state = await deps.repo.load(episodeId);
  const mp4 = resolveOptionalPath(deps.rootDir, state.render?.path);
  const short = resolveOptionalPath(deps.rootDir, state.short?.path);
  const thumbnail = resolveOptionalPath(deps.rootDir, state.render?.thumbnail);
  const srtCandidate = state.render?.path ? state.render.path.replace(/\.mp4$/, ".srt") : undefined;
  const srt = resolveOptionalPath(deps.rootDir, srtCandidate);

  const youtubeTxtPath = join(deps.workDirOf(episodeId), `${episodeId}.youtube.txt`);
  const packageFile = existsSync(youtubeTxtPath) ? resolve(youtubeTxtPath) : null;
  const rawPackageText = packageFile ? await readFile(packageFile, "utf8") : null;
  const pkg = state.package
    ? {
        ...state.package,
        title: redactSecrets(state.package.title),
        thumbnailText: redactSecrets(state.package.thumbnailText),
        description: redactSecrets(state.package.description),
        tags: state.package.tags.map((t) => redactSecrets(t)),
        ...(state.package.short
          ? { short: { ...state.package.short, title: redactSecrets(state.package.short.title) } }
          : {}),
      }
    : null;
  const packageText =
    rawPackageText !== null
      ? redactSecrets(rawPackageText)
      : pkg
        ? [pkg.title, "", pkg.description, "", pkg.tags.join(", ")].join("\n")
        : null;

  return {
    episodeId,
    mp4,
    short,
    thumbnail,
    srt,
    packageFile,
    packageText,
    package: pkg,
  };
}

export type EpisodeImageKind = "thumbnail" | "still" | "preview" | "keyframe" | "concept";

export interface GetEpisodeImageParams {
  episodeId: string;
  key?: string;
  kind?: EpisodeImageKind;
  shotId?: string;
  entityId?: string;
  index?: number;
  maxBytes?: number;
}

export interface EpisodeImageResult {
  episodeId: string;
  key: string;
  mimeType: "image/png" | "image/jpeg" | "image/webp";
  data: string;
  byteLength: number;
}

function collectEpisodeImageKeys(state: EpisodeState): Set<string> {
  const keys = new Set<string>();
  for (const ref of Object.values(state.stills ?? {})) keys.add(ref.key);
  for (const ref of Object.values(state.keyframes ?? {})) keys.add(ref.key);
  for (const ref of state.concept?.previews ?? []) keys.add(ref.key);
  for (const ref of Object.values(state.concept?.selected ?? {})) keys.add(ref.key);
  for (const list of Object.values(state.concept?.candidates ?? {})) {
    for (const ref of list) keys.add(ref.key);
  }
  for (const previewKey of Object.values(state.figurePreviews ?? {})) keys.add(previewKey);
  for (const arch of Object.values(state.archives ?? {})) keys.add(arch.key);
  return keys;
}

function isSafeStoreKey(key: string): boolean {
  if (!key || key.startsWith("/") || key.includes("\\") || key.includes("\0")) return false;
  return key.split("/").every((part) => Boolean(part) && part !== "." && part !== "..");
}

function episodeImagePrefixes(episodeId: string): string[] {
  return [
    `assets/stills/${episodeId}/`,
    `assets/footage/${episodeId}/frames/`,
    `assets/youtube/${episodeId}/frames/`,
    `assets/motion/${episodeId}/img/`,
  ];
}

function isAllowedEpisodeImageKey(episodeId: string, state: EpisodeState, key: string): boolean {
  if (!isSafeStoreKey(key)) return false;
  if (episodeImagePrefixes(episodeId).some((prefix) => key.startsWith(prefix))) return true;
  return collectEpisodeImageKeys(state).has(key);
}

function imageExtOf(target: string): string {
  return target.includes(".") ? target.split(".").pop()!.toLowerCase() : "";
}

function resolveKeyFromKind(state: EpisodeState, params: GetEpisodeImageParams): string | undefined {
  switch (params.kind) {
    case "still":
      return params.shotId ? state.stills?.[params.shotId]?.key : Object.values(state.stills ?? {})[0]?.key;
    case "keyframe":
      return params.shotId ? state.keyframes?.[params.shotId]?.key : Object.values(state.keyframes ?? {})[0]?.key;
    case "preview": {
      const idx = params.index ?? 0;
      return idx >= 0 ? state.concept?.previews?.[idx]?.key : undefined;
    }
    case "concept": {
      if (params.entityId) {
        return params.index !== undefined
          ? state.concept?.candidates?.[params.entityId]?.[params.index]?.key
          : state.concept?.selected?.[params.entityId]?.key;
      }
      const firstSelected = Object.values(state.concept?.selected ?? {})[0]?.key;
      return firstSelected ?? Object.values(state.concept?.candidates ?? {})[0]?.[0]?.key;
    }
  }
}

/**
 * Bölüme ait bir kare, önizleme, konsept veya küçük resmi doğrular, boyut sınırını kontrol eder
 * ve MCP görsel içeriği olarak base64 formatında döner.
 */
export async function getEpisodeImage(
  deps: { store: AssetStore; repo: EpisodeRepo; rootDir: string; workDirOf: (id: string) => string },
  params: GetEpisodeImageParams,
): Promise<EpisodeImageResult> {
  assertValidEpisodeId(params.episodeId);
  const state = await deps.repo.load(params.episodeId);
  const maxBytes = params.maxBytes ?? MAX_MCP_IMAGE_BYTES;
  const maxMb = Number((maxBytes / (1024 * 1024)).toFixed(2));

  if (!params.key && !params.kind) {
    throw new LocalizedError(msg("mcp.image.missingTarget"));
  }

  let keyLabel: string;
  let ext: string;
  let mimeType: "image/png" | "image/jpeg" | "image/webp" | undefined;
  let bytes: Uint8Array | undefined;

  if (!params.key && params.kind === "thumbnail") {
    const rawThumb = state.render?.thumbnail;
    if (!rawThumb) throw new LocalizedError(msg("api.noThumbnail"));
    const abs = isAbsolute(rawThumb) ? resolve(rawThumb) : resolve(deps.rootDir, rawThumb);
    const workBase = canonicalDir(deps.workDirOf(params.episodeId));
    let realThumb: string;
    try {
      realThumb = realpathSync(abs);
    } catch {
      throw new LocalizedError(msg("mcp.image.notFound", { key: rawThumb }));
    }
    if (!isPathInsideDir(workBase, realThumb)) {
      throw new LocalizedError(msg("mcp.image.badKey", { key: rawThumb }));
    }
    ext = imageExtOf(realThumb);
    mimeType = MCP_IMAGE_MIME[ext];
    if (!mimeType) throw new LocalizedError(msg("mcp.image.notImage", { key: rawThumb }));
    const info = await stat(realThumb);
    if (info.size > maxBytes) throw new LocalizedError(msg("mcp.image.tooLarge", { key: rawThumb, maxMb }));
    bytes = new Uint8Array(await readFile(realThumb));
    keyLabel = realThumb;
  } else {
    const resolvedKey = params.key ?? resolveKeyFromKind(state, params);
    if (!resolvedKey) {
      throw new LocalizedError(msg("mcp.image.notFound", { key: params.kind! }));
    }
    if (!isAllowedEpisodeImageKey(params.episodeId, state, resolvedKey)) {
      throw new LocalizedError(msg("mcp.image.badKey", { key: resolvedKey }));
    }
    ext = imageExtOf(resolvedKey);
    mimeType = MCP_IMAGE_MIME[ext];
    if (!mimeType) {
      throw new LocalizedError(msg("mcp.image.notImage", { key: resolvedKey }));
    }
    const stored = await deps.store.get(resolvedKey);
    if (!stored) throw new LocalizedError(msg("mcp.image.notFound", { key: resolvedKey }));
    if (stored.byteLength > maxBytes) throw new LocalizedError(msg("mcp.image.tooLarge", { key: resolvedKey, maxMb }));
    bytes = stored;
    keyLabel = resolvedKey;
  }

  if (!sniffFootage(bytes.subarray(0, 16), ext)) {
    throw new LocalizedError(msg("mcp.image.notImage", { key: keyLabel }));
  }

  return {
    episodeId: params.episodeId,
    key: keyLabel,
    mimeType,
    data: Buffer.from(bytes).toString("base64"),
    byteLength: bytes.byteLength,
  };
}
