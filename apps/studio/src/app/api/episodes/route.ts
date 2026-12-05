import { AgentModelOverrides, BudgetTier, LineStyle, LocalizedError, STYLE_AUTO, STYLE_CUSTOM, stylePackOf, type AgentModelOverrides as AgentModelSelection } from "@ys/core";
import { VIDEO_PRESETS, videoPresetOf, type VideoPresetId } from "@ys/core/video-presets";
import { cleanSeries, deleteEpisode, getOrCreateGeneralProject, loadCustomStyle, MOTION, newEpisodeState, ProjectRepo, UPLOAD_KEY, withBankChoice, youtubeInput, type EpisodeInput, type MotionMode } from "@ys/pipeline/light";
import { msg } from "@ys/core/messages";
import { apiError, errorResponse, readJson } from "../../../lib/api";
import { catalog, repo, startJob, store } from "../../../lib/server";
import { filterLibrary, libraryFilters, LIBRARY_QUEUES } from "../../../lib/library";

export async function GET(req?: Request) {
  const list = await repo().summaries();
  const query = req && new URL(req.url).searchParams;
  if (query?.size) {
    const offset = Number(query.get("offset") ?? 0), limit = Number(query.get("limit") ?? 20);
    const status = query.get("status"), queue = query.get("queue");
    if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100 || status && !["running", "stalled", "waiting", "error", "done", "idle"].includes(status)) return apiError(req!, msg("api.badJson"));
    if (queue && !LIBRARY_QUEUES.includes(queue as typeof LIBRARY_QUEUES[number])) return apiError(req!, msg("api.badJson"));
    const episodes = filterLibrary(list.episodes, libraryFilters(Object.fromEntries(query)));
    return Response.json({ episodes: episodes.slice(offset, offset + limit), total: episodes.length, offset, limit, notices: list.notices });
  }
  const episodes = list.episodes;
  return Response.json(
    episodes.map((e) => ({
      id: e.id,
      createdAt: e.createdAt,
      topic: e.input.topic,
      title: e.title,
      lang: e.input.lang,
      done: Object.keys(e.done),
      waitingFor: e.waitingFor,
      hasVideo: Boolean(e.render),
    })),
  );
}

interface CreateBody {
  topic: string;
  lang: string;
  minutes: number;
  tier: string;
  motionMode: MotionMode;
  voiceId?: string;
  styleHint?: string;
  customStyleId?: string;
  budgetUsd: number;
  vertical?: boolean;
  qa?: boolean;
  realism?: boolean;
  sideViews?: boolean;
  world?: boolean;
  reverseViews?: boolean;
  setDressing?: boolean;
  captions?: boolean;
  sfx?: boolean;
  music?: boolean;
  short?: boolean;
  /** Karakter bankasından sunucu ve kadroya eklenecekler (kütüphane kimlikleri). */
  presenter?: string;
  bankCast?: string[];
  lineStyle?: string;
  stylePack?: string;
  series?: string;
  videoPreset?: unknown;
  providerId?: unknown;
  agentModels?: unknown;
  projectId?: unknown;
  /** Kendi görüntünden Short (footage modu): yüklenmiş dosyalar (api/footage), süre ve seçenekler. */
  footage?: { uploads?: unknown; sec?: unknown; narration?: unknown; transcribe?: unknown; texts?: unknown };
  /** YouTube'dan Short: adres, aday sayısı, Short süresi, konuşma tanıma ve hak onayı. */
  youtube?: { url?: unknown; count?: unknown; minSec?: unknown; maxSec?: unknown; transcribe?: unknown; rights?: unknown };
  /** Hareketli grafik filmi: yüklenmiş görseller (api/footage, yalnız resim), süre, kare oranı, renkler, anlatım. */
  motion?: { uploads?: unknown; sec?: unknown; vertical?: unknown; colors?: unknown; narration?: unknown };
}

const num = (v: unknown) => (v === undefined || v === null || v === "" ? undefined : Number(v));

async function startEpisode(req: Request, state: ReturnType<typeof newEpisodeState>, options: {
  projectId?: string;
  preset?: VideoPresetId;
  autoProject?: boolean;
  characterIds?: string[];
  stylePack?: string;
  lineStyle?: EpisodeInput["lineStyle"];
  providerId?: string;
  agentModels?: AgentModelSelection;
}, label: string, args: string[]): Promise<Response> {
  const projects = new ProjectRepo(store());
  let projectId = options.projectId;
  let createdProjectId: string | undefined;
  let workId: string | undefined;
  try {
    if (!projectId && options.preset && options.autoProject) {
      const project = await projects.create(`${state.input.topic.slice(0, 72)} ${state.id.slice(-6)}`, { kind: "auto-video" });
      projectId = createdProjectId = project.id;
    }
    projectId ??= (await getOrCreateGeneralProject(store())).id;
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
    await repo().save(state);
    await startJob(state.id, label, args);
    return Response.json({ id: state.id, workId, projectId });
  } catch (error) {
    await Promise.allSettled([
      deleteEpisode(store(), state.id),
      ...(createdProjectId ? [projects.delete(createdProjectId)] : projectId && workId ? [projects.deleteWork(projectId, workId)] : []),
    ]);
    return errorResponse(req, error, 500);
  }
}

/**
 * YouTube analiz bölümü: adres doğrulanır (yalnız kanonik adres yt-dlp'ye gider), kullanıcı hakkını onaylamalı. İş hemen
 * başlar ve onay beklemeden rapora kadar gider; Short'lar rapordan seçilir.
 */
async function createYoutube(req: Request, body: CreateBody, projectId?: string): Promise<Response> {
  const y = body.youtube!;
  if (y.rights !== true) return apiError(req, msg("api.youtube.rights"));
  const budget = Number(body.budgetUsd ?? 5);
  if (!Number.isFinite(budget) || budget <= 0) return apiError(req, msg("api.budget"));
  try {
    const counts = [num(y.count), num(y.minSec), num(y.maxSec)].map((n) => (n !== undefined && Number.isFinite(n) ? n : undefined));
    const youtube = youtubeInput({ url: typeof y.url === "string" ? y.url : "", count: counts[0], minSec: counts[1], maxSec: counts[2], transcribe: y.transcribe !== false });
    const lang = typeof body.lang === "string" && /^[a-z]{2,3}(-[A-Z]{2})?$/.test(body.lang) ? body.lang : "tr";
    const state = newEpisodeState({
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
    return startEpisode(req, state, { projectId }, "job.youtube", ["episode", "run", state.id]);
  } catch (e) {
    return errorResponse(req, e);
  }
}

/**
 * Footage bölümü: yüklenmiş dosyalar bekleme alanından bölüme işin ilk aşamasında alınır (ölçüm orada). Dikey 1080×1920,
 * kurgu onayında durur (senaryo kapısı), konu isteğe bağlı kısa bilgidir.
 */
async function createFootage(req: Request, body: CreateBody, projectId?: string): Promise<Response> {
  const f = body.footage;
  const raw: unknown[] = Array.isArray(f?.uploads) ? f.uploads : [];
  const uploads = raw.flatMap((u) => {
    const { key, name } = (u ?? {}) as { key?: unknown; name?: unknown };
    return typeof key === "string" && UPLOAD_KEY.test(key) && typeof name === "string" ? [{ key, name: name.slice(-120) }] : [];
  });
  if (!uploads.length || uploads.length !== raw.length || uploads.length > 20) return apiError(req, msg("api.footage.uploads"));
  for (const u of uploads) if (!(await store().list(u.key)).includes(u.key)) return apiError(req, msg("api.footage.uploads"));
  const sec = Number(f!.sec ?? 30);
  if (!Number.isFinite(sec) || sec < 15 || sec > 180) return apiError(req, msg("api.footage.sec"));
  const budget = Number(body.budgetUsd ?? 5);
  if (!Number.isFinite(budget) || budget <= 0) return apiError(req, msg("api.budget"));
  const texts = (Array.isArray(f!.texts) ? f!.texts : []).filter((t): t is string => typeof t === "string" && Boolean(t.trim())).map((t) => t.trim().slice(0, 60)).slice(0, 8);
  const lang = typeof body.lang === "string" && /^[a-z]{2,3}(-[A-Z]{2})?$/.test(body.lang) ? body.lang : "tr";
  const input: EpisodeInput = {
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
  };
  const state = newEpisodeState(input);
  return startEpisode(req, state, { projectId }, "job.script", ["episode", "run", state.id, "--until", "script"]);
}

/**
 * Hareketli grafik filmi: brif zorunlu; görseller bekleme alanından bölüme işin ilk aşamasında alınır (imza orada da
 * denetlenir). Yatay 1920×1080 ya da dikey 1080×1920, senaryo onayında durur (filmin tarifi gözden geçirilir).
 */
async function createMotion(req: Request, body: CreateBody, projectId?: string): Promise<Response> {
  const m = body.motion!;
  if (typeof body.topic !== "string" || !body.topic.trim()) return apiError(req, msg("api.topic"));
  const raw: unknown[] = Array.isArray(m.uploads) ? m.uploads : [];
  const uploads = raw.flatMap((u) => {
    const { key, name } = (u ?? {}) as { key?: unknown; name?: unknown };
    return typeof key === "string" && UPLOAD_KEY.test(key) && /\.(jpe?g|png|webp)$/.test(key) && typeof name === "string" ? [{ key, name: name.slice(-120) }] : [];
  });
  if (uploads.length !== raw.length || uploads.length > MOTION.images) return apiError(req, msg("api.motion.uploads"));
  for (const u of uploads) if (!(await store().list(u.key)).includes(u.key)) return apiError(req, msg("api.motion.uploads"));
  const sec = Number(m.sec ?? 30);
  if (!Number.isFinite(sec) || sec < MOTION.minSec || sec > MOTION.maxSec) return apiError(req, msg("api.motion.sec"));
  const budget = Number(body.budgetUsd ?? 5);
  if (!Number.isFinite(budget) || budget <= 0) return apiError(req, msg("api.budget"));
  const colors = (Array.isArray(m.colors) ? m.colors : []).filter((c): c is string => typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c)).slice(0, 6);
  const lang = typeof body.lang === "string" && /^[a-z]{2,3}(-[A-Z]{2})?$/.test(body.lang) ? body.lang : "tr";
  const vertical = m.vertical === true;
  const input: EpisodeInput = {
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
  };
  const state = newEpisodeState(input);
  return startEpisode(req, state, { projectId }, "job.script", ["episode", "run", state.id, "--until", "script"]);
}

/** Bölümü oluşturur ve senaryo üretimini hemen başlatır (stil → hikâye → senaryo, sonra onay bekler). */
export async function POST(req: Request) {
  let body: CreateBody;
  try {
    body = await readJson<CreateBody>(req);
  } catch (e) {
    return errorResponse(req, e);
  }
  const projectId = typeof body.projectId === "string" && body.projectId ? body.projectId : undefined;
  if (body.projectId !== undefined && !projectId) return apiError(req, msg("api.project.id"));
  if (projectId && !await new ProjectRepo(store()).get(projectId)) return errorResponse(req, new LocalizedError(msg("err.work.projectMissing", { id: projectId })), 404);
  if (body.footage !== undefined) return createFootage(req, body, projectId);
  if (body.youtube !== undefined) return createYoutube(req, body, projectId);
  if (body.motion !== undefined) return createMotion(req, body, projectId);
  const preset = body.videoPreset === undefined ? undefined : videoPresetOf(body.videoPreset);
  if (body.videoPreset !== undefined && !preset) return apiError(req, msg("api.video.preset"));
  const providerId = typeof body.providerId === "string" && body.providerId ? body.providerId : undefined;
  if (providerId && (!preset || !catalog().providers.some((provider) => provider.id === providerId && provider.capabilities.includes("i2v")))) return apiError(req, msg("api.provider.unavailable", { provider: providerId }));
  const parsedAgentModels = AgentModelOverrides.safeParse(body.agentModels ?? {});
  if (!parsedAgentModels.success) return apiError(req, msg("api.agentModel.invalid", { agent: String(parsedAgentModels.error.issues[0]?.path[0] ?? "?") }));
  const agentModels = Object.keys(parsedAgentModels.data).length ? parsedAgentModels.data : undefined;
  const presetSettings = preset ? VIDEO_PRESETS[preset] : undefined;
  const vertical = body.vertical !== undefined ? Boolean(body.vertical) : presetSettings?.vertical ?? false;
  const captions = body.captions !== undefined ? body.captions !== false : presetSettings?.captions ?? true;
  const short = body.short !== undefined ? body.short !== false : presetSettings?.short ?? true;
  if (typeof body.topic !== "string" || !body.topic.trim()) return apiError(req, msg("api.topic"));
  const minutes = Number(body.minutes ?? 3);
  const budget = Number(body.budgetUsd ?? 20);
  if (!Number.isFinite(minutes) || minutes < 0.5 || minutes > 30) return apiError(req, msg("api.minutes"));
  if (!Number.isFinite(budget) || budget <= 0) return apiError(req, msg("api.budget"));
  const motionMode = (["animated", "mixed", "still", "vector"] as const).find((m) => m === body.motionMode) ?? "animated";
  const lang = typeof body.lang === "string" && /^[a-z]{2,3}(-[A-Z]{2})?$/.test(body.lang) ? body.lang : "tr";
  if (body.customStyleId !== undefined) {
    if (typeof body.customStyleId !== "string" || !await loadCustomStyle(store(), body.customStyleId)) return apiError(req, msg("api.style.missing"));
    if (body.presenter || (Array.isArray(body.bankCast) && body.bankCast.length)) return apiError(req, msg("api.style.bank"));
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
    customStyleId: body.customStyleId,
    styleHint: typeof body.styleHint === "string" ? body.styleHint.trim().slice(0, 300) || undefined : undefined,
    autoApprove: false,
    qa: body.qa !== false,
    realism: body.realism !== false,
    sideViews: body.sideViews === true,
    // 3D sahne yalnız vektör modunda.
    ...(body.world === true && motionMode === "vector" ? { world: true } : {}),
    // Ters açı (vektör modunda çok kullanılan odalar); gönderilmezse açık.
    reverseViews: body.reverseViews !== false,
    // Set eşyası (vektör modunda mekân başına döneme uygun mobilya); gönderilmezse açık.
    setDressing: body.setDressing !== false,
    // Gönderilmezse eski davranış: gömülü.
    captions,
    // Efekt sesleri yalnız vektör modunda; gönderilmezse açık.
    sfx: body.sfx !== false,
    // Arka plan müziği her modda; gönderilmezse açık.
    music: body.music !== false,
    // Yatay bölümden dikey Short; gönderilmezse açık.
    short,
    // Boş: stil paketinin çizgi stili.
    lineStyle: body.lineStyle ? LineStyle.optional().catch(undefined).parse(body.lineStyle) : undefined,
    series: typeof body.series === "string" ? cleanSeries(body.series) : undefined,
    stylePack: body.customStyleId ? STYLE_CUSTOM : (body.stylePack === STYLE_CUSTOM || stylePackOf(body.stylePack) ? body.stylePack : STYLE_AUTO),
    width: vertical ? 1080 : 1920,
    height: vertical ? 1920 : 1080,
    fps: 30,
    presenter: typeof body.presenter === "string" && body.presenter ? body.presenter : undefined,
    bankCast: Array.isArray(body.bankCast) ? body.bankCast.filter((id): id is string => typeof id === "string" && Boolean(id)).slice(0, 5) : undefined,
  };
  // Bankadan karakter seçildiyse bölüm onların stil paketine ve çizgi stiline geçer.
  try {
    input = await withBankChoice(store(), input);
  } catch (e) {
    return errorResponse(req, e);
  }
  const state = newEpisodeState(input);
  return startEpisode(req, state, {
    projectId,
    ...(preset ? { preset, characterIds: [...(input.presenter ? [input.presenter] : []), ...(input.bankCast ?? [])], autoProject: !projectId } : {}),
    stylePack: input.stylePack,
    lineStyle: input.lineStyle,
    ...(providerId ? { providerId } : {}),
    ...(agentModels ? { agentModels } : {}),
  }, "job.script", ["episode", "run", state.id, "--until", "script"]);
}
