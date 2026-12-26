import { attemptsKey, openAttempts } from "./attempts.ts";
import { resolvedFontFiles } from "@ys/core/typography";
import { observeAttempts } from "./attempt-events.ts";
import { existsSync } from "node:fs";
import { collectWriterClaims, freezeResearch, loadResearch, researchContext, researchCredits } from "./research.ts";
import { recordRender } from "./versions.ts";
import { collectVoiceAudit, type VoiceMeasure } from "./voice-audit.ts";
import { loadPronunciationBook, pronunciationLanguage, pronunciationRulesFingerprint, pronunciationTerms, pronunciationTermsFingerprint } from "./pronunciation-settings.ts";
import {
  type DrawingRequest, PronunciationEntry, pronunciationTermKey, type PronunciationBook } from "@ys/core";
import { measureVoiceAudio } from "@ys/video/voice-audit";
import {
  acpAllowed,
  AGENT_ROLES,
  isOpenAiModelAllowed,
  isClaudeModel,
  parseAcpChoice,
  parseOpenAiChoice,
  redactMsg,
  redactSecrets,
  sanitizeWorkText,
  shotIntentText,
  type AcpBackend,
  type AgentRole,
  type ModelSetting,
  type OpenAiProviderConfig,
  isCastProp,
} from "@ys/core";
import type { auditRenderedVideo } from "@ys/video/audit";
import { collectRenderAudit, pendingRenderAudit } from "./render-audit.ts";
import { compareRenderedStyle, styleSamples } from "./style-comparison.ts";
import { measureStyleReference } from "./image-profile.ts";
import { archiveCredits } from "./archive-credits.ts";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import {
  artDirector,
  castingDirector,
  director,
  frameInspector,
  identityChecker,
  screenwriter,
  sceneCritic,
  storyCritic,
  mergeChecks,
  IMAGE_CHECKS,
  STORY_CHECKS,
  checklistIssues,
  checklistProblem,
  checklistScore,
  FILM_CHECKS,
  filmCritic,
  REVIEW_CHECKS,
  settleChecks,
  type CheckAnswer,
  type ImageChecks,
  stylePicker,
  scriptDoctor,
  storyArchitect,
  vectorDesigner,
  AgentError,
  agentSpendOf,
  propPhysics,
  assetGate,
  assetPlanner,
  gateDescription,
  assetGuess,
  chapterLines,
  figureDesigner,
  fullDescription,
  likenessAnalyst,
  packager,
  pronouncer,
  setDresser,
  type AgentImage,
  type VectorAssetOut,
  vectorDirector,
  type VectorAssetBrief,
  type AgentDeps,
  type AgentResult,
  type EpisodeBrief,
  type ScriptOut,
  type ShotPlanOut,
  type SetDressOut,
  type CastOut,
} from "@ys/agents";
import { createHash, randomUUID } from "node:crypto";
import {
  AssetPlan,
  baseBackgroundId,
  betterGate,
  FigureSpec,
  Likeness,
  likenessBlock,
  STYLE_CUSTOM,
  STYLE_PACKS,
  stylePacksFor,
  styleFromPack,
  styleCraftOf,
  stylePackOf,
  gatePasses,
  keepShotLayers,
  uniqueCharacters,
  ANIMATION_LINT,
  DRAFT_REVIEW,
  IDENTITY_CHECK,
  REVIEW_RUBRIC,
  scenesBelow,
  shotPasses,
  errorText,
  maskSecrets,
  LocalizedError,
  msg,
  QUALITY_GATE,
  type GatedKind,
  BANK_NOTE_MAX,
  resolveLayout,
  reverseAssetId,
  RIG,
  RIG_SIDE,
  rigFor,
  sanitizeSvg,
  sideAssetId,
  stripBackdrop,
  limbsFailed,
  unweldLimbs,
  weldLimbs,
  svgSize,
  trText,
  formatUsd,
  spendLabel,
  usd,
  VectorAssetMeta,
  type AssetCheck,
  type GateScores,
  type LineStyle,
  type VoicesByLang,
  type MessageId,
  type ModelSettings,
  type Msg,
  type Text,
  type Timeline,
  type VectorAsset,
  type VectorShot,
} from "@ys/core";
import {
  BudgetExceededError,
  CostApprovalRequiredError, UnknownResultError,
  applyRoute,
  type AspectRatio,
  type CostLedger,
  type GenerationRequest,
  type MediaGateway,
  type RefInput,
  type RunOptions,
} from "@ys/media-gateway";
import { deletePrefix, getJson, putJson, type AssetStore } from "@ys/storage";
import { renderEpisode, renderFigurePreviews, renderStills, renderThumbnail, thumbnailShot, thumbnailTitle } from "@ys/video/render";
import { readFile } from "node:fs/promises";
import { curateLessons } from "./curate.ts";
import { allowedAcpCommands, loadAgentSettings } from "./settings.ts";
import { acquireLock } from "./lock.ts";
import { CHARACTER_BANK_ID, listLibraryCharacters, noteCharacterUse, seriesMascots, withBankChoice, type LibraryCharacter } from "./library.ts";
import { loadCustomStyle } from "./custom-styles.ts";
import { lineStyleOf, onScreen, shotInsert, withFilmCaptions, type ShotImage } from "./state.ts";
import { loadSceneImages, pictureBriefs, placeSceneImages, type SceneImage } from "./scene-images.ts";
import { figureFinishOf, NOT_HUMAN } from "./world-mode.ts";
import { sameSeries, seriesEpisodeIds, seriesOf, seriesStylePack } from "./series.ts";
import { planFonts, PLANNER_FONTS } from "./font-planning.ts";
import { EpisodeRepo } from "./actions.ts";
import { loadLessons, mergeLessons, saveLessons, topLessons, type LessonBook } from "./lessons.ts";
import { dropApprovalsFrom, invalidateFrom, missingSelections, narrationKey, newEpisodeState, setLang, setScriptNote } from "./actions.ts";
import { alignWords } from "./align.ts";
import { dialogueScript, dialogueStory, lineSpans } from "./dialogue.ts";
import { layoutDialoguePlan, sceneElements } from "./dialogue-layout.ts";
import { dialogueOutdated, voiceDialogue } from "./dialogue-voice.ts";
import { outdatedVoice, QuotaError, voiceFields, voicePolicy } from "./voice-choice.ts";
export { QuotaError } from "./voice-choice.ts";
import { clipLastFrame, detectSilences, mapLimit, normalizeClip, probeDurationMs } from "./media.ts";
import { anonymizeNames, castAliases } from "./names.ts";
import { CharacterRepository, leftOutMascots } from "./characters.ts";
import { DEFAULT_REF_LIMIT, joinSheet, loadCardCharacter, planShotRefs, rankCardImages, shrinkRef, type CardCharacter } from "./card-refs.ts";
import { drawingKey, readDrawing, recordRejectedDrawing } from "./drawings.ts";
import { generateFlag, generateMap } from "./geo.ts";
import { logWorkModelChoices, workGatewayWithActivity } from "./work-activity.ts";
import { HISTORY, historyCredits, loadHistory, type Polity } from "./history.ts";
import { lintShot, smallElements } from "@ys/video/lint";
import { isFurniture } from "@ys/video/callout";
import { stillFrame } from "@ys/video/moment";
import { withSets } from "./set-dressing.ts";
import { restoreWords, sayPlan } from "./pronounce.ts";
import { findReferences, findVectorSources, rasterizeSvg, searchQuery, type References } from "./reference.ts";
import { frameRank, judgeFrame, QA_MAX_BYTES, redrawPrompt } from "./qa.ts";
import {
  ACTIVITY_LIMIT,
  STAGES,
  gateBefore,
  isApproved,
  motionModeOf,
  type ActivityEntry,
  type AssetRef,
  type EpisodeInput,
  type FrameQa,
  type PlannedShotState,
  type EpisodeState,
  type SceneVoice,
  type Stage,
} from "./state.ts";
import { existingSamples, loadStyleSamples, SAMPLE_BRIEF, STYLE_SAMPLES_ID, STYLE_SAMPLES_KEY, type StyleSample, type StyleSamples } from "./samples.ts";
import { shortRange, shortTimeline } from "./short.ts";
import { addFootageSources, checkFootageInput, footageStages } from "./footage-stages.ts";
import { youtubeStages } from "./youtube-stages.ts";
import { addMotionImage, checkMotionInput, motionStages } from "./motion-stages.ts";
import { filmOffsets, filmPosterMs, type MotionInput } from "./motion.ts";
import { createYoutubeShorts, type ShortOptions } from "./youtube-shorts.ts";
import type { YoutubeInput } from "./youtube.ts";
import { posterMs } from "./footage.ts";
import { posterFrame } from "./footage-media.ts";
import { briefedScene, briefedScript } from "./narration-intent.ts";
import { buildTimeline, clipSeconds, resolveShotTimes, retimeShots, sceneOffsets, toSrt } from "./timing.ts";
import { reverseCandidates, varyShotSizes } from "./variety.ts";
import { backgroundKeyOf, composeTimeline, mathBoards, music, readVectorAssets, readyViews, reverseKeyOf, reverseShots, sideKeyOf, soundEffects, type BuildContext } from "./timeline-build.ts";
import { withKey } from "./key-prop.ts";
import { nameTags } from "./name-tags.ts";
import { addsNoDefect, withNarratedActions, withNarratedMoods } from "./narrated-action.ts";
import { looksLikeFigure, looksLikeObject } from "./cast-kind.ts";
import { reapplyAdded, requiredIn } from "./cast.ts";
import type { EpisodeReview } from "./state.ts";
import { costRequestOf, episodeSpendLimits, spendLimits } from "./cost-approval.ts";
import { applyShotMotion } from "./shot-motion.ts";
import { remainingPaid } from "./estimate.ts";

/** Günlük satırının önemi: aşama başlangıcı, uyarı (atlanan/başarısız alt adım) ya da bilgi. */
const WARN = /atlandı|başarısız|çizilemedi|geçersiz|yapılamadı|kullanılamadı|hata/i;
export const levelOf = (message: string): ActivityEntry["level"] =>
  message.startsWith("▶") ? "stage" : WARN.test(message) ? "warn" : "info";

/**
 * Vektör varlık tasarım sürümü (kütüphane anahtarının parçası). 30 Eki: karakterler iskelet v2; arka planlar
 * mobilyasız oda kabuğu + zemin çizgisi (shell2: orta bant boş, raf kalabalığı yok); nesneler gerçek boy ve yüzey bilgisiyle.
 */
/** "Hareketi dene" klibinin süresi (sn). */
const TRIAL_CLIP_SEC = 5;
/** Reddedilen çizimi sürdürme: aynı anahtara, son deneme ve kusurlarıyla. */
interface DrawingResume {
  key: string;
  svg: string;
  guess?: string;
  defects: string[];
  notes: string[];
  /** Reddedilen çizimin uzuv notu: düşükse kol ve bacaklar baştan çizilir. */
  limbs?: number;
}

/** Görsel kümesinin önbellek kimliği (sıra önemsiz). */
export const identityOf = (images?: { key: string }[]): string | undefined => images?.map(({ key }) => key).sort().join("|") || undefined;

/** Tasarım isteği: gerçek bir özneyse internetten referans görsel aranacak sorgu. */
type AssetBrief = VectorAssetBrief & { reference?: string; referenceIdentity?: string; referenceImages?: AgentImage[]; /** Örnek görsellerin kimliği: önbellek ve plan anahtarını ayırır. */ exampleIdentity?: string; resume?: DrawingResume; /** Kadro ya da nesne kimliği. */ id?: string; /** Kadro durağında yazılan not; önbellek anahtarına girmez. */ humanNote?: string };

/** Harita/bayrak üreticisinin sürümü (kütüphane anahtarının parçası). */
// geo2: küre haritası 3D doku ve izdüşüm bilgisiyle (three.js küresi). geo3: odak ülkenin denizaşırı parçaları kadrajı
// açmaz (homeParts; ABD haritası Alaska yüzünden dünya ölçeğindeydi).
const GEO_VERSION = "geo3";

const ASSET_VERSION: Record<VectorAssetBrief["kind"], string> = { character: "rig2", background: "shell2", prop: "meta1" };

/** Kapıdan geçemeyen ana nesnenin ikinci denemesinde tarife eklenir (tasarımcı ve kapı aynı tarifi görür). */
export const ICONIC_PROP =
  "Draw a simple, iconic version: one bold, clear silhouette with only the few parts that make it recognisable at a glance; big flat shapes, little fine detail.";

interface GateResult {
  scores: GateScores;
  /** Adı bilmeyen denetçinin tahmini. */
  guess: string;
  defects: string[];
}

/** Tasarımcı çıktısından yerleşim bilgisi (boy, yüzey, zemin çizgisi). */
function metaOf(out: VectorAssetOut, kind: AssetBrief["kind"]): VectorAssetMeta {
  return {
    realHeight: out.realHeight,
    grounded: out.grounded,
    surface: out.surface,
    floorY: kind === "background" ? out.floorY : undefined,
    // Üstüne yazılan pano (layout BOARD): yalnız nesnede anlamlı.
    writable: kind === "prop" ? out.writable : undefined,
    // Hayvan/araç çizimi hangi yöne bakıyor: giderken aynalanır (staging).
    facing: kind === "prop" ? out.facing : undefined,
  };
}

/** Karakterin yan görünüşünün kütüphane anahtarı: ön çiziminden türer (aynı ön çizim → aynı yan çizim). */

/** Onaylı bir çizimden türeyen görünüş (designDerivedView): karakterin yan görünüşü, arka planın ters açısı. */
interface DerivedView {
  /** Asıl varlığın kimliği (kapı denetimi). */
  id: string;
  kind: "character" | "background";
  /** Türeyen çizimin kütüphane anahtarı ve kaynağı (onaylı çizim). */
  key: string;
  sourceKey: string;
  /** Stüdyo kaydının sahibi: `<kimlik>~side` / `<kimlik>~rev`. */
  entityId: string;
  name: Msg;
  /** Kapıdan geçemeyince günlüğe yazılan (varlık asıl görünüşüyle kalır). */
  fallback: Msg;
  /** Tasarımcıya giden tarif (onaylı çizimin meta bilgisiyle). */
  designer: (source: VectorAssetMeta) => Omit<VectorAssetBrief, "lineStyle" | "front" | "references" | "fix" | "previous">;
  /** Kapıya giden tarif: neye göre karşılaştırılacağı. */
  gateDescription: string;
  validate?: (svg: string) => void;
  meta: (source: VectorAssetMeta) => VectorAssetMeta;
}
/** Bölümün parça önbelleği: çıktılar ayrı klasörlerde olsa da aynı yerde kalır (değişmeyen parça yeniden render edilmez). */
const renderCacheDir = (dir: string, name: string) => join(dir, ".render-cache", name);

/** Videoda görünen timeline: altyazı kapalıysa (`input.captions === false`) gömülmez; `.srt` yine tam timeline'dan. */
/** Bölüme bağlı olmayan çizim için sanal bölüm (karakter bankası, stil örnekleri): durumu kaydedilmez. */
function virtualState(id: string, packId: string, topic: string, lineStyle?: LineStyle): EpisodeState {
  const pack = stylePackOf(packId);
  if (!pack) throw new LocalizedError(msg("err.bank.badPack", { pack: packId }));
  return {
    ...newEpisodeState({
      topic,
      lang: "en",
      targetSec: 60,
      tier: "standard",
      aiClipRatio: 0,
      motionMode: "vector",
      lineStyle,
      width: 1920,
      height: 1080,
      fps: 30,
    }),
    id,
    style: styleFromPack(pack),
  };
}

/** Kalite kapısını geçemeyen SVG: kullanılmaz (nesne çekimden düşer, karakter/mekân konsepti durdurur). */
export class AssetRejectedError extends LocalizedError {}

/** Hatanın ilk satırı. Çevrilebilir hatada çok satırlı düz parametreler (ör. sarılmış model hatası) ilk satırına iner. */
export const firstLine = (e: unknown): Text => {
  const t = errorText(e);
  if (typeof t === "string") return t.split("\n")[0]!;
  const params = Object.entries(t.params ?? {}).map(([k, v]) => [k, typeof v === "string" ? v.split("\n")[0]! : v] as const);
  return msg(t.key, Object.fromEntries(params));
};

/** Sahnenin denetlenen karelerinin ortalama puanı; hiçbiri denetlenmediyse undefined. */
export function sceneScore(review: EpisodeReview, shots: { id: string }[]): number | undefined {
  const scores = shots.flatMap((s) => (review.shots[s.id] ? [review.shots[s.id]!.score] : []));
  return scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : undefined;
}

/**
 * Yeniden plan daha mı kötü: önce barajı geçemeyen (denetlenemeyen dahil) karelerin payına, eşitse ortalamaya bakılır.
 * Ortalamayı yükseltip sahnede 5 bırakan plan daha iyi sayılmaz (baraj sahnenin en kötü karesine bakar). Pay, sayı değil:
 * yeniden plan çekim sayısını değiştirir; tek karesi 0 alan plan iki karesi 3 alandan "daha az kötü kare" diye iyi sayılmasın.
 */
export function worseScene(review: EpisodeReview, after: { id: string }[], before: { review: EpisodeReview; shots: { id: string }[] }): boolean {
  const failing = (r: EpisodeReview, shots: { id: string }[]) => (shots.length ? shots.filter((s) => !shotPasses(r.shots[s.id])).length / shots.length : 0);
  const a = failing(review, after);
  const b = failing(before.review, before.shots);
  if (a !== b) return a > b;
  // Önceki plan hep puanlıdır: sahne ancak denetlenmiş ve geçemeyen bir karesi varken yeniden planlanır.
  return (sceneScore(review, after) ?? -1) < sceneScore(before.review, before.shots)!;
}

/** Kodun yaptığı yerleşim düzeltmeleri, çekim başına: yönetmene söylenir (bir dahaki planda kendisi doğru versin). */
function layoutFixes(timeline: Timeline, assets: Record<string, VectorAsset>): Map<string, string[]> {
  const fixes = new Map<string, string[]>();
  for (const v of timeline.visuals) {
    if (!v.vector) continue;
    const notes = resolveLayout(v.vector, assets).flatMap((p) => p.fixes.map((f) => `layer ${p.index}: ${f}`));
    if (notes.length) fixes.set(v.shotId, notes);
  }
  return fixes;
}

/** Taslak düzeltme isteği: çekim başına bulgular ve kod düzeltmeleri, ardından atılan önceki denemelerin sonucu. */
function draftFeedback(shots: { id: string }[], review: EpisodeReview, fixes: Map<string, string[]>, tried: string[] = []): string {
  const lines = shots
    .map((s, n) => {
      const r = review.shots[s.id];
      const notes = [...(r?.issues ?? []).map((i) => `${i.type}: ${i.detail}`), ...(fixes.get(s.id) ?? []).map((f) => `code had to fix: ${f}`)];
      return notes.length ? `- shot ${n + 1} (score ${r?.score ?? "?"}): ${notes.join("; ")}` : "";
    })
    .filter(Boolean);
  return [...lines, ...tried].join("\n");
}

/** Metinleri tek metinde birleştirir (her biri seçili dilde biçimlenir); `key` ayırıcıyı belirler. */
export const joinTexts = (items: Text[], key: "log.join.line" | "log.join.indented"): Text =>
  items.reduce((a, b) => msg(key, { a, b }));

/** Kapı puanının okunur hali (tanınırlık, varsa gerçeğe sadakat). */
/** Puanlar ve eşiğin altında kalanların adı: "✗" tek başına hangisinin düşük olduğunu söylemiyordu. */
const scoreText = (kind: GatedKind, r: { scores: GateScores; guess: string }): Msg => {
  const { recognizable, fidelity, limbs, floorReads } = r.scores;
  let score: Msg =
    fidelity !== undefined
      ? msg("log.gate.scoreFidelity", { recognizable, guess: r.guess, fidelity })
      : msg("log.gate.score", { recognizable, guess: r.guess });
  if (limbs !== undefined) score = msg("log.gate.limbs", { score, limbs });
  const min = QUALITY_GATE.recognizableMin[kind];
  if (recognizable < min) score = msg("log.gate.lowRecognizable", { score, min });
  if (fidelity !== undefined && fidelity < QUALITY_GATE.fidelityMin) score = msg("log.gate.lowFidelity", { score, min: QUALITY_GATE.fidelityMin });
  if (limbsFailed(limbs)) score = msg("log.gate.lowLimbs", { score, min: QUALITY_GATE.limbsMin });
  if (floorReads === false) score = msg("log.gate.lowFloor", { score });
  return score;
};

/** Stil paketinin adı (katalogda paket başına TR + EN). */
const packName = (id: string): Msg => msg(`style.pack.${id}` as MessageId);

export interface PipelineDeps {
  gateway: MediaGateway;
  store: AssetStore;
  ledger: CostLedger;
  /** Render için yerel çalışma klasörü (varlıklar buraya indirilir). */
  workDir: string;
  agentDeps?: AgentDeps;
  log?: (message: string) => void;
  /** Aynı anda kaç görsel/klip üretilsin. */
  concurrency?: number;
  /** Kare denetimden geçmezse en fazla kaç kez yeniden çizilsin (varsayılan 1). */
  qaRedraws?: number;
  /** Optional media-analysis boundary; production defaults to the local FFmpeg audit. */
  analyzeRender?: typeof auditRenderedVideo;
  /** Konuşma denetiminde yalnız medya çözümleme sınırı değiştirilebilir. */
  analyzeVoice?: VoiceMeasure;
  /** Klibin son karesini çıkarır (kimlik denetimi); testlerde ffmpeg yerine sahte verilir. */
  clipFrame?: typeof clipLastFrame;
  fontFetch?: typeof fetch;
}

export interface RunEpisodeOptions {
  /** Bu aşamaya kadar (dahil) çalış. */
  until?: Stage;
  /** Bu aşamadan itibaren yeniden çalıştır (önceki çıktıları sil). */
  from?: Stage;
  /** Sadece bu aşamayı yeniden çalıştır; diğer aşamalara dokunma (ör. stili yenile, senaryoyu koru). */
  only?: Stage;
  signal?: AbortSignal;
}

const EXT: Record<string, string> = { "audio/mpeg": "mp3", "audio/wav": "wav", "audio/ogg": "ogg" };

/**
 * Her keyframe'e eklenen kompozisyon kuralları. Tarihî/minyatür stillerde modeller kenarlıklı
 * sayfa veya çok panelli düzen üretebiliyor (gerçek denemede bulundu); video karesi tek ve tam olmalı.
 */
export const FRAME_RULES =
  "Single full-bleed cinematic frame filling the entire canvas edge to edge, one moment from one camera angle. No borders, no frames, no panels, no comic layout, no collage, no inset images, no split screen, no diptych, no page or paper margins. No text, no letters, no signs with writing, no watermark.";
const FRAME_NEGATIVE =
  "border, frame, panel, comic layout, collage, inset, split screen, diptych, page margin, text, letters, writing, watermark";

/** Gerçek kişinin benzerlik kaydının kütüphane anahtarı: referans sorgusundan (stil ve bölümden bağımsız). */
export function likenessKey(query: string): string {
  return `library/likeness/${createHash("sha256").update(query.trim().toLowerCase()).digest("hex").slice(0, 32)}.json`;
}

export class EpisodePipeline {
  /** Günlük satırı: çevrilebilir mesaj (`msg(...)`) ya da düz metin; CLI'ye Türkçesi gider. */
  private readonly log: (text: Text) => void;
  /** Henüz duruma yazılmamış günlük satırları; bir sonraki save() ile kalıcı olur. */
  private pending: ActivityEntry[] = [];
  private currentStage?: Stage;
  /** Kayıtlar sıraya konur: paralel alt adımlar eski durumu yenisinin üstüne yazmasın. */
  private saving: Promise<void> = Promise.resolve();

  /** Kullanıcının model seçimi; her çalıştırmanın başında depodan okunur (Stüdyo'da değişince sonraki çalıştırmada geçerli). */
  private models: ModelSettings = {};
  /** Tanımlı ACP ajanları; model seçimiyle birlikte okunur. */
  private acp: AcpBackend[] = [];
  /** Tanımlı OpenAI uyumlu sağlayıcılar; model seçimiyle birlikte okunur. */
  private openaiProviders: OpenAiProviderConfig[] = [];
  /** Görev yönlendirmesinden gelen yedek modeller (ajan rolü → sıralı liste). */
  private fallbacks: Record<string, string[]> = {};
  private get agentDeps(): AgentDeps {
    // Testlerin verdiği ajanlar (deps.agentDeps.acp / openaiProviders) depodakileri ezer.
    return {
      acp: this.acp,
      openaiProviders: this.openaiProviders,
      fallbacks: this.fallbacks,
      ...this.deps.agentDeps,
      // Çağıranın açıkça verdiği (iş başına) modeller depodaki ayar ve yönlendirmeyi ezer.
      models: { ...this.models, ...this.deps.agentDeps?.models },
    };
  }

  private agentOverridesFor(state: EpisodeState): ModelSettings {
    const accepted: ModelSettings = {};
    const raw = state.input.agentModels as unknown;
    const overrides = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : undefined;
    if (overrides) {
      for (const [role, value] of Object.entries(overrides)) {
        let valid = false;
        if (Object.hasOwn(AGENT_ROLES, role) && typeof value === "string") {
          if (isClaudeModel(value)) valid = true;
          else {
            const acpChoice = parseAcpChoice(value);
            const backend = acpChoice && this.acp.find((candidate) => candidate.id === acpChoice.backend);
            if (backend && acpAllowed(backend, allowedAcpCommands()) && [...backend.models, ...backend.custom].some((model) => model.id === acpChoice!.model)) {
              valid = true;
            } else {
              const openaiChoice = parseOpenAiChoice(value);
              valid = Boolean(openaiChoice && isOpenAiModelAllowed(openaiChoice, this.openaiProviders));
            }
          }
        }
        if (valid) accepted[role as AgentRole] = value as ModelSetting;
        else this.log(msg("log.agent.overrideDropped", { agent: sanitizeWorkText(role, 60), model: sanitizeWorkText(String(value), 100) }));
      }
    } else if (raw !== undefined) {
      this.log(msg("log.agent.overrideDropped", { agent: "?", model: sanitizeWorkText(String(raw), 100) }));
    }
    state.input.agentModels = Object.keys(accepted).length ? accepted as EpisodeInput["agentModels"] : undefined;
    return accepted;
  }

  private agentDepsFor(state: EpisodeState): AgentDeps {
    return { ...this.agentDeps, models: { ...this.agentDeps.models, ...this.agentOverridesFor(state) } };
  }

  constructor(private readonly deps: PipelineDeps) {
    this.log = (text) => {
      const message = redactSecrets(trText(text));
      deps.log?.(message);
      this.pending.push({
        at: new Date().toISOString(),
        stage: this.currentStage,
        level: levelOf(message),
        msg: message.trim(),
        ...(typeof text === "string" ? {} : { text: redactMsg(text) }),
      });
    };
  }

  private stateKey = (id: string) => `episodes/${id}/state.json`;

  /** Yeni bölüm; bankadan karakter seçildiyse bölüm onların stiline geçer. */
  async create(input: EpisodeInput): Promise<EpisodeState> {
    const state = newEpisodeState(await withBankChoice(this.deps.store, input));
    await this.save(state);
    return state;
  }

  /**
   * Footage bölümü: kullanıcının dosyaları (yerel yollar) bölümün klasörüne eklenir, sonra durum yazılır. Ekleme yarıda
   * düşerse yüklenen dosyalar silinir (bölüm listede görünmez, artık dosya kalmaz).
   */
  async createFootage(input: EpisodeInput, files: { name: string; path: string }[]): Promise<EpisodeState> {
    checkFootageInput({ targetSec: input.targetSec, footage: { sources: files } });
    const state = newEpisodeState({ ...input, footage: { ...input.footage!, sources: [] } });
    try {
      await addFootageSources(this.deps.store, state, files, async (path) => new Uint8Array(await readFile(path)));
    } catch (e) {
      await deletePrefix(this.deps.store, `assets/footage/${state.id}/`);
      throw e;
    }
    await this.save(state);
    return state;
  }

  /**
   * Hareketli grafik filmi bölümü: kullanıcının görselleri (yerel yollar: logo, ekran görüntüsü) bölüme eklenir, sonra
   * durum yazılır. Ekleme yarıda düşerse eklenen görseller silinir.
   */
  async createMotion(input: EpisodeInput & { motion: MotionInput }, files: { name: string; path: string }[] = []): Promise<EpisodeState> {
    checkMotionInput({ targetSec: input.targetSec, motion: { ...input.motion, images: [], pending: files.map((f) => ({ key: f.path, name: f.name })) } });
    const state = newEpisodeState({ ...input, motion: { ...input.motion, images: [] } });
    try {
      for (const f of files) await addMotionImage(this.deps.store, state, f.name, new Uint8Array(await readFile(f.path)));
    } catch (e) {
      await deletePrefix(this.deps.store, `assets/motion/${state.id}/`);
      throw e;
    }
    await this.save(state);
    return state;
  }

  /** YouTube analiz bölümü: adres doğrulanmış girdiyle (youtubeInput) açılır; indirme ve analiz çalıştırmada. */
  async createYoutube(input: EpisodeInput & { youtube: YoutubeInput }): Promise<EpisodeState> {
    const state = newEpisodeState(input);
    await this.save(state);
    return state;
  }

  /** Analizin seçilen adaylarından Short bölümleri (youtube-shorts.ts). */
  createYoutubeShorts(analysisId: string, picks: string[], opts: ShortOptions = {}): Promise<EpisodeState[]> {
    return createYoutubeShorts(this.deps.store, analysisId, picks, opts);
  }

  async load(id: string): Promise<EpisodeState> {
    const state = await getJson<EpisodeState>(this.deps.store, this.stateKey(id));
    if (!state) throw new LocalizedError(msg("err.episode.notFound", { id }));
    return state;
  }

  async save(state: EpisodeState): Promise<void> {
    if (state.id === CHARACTER_BANK_ID) return;
    if (this.pending.length) {
      state.activity = [...(state.activity ?? []), ...this.pending.splice(0)].slice(-ACTIVITY_LIMIT);
    }
    state.heartbeatAt = new Date().toISOString();
    const write = this.saving.then(async () => {
      await new EpisodeRepo(this.deps.store).save(state);
    });
    this.saving = write.catch(() => {});
    await write;
  }

  /**
   * Karakter bankasına konudan bağımsız karakter çizer (sunucu, bilim insanı, çocuk…): bölüm karakteri gibi plan →
   * çizim → kalite kapısı → kütüphane, ama bir bölüme bağlı değil. Kapıdan geçemezse AssetRejectedError.
   */
  async createBankCharacter(o: {
    name: string;
    description: string;
    role?: string;
    pack: string;
    lineStyle?: LineStyle;
    reference?: string;
    referenceIdentity?: string;
    referenceImages?: AgentImage[];
    /** Kullanıcının örnek görselleri (yalnız esin) ve önbellek kimliği. */
    examples?: AgentImage[];
    exampleIdentity?: string;
    /** Kapıdan geçemezse çizimin yanına yazılan istek (düzeltme çizimi ve karaktere bağlama bunu okur). */
    request?: Partial<Omit<DrawingRequest, "at">>;
    /** Düzeltme: reddedilen çizimin üstünden, aynı anahtara. */
    resume?: DrawingResume;
  }): Promise<LibraryCharacter> {
    await this.loadAgentSettingsNow();
    const state = virtualState(CHARACTER_BANK_ID, o.pack, o.name, o.lineStyle);
    // Düzeltmede çizimin ilk seçilen modelleri sürer; bu çalıştırmaya verilen seçim (--models) yine üstündür.
    if (o.request?.agentModels) state.input.agentModels = { ...o.request.agentModels, ...this.deps.agentDeps?.models };
    // Büyük fotoğraflar sağlayıcı sınırına takılmasın (kart görselleriyle aynı küçültme).
    const examples = o.examples && (await Promise.all(o.examples.map(async (image) => {
      const { bytes, mimeType } = await shrinkRef(image.data);
      return { mimeType, data: bytes };
    })));
    let ref: AssetRef;
    try {
      ref = await this.designAsset(state, "concept", { kind: "character", name: o.name, description: o.description, reference: o.reference, referenceIdentity: o.referenceIdentity, referenceImages: o.referenceImages, examples, exampleIdentity: o.exampleIdentity, resume: o.resume });
    } catch (e) {
      // Sanal bölümün durumu kaydedilmez: puanlar ve istek reddedilen çizimin yanında kalır.
      const check = Object.values(state.assetChecks ?? {}).find((c) => c.rejectedKey);
      if (check) await recordRejectedDrawing(this.deps.store, { ...check, rejectedKey: check.rejectedKey! }, { ...o.request, at: new Date().toISOString(), role: o.role?.trim() || undefined, notes: o.request?.notes ?? [] });
      throw e;
    }
    const meta = VectorAssetMeta.parse(await getJson(this.deps.store, `${ref.key}.json`));
    await putJson(this.deps.store, `${ref.key}.json`, { ...meta, identity: { ...meta.identity!, role: o.role?.trim() || undefined, bank: true } });
    return (await listLibraryCharacters(this.deps.store)).find((c) => c.key === ref.key)!;
  }

  /**
   * Hazır, iskeletli bir SVG karakteri bankaya alır. Çizim yeniden çizilmez ve değiştirilmez (yalnız temizlenir, düz
   * arka planı atılır); iskelet parçaları, 400×800 tuval ve aynı kalite kapısı aranır. Kapıdan geçemeyen çizim öbür
   * banka çizimleri gibi reddedilenlerde durur (insan kararıyla kullanılabilir). Aynı dosya yeniden alınırsa kapı
   * yeniden çalışmaz, yalnız kimlik bilgisi ve sesler güncellenir.
   */
  async importBankCharacter(o: {
    name: string;
    description: string;
    role?: string;
    pack: string;
    lineStyle?: LineStyle;
    svg: string;
    /** Gerçek boy (metre). */
    height?: number;
    voices?: VoicesByLang;
  }): Promise<LibraryCharacter> {
    await this.loadAgentSettingsNow();
    const state = virtualState(CHARACTER_BANK_ID, o.pack, o.name, o.lineStyle);
    const lineStyle = lineStyleOf(state);
    const clean = sanitizeSvg(o.svg);
    const svg = stripBackdrop(clean, svgSize(clean));
    const box = /viewBox="([^"]*)"/.exec(svg)?.[1]?.trim().split(/[\s,]+/).map(Number).join(" ");
    if (box !== `0 0 ${RIG.width} ${RIG.height}`) throw new LocalizedError(msg("err.bank.importSize", { size: box ?? "-" }));
    const missing = RIG.required.filter((id) => !svg.includes(`id="${id}"`));
    if (missing.length) throw new LocalizedError(msg("err.asset.rigMissing", { parts: missing.join(", ") }));
    const hash = createHash("sha256").update(JSON.stringify(["import", o.pack, lineStyle, svg])).digest("hex").slice(0, 32);
    const key = `library/vector/character/${hash}.svg`;
    const proportion = stylePackOf(o.pack)?.proportion;
    const stored = VectorAssetMeta.safeParse((await getJson(this.deps.store, `${key}.json`)) ?? {}).data;
    const role = o.role?.trim() || undefined;
    const identity = {
      name: o.name,
      description: o.description,
      pack: o.pack,
      artStyle: state.style!.artStyle,
      lineStyle,
      episodes: stored?.identity?.episodes ?? [],
      role,
      bank: true,
      mascotOf: stored?.identity?.mascotOf ?? [],
      voices: o.voices ?? stored?.identity?.voices,
    };
    const meta = { realHeight: o.height ?? 1.7, grounded: true, ...(proportion ? { proportion } : {}) };
    let check = stored?.check?.passed ? stored.check : undefined;
    if (!check) {
      const brief: AssetBrief = { kind: "character", name: o.name, description: o.description, lineStyle };
      const res = await this.gateCheck(state, "concept", brief, svg, undefined);
      check = {
        kind: "character",
        name: o.name,
        guess: res.guess,
        recognizable: res.scores.recognizable,
        limbs: res.scores.limbs,
        passed: gatePasses("character", res.scores),
        defects: res.defects,
        attempts: 1,
        sources: [],
        refs: [],
      };
      if (!check.passed) {
        const rejectedKey = key.replace(/\.svg$/, ".rejected.svg");
        await this.deps.store.put(rejectedKey, new TextEncoder().encode(svg), "image/svg+xml");
        await putJson(this.deps.store, `${rejectedKey}.json`, { ...meta, identity });
        await recordRejectedDrawing(this.deps.store, { ...check, rejectedKey }, { at: new Date().toISOString(), role, notes: [] });
        throw new LocalizedError(msg("err.bank.importRejected", { name: o.name, score: scoreText("character", res), defects: res.defects.join("; ") || "-", id: hash }));
      }
      this.log(msg("log.bank.imported", { name: o.name, score: scoreText("character", res) }));
    }
    await this.deps.store.put(key, new TextEncoder().encode(svg), "image/svg+xml");
    await putJson(this.deps.store, `${key}.json`, { ...meta, check, identity });
    return (await listLibraryCharacters(this.deps.store)).find((c) => c.key === key)!;
  }

  /**
   * "Notla düzelt": reddedilen banka çizimini son denemesi ve kusurlarıyla sürdürür (baştan çizmez). Kapı eşikleri
   * aynıdır; geçemezse kayıt yeni en iyi denemeyle yenilenir, notlar birikir.
   */
  async fixBankDrawing(id: string, note?: string): Promise<{ character: LibraryCharacter; characterId?: string }> {
    const drawing = await readDrawing(this.deps.store, id);
    if (!drawing) throw new LocalizedError(msg("err.bank.drawingNotFound", { id }));
    if (drawing.accepted) throw new LocalizedError(msg("err.bank.drawingAccepted"));
    const svg = await this.deps.store.get(drawing.svgKey);
    const request: Partial<DrawingRequest> = drawing.request ?? {};
    const added = note?.trim();
    if (added && added.length > BANK_NOTE_MAX) throw new LocalizedError(msg("err.bank.noteTooLong", { length: added.length, max: BANK_NOTE_MAX }));
    const notes = [...(request.notes ?? []), ...(added ? [added] : [])];
    const images = async (entries: DrawingRequest["references"]) =>
      entries && Promise.all(entries.map(async ({ key, mimeType }) => {
        const data = await this.deps.store.get(key);
        if (!data) throw new LocalizedError(msg("err.character.referenceImageMissing", { id: key }));
        return { mimeType, data };
      }));
    const character = await this.createBankCharacter({
      name: drawing.name,
      description: drawing.description,
      role: drawing.role,
      pack: drawing.pack!,
      lineStyle: drawing.lineStyle,
      reference: drawing.reference,
      referenceImages: await images(request.references),
      referenceIdentity: identityOf(request.references),
      examples: await images(request.examples),
      exampleIdentity: identityOf(request.examples),
      request: { ...request, notes },
      resume: { key: drawingKey(id), svg: new TextDecoder().decode(svg!), guess: drawing.check?.guess, defects: drawing.check?.defects ?? [], notes, limbs: drawing.check?.limbs ?? undefined },
    });
    return { character, characterId: request.characterId };
  }

  /**
   * Stil örnekleri: her paket için bir karakter ve bir mekân (yeni bölüm formunun önizlemesi). Bölümlerde çizilmiş
   * olan alınır (ücretsiz); eksik karakter bankaya sunucu olarak, eksik mekân kütüphaneye çizilir (Claude + kapı).
   * Kapıdan geçemeyen örnek atlanır, öteki paketler sürer; her paketten sonra dizin kaydedilir.
   */
  async drawStyleSamples(packIds: string[] = []): Promise<StyleSamples> {
    await this.loadAgentSettingsNow();
    const packs = packIds.length ? packIds : STYLE_PACKS.map((p) => p.id);
    for (const id of packs) if (!stylePackOf(id)) throw new LocalizedError(msg("err.bank.badPack", { pack: id }));
    const all = await loadStyleSamples(this.deps.store);
    const found = await existingSamples(this.deps.store);
    // Paketler paralel çizilir; dizin sırayla yazılır ki eşzamanlı kayıtlar birbirini ezmesin.
    let saving: Promise<unknown> = Promise.resolve();
    await mapLimit(packs, this.deps.concurrency ?? 3, async (pack) => {
      const prev = all[pack];
      if (prev?.character && prev.background) return;
      const sample: StyleSample = { source: "library", ...found[pack], ...prev, at: new Date().toISOString() };
      if (!sample.character) {
        try {
          const brief = SAMPLE_BRIEF.character;
          sample.character = (await this.createBankCharacter({ name: brief.name, description: brief.description, role: brief.role, pack })).key;
          sample.source = "drawn";
        } catch (e) {
          this.log(msg("log.samples.failed", { pack, what: SAMPLE_BRIEF.character.name, error: errorText(e) }));
        }
      }
      if (!sample.background) {
        try {
          const brief = SAMPLE_BRIEF.background;
          sample.background = (await this.designAsset(virtualState(STYLE_SAMPLES_ID, pack, brief.name), "concept", { kind: "background", ...brief })).key;
          sample.source = "drawn";
        } catch (e) {
          this.log(msg("log.samples.failed", { pack, what: SAMPLE_BRIEF.background.name, error: errorText(e) }));
        }
      }
      if (!sample.character && !sample.background) return;
      all[pack] = sample;
      await (saving = saving.then(() => putJson(this.deps.store, STYLE_SAMPLES_KEY, all)));
      this.log(msg("log.samples.done", { pack, source: sample.source }));
    });
    // 3D paketlerde örnek karakterin figürü ve önizlemesi: galeri SVG yerine figürü gösterir.
    const figured: string[] = [];
    for (const pack of packs) {
      const key = all[pack]?.character;
      const finish = stylePackOf(pack)!.figure;
      if (!key || !finish) continue;
      const identity = VectorAssetMeta.parse(await getJson(this.deps.store, `${key}.json`)).identity;
      const brief = { name: identity?.name ?? SAMPLE_BRIEF.character.name, description: identity?.description ?? SAMPLE_BRIEF.character.description };
      if (await this.ensureFigure(virtualState(STYLE_SAMPLES_ID, pack, brief.name), "concept", key, brief.name, brief.description, finish)) figured.push(pack);
    }
    if (figured.length) {
      const previews = await this.figurePreviews(figured.map((pack) => all[pack]!.character!));
      for (const pack of figured) all[pack]!.figure = previews[all[pack]!.character!];
      await saving;
      await putJson(this.deps.store, STYLE_SAMPLES_KEY, all);
    }
    return all;
  }

  async run(id: string, opts: RunEpisodeOptions = {}): Promise<EpisodeState> {
    const release = await acquireLock(this.deps.store, id);
    try {
      return await this.runLocked(id, opts);
    } finally {
      await release().catch(() => {});
    }
  }

  /**
   * Kullanıcının açık yeniden yazma isteği: yalnız senaryo; sonraki onaylar ve aşamalar yeniden açılır. note verilirse
   * (CLI `--note`) kaydedilir; verilmezse Stüdyo'nun önceden kaydettiği not (`scriptNote`) kullanılır. Notla yazmada senarist
   * mevcut senaryodan başlar; ders kitabı ve kaynaklar aynen gider.
   */
  async rewriteScript(id: string, signal?: AbortSignal, note?: string): Promise<EpisodeState> {
    const release = await acquireLock(this.deps.store, id);
    try {
      const state = await this.load(id);
      if (!state.story) throw new LocalizedError(msg("err.missing", { what: "story" }));
      if (note !== undefined) setScriptNote(state, note);
      state.approvals = {};
      delete state.waitingFor;
      delete state.scriptDraft;
      invalidateFrom(state, "script");
      await this.save(state);
      return await this.runLocked(id, { only: "script", signal });
    } finally { await release(); }
  }

  /** Videonun dilini değiştirir (CLI `episode set-lang`): hikâye kalır, senaryo yeni dilde yazılır, senaryo onayında durulur. Onaydan sonra reddeder. */
  async setLang(id: string, lang: string, signal?: AbortSignal): Promise<EpisodeState> {
    const release = await acquireLock(this.deps.store, id);
    try {
      const state = await this.load(id);
      if (!setLang(state, lang)) return state;
      await this.save(state);
      return await this.runLocked(id, { until: "script", signal });
    } finally { await release(); }
  }

  /** Analyze an existing main export without rerendering, generating media or invoking an agent. */
  async auditRender(id: string, target: "main" | "short" = "main"): Promise<EpisodeState> {
    const release = await acquireLock(this.deps.store, id);
    try {
      const state = await this.load(id);
      if (target !== "main" && target !== "short") throw new Error("Unknown export target");
      if (target === "short" ? !state.short : !state.render || (!state.render.auditRanges?.length && !state.timeline)) throw new LocalizedError(msg("err.missing", { what: target === "short" ? "short" : "timeline/render" }));
      await this.auditExport(state, target);
      return state;
    } finally {
      await release().catch(() => {});
    }
  }

  /** Mevcut konuşma dosyalarını inceler; üretim aşaması veya ücretli çağrı çalıştırmaz. */
  async auditVoice(id: string): Promise<EpisodeState> {
    const release = await acquireLock(this.deps.store, id);
    try {
      const state = await this.load(id);
      state.voiceAudit = await collectVoiceAudit(state, this.deps.store, this.deps.analyzeVoice ?? measureVoiceAudio);
      await this.save(state);
      return state;
    } finally { await release(); }
  }

  async compareStyle(id: string): Promise<EpisodeState> {
    const release = await acquireLock(this.deps.store, id);
    try {
      const state = await this.load(id);
      await this.compareStyleExport(state);
      return state;
    } finally { await release().catch(() => {}); }
  }

  private async compareStyleExport(state: EpisodeState): Promise<void> {
    const render = state.render;
    if (!render?.styleReference || !render.styleSampling) throw new LocalizedError(msg("err.missing", { what: "render/style reference" }));
    render.styleComparison = await compareRenderedStyle({ episodeId: state.id, store: this.deps.store,
      render: { ...render, styleReference: render.styleReference, styleSampling: render.styleSampling } });
    await this.save(state);
  }

  private async auditExport(state: EpisodeState, target: "main" | "short" = "main"): Promise<void> {
    const render = target === "short" ? state.short! : state.render!;
    render.audit = pendingRenderAudit();
    await this.save(state);
    this.log(msg("log.audit.start"));
    render.audit = await collectRenderAudit({ episodeId: state.id, render, target, timeline: target === "main" ? state.timeline : undefined, store: this.deps.store, analyze: this.deps.analyzeRender });
    this.log(msg("log.audit.done", { findings: render.audit.findingsCount, status: render.audit.status }));
    await this.save(state);
  }

  /** Kayıtlı ajan modelleri, görev yönlendirmesi, ACP ve OpenAI uyumlu sağlayıcıları okur (bölüm dışı işler de aynı ayarı kullanır). */
  private async loadAgentSettingsNow(): Promise<void> {
    ({ models: this.models, acp: this.acp, openaiProviders: this.openaiProviders, fallbacks: this.fallbacks } = await loadAgentSettings(this.deps.store));
  }

  private async runLocked(id: string, opts: RunEpisodeOptions): Promise<EpisodeState> {
    const state = await this.load(id);
    delete state.stoppedAt;
    await this.loadAgentSettingsNow();
    const overrides = this.agentOverridesFor(state);
    const firstStage = opts.only ?? STAGES.find((stage) => !state.done[stage]) ?? "clips";
    this.currentStage = firstStage;
    logWorkModelChoices((entry) => this.log(entry.text), firstStage, state.input.providerId, overrides);
    this.currentStage = undefined;
    await this.save(state);
    const chosen = Object.entries(this.models);
    if (chosen.length) this.log(msg("log.run.models", { list: chosen.map(([role, model]) => `${role} → ${model}`).join(", ") }));
    if (opts.only) {
      // Tek aşama da içeriği yeniden üretir: onun onayladığı kapılar sonraki çalıştırmada yeniden sorulur.
      // Kadro aşaması kendisi karar verir: kadro değişmediyse konsept onayı kalır.
      if (opts.only !== "cast") dropApprovalsFrom(state, opts.only);
      this.currentStage = opts.only;
      this.log(`▶ ${opts.only} (sadece)`);
      await this.runStage(state, opts.only, opts);
      return state;
    }
    if (opts.from) {
      invalidateFrom(state, opts.from);
      // Eski tutar sorusu eski içeriğe göreydi: ücretli adıma gelince güncel tutarla yeniden sorulur.
      delete state.costRequest;
      if (state.waitingFor === "cost") delete state.waitingFor;
      await this.save(state);
    }
    const last = opts.until ? STAGES.indexOf(opts.until) : STAGES.length - 1;

    for (const stage of STAGES.slice(0, last + 1)) {
      if (state.done[stage]) continue;
      if (opts.signal?.aborted) {
        state.stoppedAt = new Date().toISOString();
        await this.save(state);
        throw opts.signal.reason;
      }
      const gate = gateBefore(stage);
      if (gate && !isApproved(state, gate)) {
        state.waitingFor = gate;
        this.log(`⏸ onay bekleniyor: ${gate}`);
        await this.save(state);
        return state;
      }
      this.currentStage = stage;
      this.log(`▶ ${stage}`);
      if (!(await this.runStage(state, stage, opts))) return state;
    }
    return state;
  }

  /** Harcama onayı yok ya da tavan aşılacak: tutarı yazıp işi bekletir. Onaylanınca aşama kaldığı yerden sürer. */
  private async askCost(state: EpisodeState, stage: Stage, error: CostApprovalRequiredError, retry?: string[], trialClip = false): Promise<void> {
    const remaining = trialClip ? { usd: error.estimateMicros / 1_000_000, unknownProviders: [...error.unknownProviders] } : await remainingPaid(state, this.deps.gateway, stage);
    state.costRequest = { ...costRequestOf(error, { ...remaining, stage }), ...(retry ? { retry } : {}), ...(trialClip ? { trial: true } : {}) };
    state.waitingFor = "cost";
    const { usd: asked, unknownProviders } = state.costRequest;
    this.log(msg("log.cost.waiting", { usd: spendLabel(usd(asked), !asked && unknownProviders.length > 0), provider: state.costRequest.providerId }));
    await this.save(state);
  }

  /** Aşamayı çalıştırır; süresini ve (varsa) hatasını kalıcı olarak bölüm durumuna yazar. */
  private async runStage(state: EpisodeState, stage: Stage, opts: RunEpisodeOptions): Promise<boolean> {
    const attempts = await openAttempts(this.deps.store, attemptsKey(state));
    const started = Date.now();
    this.currentStage = stage;
    state.stats = { ...state.stats, [stage]: { startedAt: new Date(started).toISOString() } };
    delete state.lastError;
    delete state.renderPct;
    // Eski soru: aşama yeniden deneniyor; hâlâ onay gerekiyorsa güncel tutarla yeniden sorulur.
    delete state.costRequest;
    if (state.waitingFor === "cost") delete state.waitingFor;
    if (stage === "render" && state.render) delete state.render.audit;
    await this.save(state);
    const finish = () => {
      state.stats![stage] = { ...state.stats![stage]!, endedAt: new Date().toISOString(), durationMs: Date.now() - started };
    };
    try {
      const run = state.input.youtube ? this.youtube[stage] : ((state.input.footage ? this.footage[stage] : state.input.motion ? this.motion[stage] : undefined) ?? this.stages[stage]);
      await observeAttempts(attempts, stage, () => run(state, opts));
      opts.signal?.throwIfAborted();
      await attempts.settle();
      // Newly planned shot ids can describe different content; prior explicit image choices need a new review.
      if (stage === "shots") delete state.archives;
    } catch (e) {
      await attempts.settle();
      finish();
      if (opts.signal?.aborted) {
        state.stoppedAt = new Date().toISOString();
        attempts.add({ stage, durationMs: Date.now() - started, outcome: "stopped" });
        await attempts.settle();
        await this.save(state);
        throw e;
      }
      if (e instanceof CostApprovalRequiredError) {
        // Tek aşama istendiyse (ör. konsepti yeniden üret) onaydan sonra yine o aşama çalışır.
        await this.askCost(state, stage, e, opts.only ? ["episode", "run", state.id, "--only", stage] : undefined);
        this.currentStage = undefined;
        return false;
      }
      const text = maskSecrets(errorText(e));
      state.lastError = { stage, message: trText(text), ...(typeof text === "string" ? {} : { text }), at: new Date().toISOString() };
      this.pending.push({ at: state.lastError.at, stage, level: "error", msg: state.lastError.message, ...(state.lastError.text ? { text: state.lastError.text } : {}) });
      await this.save(state);
      throw e;
    }
    finish();
    state.done[stage] = new Date().toISOString();
    this.pending.push({ at: state.done[stage]!, stage, level: "stage", msg: `✓ ${stage} (${((Date.now() - started) / 1000).toFixed(0)} sn)` });
    await this.save(state);
    this.currentStage = undefined;
    return true;
  }

  // ---------------- yardımcılar ----------------

  private brief(state: EpisodeState): EpisodeBrief {
    const { topic, lang, targetSec, styleHint } = state.input;
    // Çizim videosunda yazar motorun canlandırabildiğini bilir (staging-limits.ts).
    return { topic, lang, targetSec, styleHint, ...(motionModeOf(state.input) === "vector" ? { stagingLimits: true } : {}) };
  }

  private async agent<T>(state: EpisodeState, stage: Stage, call: Promise<AgentResult<T>>): Promise<T> {
    let res: AgentResult<T>;
    try {
      res = await call;
    } catch (e) {
      // Başarısız çağrı da ödendi (tur sınırı, şemaya uymayan çıktı): maliyeti görünmezse Claude harcaması eksik kalır.
      if (e instanceof AgentError && e.costUsd > 0) {
        state.agentCostUsd += e.costUsd;
        this.log(msg("log.agent.failed", { agent: e.agent ?? "?", cost: e.costUsd.toFixed(3) }));
        // Yedek zinciri düştüyse her model kendi satırına yazılır.
        for (const spent of agentSpendOf(e)) {
          await this.deps.ledger.record({
            at: new Date().toISOString(),
            episodeId: state.id,
            stage,
            // Ajan adı defterde: günlüğün son 400 satırı dışında da ajan başına maliyet görülebilsin.
            refId: spent.agent ?? e.agent,
            providerId: `claude:${spent.model}`,
            capability: "llm",
            estimateMicros: usd(spent.costUsd),
            cacheHit: false,
            requestHash: `${stage}:${state.id}`,
            error: e.message.slice(0, 300),
          });
        }
      }
      throw e;
    }
    state.agentCostUsd += res.costUsd;
    this.log(
      msg("log.agent.done", { name: res.name, model: res.model.replace(/^claude-/, ""), cost: res.costUsd.toFixed(3), sec: (res.durationMs / 1000).toFixed(0) }),
    );
    // Uzun aşamalarda (senaryo, sahne planı) her ajan çağrısı Stüdyo'da anında görünsün.
    await this.save(state);
    const spending = agentSpendOf(res);
    for (const [index, spent] of spending.entries()) {
      await this.deps.ledger.record({
        at: new Date().toISOString(),
        episodeId: state.id,
        stage,
        refId: res.name,
        providerId: `claude:${spent.model}`,
        capability: "llm",
        estimateMicros: usd(spent.costUsd),
        cacheHit: false,
        requestHash: `${stage}:${state.id}`,
        // Süre sonucu veren (son) modelindir.
        ...(index === spending.length - 1 ? { durationMs: res.durationMs } : {}),
      });
    }
    return res.data;
  }

  private runOptions(state: EpisodeState, stage: Stage, signal?: AbortSignal, refId?: string, clip = false): RunOptions {
    // Hareket notlu videoda resim ve ses onayının artanı klibe harcanmaz: ağ geçidi ücretli klipten önce yeniden sordurur.
    return {
      policy: { tier: state.input.tier },
      episodeId: state.id,
      stage,
      refId,
      ...episodeSpendLimits(state, stage === "clips" || clip, refId),
      holdUnknown: true,
      signal,
    };
  }

  private aspect(state: EpisodeState): AspectRatio {
    const { width, height } = state.input;
    return width === height ? "1:1" : width > height ? "16:9" : "9:16";
  }

  private async bytes(key: string): Promise<Uint8Array> {
    const b = await this.deps.store.get(key);
    if (!b) throw new LocalizedError(msg("err.store.missing", { key }));
    return b;
  }

  /**
   * Seçilen karakter/mekân görsellerini referans olarak hazırlar ve prompt'a sıralarını yazar.
   * Tutarlılığın asıl kaynağı budur: her kare aynı referanslardan çizilir.
   */
  private async references(
    state: EpisodeState,
    characterIds: string[] = [],
    locationId?: string,
  ): Promise<{ refs: RefInput[]; text: string }> {
    const selected = state.concept?.selected ?? {};
    const aliases = castAliases(state.cast?.characters ?? []);
    const entries: { ref: AssetRef; label: string; role: RefInput["role"] }[] = [];
    for (const id of characterIds.slice(0, 3)) {
      const c = state.cast?.characters.find((x) => x.id === id);
      const ref = selected[id];
      if (c && ref) entries.push({ ref, role: "character", label: `${aliases.get(id)} (character: keep face, hair, body and clothing exactly as in the reference)` });
    }
    const loc = locationId ? state.cast?.locations.find((x) => x.id === locationId) : undefined;
    const locRef = locationId ? selected[locationId] : undefined;
    if (loc && locRef) entries.push({ ref: locRef, role: "location", label: `${loc.name} (location: keep architecture, materials and props)` });

    const refs = await Promise.all(
      entries.map(async (e) => ({ role: e.role, bytes: await this.bytes(e.ref.key), mimeType: e.ref.mimeType })),
    );
    const text = entries.length
      ? `Reference images in order: ${entries.map((e, i) => `[${i + 1}] ${e.label}`).join("; ")}. Match the references' art style exactly.`
      : "";
    return { refs, text };
  }

  /** Kimlik kartlı karakterin kartı (bölüm boyunca bir kez yüklenir). */
  private cardCache = new Map<string, Promise<CardCharacter>>();
  private cardOf(characterId: string): Promise<CardCharacter> {
    let card = this.cardCache.get(characterId);
    if (!card) {
      card = loadCardCharacter(this.deps.store, characterId);
      this.cardCache.set(characterId, card);
      card.catch(() => this.cardCache.delete(characterId));
    }
    return card;
  }

  /** Görsel modelinin (yönlendirmedeki ilk sağlayıcının) referans sınırı; öğrenilemezse varsayılan. */
  private async refLimit(state: EpisodeState, stage: Stage, refId: string, signal?: AbortSignal): Promise<number> {
    const gateway = this.deps.gateway;
    if (typeof gateway.refLimit !== "function") return DEFAULT_REF_LIMIT;
    const run = this.runOptions(state, stage, signal, refId);
    const providerId = state.input.providerId;
    const limit = await gateway.refLimit(
      { capability: "i2i_multiref", quality: state.input.tier === "premium" ? "hero" : "standard", prompt: "", aspectRatio: this.aspect(state), ...(providerId ? { providerId } : {}) },
      run.policy,
    );
    return limit ?? DEFAULT_REF_LIMIT;
  }

  /**
   * Çekimin referansları. Kadroda kimlik kartlı karakter yoksa eski davranış (seçili konsept görselleri); varsa kartın
   * görselleri çekime ve sağlayıcı sınırına göre seçilir (card-refs.ts).
   */
  private async shotReferences(
    state: EpisodeState,
    stage: Stage,
    prompt: string,
    characterIds: string[] | undefined,
    locationId: string | undefined,
    refId: string,
    signal?: AbortSignal,
  ): Promise<{ refs: RefInput[]; text: string }> {
    const cards = state.cardCast ?? {};
    const ids = (characterIds ?? []).slice(0, 3);
    if (!ids.some((id) => cards[id])) return this.references(state, characterIds, locationId);
    const aliases = castAliases(state.cast?.characters ?? []);
    const selected = state.concept?.selected ?? {};
    const characters: { alias: string; card: CardCharacter }[] = [];
    for (const id of ids) {
      const c = state.cast?.characters.find((x) => x.id === id);
      if (!c) continue;
      const alias = aliases.get(id)!;
      if (cards[id]) {
        characters.push({ alias, card: await this.cardOf(cards[id]!) });
        continue;
      }
      // Karma kadro: kartsız karakter seçili konsept görseliyle girer.
      const ref = selected[id];
      if (!ref) continue;
      characters.push({ alias, card: { id, name: c.name, description: c.visualDescription, distinctive: [], images: [{ slot: "concept", label: "concept", kind: "view", key: ref.key, mimeType: ref.mimeType, bytes: await this.bytes(ref.key) }] } });
    }
    const loc = locationId ? state.cast?.locations.find((x) => x.id === locationId) : undefined;
    const locRef = locationId ? selected[locationId] : undefined;
    const plan = await planShotRefs({
      characters,
      ...(loc && locRef ? { location: { name: loc.name, bytes: await this.bytes(locRef.key), mimeType: locRef.mimeType } } : {}),
      hint: prompt,
      limit: await this.refLimit(state, stage, refId, signal),
    });
    (state.refPlans ??= {})[refId] = plan.summary;
    this.log(msg("log.card.refs", { shot: refId, mode: plan.summary.mode, sent: plan.summary.sent, limit: plan.summary.limit, items: plan.summary.items.join(", ") }));
    return { refs: plan.refs, text: plan.text };
  }

  /**
   * Kareyi görsel modelle denetler. Denetim yapılamazsa (ajan hatası, büyük dosya) sonuç atlandı olarak kalır;
   * üretim sürer ama kare denetlenmiş adayın önüne geçmez ve sırf bunun için yeniden çizilmez.
   */
  private async inspect(state: EpisodeState, shot: PlannedShotState, frame: AssetRef, attempt: number): Promise<FrameQa> {
    const bytes = await this.bytes(frame.key);
    if (bytes.length > QA_MAX_BYTES) {
      return { score: 0, issues: [], attempts: attempt, passed: false, skipped: "görsel çok büyük" };
    }
    const selected = state.concept?.selected ?? {};
    const cast = (shot.characterIds ?? [])
      .map((id) => state.cast?.characters.find((c) => c.id === id))
      .filter((c) => c !== undefined);
    const refs = await Promise.all(
      cast
        .filter((c) => selected[c.id])
        .map(async (c) => ({ label: c.name, image: { data: await this.bytes(selected[c.id]!.key), mimeType: selected[c.id]!.mimeType } })),
    );
    try {
      const out = await this.agent(
        state,
        "keyframes",
        frameInspector(
          {
            frame: { data: bytes, mimeType: frame.mimeType },
            refs,
            description: shot.description,
            imagePrompt: shot.imagePrompt,
            characters: cast.map((c) => c.name),
            style: state.style,
          },
          this.agentDepsFor(state),
        ),
      );
      return await this.withIdentity(state, shot, frame, bytes, judgeFrame(out, attempt));
    } catch (e) {
      this.log(msg("log.frame.checkFailed", { shot: shot.id, error: errorText(e) }));
      return { score: 0, issues: [], attempts: attempt, passed: false, skipped: "denetim hatası" };
    }
  }

  /** Kimlik kartlı karakterin denetçiye giden sayfası (en uygun iki görünüş yan yana); bölüm boyunca bir kez kurulur. */
  private sheetCache = new Map<string, Promise<AgentImage>>();
  private identitySheet(characterId: string): Promise<AgentImage> {
    let sheet = this.sheetCache.get(characterId);
    if (!sheet) {
      sheet = this.cardOf(characterId).then(async (card) => {
        const views = rankCardImages(card.images, "").slice(0, IDENTITY_CHECK.views);
        const joined = await joinSheet(views.map((v) => v.bytes));
        return { data: joined.bytes, mimeType: joined.mimeType };
      });
      this.sheetCache.set(characterId, sheet);
      sheet.catch(() => this.sheetCache.delete(characterId));
    }
    return sheet;
  }

  /**
   * Kimlik kartlı karakter karedeyse kare puanına kimlik denetimini katar: karakter başına puan; eşiğin altındaki varsa kare
   * geçmez (wrong_character), puan en düşük kimlik puanıyla sınırlanır, düzeltme önerisi birleştirilir. Denetim başarısız
   * olursa kare denetimi olduğu gibi kalır.
   */
  private async withIdentity(state: EpisodeState, shot: PlannedShotState, frame: AssetRef, bytes: Uint8Array, qa: FrameQa): Promise<FrameQa> {
    const cards = state.cardCast ?? {};
    const present = (shot.characterIds ?? []).filter((id) => cards[id]);
    if (!present.length) return qa;
    try {
      const characters = await Promise.all(
        present.map(async (id) => {
          const c = state.cast!.characters.find((x) => x.id === id)!;
          return { name: c.name, description: c.visualDescription.slice(0, 200), sheet: await this.identitySheet(cards[id]!) };
        }),
      );
      const out = await this.agent(state, "keyframes", identityChecker({ frame: { data: bytes, mimeType: frame.mimeType }, characters, description: shot.description }, this.agentDepsFor(state)));
      const identity = out.characters.map((c) => ({ name: c.name, present: c.present, score: c.present ? c.score : 10 }));
      const weak = out.characters.filter((c) => c.present && c.score < IDENTITY_CHECK.passAtLeast);
      const lowest = Math.min(qa.score, ...identity.filter((i) => i.present).map((i) => i.score));
      return {
        ...qa,
        score: lowest,
        identity,
        passed: qa.passed && weak.length === 0,
        issues: [...qa.issues, ...weak.map((c) => ({ type: "wrong_character", detail: `${c.name}: ${c.differences.join("; ") || "does not match the reference sheet"}` }))],
        fix: [qa.fix, weak.length ? out.fix : ""].filter(Boolean).join(". ") || undefined,
      };
    } catch (e) {
      this.log(msg("log.identity.checkFailed", { shot: shot.id, error: errorText(e) }));
      return qa;
    }
  }

  /**
   * Kimlik kartlı karakter içeren çekimde klibin son karesi kimlik denetiminden geçmezse klip atılır, çekim hareketlendirilmiş
   * resim (still) olarak kalır. Denetim çalışmazsa klip korunur.
   */
  private async clipKeepsIdentity(state: EpisodeState, shot: PlannedShotState, file: AssetRef, sec: number): Promise<boolean> {
    if (state.input.qa === false || !(shot.characterIds ?? []).some((id) => state.cardCast?.[id])) return true;
    try {
      const ext = file.key.split(".").pop()!;
      const frame = await (this.deps.clipFrame ?? clipLastFrame)(await this.bytes(file.key), ext, sec);
      const qa = await this.withIdentity(state, shot, { ...file, mimeType: "image/jpeg" }, frame, { score: 10, passed: true, issues: [], attempts: 1 });
      if (qa.passed) return true;
      this.log(msg("log.identity.clipDropped", { shot: shot.id }));
      return false;
    } catch (e) {
      this.log(msg("log.identity.checkFailed", { shot: shot.id, error: errorText(e) }));
      return true;
    }
  }

  // ---------------- vektör modu ----------------

  /** Kütüphane anahtarı: aynı tarif, stil ve çizgi stili için SVG bir kez çizilir, bölümler arasında yeniden kullanılır. */
  private libraryKey(state: EpisodeState, brief: AssetBrief & { lineStyle: LineStyle }): string {
    const style = state.style!;
    const hash = createHash("sha256")
      .update(
        JSON.stringify([
          brief.kind,
          brief.name,
          brief.description,
          brief.variation ?? 0,
          style.artStyle,
          style.palette,
          // Tasarım kuralları değişince (iskelet, oda kabuğu, fizik bilgisi) varlık yeniden çizilir.
          ASSET_VERSION[brief.kind],
          brief.lineStyle,
          // Referanstan çizilenler ayrı anahtar alır; referanssız eski varlıkların anahtarı değişmez.
          ...(brief.reference ? [`ref:${brief.reference.trim().toLowerCase()}`] : []),
          // Kart görselleri, arama sorgusu olmadan da çizim önbelleğini ayırır.
          ...(brief.referenceIdentity ? [`ref-id:${brief.referenceIdentity}`] : []),
          // Örnek görseller değişince eski çizim ve plan kullanılmaz.
          ...(brief.exampleIdentity ? [`ex:${brief.exampleIdentity}`] : []),
        ]),
      )
      .digest("hex")
      .slice(0, 32);
    return `library/vector/${brief.kind}/${hash}.svg`;
  }

  /**
   * Kalite kapısı: çizim PNG'ye çevrilir, önce adı bilmeyen denetçi ne olduğunu söyler, sonra amaçlanan özneyle (ve
   * varsa gerçek referanslarla) puanlanır. Denetim yapılamazsa hata fırlatılır: denetlenmemiş çizim kullanılmaz.
   * Gerçek kişide benzerlik kaydının ipuçları da aranır.
   */
  private async gateCheck(
    state: EpisodeState,
    stage: Stage,
    brief: AssetBrief,
    svg: string,
    references: AgentImage[] | undefined,
    plan?: AssetPlan,
    likeness?: Likeness,
  ): Promise<GateResult> {
    const drawing = await rasterizeSvg(svg);
    const guess = await this.agent(state, stage, assetGuess(drawing, this.agentDepsFor(state)));
    const gate = await this.agent(
      state,
      stage,
      assetGate(
        {
          kind: brief.kind,
          name: brief.name,
          description: gateDescription(brief.description, plan, likeness),
          guess,
          drawing,
          references,
          examples: brief.examples,
          style: state.style && { artStyle: state.style.artStyle, palette: state.style.palette, ...(stylePackOf(state.style.pack)?.proportion === "bigHead" ? { bigHead: true } : {}) },
        },
        this.agentDepsFor(state),
      ),
    );
    return {
      // Referanslar konuyu göstermiyorsa denetçi sadakat vermez (null): yalnız tanınırlıkla karar verilir.
      scores: {
        recognizable: gate.recognizable,
        fidelity: references && gate.fidelity !== null && state.input.realism !== false ? gate.fidelity : undefined,
        // Uzuvlar yalnız karakterde puanlanır (iskelette her jestte döner).
        ...(brief.kind === "character" && gate.limbs !== null ? { limbs: gate.limbs } : {}),
        // Zemin yalnız mekânda sorulur.
        ...(brief.kind === "background" && typeof gate.floorReads === "boolean" ? { floorReads: gate.floorReads } : {}),
      },
      guess: guess.guess,
      defects: gate.defects,
    };
  }

  /**
   * SVG varlığı: kütüphaneden ya da Claude'a çizdirerek, ama her durumda kalite kapısından geçirerek. Gerçek bir
   * özneyse (ve her nesne için) önce internetten referans görsel aranır, tasarımcı ona bakarak çizer. Kapıyı geçemeyen
   * çizim kusur listesiyle yeniden çizilir (en çok QUALITY_GATE.maxDraws); hiçbiri geçemezse AssetRejectedError:
   * çizim kullanılmaz, Stüdyo'da reddedilen olarak görünür.
   */
  private async designAsset(state: EpisodeState, stage: Stage, rawBrief: AssetBrief): Promise<AssetRef> {
    const brief = { ...rawBrief, lineStyle: lineStyleOf(state) };
    const proportion = brief.kind === "character" ? stylePackOf(state.style?.pack)?.proportion : undefined;
    // Karakter kimliği meta'ya yazılır: kütüphaneden başka bölümlerde tekrar kullanılabilsin.
    const identity =
      brief.kind === "character"
        ? {
            name: brief.name,
            description: brief.description,
            reference: brief.reference,
            pack: state.style?.pack,
            artStyle: state.style!.artStyle,
            lineStyle: brief.lineStyle,
            episodes: [],
          }
        : undefined;
    // İnsanın reddettiği çizim yerinde ezilmez (başka bölümler onu kullanıyor olabilir): yeniden çizim, reddin
    // zamanından türeyen yeni bir anahtara gider. Aynı bölümde tekrar reddedilirse zincir sürer, notlar birikir.
    const baseKey = this.libraryKey(state, brief);
    const decisionOf = async (k: string) =>
      VectorAssetMeta.safeParse((await getJson(this.deps.store, `${k}.json`)) ?? {}).data?.check?.override ?? state.assetChecks?.[k]?.override;
    let key = brief.resume?.key ?? baseKey;
    let human = await decisionOf(key);
    const humanNotes: string[] = brief.resume?.notes.map((note) => `- Human reviewer: ${note}`) ?? [];
    for (let i = 0; i < 20 && human?.decision === "rejected"; i++) {
      if (human.note) humanNotes.push(`- Human reviewer: ${human.note}`);
      key = `${baseKey.slice(0, baseKey.lastIndexOf("/") + 1)}${createHash("sha256").update(`${key}|${human.at}`).digest("hex").slice(0, 32)}.svg`;
      human = await decisionOf(key);
    }
    const asked = brief.humanNote && `- Human reviewer: ${brief.humanNote}`;
    if (asked && !humanNotes.includes(asked)) humanNotes.push(asked);
    const humanFix = humanNotes.length ? humanNotes.join("\n") : undefined;
    // Sürdürülen çizimin son kusurları ve izleyici tahmini ilk yeniden çizime gider.
    const resumedFix = brief.resume && [
      ...(humanFix ? [humanFix] : []),
      ...(brief.resume.guess ? [`- Viewers who did not know the name saw: "${brief.resume.guess}". It must read clearly as: ${brief.name}.`] : []),
      ...brief.resume.defects.map((defect) => `- ${defect}`),
    ].join("\n");
    const ref = { key, mimeType: "image/svg+xml" };
    let query = brief.reference ?? (brief.kind === "prop" ? searchQuery(brief.description) : undefined);
    let refs: References | undefined;
    const loadRefs = async () => {
      if (brief.referenceImages?.length) return brief.referenceImages;
      if (!refs && query) {
        refs = await findReferences(query, { store: this.deps.store, log: this.log });
        this.log(
          refs.images.length
            ? msg("log.ref.found", { name: brief.name, query, sources: refs.sources.map((s) => s.title).join(" | ") })
            : msg("log.ref.none", { name: brief.name, query }),
        );
      }
      return refs?.images.length ? refs.images : undefined;
    };
    // Çizim planı varlık başına bir kez hazırlanır ve kütüphanede durur: yeniden çizimler ve devamlar aynı planı kullanır.
    const planKey = (brief.resume?.key ?? baseKey).replace(/\.svg$/, ".plan.json");
    let plan = (await getJson<AssetPlan>(this.deps.store, planKey)) ?? undefined;
    const makePlan = async (references: AgentImage[] | undefined) => {
      if (plan) return plan;
      try {
        const out = await this.agent(state, stage, assetPlanner({ ...brief, references }, state.style!, this.agentDepsFor(state)));
        plan = AssetPlan.parse(out);
        await putJson(this.deps.store, planKey, plan);
        this.log(
          plan.moved.length
            ? msg("log.asset.planMoved", { name: brief.name, subject: plan.subject, moved: plan.moved.join("; ") })
            : msg("log.asset.plan", { name: brief.name, subject: plan.subject }),
        );
      } catch (e) {
        // Plan yardımcıdır: hazırlanamazsa tarifle çizilir.
        this.log(msg("log.asset.planFailed", { name: brief.name, error: errorText(e) }));
      }
      return plan;
    };
    // Gerçek kişinin benzerlik kaydı (Daedalus analizi): konu (referans sorgusu) başına bir kez, kütüphanede; başka
    // stilde ya da bölümde aynı kişi ücretsiz. Yalnız karakterde, referans varken ve gerçeklik açıkken.
    let likeness: Likeness | undefined;
    const likely = () => brief.kind === "character" && query !== undefined && state.input.realism !== false;
    const storedLikeness = async () => (likely() ? Likeness.safeParse(await getJson(this.deps.store, likenessKey(query!))).data : undefined);
    const makeLikeness = async (references: AgentImage[] | undefined) => {
      if (!likely() || !references) return;
      likeness = await storedLikeness();
      if (likeness) return;
      try {
        const out = Likeness.parse(await this.agent(state, stage, likenessAnalyst({ references, description: brief.description }, this.agentDepsFor(state))));
        await putJson(this.deps.store, likenessKey(query!), out);
        likeness = out;
        this.log(
          out.observation
            ? msg("log.likeness.done", { name: brief.name, features: out.observation.distinctive.join("; ") || "-" })
            : msg("log.likeness.rejected", { name: brief.name, reason: out.rejection ?? out.status }),
        );
      } catch (e) {
        // Benzerlik yardımcıdır: ölçülemezse plan ve referanslarla çizilir.
        this.log(msg("log.likeness.failed", { name: brief.name, error: errorText(e) }));
      }
    };
    const record = (check: AssetCheck) => ((state.assetChecks ??= {})[key] = check);
    const checkOf = (r: GateResult, attempts: number): AssetCheck => ({
      kind: brief.kind,
      name: brief.name,
      guess: r.guess,
      recognizable: r.scores.recognizable,
      fidelity: r.scores.fidelity,
      limbs: r.scores.limbs,
      floorReads: r.scores.floorReads,
      passed: gatePasses(brief.kind, r.scores),
      defects: r.defects,
      attempts,
      query: refs?.images.length ? query : undefined,
      sources: refs?.sources ?? [],
      refs: refs?.keys ?? [],
      plan,
      fidelitySkipped: refs?.images.length && state.input.realism === false ? true : undefined,
      entityId: brief.id,
    });
    // Kütüphanedeki çizim de denetlenmeden kullanılmaz (kapıdan önce çizilmiş eski varlıklar ilk kullanımda denetlenir).
    const cached = await this.deps.store.get(key);
    const meta = cached ? VectorAssetMeta.parse((await getJson(this.deps.store, `${key}.json`)) ?? {}) : undefined;
    let fix = resumedFix || humanFix;
    // Sadakati atlanmış (gerçeklik kapalı bölümde geçmiş) kayıt, gerçeklik açık bölümde güvenilmez: yeniden denetlenir.
    const trusted =
      meta?.check?.passed && (meta.check.override?.decision === "accepted" || !(meta.check.fidelitySkipped && state.input.realism !== false));
    if (cached && meta) {
      if (trusted) {
        if (identity && !meta.identity) await putJson(this.deps.store, `${key}.json`, { ...meta, identity });
        // Başka bölümün kaydı: sahibi bu bölümün varlığıdır (insan kararı yanlış varlığa uygulanmasın).
        record({ ...meta.check!, entityId: brief.id });
        this.log(msg("log.asset.fromLibrary", { name: brief.name }));
        return ref;
      }
      const res = await this.gateCheck(state, stage, brief, new TextDecoder().decode(cached), await loadRefs(), plan, await storedLikeness());
      const check = checkOf(res, 0);
      if (check.passed) {
        await putJson(this.deps.store, `${key}.json`, { ...meta, check, identity: meta.identity ?? identity });
        record(check);
        this.log(msg("log.asset.fromLibraryChecked", { name: brief.name, score: scoreText(brief.kind, res) }));
        return ref;
      }
      this.log(msg("log.asset.libraryFailed", { name: brief.name, score: scoreText(brief.kind, res) }));
    }

    // Daha önce reddedilen en iyi deneme, bugünkü kurala göre geçiyorsa (ör. gerçeklik denetimi kapatıldı) para
    // harcamadan kullanılır.
    const previous = state.assetChecks?.[key];
    if (previous?.rejectedKey) {
      const scores = { recognizable: previous.recognizable, fidelity: state.input.realism === false ? undefined : previous.fidelity, limbs: previous.limbs, floorReads: previous.floorReads };
      const svg = await this.deps.store.get(previous.rejectedKey);
      const rejectedMeta = await getJson<VectorAssetMeta>(this.deps.store, `${previous.rejectedKey}.json`);
      if (svg && rejectedMeta && gatePasses(brief.kind, scores)) {
        const check = { ...previous, passed: true, fidelity: scores.fidelity, fidelitySkipped: state.input.realism === false || undefined, entityId: brief.id };
        await this.deps.store.put(key, svg, ref.mimeType);
        await putJson(this.deps.store, `${key}.json`, { ...rejectedMeta, check });
        record(check);
        this.log(msg("log.asset.previousPasses", { name: brief.name }));
        return ref;
      }
      // Bu bölümde zaten reddedildi: her devamda, çökme sonrası yeniden başlatmada ve taslak düzeltmede yeniden çizmek
      // hiç yakınsamıyordu (31 Eki üretim verisi: tekrar çizimlerin %16'sı geçti, büyük bölümlerde Claude harcamasının
      // ~%40'ı). Yeni çizim insan kararıyla gelir: Stüdyo'da reddetmek (notlu ya da notsuz) yeni anahtara taze çizim açar.
      this.log(msg("log.asset.previouslyRejected", { name: brief.name, score: scoreText(brief.kind, { scores, guess: previous.guess }) }));
      throw new AssetRejectedError(msg("err.asset.rejectedBefore", { name: brief.name }));
    }

    let references = await loadRefs();
    // Nesneler için önce Commons'ta hazır, serbest lisanslı vektör çizim denenir; kapıdan geçen ilk aday kullanılır.
    // İnsan bu varlığın bir çizimini reddettiyse (not var) hazır çizim aranmaz: insan belli bir şey istiyor.
    if (brief.kind === "prop" && query && !humanFix) {
      const found = await this.readyMadeProp(state, stage, brief, query, references, key, checkOf);
      if (found) return found;
    }
    await makePlan(references);
    // Planlayıcı referansların özneyi göstermediğini söylerse alakasız görsel tasarımcıya ve kapıya gitmez; önerdiği
    // sorguyla yeniden aranır (31 Eki: "x-ray diffraction photograph" araması James Webb galaksi görseli getirdi,
    // tasarımcı ona bakıp "enerji portalı" çizdi, üç deneme de reddedildi).
    if (references && plan?.referencesMatch === false) {
      const retry = plan.betterQuery.trim();
      refs = undefined;
      if (retry && retry.toLowerCase() !== query!.toLowerCase()) {
        this.log(msg("log.ref.mismatch", { name: brief.name, query: retry }));
        query = retry;
      } else {
        this.log(msg("log.ref.dropped", { name: brief.name }));
        query = undefined;
      }
      references = await loadRefs();
    }
    // Benzerlik planlayıcının doğruladığı referanslardan ölçülür (alakasız görselden ölçmesin).
    await makeLikeness(references);
    let best: { svg: string; out: VectorAssetOut; res: GateResult } | undefined;
    let lastError: unknown;
    let draws = 0;
    // Yeniden çizim önceki denemenin üzerinden yapılır ve önceki izleyici tahminleri birikir: yalnız son kusur listesiyle
    // baştan çizen tasarımcı gidip geliyordu (renk mavi → kırmızı → mavi; 31 Eki üretim verisi).
    let lastDrawing = brief.resume?.svg;
    let rebuildLimbs = limbsFailed(brief.resume?.limbs);
    const seen: string[] = brief.resume?.guess ? [brief.resume.guess] : [];
    const recognized: number[] = [];
    for (let attempt = 1; attempt <= QUALITY_GATE.maxDraws; attempt++) {
      draws = attempt;
      const lessons = topLessons(await loadLessons(this.deps.store), "designer");
      let out: VectorAssetOut;
      try {
        out = await this.agent(state, stage, vectorDesigner({ ...brief, lessons, references, fix, plan, likeness, previous: lastDrawing && unweldLimbs(lastDrawing), rebuildLimbs }, state.style!, this.agentDepsFor(state)));
      } catch (e) {
        // Tasarımcının kendi hatası (uzun SVG'de şema denemesi tükendi, tur sınırı) bir çizim hakkını yer; plan ve önceki
        // kapı çağrıları boşa gitmesin diye varlık hemen düşürülmez. Diğer hatalar (iptal vb.) yukarı çıkar.
        if (!(e instanceof AgentError)) throw e;
        lastError = e;
        this.log(msg("log.asset.designerError", { name: brief.name, attempt, error: firstLine(e) }));
        continue;
      }
      let svg: string;
      try {
        const clean = sanitizeSvg(out.svg);
        svg = brief.kind === "background" ? clean : stripBackdrop(clean, svgSize(clean));
        if (brief.kind === "character") {
          const missing = RIG.required.filter((id) => !svg.includes(`id="${id}"`));
          if (missing.length) throw new LocalizedError(msg("err.asset.rigMissing", { parts: missing.join(", ") }));
          svg = weldLimbs(svg, lineStyleOf(state), rigFor({ meta: { proportion } }).pivots);
        }
      } catch (e) {
        lastError = e;
        fix = [humanFix, `- The SVG was invalid: ${e instanceof Error ? e.message : String(e)}`].filter(Boolean).join("\n");
        this.log(msg("log.asset.invalidSvg", { name: brief.name, attempt, error: errorText(e) }));
        continue;
      }
      const res = await this.gateCheck(state, stage, brief, svg, references, plan, likeness);
      const passed = gatePasses(brief.kind, res.scores);
      if (betterGate(brief.kind, res.scores, best?.res.scores)) best = { svg, out, res };
      this.log(msg("log.asset.attempt", { name: brief.name, attempt, score: scoreText(brief.kind, res), mark: passed ? "✓" : "✗" }));
      if (passed) break;
      recognized.push(res.scores.recognizable);
      if (attempt < QUALITY_GATE.maxDraws && recognized.length >= 2 && recognized.slice(0, 2).every((s) => s <= QUALITY_GATE.hopelessAtMost)) {
        this.log(msg("log.asset.hopeless", { name: brief.name, max: QUALITY_GATE.hopelessAtMost }));
        break;
      }
      seen.push(res.guess);
      lastDrawing = svg;
      rebuildLimbs = limbsFailed(res.scores.limbs);
      fix = [
        ...(humanFix ? [humanFix] : []),
        `- Viewers who did not know the name saw: ${seen.map((g) => `"${g}"`).join(", then ")}. It must read clearly as: ${plan?.subject ?? brief.name}.`,
        ...res.defects.map((d) => `- ${d}`),
      ].join("\n");
    }
    if (!best) throw lastError;

    const check = checkOf(best.res, draws);
    if (!check.passed) {
      // En iyi deneme yalnız Stüdyo'da gösterilmek için saklanır; üretimde kullanılmaz.
      const rejectedKey = key.replace(/\.svg$/, ".rejected.svg");
      await this.deps.store.put(rejectedKey, new TextEncoder().encode(best.svg), ref.mimeType);
      await putJson(this.deps.store, `${rejectedKey}.json`, { ...metaOf(best.out, brief.kind), ...(proportion ? { proportion } : {}), identity, check: { ...check, rejectedKey } });
      record({ ...check, rejectedKey });
      this.log(msg("log.asset.rejected", { name: brief.name, draws, score: scoreText(brief.kind, best.res), defects: best.res.defects.join("; ") }));
      throw new AssetRejectedError(msg("err.asset.rejected", { name: brief.name, score: scoreText(brief.kind, best.res) }));
    }

    await this.deps.store.put(key, new TextEncoder().encode(best.svg), ref.mimeType);
    // Fiziksel bilgi SVG'nin yanında: yerleşim çözücüsü boy, yüzey ve zemin çizgisini buradan alır.
    await putJson(this.deps.store, `${key}.json`, { ...metaOf(best.out, brief.kind), ...(proportion ? { proportion } : {}), check, identity });
    record(check);
    this.log(msg("log.asset.drawn", { name: brief.name, kb: (best.svg.length / 1024).toFixed(1), draws }));
    return ref;
  }

  /**
   * Hazır SVG (Commons, kamu malı/CC0): temizlenir, arka planı atılır, kapıdan geçerse fiziksel bilgisiyle kütüphaneye
   * yazılır. Geçmezse undefined: tasarımcı çizer. Para: aday başına kapı (~$0.004) + bir kez boy ajanı (~$0.001).
   */
  private async readyMadeProp(
    state: EpisodeState,
    stage: Stage,
    brief: AssetBrief,
    query: string,
    references: AgentImage[] | undefined,
    key: string,
    checkOf: (r: GateResult, attempts: number) => AssetCheck,
  ): Promise<AssetRef | undefined> {
    let sources: Awaited<ReturnType<typeof findVectorSources>> = [];
    try {
      sources = await findVectorSources(query, { store: this.deps.store, log: this.log });
    } catch (e) {
      this.log(msg("log.asset.readyMadeFailed", { name: brief.name, error: errorText(e) }));
    }
    for (const candidate of sources) {
      let svg: string;
      try {
        svg = stripBackdrop(candidate.svg, svgSize(candidate.svg));
      } catch {
        continue;
      }
      const res = await this.gateCheck(state, stage, brief, svg, references);
      const passed = gatePasses(brief.kind, res.scores);
      this.log(
        msg("log.asset.readyMade", {
          name: brief.name,
          title: candidate.source.title,
          license: String(candidate.source.license),
          score: scoreText(brief.kind, res),
          mark: passed ? "✓" : "✗",
        }),
      );
      if (!passed) continue;
      const physics = await this.agent(state, stage, propPhysics(brief.name, brief.description, this.agentDepsFor(state)));
      const base = checkOf(res, 0);
      const check: AssetCheck = { ...base, sources: [candidate.source, ...base.sources] };
      await this.deps.store.put(key, new TextEncoder().encode(svg), "image/svg+xml");
      await putJson(this.deps.store, `${key}.json`, {
        realHeight: physics.realHeight,
        grounded: physics.grounded,
        surface: physics.surface ?? undefined,
        writable: physics.writable,
        facing: physics.facing ?? undefined,
        check,
      });
      (state.assetChecks ??= {})[key] = check;
      return { key, mimeType: "image/svg+xml" };
    }
    return undefined;
  }

  /** Konsept: karakter ve mekânlar SVG olarak; her tur yeni bir çeşitleme ekler, eskiler seçilebilir kalır. */
  private async vectorConcept(state: EpisodeState, regenerate = false): Promise<void> {
    const cast = state.cast!;
    const previous = state.concept;
    // "Yeni adaylar üret" yeni tur açar; kalite kapısında durmuş bir konsepte devam ise yalnız eksikleri çizer.
    const resume = Boolean(previous) && !regenerate;
    const round = previous ? (previous.round ?? 0) + (resume ? 0 : 1) : 0;
    // Seçimler baştan korunur: aşama yarıda kalırsa kullanıcının seçimleri kaybolmasın.
    const concept: NonNullable<EpisodeState["concept"]> = { candidates: {}, selected: { ...previous?.selected }, round };
    for (const [id, list] of Object.entries(previous?.candidates ?? {})) concept.candidates[id] = [...list];
    state.concept = concept;

    // Kadro durağında tek üye istendiyse (`castDraw.only`) yalnız o çizilir; yeniden çizim yeni çeşitleme alır.
    const draw = state.castDraw;
    const rounds = (id: string) => (state.castRounds?.[id] ?? 0) * 100;
    const note = (id: string) => (draw?.id === id && draw.note && { humanNote: draw.note });
    const jobs: { id: string; brief: AssetBrief }[] = [
      ...cast.characters.map((c) => ({
        id: c.id,
        brief: { kind: "character" as const, id: c.id, name: c.name, description: c.visualDescription, variation: round + rounds(c.id) || undefined, reference: c.reference, ...note(c.id) },
      })),
      ...cast.locations.map((l) => ({
        id: l.id,
        brief: { kind: "background" as const, id: l.id, name: l.name, description: l.visualDescription, variation: round + rounds(l.id) || undefined, reference: l.reference, ...note(l.id) },
      })),
    ];
    // Kadrodaki eşyalar da bu durakta görünür (ekran 09); anahtarları kare aşamasının kullanacağı tarifle aynıdır.
    const props = Object.entries(state.vectorProps ?? {})
      .filter(([id, p]) => isCastProp(state, id) && !p.key && !p.rejected)
      .map(([id, p]) => ({
        id,
        prop: p,
        brief: { kind: p.kind ?? ("prop" as const), id, name: id, description: p.description, variation: rounds(id) || undefined, reference: p.reference, ...note(id) },
      }));
    const rejected: string[] = [];
    const failedIds = new Set<string>();
    // Casting'in kütüphaneden seçtiği karakterler çizilmez: onaylı çizim olduğu gibi kullanılır.
    const library = new Map((await this.libraryFor(state)).map((l) => [l.id, l]));
    for (const c of cast.characters) {
      const hit = c.reuse ? library.get(c.reuse) : undefined;
      if (!hit || concept.candidates[c.id]?.some((r) => r.key === hit.key)) continue;
      (concept.candidates[c.id] ??= []).push({ key: hit.key, mimeType: "image/svg+xml" });
      concept.selected[c.id] ??= { key: hit.key, mimeType: "image/svg+xml" };
      const check = VectorAssetMeta.parse(/* v8 ignore next -- kütüphane listesi yalnız metası olan karakterleri verir */ (await getJson(this.deps.store, `${hit.key}.json`)) ?? {}).check;
      if (check) (state.assetChecks ??= {})[hit.key] = { ...check, entityId: c.id };
      this.log(msg("log.concept.reused", { name: c.name, count: hit.episodes.length }));
    }
    const reusedIds = new Set(cast.characters.filter((c) => c.reuse && library.has(c.reuse)).map((c) => c.id));
    const pending = jobs.filter((j) => !(reusedIds.has(j.id) && !regenerate));
    // Devam: seçimi olmayan varlıklar çizilir (hiç çizilmemiş ya da insanın reddettiği seçili çizim).
    const wanted = (id: string) => !draw?.only || draw.id === id;
    const todo = (resume ? pending.filter((j) => !concept.selected[j.id]) : pending).filter((j) => wanted(j.id));
    if (resume) this.log(msg("log.concept.resume", { todo: todo.length, ready: jobs.length - todo.length }));
    await mapLimit(todo, this.deps.concurrency ?? 3, async (job) => {
      try {
        const ref = await this.designAsset(state, "concept", job.brief);
        const list = (concept.candidates[job.id] ??= []);
        if (!list.some((r) => r.key === ref.key)) list.push(ref);
        // Yeni tur önceki seçimi değiştirmez; seçimsiz varlık yeni çizimi seçer (yarıda kalırsa devam onu çizmez).
        if (!regenerate || !concept.selected[job.id]) concept.selected[job.id] ??= ref;
      } catch (e) {
        if (!(e instanceof AssetRejectedError)) throw e;
        rejected.push(job.brief.name);
        failedIds.add(job.id);
      }
      await this.save(state);
    });
    await mapLimit(props.filter((j) => wanted(j.id)), this.deps.concurrency ?? 3, async (job) => {
      try {
        job.prop.key = (await this.designAsset(state, "concept", job.brief)).key;
      } catch (e) {
        // Eşya onayı engellemez: reddedilen çizim kadro durağında görünür, karar verilmezse sahneye girmez.
        if (!(e instanceof AssetRejectedError)) throw e;
        job.prop.rejected = true;
      }
      await this.save(state);
    });
    // Kapıyı geçemeyen karakter/mekânla üretim sürmez: Stüdyo'da reddedilen çizim ve kusurları görünür, karar insanın.
    // Stüdyo bölümünde konsept zaten insan onayı bekler; seçimi eksik varlık onayı engeller (kabul et ya da yeniden çiz).
    if (rejected.length && !state.input.autoApprove) {
      this.log(msg("log.concept.gateWait", { names: rejected.join(", ") }));
    } else if (rejected.length) {
      throw new AssetRejectedError(msg("err.concept.rejected", { names: rejected.join(", ") }));
    }
    // Tek aday üretildiği için seçim beklenmez: önceki seçim korunur, yoksa en yeni çeşitleme seçilir.
    for (const [id, list] of Object.entries(concept.candidates)) {
      // Tek üye çiziliyorsa öbürlerine dokunulmaz; yeni çizimi reddedilen üyeye eskisi sessizce geri gelmez.
      if (!wanted(id) || failedIds.has(id)) continue;
      const next = previous?.selected[id] ?? list.at(-1);
      if (next) concept.selected[id] = next;
    }
    // Seçilen karakterler kütüphanede bu bölümle anılır (Stüdyo'da "N bölümde").
    for (const c of cast.characters) {
      const sel = concept.selected[c.id];
      if (sel) await noteCharacterUse(this.deps.store, sel.key, state.id);
    }
    await this.figures(state, "concept");
    delete state.castDraw;
  }

  /**
   * 3D görünümlü paketlerde seçili karakterlerin 3D figür tarifi (3 Kas): onaylı SVG çizim (ve gerçek kişinin
   * referansları) ucuz bir ajana gösterilir, figür parametreleri kütüphanedeki varlık bilgisine yazılır; render karakteri
   * three.js figürü olarak çizer. Tarif bir kez hazırlanır (aynı stildeki her bölüm kullanır). Hazırlanamazsa SVG çizim
   * kullanılır, bölüm durmaz. Stüdyo'da seçim değişmiş olabilir: kare ve timeline aşamaları da eksikleri tamamlar.
   */
  private async figures(state: EpisodeState, stage: Stage): Promise<void> {
    const finish = figureFinishOf(state);
    if (!finish) return;
    // Figürlü pakette konsept aşaması ve sonrası: kadro ve seçimler var.
    const selected = state.concept!.selected;
    const keys: string[] = [];
    for (const c of state.cast!.characters.filter((x) => selected[x.id])) {
      // 3D sahnede insan olmayan karakter (robot, maskot, hayvan) çizimiyle kalır: figür tarifi yalnız insan kurar.
      if (state.input.world && NOT_HUMAN.test(c.visualDescription)) continue;
      const key = selected[c.id]!.key;
      if (await this.ensureFigure(state, stage, key, c.name, c.visualDescription, finish)) keys.push(key);
    }
    const previews = await this.figurePreviews(keys);
    if (Object.keys(previews).length) state.figurePreviews = { ...state.figurePreviews, ...previews };
  }

  /**
   * Karakterin 3D figür tarifi kütüphanede yoksa hazırlar (onaylı çizim + kayıtlı referanslar → ucuz ajan). Tarif varsa
   * true; hazırlanamazsa günlüğe yazar, false (SVG çizim kullanılır).
   */
  private async ensureFigure(state: EpisodeState, stage: Stage, key: string, name: string, description: string, finish: FigureSpec["finish"]): Promise<boolean> {
    try {
      // Seçili karakterin bilgisi ve kapı kaydı hep vardır; yoksa (bozuk kayıt) figür atlanır, SVG kullanılır.
      const meta = VectorAssetMeta.parse(await getJson(this.deps.store, `${key}.json`));
      if (meta.figure?.finish === finish) return true;
      const drawing = await rasterizeSvg(new TextDecoder().decode(await this.bytes(key)));
      const references: AgentImage[] = [];
      for (const ref of meta.check!.refs.slice(0, 2)) {
        const data = await this.deps.store.get(ref);
        if (data) references.push({ data, mimeType: "image/jpeg" });
      }
      // Fotoğraflardan ölçülen benzerlik (varsa): çizimin belirsiz kaldığı yerde (saç rengi, yapı, gözlük).
      const query = meta.check!.query;
      const sheet = query ? likenessBlock(Likeness.safeParse(await getJson(this.deps.store, likenessKey(query))).data) : "";
      const out = await this.agent(state, stage, figureDesigner({ name, description, drawing, references, ...(sheet ? { likeness: sheet } : {}) }, this.agentDepsFor(state)));
      const figure = FigureSpec.parse({ ...out, finish });
      // Tarif değişti: eski önizleme artık bu figürü göstermez.
      await putJson(this.deps.store, `${key}.json`, { ...meta, figure, figurePreview: undefined });
      this.log(msg("log.figure.done", { name, hair: figure.hair.style, top: figure.top.style }));
      return true;
    } catch (e) {
      this.log(msg("log.figure.failed", { name, error: errorText(e) }));
      return false;
    }
  }

  /**
   * Figürlerin PNG önizlemesi (Stüdyo): kütüphanede olan kullanılır, eksikler tek Remotion işinde çizilir ve figürün
   * yanına yazılır. Makine başka render yapıyorsa beklenmez; eksikler sonraki aşamada tamamlanır. SVG anahtarı → PNG.
   */
  private async figurePreviews(keys: string[]): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    const missing: Record<string, FigureSpec> = {};
    const metas = new Map<string, VectorAssetMeta>();
    for (const [i, key] of keys.entries()) {
      const meta = VectorAssetMeta.parse(await getJson(this.deps.store, `${key}.json`));
      metas.set(key, meta);
      if (meta.figurePreview && (await this.deps.store.get(meta.figurePreview))) out[key] = meta.figurePreview;
      else missing[`f${i}`] = meta.figure!;
    }
    if (!Object.keys(missing).length) return out;
    try {
      const files = await renderFigurePreviews({ figures: missing, outDir: resolve(this.deps.workDir, "figures", randomUUID()) });
      if (!files) {
        this.log(msg("log.figure.previewBusy"));
        return out;
      }
      for (const [name, file] of Object.entries(files)) {
        const key = keys[Number(name.slice(1))]!;
        const preview = key.replace(/\.svg$/, ".figure.png");
        await this.deps.store.put(preview, new Uint8Array(await readFile(file)), "image/png");
        await putJson(this.deps.store, `${key}.json`, { ...metas.get(key), figurePreview: preview });
        out[key] = preview;
      }
      this.log(msg("log.figure.previews", { n: Object.keys(files).length }));
    } catch (e) {
      this.log(msg("log.figure.previewFailed", { error: errorText(e) }));
    }
    return out;
  }



  /**
   * Karakter bankası: bölüm açılırken seçilen sunucu ve karakterler ile serinin maskotları. Bölümün stilinde
   * olmayanlar atlanır (yeniden çizmek para ister; bölüm açılırken stil zaten karaktere göre seçilir).
   */
  private async bankCastFor(state: EpisodeState): Promise<LibraryCharacter[]> {
    const ids = [
      // Seri kaydından açılan bölümün kadrosu o kayıttan gelir: adla eşleşen maskotlar eklenmez.
      ...new Set([state.input.presenter, ...(state.input.bankCast ?? []), ...(state.input.seriesSetup ? [] : await seriesMascots(this.deps.store, seriesOf(state))).map((c) => c.id)]),
    ].filter((id): id is string => Boolean(id));
    if (!ids.length) return [];
    const all = await listLibraryCharacters(this.deps.store);
    const out: LibraryCharacter[] = [];
    for (const id of ids) {
      const c = all.find((l) => l.id === id);
      if (!c) this.log(msg("err.bank.notFound", { id }));
      else if (c.artStyle !== state.style!.artStyle || c.lineStyle !== lineStyleOf(state)) this.log(msg("log.bank.styleMismatch", { name: c.name }));
      else out.push(c);
    }
    return out;
  }

  /** Seçilen kimlik kartlı karakterlerin kayıtları (kart hazır olmalı; görseller kare aşamasında yüklenir). */
  private async cardCastFor(state: EpisodeState): Promise<{ id: string; name: string; description: string; distinctive: string[] }[]> {
    const ids = [...new Set(state.input.cardCharacters ?? [])];
    if (!ids.length) return [];
    const out: { id: string; name: string; description: string; distinctive: string[] }[] = [];
    for (const id of ids) {
      const card = await this.cardOf(id);
      out.push({ id: card.id, name: card.name, description: card.description, distinctive: card.distinctive });
    }
    return out;
  }

  /** Kimlik kartlı karakterleri kadroya yeniden çizilmeden ekler; bütün sahnelerde kullanılabilirler. */
  private addCardCast(state: EpisodeState, cards: { id: string; name: string; description: string; distinctive: string[] }[]): void {
    const cast = state.cast!;
    const map: Record<string, string> = {};
    const added: string[] = [];
    for (const c of cards) {
      // Casting aynı kişiyi kendi eklediyse yeni giriş açılmaz; kart onun üzerine bağlanır.
      const same = cast.characters.find((x) => x.name.trim().toLowerCase() === c.name.trim().toLowerCase());
      if (same) {
        map[same.id] = c.id;
        continue;
      }
      let n = cast.characters.length + 1;
      while (cast.characters.some((x) => x.id === `c${n}`)) n++;
      cast.characters.push({
        id: `c${n}`,
        name: c.name,
        kind: "person",
        role: "recurring character",
        visualDescription: [c.description, ...c.distinctive].filter(Boolean).join(". "),
        scenes: state.script!.scenes.map((s) => s.id),
      });
      map[`c${n}`] = c.id;
      added.push(c.name);
    }
    state.cardCast = map;
    if (added.length) this.log(msg("log.card.added", { names: added.join(", ") }));
  }

  private bankRole(state: EpisodeState, c: LibraryCharacter): string {
    return c.id === state.input.presenter ? "on-screen presenter who speaks the narration to the viewer" : (c.role ?? "recurring character");
  }

  /** Banka karakterlerini kadroya yeniden çizilmeden ekler (casting zaten seçtiyse dokunmaz); bütün sahnelerde kullanılabilir. */
  private addBankCast(state: EpisodeState, bank: LibraryCharacter[]): void {
    const cast = state.cast!;
    const added: string[] = [];
    for (const c of bank) {
      if (cast.characters.some((x) => x.reuse === c.id)) continue;
      let n = cast.characters.length + 1;
      while (cast.characters.some((x) => x.id === `c${n}`)) n++;
      cast.characters.push({
        id: `c${n}`,
        name: c.name,
        kind: "person",
        role: this.bankRole(state, c),
        visualDescription: c.description,
        reference: c.reference,
        scenes: state.script!.scenes.map((s) => s.id),
        reuse: c.id,
      });
      added.push(c.name);
    }
    if (added.length) this.log(msg("log.bank.added", { names: added.join(", ") }));
  }

  /** Bu bölümün stilinde (stil + çizgi stili) kütüphanedeki karakterler. */
  private async libraryFor(state: EpisodeState): Promise<LibraryCharacter[]> {
    if (!state.style) return [];
    const list = await listLibraryCharacters(this.deps.store, {
      artStyle: state.style.artStyle,
      lineStyle: lineStyleOf(state),
      realism: state.input.realism !== false,
    });
    // Aynı serinin karakterleri önce (casting listesi 40 ile sınırlı).
    const series = seriesEpisodeIds(await new EpisodeRepo(this.deps.store).list(), state);
    if (!series.size) return list;
    const inSeries = (c: LibraryCharacter) => c.episodes.some((id) => series.has(id));
    return [...list.filter(inSeries), ...list.filter((c) => !inSeries(c))];
  }

  /** Çekim planı: sahne başına bir yönetmen çağrısı; çıktı kısa JSON, çizim ve hareket kodda. */
  /**
   * Bir sahneyi vektör yönetmenine planlatır ve çıktıyı doğrular: bilinmeyen varlıklar atılır, "on"/"heldBy"
   * indeksleri kalan katmanlara yeniden eşlenir (atılan katmana işaret edeni bırakır), yeni nesne/mekânlar kaydedilir.
   */
  private async planVectorScene(
    state: EpisodeState,
    scene: NonNullable<EpisodeState["script"]>["scenes"][number],
    durationSec: number,
    lessons: string[],
    feedback?: string,
    images: AgentImage[] = [],
    /** Bu sahneye konabilecek hazır resimler. */
    pictures: SceneImage[] = [],
  ): Promise<ShotPlanOut["scenes"][number]["shots"]> {
    const { style, cast } = state;
    const props = (state.vectorProps ??= {});
    const characters = new Set(cast!.characters.map((c) => c.id));
    const locations = new Set(cast!.locations.map((l) => l.id));
    // Kapının reddettiği nesneler sunulmaz: yönetmen onları yeniden kullanıp sahneyi boş katmanla bırakıyordu.
    // Set eşyaları da sunulmaz: yerleşimlerini kod yapar (@ys/video setDressing).
    const known = Object.fromEntries(Object.entries(props).filter(([, p]) => !p.rejected && !p.set).map(([id, p]) => [id, p.description]));
    const sceneIndex = state.script!.scenes.findIndex((s) => s.id === scene.id);
    const previousId = state.script!.scenes[sceneIndex - 1]?.id;
    const previous = previousId ? (state.shotPlanDraft?.[previousId]?.shots.at(-1) ?? state.shots?.filter((s) => s.sceneId === previousId).at(-1)) : undefined;
    const previousVector = previous && "vector" in previous ? previous.vector as VectorShot | undefined : undefined;
    const out = await this.agent(
      state,
      "shots",
      vectorDirector(
        {
          scene: briefedScene(state, scene),
          durationSec,
          ...(scene.lines ? { lines: lineSpans(state, scene.lines), elements: sceneElements(state.input.dialogue?.elements ?? [], scene.id, lineSpans(state, scene.lines).map((span, i) => ({ ...span, id: scene.lines![i]!.id }))) } : {}),
          cast: cast!,
          props: known,
          ...(previousVector ? { previousShot: { description: previous!.description, vector: previousVector } } : {}),
          lang: state.input.lang,
          lessons,
          feedback,
          ...(images.length ? { images } : {}),
          vertical: state.input.height > state.input.width,
          ...(state.input.world ? { world: true } : {}),
          presenter: state.input.presenter && cast!.characters.find((c) => c.reuse === state.input.presenter)?.id,
          required: requiredIn(state, scene.id),
          ...(pictures.length ? { sceneImages: pictureBriefs(pictures) } : {}),
        },
        style!,
        this.agentDepsFor(state),
      ),
    );
    // Reddedilmiş kimlikle gelen yeni tarif onun yerini alır (yeni tarif yeni anahtara, taze çizime gider).
    for (const np of out.newProps) if (!props[np.id] || props[np.id]!.rejected) props[np.id] = { description: np.description, kind: "prop", flag: np.flag, reference: np.reference };
    for (const nb of out.newBackgrounds) props[nb.id] ??= { description: nb.description, kind: "background", map: nb.map, reference: nb.reference };
    const isBackground = (id: string) => locations.has(id) || props[id]?.kind === "background";
    const usable = new Set([...characters, ...Object.keys(props).filter((id) => !isBackground(id))]);
    let dropped = 0;
    let clones = 0;
    const shots = out.shots.map((s) => {
      const known = keepShotLayers(
        s.spec,
        s.spec.layers.map((l) => usable.has(l.asset)),
      );
      dropped += s.spec.layers.length - known.layers.length;
      // Kalabalık için aynı karakter kopyalanmasın: aynı yüz yan yana altı kez, farklı isim etiketleriyle görünüyordu.
      const unique = uniqueCharacters(known, (id) => characters.has(id));
      const { layers } = unique;
      clones += known.layers.length - layers.length;
      const background = s.spec.background && isBackground(s.spec.background) ? s.spec.background : undefined;
      return {
        startWord: s.startWord,
        characterIds: layers.filter((l) => characters.has(l.asset)).map((l) => l.asset),
        locationId: background ?? "",
        kind: "still_motion" as const,
        description: s.description,
        ...(s.intent ? { intent: s.intent } : {}),
        imagePrompt: "",
        motionPrompt: "",
        camera: "static" as const,
        ambience: s.ambience,
        ...(s.sceneImage ? { sceneImage: s.sceneImage } : {}),
        // Anlatılan nesne: yönetmen vermediyse açıklamadan (kamera ona yaklaşır, küçükse balon açılır).
        vector: withKey({ ...unique, background }, s.description, (id) => props[id]?.kind === "prop"),
      };
    });
    this.log(
      msg("log.scene.planned", {
        scene: scene.id,
        revision: feedback ? msg("log.scene.revision") : "",
        shots: out.shots.length,
        props: out.newProps.length,
        backgrounds: out.newBackgrounds.length,
        dropped: dropped ? msg("log.scene.dropped", { n: dropped }) : "",
        clones: clones ? msg("log.scene.clones", { n: clones }) : "",
      }),
    );
    return shots;
  }

  /**
   * Bölüm çapındaki plan geçişleri (sahneler paralel planlanır, hiçbiri öbürlerini görmez): sahne sınırında aynı odada aynı
   * kişilere aynı boyda art arda kesilmesin (variety.ts); gerçek kişi bölümde ilk göründüğü yerde adlandırılsın (name-tags.ts).
   */
  private varyShots(state: EpisodeState): void {
    const people = new Set(state.cast!.characters.map((c) => c.id));
    const n = varyShotSizes(state.shots!, (id) => people.has(id));
    if (n) this.log(msg("log.shots.varied", { n }));
    const tags = nameTags(state.shots!, state.cast!.characters);
    if (tags) this.log(msg("log.shots.nameTags", { n: tags }));
  }

  /** Videoya verilen hazır resimler (plan §7.11); o zamandan beri silinen günlüğe yazılır, üretim durmaz. */
  private async sceneImages(state: EpisodeState): Promise<SceneImage[]> {
    const { images, missing } = await loadSceneImages(this.deps.store, state.input);
    if (missing) this.log(msg("log.sceneImages.missing", { n: missing }));
    return images;
  }

  /** Resimleri verilen çekimlere yerleştirir ve kaydeder; `taken` yerinde kalan eski yerleşimdir. */
  private placeImages(state: EpisodeState, shots: PlannedShotState[], images: SceneImage[], taken: Record<string, ShotImage> = {}): Record<string, ShotImage> {
    const narration = Object.fromEntries(state.script!.scenes.map((s) => [s.id, s.narration]));
    const { placed, left } = placeSceneImages(shots, images, { taken, narration });
    if (Object.keys(placed).length) state.shotImages = placed;
    else delete state.shotImages;
    if (!images.length) return placed;
    const at = shots.filter((s) => placed[s.id]);
    // Resim olduğu gibi durur: klibe çevrilmez, tutar sorusunda hareketli sayılmaz.
    for (const shot of at) shot.kind = "still_motion";
    this.log(msg("log.sceneImages.placed", { n: at.length, shots: at.map((s) => s.id).join(", ") }));
    if (left) this.log(msg("log.sceneImages.left", { n: left }));
    return placed;
  }

  /** Çekim planı: sahne başına bir yönetmen çağrısı; çıktı kısa JSON, çizim, fizik ve hareket kodda. */
  private async vectorShots(state: EpisodeState, durations: Record<string, number>): Promise<void> {
    const { script, style, cast, voice } = state;
    if (!script || !style || !cast || !voice) throw new LocalizedError(msg("err.missing", { what: "script/style/cast/voice" }));
    const lessons = topLessons(await loadLessons(this.deps.store), "director");
    const planned = new Map<string, ShotPlanOut["scenes"][number]["shots"]>();
    const pictures = await this.sceneImages(state);
    // Sahne planının girdileri: değişirse eski taslak kullanılmaz.
    const sigOf = (scene: (typeof script.scenes)[number], duration: number) =>
      createHash("sha256")
        .update(JSON.stringify([scene, duration, style, cast.characters.map((c) => c.id), cast.locations.map((l) => l.id), state.input.width, state.input.height, ...(styleCraftOf(style.craftPreset ?? style.pack) ? [state.shotPlanDraft?.[script.scenes[script.scenes.indexOf(scene) - 1]?.id ?? ""]?.shots] : []), ...(pictures.length ? [pictureBriefs(pictures)] : []), ...(scene.lines && state.input.dialogue?.elements?.length ? [state.input.dialogue.elements] : [])]))
        .digest("hex")
        .slice(0, 16);
    const draft = (state.shotPlanDraft ??= {});
    await mapLimit(script.scenes, styleCraftOf(style.craftPreset ?? style.pack) ? 1 : (this.deps.concurrency ?? 3), async (scene) => {
      /* v8 ignore next -- süreler senaryonun bütün sahnelerinden kurulur */
      const duration = durations[scene.id] ?? 0;
      const sig = sigOf(scene, duration);
      const saved = draft[scene.id];
      if (saved?.sig === sig) {
        planned.set(scene.id, saved.shots);
        this.log(msg("log.scene.planReused", { scene: scene.id }));
        return;
      }
      const shots = await this.planVectorScene(state, scene, duration, lessons, undefined, [], pictures);
      planned.set(scene.id, shots);
      draft[scene.id] = { sig, shots };
      await this.save(state);
    });
    delete state.shotPlanDraft;
    state.shotPlan = { scenes: script.scenes.map((s) => ({ sceneId: s.id, shots: /* v8 ignore next -- her sahne planlanır; planlanamazsa mapLimit zaten fırlatır */ planned.get(s.id) ?? [] })) };
    layoutDialoguePlan(state);
    state.shots = resolveShotTimes(state.shotPlan, script.scenes.map((s) => s.id), voice);
    this.placeImages(state, state.shots, pictures);
    this.varyShots(state);
    state.keyframes = {};
    state.qa = {};
    state.clips = {};
    this.log(msg("log.shots.vector", { shots: state.shots.length, props: Object.keys(state.vectorProps ?? {}).length }));
  }

  /**
   * Timeline'dan çekim kareleri çıkarır ve ucuz görsel modele denetletir. Render sonrası inceleme ile render
   * öncesi taslak kontrolü aynı yolu kullanır. Başarısız grup atlanır; hiçbir grup incelenemediyse (unreviewed: ilk
   * hata) inceleme yapılmamış sayılır. 5 Kas, Amazon: kullanım sınırına (429) takılan bütün gruplar atlanmış, aşama
   * "0 kare, ortalama 0.0/10; sorunlar: yok" diye kapanmıştı; bölüm hiç incelenmeden temiz görünüyordu.
   */
  private async critiqueShots(
    state: EpisodeState,
    stage: Stage,
    timeline: Timeline,
    dir: string,
    known: string[],
    /** Yalnız bu çekimler (son kontrol: yeniden planlanan sahneler); yoksa hepsi. */
    only?: Set<string>,
  ): Promise<{ files: Record<string, string>; review: EpisodeReview; unreviewed?: Text }> {
    /* v8 ignore next -- iki çağıran da (taslak denetimi, inceleme) çekimleri önceden denetler */
    const shots = (state.shots ?? []).filter((s) => !only || only.has(s.id));
    const files = await this.renderShotStills(state, timeline, dir, only);
    const subtitles = state.input.captions !== false;
    // Bölümün stili ve paleti: paketin bilerek seçtiği renkler (tek renkli, sepya) kusur sayılmasın.
    const style = state.style && { artStyle: state.style.artStyle, palette: state.style.palette, pack: state.style.pack, ...(state.style.craftPreset ? { craftPreset: state.style.craftPreset } : {}), ...(state.style.reviewRules ? { reviewRules: state.style.reviewRules } : {}) };

    // O anda duyulan anlatım, karenin değerlendirilmesi için.
    const spoken = (startMs: number, endMs: number) =>
      timeline.captions
        .filter((w) => w.startMs >= startMs && w.startMs < endMs)
        .map((w) => w.text)
        .join(" ");
    // Hareketli grafik filmi kendi kontrol listesiyle denetlenir: kişi, çizim ve sahne grameri yok; karenin ne
    // göstermesi gerektiğini sahnenin tarifi (JSON) söyler.
    const look = timeline.motion;
    const specs = new Map(
      timeline.visuals.flatMap((v) => {
        if (!v.film) return [];
        const { id: _id, beats: _beats, transition: _transition, hit: _hit, narration: _narration, ...spec } = v.film;
        return [[v.shotId, JSON.stringify(spec)] as const];
      }),
    );
    // Karede görünen ekran öğeleri (yapımcının metni): denetçiler kasıtlı olduğunu bilir, kesik/örtülü/okunmaz mı bakar.
    const producerText = new Map(
      timeline.elements?.length
        ? timeline.visuals.map((v) => {
            const at = stillFrame(v, timeline.vectorAssets, timeline.fps, undefined, timeline.elements);
            const seen = timeline.elements!.filter((e) => at >= e.fromFrame && at < e.fromFrame + e.durationInFrames);
            return [v.shotId, seen.map((e) => JSON.stringify([e.text, ...(e.items ?? [])].join(" · ")))] as const;
          })
        : [],
    );
    const elementNote = (shotId: string) => {
      const seen = producerText.get(shotId);
      return seen?.length
        ? ` | On-screen element drawn by code on purpose, the producer's own text word for word: ${seen.join("; ")}. It is intended (not clutter, not off-story, not to be shortened): fail only if it is cut, covers a face or cannot be read.`
        : "";
    };
    const list = look ? FILM_CHECKS : REVIEW_CHECKS;
    const review: EpisodeReview = { at: new Date().toISOString(), rubric: REVIEW_RUBRIC, shots: {}, lessons: [] };
    let reviewed = 0;
    const errors: unknown[] = [];
    // Grup küçük tutulur: her kare için bütün kontrol listesi yazılır, bozuk bir yanıt daha az kare kaybettirir.
    const pass = (list: typeof shots) => {
      const batches: (typeof shots)[] = [];
      for (let i = 0; i < list.length; i += DRAFT_REVIEW.batch) batches.push(list.slice(i, i + DRAFT_REVIEW.batch));
      return mapLimit(batches, this.deps.concurrency ?? 3, critique);
    };
    // Karenin çizili mekânı (geri açı aynı yerdir). Denetçi mekânın adını bilince hikâyenin ayrıldığı yeri tanıyor:
    // aynı 8 karede rüya camisi ad verilmeden 3 denemenin 1'inde, adla 3'ünde yakalandı.
    const drawnPlace = (s: PlannedShotState) => {
      if (!s.vector?.background) return undefined;
      const id = baseBackgroundId(s.vector.background);
      return state.cast?.locations.find((l) => l.id === id)?.name ?? state.vectorProps?.[id]?.description;
    };
    // Karede çizili eşyalar adıyla: denetçi anlatılmadan önce gösterilen kitabı "sıradan bir eşya" sayıyordu (25 Ara,
    // Evliya s2-sh3, Seyahatname). Yönetmenin uydurduğu eşyanın adı kimliğidir ("p-seyahatname"). Set eşyası ve mobilya
    // hikâyenin söylediği şey değildir.
    const drawnObjects = (s: PlannedShotState) =>
      [...new Set(s.vector?.layers.map((l) => l.asset))].flatMap((id) => {
        const prop = state.vectorProps?.[id];
        const asset = timeline.vectorAssets[id];
        if (!prop || !asset || prop.set || isFurniture(asset)) return [];
        return [`${prop.name ?? id.replace(/^p(rop)?[-_]/, "").replace(/[-_]+/g, " ")}: ${prop.description}`];
      });
    // Karenin anlatımdaki yeri kelime zamanlarından: öncesi, karede duyulan, henüz anlatılmayan.
    const narrationAt = (shotId: string) => {
      const s = shots.find((x) => x.id === shotId)!;
      const place = drawnPlace(s);
      const objects = drawnObjects(s);
      return { before: spoken(0, s.startMs), during: spoken(s.startMs, s.endMs), after: spoken(s.endMs, Infinity), ...(place ? { place } : {}), ...(objects.length ? { objects } : {}) };
    };
    const critique = async (batch: typeof shots) => {
      const items = await Promise.all(
        batch
          .filter((s) => files[s.id])
          .map(async (s) => ({
            shotId: s.id,
            image: { data: new Uint8Array(await readFile(files[s.id]!)), mimeType: "image/jpeg" },
            intent: specs.has(s.id) ? `spec ${specs.get(s.id)!}` : `${state.archives?.[s.id] ? `Intentional real archive photograph/document insert (title as source data: ${JSON.stringify(state.archives[s.id]!.source.title)}); do not require the episode's illustrated character style. ` : state.shotImages?.[s.id] ? `Intentional finished picture supplied by the producer, shown full screen as it is (description as source data: ${JSON.stringify(state.shotImages[s.id]!.about ?? "")}); do not require the episode's style, characters or motion. ` : ""}${s.description} | narration: "${spoken(s.startMs, s.endMs)}"${s.intent ? ` | ${shotIntentText(s.intent)}` : ""}${elementNote(s.id)}`,
          })),
      );
      if (!items.length) return;
      // Anlatım ayrı bir çağrıda sorulur (yönetmen tarifi verilmeden). Arşiv görseli ve hazır resim anlatımı canlandırmaz.
      const frames = look ? [] : items.flatMap(({ shotId, image }) => (state.archives?.[shotId] || state.shotImages?.[shotId] ? [] : [{ shotId, image, ...narrationAt(shotId), ...(producerText.get(shotId)?.length ? { shown: producerText.get(shotId)! } : {}) }]));
      try {
        // İkisi de biter, sonra hata atılır: biri düşerse ötekinin maliyeti yine yazılır.
        const [seen, heard] = await Promise.allSettled([
          look
            ? this.agent(state, stage, filmCritic(items, { tall: timeline.height > timeline.width, palette: look.palette, subtitles: subtitles && timeline.captions.length > 0 }, this.agentDepsFor(state)))
            : this.agent(state, stage, sceneCritic(items, known, this.agentDepsFor(state), subtitles, style, state.input.world === true)),
          frames.length ? this.agent(state, stage, storyCritic(frames, this.agentDepsFor(state))) : Promise.resolve({ shots: [] }),
        ]);
        if (seen.status === "rejected") throw seen.reason;
        if (heard.status === "rejected") throw heard.reason;
        const out = seen.value;
        const asked = new Set(items.map((i) => i.shotId));
        for (const s of out.shots) {
          if (!asked.has(s.shotId)) continue;
          // Gerçekten bakılmamış kare (eksik madde, kanıtsız karar, her karede bakılacak maddeye "uygulanmaz", iki
          // yanıttan birinde eksik) denetlenmemiş sayılır: kaydı yazılmaz, bir kez daha istenir; yine olmazsa sahnesi
          // barajı geçemez.
          let checks: Record<string, CheckAnswer> = s.checks;
          let problem: string | undefined;
          if (look) problem = checklistProblem(checks, list);
          else {
            // Altyazısız videoda "altyazı alanında" kusuru olamaz (denetçi yine de derse sayılmaz).
            const image = settleChecks(s.checks as ImageChecks, subtitles);
            const story = heard.value.shots.find((x) => x.shotId === s.shotId)?.checks;
            const narrated = frames.some((f) => f.shotId === s.shotId);
            problem = checklistProblem(image, IMAGE_CHECKS) ?? (narrated ? checklistProblem(story, STORY_CHECKS) : undefined);
            if (!problem) checks = mergeChecks(image, narrated ? story : undefined);
          }
          if (problem) {
            this.log(msg("log.review.invalid", { shot: s.shotId, reason: problem }));
            continue;
          }
          review.shots[s.shotId] = { score: checklistScore(checks, list), issues: checklistIssues(checks, list), checks };
        }
        // Film denetçisi ders vermez: film kuralları çizim ve yerleşim ajanlarının defterine karışmasın.
        if ("lessons" in out) review.lessons.push(...out.lessons);
        reviewed++;
      } catch (e) {
        // İnceleme videoyu bozmaz; başarısız grup atlanır.
        errors.push(e);
        this.log(msg("log.review.batchSkipped", { error: errorText(e) }));
      }
    };
    await pass(shots);
    // Denetçinin yanıtta atladığı ya da grubu düşen kareler bir kez daha (7 Kas, LLM bölümü: denetçi 49 karenin birini
    // yanıtına koymadı, inceleme "48/49" ile açık kaldı ve yeniden çalıştırmak 49 kareyi baştan inceletirdi).
    const missing = shots.filter((s) => files[s.id] && !Object.hasOwn(review.shots, s.id));
    if (missing.length && reviewed) {
      this.log(msg("log.review.retry", { count: missing.length }));
      await pass(missing);
    }
    return { files, review, unreviewed: !reviewed && errors.length ? errorText(errors[0]) : undefined };
  }

  /**
   * Çekim başına bir kare (yerel Remotion, ücretsiz). `only` verilirse yalnız o çekimler. Kare videoda görüneni
   * gösterir: altyazı kapalıysa gömülmez.
   */
  private async renderShotStills(state: EpisodeState, full: Timeline, dir: string, only?: Set<string>): Promise<Record<string, string>> {
    const timeline = onScreen(state, full);
    // Yazılar açılmış, girişler bitmiş, kişilerin planlanan jestleri görünürken (stillMoment; yoksa çekimin %80'i: ortadan
    // alınca yarım yazı kusur sanılıyordu, %80'de ise çoğu jest bitmişti).
    const frames = Object.fromEntries(
      timeline.visuals
        .filter((v) => !only || only.has(v.shotId))
        .map((v) => [v.shotId, stillFrame(v, timeline.vectorAssets, timeline.fps, timeline.motion?.bpm, timeline.elements)]),
    );
    const outDir = join(dir, "stills");
    await mkdir(outDir, { recursive: true });
    // Manim tahtaları, hazır görseller ve film görselleri render klasöründe yoksa (taslak) kare çıkarmadan önce yazılır.
    const inserts = timeline.visuals.flatMap((v) => (shotInsert(state, v.shotId) ? [v.assetUrl] : []));
    for (const key of [...timeline.visuals.flatMap((v) => (v.overlay ? [v.overlay] : [])), ...inserts, ...(timeline.motion?.images ?? []), ...resolvedFontFiles(timeline.fonts)]) {
      const target = join(dir, "public", ...key.split("/"));
      if (existsSync(target)) continue;
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, await this.bytes(key));
    }
    return renderStills({
      timeline,
      publicDir: join(dir, "public"),
      frames,
      outDir,
      onWait: (pid) => this.log(msg("log.stills.wait", { pid })),
    });
  }

  /**
   * Çekim önizlemelerini depoya yazar (Stüdyo Çekimler sekmesi). Anahtar içerik hash'li: aynı çekim yeniden
   * çizildiğinde tarayıcı eski kareyi önbellekten göstermez.
   */
  private async storeStills(state: EpisodeState, files: Record<string, string>): Promise<void> {
    state.stills ??= {};
    for (const [shotId, file] of Object.entries(files)) {
      const bytes = new Uint8Array(await readFile(file));
      const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 12);
      const key = `assets/stills/${state.id}/${shotId}-${hash}.jpg`;
      await this.deps.store.put(key, bytes, "image/jpeg");
      state.stills[shotId] = { key, mimeType: "image/jpeg" };
    }
  }

  /** Taslak klasörü: ses dosyaları kopyalanır ki kareler render'dan önce çıkarılabilsin. */
  private async draftDir(state: EpisodeState): Promise<string> {
    const dir = resolve(this.deps.workDir, state.id, "draft");
    for (const v of Object.values(state.voice ?? {})) {
      const target = join(dir, "public", ...v.key.split("/"));
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, await this.bytes(v.key));
    }
    return dir;
  }

  /** Render beklemeden önizleme: taslak denetimi kapalıyken de Çekimler sekmesi boş kalmasın. Çıkarılabildiyse true. */
  private async vectorPreviews(state: EpisodeState, only?: Set<string>): Promise<boolean> {
    try {
      const dir = await this.draftDir(state);
      const timeline = withSets(buildTimeline(state, (key) => key, await this.vectorAssets(state, "keyframes")), state);
      await this.storeStills(state, await this.renderShotStills(state, timeline, dir, only));
      /* v8 ignore next -- çekim yoksa buildTimeline daha önce fırlatır */
      const n = only?.size ?? state.shots?.length ?? 0;
      this.log(msg("log.preview.done", { n }));
      return true;
    } catch (e) {
      // Önizleme yardımcıdır; çıkarılamazsa üretim sürer.
      this.log(msg("log.preview.failed", { error: errorText(e) }));
      return false;
    }
  }

  /**
   * Render öncesi "tekrar bak": taslak kareler çıkarılır, denetlenir; sorunlu sahneler eleştiriyle birlikte
   * yönetmene yeniden planlatılır (bir tur). Ses dosyaları taslak klasörüne kopyalanır, kareler ücretsizdir.
   */
  private async vectorRevise(state: EpisodeState): Promise<void> {
    const { script, voice } = state;
    if (!script || !voice || !state.shots) return;
    const dir = await this.draftDir(state);
    const assets = await this.vectorAssets(state, "keyframes");
    const timeline = withSets(buildTimeline(state, (key) => key, assets), state);
    const book = await loadLessons(this.deps.store);
    // Taslak denetimi bir kalite adımıdır: kareler çıkarılamazsa (tarayıcı açılamadı vb.) aşama durmaz, denetimsiz sürer.
    let critique: Awaited<ReturnType<typeof this.critiqueShots>>;
    try {
      critique = await this.critiqueShots(state, "keyframes", timeline, dir, book.lessons.map((l) => l.rule));
    } catch (e) {
      this.log(msg("log.draft.failed", { reason: firstLine(e) }));
      this.unreviewedDraft(state);
      return;
    }
    const { files, review, unreviewed } = critique;
    // Taslak kareler Çekimler sekmesinde hemen görünür (render beklenmez).
    state.stills = {};
    await this.storeStills(state, files);
    await this.save(state);
    // Hiçbir kare denetlenemedi: sahneler yeniden planlanmaz, ama hiçbiri barajı geçmiş de sayılmaz (render onay bekler).
    if (unreviewed) {
      this.log(msg("log.draft.unreviewed", { error: unreviewed }));
      this.unreviewedDraft(state);
      return;
    }

    // Kontrol listesinden 8 barajı (DRAFT_REVIEW.passAtLeast): denetlenmiş ve geçemeyen karesi olan her sahne yeniden
    // planlanır, en kötüden başlanarak. Yalnız denetlenemeyen karesi olan sahnenin düzeltilecek bulgusu yoktur; yeniden
    // planlanmaz ama barajı geçmiş de sayılmaz.
    const bad = (id: string) => review.shots[id] !== undefined && !shotPasses(review.shots[id]);
    const scores = Object.values(review.shots).map((s) => s.score);
    const avg = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : 0;
    const worst = (sceneId: string) =>
      Math.min(...state.shots!.filter((s) => s.sceneId === sceneId).map((s) => review.shots[s.id]?.score ?? 10));
    const scenesToFix = script.scenes
      .filter((sc) => state.shots!.some((s) => s.sceneId === sc.id && bad(s.id)))
      .sort((a, b) => worst(a.id) - worst(b.id));
    this.log(msg("log.draft.summary", { frames: scores.length, avg: avg.toFixed(1), scenes: scenesToFix.length }));
    state.draftReview = { ...review, avg, revisedScenes: scenesToFix.map((s) => s.id) };
    if (scenesToFix.length) await this.reviseRounds(state, scenesToFix, review, bad, book, dir, layoutFixes(timeline, assets));
    this.logBelow(state);
  }

  /** Taslak hiç denetlenemedi: kontrol listeli boş kayıt, her sahne barajın altında sayılır (render yapımcının onayını bekler). */
  private unreviewedDraft(state: EpisodeState): void {
    state.draftReview = { at: new Date().toISOString(), rubric: REVIEW_RUBRIC, shots: {}, lessons: [], avg: 0, revisedScenes: [] };
    this.logBelow(state);
  }

  /** Barajı geçemeyen sahneler kalırsa günlüğe yazılır: render yapımcının açık onayını bekleyecek. */
  private logBelow(state: EpisodeState): void {
    const below = scenesBelow(state.shots!, state.draftReview);
    if (!below.length) return;
    this.log(msg("log.draft.below", {
      min: DRAFT_REVIEW.passAtLeast,
      scenes: below.map((b) => (b.worst === null ? `${b.sceneId} (?)` : `${b.sceneId} (${b.worst})`)).join(", "),
    }));
  }

  /**
   * Taslak düzeltme turları ve render öncesi son kontrol (6 Kas, kullanıcı: "render öncesi son bir AI kontrolü; yeniden
   * oluşturmayı daha iyi besleyelim"; yeniden planlanan sahneler bir daha denetlenmiyordu, kötüleşen plan geri alınmıyor,
   * Stüdyodaki puanlar eski plana ait kalıyordu; yönetmen yalnız eleştiri metnini görüyordu). Her turda sahneler taslak
   * kareleri ve bulgularıyla (önceki denemenin sonucu dahil) yeniden planlanır; yeni planın kareleri yeniden denetlenir;
   * ortalama puanı düşen sahnenin eski planı, çekimleri ve kareleri geri gelir. Hâlâ kötü olanlar DRAFT_REVIEW.rounds
   * tura kadar yeniden denenir. Son kontrol yapılamazsa yeni planlar olduğu gibi kalır.
   */
  private async reviseRounds(
    state: EpisodeState,
    first: NonNullable<EpisodeState["script"]>["scenes"],
    review: EpisodeReview,
    bad: (shotId: string) => boolean,
    book: Awaited<ReturnType<typeof loadLessons>>,
    dir: string,
    firstFixes: Map<string, string[]>,
  ): Promise<void> {
    const script = state.script!;
    const known = book.lessons.map((l) => l.rule);
    const tried = new Map<string, string[]>();
    const kept = new Set<string>();
    let fixes = firstFixes;
    let toFix = first;
    for (let round = 1; toFix.length; round++) {
      const before = new Map(
        toFix.map((sc) => {
          const shots = state.shots!.filter((s) => s.sceneId === sc.id);
          return [sc.id, { plan: structuredClone(state.shotPlan!.scenes.find((e) => e.sceneId === sc.id)?.shots), shots: structuredClone(shots), score: sceneScore(review, shots), images: Object.fromEntries(shots.flatMap((s) => (state.shotImages?.[s.id] ? [[s.id, state.shotImages[s.id]!]] : []))) }];
        }),
      );
      await this.replanScenes(
        state,
        toFix,
        topLessons(book, "director"),
        (shots, scene) => draftFeedback(shots, review, fixes, tried.get(scene.id)),
        (shots) => this.stillImages(state, shots),
      );
      // Son kontrol: yalnız yeniden planlanan sahnelerin yeni kareleri.
      const redo = new Set(state.shots!.filter((s) => before.has(s.sceneId)).map((s) => s.id));
      this.log(msg("log.draft.recheck", { round, scenes: toFix.map((s) => s.id).join(", ") }));
      const assets = await this.vectorAssets(state, "keyframes");
      const timeline = withSets(buildTimeline(state, (key) => key, assets), state);
      let check: Awaited<ReturnType<typeof this.critiqueShots>> | undefined;
      try {
        check = await this.critiqueShots(state, "keyframes", timeline, dir, known, redo);
      } catch (e) {
        this.log(msg("log.draft.recheckSkipped", { error: firstLine(e) }));
      }
      if (!check || check.unreviewed) {
        if (check?.unreviewed) this.log(msg("log.draft.recheckSkipped", { error: check.unreviewed }));
        // Yeni plan kalır ama denetlenmedi: eski planın puanları (aynı çekim kimliğiyle) yeni karelere ait sayılmasın.
        for (const sc of toFix) {
          kept.add(sc.id);
          for (const s of before.get(sc.id)!.shots) delete review.shots[s.id];
        }
        await this.vectorPreviews(state, redo);
        break;
      }
      const reverted = new Set<string>();
      for (const sc of toFix) {
        const old = before.get(sc.id)!;
        const now = state.shots!.filter((s) => s.sceneId === sc.id);
        const after = sceneScore(check.review, now);
        // Düzeltmeye seçilen sahnenin en az bir denetlenmiş (kötü) karesi var: eski puan hep bilinir.
        const was = old.score!.toFixed(1);
        const is = after === undefined ? "?" : after.toFixed(1);
        if (worseScene(check.review, now, { review, shots: old.shots })) {
          // Geri al: eski plan ve çekimler; eski kareleri ve incelemesi hiç silinmedi.
          reverted.add(sc.id);
          state.shotPlan!.scenes.find((e) => e.sceneId === sc.id)!.shots = old.plan!;
          if (state.shotImages) {
            for (const s of now) delete state.shotImages[s.id];
            Object.assign(state.shotImages, old.images);
          }
          const issues = now.flatMap((s, n) => (check.review.shots[s.id]?.issues ?? []).map((i) => `shot ${n + 1} ${i.type}: ${i.detail}`));
          tried.set(sc.id, [
            ...(tried.get(sc.id) ?? []),
            `An earlier re-plan scored ${is} against the current plan's ${was} and was discarded. It planned: ${now.map((s, n) => `shot ${n + 1}: ${s.description}`).join(" | ")}.${issues.length ? ` Its problems: ${issues.join("; ")}.` : ""} Take a different approach.`,
          ]);
          this.log(msg("log.draft.reverted", { scene: sc.id, before: was, after: is }));
          continue;
        }
        kept.add(sc.id);
        for (const s of old.shots) delete review.shots[s.id];
        for (const s of now) {
          const r = check.review.shots[s.id];
          if (r) review.shots[s.id] = r;
        }
        const ids = new Set(now.map((s) => s.id));
        await this.storeStills(state, Object.fromEntries(Object.entries(check.files).filter(([id]) => ids.has(id))));
        this.log(msg("log.draft.kept", { scene: sc.id, before: was, after: is }));
      }
      if (reverted.size) {
        state.shots = script.scenes.flatMap((sc) => (reverted.has(sc.id) ? before.get(sc.id)!.shots : state.shots!.filter((s) => s.sceneId === sc.id)));
      }
      // Ölen çekimlerin kareleri silinir.
      const live = new Set(state.shots!.map((s) => s.id));
      for (const id of Object.keys(state.stills!)) if (!live.has(id)) delete state.stills![id];
      for (const id of Object.keys(review.shots)) if (!live.has(id)) delete review.shots[id];
      await this.save(state);
      if (round >= DRAFT_REVIEW.rounds) break;
      fixes = layoutFixes(timeline, assets);
      toFix = toFix.filter((sc) => state.shots!.some((s) => s.sceneId === sc.id && bad(s.id)));
    }
    const scores = Object.values(review.shots).map((s) => s.score);
    const avg = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : 0;
    state.draftReview = { ...review, avg, revisedScenes: script.scenes.filter((sc) => kept.has(sc.id)).map((sc) => sc.id) };
    this.log(msg("log.draft.final", { avg: avg.toFixed(1), kept: kept.size }));
  }

  /** Çekimlerin depodaki taslak kareleri, sırayla (yönetmene görsel olarak verilir); karesi olmayan atlanır. */
  private async stillImages(state: EpisodeState, shots: PlannedShotState[]): Promise<AgentImage[]> {
    const out: AgentImage[] = [];
    for (const s of shots) {
      const still = state.stills?.[s.id];
      if (still) out.push({ data: await this.bytes(still.key), mimeType: still.mimeType });
    }
    return out;
  }

  /**
   * Sahneleri geri bildirimle yönetmene yeniden planlatır (taslak denetimi, çizilemeyen ana nesne): çekim zamanları
   * yeniden kurulur, boy çeşitliliği yeniden uygulanır, yeni planın nesne/mekânları çizilir.
   */
  /**
   * Yapımcının notuyla yeniden oluşturma (Stüdyo → Çekimler): yalnız notlu sahneler yeniden planlanır, yeni varlıklar
   * çizilir, önizlemeler yenilenir. Otomatik düzeltme turları (animasyon denetimi, taslak incelemesi) bu çalıştırmada
   * yapılmaz: yapımcının istediğini geri almasınlar, aynı sahneler her notta yeniden ücretlenmesin.
   */
  private async userReplans(state: EpisodeState): Promise<void> {
    const asks = state.replans!;
    const scenes = state.script!.scenes.filter((s) => asks[s.id]);
    this.log(msg("log.replan.user", { scenes: scenes.map((s) => s.id).join(", ") }));
    // Eski kare incelemeleri yeni plana ait değil: yeniden planlanan sahnelerin kayıtları silinir (Stüdyo yanlış rozet göstermesin).
    for (const s of state.shots!.filter((x) => asks[x.sceneId])) {
      delete state.review?.shots[s.id];
      delete state.draftReview?.shots[s.id];
    }
    const book = await loadLessons(this.deps.store);
    await this.replanScenes(state, scenes, topLessons(book, "director"), (shots, scene) => {
      const ask = asks[scene.id]!;
      const plan = shots.map((s, n) => `- shot ${n + 1}${ask.shots.includes(s.id) ? " (pointed at)" : ""}: ${s.description}`).join("\n");
      const asked = [
        ask.note ? `The channel's producer reviewed this scene and asks for these changes (follow them exactly):\n"${ask.note}"` : "",
        ask.findings?.length ? `A reviewer scored the rendered frames of this scene and found these problems; fix them where they make sense:\n${ask.findings.join("\n")}` : "",
        `The current plan:\n${plan}`,
        "Keep what works and is not mentioned. To change how an existing prop, background or map looks, give it under a new id with a new description (an existing id keeps its old drawing).",
      ].filter(Boolean);
      return asked.join("\n");
    }, (shots) => this.stillImages(state, shots));
    delete state.replans;
    await this.restageMissing(state);
    state.stills = {};
    await this.vectorPreviews(state);
    if (state.input.qa !== false) await this.checkReplanned(state, new Set(scenes.map((s) => s.id)), book);
  }

  /**
   * Yapımcının notuyla yeniden planlanan sahnelerin son kontrolü: yeni kareleri denetlenir, puanları taslak incelemesine
   * yazılır (Stüdyo yeni planın puanını gösterir, "zayıf çekimleri seç" doğru çalışır). Not geri alınmaz, otomatik
   * yeniden plan yapılmaz. Denetim yapılamazsa üretim sürer.
   */
  private async checkReplanned(state: EpisodeState, sceneIds: Set<string>, book: Awaited<ReturnType<typeof loadLessons>>): Promise<void> {
    const redo = new Set(state.shots!.filter((s) => sceneIds.has(s.sceneId)).map((s) => s.id));
    try {
      const dir = await this.draftDir(state);
      const timeline = withSets(buildTimeline(state, (key) => key, await this.vectorAssets(state, "keyframes")), state);
      const { files, review, unreviewed } = await this.critiqueShots(state, "keyframes", timeline, dir, book.lessons.map((l) => l.rule), redo);
      await this.storeStills(state, files);
      if (unreviewed) {
        this.log(msg("log.draft.recheckSkipped", { error: unreviewed }));
        return;
      }
      const shots = { ...state.draftReview?.shots, ...review.shots };
      const scores = Object.values(shots).map((s) => s.score);
      const avg = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : 0;
      // Eski (kontrol listesiz) taslağın kalan kayıtlarıyla karışan inceleme rubrikli sayılmaz: eski bölüm kapıda durmaz.
      const legacy = Boolean(state.draftReview && state.draftReview.rubric !== REVIEW_RUBRIC && Object.keys(state.draftReview.shots).length);
      state.draftReview = { at: review.at, ...(legacy ? {} : { rubric: review.rubric }), lessons: state.draftReview?.lessons ?? [], revisedScenes: state.draftReview?.revisedScenes ?? [], shots, avg };
      this.logBelow(state);
      const mine = Object.values(review.shots).map((s) => s.score);
      this.log(msg("log.replan.checked", { n: mine.length, avg: (mine.length ? mine.reduce((a, b) => a + b, 0) / mine.length : 0).toFixed(1) }));
    } catch (e) {
      this.log(msg("log.draft.recheckSkipped", { error: firstLine(e) }));
    }
  }

  private async replanScenes(
    state: EpisodeState,
    scenes: NonNullable<EpisodeState["script"]>["scenes"],
    lessons: string[],
    feedbackOf: (shots: PlannedShotState[], scene: NonNullable<EpisodeState["script"]>["scenes"][number]) => string,
    /** Sahnenin taslak kareleri (yönetmen görsel olarak görür); yoksa yalnız metin. */
    imagesOf?: (shots: PlannedShotState[]) => Promise<AgentImage[]>,
  ): Promise<void> {
    const script = state.script!;
    const voice = state.voice!;
    const durations = Object.fromEntries(script.scenes.map((s) => [s.id, (voice[s.id]?.durationMs ?? 0) / 1000]));
    // Yeniden planlanan sahnenin hazır resimleri aynı sahnede kalır; öteki sahnelerinkine dokunulmaz.
    const stay = { ...state.shotImages };
    const pictures = new Map(scenes.map((scene) => {
      const own = state.shots!.filter((s) => s.sceneId === scene.id && stay[s.id]).map((s, i) => ({ n: i + 1, image: stay[s.id]!, id: s.id }));
      for (const { id } of own) delete stay[id];
      return [scene.id, own.map(({ n, image }): SceneImage => ({ n, image }))] as const;
    }));
    await mapLimit(scenes, this.deps.concurrency ?? 3, async (scene) => {
      const shots = state.shots!.filter((s) => s.sceneId === scene.id);
      const feedback = feedbackOf(shots, scene);
      const images = imagesOf ? await imagesOf(shots) : [];
      const replanned = await this.planVectorScene(state, scene, /* v8 ignore next -- süreler senaryonun bütün sahnelerinden kurulur */ durations[scene.id] ?? 0, lessons, feedback, images, pictures.get(scene.id));
      const entry = state.shotPlan!.scenes.find((s) => s.sceneId === scene.id);
      if (entry) entry.shots = replanned;
    });
    layoutDialoguePlan(state);
    state.shots = resolveShotTimes(state.shotPlan!, script.scenes.map((s) => s.id), voice);
    if (state.acceptedWeak) state.acceptedWeak = state.acceptedWeak.filter((id) => !scenes.some((s) => id.startsWith(`${s.id}-sh`)));
    let placed = stay;
    for (const scene of scenes) {
      const own = pictures.get(scene.id)!;
      if (own.length) placed = this.placeImages(state, state.shots.filter((s) => s.sceneId === scene.id), own, placed);
    }
    this.varyShots(state);
    // Düzeltilen planın yeni nesne/mekânları çizilir.
    await this.vectorPropsDraw(state);
    await this.narratedActions(state);
  }

  /**
   * Anlatılan eylem jest olarak (narrated-action.ts): açıklama "Babbage sketches", "Ryan types on a laptop", "Bell shakes
   * his head" derken yönetmen kişiye genel bir anlatma jesti verdiyse ya da hiç vermediyse kod verir. Varlıklar çizildikten
   * sonra (her plan ve yeniden plandan sonra yeniden kurulur): eklenen jest render'ın kurgusuyla denetlenir (@ys/video/lint);
   * sahnelenemiyorsa (masa yok, ele verilecek kâğıt yok) ya da yeni bir kusur doğuruyorsa çekim olduğu gibi kalır. Denetim
   * çalışamazsa üretim durmaz.
   */
  private async narratedActions(state: EpisodeState): Promise<void> {
    try {
      const timeline = buildTimeline(state, (key) => key, await this.vectorAssets(state, "keyframes"));
      const lint = (v: (typeof timeline.visuals)[number]) => lintShot(v, timeline.vectorAssets, { fps: timeline.fps, width: timeline.width, height: timeline.height });
      let n = 0;
      for (const v of timeline.visuals.filter((x) => x.vector)) {
        const shot = state.shots!.find((s) => s.id === v.shotId)!;
        const acted = withNarratedActions(v.vector!, shot.description, state.cast!.characters, v.durationInFrames / timeline.fps, shot.intent);
        // Duygu yüz ifadesidir, sahnelemeyi değiştirmez: eylem denetimden geçmese de uygulanır.
        const base = acted && addsNoDefect(lint(v), lint({ ...v, vector: acted })) ? acted : v.vector!;
        const next = withNarratedMoods(base, shot.description, state.cast!.characters) ?? (base === v.vector ? undefined : base);
        if (!next) continue;
        shot.vector = next;
        n++;
      }
      if (!n) return;
      this.log(msg("log.shots.actions", { n }));
      await this.save(state);
    } catch (e) {
      this.log(msg("log.shots.actionsFailed", { error: errorText(e) }));
    }
  }

  /**
   * Ana nesne (en az QUALITY_GATE.keyPropShots çekimde) kapıdan geçemedi ve sade çizimi de geçemedi: onu kullanan
   * sahneler onsuz yeniden planlanır. Eskiden nesne render'da sessizce düşüyor, hikâyesi onun üstüne kurulu çekimler boş
   * odada kolları açık kişilere dönüyordu (BASIC bölümü, 3 Kas: teleprinter 14 çekimde). Yönetmene reddedilen nesne
   * zaten sunulmaz (planVectorScene); yeni bir tarif getirirse o taze çizilir.
   */
  private async restageMissing(state: EpisodeState): Promise<void> {
    const props = state.vectorProps ?? {};
    /* v8 ignore next -- kare aşaması çekim ister */
    const shots = state.shots ?? [];
    const assetsOf = (s: PlannedShotState) => (s.vector ? [s.vector.background, ...s.vector.layers.map((l) => l.asset)] : []);
    const uses = (id: string) => shots.filter((s) => s.vector?.layers.some((l) => l.asset === id)).length;
    const missing = new Set(Object.keys(props).filter((id) => props[id]!.rejected && uses(id) >= QUALITY_GATE.keyPropShots));
    if (!missing.size) return;
    const hit = shots.filter((s) => assetsOf(s).some((a) => a !== undefined && missing.has(a)));
    const scenes = state.script!.scenes.filter((sc) => hit.some((s) => s.sceneId === sc.id));
    this.log(msg("log.props.restage", { names: [...missing].join(", "), n: hit.length, scenes: scenes.map((s) => s.id).join(", ") }));
    await this.replanScenes(state, scenes, topLessons(await loadLessons(this.deps.store), "director"), (list) =>
      list
        .map((s, n) => {
          const gone = assetsOf(s).filter((a): a is string => a !== undefined && missing.has(a));
          return gone.length
            ? `- shot ${n + 1}: ${gone.map((id) => `${id} (${props[id]!.description})`).join(", ")} could not be drawn and is not available. Stage the shot without it: show the narrated idea with the listed props and characters (or an on-screen text), and drop gestures that only make sense with it (typing needs a keyboard, reading needs a page).`
            : "";
        })
        .filter(Boolean)
        .join("\n"),
    );
  }

  /**
   * Seslendirilecek sahnelerdeki yabancı terimlerin okunuşu: yerleşik sözlük (dile göre) ve telaffuz ajanının buldukları
   * (bölüm başına bir ucuz çağrı; sonuç state.pronunciations'a yazılır, elle düzeltilen okunuş korunur). Ajan
   * çalışamazsa yalnız sözlükle sürer: ses yine üretilir.
   */
  private async pronunciations(state: EpisodeState, scenes: NonNullable<EpisodeState["script"]>["scenes"], book: PronunciationBook): Promise<Record<string, string>> {
    state.pronunciations ??= {};
    const known = pronunciationTerms(state, book), knownKeys = new Set(Object.keys(known).map(pronunciationTermKey));
    try {
      const out = await this.agent(
        state,
        "voice",
        pronouncer({ language: state.input.lang, text: scenes.map((s) => s.narration).join("\n\n"), known: Object.keys(known) }, this.agentDepsFor(state)),
      );
      for (const t of out.terms) {
        const parsed = PronunciationEntry.safeParse({ lang: pronunciationLanguage(state.input.lang), written: t.written, spoken: t.spoken });
        if (parsed.success && parsed.data.spoken !== parsed.data.written && !knownKeys.has(pronunciationTermKey(parsed.data.written))) {
          state.pronunciations[parsed.data.written] = parsed.data.spoken;
          knownKeys.add(pronunciationTermKey(parsed.data.written));
        }
      }
      await this.save(state);
    } catch (e) {
      this.log(msg("log.voice.pronounceFailed", { error: errorText(e) }));
    }
    return pronunciationTerms(state, book);
  }

  /**
   * Animasyon denetimi (3 Kas, kullanıcı: "SVG ve animasyonda sıfır hata, anlamsız hata olmasın; gerektiğinde sahneleri
   * yeniden kur"): planın her çekimi render'ın kurgusuyla ölçülür (@ys/video/lint; model yok, ücretsiz). İzleyicinin
   * göreceği hatası olan sahneler bulgularla bir tur yeniden planlanır (en çok hatalıdan, en çok ANIMATION_LINT.maxShare);
   * kodun anlamı koruyarak düzelttikleri (yakındaki kitap ele verilir, hedefsiz işaret anlatmaya döner) yönetmene ders
   * olarak söylenir. Kalanları render kodun yedeğiyle çizer (saçma poz gösterilmez); bulgular state.lint'e yazılır.
   * Denetim çalışamazsa üretim durmaz.
   */
  private async lintRevise(state: EpisodeState): Promise<void> {
    const check = async () => {
      const timeline = withSets(buildTimeline(state, (key) => key, await this.vectorAssets(state, "keyframes")), state);
      return { shots: timeline.visuals.length, issues: timeline.visuals.flatMap((v) => lintShot(v, timeline.vectorAssets, { fps: timeline.fps, width: timeline.width, height: timeline.height })) };
    };
    try {
      const first = await check();
      const sceneOf = new Map(state.shots!.map((s) => [s.id, s.sceneId]));
      const visible = (list: typeof first.issues) => list.filter((i) => i.replan);
      const weight = (sceneId: string) => visible(first.issues).filter((i) => sceneOf.get(i.shotId) === sceneId).length;
      const limit = Math.max(1, Math.ceil(state.script!.scenes.length * ANIMATION_LINT.maxShare));
      const scenes = state
        .script!.scenes.filter((sc) => weight(sc.id) > 0)
        .sort((a, b) => weight(b.id) - weight(a.id))
        .slice(0, limit);
      const found = visible(first.issues).length;
      this.log(msg("log.lint.summary", { shots: first.shots, issues: found, fixed: first.issues.length - found, scenes: scenes.length }));
      // Ekran öğesinin metni yapımcınındır: okunmayacak kadar küçülürse yalnız bildirilir.
      if (state.input.dialogue?.elements?.length) {
        const small = smallElements(buildTimeline(state, (key) => key, await this.vectorAssets(state, "keyframes")));
        if (small.length) this.log(msg("log.lint.smallElements", { ids: small.join(", ") }));
      }
      let issues = first.issues;
      if (scenes.length) {
        await this.replanScenes(state, scenes, topLessons(await loadLessons(this.deps.store), "director"), (shots) =>
          shots
            .map((s, n) => {
              const lines = first.issues
                .filter((i) => i.shotId === s.id)
                .map((i) => `${i.replan ? "" : "code fixed: "}${i.code}${i.layer === undefined ? "" : ` (layer ${i.layer})`}: ${i.detail}`);
              return lines.length ? `- shot ${n + 1}: ${lines.join("; ")}` : "";
            })
            .filter(Boolean)
            .join("\n"),
        );
        issues = (await check()).issues;
        this.log(msg("log.lint.after", { issues: visible(issues).length }));
      }
      state.lint = { found, revisedScenes: scenes.map((s) => s.id), issues };
      await this.save(state);
    } catch (e) {
      this.log(msg("log.lint.failed", { error: errorText(e) }));
    }
  }

  /**
   * Ana nesne kapıdan geçemedi: bir kez daha, sade ve ikon gibi bir tarifle (aynı referans aramasıyla) çizilir. Reddedilen
   * ana nesnelerin çizimleri kapıda 5–6/10 ile kalmıştı (ayrıntılı çizimde bir parça yanlış: "daktilo gibi", "arka plan
   * siyah değil"); izleyicinin bir bakışta tanıması için sade biçim yeter. Yeni tarif yeni anahtara gider, bölümde bir
   * kez denenir (retried). Geçerse true.
   */
  private async retryKeyProp(state: EpisodeState, id: string, p: NonNullable<EpisodeState["vectorProps"]>[string], uses: number): Promise<boolean> {
    if (p.retried || uses < QUALITY_GATE.keyPropShots) return false;
    this.log(msg("log.props.keyRetry", { id, n: uses }));
    try {
      p.key = (await this.designAsset(state, "keyframes", { kind: "prop", id, name: id, description: `${p.description} ${ICONIC_PROP}`, reference: p.reference ?? searchQuery(p.description) })).key;
      delete p.rejected;
    } catch (e) {
      if (!(e instanceof AssetRejectedError)) throw e;
    }
    p.retried = true;
    await this.save(state);
    return p.key !== undefined;
  }
  /** Defter şişince benzer dersler birleştirilir; küratör başarısız olursa defter olduğu gibi kalır. */
  private async curate(state: EpisodeState, book: LessonBook): Promise<void> {
    try {
      await curateLessons(book, {
        deps: this.agentDepsFor(state),
        onCall: async (target, res, before) => {
          await this.agent(state, "review", Promise.resolve(res));
          this.log(msg("log.lessons.curated", { target, before, after: res.data.rules.length }));
        },
      });
    } catch (e) {
      this.log(msg("log.lessons.curatorSkipped", { error: errorText(e) }));
    }
  }

  /**
   * Kare aşamasının vektör karşılığı: yeni nesne/mekânları çizer, sonra (kare kontrolü açıksa) taslak kareleri
   * gözden geçirip sorunlu sahneleri yeniden planlatır.
   */
  private async vectorProps(state: EpisodeState): Promise<void> {
    if (state.replans && Object.keys(state.replans).length) return this.userReplans(state);
    await this.vectorPropsDraw(state, true);
    await this.narratedActions(state);
    await this.restageMissing(state);
    await this.lintRevise(state);
    if (state.input.qa !== false) await this.vectorRevise(state);
    else {
      state.stills = {};
      await this.vectorPreviews(state);
    }
  }

  /**
   * Çekimlerin istediği yeni nesne ve mekânları çizer (kütüphanedekiler ücretsiz). `preview`: çizim sürerken bütün
   * varlıkları hazır olan çekimin karesi hemen çıkarılır (yerel, ücretsiz); eskiden Çekimler sekmesi bütün nesneler
   * bitene kadar boş kalıyordu (Microsoft bölümü, 1 Kas: 39 nesne). Sonraki taslak denetimi/önizleme hepsini yeniler.
   */
  private async vectorPropsDraw(state: EpisodeState, preview = false): Promise<void> {
    // Yalnız güncel çekimlerin kullandığı nesneler çizilir: atılan/yeniden planlanan sahnelerin nesnelerine para gitmez.
    /* v8 ignore next -- iki çağıran da (kare aşaması, taslak denetimi) çekim ister */
    const shots = state.shots ?? [];
    await this.setDressing(state, shots);
    const props = state.vectorProps ?? {};
    const used = new Set(
      shots.flatMap((s) => (s.vector ? [s.vector.background, ...s.vector.layers.map((l) => l.asset)].filter(Boolean) : [])),
    );
    // Set eşyası, mekânı çekimlerde kullanılıyorsa çizilir.
    const rooms = new Set(shots.flatMap((s) => (s.vector?.background ? [baseBackgroundId(s.vector.background)] : [])));
    const todo = Object.entries(props).filter(([id, p]) => !p.key && (!state.shots || used.has(id) || (p.set !== undefined && rooms.has(p.set))));
    const failed: Text[] = [];
    const waiting = new Set(todo.map(([id]) => id));
    const shown = new Set<string>();
    let previewing = preview && todo.length > 0;
    let previews = Promise.resolve();
    // Bekleyen varlığı kalmayan çekimler tek render'da çıkarılır; render'lar sırayla (makinede tek Remotion işi).
    const showReady = () => {
      const ready = shots.filter((s) => s.vector && !shown.has(s.id) && ![s.vector.background, ...s.vector.layers.map((l) => l.asset)].some((a) => a && waiting.has(a)));
      if (!previewing || !ready.length) return;
      for (const s of ready) shown.add(s.id);
      previews = previews.then(async () => {
        // İlk hatadan sonra denenmez (tarayıcı açılamıyorsa her nesnede yeniden düşmesin).
        if (previewing && !(await this.vectorPreviews(state, new Set(ready.map((s) => s.id))))) previewing = false;
        await this.save(state);
      });
    };
    // Önceki planın kareleri yanıltır: çekim kareleri hazır oldukça yeniden dolar. Timeline kare kaydını ister
    // (vektörde boş; aşama sonunda da boşaltılır).
    if (previewing) {
      state.stills = {};
      state.keyframes ??= {};
    }
    showReady();
    try {
      await mapLimit(todo, this.deps.concurrency ?? 3, async ([id, p]) => {
        try {
          p.key =
            p.map || p.flag
              ? await this.realWorldAsset(state, id, p)
              : (await this.designAsset(state, "keyframes", { kind: p.kind ?? "prop", id, name: id, description: p.description, reference: p.reference })).key;
          await this.save(state);
        } catch (e) {
          // Yalnız kesin sonuçlar nesneyi düşürür (kapı reddi, harita/bayrak verisi yok). Ağ ya da model hatası aşamayı
          // durdurur ki devam edince yeniden denensin; yoksa nesne sessizce videodan kaybolurdu.
          if (!(e instanceof AssetRejectedError) && !p.map && !p.flag) throw e;
          if (e instanceof AssetRejectedError) p.rejected = true;
          // Ana nesne (birden çok çekimde) bir kez sade, ikon gibi bir çizimle yeniden denenir.
          const uses = shots.filter((s) => s.vector?.layers.some((l) => l.asset === id)).length;
          if (!(e instanceof AssetRejectedError) || !(await this.retryKeyProp(state, id, p, uses))) failed.push(msg("log.item", { id, error: errorText(e) }));
        }
        // Aşamayı durduran hatada kare çıkarılmaz (nesnesi eksik çekim yanıltır).
        waiting.delete(id);
        showReady();
      });
    } finally {
      // Aşama düşse de süren önizleme bitmeden dönülmez (durumu arkadan yazmasın).
      await previews;
    }
    state.keyframes = {};
    // Çizilemeyen nesne çekimden düşer; video yine de çıkar.
    if (failed.length) this.log(msg("log.props.failed", { n: failed.length, list: joinTexts(failed, "log.join.indented") }));
    await this.vectorSideViews(state);
    await this.vectorBackgroundViews(state);
  }

  /**
   * Set eşyası (input.setDressing, verilmezse açık): çekimlerin kullandığı ve henüz döşenmemiş mekânlar için set
   * düzenleyiciye tek çağrı; seçtiği eşyalar vectorProps'a mekânıyla girer ve öbür nesnelerle birlikte referansla
   * çizilip kapıdan geçer. Harita ve bayrak arka planı döşenmez. Çağrı düşerse günlüğe yazılır, mekânlar kaydedilmez
   * (sonraki çalışmada yeniden sorulur).
   */
  private async setDressing(state: EpisodeState, planned: PlannedShotState[]): Promise<void> {
    if (state.input.setDressing === false) return;
    const props = state.vectorProps ?? {};
    const sets = state.sets ?? {};
    const shots = planned.filter((s) => s.vector?.background);
    const roomOf = (s: (typeof shots)[number]) => baseBackgroundId(s.vector!.background!);
    const rooms = new Set(shots.map(roomOf));
    const places = [
      ...(state.cast?.locations ?? []).map((l) => ({ id: l.id, name: l.name, description: l.visualDescription })),
      ...Object.entries(props).flatMap(([id, p]) => (p.kind === "background" && !p.map && !p.flag ? [{ id, name: id, description: p.description }] : [])),
    ].filter((p) => rooms.has(p.id) && !sets[p.id]);
    if (!places.length) return;
    // Yönetmenin o mekânda kullandığı nesneler: aynısı set eşyası olarak tekrarlanmasın.
    const propsIn = (room: string) =>
      [...new Set(shots.filter((s) => roomOf(s) === room).flatMap((s) => s.vector!.layers.map((l) => l.asset)))].flatMap((a) =>
        props[a] && props[a]!.kind !== "background" ? [`${a}: ${props[a]!.description}`] : [],
      );
    const title = state.story?.title;
    const topic = title && title !== state.input.topic ? `${title} (${state.input.topic})` : state.input.topic;
    let out: SetDressOut;
    try {
      out = await this.agent(state, "keyframes", setDresser({ topic, places: places.map((p) => ({ ...p, props: propsIn(p.id) })) }, this.agentDepsFor(state)));
    } catch (e) {
      this.log(msg("log.sets.skipped", { error: errorText(e) }));
      return;
    }
    let n = 0;
    state.vectorProps = props;
    state.sets = sets;
    for (const place of places) {
      const pieces = out.locations.find((l) => l.id === place.id)?.pieces ?? [];
      sets[place.id] = pieces.map((piece, i) => {
        const id = `set-${place.id}-${i + 1}`;
        props[id] = { description: piece.description, kind: "prop", reference: piece.reference, set: place.id };
        return id;
      });
      n += pieces.length;
    }
    this.log(msg("log.sets.planned", { places: places.length, n }));
    await this.save(state);
  }

  /**
   * Yan görünüş (input.sideViews): çekimlerde yer değiştiren (walk/move/slide_in) karakterlerin sağa bakan ikinci
   * çizimi. Onaylı ön çizime bakılarak çizilir ve kapıda ön çizimle aynı kişi mi diye denetlenir. Anahtar ön çizimden
   * türer, kütüphanede durur: tekrar kullanılan karakterde para gitmez. Geçemezse karakter önden yürür (null, yeniden
   * çizilmez).
   */
  private async vectorSideViews(state: EpisodeState): Promise<void> {
    if (!state.input.sideViews) return;
    const sides = (state.sideViews ??= {});
    const moving = new Set(
      (state.shots ?? []).flatMap((s) =>
        (s.vector?.layers ?? []).filter((l) => l.anims.some((a) => a.type === "walk" || a.type === "move" || a.type === "slide_in")).map((l) => l.asset),
      ),
    );
    // Seçimi değişen karakterin eski yan çizimi geçersizdir: yeni ön çizim için yeniden çizilir.
    const todo = (state.cast?.characters ?? []).filter((c) => {
      const front = state.concept?.selected[c.id]?.key;
      return moving.has(c.id) && front && sides[c.id]?.key !== sideKeyOf(front);
    });
    await mapLimit(todo, this.deps.concurrency ?? 3, async (c) => {
      const front = state.concept!.selected[c.id]!.key;
      sides[c.id] = { key: sideKeyOf(front), ok: await this.designSideView(state, c, front) };
      await this.save(state);
    });
  }

  /**
   * Ters açı (input.reverseViews, verilmezse açık): çok kullanılan odaya bir kez aynı yerin karşı tarafı çizilir
   * (variety.ts REVERSE); aynı odada art arda gelen çekimler iki açı arasında gider. Anahtar asıl çizimden türer,
   * kütüphanede durur. Asıl çizimi değişen odanın eski ters açısı kullanılmaz, yenisi çizilir. Harita/bayrak arka
   * planına ters açı yok. Geçemezse (ok false) oda tek açıdan görünür.
   */
  private async vectorBackgroundViews(state: EpisodeState): Promise<void> {
    if (state.input.reverseViews === false) return;
    const views = (state.backgroundViews ??= {});
    const todo = reverseCandidates(state.shots ?? []).flatMap((id) => {
      const key = backgroundKeyOf(state, id);
      return key && views[id]?.key !== reverseKeyOf(key) ? [{ id, key }] : [];
    });
    await mapLimit(todo, this.deps.concurrency ?? 3, async ({ id, key }) => {
      views[id] = { key: reverseKeyOf(key), ok: await this.designReverseView(state, id, key) };
      await this.save(state);
    });
    reverseShots(this.buildContext(), state);
  }

  /** Ters açıyı çizer ya da kütüphaneden alır; kapıdan geçerse true. */
  private designReverseView(state: EpisodeState, id: string, sourceKey: string): Promise<boolean> {
    const location = state.cast?.locations.find((l) => l.id === id);
    const name = location?.name ?? id;
    return this.designDerivedView(state, {
      id,
      kind: "background",
      key: reverseKeyOf(sourceKey),
      sourceKey,
      entityId: reverseAssetId(id),
      name: msg("log.reverse.name", { name }),
      fallback: msg("log.reverse.fallback", { name }),
      designer: (source) => ({
        kind: "background",
        name,
        description: location?.visualDescription ?? state.vectorProps?.[id]?.description ?? name,
        view: "reverse",
        ...(source.floorY === undefined ? {} : { floorY: source.floorY }),
      }),
      gateDescription: `The same place as in the reference image, seen from the opposite side (a reverse angle): the wall or view that faces it. Judge whether it is clearly the same place (architecture, materials, colours, light, style), not whether the wall content is identical.`,
      // Zemin çizgisi asıl görünüşünki: kesmede kişiler aynı yükseklikte durur.
      meta: (source) => ({ ...(source.floorY === undefined ? {} : { floorY: source.floorY }) }),
    });
  }

  /** Yan görünüşü çizer ya da kütüphaneden alır; kapıdan geçerse true. */
  private designSideView(state: EpisodeState, c: { id: string; name: string; visualDescription: string }, frontKey: string): Promise<boolean> {
    return this.designDerivedView(state, {
      id: c.id,
      kind: "character",
      key: sideKeyOf(frontKey),
      sourceKey: frontKey,
      entityId: sideAssetId(c.id),
      name: msg("log.side.name", { name: c.name }),
      fallback: msg("log.side.fallback", { name: c.name }),
      designer: () => ({ kind: "character", name: c.name, description: c.visualDescription, view: "side" }),
      gateDescription: `The same person as in the reference image, drawn in side view (profile) facing right. Judge identity (face, hair, headgear, outfit, colours), not the viewing angle.`,
      validate: (svg) => {
        const missing = RIG.required.filter((id) => !svg.includes(`id="${id}"`));
        if (missing.length) throw new LocalizedError(msg("err.asset.rigMissing", { parts: missing.join(", ") }));
      },
      meta: (front) => ({ realHeight: front.realHeight, grounded: true, ...(front.proportion ? { proportion: front.proportion } : {}) }),
    });
  }

  /**
   * Onaylı bir çizimden türeyen ikinci görünüş (karakterin yan görünüşü, arka planın ters açısı). Kütüphanede kapıdan
   * geçmiş hali varsa alınır; yoksa onaylı çizime (SVG ve görüntüsü) bakılarak çizilir, kapıda onunla karşılaştırılır
   * ("referans" onaylı çizimin görüntüsüdür: aynı kişi / aynı yer mi). Anahtar kaynaktan türer: tekrar kullanılan
   * çizimde para gitmez. Geçemezse en iyi deneme Stüdyo'da gösterilir (insan kabul ederse kullanılır); false döner.
   */
  private async designDerivedView(state: EpisodeState, view: DerivedView): Promise<boolean> {
    const { key, kind, entityId } = view;
    const label = trText(view.name);
    const record = (check: AssetCheck) => ((state.assetChecks ??= {})[key] = check);
    const cached = VectorAssetMeta.safeParse((await getJson(this.deps.store, `${key}.json`)) ?? {}).data;
    if (cached?.check?.passed && (await this.deps.store.get(key))) {
      record({ ...cached.check, entityId });
      this.log(msg("log.asset.fromLibrary", { name: view.name }));
      return true;
    }
    // İnsanın reddettiği paylaşılan çizim yerinde yeniden çizilmez (kütüphane bir bölümün kararıyla değişmez).
    if (cached?.check?.override?.decision === "rejected") {
      record({ ...cached.check, entityId });
      this.log(view.fallback);
      return false;
    }
    const front = new TextDecoder().decode(await this.bytes(view.sourceKey));
    const frontMeta = VectorAssetMeta.parse((await getJson(this.deps.store, `${view.sourceKey}.json`)) ?? {});
    const references = [await rasterizeSvg(front)];
    const brief: AssetBrief = { kind, id: view.id, name: label, description: view.gateDescription };
    let best: { svg: string; res: GateResult } | undefined;
    let fix: string | undefined;
    let previous: string | undefined;
    let draws = 0;
    for (let attempt = 1; attempt <= QUALITY_GATE.maxDraws; attempt++) {
      draws = attempt;
      let out: VectorAssetOut;
      try {
        out = await this.agent(
          state,
          "keyframes",
          vectorDesigner(
            { ...view.designer(frontMeta), ...(kind === "character" ? { proportion: frontMeta.proportion ?? null } : {}), lineStyle: lineStyleOf(state), front: unweldLimbs(front), references, fix, previous: previous && unweldLimbs(previous), rebuildLimbs: limbsFailed(best?.res.scores.limbs) },
            state.style!,
            this.agentDepsFor(state),
          ),
        );
      } catch (e) {
        // Tasarımcının kendi hatası bir çizim hakkı yer; iptal gibi diğer hatalar yukarı çıkar.
        if (!(e instanceof AgentError)) throw e;
        this.log(msg("log.asset.designerError", { name: view.name, attempt, error: firstLine(e) }));
        continue;
      }
      let svg: string;
      try {
        const clean = sanitizeSvg(out.svg);
        // Arka plan sahnenin tamamıdır: zemini atılmaz.
        svg = kind === "background" ? clean : stripBackdrop(clean, svgSize(clean));
        view.validate?.(svg);
        if (kind === "character") svg = weldLimbs(svg, lineStyleOf(state), rigFor({ meta: frontMeta }, true).pivots, true);
      } catch (e) {
        fix = `- The SVG was invalid: ${trText(errorText(e))}`;
        this.log(msg("log.asset.invalidSvg", { name: view.name, attempt, error: errorText(e) }));
        continue;
      }
      const res = await this.gateCheck(state, "keyframes", brief, svg, references);
      const passed = gatePasses(kind, res.scores);
      if (betterGate(kind, res.scores, best?.res.scores)) best = { svg, res };
      this.log(msg("log.asset.attempt", { name: view.name, attempt, score: scoreText(kind, res), mark: passed ? "✓" : "✗" }));
      if (passed) break;
      previous = svg;
      fix = res.defects.map((d) => `- ${d}`).join("\n");
    }
    if (!best) {
      this.log(view.fallback);
      return false;
    }
    const check: AssetCheck = {
      kind,
      name: label,
      guess: best.res.guess,
      recognizable: best.res.scores.recognizable,
      fidelity: best.res.scores.fidelity,
      limbs: best.res.scores.limbs,
      floorReads: best.res.scores.floorReads,
      passed: gatePasses(kind, best.res.scores),
      defects: best.res.defects,
      attempts: draws,
      sources: [],
      refs: [],
      // Sahibi "<kimlik>~side" / "<kimlik>~rev": Stüdyo'daki kabul/ret asıl çizimi (konsept seçimini) değil bu görünüşü etkiler.
      entityId,
    };
    const meta = view.meta(frontMeta);
    if (!check.passed) {
      // En iyi deneme yalnız Stüdyo'da gösterilir; insan kabul ederse kullanılır.
      const rejectedKey = key.replace(/\.svg$/, ".rejected.svg");
      await this.deps.store.put(rejectedKey, new TextEncoder().encode(best.svg), "image/svg+xml");
      await putJson(this.deps.store, `${rejectedKey}.json`, meta);
      record({ ...check, rejectedKey });
      this.log(view.fallback);
      return false;
    }
    record(check);
    await this.deps.store.put(key, new TextEncoder().encode(best.svg), "image/svg+xml");
    await putJson(this.deps.store, `${key}.json`, { ...meta, check });
    this.log(msg("log.asset.drawn", { name: view.name, kb: (best.svg.length / 1024).toFixed(1), draws }));
    return true;
  }

  /**
   * Harita ve bayrak: gerçek veriden kodla üretilir (model çağrısı yok, ücretsiz). Anahtar tariften türetilir;
   * aynı harita başka bölümde tekrar üretilmez.
   */
  private async realWorldAsset(state: EpisodeState, id: string, p: NonNullable<EpisodeState["vectorProps"]>[string]): Promise<string> {
    /* v8 ignore next -- tek çağıran kare aşamasıdır ve stil ister */
    const palette = state.style?.palette ?? [];
    // Tarihî harita: o yılın sınırları (Cliopatria). Veri yüklenemezse yalnız kara çizilir; anahtar veri sürümünü taşır,
    // veri sonradan gelince harita sınırlarıyla yeniden üretilir.
    const history = p.map?.year !== undefined ? await this.history() : undefined;
    const source = p.map ? { map: p.map, lang: state.input.lang, palette, ...(p.map.year !== undefined ? { history: history ? HISTORY.version : "none" } : {}) } : { flag: p.flag };
    const hash = createHash("sha256").update(JSON.stringify({ v: GEO_VERSION, ...source })).digest("hex").slice(0, 32);
    const key = `library/vector/geo/${hash}.svg`;
    if ((await this.deps.store.get(key)) && (await this.deps.store.get(`${key}.json`))) {
      this.log(msg("log.geo.fromLibrary", { id }));
      return key;
    }
    const out = p.map ? await generateMap(p.map, state.input.lang, palette, history) : await generateFlag(p.flag!);
    const svg = sanitizeSvg(out.svg);
    if (out.meta.globe) out.meta.globe.texture = sanitizeSvg(out.meta.globe.texture);
    // Önce meta: SVG var ama meta yoksa "exact" bilgisi kaybolur (deniz dikdörtgeni silinir, çizgi stili uygulanır).
    await putJson(this.deps.store, `${key}.json`, out.meta);
    await this.deps.store.put(key, new TextEncoder().encode(svg), "image/svg+xml");
    this.log(msg(p.map ? "log.geo.map" : "log.geo.flag", { id, kb: (svg.length / 1024).toFixed(0) }));
    return key;
  }

  /** Tarihî sınır verisi; indirilemezse undefined (harita sınırsız çizilir, bölüm durmaz). */
  private async history(): Promise<Polity[] | undefined> {
    try {
      return await loadHistory({ store: this.deps.store, log: this.log });
    } catch (e) {
      this.log(msg("log.history.failed", { error: errorText(e) }));
      return undefined;
    }
  }

  private buildContext(): BuildContext {
    return { store: this.deps.store, log: this.log };
  }

  /** Timeline'a gömülecek SVG'ler; eksik 3D figürler önce tamamlanır. */
  private async vectorAssets(state: EpisodeState, stage: Stage): Promise<Record<string, VectorAsset>> {
    await this.figures(state, stage);
    return readVectorAssets(this.deps.store, state);
  }

  private async keyframe(
    state: EpisodeState,
    stage: Stage,
    prompt: string,
    characterIds: string[] | undefined,
    locationId: string | undefined,
    signal?: AbortSignal,
    refId?: string,
  ) {
    const style = state.style;
    if (!style) throw new LocalizedError(msg("err.missing", { what: "style" }));
    const { refs, text } = await this.shotReferences(state, stage, prompt, characterIds, locationId, refId as string, signal);
    // Stili karttan kilitle: kartlı karakterin kayıtlı stili varsa bölüm stilinin ön ekinin yerine geçer. Gerçekçi görünümde
    // geçmez: çizgi karakterin kartı gerçekçi videoyu çizgiye çevirmesin.
    const cards = state.cardCast ?? {};
    let prefix = style.promptPrefix;
    for (const id of state.input.look === "realistic" ? [] : characterIds ?? []) {
      if (!cards[id]) continue;
      const lock = (await this.cardOf(cards[id]!)).artStyle;
      if (lock) {
        prefix = lock;
        break;
      }
    }
    return this.deps.gateway.generate(
      {
        capability: refs.length ? "i2i_multiref" : "t2i",
        quality: state.input.tier === "premium" ? "hero" : "standard",
        prompt: [prefix, anonymizeNames(prompt, state.cast?.characters ?? []), text, FRAME_RULES].filter(Boolean).join(". "),
        negativePrompt: [...style.negativeRules, FRAME_NEGATIVE].join(", "),
        aspectRatio: this.aspect(state),
        refs,
        // Elle yeniden çizimde farklı seed: istek özeti değişir, önbellekteki eski kare dönmez.
        ...(refId && state.redraws?.[refId] ? { seed: state.redraws[refId] } : {}),
      },
      this.runOptions(state, stage, signal, refId),
    );
  }

  /**
   * Seçilen referanslarla ilk sahnelerden deneme kareleri üretir ("konsept tamam" kararından önce).
   * Bir aşama değildir; konsept onaylanmadan istenildiği kadar tekrarlanabilir.
   */
  async previewConcept(id: string, count = 3, signal?: AbortSignal): Promise<EpisodeState> {
    const release = await acquireLock(this.deps.store, id);
    try { return await this.previewConceptLocked(id, count, signal); }
    finally { await release(); }
  }

  private async previewConceptLocked(id: string, count: number, signal?: AbortSignal): Promise<EpisodeState> {
    const state = await this.load(id);
    const { script, cast, concept } = state;
    if (!script || !cast || !concept) throw new LocalizedError(msg("err.preview.needConcept"));
    if (motionModeOf(state.input) === "vector") throw new LocalizedError(msg("err.preview.vector"));
    const missing = missingSelections(state);
    if (missing.length) throw new LocalizedError(msg("err.selection.missing", { ids: missing.join(", ") }));

    const scenes = script.scenes.slice(0, count);
    delete state.costRequest;
    if (state.waitingFor === "cost") delete state.waitingFor;
    const trials = mapLimit(scenes, this.deps.concurrency ?? 3, async (scene) => {
      const characterIds = cast.characters.filter((c) => c.scenes.includes(scene.id)).map((c) => c.id);
      const locationId = cast.locations.find((l) => l.scenes.includes(scene.id))?.id;
      // visualIntent sahnenin tüm anlarını anlatır; olduğu gibi verilince model kolaj/panel çiziyordu
      // (29 Eki stüdyo denemesi). Deneme karesi tek bir anı göstermeli.
      const moment = `One single moment only — the opening moment of this scene, one camera angle, no collage, no insets: ${briefedScene(state, scene).visualIntent || scene.narration}`;
      const res = await this.keyframe(state, "concept", moment, characterIds, locationId, signal, scene.id);
      this.log(msg("log.preview.trial", { scene: scene.id, provider: res.providerId }));
      return { key: res.files[0]!.key, mimeType: res.files[0]!.mimeType, caption: scene.narration.slice(0, 120) };
    });
    try {
      concept.previews = await trials;
    } catch (e) {
      if (!(e instanceof CostApprovalRequiredError)) throw e;
      await this.askCost(state, "concept", e, ["episode", "preview", state.id]);
      return state;
    }
    await this.save(state);
    return state;
  }

  /**
   * "Hareketi dene" (kadro durağı): ilk sahnenin karesini çizip ondan tek, kısa bir klip üretir; kliplere para
   * harcamadan hareketin nasıl durduğu görülür. Aşama değildir.
   */
  async motionTrial(id: string, signal?: AbortSignal): Promise<EpisodeState> {
    const release = await acquireLock(this.deps.store, id);
    try { return await this.motionTrialLocked(id, signal); }
    finally { await release(); }
  }

  private async motionTrialLocked(id: string, signal?: AbortSignal): Promise<EpisodeState> {
    const state = await this.load(id);
    const { script, cast, concept } = state;
    if (!script || !cast || !concept) throw new LocalizedError(msg("err.preview.needConcept"));
    if (motionModeOf(state.input) === "vector") throw new LocalizedError(msg("err.preview.vector"));
    const missing = missingSelections(state);
    if (missing.length) throw new LocalizedError(msg("err.selection.missing", { ids: missing.join(", ") }));
    const scene = script.scenes[0]!;
    delete state.costRequest;
    if (state.waitingFor === "cost") delete state.waitingFor;
    try {
      const frame = await this.keyframe(
        state,
        "concept",
        `One single moment only — the opening moment of this scene, one camera angle, no collage, no insets: ${briefedScene(state, scene).visualIntent || scene.narration}`,
        cast.characters.filter((c) => c.scenes.includes(scene.id)).map((c) => c.id),
        cast.locations.find((l) => l.scenes.includes(scene.id))?.id,
        signal,
        scene.id,
      );
      const still = frame.files[0]!;
      // Onay yalnız bu denemeye verildiyse onun tavanı ve servisleriyle çalışılır.
      const approved = state.trialApproval ? spendLimits(undefined, state.trialApproval) : undefined;
      const res = await this.deps.gateway.generate(
        {
          capability: "i2v",
          quality: "standard",
          ...(state.input.providerId ? { providerId: state.input.providerId } : {}),
          prompt: `${state.input.motionBrief ?? "Slow, natural movement of the people and the camera"}. Keep the exact art style, colors and character designs of the first frame; no new characters, no text.`,
          refs: [{ role: "first_frame", bytes: await this.bytes(still.key), mimeType: still.mimeType }],
          durationSec: TRIAL_CLIP_SEC,
          aspectRatio: this.aspect(state),
        },
        { ...this.runOptions(state, "concept", signal, "trial", true), ...approved },
      );
      delete state.trialApproval;
      concept.trial = { key: res.files[0]!.key, mimeType: res.files[0]!.mimeType };
      this.log(msg("log.preview.trial", { scene: scene.id, provider: res.providerId }));
    } catch (e) {
      if (!(e instanceof CostApprovalRequiredError)) throw e;
      await this.askCost(state, "concept", e, ["episode", "preview", state.id, "--trial"], e.capability === "i2v" && Boolean(state.input.motionBrief));
      return state;
    }
    await this.save(state);
    return state;
  }

  // ---------------- aşamalar ----------------

  private footageMap?: ReturnType<typeof footageStages>;
  /** Footage modunun aşamaları (footage-stages.ts); verilmeyen aşama normal aşamadır. */
  private get footage(): ReturnType<typeof footageStages> {
    return (this.footageMap ??= footageStages(this.footageContext));
  }

  private motionMap?: ReturnType<typeof motionStages>;
  /** Motion modunun aşamaları (motion-stages.ts); verilmeyen aşama normal aşamadır. */
  private get motion(): ReturnType<typeof motionStages> {
    return (this.motionMap ??= motionStages(this.footageContext));
  }

  private youtubeMap?: ReturnType<typeof youtubeStages>;
  private get youtube(): ReturnType<typeof youtubeStages> {
    return (this.youtubeMap ??= youtubeStages(this.footageContext));
  }

  private get footageContext(): Parameters<typeof footageStages>[0] & Parameters<typeof motionStages>[0] {
    return {
      store: this.deps.store,
      gateway: this.deps.gateway,
      workDir: this.deps.workDir,
      log: (text) => this.log(text),
      save: (state) => this.save(state),
      agent: (state, stage, call) => this.agent(state, stage, call),
      agentDeps: () => this.agentDeps,
      fontList: (state) => this.fontList(state),
      resolveFonts: (state, suggested) => this.selectFonts(state, suggested),
      runOptions: (state, stage, signal, refId) => this.runOptions(state, stage, signal, refId),
      music: (state, timeline) => music(this.buildContext(), state, timeline),
      soundEffects: (state, timeline) => soundEffects(this.buildContext(), state, timeline),
      previews: (state, timeline) => this.filmPreviews(state, timeline),
      review: (state, timeline) => this.filmReview(state, timeline),
      logBelow: (state) => this.logBelow(state),
    };
  }

  /**
   * Film karelerinin denetimi (22 Kas): kareler önizleme olarak da yazılır (ayrıca çıkarılmaz), inceleme film kontrol
   * listesiyle (FILM_CHECKS) yapılır ve taslak incelemesi gibi render kapısını tutar. Kareler çıkarılamaz ya da hiçbiri
   * denetlenemezse boş kayıt kalır: her sahne barajın altında sayılır, render yapımcının onayını bekler.
   */
  private async filmReview(state: EpisodeState, timeline: Timeline): Promise<EpisodeReview | undefined> {
    let critique: Awaited<ReturnType<typeof this.critiqueShots>>;
    try {
      critique = await this.critiqueShots(state, "timeline", timeline, await this.draftDir(state), []);
    } catch (e) {
      this.log(msg("log.draft.failed", { reason: firstLine(e) }));
      this.unreviewedDraft(state);
      return undefined;
    }
    state.stills = {};
    await this.storeStills(state, critique.files);
    if (critique.unreviewed) {
      this.log(msg("log.draft.unreviewed", { error: critique.unreviewed }));
      this.unreviewedDraft(state);
      return undefined;
    }
    const { review } = critique;
    const scores = Object.values(review.shots).map((s) => s.score);
    const avg = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : 0;
    const below = state.shots!.filter((s) => !shotPasses(review.shots[s.id])).length;
    this.log(msg("log.draft.summary", { frames: scores.length, avg: avg.toFixed(1), scenes: below }));
    state.draftReview = { ...review, avg, revisedScenes: [] };
    return state.draftReview;
  }

  /** Film sahnelerinin önizleme kareleri: render'ı beklemeden Çekimler sekmesi dolsun (vectorPreviews gibi). */
  private async filmPreviews(state: EpisodeState, timeline: Timeline): Promise<void> {
    try {
      await this.storeStills(state, await this.renderShotStills(state, timeline, await this.draftDir(state)));
      this.log(msg("log.preview.done", { n: timeline.visuals.length }));
    } catch (e) {
      this.log(msg("log.preview.failed", { error: errorText(e) }));
    }
  }

  /** Bölümün zaten sahip olduğu ya da serisinden devraldığı yazı tipleri. */
  private async inheritedFonts(state: EpisodeState): Promise<EpisodeState["fonts"]> {
    return state.fonts ?? (seriesOf(state) ? (await new EpisodeRepo(this.deps.store).list())
      .filter((s) => s.id !== state.id && sameSeries(seriesOf(s), seriesOf(state)) && s.fonts)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]?.fonts : undefined);
  }

  /** Planlayıcıya gösterilecek katalog: seçim zaten belliyse boş (istem büyümez). Ek ajan çağrısı yapılmaz. */
  private async fontList(state: EpisodeState): Promise<typeof PLANNER_FONTS> {
    const choice = state.input.fontChoice;
    if (choice?.heading && choice.body) return [];
    return (await this.inheritedFonts(state).catch(() => undefined)) ? [] : PLANNER_FONTS;
  }

  private async selectFonts(state: EpisodeState, suggested?: import("@ys/agents").FontPicks): Promise<void> {
    try {
      const previous = await this.inheritedFonts(state);
      const fonts = await planFonts(this.deps.store, state.input.lang, state.input.fontChoice, previous, suggested, this.deps.fontFetch);
      if (!fonts) return;
      state.fonts = fonts;
      this.log(msg("log.fonts.chosen", { heading: fonts.heading?.family ?? msg("log.fonts.default"), body: fonts.body?.family ?? msg("log.fonts.default") }));
    } catch {
      this.log(msg("log.fonts.failed"));
    }
  }

  private readonly stages: Record<Stage, (state: EpisodeState, opts: RunEpisodeOptions) => Promise<void>> = {
    style: async (state) => {
      if (state.input.customStyleId) {
        const saved = await loadCustomStyle(this.deps.store, state.input.customStyleId);
        if (!saved) throw new LocalizedError(msg("api.style.missing"));
        const { name: _name, ...recipe } = saved.recipe;
        state.style = recipe;
        const bytes = saved.referenceKey ? await this.deps.store.get(saved.referenceKey) : null;
        state.styleReference = bytes && saved.referenceKey ? { key: saved.referenceKey, profile: (await measureStyleReference(this.deps.store, bytes)).profile } : undefined;
        this.log(msg("log.style.custom", { style: recipe.artStyle }));
        return;
      }
      const choice = state.input.stylePack;
      state.styleReference = undefined;
      if (choice === STYLE_CUSTOM) {
        state.style = await this.agent(state, "style", artDirector(this.brief(state), this.agentDepsFor(state)));
        this.log(msg("log.style.custom", { style: state.style.artStyle }));
        return;
      }
      let pack = stylePackOf(choice);
      // Serinin bölümleri aynı paketle çizilir: "auto" serinin önceki paketini kullanır, yeniden seçmez.
      const inherited = pack ? undefined : stylePackOf(seriesStylePack(await new EpisodeRepo(this.deps.store).list(), state));
      if (pack) this.log(msg("log.style.pack", { pack: packName(pack.id) }));
      else if (inherited) {
        pack = inherited;
        this.log(msg("log.style.series", { series: String(seriesOf(state)), pack: packName(pack.id) }));
      } else {
        // "auto": çizgi videoda yeni fotoğraf stilleri seçilmez; eski gerçekçi paket korunur.
        const packs = stylePacksFor(state.input.look).filter((p) => state.input.motionMode !== "vector" || p.realistic || p.character.fit !== "photo");
        const pick = await this.agent(state, "style", stylePicker(this.brief(state), packs, this.agentDepsFor(state), await this.fontList(state)));
        pack = packs.find((p) => p.id === pick.packId) ?? packs[0]!;
        this.log(msg("log.style.auto", { pack: packName(pack.id), reason: pick.reason }));
        await this.selectFonts(state, pick.fonts);
      }
      state.style = styleFromPack(pack);
    },

    story: async (state) => {
      // Replikler kullanıcınındır: hikâye de senaryo da koddan kurulur, ajan çağrılmaz.
      if (state.input.dialogue) {
        state.story = dialogueStory(state.input.topic, state.script ?? dialogueScript(state.input.dialogue));
        if (!state.fonts) await this.selectFonts(state);
        this.log(msg("log.story.done", { title: state.story.title, beats: state.story.beats.length }));
        return;
      }
      const research = researchContext(await loadResearch(this.deps.store, state.id));
      const { fonts, ...story } = await this.agent(state, "story", storyArchitect({ ...this.brief(state), ...(research ? { research } : {}) }, this.agentDepsFor(state), await this.fontList(state)));
      state.story = story;
      // Stili elle seçilen videoda yazı tipini hikâye planı seçer (ek ajan çağrısı yok).
      if (!state.fonts) await this.selectFonts(state, fonts);
      this.log(msg("log.story.done", { title: state.story.title, beats: state.story.beats.length }));
    },

    script: async (state) => {
      if (!state.story) throw new LocalizedError(msg("err.missing", { what: "story" }));
      if (state.input.dialogue) {
        // Elle düzenlenmiş replikler senaryoda durur; yeniden çalışınca girdiden kurulup silinmez.
        if (!state.script?.scenes.some((s) => s.lines)) state.script = dialogueScript(state.input.dialogue);
        const lines = state.script.scenes.reduce((n, s) => n + s.lines!.length, 0);
        this.log(msg("log.dialogue.script", { scenes: state.script.scenes.length, lines }));
        return;
      }
      const book = await loadLessons(this.deps.store);
      const research = researchContext(await loadResearch(this.deps.store, state.id));
      // Notla yeniden yazma: senarist mevcut senaryodan başlar; not ve metin taslak parmak izine de girer.
      const revision = state.scriptNote && state.script ? { note: state.scriptNote, script: state.script } : undefined;
      const brief = { ...this.brief(state), lessons: topLessons(book, "script"), ...(research ? { research } : {}), ...(revision ? { revision } : {}) };
      // Doktor düşerse (pahalı) senarist devamda yeniden çağrılmasın: taslak aynı girdilerle kaydedilir.
      const sig = createHash("sha256").update(JSON.stringify([brief, state.story])).digest("hex").slice(0, 16);
      let draft: ScriptOut;
      if (state.scriptDraft?.sig === sig) {
        draft = state.scriptDraft.script;
        this.log(msg("log.script.draftReused"));
      } else {
        draft = await this.agent(state, "script", screenwriter(brief, state.story, this.agentDepsFor(state)));
        state.scriptDraft = { sig, script: draft };
        await this.save(state);
      }
      const count = (s: typeof draft) => s.scenes.reduce((n, sc) => n + sc.narration.split(/\s+/).length, 0);
      this.log(msg("log.script.draft", { scenes: draft.scenes.length, words: count(draft) }));
      // İkinci geçiş: senaryo doktoru açılışı, temposu ve doğruluğu düzeltir. Sahne kimlikleri değişmez.
      const doctored = await this.agent(state, "script", scriptDoctor(brief, state.story, draft, this.agentDepsFor(state)));
      const ids = (s: typeof draft) => s.scenes.map((sc) => sc.id).join(",");
      state.script = ids(doctored.script) === ids(draft) ? doctored.script : draft;
      delete state.intentSources;
      state.scriptNotes = doctored.notes;
      delete state.scriptDraft;
      // Yeni senaryo: not uygulandı, eski metnin elle düzeltmeleri ve geri alma kaydı artık geçersiz.
      delete state.scriptNote;
      delete state.narrationEdit;
      const candidates = await collectWriterClaims(this.deps.store, state);
      if (candidates) this.log(msg("log.research.claims", { n: candidates }));
      mergeLessons(book, doctored.notes.map((rule) => ({ target: "script" as const, rule })), state.id);
      await this.curate(state, book);
      await saveLessons(this.deps.store, book);
      this.log(
        msg("log.script.doctor", {
          words: count(state.script),
          notes: doctored.notes.length,
          kept: state.script === draft ? msg("log.script.keptDraft") : "",
        }),
      );
    },

    cast: async (state) => {
      if (!state.script || !state.style) throw new LocalizedError(msg("err.missing", { what: "script/style" }));
      const vector = motionModeOf(state.input) === "vector";
      const oldCast = state.cast;
      // Aynı stil ve çizgi stilinde daha önce çizilmiş karakterler: aynı kişi geçiyorsa yeniden çizilmez.
      const library = vector ? (await this.libraryFor(state)).slice(0, 40) : [];
      // Karakter bankasından seçilenler ve serinin maskotları: casting aynı rol için yeni karakter uydurmasın.
      const bank = vector ? await this.bankCastFor(state) : [];
      const leftOut = await leftOutMascots(this.deps.store, state.input);
      if (leftOut) this.log(leftOut);
      // Gerçekçi modda kimlik kartlı karakterler: casting onlar için yeni karakter uydurmasın.
      const cards = vector ? [] : await this.cardCastFor(state);
      state.cast = await this.agent(
        state,
        "cast",
        castingDirector(
          briefedScript(state),
          state.style,
          this.agentDepsFor(state),
          library.map(({ id, name, description }) => ({ id, name, description })),
          [...bank.map((c) => ({ name: c.name, role: this.bankRole(state, c) })), ...cards.map((c) => ({ name: c.name, role: "recurring character with a fixed identity card" }))],
        ),
      );
      // Vektör kişisi insan iskeletli kukladır: kişi diye işaretlenmiş cihaz robot olarak çiziliyordu (cast-kind.ts).
      if (vector) {
        for (const c of state.cast.characters) {
          // Gövdeli figür (robot, maskot) kuklada kişidir; rolünde bir cihaz adı geçse de nesneye dönmez.
          if (looksLikeFigure(c)) {
            if (c.kind === "person") continue;
            c.kind = "person";
            this.log(msg("log.cast.asPerson", { name: c.name }));
            continue;
          }
          if (c.kind !== "person" || !looksLikeObject(c)) continue;
          c.kind = "object";
          this.log(msg("log.cast.asObject", { name: c.name }));
        }
      }
      // Serinin sabit mekânı: her bölümde aynı ad ve tarif, böylece kütüphanedeki aynı arka plan kullanılır.
      const setting = state.input.seriesSetup?.setting;
      if (setting) state.cast.locations = [{ id: "l1", name: setting, visualDescription: setting, scenes: state.script.scenes.map((s) => s.id) }];
      // Yeni kadro eski kimlikleri (c1, l2…) yeniden kullanır: adı ya da tarifi değişen varlığın eski konsepti ve
      // kadrodan türemiş nesnesi atılır (yoksa yeni c1'e eskisinin çizimi giderdi); değişmeyenler korunur (para gitmez).
      if (oldCast) {
        const all = (c: CastOut) => [...c.characters, ...c.locations];
        const fresh = new Map(all(state.cast).map((e) => [e.id, e]));
        const same = (id: string) => {
          const a = all(oldCast).find((e) => e.id === id);
          const b = fresh.get(id);
          return Boolean(a && b && a.name === b.name && a.visualDescription === b.visualDescription);
        };
        const concept = state.concept;
        let dropped = false;
        for (const id of Object.keys({ ...concept?.candidates, ...concept?.selected })) {
          if (same(id) || state.added?.some((a) => a.id === id)) continue;
          delete concept!.candidates[id];
          delete concept!.selected[id];
          dropped = true;
        }
        if (dropped) dropApprovalsFrom(state, "cast");
        for (const [id, p] of Object.entries(state.vectorProps ?? {})) {
          if (!/^c\d+$/.test(id)) continue;
          const now = fresh.get(id) as CastOut["characters"][number] | undefined;
          if (!now || now.kind === "person" || now.visualDescription !== p.description) delete state.vectorProps![id];
        }
        // Adı ya da tarifi değişen mekânın set eşyaları da atılır: yeni mekâna kare aşamasında yeniden seçilir.
        for (const l of oldCast.locations) {
          const pieces = state.sets?.[l.id];
          if (!pieces || same(l.id)) continue;
          for (const id of pieces) delete state.vectorProps![id];
          delete state.sets![l.id];
        }
      }
      const reused = state.cast.characters.filter((c) => c.reuse && library.some((l) => l.id === c.reuse));
      if (reused.length) this.log(msg("log.cast.reuse", { names: reused.map((c) => c.name).join(", ") }));
      if (vector) {
        // Vektör karakteri insan iskeletli kukladır: at, köpek ya da çanta ona çizilirse iki ayaklı garip bir şey çıkar
        // (30 Eki Pony Express denemesi). İnsan olmayanlar iskeletsiz nesne olarak çizilir ve kalite kapısından geçer.
        const props = (state.vectorProps ??= {});
        const others = state.cast.characters.filter((c) => c.kind !== "person");
        for (const c of others) props[c.id] ??= { description: c.visualDescription, kind: "prop", name: c.name, reference: c.reference };
        state.cast.characters = state.cast.characters.filter((c) => c.kind === "person");
        if (others.length) this.log(msg("log.cast.nonHuman", { n: others.length, names: others.map((c) => c.name).join(", ") }));
        this.addBankCast(state, bank);
      }
      if (!vector) this.addCardCast(state, cards);
      // Kadro yeniden kuruldu: eski tek üye isteği konsepti tek üyeye daraltmasın.
      delete state.castDraw;
      // Yapımcının kadro durağında eklediği kişi, yer ve eşyalar yeni kadroda da durur.
      reapplyAdded(state);
      this.log(msg("log.cast.done", { characters: state.cast.characters.length, locations: state.cast.locations.length }));
    },

    concept: async (state, opts) => {
      const { cast } = state;
      if (!cast) throw new LocalizedError(msg("err.missing", { what: "cast" }));
      // "Yeni adaylar üret" herkesi kapsar: yarım kalmış bir tek üye isteği onu daraltmasın.
      if (opts.only === "concept") delete state.castDraw;
      if (motionModeOf(state.input) === "vector") return this.vectorConcept(state, opts.only === "concept");
      const previous = state.concept;
      // "Yeni adaylar üret" yeni tur açar: farklı seed → önbellek aynı görselleri döndürmez. Hata sonrası devam ise aynı
      // turu sürdürür: aynı seed'li istekler önbellekten bedava gelir, yalnız eksikler ödenir.
      const regenerate = opts.only === "concept";
      const round = previous ? (previous.round ?? 0) + (regenerate ? 1 : 0) : 0;
      // Kadro durağında tek üye istendiyse yalnız o çizilir; öbür seçimler ve adaylar durur.
      const draw = state.castDraw;
      const wanted = (id: string) => !draw?.only || draw.id === id;
      // Yeniden çizdirilmiş üye de yeni turda yeni seed alır (yoksa önbellek aynı görselleri döndürür).
      const seed = (id: string, n: number) => (state.castRounds?.[id] ? round * 10_000 + 1000 + state.castRounds[id] * 10 : round * 10) + n;
      const note = (id: string) => (draw?.id === id && draw.note ? `. Producer note: ${draw.note}` : "");
      // Seçimler baştan korunur: ücret onayı ya da hata aşamayı yarıda keserse öbür üyelerin seçimi kaybolmasın.
      state.concept = { candidates: {}, selected: { ...previous?.selected }, round };
      const concept = state.concept;
      if (regenerate) {
        // Önceki tur seçimi yeni turda da ilk aday olarak kalır (beğenilen görsel kaybolmasın).
        for (const [id, sel] of Object.entries(previous?.selected ?? {})) concept.candidates[id] = [sel];
      } else {
        for (const [id, list] of Object.entries(previous?.candidates ?? {})) concept.candidates[id] = [...list];
      }

      // Kimlik kartlı karakterler çizilmez: seçim kartın ön görünüşüdür (ücretsiz, bölümler arası aynı yüz).
      const cardCast = state.cardCast ?? {};
      for (const [castId, characterId] of Object.entries(cardCast)) {
        const front = (await this.cardOf(characterId)).images[0]!;
        const ref = { key: front.key, mimeType: front.mimeType };
        concept.candidates[castId] = [ref];
        concept.selected[castId] = ref;
      }
      const jobs = [
        ...cast.characters.filter((c) => !cardCast[c.id]).flatMap((c) =>
          [1, 2, 3].map((n) => ({
            id: c.id,
            seed: seed(c.id, n),
            prompt: `Character design reference of ${c.name}: ${c.visualDescription}. Full body, three-quarter view, neutral pose and expression, exactly one person, simple uncluttered background in the style's palette${note(c.id)}`,
          })),
        ),
        ...cast.locations.flatMap((l) =>
          [1, 2].map((n) => ({
            id: l.id,
            seed: seed(l.id, n),
            prompt: `Establishing wide view of ${l.name}: ${l.visualDescription}. No people${note(l.id)}`,
          })),
        ),
      ];

      const had = new Map(Object.entries(concept.candidates).map(([id, list]) => [id, list.length]));
      await mapLimit(jobs.filter((j) => wanted(j.id)), this.deps.concurrency ?? 3, async (job) => {
        const style = state.style!;
        const res = await this.deps.gateway.generate(
          {
            capability: "t2i",
            quality: state.input.tier === "premium" ? "hero" : "standard",
            prompt: `${style.promptPrefix}. ${job.prompt}. ${FRAME_RULES}`,
            negativePrompt: [...style.negativeRules, FRAME_NEGATIVE].join(", "),
            aspectRatio: this.aspect(state),
            seed: job.seed,
          },
          this.runOptions(state, "concept", opts.signal, job.id),
        );
        const list = (concept.candidates[job.id] ??= []);
        if (!list.some((r) => r.key === res.files[0]!.key)) list.push({ key: res.files[0]!.key, mimeType: res.files[0]!.mimeType });
        this.log(msg("log.concept.candidate", { id: job.id, provider: res.providerId, cached: res.cacheHit ? msg("log.cached") : "" }));
        await this.save(state);
      });

      // Önceki seçim korunur; yeniden çizdirilen üye ilk yeni adayla, otomatik onayda seçimsiz varlık ilk adayla gelir.
      for (const [id, list] of Object.entries(concept.candidates)) {
        const redrawn = draw?.id === id ? list[had.get(id)!] : undefined;
        const next = previous?.selected[id] ?? redrawn ?? (state.input.autoApprove ? list[0] : undefined);
        if (next) concept.selected[id] = next;
      }
      delete state.castDraw;
    },

    voice: async (state, opts) => {
      if (!state.script) throw new LocalizedError(msg("err.missing", { what: "script" }));
      state.voice ??= {};
      const voice = state.voice;
      const { gateway } = this.deps;
      const book = await loadPronunciationBook(this.deps.store), initialTerms = pronunciationTerms(state, book), language = pronunciationLanguage(state.input.lang);
      if (state.pronunciationPlan && (state.pronunciationPlan.revision !== book.revision || state.pronunciationPlan.rulesFingerprint !== pronunciationRulesFingerprint(state, book))) throw new LocalizedError(msg("err.pronunciation.changed"));
      // Yazım sabit kalsa da incelenmiş okunuş değişmiş olabilir; bilinmeyen eski kayıt kendiliğinden silinmez.
      const todo = state.script.scenes.filter((s) => {
        // Anlatımsız sahne (footage modunda kaynağın kendi konuşmasını taşıyan vuruş) seslendirilmez.
        if (!s.narration.trim()) return false;
        if (s.lines) return dialogueOutdated(state, s, voice[s.id], initialTerms, language);
        return Boolean(outdatedVoice(s.narration, voice[s.id], initialTerms, language));
      });
      if (todo.length === 0) { delete state.pronunciationPlan; return; }
      if (state.input.dialogue) {
        // Plan korunarak yeniden seslendirmede telaffuz ajanı yeniden sorulmaz (aşağıdaki tek sesli yolla aynı kural).
        const terms = state.retime === undefined ? await this.pronunciations(state, todo, book) : initialTerms;
        await voiceDialogue(
          {
            store: this.deps.store,
            gateway,
            runOptions: (refId) => this.runOptions(state, "voice", opts.signal, refId),
            log: (text) => this.log(text),
            save: () => this.save(state),
            errorText,
          },
          state,
          todo,
          { terms, language, pronunciation: { revision: book.revision, fingerprint: pronunciationTermsFingerprint(state, book) }, signal: opts.signal },
        );
        delete state.pronunciationPlan;
        return;
      }

      // Görev sırası ayarlıysa sağlayıcı o sıradan seçilir; ekranda ve ağ geçidinde görülen sırayla aynıdır.
      const routes = new Map(await Promise.all((["tts_timestamps", "tts"] as const).map(async (c) => [c, await gateway.routeOf(c)] as const)));
      const choice = state.input.voiceChoice;
      const planned = (req: GenerationRequest) =>
        gateway.plan(req, applyRoute(req, voicePolicy(state.input, this.runOptions(state, "voice").policy), routes.get(req.capability as "tts")));
      const requestFor = (text: string, seed?: number): GenerationRequest => {
        const base: GenerationRequest = {
          capability: "tts_timestamps",
          quality: "standard",
          text,
          ...(seed === undefined ? {} : { seed }),
          ...voiceFields(state.input),
          language: state.input.lang,
        };
        // Zamanlamalı TTS (ElevenLabs) seçilemiyorsa düz TTS + tahmini zamanlama.
        return planned(base).length > 0 ? base : { ...base, capability: "tts" };
      };

      // Bölüm tek bir sesle anlatılır: ilk sahneyi üreten sağlayıcıya sabitlenir.
      // Ortada başka sağlayıcıya düşmek anlatıcının sesini değiştirirdi.
      const sample = requestFor(todo[0]!.narration);
      // Seçilmiş ses başka servise düşmez: bağlı değilse durur, kullanıcı yeniden seçer.
      if (choice && planned(sample).length === 0) throw new LocalizedError(msg("err.voice.chosenMissing", { provider: choice.providerId }));
      const provider =
        choice?.providerId ?? state.voiceProviderId ?? planned(sample)[0]?.adapter.id;
      if (!provider) throw new LocalizedError(msg("err.voice.noProvider"));
      // Sağlayıcı sabit ama kartındaki ses değiştiyse, önceki sahneler eski sesle kalır: uyar, sesi bu bölümde sakla.
      const salt = choice ? undefined : planned(sample).find((r) => r.adapter.id === provider)?.adapter.cacheSalt;
      if (state.voiceSalt !== undefined && salt !== undefined && salt !== state.voiceSalt && Object.keys(voice).length > 0) {
        this.log(msg("log.voice.settingChanged", { provider }));
      }
      if (salt !== undefined) state.voiceSalt = salt;

      // Kota ön kontrolü: para harcamadan, yarıda kalmadan önce.
      const chars = todo.reduce((n, s) => n + s.narration.length, 0);
      const quota = await gateway.quota(provider);
      if (quota && quota.unit === "chars" && quota.limit - quota.used < chars) {
        const reset = quota.resetsAt ? msg("err.voice.quotaReset", { date: new Date(quota.resetsAt).toLocaleDateString("tr-TR") }) : "";
        throw new QuotaError(
          msg("err.voice.quota", {
            provider,
            chars: chars.toLocaleString("tr-TR"),
            left: (quota.limit - quota.used).toLocaleString("tr-TR"),
            plan: quota.plan ?? "plan",
            reset,
          }),
        );
      }

      // Yabancı terimler TTS'e okunuşlarıyla gider ("C++" → "si pılas pılas"); altyazı yazılışı gösterir.
      // Plan korunarak yeniden seslendirmede telaffuz ajanı yeniden sorulmaz: aynı metnin okunuşu değişirse kelime sayısı
      // ve çekim zamanları plana uymaz.
      const terms = state.retime === undefined ? await this.pronunciations(state, todo, book) : initialTerms;
      const termsFingerprint = pronunciationTermsFingerprint(state, book);
      const said: Record<string, string> = {};
      for (const scene of todo) {
        const run = this.runOptions(state, "voice", opts.signal, scene.id);
        run.policy = voicePolicy(state.input, { ...run.policy, allow: [provider] });
        const plan = sayPlan(scene.narration, terms, language);
        Object.assign(said, plan.used);
        const res = await gateway.generate(requestFor(plan.spoken, state.voiceRedraws?.[scene.id]), run).catch((e: unknown) => {
          // Harcama sorusu, sonucu bilinmeyen istek ve durdurma olduğu gibi gider; kalanı seçilen sesin hatasıdır.
          if (!choice || opts.signal?.aborted || e instanceof CostApprovalRequiredError || e instanceof UnknownResultError || e instanceof BudgetExceededError) throw e;
          throw new LocalizedError(msg("err.voice.chosenFailed", { provider, error: errorText(e) }));
        });
        state.voiceProviderId = res.providerId;
        const file = res.files[0]!;
        const bytes = await this.bytes(file.key);
        const ext = EXT[file.mimeType] ?? "bin";
        const durationMs = await probeDurationMs(bytes, ext);
        // Sağlayıcı kelime zamanı vermediyse sesin sessizlikleri noktalamaya hizalanır (align.ts); zamanlar okunuş
        // metninin kelimeleridir, yazılışın kelimelerine geri çevrilir.
        const spokenWords = res.words ?? alignWords(plan.spoken, durationMs, await detectSilences(bytes, ext, durationMs));
        const words = restoreWords(spokenWords, plan);
        const sceneVoice: SceneVoice = {
          key: file.key,
          mimeType: file.mimeType,
          durationMs,
          words,
          estimatedTiming: !res.words,
          text: scene.narration,
          pronunciation: { revision: book.revision, fingerprint: termsFingerprint },
          ...(plan.spoken === scene.narration ? {} : { spoken: plan.spoken }),
        };
        voice[scene.id] = sceneVoice;
        await this.save(state);
        this.log(msg("log.voice.scene", { scene: scene.id, sec: (durationMs / 1000).toFixed(1), provider: res.providerId }));
      }
      if (Object.keys(said).length)
        this.log(
          msg("log.voice.pronounce", {
            terms: Object.entries(said)
              .map(([w, s]) => `${w} → ${s}`)
              .join(", "),
          }),
        );
      delete state.pronunciationPlan;
    },

    shots: async (state) => {
      const { script, voice, style } = state;
      if (!script || !voice || !style) throw new LocalizedError(msg("err.missing", { what: "script/voice/style" }));
      if (state.retime !== undefined) {
        const same = state.retime === narrationKey(state);
        delete state.retime;
        if (same && state.shots && state.shotPlan && retimeShots(state.shots, state.shotPlan, script.scenes.map((s) => s.id), voice)) {
          this.log(msg("log.shots.retimed", { shots: state.shots.length }));
          return;
        }
        // Plan eskisine yerleşmedi: yeniden planlanan çekimlerin kare ve klipleri de yeniden üretilir.
        invalidateFrom(state, "keyframes");
      }
      // Yeni plan yeni çekimlerdir: eski "Böyle kalsın" kararları onları gizlemesin.
      delete state.acceptedWeak;
      const durations = Object.fromEntries(script.scenes.map((s) => [s.id, (voice[s.id]?.durationMs ?? 0) / 1000]));
      const motionMode = motionModeOf(state.input);
      if (motionMode === "vector") return this.vectorShots(state, durations);
      const pictures = await this.sceneImages(state);
      state.shotPlan = await this.agent(
        state,
        "shots",
        director(
          briefedScript(state),
          style,
          durations,
          { aiClipRatio: state.input.aiClipRatio, motionMode, cast: state.cast, ...(state.added ? { required: script.scenes.flatMap((s) => requiredIn(state, s.id).map((r) => ({ ...r, sceneId: s.id }))) } : {}), ...(state.input.motionBrief ? { motionBrief: state.input.motionBrief, lang: state.input.lang } : {}), ...(pictures.length ? { sceneImages: pictureBriefs(pictures) } : {}) },
          this.agentDepsFor(state),
        ),
      );
      const { aiClipRatio, motionBrief } = state.input;
      const { motionScope } = state.shotPlan;
      state.shots = applyShotMotion(resolveShotTimes(state.shotPlan, script.scenes.map((s) => s.id), voice), { motionMode, aiClipRatio, motionBrief, motionScope });
      if (motionBrief && motionScope === "chosen" && motionMode !== "still" && !state.shots.some((shot) => shot.kind === "ai_clip")) this.log(msg("log.motionBrief.noMatch"));
      this.placeImages(state, state.shots, pictures);
      // Yeni plan yeni bir hareketli çekim listesidir: önceki listenin onayı bunu kapsamaz.
      delete state.costApproval?.clips;
      state.keyframes = {};
      state.qa = {};
      state.clips = {};
      this.log(msg("log.shots.done", { shots: state.shots.length, clips: state.shots.filter((s) => s.kind === "ai_clip").length }));
    },

    keyframes: async (state, opts) => {
      const { shots, style } = state;
      if (!shots || !style) throw new LocalizedError(msg("err.missing", { what: "shots/style" }));
      if (motionModeOf(state.input) === "vector") return this.vectorProps(state);
      state.keyframes ??= {};
      const keyframes = state.keyframes;
      const todo = shots.filter((s) => !keyframes[s.id] && !shotInsert(state, s.id));

      const qaOn = state.input.qa !== false;
      const redraws = this.deps.qaRedraws ?? 1;
      state.qa ??= {};
      const qa = state.qa;

      const failed: Text[] = [];
      await mapLimit(todo, this.deps.concurrency ?? 3, async (shot) => {
        let prompt = shot.imagePrompt;
        let best: { ref: AssetRef; qa?: FrameQa } | undefined;
        let attempts = 0;
        // Kimlik kartlı karakter karedeyse kimlik tutmayan kareye daha çok yeniden çizim hakkı verilir.
        const hasCard = (shot.characterIds ?? []).some((id) => state.cardCast?.[id]);
        const draws = 1 + (qaOn ? Math.max(redraws, hasCard ? IDENTITY_CHECK.redraws : 0) : 0);
        for (let attempt = 1; attempt <= draws; attempt++) {
          let res: Awaited<ReturnType<typeof this.keyframe>>;
          try {
            res = await this.keyframe(state, "keyframes", prompt, shot.characterIds, shot.locationId, opts.signal, shot.id);
          } catch (e) {
            // Elde kare yokken sonucu bilinmeyen istek kendi açık mesajıyla durdurur ("kare üretilemedi" listesine girmez).
            if (opts.signal?.aborted || e instanceof CostApprovalRequiredError || (e instanceof UnknownResultError && !best)) throw e;
            const error = errorText(e);
            // Yeniden çizim başarısızsa eldeki kare kullanılır; ilk çizim başarısızsa diğer çekimler sürer.
            this.log(msg(best ? "log.keyframe.redrawFailed" : "log.keyframe.failed", { shot: shot.id, error }));
            if (!best) failed.push(msg("log.item", { id: shot.id, error }));
            break;
          }
          attempts = attempt;
          const ref = { key: res.files[0]!.key, mimeType: res.files[0]!.mimeType };
          const review = qaOn ? await this.inspect(state, shot, ref, attempt) : undefined;
          if (!best || frameRank(review) > frameRank(best.qa)) best = { ref, qa: review };
          this.log(
            msg("log.keyframe.done", {
              shot: shot.id,
              mark: review?.skipped ? "?" : review ? (review.passed ? "✓" : "✗") : "✓",
              provider: res.providerId,
              cached: res.cacheHit ? msg("log.cached") : "",
              check: review && !review.skipped ? msg("log.keyframe.check", { score: review.score }) : "",
              issues: review?.issues.length ? `: ${review.issues.map((i) => i.type).join(", ")}` : "",
            }),
          );
          if (!review || review.passed || review.skipped) break;
          prompt = redrawPrompt(shot.imagePrompt, review);
        }
        if (!best) return;
        keyframes[shot.id] = best.ref;
        if (best.qa) qa[shot.id] = { ...best.qa, attempts };
        const weak = best.qa?.identity?.filter((i) => i.present && i.score < IDENTITY_CHECK.passAtLeast);
        if (weak?.length) this.log(msg("log.identity.weak", { shot: shot.id, who: weak.map((i) => `${i.name} ${i.score}/10`).join(", ") }));
        await this.save(state);
      });
      if (failed.length) {
        throw new LocalizedError(msg("err.keyframes.failed", { n: failed.length, list: joinTexts(failed, "log.join.line") }));
      }
    },

    clips: async (state, opts) => {
      const { shots, keyframes } = state;
      if (!shots || !keyframes) throw new LocalizedError(msg("err.missing", { what: "shots/keyframes" }));
      state.clips ??= {};
      const clips = state.clips;
      const todo = shots.filter((s) => s.kind === "ai_clip" && !clips[s.id] && keyframes[s.id] && !shotInsert(state, s.id));
      if (todo.length === 0) return;
      const gateway = workGatewayWithActivity(this.deps.gateway, (entry) => this.log(entry.text), "clips", false);

      await mapLimit(todo, this.deps.concurrency ?? 3, async (shot) => {
        const kf = keyframes[shot.id]!;
        const shotSec = (shot.endMs - shot.startMs) / 1000;
        const clipSec = clipSeconds(shotSec);
        try {
          const res = await gateway.generate(
            {
              capability: "i2v",
              quality: "standard",
              ...(state.input.providerId ? { providerId: state.input.providerId } : {}),
              // Klip modeli kareyi yeniden yorumlayabiliyor; stil ve kadro sabit kalsın.
              prompt: `${shot.motionPrompt}. Keep the exact art style, colors and character designs of the first frame; no new characters, no text.`,
              refs: [{ role: "first_frame", bytes: await this.bytes(kf.key), mimeType: kf.mimeType }],
              durationSec: clipSec,
              aspectRatio: this.aspect(state),
            },
            {
              ...this.runOptions(state, "clips", opts.signal, shot.id),
              ...(state.input.fallbackProviderIds?.length ? { fallbackProviderIds: state.input.fallbackProviderIds } : {}),
            },
          );
          const file = res.files[0]!;
          if (!(await this.clipKeepsIdentity(state, shot, file, clipSec))) return;
          clips[shot.id] = { key: file.key, mimeType: file.mimeType, durationSec: clipSec, providerId: res.providerId };
          await this.save(state);
          this.log(msg("log.clip.done", { shot: shot.id, provider: res.providerId }));
        } catch (e) {
          // Onay sorusu "klip atlandı" diye yutulmaz: iş bekler.
          // Sonucu bilinmeyen ücretli klip de "atlandı" sayılmaz: iş durur, kullanıcı yeniden isteyene dek gönderilmez.
          if (e instanceof CostApprovalRequiredError || e instanceof UnknownResultError) throw e;
          if (state.input.providerId) {
            if (!(e instanceof BudgetExceededError)) {
              this.log(msg("log.work.pinnedProviderFailed", { provider: sanitizeWorkText(state.input.providerId, 120), error: sanitizeWorkText(errorText(e), 160) }));
            }
            throw e;
          }
          // Klip üretilemezse çekim hareketlendirilmiş resim olarak kalır; bölüm durmaz.
          this.log(msg("log.clip.skipped", { shot: shot.id, error: errorText(e) }));
        }
      });
    },

    timeline: async (state) => {
      if (motionModeOf(state.input) === "vector") reverseShots(this.buildContext(), state);
      const vector = motionModeOf(state.input) === "vector" ? await this.vectorAssets(state, "timeline") : {};
      if (motionModeOf(state.input) === "vector") await mathBoards(this.buildContext(), state, (hash) => resolve(this.deps.workDir, state.id, "manim", hash));
      // Efekt ve müzik de eklenmeden duruma yazılmaz: yarıda düşen aşama yarım timeline bırakmaz.
      const timeline = await composeTimeline(this.buildContext(), state, vector);
      state.timeline = timeline;
      const sec = timeline.durationInFrames / timeline.fps;
      this.log(msg("log.timeline.done", { min: (sec / 60).toFixed(1), visuals: timeline.visuals.length }));
    },

    render: async (state) => {
      const timeline = state.timeline;
      if (!timeline) throw new LocalizedError(msg("err.missing", { what: "timeline" }));
      // `--only render` ile yarım kalmış bir değişikliğin eski timeline'ı videoya basılmaz.
      if (state.keptDraft && !state.done.timeline) throw new LocalizedError(msg("err.action.draftPending"));
      const dir = resolve(this.deps.workDir, state.id);
      const publicDir = join(dir, "public");
      await mkdir(publicDir, { recursive: true });

      // Depodaki (yerel veya S3) varlıkları render klasörüne indir; klipleri render formatına çevir.
      const files = timeline.visuals.filter((v) => v.assetUrl);
      // Footage parçaları kesilirken render biçimine getirildi (footage-media.ts cutVideo); yeniden kodlanmaz.
      const clipKeys = new Set(files.filter((v) => v.kind !== "still_motion" && v.kind !== "footage").map((v) => v.assetUrl));
      const keys = new Set([...files.map((v) => v.assetUrl), ...timeline.visuals.flatMap((v) => (v.overlay ? [v.overlay] : [])), ...timeline.audio.map((a) => a.assetUrl), ...(timeline.motion?.images ?? []), ...resolvedFontFiles(timeline.fonts)]);
      for (const key of keys) {
        const target = join(publicDir, ...key.split("/"));
        await mkdir(dirname(target), { recursive: true });
        if (!clipKeys.has(key)) {
          await writeFile(target, await this.bytes(key));
          continue;
        }
        const raw = `${target}.src`;
        await writeFile(raw, await this.bytes(key));
        await normalizeClip(raw, target, timeline.width, timeline.height, timeline.fps);
        await rm(raw, { force: true });
      }

      // Her render kendi klasörüne: önceki video, altyazı ve küçük resim olduğu gibi kalır (sürümler onları gösterir).
      const exportId = randomUUID();
      const outDir = join(dir, "renders", exportId);
      const outputPath = join(outDir, `${state.id}.mp4`);
      await mkdir(outDir, { recursive: true });
      let lastPct = -1;
      await renderEpisode({
        timeline: onScreen(state, timeline),
        publicDir,
        outputPath,
        cacheDir: renderCacheDir(dir, state.id),
        onProgress: (p) => {
          const pct = Math.floor(p * 10) * 10;
          if (pct === lastPct) return;
          this.log(msg("log.render.progress", { pct: (lastPct = pct) }));
          state.renderPct = pct;
          // İlerleme Stüdyo'da görünsün; kayıt hatası render'ı durdurmaz.
          void this.save(state).catch(() => {});
        },
        onWait: (pid) => this.log(msg("log.render.wait", { pid })),
        onRetry: (reason) => {
          lastPct = -1;
          this.log(msg("log.render.retry", { reason }));
        },
      }).catch(async (e: unknown) => {
        // Yarım video klasörü yer kaplamasın; önceki video başka klasörde, dokunulmaz.
        await rm(outDir, { recursive: true, force: true });
        throw e;
      });
      // Altyazı her durumda ayrı dosya olarak yazılır; videoya gömülmesi bölüm ayarına bağlı (eski bölümlerde açık).
      // Render'dan sonra: düşen render son videonun altyazı dosyasını da değiştirmez.
      const srt = toSrt(withFilmCaptions(timeline).captions);
      if (srt) {
        await writeFile(join(outDir, `${state.id}.srt`), srt, "utf8");
        this.log(msg("log.render.srt", { path: join(outDir, `${state.id}.srt`) }));
      }
      // Yeniden render (altyazı/ses anahtarı) küçük resmi değiştirmez: paket aşaması yeniden açılmadıysa kaydı kalsın.
      const thumbnail = state.render?.thumbnail;
      // Eski yoldaki (sürümlerden önceki) video da listede kalsın.
      if (state.render) await recordRender(this.deps.store, state, "main", state.render);
      state.render = { path: outputPath, at: new Date().toISOString(), exportId, ...(thumbnail ? { thumbnail } : {}), ...(timeline.typography ? { typography: timeline.typography } : {}) };
      state.render.auditRanges = timeline.visuals.map((v) => ({ id: v.shotId, startSec: v.fromFrame / timeline.fps, endSec: (v.fromFrame + v.durationInFrames) / timeline.fps }));
      state.render.archiveSources = timeline.visuals.flatMap((v) => {
        const selected = state.archives?.[v.shotId];
        return v.archiveSource ? [{ shotId: v.shotId, source: v.archiveSource, key: v.assetUrl, ...(selected?.key === v.assetUrl ? { originalSha256: selected.originalSha256, downloadedAt: selected.downloadedAt } : {}) }] : [];
      });
      const researchSnapshot = await freezeResearch(this.deps.store, state);
      if (researchSnapshot) {
        state.render.research = researchSnapshot;
        const evidence = await this.deps.store.get(researchSnapshot.reportKey);
        if (!evidence) throw new LocalizedError(msg("err.research.missing"));
        await writeFile(join(outDir, `${state.id}.research.json`), evidence);
      }
      if (state.styleReference) {
        state.render.styleReference = structuredClone(state.styleReference);
        state.render.styleSampling = styleSamples(timeline, new Set(Object.keys(state.shotImages ?? {})));
      }
      await writeFile(join(outDir, `${state.id}.sources.json`), JSON.stringify({ renderedAt: state.render.at, images: state.render.archiveSources }, null, 2) + "\n", "utf8");
      await recordRender(this.deps.store, state, "main", state.render, { sec: Math.round(timeline.durationInFrames / timeline.fps) });
      this.log(msg("log.render.done", { path: outputPath }));
      await this.auditExport(state);
      if (state.render.styleReference) await this.compareStyleExport(state);
    },

    package: async (state) => {
      const { timeline, render, script, voice } = state;
      if (!timeline || !render || !script || !voice) throw new LocalizedError(msg("err.missing", { what: "timeline/render/script/voice" }));
      // Metinler ve küçük resim videonun yanına (eski bölümlerde bölüm klasörüne) yazılır.
      // Proje taşınmışsa videonun klasörü yoktur: bölüm klasörüne yazılır.
      const dir = existsSync(dirname(render.path)) ? dirname(render.path) : resolve(this.deps.workDir, state.id);
      // Var olan küçük resmin üstüne yazılmaz: eski bir sürüm onu gösteriyor olabilir.
      const thumbnailPath = () => {
        const first = join(dir, `${state.id}.jpg`);
        return existsSync(first) ? join(dir, `${state.id}-${randomUUID().slice(0, 8)}.jpg`) : first;
      };
      // Metinler: hikâyesi olmayan (eski) bölümde konu başlık sayılır; ajan düşerse paket yine yazılır, küçük resim çıkar.
      const story = state.story ?? { title: state.input.topic, logline: state.input.topic, premise: "", hook: "", beats: [] };
      const durationSec = timeline.durationInFrames / timeline.fps;
      let thumbnailText = thumbnailTitle(story.title);
      const ids = script.scenes.map((s) => s.id);
      const starts = Object.entries(state.input.motion ? filmOffsets(timeline) : sceneOffsets(ids, voice)).map(([id, ms]) => [id, ms / 1000] as const);
      // Sahne süresi: sonraki sahnenin başına (sonuncusu videonun sonuna) kadar; ajan Short aralığını buna göre seçer.
      const sceneSec = Object.fromEntries(starts.map(([id, at], i) => [id, (starts[i + 1]?.[1] ?? durationSec) - at]));
      try {
        const pkg = await this.agent(state, "package", packager({ story, script, lang: state.input.lang, durationSec, sceneSec }, this.agentDepsFor(state)));
        const description = fullDescription(pkg, chapterLines(pkg.chapters, Object.fromEntries(starts)), [...historyCredits(state), ...archiveCredits(state), ...await researchCredits(this.deps.store, state)]);
        thumbnailText = pkg.thumbnailText.trim() || thumbnailText;
        state.package = { title: pkg.title.trim(), thumbnailText, description, tags: pkg.tags, short: { ...pkg.short, title: pkg.short.title.trim() }, at: new Date().toISOString() };
        // Yüklemede kopyalanacak metinler videonun yanında da dursun.
        const file = join(dir, `${state.id}.youtube.txt`);
        await writeFile(file, [state.package.title, "", description, "", state.package.tags.join(", ")].join("\n"), "utf8");
        this.log(msg("log.package.done", { path: file }));
      } catch (e) {
        this.log(msg("log.package.failed", { error: errorText(e) }));
      }
      // Footage Short'unun kapağı videonun kendi karesidir (dikey, kanca yazısıyla); yatay küçük resim çizilmez. Filmin
      // kapağı da kendi karesidir: küçük resim kompozisyonu film sahnesini çizemez.
      if (state.input.footage || state.input.motion) {
        try {
          const output = thumbnailPath();
          await writeFile(output, await posterFrame(render.path, state.input.motion ? filmPosterMs(timeline) : posterMs(timeline)));
          render.thumbnail = output;
          this.log(msg("log.thumbnail.done", { path: output }));
        } catch (e) {
          this.log(msg("log.thumbnail.failed", { error: errorText(e) }));
        }
        return;
      }
      // Küçük resim (yerel, ücretsiz): çıkarılamazsa video yine hazırdır.
      const pick = thumbnailShot(timeline);
      if (!pick) return;
      try {
        const output = thumbnailPath();
        await renderThumbnail({ timeline, publicDir: join(resolve(this.deps.workDir, state.id), "public"), ...pick, title: thumbnailText, output, onWait: (pid) => this.log(msg("log.render.wait", { pid })) });
        render.thumbnail = output;
        this.log(msg("log.thumbnail.done", { path: output }));
      } catch (e) {
        this.log(msg("log.thumbnail.failed", { error: errorText(e) }));
      }
    },

    short: async (state) => {
      const { timeline, render, script, voice } = state;
      if (!timeline || !render || !script || !voice) throw new LocalizedError(msg("err.missing", { what: "timeline/render/script/voice" }));
      // Dikey bölüm zaten Short biçiminde.
      if (state.input.short === false || timeline.height > timeline.width) {
        delete state.short;
        return;
      }
      // Yenisi çıkana dek önceki Short bağlı kalır (düşen yeni Short eskisini kaybettirmesin); videodan eskiyse Stüdyo
      // "önceki videoya ait" der.
      if (state.short) await recordRender(this.deps.store, state, "short", state.short);
      const dir = resolve(this.deps.workDir, state.id);
      const publicDir = join(dir, "public");
      const ids = script.scenes.map((s) => s.id);
      const range = shortRange(ids, state.input.motion ? filmOffsets(timeline) : sceneOffsets(ids, voice), (timeline.durationInFrames / timeline.fps) * 1000, state.package?.short);
      const short = shortTimeline(timeline, range.fromMs, range.toMs);
      // Short ek çıktıdır: üretilemezse bölüm yine hazırdır.
      try {
        if (motionModeOf(state.input) === "vector" && state.input.sfx !== false) await soundEffects(this.buildContext(), state, short);
        if (state.input.music !== false) await music(this.buildContext(), state, short);
        // Bölümün varlıkları render aşamasında indirildi; kısa için üretilen ses izleri henüz render klasöründe yok.
        for (const key of [...short.audio.map((a) => a.assetUrl), ...resolvedFontFiles(short.fonts)]) {
          const target = join(publicDir, ...key.split("/"));
          if (existsSync(target)) continue;
          await mkdir(dirname(target), { recursive: true });
          await writeFile(target, await this.bytes(key));
        }
        const exportId = randomUUID();
        const outDir = join(dir, "renders", exportId);
        const output = join(outDir, `${state.id}.short.mp4`);
        await mkdir(outDir, { recursive: true });
        let lastPct = -1;
        await renderEpisode({
          timeline: onScreen(state, short),
          publicDir,
          outputPath: output,
          cacheDir: renderCacheDir(dir, `${state.id}.short`),
          // İlerleme günlüğe yazılır: Stüdyo işin sürdüğünü görsün (kayıtsız uzun render "takıldı" sayılır).
          onProgress: (p) => {
            const pct = Math.floor(p * 10) * 10;
            if (pct !== lastPct) this.log(msg("log.short.progress", { pct: (lastPct = pct) }));
          },
          onWait: (pid) => this.log(msg("log.render.wait", { pid })),
          onRetry: (reason) => this.log(msg("log.render.retry", { reason })),
        }).catch(async (e: unknown) => {
          await rm(outDir, { recursive: true, force: true });
          throw e;
        });
        const sec = Math.round(short.durationInFrames / short.fps);
        const title = state.package?.short?.title || state.package?.title || state.input.topic;
        state.short = { path: output, title, scenes: range.scenes, sec, at: new Date().toISOString(), exportId,
          auditRanges: short.visuals.map((v) => ({ id: v.shotId, startSec: v.fromFrame / short.fps, endSec: (v.fromFrame + v.durationInFrames) / short.fps })) };
        await recordRender(this.deps.store, state, "short", state.short, { sec });
        this.log(msg("log.short.done", { path: output, sec, scenes: range.scenes.join(", ") }));
        await this.auditExport(state, "short");
      } catch (e) {
        this.log(msg("log.short.failed", { error: errorText(e) }));
      }
    },

    review: async (state) => {
      const { timeline, shots } = state;
      if (!timeline || !shots) throw new LocalizedError(msg("err.missing", { what: "timeline/shots" }));
      // Yeni denetim eksik kalırsa eski sonuç korunur ama aşama tamamlanmış görünmez.
      delete state.done.review;
      const dir = resolve(this.deps.workDir, state.id);
      const book = await loadLessons(this.deps.store);
      // Render klasörünün public/ dizini hazır; kareler yereldir.
      const { files, review, unreviewed } = await this.critiqueShots(state, "review", timeline, dir, book.lessons.map((l) => l.rule));
      // Hiçbir kare incelenemedi (kullanım sınırı vb.): aşama açık kalır, sınır kalkınca yeniden çalıştırılır; önceki
      // inceleme ve kareler olduğu gibi durur.
      if (unreviewed) throw new LocalizedError(msg("err.review.unreviewed", { error: unreviewed }));
      const reviewed = shots.filter((s) => Object.hasOwn(review.shots, s.id)).length;
      if (reviewed < shots.length) throw new LocalizedError(msg("err.review.incomplete", { reviewed, total: shots.length }));
      state.stills = {};
      await this.storeStills(state, files);
      state.review = review;
      mergeLessons(book, review.lessons, state.id);
      await this.curate(state, book);
      await saveLessons(this.deps.store, book);

      const scores = Object.values(review.shots).map((s) => s.score);
      const byType = new Map<string, number>();
      for (const s of Object.values(review.shots)) for (const i of s.issues) byType.set(i.type, (byType.get(i.type) ?? 0) + 1);
      const avg = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : 0;
      const issues = [...byType].map(([k, n]) => `${k}×${n}`).join(", ");
      this.log(msg("log.review.summary", { frames: scores.length, avg: avg.toFixed(1), issues: issues || msg("log.review.noIssues") }));
      for (const l of review.lessons) this.log(msg("log.review.lesson", { target: l.target, rule: l.rule }));
    },
  };
}
