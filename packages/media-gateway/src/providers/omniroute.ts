import { msg, type Capability } from "@ys/core";
import { requestBytes, requestJson } from "../http.ts";
import {
  buildOpenAiImagePayload,
  extractOpenAiImageFiles,
  OPENAI_IMAGE_SIZES,
  openAiBaseRoot,
  type OpenAiImagesResponse,
} from "./openai-compat.ts";
import {
  ContentRejectedError,
  promptWithAvoid,
  type GenerateContext,
  type GenerationRequest,
  type GenerationResult,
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

/** `/v1` ekini ve sondaki eğik çizgileri atar; adres her iki biçimde de verilebilir. */
export function omniRouteRoot(baseUrl: string): string {
  return openAiBaseRoot(baseUrl);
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
    const res = await requestJson<OpenAiImagesResponse>(ctx.fetch, `${omniRouteRoot(this.cfg.baseUrl)}/v1/images/generations`, {
      method: "POST",
      headers,
      body: JSON.stringify(buildOpenAiImagePayload(this.cfg.model, req)),
      signal: ctx.signal,
      timeoutMs: 300_000,
    });
    const files = await extractOpenAiImageFiles(
      res,
      async (url) => {
        const got = await requestBytes(ctx.fetch, url, { signal: ctx.signal });
        return { bytes: got.bytes, mimeType: got.mimeType };
      },
      (reason) => new ContentRejectedError(msg("gw.omniroute.noImage", { reason: reason ?? msg("gw.noReason") })),
    );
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
    form.set("size", OPENAI_IMAGE_SIZES[req.aspectRatio ?? "16:9"]);
    for (const ref of req.refs) form.append("image[]", new Blob([Buffer.from(ref.bytes)], { type: ref.mimeType }), "reference");
    const headers: Record<string, string> = {};
    if (this.cfg.apiKey) headers.Authorization = `Bearer ${this.cfg.apiKey}`;
    const res = await requestJson<OpenAiImagesResponse>(ctx.fetch, `${omniRouteRoot(this.cfg.baseUrl)}/v1/images/edits`, {
      method: "POST", headers, body: form, signal: ctx.signal, timeoutMs: 300_000,
    });
    const files = await extractOpenAiImageFiles(
      res,
      async (url) => {
        const got = await requestBytes(ctx.fetch, url, { signal: ctx.signal });
        return { bytes: got.bytes, mimeType: got.mimeType };
      },
      (reason) => new ContentRejectedError(msg("gw.omniroute.noImage", { reason: reason ?? msg("gw.noReason") })),
    );
    return { files };
  }
}
