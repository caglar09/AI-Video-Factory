import { VideoLook } from "./look.ts";
import { Texture } from "./texture.ts";
import { LineStyle, VectorAsset, VectorMood, VectorShot } from "./vector.ts";
import { z } from "zod";
import { ShotIntent } from "./intent.ts";
import { ResolvedTypography, Typography } from "./typography.ts";
import { ArchiveCandidate } from "./archive.ts";
import { MotionLook, MotionScene } from "./motion-film.ts";

// ---------- Temel sözlük ----------

export const LanguageCode = z.string().regex(/^[a-z]{2,3}(-[A-Z]{2})?$/, "BCP-47 benzeri dil kodu, örn. tr, en, pt-BR");
export type LanguageCode = z.infer<typeof LanguageCode>;

export const BudgetTier = z.enum(["ultra", "economy", "standard", "premium"]);
export type BudgetTier = z.infer<typeof BudgetTier>;

export const Quality = z.enum(["draft", "standard", "hero"]);
export type Quality = z.infer<typeof Quality>;

export const Capability = z.enum([
  "t2i", // metinden görsel
  "i2i_multiref", // referanslı görsel (karakter/stil tutarlılığı)
  "t2v",
  "i2v", // keyframe'den video
  "first_last_frame",
  "ref2v", // referans setinden video (Kling Elements, Seedance)
  "extend",
  "lipsync",
  "tts",
  "tts_timestamps", // kelime zamanlamalı TTS
  "stt", // konuşmadan kelime zamanlı metin (kaynak videonun sesi)
  "music",
  "sfx",
  "upscale_image",
  "upscale_video",
  "interpolate",
  "depth",
  "llm", // ajan çağrıları; sadece maliyet defteri için
]);
export type Capability = z.infer<typeof Capability>;

export const ShotKind = z.enum([
  "still_motion",
  "ai_clip",
  "chained_clip",
  "talking_character",
  "motion_graphic",
  "title_card",
  "transition",
  /** Kullanıcının verdiği kaynak videodan kesilmiş parça (footage modu): 9:16'ya hazır, render yeniden kodlamaz. */
  "footage",
]);
export type ShotKind = z.infer<typeof ShotKind>;

// ---------- Kitaplar (tutarlılık) ----------

export const StyleBible = z.object({
  id: z.string(),
  artStyle: z.string(),
  palette: z.array(z.string().regex(/^#[0-9a-fA-F]{6}$/)),
  lighting: z.string(),
  lensLanguage: z.string(),
  promptPrefix: z.string(),
  negativeRules: z.array(z.string()).default([]),
  refAssetIds: z.array(z.string()).default([]),
  loraId: z.string().optional(),
});
export type StyleBible = z.infer<typeof StyleBible>;

export const Character = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  turnaroundAssetIds: z.array(z.string()).default([]),
  expressionAssetIds: z.array(z.string()).default([]),
  palette: z.array(z.string()).default([]),
  doNotChange: z.array(z.string()).default([]),
  voiceIds: z.record(z.string(), z.string()).default({}), // provider -> voiceId
  loraId: z.string().optional(),
  providerElementIds: z.record(z.string(), z.string()).default({}), // örn. { "kling": "elm_..." }
});
export type Character = z.infer<typeof Character>;

export const Channel = z.object({
  id: z.string(),
  name: z.string(),
  niche: z.string(),
  sourceLang: LanguageCode,
  targetLangs: z.array(LanguageCode).default([]),
  defaultTier: BudgetTier.default("economy"),
  styleBibleId: z.string().optional(),
  characterIds: z.array(z.string()).default([]),
  publishMode: z.enum(["multi_audio", "per_channel"]).default("multi_audio"),
});
export type Channel = z.infer<typeof Channel>;

// ---------- Ses ve zaman ----------

export const WordTiming = z.object({
  text: z.string(),
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().nonnegative(),
  /** Seslendirmedeki okunuşu yazılışından farklıysa ("C++" → "si pılas pılas"): ağız şekilleri ve vurgu bunu izler. */
  say: z.string().optional(),
  /**
   * Diyalog: kelimeyi söyleyenin varlık kimliği (ekranda görünmeyen anlatıcıda `speaker:<kimlik>`). Ağız yalnız onda
   * oynar, öbürleri ona bakar, altyazı sayfası konuşan değişince biter. Tek anlatıcılı videoda yok.
   */
  speaker: z.string().optional(),
  /** Sahnenin (footage'da vuruşun) ilk kelimesi: altyazı sayfası ve SRT satırı burada her zaman biter. */
  sceneStart: z.boolean().optional(),
});
export type WordTiming = z.infer<typeof WordTiming>;

// ---------- Çekim ----------

export const Shot = z
  .object({
    id: z.string(),
    sceneId: z.string(),
    kind: ShotKind,
    startMs: z.number().int().nonnegative(),
    endMs: z.number().int().positive(),
    minMs: z.number().int().positive(),
    maxMs: z.number().int().positive(),
    description: z.string(),
    camera: z.string().default(""),
    characterIds: z.array(z.string()).default([]),
    locationId: z.string().optional(),
    continuity: z.record(z.string(), z.string()).default({}),
    chainFromShotId: z.string().optional(),
    quality: Quality.default("standard"),
    keyframeAssetId: z.string().optional(),
    clipAssetId: z.string().optional(),
  })
  .refine((s) => s.endMs > s.startMs, "endMs > startMs olmalı")
  .refine((s) => s.minMs <= s.maxMs, "minMs <= maxMs olmalı");
export type Shot = z.infer<typeof Shot>;

// ---------- Timeline (= Remotion inputProps) ----------

/** Durağan karelerin üstüne Remotion'da çizilen, API maliyeti olmayan atmosfer katmanı. */
export const Ambience = z.enum(["none", "rain", "snow", "fog", "dust", "embers", "flicker", "rays", "confetti"]);
export type Ambience = z.infer<typeof Ambience>;

export const TimelineVisual = z.object({
  intent: ShotIntent.optional(),
  /** İsteğe bağlı: eski timeline aynı görünür; pilot malzeme kuralları paket kimliğinden çözülür. */
  stylePack: z.string().optional(),
  /** Aynı sahne düzenindeki sabit ortak nesneler tekrar giriş yapmaz. */
  carried: z.array(z.string()).optional(),
  shotId: z.string(),
  assetUrl: z.string(),
  /** A deliberate archive insert retains the full image and its provenance. */
  archiveSource: ArchiveCandidate.optional(),
  fit: z.enum(["cover", "contain"]).optional(),
  kind: ShotKind,
  fromFrame: z.number().int().nonnegative(),
  durationInFrames: z.number().int().positive(),
  motion: z
    .object({
      type: z.enum(["none", "ken_burns", "parallax"]),
      depthAssetUrl: z.string().optional(),
      zoomFrom: z.number().default(1),
      zoomTo: z.number().default(1.1),
      /** -1 (sola) … 1 (sağa) yatay kaydırma. */
      panX: z.number().min(-1).max(1).default(0),
    })
    .optional(),
  ambience: Ambience.default("none"),
  /** kind = "motion_graphic": vektör sahne tarifi (assetUrl kullanılmaz). */
  vector: VectorShot.optional(),
  /** Vektör sahnenin üstünde oynayan saydam klip (Manim tahtası; render klasöründeki yol). */
  overlay: z.string().optional(),
  /** Sahnenin ilk çekimi (bölümün ilki değil): katmanlar geçişten sonra sırayla belirir (video/src/entrance.ts). */
  enter: z.boolean().optional(),
  /**
   * Set eşyası (video/src/setDressing.ts): koddan eklenen set eşyalarının varlık kimlikleri (katmanların sonunda). Odanın
   * parçası sayılırlar: kamera geçişleri onları görmez (kadraj yönetmenin planına göre kurulur), girişte ayrıca belirmezler.
   */
  dressing: z.array(z.string()).optional(),
  playbackRate: z.number().min(0.5).max(2).default(1),
  /** Vektör olmayan çekimin müzik havası (footage modu); vektör çekimde vector.mood geçerli. */
  mood: VectorMood.optional(),
  /** Hareketli grafik filminin sahnesi (motion modu): render bunu koddan çizer (video/src/motion-film); assetUrl kullanılmaz. */
  film: MotionScene.optional(),
});

export const TimelineAudio = z.object({
  /** source: kaynak videonun kendi sesi (footage modu; konuşma korunur ya da ortam sesi olarak kısık çalar). */
  role: z.enum(["voice", "music", "sfx", "source"]),
  assetUrl: z.string(),
  fromFrame: z.number().int().nonnegative(),
  durationInFrames: z.number().int().positive(),
  volume: z.number().min(0).max(2).default(1),
});

/**
 * Vektör sahnesi dışındaki ekran yazısı (footage modu): kanca, başlık, etiket ya da çağrı. Bölüm karesine göre konumlanır
 * (dikeyde VERTICAL_SAFE içinde), kendi açılış animasyonuyla.
 */
export const TimelineOverlay = z.object({
  text: z.string().min(1),
  style: z.enum(["hook", "title", "label", "cta"]),
  fromFrame: z.number().int().nonnegative(),
  durationInFrames: z.number().int().positive(),
  position: z.enum(["top", "center", "bottom"]).default("top"),
  anim: z.enum(["kinetic", "typewriter", "pop"]).default("pop"),
});
export type TimelineOverlay = z.infer<typeof TimelineOverlay>;

/**
 * Diyaloğun ekran öğesi (yapımcının metni, kelimesi kelimesine): kare aralığı ve aynı anda görünenler arasındaki sırası.
 * Çekimlerin üstünde ayrı katman olarak çizilir, kesmede yeniden açılmaz.
 */
export const TimelineElement = z.object({
  id: z.string(),
  kind: z.enum(["card", "strip", "list", "label"]),
  text: z.string().min(1),
  items: z.array(z.string()).optional(),
  /** Öğe kimin: konuşanın adı. */
  owner: z.string().optional(),
  fromFrame: z.number().int().nonnegative(),
  durationInFrames: z.number().int().positive(),
  lane: z.number().int().nonnegative(),
  lanes: z.number().int().positive(),
});
export type TimelineElement = z.infer<typeof TimelineElement>;

export const Timeline = z.object({
  /** Absent on older timelines: retain their original system-font rendering. */
  typography: Typography.optional(),
  fonts: ResolvedTypography.optional(),
  episodeId: z.string(),
  lang: LanguageCode,
  fps: z.number().int().positive().default(30),
  width: z.number().int().positive().default(1920),
  height: z.number().int().positive().default(1080),
  durationInFrames: z.number().int().positive(),
  visuals: z.array(TimelineVisual),
  audio: z.array(TimelineAudio),
  captions: z.array(WordTiming).default([]),
  /** Anlatımın kelime zamanları (dudak senkronu): altyazı kapatılsa da kalır. */
  speech: z.array(WordTiming).default([]),
  /** Vektör sahnelerin kullandığı SVG varlıkları (kimlik → varlık). */
  vectorAssets: z.record(z.string(), VectorAsset).default({}),
  /** Vektör sahnelerde arka plan yoksa kullanılan palet. */
  palette: z.array(z.string()).default([]),
  lineStyle: LineStyle.default("outline"),
  /** Stil paketinin dokusu (vektör sahnelerin üstüne); eski timeline'da yok. */
  texture: Texture.default("none"),
  /** Diyaloğun ekran öğeleri; yalnız öğeli diyalogda. */
  elements: z.array(TimelineElement).optional(),
  /** Vektör sahnesi dışındaki ekran yazıları (footage modu); eski timeline'da yok. */
  overlays: z.array(TimelineOverlay).optional(),
  /** Hareketli grafik filminin tempo, palet, yazı ve görselleri (motion modu); eski timeline'da yok. */
  motion: MotionLook.optional(),
  /** 3D sahne (world modu): vektör çekimleri three.js ile, hareketli kamerayla çizilir; eski timeline'da yok. */
  world: z.boolean().optional(),
  /** Yerel dikey (9:16) bölüm: sahne yüksekliği doldurur; 16:9 Short kesiminde yok. */
  vertical: z.boolean().optional(),
});
export type Timeline = z.infer<typeof Timeline>;

const nullableDefault = <T extends z.ZodType>(schema: T) => schema.nullable().transform((value) => value ?? undefined).optional();
export const VIDEO_PROJECT_LANGS = ["tr", "en", "es", "pt-BR", "de", "fr", "ar", "hi", "ja", "id"] as const;
export const VideoProjectDefaultsPatch = z.strictObject({
  lang: nullableDefault(z.enum(VIDEO_PROJECT_LANGS)),
  voiceId: nullableDefault(z.string()),
  aspect: nullableDefault(z.enum(["16:9", "9:16", "1:1"])),
  look: nullableDefault(VideoLook),
});
export type VideoProjectDefaults = z.output<typeof VideoProjectDefaultsPatch>;
