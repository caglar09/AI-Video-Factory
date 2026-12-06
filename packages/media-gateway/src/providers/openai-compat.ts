import {
  DEFAULT_OPENAI_QUALITY_PRIOR,
  extractSafeErrorReason,
  isLoopbackHost,
  LocalizedError,
  msg,
  openaiSecretKey,
  parseAllowedRemoteHosts,
  readRuntimeEnv,
  safeUrlHost,
  toDollars,
  type Capability,
  type OpenAiProviderConfig,
  type OpenAiSafeFetchOptions,
} from "@ys/core";
import { safeOpenAiNodeFetch } from "@ys/core/openai-network";
import { fromBase64 } from "../http.ts";
import {
  ContentRejectedError,
  promptWithAvoid,
  type AspectRatio,
  type GenerateContext,
  type GenerationRequest,
  type GenerationResult,
  type OutputFile,
  type PriceRule,
  type ProviderAdapter,
  type ProviderLimits,
} from "../types.ts";

/** OpenAI görsel API'sinin en-boy oranlarına karşılık gelen piksel boyutları. */
export const OPENAI_IMAGE_SIZES: Record<AspectRatio, string> = {
  "16:9": "1792x1024",
  "9:16": "1024x1792",
  "1:1": "1024x1024",
};

/** Görsel üretimi ve URL indirme istekleri için varsayılan zaman aşımı (OmniRoute ile aynı: 300 sn). */
export const OPENAI_IMAGE_TIMEOUT_MS = 300_000;
/** TTS istekleri için varsayılan zaman aşımı (120 sn). */
export const OPENAI_TTS_TIMEOUT_MS = 120_000;
/** TTS ses dosyaları 16 MB varsayılanını aşabileceğinden 64 MB yanıt tavanı. */
export const OPENAI_TTS_MAX_RESPONSE_BYTES = 64 * 1024 * 1024;

export interface OpenAiImagesResponse {
  data?: { b64_json?: string; url?: string }[];
  error?: { message?: string } | string;
}

/** `/v1` ekini ve sondaki eğik çizgileri atar; temel adres her iki biçimde de verilebilir. */
export function openAiBaseRoot(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, "").replace(/\/v1$/, "");
}

/** OpenAI `/v1/images/generations` istek gövdesini oluşturur. */
export function buildOpenAiImagePayload(model: string, req: GenerationRequest): Record<string, unknown> {
  return {
    model,
    prompt: promptWithAvoid(req.prompt, req.negativePrompt) ?? "",
    n: 1,
    size: OPENAI_IMAGE_SIZES[req.aspectRatio ?? "16:9"],
    response_format: "b64_json",
  };
}

/**
 * `/v1/images/generations` veya `/v1/images/edits` yanıtındaki `b64_json` ya da `url` öğelerini çözer.
 * Önce `b64_json` okunur, yoksa `url` indirilir; sonuç yoksa `onNoImage` hatası fırlatılır.
 */
export async function extractOpenAiImageFiles(
  res: OpenAiImagesResponse,
  downloadUrl: (url: string) => Promise<OutputFile>,
  onNoImage: (reason?: string) => Error,
): Promise<OutputFile[]> {
  const files: OutputFile[] = [];
  for (const item of res.data ?? []) {
    if (item.b64_json) {
      files.push({ bytes: fromBase64(item.b64_json), mimeType: "image/png" });
    } else if (item.url) {
      files.push(await downloadUrl(item.url));
    }
  }
  if (files.length === 0) {
    const rawReason = typeof res.error === "string" ? res.error : res.error?.message;
    const safeReason = rawReason ? extractSafeErrorReason(JSON.stringify({ message: rawReason })) : undefined;
    throw onNoImage(safeReason);
  }
  return files;
}

export interface OpenAiCompatOptions extends OpenAiSafeFetchOptions {
  /** Çağrı anında API anahtarı çözümlemesini özelleştirmek için (varsayılan: `readRuntimeEnv`). */
  getApiKey?: (instanceId: string) => string | undefined;
}

function isLoopbackBaseUrl(baseUrl: string): boolean {
  try {
    return isLoopbackHost(new URL(baseUrl).hostname);
  } catch {
    return false;
  }
}

function resolveInstanceKey(instanceId: string, opts?: OpenAiCompatOptions): string | undefined {
  const raw = opts?.getApiKey ? opts.getApiKey(instanceId) : readRuntimeEnv(openaiSecretKey(instanceId));
  const trimmed = raw?.trim();
  return trimmed || undefined;
}

function buildNetworkOptions(
  ctxFetch: typeof fetch | undefined,
  opts?: OpenAiCompatOptions,
  defaults?: Pick<OpenAiSafeFetchOptions, "timeoutMs" | "maxResponseBytes">,
): OpenAiSafeFetchOptions {
  const envAllowedHosts = parseAllowedRemoteHosts(readRuntimeEnv("YS_ALLOWED_REMOTE_HOSTS"));
  return {
    ...opts,
    timeoutMs: opts?.timeoutMs ?? defaults?.timeoutMs,
    maxResponseBytes: opts?.maxResponseBytes ?? defaults?.maxResponseBytes,
    allowRemoteUrls: opts?.allowRemoteUrls ?? readRuntimeEnv("YS_ALLOW_REMOTE_URLS") === "1",
    allowedRemoteHosts: opts?.allowedRemoteHosts ?? (envAllowedHosts.length > 0 ? envAllowedHosts : undefined),
    fetchFn: ctxFetch && ctxFetch !== globalThis.fetch ? ctxFetch : opts?.fetchFn,
  };
}

function authHeaders(apiKey: string | undefined, extra?: Record<string, string>): Record<string, string> {
  return {
    ...extra,
    ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
  };
}

async function openAiRequest(
  url: string,
  init: RequestInit,
  networkOpts: OpenAiSafeFetchOptions,
): Promise<Response> {
  const res = await safeOpenAiNodeFetch(url, init, networkOpts);
  if (!res.ok) {
    // Sağlayıcı hata gövdesi prompt yankısı içerebileceğinden yalnızca status ve temizlenmiş kısa neden aktarılır.
    const rawBody = await res.text();
    const reason = extractSafeErrorReason(rawBody, 160);
    throw new LocalizedError(
      msg("gw.openai.httpError", {
        status: res.status,
        host: safeUrlHost(url),
        reason: reason ?? msg("gw.noDetails"),
      }),
    );
  }
  return res;
}

async function openAiRequestJson<T>(
  url: string,
  init: RequestInit,
  networkOpts: OpenAiSafeFetchOptions,
): Promise<T> {
  const res = await openAiRequest(url, init, networkOpts);
  try {
    return (await res.json()) as T;
  } catch {
    throw new LocalizedError(msg("gw.openai.badJson", { host: safeUrlHost(url) }));
  }
}

/**
 * Genel OpenAI uyumlu metinden görsele (`t2i`) adaptörü: `POST /v1/images/generations`.
 * Tüm istekler (varsa dönen görsel `url` indirmesi dahil) bağlantı anı SSRF korumalı `safeOpenAiNodeFetch` üzerinden geçer.
 */
export class OpenAiCompatImageAdapter implements ProviderAdapter {
  readonly id: string;
  readonly verified = false;
  readonly billing: "free" | "paid";
  readonly local: boolean;
  readonly capabilities: readonly Capability[] = ["t2i"];
  readonly limits: ProviderLimits = { aspectRatios: ["16:9", "9:16", "1:1"] };
  readonly qualityPrior: number;
  readonly price: PriceRule;

  constructor(
    readonly instance: OpenAiProviderConfig,
    readonly model: string,
    private readonly opts: OpenAiCompatOptions = {},
  ) {
    this.id = `openai:${instance.id}:${model}`;
    this.local = isLoopbackBaseUrl(instance.baseUrl);
    this.qualityPrior = instance.qualityPrior ?? DEFAULT_OPENAI_QUALITY_PRIOR;
    if (instance.billing.kind === "paid") {
      this.billing = "paid";
      // user-entered price
      this.price = { unit: "per_output", usd: toDollars(instance.billing.t2iPerImage ?? 0) };
    } else {
      this.billing = "free";
      this.price = { unit: "free" };
    }
  }

  async generate(req: GenerationRequest, ctx: GenerateContext): Promise<GenerationResult> {
    const networkOpts = buildNetworkOptions(ctx.fetch, this.opts, { timeoutMs: OPENAI_IMAGE_TIMEOUT_MS });
    const apiKey = resolveInstanceKey(this.instance.id, this.opts);
    const endpoint = `${openAiBaseRoot(this.instance.baseUrl)}/v1/images/generations`;
    const json = await openAiRequestJson<OpenAiImagesResponse>(
      endpoint,
      {
        method: "POST",
        headers: authHeaders(apiKey, { "Content-Type": "application/json" }),
        body: JSON.stringify(buildOpenAiImagePayload(this.model, req)),
        signal: ctx.signal,
      },
      networkOpts,
    );

    const files = await extractOpenAiImageFiles(
      json,
      async (url) => {
        const dlRes = await openAiRequest(url, { method: "GET", signal: ctx.signal }, networkOpts);
        const rawMime = dlRes.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
        if (rawMime && !rawMime.startsWith("image/") && rawMime !== "application/octet-stream") {
          throw new LocalizedError(msg("gw.openai.badImage", { mimeType: rawMime.slice(0, 40) }));
        }
        const bytes = new Uint8Array(await dlRes.arrayBuffer());
        if (bytes.byteLength === 0) {
          throw new ContentRejectedError(msg("gw.openai.noImage", { reason: msg("gw.noReason") }));
        }
        return {
          bytes,
          mimeType: rawMime.startsWith("image/") ? rawMime : "image/png",
        };
      },
      (reason) => new ContentRejectedError(msg("gw.openai.noImage", { reason: reason ?? msg("gw.noReason") })),
    );

    return { files };
  }
}

function resolveAudioMimeType(rawContentType: string | undefined, bytes: Uint8Array): string {
  const normalized = rawContentType?.split(";")[0]?.trim().toLowerCase() ?? "";
  if (normalized === "audio/mpeg" || normalized === "audio/mp3") return "audio/mpeg";
  if (normalized === "audio/wav" || normalized === "audio/x-wav" || normalized === "audio/wave") return "audio/wav";
  if (normalized && normalized !== "application/octet-stream") {
    throw new LocalizedError(msg("gw.openai.noAudio"));
  }
  // Başlık yoksa veya octet-stream ise MP3 (ID3 veya MPEG kare senkronu) kontrolü; aksi hâlde WAV kabul edilir.
  if (
    (bytes.byteLength >= 3 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) ||
    (bytes.byteLength >= 2 && bytes[0] === 0xff && (bytes[1]! & 0xe0) === 0xe0)
  ) {
    return "audio/mpeg";
  }
  return "audio/wav";
}

/**
 * Genel OpenAI uyumlu seslendirme (`tts`) adaptörü: `POST /v1/audio/speech`.
 * `response_format: "wav"` ister, hem WAV hem MP3 yanıtlarını kabul eder; seslendirme aşaması düz sesi `detectSilences` + `alignWords` ile hizalar.
 */
export class OpenAiCompatTtsAdapter implements ProviderAdapter {
  readonly id: string;
  readonly verified = false;
  readonly billing: "free" | "paid";
  readonly local: boolean;
  readonly capabilities: readonly Capability[] = ["tts"];
  readonly limits: ProviderLimits = {};
  readonly qualityPrior: number;
  readonly price: PriceRule;

  constructor(
    readonly instance: OpenAiProviderConfig,
    readonly model: string,
    private readonly opts: OpenAiCompatOptions = {},
  ) {
    this.id = `openai:${instance.id}:${model}`;
    this.local = isLoopbackBaseUrl(instance.baseUrl);
    this.qualityPrior = instance.qualityPrior ?? DEFAULT_OPENAI_QUALITY_PRIOR;
    if (instance.billing.kind === "paid") {
      this.billing = "paid";
      // user-entered price
      this.price = { unit: "per_1k_chars", usd: toDollars(instance.billing.ttsPer1kChars ?? 0) };
    } else {
      this.billing = "free";
      this.price = { unit: "free" };
    }
  }

  async generate(req: GenerationRequest, ctx: GenerateContext): Promise<GenerationResult> {
    if (!req.text?.trim()) {
      throw new LocalizedError(msg("gw.openai.missingText"));
    }
    // Bölüm girdisindeki req.voiceId ElevenLabs/Gemini ses kimliği taşır; her zaman örneğin kendi ttsVoice ayarı kullanılır.
    const voice = this.instance.models.ttsVoice;
    if (!voice) {
      throw new LocalizedError(msg("gw.openai.missingVoice"));
    }

    const networkOpts = buildNetworkOptions(ctx.fetch, this.opts, {
      timeoutMs: OPENAI_TTS_TIMEOUT_MS,
      maxResponseBytes: OPENAI_TTS_MAX_RESPONSE_BYTES,
    });
    const apiKey = resolveInstanceKey(this.instance.id, this.opts);
    const endpoint = `${openAiBaseRoot(this.instance.baseUrl)}/v1/audio/speech`;
    const res = await openAiRequest(
      endpoint,
      {
        method: "POST",
        headers: authHeaders(apiKey, { "Content-Type": "application/json" }),
        body: JSON.stringify({
          model: this.model,
          input: req.text,
          voice,
          response_format: "wav",
        }),
        signal: ctx.signal,
      },
      networkOpts,
    );

    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength === 0) {
      throw new LocalizedError(msg("gw.openai.noAudio"));
    }
    const mimeType = resolveAudioMimeType(res.headers.get("content-type") ?? undefined, bytes);
    return { files: [{ bytes, mimeType }] };
  }
}

export interface ProbeOpenAiModelsOptions extends OpenAiCompatOptions {
  apiKey?: string;
}

/**
 * OpenAI uyumlu sağlayıcıyı ücretsiz `GET /v1/models` ucuyla yoklar ve yalnızca model kimlik listesini döndürür
 * (yetenek çıkarımı yapmaz; Studio Yapılandırma Merkezi Test düğmesi ve model seçicileri içindir).
 */
export async function probeOpenAiModels(
  instance: Pick<OpenAiProviderConfig, "id" | "baseUrl">,
  options: ProbeOpenAiModelsOptions = {},
): Promise<string[]> {
  const networkOpts = buildNetworkOptions(options.fetchFn, options);
  const apiKey = options.apiKey?.trim() || resolveInstanceKey(instance.id, options);
  const endpoint = `${openAiBaseRoot(instance.baseUrl)}/v1/models`;
  const parsed = await openAiRequestJson<{ data?: unknown }>(
    endpoint,
    {
      method: "GET",
      headers: authHeaders(apiKey),
    },
    networkOpts,
  );
  if (!Array.isArray(parsed?.data)) return [];
  const ids = new Set<string>();
  for (const item of parsed.data) {
    const id = item && typeof item === "object" ? (item as { id?: unknown }).id : undefined;
    if (typeof id === "string" && id.trim()) ids.add(id.trim());
  }
  return [...ids];
}
