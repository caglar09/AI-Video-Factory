import { msg, type Capability } from "@ys/core";
import { fromBase64, requestBytes, requestJson } from "../http.ts";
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

export interface OmniRouteImageConfig {
  /** OmniRoute kök adresi, örn. http://localhost:20128 (sonunda /v1 olabilir). */
  baseUrl: string;
  model: string;
  /** OmniRoute'ta anahtar zorunlu değilse boş bırakılır. */
  apiKey?: string;
  qualityPrior?: number;
}

/** OpenAI görsel API'sinin boyut değerleri; en-boy oranı en yakın boyuta eşlenir. */
const SIZES: Record<AspectRatio, string> = {
  "16:9": "1792x1024",
  "9:16": "1024x1792",
  "1:1": "1024x1024",
};

interface ImagesResponse {
  data?: { b64_json?: string; url?: string }[];
  error?: { message?: string } | string;
}

/** `/v1` ekini ve sondaki eğik çizgileri atar; adres her iki biçimde de verilebilir. */
export function omniRouteRoot(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, "").replace(/\/v1$/, "");
}

/**
 * Yerel OmniRoute (OpenAI uyumlu yönlendirici) üzerinden görsel üretimi: POST /v1/images/generations.
 * Ücret abonelik/kota tarafında (Antigravity, Codex vb.) olduğundan fiyat ücretsiz sayılır; yalnız metinden görsel.
 */
export class OmniRouteImageAdapter implements ProviderAdapter {
  readonly local = false;
  readonly capabilities: readonly Capability[] = ["t2i"];
  readonly limits: ProviderLimits = { aspectRatios: ["16:9", "9:16", "1:1"] };
  readonly id: string;
  readonly qualityPrior: number;
  // OmniRoute ücreti/aboneliği yönlendiricinin dışında karşılanır; bu gider kullanıcı USD tavanına yazılmaz.
  readonly price: PriceRule = { unit: "free" };

  constructor(private readonly cfg: OmniRouteImageConfig) {
    this.id = `omniroute:${cfg.model}`;
    this.qualityPrior = cfg.qualityPrior ?? 0.85;
  }

  async generate(req: GenerationRequest, ctx: GenerateContext): Promise<GenerationResult> {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (this.cfg.apiKey) headers.Authorization = `Bearer ${this.cfg.apiKey}`;
    const res = await requestJson<ImagesResponse>(ctx.fetch, `${omniRouteRoot(this.cfg.baseUrl)}/v1/images/generations`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: this.cfg.model,
        prompt: promptWithAvoid(req.prompt, req.negativePrompt) ?? "",
        n: 1,
        size: SIZES[req.aspectRatio ?? "16:9"],
        response_format: "b64_json",
      }),
      signal: ctx.signal,
      timeoutMs: 300_000,
    });
    const items = res.data ?? [];
    const files: OutputFile[] = [];
    for (const item of items) {
      if (item.b64_json) files.push({ bytes: fromBase64(item.b64_json), mimeType: "image/png" });
      else if (item.url) {
        const got = await requestBytes(ctx.fetch, item.url, { signal: ctx.signal });
        files.push({ bytes: got.bytes, mimeType: got.mimeType });
      }
    }
    if (files.length === 0) {
      const err = typeof res.error === "string" ? res.error : res.error?.message;
      throw new ContentRejectedError(msg("gw.omniroute.noImage", { reason: err ?? msg("gw.noReason") }));
    }
    return { files };
  }
}

/** OmniRoute i2i sözleşmesi mock'la sınandı; endpoint ve multipart alanları doğrulanana dek kapalıdır. */
export class OmniRouteI2IAdapter implements ProviderAdapter {
  readonly local = false;
  readonly capabilities: readonly Capability[] = ["i2i_multiref"];
  readonly limits: ProviderLimits = { maxRefs: 3, aspectRatios: ["16:9", "9:16", "1:1"] };
  readonly id: string;
  readonly qualityPrior: number;
  // Ücretsiz/abonelikli OmniRoute i2i kullanıcı USD tavanına dahil edilmez.
  readonly price: PriceRule = { unit: "free" };
  readonly verified = false;

  constructor(private readonly cfg: OmniRouteImageConfig) {
    this.id = `omniroute-i2i:${cfg.model}`;
    this.qualityPrior = cfg.qualityPrior ?? 0.85;
  }

  async generate(req: GenerationRequest, ctx: GenerateContext): Promise<GenerationResult> {
    if (!req.refs?.length) throw new ContentRejectedError(msg("gw.omniroute.noImage", { reason: msg("gw.noReason") }));
    const form = new FormData();
    form.set("model", this.cfg.model);
    form.set("prompt", promptWithAvoid(req.prompt, req.negativePrompt) ?? "");
    form.set("size", SIZES[req.aspectRatio ?? "16:9"]);
    for (const ref of req.refs) form.append("image[]", new Blob([Buffer.from(ref.bytes)], { type: ref.mimeType }), "reference");
    const headers: Record<string, string> = {};
    if (this.cfg.apiKey) headers.Authorization = `Bearer ${this.cfg.apiKey}`;
    const res = await requestJson<ImagesResponse>(ctx.fetch, `${omniRouteRoot(this.cfg.baseUrl)}/v1/images/edits`, {
      method: "POST", headers, body: form, signal: ctx.signal, timeoutMs: 300_000,
    });
    const files: OutputFile[] = [];
    for (const item of res.data ?? []) {
      if (item.b64_json) files.push({ bytes: fromBase64(item.b64_json), mimeType: "image/png" });
      else if (item.url) {
        const got = await requestBytes(ctx.fetch, item.url, { signal: ctx.signal });
        files.push({ bytes: got.bytes, mimeType: got.mimeType });
      }
    }
    if (!files.length) {
      const reason = typeof res.error === "string" ? res.error : res.error?.message;
      throw new ContentRejectedError(msg("gw.omniroute.noImage", { reason: reason ?? msg("gw.noReason") }));
    }
    return { files };
  }
}
