import { existsSync, realpathSync } from "node:fs";
import { retryUnknownArgs } from "./cli-jobs.ts";
import { readFile, rm, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import {
  AgentModelOverrides,
  BudgetTier,
  clashesWithRealistic,
  inputForLook,
  KEY_MOMENTS_RATIO,
  isLocalizedError,
  LineStyle,
  LocalizedError,
  msg,
  redactSecrets,
  STYLE_AUTO,
  STYLE_CUSTOM,
  stylePackOf,
  VideoLook,
  type Text,
  type AgentModelOverrides as AgentModelSelection,
  type VideoProjectDefaults,
  type CastAddKind,
  type Billing,
  directionRefs,
  type SeriesRecord,
} from "@ys/core";
import { VIDEO_PRESETS, videoPresetOf, type VideoPresetId } from "@ys/core/video-presets";
import type { CostEntry, CostGroup, ProviderAdapter, Quota } from "@ys/media-gateway";
import { forgetUnknown, groupCosts, mediaSpentMicros, priceKnown, billingOfAdapter, type AspectRatio } from "@ys/media-gateway";
import { putJson, type AssetStore } from "@ys/storage";
import {
  acceptAsset,
  approve,
  approveCost,
  changeVoice,
  setLang,
  setScriptNote,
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
  setShotImage,
  setCaptions,
  setFonts,
  setMotion,
  setMusic,
  setRealism,
  setSeries,
  setSfx,
  setShotMotion,
  acceptWeak,
  revoiceScene,
  setShort,
  setVoice,
  setSpeakerVoice,
  editLine,
  setElements,
  voiceCopy,
  copyStills,
  setWorld,
  type EpisodeRepo, gateDigests, requireSeen } from "./actions.ts";
import { readVoiceChoice } from "./voice-choice.ts";
import { dialogueSeconds, readDialogue } from "./dialogue.ts";
import { importArchiveImage } from "./archive.ts";
import { characterDrawCount, MAIN_CANDIDATES } from "./character-work.ts";
import { loadCustomStyle } from "./custom-styles.ts";
import { saveNarrationEdit, undoNarrationEdit } from "./editing.ts";
import {
  estimateEpisode,
  progressOf,
  runStatusOf,
  STALL_AFTER_MS,
  type EpisodeEstimate,
  type EstimateContext,
  quoteRequest,
  type Progress,
  type RunStatus,
} from "./estimate.ts";
import { sniffFootage, UPLOAD_KEY } from "./footage.ts";
import { loadResearch, researchKey } from "./research.ts";
import {
  canonicalDir,
  enforceMaxBudget,
  imageExtOf,
  isPathInsideDir,
  isSafeStoreKey,
  MAX_MCP_IMAGE_BYTES,
  MCP_IMAGE_MIME,
} from "./service-paths.ts";
import { listLibraryCharacters, withBankChoice, type LibraryCharacter } from "./library.ts";
import { acquireLock } from "./lock.ts";
import { MOTION } from "./motion.ts";
import { loadShotImage, readSceneImages } from "./scene-images.ts";
import { readMotionBrief } from "./shot-motion.ts";
import { changeFonts, readFontChoice } from "./font-planning.ts";
import { cleanSeries, sameSeries, summarizeSeries } from "./series.ts";
import { fillFromSeries } from "./series-episode.ts";
import { loadSeries } from "./series-store.ts";
import {
  draftBelow,
  lineStyleOf,
  motionModeOf,
  STAGES,
  type EpisodeInput,
  type DialogueInput,
  type EpisodeState,
  type Gate,
  type MotionMode,
  type Stage,
} from "./state.ts";
import { episodeRevision } from "./summaries.ts";
import { exportIdentity } from "./quality.ts";
import { loadCardCharacter } from "./card-refs.ts";
import { CharacterRepository } from "./characters.ts";
import { addCast, redrawCast, useCard, type CastCard, type NewCast } from "./cast.ts";
import { acquireLockForKey, liveLock, liveLockForKey } from "./lock.ts";
import { INBOX_PROJECT_ID, readMembers } from "./members.ts";
import { deleteProject, getInboxProject, workStatus, isListedProject, isProjectDeleteMode, listGallery, projectDeleteImpact, projectDefaults, ProjectRepo, removeEmptyProject, type EpisodeClaim, type ProjectDeleteImpact, type ProjectDeleteResult } from "./works.ts";
import { youtubeInput } from "./youtube.ts";
import { createYoutubeShorts, liveShorts } from "./youtube-shorts.ts";
import type { CliJobView } from "./cli-jobs.ts";

export * from "./cli-jobs.ts";
export * from "./mcp-status.ts";
export * from "./gallery-upload.ts";
export * from "./service-paths.ts";
export * from "./service-studio.ts";
export { EpisodeRepo } from "./actions.ts";
export { listVersions, loadVersion } from "./version-read.ts";
export { episodeSpendLimits, spendLimits } from "./cost-approval.ts";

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
  status: { status: RunStatus; stage?: Stage; cost?: true };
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
  look?: unknown;
  motionBrief?: unknown;
  /** "Önemli anlar"da hareketli çekimlerin payı (0–1); verilmezse `KEY_MOMENTS_RATIO`. */
  aiClipRatio?: unknown;
  aspect?: unknown;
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
  /** Yazı tipi seçimi `{heading?, body?, captionLook?}`; yalnız katalog adları. */
  fontChoice?: unknown;
  sfx?: unknown;
  music?: unknown;
  short?: unknown;
  presenter?: unknown;
  bankCast?: unknown;
  cardCharacters?: unknown;
  /** Videoda sahne olacak hazır resimler: `{itemId, note?}[]`, en çok 6. */
  sceneImages?: unknown;
  lineStyle?: unknown;
  stylePack?: unknown;
  series?: unknown;
  videoPreset?: unknown;
  providerId?: unknown;
  fallbackProviderIds?: unknown;
  agentModels?: unknown;
  projectId?: unknown;
  footage?: { uploads?: unknown; sec?: unknown; narration?: unknown; transcribe?: unknown; texts?: unknown };
  youtube?: { url?: unknown; count?: unknown; minSec?: unknown; maxSec?: unknown; transcribe?: unknown; rights?: unknown };
  motion?: { uploads?: unknown; sec?: unknown; vertical?: unknown; colors?: unknown; narration?: unknown };
  /** Hazır diyalog `{speakers, scenes|lines, elements?}` (`readDialogue`); yalnız çizgi videoda. */
  dialogue?: unknown;
  /** Seri kaydı: kadro, ses ve ayarlar ondan kopyalanır (yalnız diyaloglu bölüm). */
  seriesId?: unknown;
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

/** İstekteki hareketli çekim payı; verilmezse varsayılan oran, sayı değilse ya da 0–1 dışındaysa hata. */
function readClipRatio(raw: unknown): number {
  if (raw === undefined) return KEY_MOMENTS_RATIO;
  if (typeof raw !== "number" || !(raw > 0 && raw <= 1)) throw new LocalizedError(msg("api.video.clipRatio"));
  return raw;
}

const num = (v: unknown) => (v === undefined || v === null || v === "" ? undefined : Number(v));

function markStartFailure(error: unknown): Error {
  const err = error instanceof Error ? error : new Error(String(error));
  return Object.assign(err, { ysHttpStatus: 500 });
}

async function persistAndStartEpisode(
  deps: Pick<CreateEpisodeDeps, "store" | "repo" | "startJob">,
  state: EpisodeState,
  options: {
    projectId?: string;
    preset?: VideoPresetId;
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
  let workId: string | undefined;
  try {
    projectId ??= (await getInboxProject(deps.store)).id;
    const work = await projects.createWork(projectId, "video", {
      episodeId: state.id,
      ...(options.preset ? { preset: options.preset, characterIds: options.characterIds! } : {}),
      ...(options.stylePack ? { stylePack: options.stylePack } : {}),
      ...(options.lineStyle ? { lineStyle: options.lineStyle } : {}),
      ...(options.providerId ? { providerId: options.providerId } : {}),
      ...(options.agentModels ? { agentModels: options.agentModels } : {}),
      projectCreatedForEpisode: false,
    });
    workId = work.id;
    await deps.repo.save(state);
    const job = options.startRun === false ? undefined : await deps.startJob(state.id, label, args);
    return { id: state.id, workId, projectId, ...(job !== undefined ? { job } : {}) };
  } catch (error) {
    await Promise.allSettled([
      deleteEpisode(deps.store, state.id),
      ...(projectId && workId ? [projects.deleteWork(projectId, workId)] : []),
    ]);
    throw markStartFailure(error);
  }
}

/** "Olmazsa denenecek" listesi: boş olmayan, yinelenmeyen en çok 8 servis kimliği. */
const idList = (raw: unknown): string[] =>
  Array.isArray(raw) ? [...new Set(raw.filter((id): id is string => typeof id === "string" && Boolean(id)))].slice(0, 8) : [];

/** Harcama sınırı isteğe bağlıdır: boş bırakılırsa tanımsız; yazılmışsa pozitif olmalıdır. */
function optionalBudget(raw: unknown): number | undefined {
  if (raw === undefined || raw === null || raw === "") return undefined;
  const budget = Number(raw);
  if (!Number.isFinite(budget) || budget <= 0) throw new LocalizedError(msg("api.budget"));
  return budget;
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
  const budget = optionalBudget(body.budgetUsd);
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
    ...(budget !== undefined ? { budgetUsd: budget } : {}),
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
  const budget = optionalBudget(body.budgetUsd);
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
    ...(budget !== undefined ? { budgetUsd: budget } : {}),
    voiceId: typeof body.voiceId === "string" && body.voiceId ? body.voiceId : undefined,
    autoApprove: false,
    captions: body.captions !== false,
    sfx: body.sfx !== false,
    music: body.music !== false,
    fontChoice: readFontChoice(body.fontChoice),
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
  const budget = optionalBudget(body.budgetUsd);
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
    ...(budget !== undefined ? { budgetUsd: budget } : {}),
    voiceId: typeof body.voiceId === "string" && body.voiceId ? body.voiceId : undefined,
    autoApprove: false,
    captions: body.captions !== false,
    sfx: body.sfx !== false,
    music: body.music !== false,
    fontChoice: readFontChoice(body.fontChoice),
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
  // Projesiz kimliği "proje verilmedi" demektir; sistem projesi kayıt sırasında açılır.
  if (!projectId || projectId === INBOX_PROJECT_ID) return undefined;
  const project = await new ProjectRepo(store).get(projectId);
  if (!project || project.deletedAt) throw new LocalizedError(msg("err.work.projectMissing", { id: projectId }));
  return projectId;
}

/** Konudan üretilen normal bölümü doğrular, kaydeder ve istenirse senaryo aşamasını başlatır. */
type VideoAspect = NonNullable<VideoProjectDefaults["aspect"]>;

function readAspect(raw: unknown): VideoAspect | undefined {
  if (raw === undefined) return undefined;
  if (raw !== "16:9" && raw !== "9:16" && raw !== "1:1") throw new LocalizedError(msg("api.video.aspect"));
  return raw;
}

const frameSize = (aspect: VideoAspect) => ({ width: aspect === "16:9" ? 1920 : 1080, height: aspect === "9:16" ? 1920 : 1080 });

/**
 * İstekte yazmayan ayarların kaynağı (plan §7.14): seri > proje > uygulama varsayılanı. Seri yalnız projenin de değer
 * verdiği alanlarda öne geçer; proje varsayılanı yoksa videonun girdisi bugünkü gibi kalır.
 */
async function inheritedDefaults(deps: Pick<CreateEpisodeDeps, "store" | "repo">, projectId: string | undefined, rawSeries: unknown) {
  const project = projectDefaults(projectId ? await new ProjectRepo(deps.store).get(projectId) : undefined);
  const name = typeof rawSeries === "string" ? cleanSeries(rawSeries) : undefined;
  const series = name && projectId ? summarizeSeries((await deps.repo.summaries()).episodes).find((s) => sameSeries(s.name, name))?.defaults : undefined;
  if (!series) return { ...project, motionMode: undefined };
  return {
    lang: project.lang && series.lang,
    voiceId: project.voiceId && (series.voiceId ?? project.voiceId),
    aspect: project.aspect && series.aspect,
    look: project.look && series.look,
    motionMode: project.look && series.motionMode,
    stylePack: project.stylePack && (stylePackOf(series.stylePack)?.id ?? (series.customStyleId ? STYLE_CUSTOM : project.stylePack)),
    customStyleId: project.stylePack ? (series.customStyleId ?? (stylePackOf(series.stylePack) ? undefined : project.customStyleId)) : undefined,
  };
}

/** Diyaloglu video çizgi videodur ve oyuncuları konuşanlardır: isteğin buna uymayan alanları reddedilir. */
function dialogueBody(body: CreateEpisodeBody, dialogue: DialogueInput): CreateEpisodeBody {
  const set = (v: unknown) => v !== undefined && v !== null && v !== "";
  const cards = Array.isArray(body.cardCharacters) && body.cardCharacters.length > 0;
  if ((set(body.motionMode) && body.motionMode !== "vector") || (set(body.look) && body.look !== "drawing") || cards) {
    throw new LocalizedError(msg("err.dialogue.vectorOnly"));
  }
  if (set(body.presenter)) throw new LocalizedError(msg("err.dialogue.invalid", { what: "presenter" }));
  const speakers = dialogue.speakers.flatMap((s) => (s.characterId ? [s.characterId] : []));
  const extra = Array.isArray(body.bankCast) ? body.bankCast : [];
  return { ...body, motionMode: "vector", look: "drawing", bankCast: [...new Set([...speakers, ...extra])] };
}

export async function createNormalEpisode(
  deps: CreateEpisodeDeps,
  body: CreateEpisodeBody,
  /** `autoApprove` yalnız CLI verir (kapıda beklemeyen koşu). */
  options: { startRun?: boolean; maxBudgetUsd?: number; autoApprove?: boolean } = {},
): Promise<CreateEpisodeResult> {
  const projectId = await resolveProjectId(deps.store, body.projectId);
  let series: SeriesRecord | undefined;
  if (body.seriesId !== undefined) {
    series = await loadSeries(deps.store, typeof body.seriesId === "string" ? body.seriesId : "");
    body = fillFromSeries(body, series);
  }
  // Seri kaydından açılan bölümün ayarı kayıttan gelir; adaş eski serinin son bölümünden devralınmaz.
  const defaults = await inheritedDefaults(deps, projectId, series ? undefined : body.series);
  const lang = typeof body.lang === "string" && /^[a-z]{2,3}(-[A-Z]{2})?$/.test(body.lang) ? body.lang : defaults.lang ?? "tr";
  let dialogue: Awaited<ReturnType<typeof readDialogue>> | undefined;
  if (body.dialogue !== undefined) {
    dialogue = await readDialogue(body.dialogue, { store: deps.store, lang, providers: typeof deps.providers === "function" ? deps.providers() : deps.providers });
    body = dialogueBody(body, dialogue);
  }
  const askedLook = VideoLook.optional().safeParse(body.look);
  if (!askedLook.success) throw new LocalizedError(msg("api.video.look"));
  const preset = body.videoPreset === undefined ? undefined : videoPresetOf(body.videoPreset);
  if (body.videoPreset !== undefined && !preset) throw new LocalizedError(msg("api.video.preset"));
  const providerId = typeof body.providerId === "string" && body.providerId ? body.providerId : undefined;
  const fallbackProviderIds = idList(body.fallbackProviderIds);
  if (providerId || fallbackProviderIds.length) {
    const available = typeof deps.providers === "function" ? deps.providers() : deps.providers;
    for (const id of [...(providerId ? [providerId] : []), ...fallbackProviderIds]) {
      // Servis yalnız hazır video şablonuyla seçilir.
      if (!preset || !available.some((provider) => provider.id === id && provider.capabilities.includes("i2v"))) {
        throw new LocalizedError(msg("api.provider.unavailable", { provider: id }));
      }
    }
  }
  const parsedAgentModels = AgentModelOverrides.safeParse(body.agentModels ?? {});
  if (!parsedAgentModels.success) {
    throw new LocalizedError(msg("api.agentModel.invalid", { agent: String(parsedAgentModels.error.issues[0]?.path[0] ?? "?") }));
  }
  const agentModels = Object.keys(parsedAgentModels.data).length ? parsedAgentModels.data : undefined;
  const presetSettings = preset ? VIDEO_PRESETS[preset] : undefined;
  const aspect = readAspect(body.aspect ?? (body.vertical !== undefined ? (body.vertical ? "9:16" : "16:9") : presetSettings?.aspectRatio)) ?? defaults.aspect ?? "16:9";
  const captions = body.captions !== undefined ? body.captions !== false : presetSettings?.captions ?? true;
  const short = body.short !== undefined ? body.short !== false : presetSettings?.short ?? true;
  if (typeof body.topic !== "string" || !body.topic.trim()) throw new LocalizedError(msg("api.topic"));
  // Diyaloğun süresi metninden gelir: `minutes` okunmaz.
  const minutes = dialogue ? 1 : Number(body.minutes ?? 3);
  const budget = optionalBudget(body.budgetUsd);
  if (!Number.isFinite(minutes) || minutes < 0.5 || minutes > 30) throw new LocalizedError(msg("api.minutes"));
  enforceMaxBudget(budget, options.maxBudgetUsd);
  const explicitMode = NORMAL_MODES.find((m) => m === body.motionMode);
  // Kendi stili kütüphanedeki çizgi karakterlerle kullanılamaz: istekte onlar varsa projenin kendi stili devralınmaz.
  const banked = Boolean(body.presenter) || (Array.isArray(body.bankCast) && body.bankCast.length > 0);
  const inheritsOwn = body.stylePack === undefined && !banked;
  const stylePack = body.stylePack ?? (banked && defaults.customStyleId ? undefined : defaults.stylePack);
  const customStyleId = body.customStyleId ?? (inheritsOwn ? defaults.customStyleId : undefined);
  const selectedStyle = customStyleId || stylePack === STYLE_CUSTOM ? STYLE_CUSTOM
    : stylePackOf(typeof stylePack === "string" ? stylePack : undefined)?.id ?? STYLE_AUTO;
  // İstekte açıkça seçilen, gerçekçi olmayan paket: istenen görünümle çelişirse hata, yalnız projeden gelen görünümü ise geçersiz kılar.
  const flatPick = body.stylePack !== undefined && clashesWithRealistic(selectedStyle);
  if (flatPick && askedLook.data === "realistic") throw new LocalizedError(msg("api.video.lookStyle"));
  const look = askedLook.data ?? (flatPick && defaults.look === "realistic" ? "animation" : defaults.look);
  const mode = explicitMode ?? (look && look === defaults.look && !askedLook.data ? defaults.motionMode : undefined);
  const lookInput = look ? inputForLook(look, { motionMode: mode, stylePack: selectedStyle, qa: body.qa !== false }) : undefined;
  const motionMode = lookInput?.motionMode ?? explicitMode ?? "animated";
  const motionBrief = readMotionBrief(body.motionBrief, motionMode !== "vector");
  if (customStyleId !== undefined) {
    if (typeof customStyleId !== "string" || !await loadCustomStyle(deps.store, customStyleId)) {
      throw new LocalizedError(msg("api.style.missing"));
    }
    if (body.presenter || (Array.isArray(body.bankCast) && body.bankCast.length)) {
      throw new LocalizedError(msg("api.style.bank"));
    }
  }
  const cardCharacters = Array.isArray(body.cardCharacters)
    ? [...new Set(body.cardCharacters.filter((id): id is string => typeof id === "string" && Boolean(id)))]
    : [];
  if (cardCharacters.length) {
    if (motionMode === "vector") throw new LocalizedError(msg("api.cards.vector"));
    if (cardCharacters.length > 4) throw new LocalizedError(msg("api.cards.max"));
    // Kart hazır değilse bölüm hiç açılmaz (kare aşamasında para harcandıktan sonra değil, şimdi bilinsin).
    for (const id of cardCharacters) await loadCardCharacter(deps.store, id);
  }
  const sceneImages = await readSceneImages(deps.store, body.sceneImages, true);
  let input: EpisodeInput = {
    topic: body.topic.trim(),
    lang,
    targetSec: dialogue ? dialogueSeconds(dialogue) : Math.round(minutes * 60),
    ...(dialogue ? { dialogue } : {}),
    ...(series ? { seriesSetup: { id: series.id, version: series.version, ...(series.setting ? { setting: series.setting } : {}) } } : {}),
    tier: BudgetTier.catch("standard").parse(body.tier),
    motionMode,
    aiClipRatio: readClipRatio(body.aiClipRatio),
    ...(lookInput ? { look: lookInput.look } : {}),
    ...(motionBrief ? { motionBrief } : {}),
    ...(budget !== undefined ? { budgetUsd: budget } : {}),
    ...(providerId ? { providerId } : {}),
    ...(fallbackProviderIds.length ? { fallbackProviderIds } : {}),
    ...(agentModels ? { agentModels } : {}),
    // Diyalogda ses konuşan başınadır.
    voiceId: dialogue ? undefined : typeof body.voiceId === "string" ? body.voiceId || undefined : defaults.voiceId || undefined,
    customStyleId: typeof customStyleId === "string" ? customStyleId : undefined,
    styleHint: typeof body.styleHint === "string" ? body.styleHint.trim().slice(0, 300) || undefined : undefined,
    autoApprove: options.autoApprove === true,
    qa: lookInput?.qa ?? body.qa !== false,
    realism: body.realism !== false,
    sideViews: body.sideViews === true,
    ...(body.world === true && motionMode === "vector" ? { world: true } : {}),
    reverseViews: body.reverseViews !== false,
    setDressing: body.setDressing !== false,
    captions,
    fontChoice: readFontChoice(body.fontChoice),
    sfx: body.sfx !== false,
    music: body.music !== false,
    short,
    lineStyle: body.lineStyle ? LineStyle.optional().catch(undefined).parse(body.lineStyle) : undefined,
    series: typeof body.series === "string" ? cleanSeries(body.series) : undefined,
    stylePack: lookInput?.stylePack ?? selectedStyle,
    ...frameSize(aspect),
    fps: 30,
    presenter: typeof body.presenter === "string" && body.presenter ? body.presenter : undefined,
    ...(cardCharacters.length ? { cardCharacters } : {}),
    ...(sceneImages ? { sceneImages } : {}),
    bankCast: Array.isArray(body.bankCast) ? body.bankCast.filter((id): id is string => typeof id === "string" && Boolean(id)).slice(0, 5) : undefined,
  };
  input = await withBankChoice(deps.store, input);
  const state = createNewEpisodeState(input);
  return persistAndStartEpisode(
    deps,
    state,
    {
      projectId,
      ...(preset ? { preset, characterIds: [...(input.presenter ? [input.presenter] : []), ...(input.bankCast ?? [])] } : {}),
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
  if (body.dialogue !== undefined && (body.footage !== undefined || body.youtube !== undefined || body.motion !== undefined)) {
    throw new LocalizedError(msg("err.dialogue.invalid", { what: "dialogue" }));
  }
  if (body.seriesId !== undefined && body.dialogue === undefined) throw new LocalizedError(msg("err.series.needsDialogue"));
  // Hareket notu ve sahne resimleri yalnız konudan yazılan videoda çekim planına gider.
  if (body.footage || body.youtube || body.motion) {
    readMotionBrief(body.motionBrief, false);
    await readSceneImages(deps.store, body.sceneImages, false);
  }
  if (body.footage !== undefined) return createFootageEpisode(deps, body, { ...options, projectId });
  if (body.youtube !== undefined) return createYoutubeEpisode(deps, body, { ...options, projectId });
  if (body.motion !== undefined) return createMotionEpisode(deps, body, { ...options, projectId });
  return createNormalEpisode(deps, body, options);
}

async function runMakeYoutubeShorts(
  deps: Pick<EpisodeActionDeps, "store" | "startJob" | "isBusy">,
  id: string,
  params: { candidates: unknown; review?: boolean; music?: boolean; request?: unknown; startRun?: boolean },
): Promise<{ ok: true; ids: string[]; review: boolean; jobs: unknown[] }> {
  const picks = Array.isArray(params.candidates)
    ? params.candidates.filter((c): c is string => typeof c === "string" && /^c\d{1,2}$/.test(c)).slice(0, 12)
    : [];
  if (!picks.length) throw new LocalizedError(msg("api.youtube.candidates"));
  const review = params.review === true;
  const request = typeof params.request === "string" && /^[A-Za-z0-9-]{8,64}$/.test(params.request) ? params.request : undefined;
  const created = await createYoutubeShorts(deps.store, id, picks, { review, music: params.music, request });
  const jobs: unknown[] = [];
  if (!review && params.startRun !== false) {
    for (const s of created) {
      // Aynı gönderimin tekrarında yalnız hiç başlamamış olanlar başlar (başlayıp düşen Short kendi sayfasından sürer).
      if (s.stats || (await deps.isBusy(s.id, s, runStatusOf(s).status))) continue;
      jobs.push(await deps.startJob(s.id, "job.produce", ["episode", "run", s.id]));
    }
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
import { seenCost } from "./cost-approval.ts";
import { discardChange } from "./draft.ts";
import { checkVoiceSwitch, restoreVersion, setVersionPinned } from "./version-read.ts";

export interface EstimateRequestBody {
  kind?: string;
  lang?: string;
  minutes?: number;
  tier?: string;
  quality?: string;
  motionMode?: MotionMode;
  look?: unknown;
  motionBrief?: unknown;
  aiClipRatio?: unknown;
  voiceId?: string;
  budgetUsd?: number;
  aspect?: unknown;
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
  fallbackProviderIds?: unknown;
  agentModels?: unknown;
  /** Karakter işi: seçilen kutular ve hazır ana resim (yoksa on bir görsel sayılır). */
  slots?: unknown;
  mainItemId?: unknown;
  /** Onaylı fotoğraf görünümü: karakterin çizimi ana resme referans gider. */
  drawingRef?: unknown;
}

/** Görsel üreten işlerin (fotoğraf, karakter, oyun görseli, 3D) tahmini. Fiyat bilinmiyorsa tutar `null`dır, sıfır değil. */
export interface PhotoEstimateResult {
  capability: "i2i_multiref" | "t2i" | null;
  count: number;
  providerId: string | null;
  unitUsd: number | null;
  totalUsd: number | null;
  priceKnown: boolean;
  /** Denenebilecek adaylardan fiyatını bildirmeyenler: harcama sınırı bunları durdurmaz. */
  unknownProviders: string[];
  reason?: Text;
  providers: { id: string; unitUsd: number | null }[];
  agentModels: AgentModelSelection;
  /** Karakter tahmininde seçilen servisin ücret türü ve bu bilgisayarda olup olmadığı: onay panelinin tutar cümlesi. */
  billing?: Billing;
  local?: boolean;
  /** Referans görsel alan servis yok: fotoğraf görünümü karakterin çizimi gönderilmeden üretilir. */
  drawingUnused?: boolean;
  /** İşin göndereceği referans sayısını seçilen model (ya da hiçbir servis) almıyor. */
  tooManyRefs?: { needed: number; max?: number };
}

const strings = (raw: unknown): string[] => (Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string" && x.trim().length > 0) : []);

/** Seçili karakterlerin kartında gönderilebilecek yön görünümü sayısı: tek karakterli iş hepsini gönderir. */
export async function characterViewCounts(store: AssetStore, body: EstimateRequestBody): Promise<Record<string, number>> {
  if (body.kind !== "photo" && body.kind !== "game-asset") return {};
  const characters = new CharacterRepository(store);
  const counts: Record<string, number> = {};
  for (const id of new Set([...strings(body.characterIds), ...strings([body.characterId])])) {
    const card = await characters.getIdentityCard(id).catch(() => null);
    if (card) counts[id] = directionRefs(card).length;
  }
  return counts;
}

/** Aynı ücret ve yetenekteki çizimler: sayı ve her çağrıda giden referans sayısı. */
interface ImagePart { count: number; refCount: number; main?: true }

/** Görsel işlerinin adet, yetenek ve politikası: üretim kodunun gönderdiği isteklerle aynı. */
function imageWorkShape(body: EstimateRequestBody, views: Record<string, number>): { parts: ImagePart[]; tier: BudgetTier; quality: "draft" | "standard" | "hero" } {
  const tier = BudgetTier.catch("economy").parse(body.tier);
  const charIds = [...new Set([...strings(body.characterIds), ...strings([body.characterId])])];
  const references = strings(body.referenceItemIds).length;
  // Tek karakterde (başka referans yokken) kartın bütün yönleri, çoklu seçimde yalnız ön görünümler gider.
  const cardRefs = charIds.length === 1 && !references ? views[charIds[0]!] || 1 : charIds.length;
  if (body.kind === "character") {
    const slots = Array.isArray(body.slots) ? strings(body.slots) : undefined;
    const mainItemId = typeof body.mainItemId === "string" && body.mainItemId ? body.mainItemId : undefined;
    const total = characterDrawCount({ ...(slots ? { slots } : {}), ...(mainItemId ? { mainItemId } : {}) });
    if (!slots || mainItemId) return { parts: [{ count: total, refCount: 1 }], tier, quality: "standard" };
    // Ana resim adayları fotoğraf ve çizim yoksa tariften çizilir (yazıdan resme); öteki görünümler seçilen resimden.
    const main: ImagePart = { count: Math.min(total, MAIN_CANDIDATES), refCount: body.drawingRef || references ? 1 : 0, main: true };
    const rest = total - main.count;
    return { parts: rest ? [main, { count: rest, refCount: 1 }] : [main], tier, quality: "standard" };
  }
  if (body.kind === "game-asset") {
    return { parts: [{ count: Math.max(1, Math.min(64, Math.trunc(Number(body.count)) || 1)), refCount: cardRefs }], tier: "economy", quality: "standard" };
  }
  const mode = body.mode === "variations" || body.mode === "batch" ? body.mode : "single";
  const count = mode === "batch" ? Math.max(1, strings(body.batchPrompts).length) : mode === "variations" ? Math.max(1, Math.min(8, Number(body.count) || 1)) : 1;
  const quality = body.quality === "hero" || body.quality === "draft" || body.quality === "standard" ? body.quality : "standard";
  return { parts: [{ count, refCount: cardRefs + references }], tier, quality };
}

function estimateImageWork(body: EstimateRequestBody, ctx: EstimateContext, agentModels: AgentModelSelection): PhotoEstimateResult {
  const { parts, tier, quality } = imageWorkShape(body, ctx.characterViews ?? {});
  const aspectRatio: AspectRatio | undefined = body.aspectRatio === "16:9" || body.aspectRatio === "9:16" || body.aspectRatio === "1:1" ? body.aspectRatio : undefined;
  const providerId = typeof body.providerId === "string" && body.providerId ? body.providerId : undefined;
  const ask = (refs: number, pinned: string | undefined) => quoteRequest(
    ctx,
    {
      capability: refs > 0 ? "i2i_multiref" : "t2i",
      quality,
      prompt: "",
      aspectRatio,
      ...(pinned ? { providerId: pinned } : {}),
      ...(refs > 0 ? { refs: Array.from({ length: refs }, () => ({ role: "character" as const, bytes: new Uint8Array(), mimeType: "image/png" })) } : {}),
    },
    { tier, useLocal: true, ...(pinned ? { allow: [pinned] } : {}) },
    idList(body.fallbackProviderIds),
  );
  // Karakter işi elle seçilen model yeteneği taşımıyorsa otomatik seçime iner; çizim referansı hiçbir serviste yoksa
  // çizimsiz üretir. Tahmin de aynı sırayı izler: gösterilen servis gerçekten çağrılacak olandır.
  const route = (refs: number) => {
    const quote = ask(refs, providerId);
    return body.kind === "character" && !quote.top && providerId ? ask(refs, undefined) : quote;
  };
  const drawingRef = body.kind === "character" && Boolean(body.drawingRef) && !body.mainItemId;
  let drawingUnused = false;
  const quoted = parts.map((part) => {
    const quote = route(part.refCount);
    if (quote.top || !drawingRef || !part.main || strings(body.referenceItemIds).length) return { ...part, quote };
    drawingUnused = true;
    return { ...part, refCount: 0, quote: route(0) };
  });
  const first = quoted[0]!;
  const tops = quoted.map((part) => part.quote.top);
  const top = tops.every(Boolean) ? tops[0] : undefined;
  // Fiyatı bilinmeyen kısım toplamdan düşülür; bilinen kısım yoksa tutar yazılmaz.
  const priced = top ? quoted.filter((part) => priceKnown(part.quote.top!.adapter.price)) : [];
  const known = !top || priced.length === quoted.length;
  const units = new Set(quoted.map((part) => part.quote.top?.estimateMicros));
  const total = priced.reduce((sum, part) => sum + part.quote.top!.estimateMicros * part.count, 0);
  const reason = quoted.find((part) => part.quote.reason)?.quote.reason;
  // Seçilen model (ya da hiçbir servis) bu kadar referansı birlikte almıyorsa iş başlamadan söylenir.
  const short = body.kind !== "character" && !top && first.refCount > 1 && route(1).top;
  const max = ctx.providers.find((adapter) => adapter.id === providerId)?.limits.maxRefs;
  return {
    capability: first.refCount > 0 ? "i2i_multiref" : "t2i",
    ...(drawingUnused ? { drawingUnused: true } : {}),
    ...(short ? { tooManyRefs: { needed: first.refCount, ...(max !== undefined ? { max } : {}) } } : {}),
    count: parts.reduce((sum, part) => sum + part.count, 0),
    providerId: top ? [...new Set(tops.map((entry) => entry!.adapter.id))].join(", ") : null,
    unitUsd: top && known && units.size === 1 ? top.estimateMicros / 1_000_000 : null,
    totalUsd: top && (known || priced.length) ? total / 1_000_000 : null,
    priceKnown: known,
    unknownProviders: [...new Set(quoted.flatMap((part) => part.quote.unknownProviders))],
    ...(reason ? { reason } : {}),
    ...(body.kind === "character" && top ? { billing: billingOfAdapter(top.adapter), local: top.adapter.local } : {}),
    providers: first.quote.ranked.map(({ adapter, estimateMicros }) => ({ id: adapter.id, unitUsd: priceKnown(adapter.price) ? estimateMicros / 1_000_000 : null })),
    agentModels,
  };
}

/** Ücretsiz maliyet ve süre tahmini (bölüm veya görsel üreten iş). */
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
  if (body.kind === "photo" || body.kind === "character" || body.kind === "game-asset") return estimateImageWork(body, ctx, agentModels.data);
  // 3D model yalnız ajan çağrısı ve yerel kod kullanır: ücretli medya yoktur.
  if (body.kind === "model3d") {
    return { capability: null, count: 0, providerId: null, unitUsd: 0, totalUsd: 0, priceKnown: true, unknownProviders: [], providers: [], agentModels: agentModels.data };
  }
  const fallbackProviderIds = idList(body.fallbackProviderIds);
  const look = VideoLook.optional().safeParse(body.look);
  if (!look.success) throw new LocalizedError(msg("api.video.look"));
  // Cevap her hareket seçiminin tutarını birlikte taşır; not, çizgide yok sayılır.
  const motionBrief = readMotionBrief(body.motionBrief, true);
  const size = frameSize(readAspect(body.aspect) ?? (body.vertical ? "9:16" : "16:9"));
  const state = createNewEpisodeState({
    topic: "tahmin",
    lang: body.lang || "tr",
    targetSec: Math.round((body.minutes || 3) * 60),
    tier: BudgetTier.catch("standard").parse(body.tier),
    motionMode: body.motionMode ?? "animated",
    aiClipRatio: readClipRatio(body.aiClipRatio),
    ...(motionBrief ? { motionBrief } : {}),
    ...(body.budgetUsd ? { budgetUsd: body.budgetUsd } : {}),
    ...(typeof body.providerId === "string" && body.providerId ? { providerId: body.providerId } : {}),
    ...(fallbackProviderIds.length ? { fallbackProviderIds } : {}),
    voiceId: body.voiceId || undefined,
    qa: look.data === "realistic" || body.qa !== false,
    sideViews: body.sideViews === true,
    reverseViews: body.reverseViews !== false,
    setDressing: body.setDressing !== false,
    ...size,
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
  /** Onay eylemlerinin geri gönderdiği "görülen içerik" özetleri. */
  gateDigests: Record<Gate, string>;
  costRevision: string;
  outputVersions: { main?: string; short?: string };
  hasAuditTimeline: boolean;
  state: Omit<EpisodeState, "timeline">;
  library: LibraryCharacter[];
  job: CliJobView | null;
  spentUsd: number;
  claudeUsd: number;
  estimates: Record<MotionMode, EpisodeEstimate>;
  actual: { byStage: CostGroup[]; byProvider: CostGroup[] };
  progress: Progress | null;
  status: { status: RunStatus; stage?: Stage; cost?: true };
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
  // Silinmiş Short'un adayı yeniden seçilebilsin (eski kopuk bağlar dahil); kayıt burada değiştirilmez.
  if (studioState.youtube?.shorts) studioState.youtube = { ...studioState.youtube, shorts: await liveShorts(deps.store, studioState.youtube.shorts) };
  return {
    sourceRevision: episodeRevision(state),
    gateDigests: gateDigests(state),
    costRevision: costSnapshot.revision,
    outputVersions: {
      main: state.render ? exportIdentity(state.render) : undefined,
      short: state.short ? exportIdentity(state.short) : undefined,
    },
    hasAuditTimeline: Boolean(state.timeline),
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
    // Otomatik proje yalnız bu videoyla açıldıysa, hâlâ otomatikse (kullanıcı normal projeye çevirmediyse), başka işi
    // kalmadıysa ve galeride çıktısı ya da elle eklenmiş bir bağı yoksa silinir; yoksa başka üretimler de giderdi.
    if (
      linked.some((work) => work.input.projectCreatedForEpisode === true) &&
      project.kind !== "standard" &&
      isListedProject(project) &&
      (await projects.listWorks(project.id)).length === 0 &&
      (await listGallery(store, { sourceProjectId: project.id })).length === 0 &&
      (await readMembers(store, project.id)).added.length === 0
    ) {
      // Boş proje doğrudan kaldırılır: proje silme yolu buradan yeniden çağrılmaz (bağ kilidi onda).
      await removeEmptyProject(store, project.id);
    }
  }
}

export interface DeleteEpisodeDeps {
  store: AssetStore;
  repo: EpisodeRepo;
  workDirOf: (id: string) => string;
  forgetJob: (id: string) => void;
  isBusy: (id: string, state: { heartbeatAt?: string }, fileStatus: string) => Promise<boolean>;
  checkDeleteStatus?: (status: string) => void;
}

/** Bölümün kilidini alır; çalışan iş varsa `api.busy`. Dönen `remove` render klasörünü, bölümü ve bağlı işleri siler. */
async function claimEpisodeForDelete(deps: DeleteEpisodeDeps, id: string): Promise<EpisodeClaim> {
  const state = await deps.repo.load(id);
  const busy = () => Object.assign(new LocalizedError(msg("api.busy")), { ysHttpStatus: 409 });
  const fileStatus = runStatusOf(state).status;
  if (await deps.isBusy(id, state, fileStatus)) throw busy();
  // Silme boyunca bölüm kilidi tutulur: araya giren bir çalıştırma yarım silinmiş bölüme yazmasın.
  let release: (() => Promise<void>) | undefined;
  try {
    release = await acquireLock(deps.store, id);
  } catch (e) {
    const key = isLocalizedError(e) ? e.text.key : undefined;
    if (key === "err.lock.busy" || key === "err.lock.contended") throw busy();
    if (key !== "err.lock.invalid") throw e;
    // Bozuk kilit dosyası tek başına silmeyi engellemez; ama bölüm son 15 dakikada canlılık gösterdiyse çalışıyor olabilir.
    if (fileStatus === "running") throw busy();
  }
  const unlock = async () => { await release?.().catch(() => undefined); };
  try {
    const current = await deps.repo.load(id);
    deps.checkDeleteStatus?.(current.stoppedAt ? "draft" : runStatusOf(current).status);
  } catch (e) { await unlock(); throw e; }
  return {
    release: unlock,
    remove: async () => {
      deps.forgetJob(id);
      try {
        await rm(deps.workDirOf(id), { recursive: true, force: true });
        await deleteEpisode(deps.store, id, release);
      } catch (e) {
        await unlock();
        throw e;
      }
      await deleteVideoWorksForEpisode(deps.store, id);
    },
  };
}

const isMissingEpisode = (e: unknown): boolean => isLocalizedError(e) && e.text.key === "err.episode.notFound";

/** Bölümü, render klasörünü ve bağlı video işlerini temizler; çalışan iş varsa reddeder. */
export async function deleteEpisodeById(deps: DeleteEpisodeDeps, id: string): Promise<void> {
  assertValidEpisodeId(id);
  let claim: EpisodeClaim;
  try {
    claim = await claimEpisodeForDelete(deps, id);
  } catch (e) {
    // Yalnız "bölüm yok" bölümün zaten silindiği anlamına gelir; başka okuma hataları (bozuk dosya, G/Ç) iş kaydına ve projeye dokunmaz.
    if (isMissingEpisode(e)) {
      await deleteVideoWorksForEpisode(deps.store, id).catch(() => undefined);
      Object.assign(e as object, { ysHttpStatus: 404 });
    }
    throw e;
  }
  await claim.remove();
}

export interface DeleteWorkDeps extends DeleteEpisodeDeps {
  getJob: (id: string) => { status: string } | undefined;
}

/**
 * Bir iş kaydını siler. Video işinde bağlı bölüm de gider (`deleteEpisodeById`); diğer işlerde yalnız iş klasörü
 * silinir, galerideki çıktılar kalır. Çalışan iş (Studio işi ya da canlı kilit) silinmez: `api.busy`.
 * Kayıt yoksa `ysHttpStatus: 404` taşıyan hata fırlatır.
 */
export async function deleteWorkById(deps: DeleteWorkDeps, projectId: string, workId: string): Promise<void> {
  const projects = new ProjectRepo(deps.store);
  const work = await projects.getWork(projectId, workId);
  if (!work) throw Object.assign(new LocalizedError(msg("api.notFound")), { ysHttpStatus: 404 });
  if (deps.getJob(workId)?.status === "running") throw new LocalizedError(msg("api.busy"));
  // İş kilidi silme boyunca tutulur: araya giren bir çalıştırma yarım silinmiş işe yazmasın. Kilit dosyası okunamıyorsa
  // (bozuk kayıt) iş yine silinebilir; bozuk kilit silmenin önünde durmaz. Video işinin bölümü kendi çalışma denetimini yapar.
  const lockKey = `projects/${projectId}/works/${workId}/lock`;
  let release: () => Promise<void> = async () => undefined;
  try {
    release = await acquireLockForKey(deps.store, `${projectId}/${workId}`, lockKey);
  } catch (e) {
    const key = isLocalizedError(e) ? e.text.key : undefined;
    if (key === "err.lock.busy" || key === "err.lock.contended") throw new LocalizedError(msg("api.busy"));
    if (key !== "err.lock.invalid") throw e;
    // Bozuk kilit dosyası silmeyi tek başına engellemez, ama iş yakın zamanda canlılık gösterdiyse (aşama başlamış ve
    // son kalp atışı yeni) çalışıyor olabilir: silme geri alınamaz, bu yüzden reddedilir.
    const beat = work.heartbeatAt ? Date.parse(work.heartbeatAt) : NaN;
    if (work.activeStage && Number.isFinite(beat) && Date.now() - beat <= STALL_AFTER_MS) throw new LocalizedError(msg("api.busy"));
  }
  const stateKey = `projects/${projectId}/works/${workId}/state.json`;
  try {
    const current = await projects.getWork(projectId, workId);
    if (!current) throw Object.assign(new LocalizedError(msg("api.notFound")), { ysHttpStatus: 404 });
    if (deps.getJob(workId)?.status === "running") throw new LocalizedError(msg("api.busy"));
    const episodeId = current.kind === "video" && typeof current.input.episodeId === "string" ? current.input.episodeId : undefined;
    if (!episodeId) deps.checkDeleteStatus?.(current.stoppedAt ? "draft" : workStatus(current).status);
    if (episodeId) {
      try {
        await deleteEpisodeById(deps, episodeId);
      } catch (e) {
        // Bölüm zaten silinmişse yalnız iş kaydı kalmıştır; onu aşağıda temizleriz.
        if ((e as { ysHttpStatus?: unknown })?.ysHttpStatus !== 404) throw e;
      }
    }
    deps.forgetJob(workId);
    // Durum dosyası ve kilit en sona kalır: silme yarıda kesilirse iş listede görünür ve yeniden denenebilir.
    for (const key of await deps.store.list(`projects/${projectId}/works/${workId}/`)) {
      if (key !== stateKey && key !== lockKey) await deps.store.delete(key);
    }
    // Kayıt kilit hâlâ tutulurken silinir: bekleyen bir çalıştırma kilidi alınca kaydı yok bulur ve yeniden yazmaz.
    await projects.deleteWork(projectId, workId);
  } finally {
    await release().catch(() => undefined);
  }
  await deps.store.delete(lockKey);
}

export interface ProjectDeleteDeps extends DeleteWorkDeps {}

/** Silme penceresinin sayıları; çalışan iş ve bölümler Stüdyo işi, iş kilidi ve bölüm kilidinden okunur. */
export async function getProjectDeleteImpact(
  deps: Pick<DeleteWorkDeps, "store" | "repo" | "getJob">,
  id: string,
): Promise<ProjectDeleteImpact | null> {
  const projects = new ProjectRepo(deps.store);
  const works = (await Promise.all((await projects.list()).map((project) => projects.listWorks(project.id)))).flat();
  const running = new Set<string>();
  const locked = new Set<string>();
  await Promise.all(works.map(async (work) => {
    const episodeId = work.kind === "video" && typeof work.input.episodeId === "string" ? work.input.episodeId : undefined;
    // Okunamayan kilit yalnız aşaması açık işi "çalışıyor" saydırır.
    const open = () => Boolean(work.activeStage);
    if (deps.getJob(work.id)?.status === "running" || (episodeId && deps.getJob(episodeId)?.status === "running")) running.add(work.id);
    if (await liveLockForKey(deps.store, `${work.projectId}/${work.id}`, `projects/${work.projectId}/works/${work.id}/lock`).catch(open)) locked.add(work.id);
    if (episodeId && await liveLock(deps.store, episodeId).catch(open)) locked.add(work.id);
  }));
  const { episodes } = await deps.repo.summaries();
  return projectDeleteImpact(deps.store, id, { runningWorkIds: running, lockedWorkIds: locked, episodes });
}

/**
 * Stüdyo `DELETE /api/projects/[id]`, MCP `project_delete` ve `ys project delete` için ortak silme. Kip zorunludur;
 * eksikse hiçbir şey okunmadan reddedilir. Çalışan iş iki kipte de engeldir.
 */
export async function deleteProjectById(deps: ProjectDeleteDeps, id: string, mode: unknown): Promise<ProjectDeleteResult> {
  if (!isProjectDeleteMode(mode)) throw Object.assign(new LocalizedError(msg("err.project.deleteMode")), { ysHttpStatus: 400 });
  if ((await getProjectDeleteImpact(deps, id))?.hasRunningWork) throw Object.assign(new LocalizedError(msg("api.busy")), { ysHttpStatus: 409 });
  return deleteProject(deps.store, id, mode, {
    claimEpisode: async (episodeId) => {
      try {
        return await claimEpisodeForDelete(deps, episodeId);
      } catch (e) {
        if (!isMissingEpisode(e)) throw e;
        // Bölüm zaten silinmiş: geriye yalnız iş kaydı kalır, onu da proje silme kaldırır.
        return { remove: async () => undefined, release: async () => undefined };
      }
    },
  });
}

export type EpisodeAction =
  | { type: "generate-script" }
  | { type: "rewrite-script"; note?: unknown }
  | { type: "set-lang"; lang: unknown }
  | { type: "edit-narration"; sceneId: string; narration: string; fingerprint?: string; seen?: unknown }
  | { type: "undo-narration-edit"; editId: string; fingerprint: string }
  | { type: "approve-script"; seen?: unknown }
  | { type: "revoke-script" }
  | { type: "select"; entityId: string; index: number }
  | { type: "regenerate-concept" }
  | { type: "preview" }
  | { type: "motion-trial" }
  | { type: "set-motion"; motionMode: MotionMode; aiClipRatio?: number; motionBrief?: string }
  | { type: "set-shot-motion"; shotIds: string[]; moving: boolean }
  | { type: "approve-concept"; seen?: unknown }
  | { type: "approve-preview"; seen?: unknown }
  | { type: "accept-weak"; id: string }
  | { type: "revoice"; sceneId: string }
  | { type: "approve-cost"; usd?: unknown; question?: unknown }
  | { type: "change-voice"; voiceId: string }
  /** `speaker`: diyalogda sesi değişen konuşanın kimliği. */
  | { type: "set-voice"; providerId?: unknown; voiceId?: unknown; speaker?: unknown }
  /** Diyalogda bir repliğin metni, açıklaması ya da konuşanı. */
  | { type: "edit-line"; sceneId: unknown; lineId: unknown; text?: unknown; note?: unknown; speaker?: unknown; seen?: unknown; before?: unknown }
  /** Diyaloğun ekran öğeleri (onaydan önce, liste bütün olarak yazılır). */
  | { type: "set-elements"; elements: unknown; before?: unknown }
  | { type: "discard-change" }
  | { type: "use-voice"; version?: unknown }
  | { type: "restore-version"; version?: unknown }
  | { type: "pin-version"; version?: unknown }
  | { type: "unpin-version"; version?: unknown }
  | { type: "copy-voice"; providerId?: unknown; voiceId?: unknown; speaker?: unknown; projectId?: string }
  | { type: "redraw"; shotIds: string[]; note?: string }
  | { type: "replan"; shotIds: string[]; note: string }
  | { type: "resume"; providerId?: unknown; agentModels?: unknown }
  | { type: "audit-render"; target?: "main" | "short" }
  | { type: "audit-voice" }
  | { type: "compare-style" }
  | { type: "use-archive"; shotId: string; candidateId: string }
  | { type: "remove-archive"; shotId: string }
  | { type: "use-image"; shotId: string; itemId: string }
  | { type: "remove-image"; shotId: string }
  | { type: "accept-asset"; key: string }
  | { type: "reject-asset"; key: string; note?: string }
  | { type: "set-realism"; enabled: boolean }
  | { type: "set-captions"; enabled: boolean }
  | { type: "set-fonts"; fontChoice?: unknown }
  | { type: "set-sfx"; enabled: boolean }
  | { type: "set-world"; enabled: boolean }
  | { type: "set-music"; enabled: boolean }
  | { type: "set-short"; enabled: boolean }
  | { type: "reuse-character"; castId: string; key?: string; characterId?: string }
  | { type: "redraw-cast"; castId: string; note?: unknown }
  | { type: "add-cast"; kind: unknown; name?: unknown; description?: unknown; key?: unknown; characterId?: unknown }
  | { type: "set-series"; series?: string }
  | { type: "edit-footage"; plan: unknown }
  | { type: "remake-film"; note: unknown }
  | { type: "make-shorts"; candidates: unknown; review?: unknown; music?: unknown; request?: unknown }
  | { type: "cancel" };

export interface EpisodeActionDeps {
  store: AssetStore;
  repo: EpisodeRepo;
  isBusy: (id: string, state: { heartbeatAt?: string }, fileStatus: string) => Promise<boolean>;
  startJob: (episodeId: string, label: string, args: string[]) => Promise<unknown>;
  cancelJob: (episodeId: string) => void;
  /** Yalnız "başka servisle devam" seçimini doğrulamak için; verilmezse servis seçilemez. */
  providers?: readonly ProviderAdapter[] | (() => readonly ProviderAdapter[]);
}

/**
 * "Başka modelle dene": sürdürmeden önce işin kendi seçimini değiştirir. Yazı modeli rol bazında eklenir; servis
 * yalnız klip çizebilen bir servis olabilir (bölümde işe özel servisi klip aşaması okur).
 */
export async function applyModelChoice(
  deps: Pick<EpisodeActionDeps, "repo" | "providers">,
  id: string,
  choice: { providerId?: unknown; agentModels?: unknown },
): Promise<void> {
  const providerId = typeof choice.providerId === "string" && choice.providerId ? choice.providerId : undefined;
  const parsed = AgentModelOverrides.safeParse(choice.agentModels ?? {});
  if (!parsed.success) {
    throw new LocalizedError(msg("api.agentModel.invalid", { agent: String(parsed.error.issues[0]?.path[0] ?? "?") }));
  }
  const changesModels = Object.keys(parsed.data).length > 0;
  if (providerId) {
    const available = typeof deps.providers === "function" ? deps.providers() : deps.providers ?? [];
    if (!available.some((provider) => provider.id === providerId && provider.capabilities.includes("i2v"))) {
      throw new LocalizedError(msg("api.provider.unavailable", { provider: providerId }));
    }
  }
  if (!providerId && !changesModels) return;
  await deps.repo.update(id, (state) => {
    if (providerId) state.input.providerId = providerId;
    if (changesModels) state.input.agentModels = { ...state.input.agentModels, ...parsed.data };
  });
}

/** Kimlik kartlı karakteri kadroya atanacak biçimde okur; ön görünüşü olmayan kart reddedilir. */
async function castCard(store: AssetStore, characterId: string): Promise<CastCard> {
  const { id, name, description, distinctive, images } = await loadCardCharacter(store, characterId);
  const front = images[0]!;
  return { id, name, description, distinctive, front: { key: front.key, mimeType: front.mimeType } };
}

/** İstemciden gelen sürüm numarası; geçersizse "böyle bir sürüm yok". */
export function versionNumber(value: unknown): number {
  const n = typeof value === "string" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isInteger(n) || n < 1) throw new LocalizedError(msg("err.version.missing", { n: String(value) }));
  return n;
}

/** Stüdyo ve diğer istemcilerden gelen bölüm kararlarını ve iş başlatmalarını tek yerden yürütür. */
export async function dispatchEpisodeAction(
  deps: EpisodeActionDeps,
  id: string,
  action: EpisodeAction,
): Promise<{ ok: true; ids?: string[]; seen?: string }> {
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
      // Not durumda saklanır (CLI argümanında değil): iş düşse de "Devam et" aynı notla sürer.
      if (action.note !== undefined) await episodes.update(id, (s) => setScriptNote(s, action.note));
      await deps.startJob(id, "job.rewriteScript", ["episode", "rewrite-script", id]);
      break;
    case "set-lang": {
      let changed = false;
      await episodes.update(id, (s) => { changed = setLang(s, action.lang); });
      if (changed) await deps.startJob(id, "job.script", ["episode", "run", id, "--until", "script"]);
      break;
    }
    case "edit-narration": {
      const seen = await saveNarrationEdit({ id, store: deps.store, repo: episodes, sceneId: action.sceneId, narration: action.narration, fingerprint: action.fingerprint, seen: action.seen });
      return { ok: true, ...(seen ? { seen } : {}) };
    }
    case "edit-line": {
      let seen: string | undefined;
      await episodes.update(id, (s) => {
        // Kaydetmeden önce görülen senaryo güncelse yeni özet döner ("kaydet ve onayla" kendi düzeltmesine takılmaz).
        const matched = action.seen !== undefined && action.seen === gateDigests(s).script;
        editLine(s, action.sceneId, action.lineId, action);
        seen = matched ? gateDigests(s).script : undefined;
      });
      return { ok: true, ...(seen ? { seen } : {}) };
    }
    case "set-elements":
      await episodes.update(id, (s) => setElements(s, action.elements, action.before));
      break;
    case "undo-narration-edit":
      await undoNarrationEdit({ id, store: deps.store, repo: episodes, editId: action.editId, fingerprint: action.fingerprint });
      break;
    case "approve-script": {
      const state = await episodes.update(id, (s) => approve(s, "script", action.seen));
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
      await deps.startJob(id, "job.regenerate", ["episode", "run", id, "--only", "concept", ...(await retryUnknownArgs(deps.store, id))]);
      break;
    case "preview":
      await deps.startJob(id, "job.preview", ["episode", "preview", id, ...(await retryUnknownArgs(deps.store, id))]);
      break;
    case "motion-trial":
      await deps.startJob(id, "job.preview", ["episode", "preview", id, "--trial", ...(await retryUnknownArgs(deps.store, id))]);
      break;
    case "set-motion": {
      if (!MOTION_MODES.includes(action.motionMode)) throw new LocalizedError(msg("api.badMotion"));
      let asked = false;
      await episodes.update(id, (s) => {
        asked = s.waitingFor === "cost";
        setMotion(s, action.motionMode, action.aiClipRatio, action.motionBrief);
      });
      // Tutar sorusu eski seçime göreydi: iş yeniden çalışır ve ücretli çağrı yapmadan güncel tutarla sorar.
      if (asked) await deps.startJob(id, "job.produce", ["episode", "run", id]);
      break;
    }
    case "set-shot-motion":
      await episodes.update(id, (s) => setShotMotion(s, action.shotIds, action.moving));
      await deps.startJob(id, "job.produce", ["episode", "run", id]);
      break;
    case "approve-concept":
      await episodes.update(id, (s) => approve(s, "concept", action.seen));
      await deps.startJob(id, "job.produce", ["episode", "run", id]);
      break;
    case "approve-preview":
      await episodes.update(id, (s) => approve(s, "preview", action.seen));
      await deps.startJob(id, "job.render", ["episode", "run", id]);
      break;
    case "accept-weak":
      await episodes.update(id, (s) => acceptWeak(s, action.id));
      break;
    case "revoice":
      await episodes.update(id, (s) => revoiceScene(s, action.sceneId));
      await deps.startJob(id, "job.produce", ["episode", "run", id]);
      break;
    case "change-voice":
      await episodes.update(id, (s) => changeVoice(s, action.voiceId));
      break;
    case "discard-change":
      await discardChange(deps.store, id);
      break;
    case "use-voice": {
      // Taslağı kurmak çizim kodu ister; Stüdyo sunucusu onu yükleyemez. Denetim burada, geçiş CLI işinde.
      const n = versionNumber(action.version);
      await checkVoiceSwitch(deps.store, await episodes.load(id), n);
      await deps.startJob(id, "job.useVoice", ["episode", "use-voice", id, String(n)]);
      break;
    }
    case "restore-version":
      await restoreVersion({ store: deps.store }, id, versionNumber(action.version));
      break;
    case "pin-version":
    case "unpin-version":
      await setVersionPinned({ store: deps.store }, id, versionNumber(action.version), action.type === "pin-version");
      break;
    case "set-voice":
    case "copy-voice": {
      const providers = typeof deps.providers === "function" ? deps.providers() : deps.providers ?? [];
      // Boş istek seçim değildir: kayıtlı ses yanlışlıkla "Otomatik"e dönmesin.
      if (action.providerId === undefined && action.voiceId === undefined) throw new LocalizedError(msg(action.type === "copy-voice" ? "err.action.voiceCopy" : "err.voice.choice"));
      const choice = readVoiceChoice(action, providers);
      if (action.type === "set-voice") {
        let started = false;
        await episodes.update(id, (s) => { started = action.speaker === undefined ? setVoice(s, choice) : setSpeakerVoice(s, action.speaker, choice); });
        if (started) await deps.startJob(id, "job.produce", ["episode", "run", id]);
        break;
      }
      const source = await episodes.load(id);
      const copy = voiceCopy(source, choice, action.speaker);
      // Yalnız plan kopyaya geçtiyse (retime): yoksa resim aşaması kareleri kendisi çıkarır.
      if (copy.retime !== undefined) await copyStills(deps.store, source, copy);
      const projectId = await resolveProjectId(deps.store, action.projectId);
      // Araştırma defteri bölüm başınadır: kopya senaryoyla birlikte kaynaklarını ve iddia kararlarını da taşır.
      await putJson(deps.store, researchKey(copy.id), await loadResearch(deps.store, id));
      await persistAndStartEpisode(deps, copy, { projectId, stylePack: copy.input.stylePack, lineStyle: copy.input.lineStyle }, "job.produce", ["episode", "run", copy.id]);
      return { ok: true, ids: [copy.id] };
    }
    case "redraw":
      await episodes.update(id, (s) => redrawShots(s, action.shotIds, action.note));
      // Yalnız yeniden çizilen çekimlerin sonucu bilinmeyen kaydı silinir.
      await forgetUnknown(deps.store, id, { refIds: action.shotIds });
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
        if (action.characterId) useCard(s, action.castId, await castCard(deps.store, action.characterId));
        else await reuseCharacter(deps.store, s, action.castId, String(action.key));
        await episodes.save(s);
      } finally {
        await release();
      }
      break;
    }
    case "redraw-cast":
    case "add-cast": {
      let draw = true;
      const release = await acquireLock(deps.store, id);
      try {
        const s = await episodes.load(id);
        if (action.type === "redraw-cast") await redrawCast(deps.store, s, action.castId, action.note);
        else {
          const input: NewCast = action.kind === "character"
            ? { kind: "character", key: action.key, ...(typeof action.characterId === "string" ? { card: await castCard(deps.store, action.characterId) } : {}) }
            : { kind: action.kind as CastAddKind, name: action.name, description: action.description };
          draw = await addCast(deps.store, s, input);
        }
        await episodes.save(s);
        if (action.type === "redraw-cast") await forgetUnknown(deps.store, id, { stage: "concept", refIds: [action.castId] });
      } finally {
        await release();
      }
      if (draw) await deps.startJob(id, "job.concept", ["episode", "run", id, "--until", "concept"]);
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
    case "set-fonts": {
      const choice = readFontChoice(action.fontChoice);
      const release = await acquireLock(deps.store, id);
      try {
        const s = await episodes.load(id);
        const fonts = await changeFonts(deps.store, s.input.lang, choice, s.fonts);
        if (fonts) {
          setFonts(s, choice, fonts);
          await episodes.save(s);
        }
      } finally {
        await release();
      }
      break;
    }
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
    case "approve-cost": {
      let retry: string[] = [];
      await episodes.update(id, (s) => {
        retry = approveCost(s, seenCost(action));
      });
      await deps.startJob(id, "job.resume", retry);
      break;
    }
    case "resume":
      await applyModelChoice(deps, id, action);
      // "Devam et": sonucu bilinmeyen ücretli isteği yeniden göndermek kullanıcının kararıdır; hata bunu yazar.
      await deps.startJob(id, "job.resume", ["episode", "run", id, ...(await retryUnknownArgs(deps.store, id))]);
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
    case "use-image": {
      const { input } = await episodes.load(id);
      const image = await loadShotImage(deps.store, action.itemId, input);
      await episodes.update(id, (s) => setShotImage(s, action.shotId, image));
      break;
    }
    case "remove-image":
      await episodes.update(id, (s) => setShotImage(s, action.shotId));
      break;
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
        music: typeof action.music === "boolean" ? action.music : undefined,
        request: action.request,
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
  /** Görülen içeriğin özeti (`gateDigests`); verilmezse güncel kayıt onaylanır. */
  seen?: string | undefined;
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
  waitingFor: Gate | "cost" | null;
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
    // Özet, çağıranın kendi seçiminden önce gördüğü içeriktir.
    if (gate) requireSeen(s, gate, params.seen);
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

  // Paket metni videonun yanındadır (her render kendi klasöründe); videosu yoksa bölüm klasöründe.
  const youtubeTxtPath = join(mp4 ? dirname(mp4) : deps.workDirOf(episodeId), `${episodeId}.youtube.txt`);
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
  for (const image of [...Object.values(state.archives ?? {}), ...Object.values(state.shotImages ?? {})]) keys.add(image.key);
  return keys;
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

function resolveKeyFromKind(state: EpisodeState, params: GetEpisodeImageParams): string | undefined {
  switch (params.kind) {
    case "still":
      return params.shotId ? state.stills?.[params.shotId]?.key : Object.values(state.stills ?? {})[0]?.key;
    case "keyframe":
      return params.shotId ? (state.shotImages?.[params.shotId] ?? state.keyframes?.[params.shotId])?.key : Object.values(state.keyframes ?? {})[0]?.key;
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
export { assistDialogue } from "./dialogue-assist.ts";
export type { DialogueAssistRequest, DialogueAssistResult } from "./dialogue-assist-types.ts";
