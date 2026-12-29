import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ComfyUiAdapter, type ComfyWorkflowSpec } from "./providers/comfyui.ts";
import { OmniRouteI2IAdapter, OmniRouteImageAdapter } from "./providers/omniroute.ts";
import { CodexCliImageAdapter } from "./providers/codex-cli-image.ts";
import { WhisperCppSttAdapter } from "./providers/whisper.ts";
import { ElevenLabsMusicAdapter, ElevenLabsSfxAdapter, ElevenLabsSttAdapter, ElevenLabsTtsAdapter } from "./providers/elevenlabs.ts";
import { VOYSLITY_MODELS, VoysLityTtsAdapter, voyslityUsdPer1k } from "./providers/voyslity.ts";
import { FalAdapter } from "./providers/fal.ts";
import { FAL_MODELS } from "./providers/fal-models.ts";
import { GeminiImageAdapter, GeminiTtsAdapter, OmniVideoAdapter, VeoAdapter } from "./providers/gemini.ts";
import { SayTtsAdapter } from "./providers/say-tts.ts";
import {
  openAiBaseRoot,
  OpenAiCompatI2IAdapter,
  OpenAiCompatImageAdapter,
  OpenAiCompatTtsAdapter,
  type OpenAiCompatOptions,
} from "./providers/openai-compat.ts";
import { OpenAiCompatVideoAdapter } from "./providers/openai-compat-video.ts";
import {
  formatText,
  msg,
  openaiUsable,
  parseAllowedRemoteHosts,
  readOpenAiProvidersFromEnvWithWarnings,
  type Capability,
  type Msg,
  type OpenAiProviderConfig,
  type OpenAiProviderWarning,
} from "@ys/core";
import type { ProviderAdapter } from "./types.ts";

/** İki adres aynı sunucuyu mu gösteriyor (`/v1` eki ve büyük/küçük harf yok sayılır). */
const sameServer = (a: string, b: string) => openAiBaseRoot(a).toLowerCase() === openAiBaseRoot(b).toLowerCase();

const GEMINI_PRICING = "https://ai.google.dev/gemini-api/docs/pricing";

/**
 * Gemini 3.8 Flash TTS 1000 karakter başı tahmini. Kaynak: https://ai.google.dev/gemini-api/docs/pricing (31 Eki 2026):
 * ses çıktısı $9/1M token (31 Ara 2026'ya kadar), 1 Oca 2027'den $18/1M; 25 token = 1 sn ses; metin girdisi
 * $0.50 → $1.00/1M token. Varsayım: anlatım ~14 karakter/sn (Türkçe/İngilizce olağan hız) → 1000 karakter ≈ 71 sn ses
 * ≈ 1786 ses tokeni ≈ $0.0161; girdi (~400 token) ≈ $0.0002. Toplam ≈ $0.0163 → $0.017 (2027'den $0.033).
 */
export function geminiTtsPricePer1k(now: Date): number {
  return now.getTime() >= Date.UTC(2027, 0, 1) ? 0.033 : 0.017;
}

/**
 * Gemini API'de kapatılmış Veo kimlikleri (https://ai.google.dev/gemini-api/docs/deprecations, 31 Eki 2026): hepsinin
 * kapanış tarihi geçti, yerine gemini-omni-1.1-flash öneriliyor. Bunlardan biri yazılıysa sağlayıcı kurulmaz; yoksa
 * premium seviyede yönlendirici ölü modeli seçip her çekimde hata alıyordu.
 */
const VEO_SHUT_DOWN = new Set([
  "veo-2.0-generate-001",
  "veo-3.0-generate-001",
  "veo-3.0-fast-generate-001",
  "veo-3.0-generate-preview",
  "veo-3.0-fast-generate-preview",
  "veo-3.1-generate-preview",
  "veo-3.1-fast-generate-preview",
  "veo-3.1-lite-generate-preview",
]);

export const DEFAULT_COMFY_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../comfy-workflows");

export interface RegistryReport {
  providers: ProviderAdapter[];
  /** Kurulmayan sağlayıcılar ve nedenleri (Stüdyo'da seçili dilde, CLI'da trText ile). */
  skipped: Msg[];
}

export interface CreateOpenAiProvidersOptions {
  /** Tek resolver (`resolveEffectiveOpenAiProviders`) üzerinden gelen çözülmüş örnek listesi. */
  providers?: readonly OpenAiProviderConfig[];
  /** Doğrulamadan düşen örnek uyarıları. */
  warnings?: readonly OpenAiProviderWarning[];
  /** Adaptörlere geçirilecek isteğe bağlı ağ/anahtar seçenekleri. */
  adapterOptions?: OpenAiCompatOptions;
}

/** OpenAI uyumlu yapılandırılmış örneklerden etkin T2I ve TTS adaptörlerini kurar. */
export function buildOpenAiCompatProviders(
  env: Readonly<Record<string, string | undefined>>,
  options?: CreateOpenAiProvidersOptions,
): RegistryReport {
  const resolved = options?.providers
    ? { providers: options.providers, warnings: options.warnings ?? [] }
    : readOpenAiProvidersFromEnvWithWarnings(env, {
        allowRemoteUrls: env.YS_ALLOW_REMOTE_URLS === "1",
        allowedRemoteHosts: parseAllowedRemoteHosts(env.YS_ALLOWED_REMOTE_HOSTS),
      });

  const providers: ProviderAdapter[] = [];
  const skipped: Msg[] = resolved.warnings.map((w) => w.reason);
  for (const instance of resolved.providers) {
    if (!openaiUsable(instance)) continue;
    const m = instance.models;
    if (instance.capabilities.t2i && m.t2i) {
      for (const model of [m.t2i, ...(m.t2iMore ?? [])]) providers.push(new OpenAiCompatImageAdapter(instance, model, options?.adapterOptions));
    }
    if (instance.capabilities.i2i && m.t2i) {
      for (const model of [m.t2i, ...(m.t2iMore ?? [])]) providers.push(new OpenAiCompatI2IAdapter(instance, model, options?.adapterOptions));
    }
    if (instance.capabilities.video && m.video) {
      for (const model of [m.video, ...(m.videoMore ?? [])]) providers.push(new OpenAiCompatVideoAdapter(instance, model, options?.adapterOptions));
    }
    if (instance.capabilities.tts) {
      if (m.tts) {
        for (const model of [m.tts, ...(m.ttsMore ?? [])]) providers.push(new OpenAiCompatTtsAdapter(instance, model, options?.adapterOptions));
      }
    }
  }
  return { providers, skipped };
}

/** Anahtarı tanımlı olan sağlayıcıları kurar; eksik olanları nedeniyle birlikte raporlar. */
export function createProvidersFromEnv(
  env: Readonly<Record<string, string | undefined>>,
  comfyDir = DEFAULT_COMFY_DIR,
  now = new Date(),
  platform = process.platform,
  openaiOptions?: CreateOpenAiProvidersOptions,
): RegistryReport {
  const providers: ProviderAdapter[] = [];
  const skipped: Msg[] = [];

  if (env.YS_IMAGE_CLI?.split(",").map((id) => id.trim()).includes("codex")) providers.push(new CodexCliImageAdapter());

  // --- Yerel GPU (ComfyUI) ---
  const manifestPath = join(comfyDir, "manifest.json");
  const userComfyDir = env.YS_COMFY_WORKFLOWS_DIR?.trim();
  if (env.COMFYUI_URL && existsSync(manifestPath)) {
    const specs = JSON.parse(readFileSync(manifestPath, "utf8")) as ComfyWorkflowSpec[];
    for (const spec of specs) {
      const userFile = userComfyDir ? join(userComfyDir, spec.file) : undefined;
      const file = userFile && existsSync(userFile) ? userFile : join(comfyDir, spec.file);
      if (!existsSync(file)) {
        skipped.push(msg("gw.skip.comfyFile", { id: spec.id, file: spec.file }));
        continue;
      }
      providers.push(new ComfyUiAdapter(spec, JSON.parse(readFileSync(file, "utf8")), env.COMFYUI_URL));
    }
  } else {
    skipped.push(msg("gw.skip.comfy"));
  }

  // --- fal ---
  if (env.FAL_KEY) {
    const allowUnverified = env.FAL_ENABLE_UNVERIFIED === "1";
    for (const spec of FAL_MODELS) {
      if (spec.verified || allowUnverified) providers.push(new FalAdapter(spec, env.FAL_KEY));
      else skipped.push(msg("gw.skip.unverified", { id: spec.id }));
    }
  } else {
    skipped.push(msg("gw.skip.noKey", { scope: "fal:*", key: "FAL_KEY" }));
  }

  // --- Google Gemini ---
  if (env.GEMINI_API_KEY) {
    const apiKey = env.GEMINI_API_KEY;
    providers.push(
      new GeminiImageAdapter({
        id: "gemini:nano-banana-pro",
        model: env.GEMINI_IMAGE_MODEL ?? "gemini-3-pro-image",
        apiKey,
        qualityPrior: 0.9,
        price: { unit: "per_output", usd: 0.134 },
        priceSource: { url: GEMINI_PRICING, checked: "2026-10-18", note: "1K–2K; 4K $0.24" },
      }),
      new GeminiImageAdapter({
        id: "gemini:nano-banana-2.1",
        model: env.GEMINI_IMAGE_CHEAP_MODEL ?? "gemini-nano-banana-2.1",
        apiKey,
        qualityPrior: 0.8,
        price: { unit: "per_output", usd: 0.0336 },
        priceSource: {
          url: "https://www.developersdigest.tech/blog/image-video-generation-api-pricing-2026",
          checked: "2026-10-18",
          note: msg("price.note.nanoBanana21"),
        },
      }),
      new GeminiImageAdapter({
        id: "gemini:nano-banana-2",
        model: env.GEMINI_IMAGE_FAST_MODEL ?? "gemini-3.1-flash-image",
        apiKey,
        qualityPrior: 0.8,
        price: { unit: "per_output", usd: 0.067 },
        priceSource: { url: GEMINI_PRICING, checked: "2026-10-18", note: msg("price.note.nanoBanana2") },
      }),
      new GeminiTtsAdapter({
        id: "gemini:tts",
        model: env.GEMINI_TTS_MODEL ?? "gemini-3.8-flash-tts",
        apiKey,
        qualityPrior: 0.75,
        price: { unit: "per_1k_chars", usd: geminiTtsPricePer1k(now) },
        priceSource: {
          url: GEMINI_PRICING,
          checked: "2026-10-31",
          note: msg("price.note.geminiTts"),
        },
      }),
    );
    // veo-3.1-generate-preview 22 Eki 2026'da kapatıldı (https://ai.google.dev/gemini-api/docs/deprecations; yerine
    // gemini-omni-1.1-flash önerilir, o ayrı bir API). Veo yalnız açıkça model verilince kurulur, doğrulanmamış sayılır.
    // Veo'nun yerine Gemini Omni Flash: yanıt biçimi gerçek çağrıyla doğrulanana dek yalnız açıkça.
    if (env.GEMINI_OMNI_VIDEO === "1") {
      providers.push(
        new OmniVideoAdapter({
          id: "gemini:omni-video",
          model: env.GEMINI_OMNI_MODEL ?? "gemini-omni-1.1-flash",
          apiKey,
          // Kling 3 standardın (0.75) üstünde, Kling 3 Pro'nun (0.85) altında: denenene dek tahmin.
          qualityPrior: 0.8,
          // $17.50/1M video çıktı tokeni ≈ 720p'de $0.10/sn (belgedeki tahmin). Süre istenemediği için en az 5 sn sayılır.
          price: { unit: "per_second", usd: 0.1, minSec: 5 },
          priceSource: { url: GEMINI_PRICING, checked: "2026-10-31", note: msg("price.note.omni") },
        }),
      );
    } else {
      skipped.push(msg("gw.skip.omni"));
    }
    if (env.GEMINI_VEO_MODEL && VEO_SHUT_DOWN.has(env.GEMINI_VEO_MODEL)) {
      skipped.push(msg("gw.skip.veoShutDown", { model: env.GEMINI_VEO_MODEL }));
    } else if (env.GEMINI_VEO_MODEL) {
      providers.push(
        new VeoAdapter({
          id: "gemini:veo",
          model: env.GEMINI_VEO_MODEL,
          apiKey,
          qualityPrior: 0.92,
          // Veo 4/6/8 sn üretir.
          price: { unit: "per_second", usd: 0.4, stepSec: 2, minSec: 4 },
          priceSource: {
            url: GEMINI_PRICING,
            checked: "2026-10-18",
            note: msg("price.note.veo"),
          },
        }),
      );
    } else {
      skipped.push(msg("gw.skip.veo"));
    }
  } else {
    skipped.push(msg("gw.skip.noKey", { scope: "gemini:*", key: "GEMINI_API_KEY" }));
  }

  // --- ElevenLabs ---
  if (env.ELEVENLABS_API_KEY) {
    providers.push(
      new ElevenLabsTtsAdapter(env.ELEVENLABS_API_KEY, env.ELEVENLABS_TTS_MODEL ?? "eleven_v3"),
      new ElevenLabsSfxAdapter(env.ELEVENLABS_API_KEY),
      new ElevenLabsMusicAdapter(env.ELEVENLABS_API_KEY, env.ELEVENLABS_MUSIC_MODEL ?? "music_v1"),
      new ElevenLabsSttAdapter(env.ELEVENLABS_API_KEY, env.ELEVENLABS_STT_MODEL ?? "scribe_v1"),
    );
  } else {
    skipped.push(msg("gw.skip.noKey", { scope: "elevenlabs:*", key: "ELEVENLABS_API_KEY" }));
  }

  // --- VoysLity (ElevenLabs satıcısı; yalnız seslendirme, tek hesap) ---
  if (env.VOYSLITY_API_KEY) {
    const usd = voyslityUsdPer1k(env.VOYSLITY_USD_PER_1K_CHARS);
    providers.push(...VOYSLITY_MODELS.map((model) => new VoysLityTtsAdapter(env.VOYSLITY_API_KEY!, model, usd)));
  } else {
    skipped.push(msg("gw.skip.noKey", { scope: "voyslity:*", key: "VOYSLITY_API_KEY" }));
  }

  // --- OpenAI uyumlu sağlayıcı örnekleri (t2i + i2i + tts + video); eski OmniRoute alanlarının tekrarını önlemek için önce kurulur ---
  const openAiBuilt = buildOpenAiCompatProviders(env, openaiOptions);

  // --- OmniRoute (yerel OpenAI uyumlu yönlendirici): abonelikle (Antigravity, Codex…) görsel; fiyat ücretsiz sayılır ---
  if (env.OMNIROUTE_IMAGE_MODEL) {
    const baseUrl = env.OMNIROUTE_URL || "http://localhost:20128";
    // Aynı sunucu OpenAI uyumlu örnek olarak da tanımlıysa eski alanlar ikinci bir giriş açmaz (tekrar önlenir).
    const covers = (capability: Capability) =>
      openAiBuilt.providers.some(
        (p) => p instanceof OpenAiCompatImageAdapter && p.capabilities.includes(capability) && sameServer(p.instance.baseUrl, baseUrl),
      );
    if (covers("t2i")) {
      skipped.push(msg("gw.skip.omnirouteDuplicate"));
    } else {
      providers.push(new OmniRouteImageAdapter({ baseUrl, model: env.OMNIROUTE_IMAGE_MODEL, apiKey: env.OMNIROUTE_KEY || undefined }));
    }
    if (env.OMNIROUTE_I2I_ENABLED === "1") {
      // Açıldığında ücretsiz/abonelikli i2i'nin ücretli sağlayıcıların önüne geçmesi bilinçli sıralama tercihidir.
      if (covers("i2i_multiref")) skipped.push(msg("gw.skip.omnirouteDuplicate"));
      else providers.push(new OmniRouteI2IAdapter({ baseUrl, model: env.OMNIROUTE_IMAGE_MODEL, apiKey: env.OMNIROUTE_KEY || undefined }));
    } else {
      skipped.push(msg("gw.skip.omnirouteI2I"));
    }
  } else {
    skipped.push(msg("gw.skip.omniroute"));
  }

  // --- Yerel konuşmadan metin (whisper.cpp): ücretsiz, yönlendirici kuruluysa Scribe'dan önce seçer ---
  if (env.YS_WHISPER && env.YS_WHISPER_MODEL) providers.push(new WhisperCppSttAdapter(env.YS_WHISPER, env.YS_WHISPER_MODEL));
  else skipped.push(msg("gw.skip.whisper"));

  if (!env.YS_IMAGE_CLI?.split(",").map((id) => id.trim()).includes("codex")) skipped.push(msg("gw.skip.codexImage"));

  // --- Yerel macOS say TTS (ücretsiz, isteğe bağlı) ---
  const sayRaw = env.YS_TTS_LOCAL?.trim();
  const sayEnabled = sayRaw?.split(",").map((id) => id.trim()).includes("say");
  if (sayEnabled) {
    if (platform === "darwin") {
      providers.push(new SayTtsAdapter({ voice: env.YS_SAY_VOICE, rate: env.YS_SAY_RATE, platform }));
    } else {
      skipped.push(msg("gw.skip.sayDarwin", { platform }));
    }
  } else if (sayRaw) {
    const warnMsg = msg("gw.skip.sayUnknown", { value: sayRaw });
    console.warn(formatText("tr", warnMsg));
    skipped.push(warnMsg);
  } else {
    skipped.push(msg("gw.skip.say"));
  }

  providers.push(...openAiBuilt.providers);
  skipped.push(...openAiBuilt.skipped);

  return { providers, skipped };
}
