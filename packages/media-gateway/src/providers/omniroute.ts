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
const SIZES: Record<NonNullable<GenerationRequest["sizePreset"]>, Record<AspectRatio, string>> = {
  small: { "16:9": "896x512", "9:16": "512x896", "1:1": "512x512" },
  medium: { "16:9": "1792x1024", "9:16": "1024x1792", "1:1": "1024x1024" },
  large: { "16:9": "2688x1536", "9:16": "1536x2688", "1:1": "2048x2048" },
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
        size: SIZES[req.sizePreset ?? "medium"][req.aspectRatio ?? "16:9"],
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
