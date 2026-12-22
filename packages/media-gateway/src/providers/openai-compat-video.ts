import {
  DEFAULT_OPENAI_QUALITY_PRIOR,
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
  openAiRequest,
  openAiRequestJson,
  resolveInstanceKey,
  type OpenAiCompatOptions,
} from "@ys/core/openai-network";
import { fromBase64, pollUntil, toDataUri } from "../http.ts";
import {
  afterSubmit,
  ContentRejectedError,
  promptWithAvoid,
  type GenerateContext,
  type GenerationRequest,
  type GenerationResult,
  type PriceRule,
  type ProviderAdapter,
  type ProviderLimits,
} from "../types.ts";

/** Video işi gönderme isteği için zaman aşımı (senkron sağlayıcılar videoyu aynı yanıtta döndürebilir). */
export const OPENAI_VIDEO_SUBMIT_TIMEOUT_MS = 600_000;
/** Video dosyası 16 MB varsayılanını çok aşar: 512 MB yanıt tavanı. */
export const OPENAI_VIDEO_MAX_RESPONSE_BYTES = 512 * 1024 * 1024;
/** Sorgulamalı işler için toplam bekleme (20 dk) ve aralık. */
export const OPENAI_VIDEO_POLL_TIMEOUT_MS = 20 * 60_000;
export const OPENAI_VIDEO_POLL_INTERVAL_MS = 5_000;

type Json = Record<string, unknown>;

const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);

const FAILED = new Set(["failed", "error", "errored", "cancelled", "canceled", "rejected", "expired"]);
const DONE = new Set(["completed", "complete", "succeeded", "success", "done", "ready", "finished"]);

/** Yanıttan çıkarılan sonuç: bitmiş video (url/base64), sürmekte olan iş ya da hata. */
export interface VideoReply {
  url?: string;
  b64?: string;
  mimeType?: string;
  jobId?: string;
  pollUrl?: string;
  status?: string;
  error?: string;
}

function errorOf(v: unknown): string | undefined {
  if (typeof v === "string") return str(v);
  if (isObj(v)) return str(v.message) ?? str(v.error) ?? str(v.reason);
  return undefined;
}

/**
 * OpenAI uyumlu video uç noktalarının farklı biçimlerini tek yapıya indirir. Biçim OmniRoute belgelerinde yer almadığı
 * için URL, base64, `data[]`, `video`/`output`/`result` iç içe alanları ve iş kimliği (id/task_id/job_id) birlikte tanınır.
 */
export function parseVideoReply(raw: unknown): VideoReply {
  if (!isObj(raw)) return {};
  const out: VideoReply = {};
  const error = errorOf(raw.error);
  if (error) out.error = error;
  const status = str(raw.status)?.toLowerCase() ?? str(raw.state)?.toLowerCase();
  if (status) out.status = status;
  const failMsg = status && FAILED.has(status) ? (errorOf(raw.failure) ?? errorOf(raw.message) ?? status) : undefined;
  if (failMsg && !out.error) out.error = failMsg;

  const links = isObj(raw.links) ? raw.links : undefined;
  out.pollUrl = str(raw.poll_url) ?? str(raw.status_url) ?? str(links?.self) ?? str(links?.status);
  out.jobId = str(raw.task_id) ?? str(raw.job_id) ?? (str(raw.id) && !str(raw.url) ? str(raw.id) : undefined);

  const candidates: unknown[] = [raw];
  if (Array.isArray(raw.data)) candidates.push(...raw.data);
  if (Array.isArray(raw.output)) candidates.push(...raw.output);
  else candidates.push(raw.output);
  candidates.push(raw.result, raw.video, raw.videos, raw.response);
  for (const c of candidates.flat()) {
    if (typeof c === "string" && /^https?:\/\//i.test(c)) {
      out.url ??= c;
      continue;
    }
    if (!isObj(c)) continue;
    const video = isObj(c.video) ? c.video : undefined;
    const url = str(c.url) ?? str(c.video_url) ?? str(c.uri) ?? str(c.download_url) ?? str(video?.url) ?? str(video?.uri);
    const b64 = str(c.b64_json) ?? str(c.b64) ?? str(c.base64) ?? str(video?.b64_json) ?? str(video?.data) ?? str(c.data);
    if (url && /^data:/i.test(url)) {
      const m = /^data:([^;,]+)?(?:;base64)?,(.*)$/is.exec(url);
      if (m?.[2]) {
        out.b64 ??= m[2];
        out.mimeType ??= m[1];
      }
    } else if (url) out.url ??= url;
    if (b64 && !/^https?:\/\//i.test(b64)) out.b64 ??= b64;
    out.mimeType ??= str(c.mime_type) ?? str(c.content_type);
  }
  return out;
}

/** OpenAI uyumlu video isteği gövdesi: yaygın alan adlarının hepsi gönderilir (bilinmeyenleri sağlayıcı yok sayar). */
export function buildVideoPayload(model: string, req: GenerationRequest): Record<string, unknown> {
  const aspect = req.aspectRatio ?? "16:9";
  const seconds = Math.round(req.durationSec ?? 5);
  const first = req.refs?.find((r) => r.role === "first_frame" || r.role === "character");
  const last = req.refs?.find((r) => r.role === "last_frame");
  return {
    model,
    prompt: promptWithAvoid(req.prompt, req.negativePrompt) ?? "",
    aspect_ratio: aspect,
    size: aspect === "9:16" ? "720x1280" : aspect === "1:1" ? "720x720" : "1280x720",
    duration: seconds,
    seconds: String(seconds),
    ...(first ? { image: toDataUri(first.bytes, first.mimeType) } : {}),
    ...(last ? { last_image: toDataUri(last.bytes, last.mimeType) } : {}),
  };
}

const looksLikeVideo = (mime: string): boolean => mime.startsWith("video/") || mime === "application/octet-stream" || mime === "";

/**
 * Genel OpenAI uyumlu video (`t2v`, `i2v`) adaptörü: `POST /v1/videos/generations` (OmniRoute vb.).
 * Yanıt biçimi doğrulanmadığından (`verified: false`) hem anında dönen video (url/base64) hem sorgulamalı iş (`GET <uç>/<id>`)
 * tanınır. Tüm istekler (indirme dahil) SSRF korumalı `safeOpenAiNodeFetch` üzerinden geçer.
 */
export class OpenAiCompatVideoAdapter implements ProviderAdapter {
  readonly id: string;
  readonly verified = false;
  readonly billing: "free" | "paid" | "unknown";
  readonly local: boolean;
  readonly capabilities: readonly Capability[] = ["t2v", "i2v"];
  readonly limits: ProviderLimits = { maxRefs: 2, minDurationSec: 2, maxDurationSec: 10, aspectRatios: ["16:9", "9:16", "1:1"] };
  readonly qualityPrior: number;
  readonly price: PriceRule;

  constructor(
    readonly instance: OpenAiProviderConfig,
    readonly model: string,
    private readonly opts: OpenAiCompatOptions = {},
    private readonly poll: { intervalMs?: number; timeoutMs?: number } = {},
  ) {
    this.id = `openai:${instance.id}:${model}`;
    this.local = isLoopbackHostUrl(instance.baseUrl);
    this.qualityPrior = instance.qualityPrior ?? DEFAULT_OPENAI_QUALITY_PRIOR;
    if (instance.billing.kind === "paid") {
      this.billing = "paid";
      // Kullanıcının girdiği saniye fiyatı
      const usd = instance.billing.videoPerSec;
      this.price = usd === undefined ? { unit: "unknown" } : { unit: "per_second", usd: toDollars(usd) };
    } else {
      this.billing = instance.billing.kind;
      this.price = { unit: instance.billing.kind };
    }
  }

  async generate(req: GenerationRequest, ctx: GenerateContext): Promise<GenerationResult> {
    const networkOpts = buildNetworkOptions(ctx.fetch, this.opts, {
      timeoutMs: OPENAI_VIDEO_SUBMIT_TIMEOUT_MS,
      maxResponseBytes: OPENAI_VIDEO_MAX_RESPONSE_BYTES,
    });
    const apiKey = resolveInstanceKey(this.instance.id, this.opts);
    const endpoint = `${openAiBaseRoot(this.instance.baseUrl)}/v1/videos/generations`;
    const headers = openAiAuthHeaders(apiKey, { "Content-Type": "application/json" });

    const first = parseVideoReply(
      await openAiRequestJson<unknown>(
        endpoint,
        { method: "POST", headers, body: JSON.stringify(buildVideoPayload(this.model, req)), signal: ctx.signal },
        networkOpts,
      ),
    );
    if (first.error) throw new ContentRejectedError(msg("gw.openai.noVideo", { reason: first.error }));
    if (first.url || first.b64) return this.finish(first, ctx, networkOpts);

    const jobId = first.jobId;
    if (!jobId && !first.pollUrl) throw new ContentRejectedError(msg("gw.openai.noVideo", { reason: first.status ?? msg("gw.noReason") }));

    // İş gönderildi: sonrası hata verirse iş kimliğiyle birlikte raporlanır, içerik reddi olduğu gibi geçer.
    return afterSubmit(jobId, async () => {
      const pollUrl = first.pollUrl ?? `${endpoint}/${encodeURIComponent(jobId!)}`;
      const done = await pollUntil(
        async () => {
          const r = parseVideoReply(
            await openAiRequestJson<unknown>(pollUrl, { method: "GET", headers: openAiAuthHeaders(apiKey), signal: ctx.signal }, networkOpts),
          );
          if (r.error) throw new LocalizedError(msg("gw.openai.videoFailed", { reason: r.error }));
          if (r.url || r.b64) return r;
          if (r.status && DONE.has(r.status)) throw new ContentRejectedError(msg("gw.openai.noVideo", { reason: r.status }));
          return undefined;
        },
        {
          intervalMs: this.poll.intervalMs ?? OPENAI_VIDEO_POLL_INTERVAL_MS,
          timeoutMs: this.poll.timeoutMs ?? OPENAI_VIDEO_POLL_TIMEOUT_MS,
          signal: ctx.signal,
        },
      );
      return this.finish({ ...done, jobId }, ctx, networkOpts);
    });
  }

  private async finish(
    reply: VideoReply,
    ctx: GenerateContext,
    networkOpts: ReturnType<typeof buildNetworkOptions>,
  ): Promise<GenerationResult> {
    if (reply.b64) {
      const bytes = fromBase64(reply.b64);
      if (bytes.byteLength === 0) throw new ContentRejectedError(msg("gw.openai.noVideo", { reason: msg("gw.noReason") }));
      return { files: [{ bytes, mimeType: reply.mimeType ?? "video/mp4" }], providerMeta: { requestId: reply.jobId } };
    }
    const res = await openAiRequest(reply.url!, { method: "GET", signal: ctx.signal }, networkOpts);
    const rawMime = res.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
    if (!looksLikeVideo(rawMime)) throw new LocalizedError(msg("gw.openai.badVideo", { mimeType: rawMime.slice(0, 40) }));
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength === 0) throw new ContentRejectedError(msg("gw.openai.noVideo", { reason: msg("gw.noReason") }));
    return { files: [{ bytes, mimeType: rawMime.startsWith("video/") ? rawMime : "video/mp4" }], providerMeta: { requestId: reply.jobId } };
  }
}

function isLoopbackHostUrl(baseUrl: string): boolean {
  try {
    return isLoopbackHost(new URL(baseUrl).hostname);
  } catch {
    return false;
  }
}
