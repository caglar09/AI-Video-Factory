import {
  DEFAULT_OPENAI_QUALITY_PRIOR,
  extractSafeErrorReason,
  isLoopbackHost,
  LocalizedError,
  msg,
  toDollars,
  type Capability,
  type OpenAiProviderConfig,
} from "@ys/core";
import {
  buildNetworkOptions,
  openAiAuthHeaders,
  openAiBaseRoot,
  OpenAiHttpError,
  openAiRequest,
  openAiRequestJson,
  resolveInstanceKey,
  withoutFinalDot,
  type OpenAiCompatOptions,
} from "@ys/core/openai-network";
import { fromBase64 } from "../http.ts";
import {
  ContentRejectedError,
  afterSubmit,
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

/** `/v1` ekini ve sondaki eğik çizgileri atar; ortak yardımcı `@ys/core/openai-network` üzerinden sağlanır. */
export { openAiBaseRoot, type OpenAiCompatOptions };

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

function isLoopbackBaseUrl(baseUrl: string): boolean {
  try {
    return isLoopbackHost(new URL(baseUrl).hostname);
  } catch {
    return false;
  }
}

/**
 * Genel OpenAI uyumlu metinden görsele (`t2i`) adaptörü: `POST /v1/images/generations`.
 * Tüm istekler (varsa dönen görsel `url` indirmesi dahil) bağlantı anı SSRF korumalı `safeOpenAiNodeFetch` üzerinden geçer.
 */
export class OpenAiCompatImageAdapter implements ProviderAdapter {
  readonly id: string;
  readonly verified = false;
  readonly billing: "free" | "paid" | "unknown";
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
      const usd = instance.billing.t2iPerImage;
      this.price = usd === undefined ? { unit: "unknown" } : { unit: "per_output", usd: toDollars(usd) };
    } else {
      this.billing = instance.billing.kind;
      this.price = { unit: instance.billing.kind };
    }
  }

  /** İstek yolu ve gövdesi (alt sınıf `/v1/images/edits` için çok parçalı gövde verir). */
  protected requestParts(req: GenerationRequest): { path: string; headers: Record<string, string>; body: BodyInit } {
    return {
      path: "/v1/images/generations",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildOpenAiImagePayload(this.model, req)),
    };
  }

  async generate(req: GenerationRequest, ctx: GenerateContext): Promise<GenerationResult> {
    const networkOpts = buildNetworkOptions(ctx.fetch, this.opts, { timeoutMs: OPENAI_IMAGE_TIMEOUT_MS });
    const apiKey = resolveInstanceKey(this.instance.id, this.opts);
    const parts = this.requestParts(req);
    const endpoint = `${openAiBaseRoot(this.instance.baseUrl)}${parts.path}`;
    const json = await openAiRequestJson<OpenAiImagesResponse>(
      endpoint,
      {
        method: "POST",
        headers: openAiAuthHeaders(apiKey, parts.headers),
        body: parts.body,
        signal: ctx.signal,
      },
      networkOpts,
    );

    const files = await extractOpenAiImageFiles(
      json,
      async (url) => afterSubmit(undefined, async () => {
        const dlRes = await openAiRequest(url, { method: "GET", signal: ctx.signal }, networkOpts);
        const rawMime = dlRes.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
        if (rawMime && !rawMime.startsWith("image/") && rawMime !== "application/octet-stream") {
          throw new LocalizedError(msg("gw.openai.badImage", { mimeType: rawMime.slice(0, 40) }));
        }
        const bytes = new Uint8Array(await dlRes.arrayBuffer());
        if (bytes.byteLength === 0) {
          throw new LocalizedError(msg("gw.openai.noImage", { reason: msg("gw.noReason") }));
        }
        return {
          bytes,
          mimeType: rawMime.startsWith("image/") ? rawMime : "image/png",
        };
      }),
      (reason) => new ContentRejectedError(msg("gw.openai.noImage", { reason: reason ?? msg("gw.noReason") })),
    );

    return { files };
  }
}

/**
 * OpenAI uyumlu referanslı görsel (`i2i_multiref`) adaptörü: `POST /v1/images/edits` (çok parçalı, örnekteki `i2iMaxRefs` kadar referans, varsayılan 3).
 * Örnekteki görsel modelini kullanır; fiyat t2i ile aynıdır. Uç nokta sözleşmesi gerçek çağrıyla doğrulanana dek `verified: false`.
 */
export class OpenAiCompatI2IAdapter extends OpenAiCompatImageAdapter {
  override readonly capabilities: readonly Capability[] = ["i2i_multiref"];
  override readonly limits: ProviderLimits;

  constructor(instance: OpenAiProviderConfig, model: string, opts: OpenAiCompatOptions = {}) {
    super(instance, model, opts);
    // Referans sınırı sağlayıcı katmanına bağlıdır (ör. OmniRoute özel sağlayıcısı 1, doğrudan API 3+): örnek ayarından gelir.
    this.limits = { maxRefs: instance.capabilities.i2iMaxRefs ?? 3, aspectRatios: ["16:9", "9:16", "1:1"] };
    (this as { id: string }).id = `openai-i2i:${instance.id}:${model}`;
  }

  protected override requestParts(req: GenerationRequest) {
    if (!req.refs?.length) throw new ContentRejectedError(msg("gw.openai.noImage", { reason: msg("gw.noReason") }));
    const form = new FormData();
    form.set("model", this.model);
    form.set("prompt", promptWithAvoid(req.prompt, req.negativePrompt) ?? "");
    form.set("size", OPENAI_IMAGE_SIZES[req.aspectRatio ?? "16:9"]);
    for (const ref of req.refs) form.append("image[]", new Blob([Buffer.from(ref.bytes)], { type: ref.mimeType }), "reference");
    return { path: "/v1/images/edits", headers: {}, body: form };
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

/** Süreç içinde `wav` biçimini reddedip `mp3` ile ses veren `<instanceId>:<baseUrl>:<model>` üçlüleri. */
const mp3OnlyTts = new Set<string>();

/** Test temizliği için süreç içi ses biçimi önbelleğini sıfırlar. */
export function clearOpenAiTtsFormatCache(): void {
  mp3OnlyTts.clear();
}

/** 400/422 nedeni açıkça istenen ses biçimini mi reddediyor? Yalnız bu durumda istek yinelenir: reddedilen istek ses üretmez. */
function isAudioFormatRejection(err: unknown): boolean {
  return (
    err instanceof OpenAiHttpError &&
    (err.status === 400 || err.status === 422) &&
    /response[_ ]?format|(?:unsupported|invalid) (?:audio|output|response) format|\bwav\b.{0,48}(?:not supported|unsupported)|(?:not supported|unsupported).{0,48}\bwav\b/i.test(
      err.reason ?? "",
    )
  );
}

/**
 * Genel OpenAI uyumlu seslendirme (`tts`) adaptörü: `POST /v1/audio/speech`.
 * `response_format: "wav"` ister; sunucu biçimi reddederse bir kez `mp3` ile yineler. Hem WAV hem MP3 yanıtlarını kabul eder; seslendirme aşaması düz sesi `detectSilences` + `alignWords` ile hizalar.
 */
export class OpenAiCompatTtsAdapter implements ProviderAdapter {
  readonly id: string;
  readonly verified = false;
  readonly billing: "free" | "paid" | "unknown";
  readonly local: boolean;
  readonly capabilities: readonly Capability[] = ["tts"];
  readonly limits: ProviderLimits = {};
  readonly qualityPrior: number;
  /** Sağlayıcı kartındaki ses değişince önbellekteki eski sesli çıktı kullanılmasın. */
  readonly cacheSalt: string;
  readonly saltIsDefaultVoice = true;
  readonly price: PriceRule;

  constructor(
    readonly instance: OpenAiProviderConfig,
    readonly model: string,
    private readonly opts: OpenAiCompatOptions = {},
  ) {
    this.id = `openai:${instance.id}:${model}`;
    this.cacheSalt = instance.models.ttsVoice ?? "";
    this.local = isLoopbackBaseUrl(instance.baseUrl);
    this.qualityPrior = instance.qualityPrior ?? DEFAULT_OPENAI_QUALITY_PRIOR;
    if (instance.billing.kind === "paid") {
      this.billing = "paid";
      // user-entered price
      const usd = instance.billing.ttsPer1kChars;
      this.price = usd === undefined ? { unit: "unknown" } : { unit: "per_1k_chars", usd: toDollars(usd) };
    } else {
      this.billing = instance.billing.kind;
      this.price = { unit: instance.billing.kind };
    }
  }

  async generate(req: GenerationRequest, ctx: GenerateContext): Promise<GenerationResult> {
    if (!req.text?.trim()) {
      throw new LocalizedError(msg("gw.openai.missingText"));
    }
    // Seçimsiz videonun req.voiceId'si ElevenLabs/Gemini ses kimliğidir: örneğin kendi ttsVoice ayarı kullanılır. Ses bu
    // servis için seçildiyse (voicePinned) yazılan ses gider. Boşsa `voice` alanı hiç gönderilmez: sunucu (ör. OmniRoute)
    // modelin varsayılan sesini seçer.
    const voice = req.voicePinned ? req.voiceId : this.instance.models.ttsVoice;

    const networkOpts = buildNetworkOptions(ctx.fetch, this.opts, {
      timeoutMs: OPENAI_TTS_TIMEOUT_MS,
      maxResponseBytes: OPENAI_TTS_MAX_RESPONSE_BYTES,
    });
    const apiKey = resolveInstanceKey(this.instance.id, this.opts);
    const endpoint = `${openAiBaseRoot(this.instance.baseUrl)}/v1/audio/speech`;
    const speak = (format: "wav" | "mp3") =>
      openAiRequest(
        endpoint,
        {
          method: "POST",
          headers: openAiAuthHeaders(apiKey, { "Content-Type": "application/json" }),
          body: JSON.stringify({
            model: this.model,
            input: req.text,
            ...(voice ? { voice } : {}),
            response_format: format,
          }),
          signal: ctx.signal,
        },
        networkOpts,
      );
    const formatKey = `${this.instance.id}:${this.instance.baseUrl}:${this.model}`;
    const request = async (): Promise<Response> => {
      // Eşzamanlı sahneler: karar önbelleğe göre değil, bu çağrının gönderdiği biçime göre verilir.
      if (mp3OnlyTts.has(formatKey)) {
        return speak("mp3").catch((err: unknown) => {
          if (isAudioFormatRejection(err)) mp3OnlyTts.delete(formatKey);
          throw err;
        });
      }
      try {
        return await speak("wav");
      } catch (rejected) {
        if (!isAudioFormatRejection(rejected)) throw rejected;
        ctx.signal?.throwIfAborted();
        const res = await speak("mp3").catch((err: unknown) => {
          // İki biçim de reddedildiyse ilk neden (desteklenen biçimleri söyleyen) gösterilir.
          throw isAudioFormatRejection(err) ? rejected : err;
        });
        mp3OnlyTts.add(formatKey);
        return res;
      }
    };
    const res = await request().catch((err: unknown) => {
      // Ses kimliği boşken sunucu biçim dışı bir nedenle 400/422 dönerse asıl hata korunur, yanına ne yapılacağı eklenir.
      if (!voice && err instanceof OpenAiHttpError && (err.status === 400 || err.status === 422) && !isAudioFormatRejection(err)) {
        throw new LocalizedError(
          msg(req.voicePinned ? "gw.openai.chosenVoiceHint" : "gw.openai.ttsVoiceHint", {
            status: err.status,
            host: err.host,
            reason: err.reason ? withoutFinalDot(err.reason) : msg("gw.emptyHttp", { status: err.status }),
          }),
        );
      }
      throw err;
    });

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
      headers: openAiAuthHeaders(apiKey),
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
