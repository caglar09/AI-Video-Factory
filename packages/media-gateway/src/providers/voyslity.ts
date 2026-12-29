import { errorText, LocalizedError, msg, type Capability, type Msg } from "@ys/core";
import { fromBase64, pollUntil, PollTimeoutError, retryAfterMs, sleep } from "../http.ts";
import {
  afterSubmit,
  ContentRejectedError,
  SubmittedJobError,
  type GenerateContext,
  type GenerationRequest,
  type GenerationResult,
  type PriceRule,
  type PriceSource,
  type ProviderAdapter,
  type ProviderLimits,
} from "../types.ts";

/*
 * VoysLity: ElevenLabs'i Türkiye'de satan bir servis; yalnız seslendirme (TTS) kullanılır.
 * verified: false — uç ve alan adları belgelerden (https://voyslity.com/docs.php, v1.7, 29 Ara 2026), gerçek çağrıyla
 * doğrulanmadı. Kullanım koşulları kişi başına tek hesaba izin verir: tek anahtar vardır, anahtar listesi ya da hesap
 * değiştirme yoktur.
 *
 * Kredi 202 ile alınır, hata sonucu iade edilir. Bu yüzden istek yalnız "işlenmedi" denen durumda (429) yeniden
 * gönderilir; yanıtı belirsiz bir gönderim ve kabul edilmiş bir iş asla tekrar gönderilmez. Yanıt gövdesi (anlatım
 * metnini geri yazabilir) hiçbir hata iletisine, kayda ya da depoya girmez: yalnız durum kodu ve bizim kısa nedenimiz.
 */
export const VOYSLITY_ENDPOINT = "https://api.voyslity.com/api.php";

export const VOYSLITY_MODELS = [
  "eleven_v4",
  "eleven_v4_turbo",
  "eleven_v3",
  "eleven_multilingual_v2",
  "eleven_turbo_v2_5",
  "eleven_flash_v2_5",
] as const;
export type VoysLityModel = (typeof VOYSLITY_MODELS)[number];

/** Doğrudan ElevenLabs'in (0.9) altında: aynı modeller, araya giren bir satıcı ve kelime zamanı yok. */
const QUALITY: Record<VoysLityModel, number> = {
  eleven_v4: 0.89,
  eleven_v3: 0.88,
  eleven_multilingual_v2: 0.86,
  eleven_v4_turbo: 0.85,
  eleven_turbo_v2_5: 0.8,
  eleven_flash_v2_5: 0.78,
};

/*
 * Fiyat: https://voyslity.com/ (29 Ara 2026), en küçük paket 490 TL = 141.000 kredi; bütün modellerde 1 karakter =
 * 1 kredi. ~51,66 TL/USD kuruyla 1.000 karakter ≈ $0.067. Büyük paket alan kendi fiyatını ayarlardan yazar.
 */
export const VOYSLITY_USD_PER_1K_CHARS = 0.068;

const SOURCE: PriceSource = { url: "https://voyslity.com/", checked: "2026-12-29", note: msg("price.note.voyslity") };

/** Ayardaki paket fiyatı; boş, bozuk ya da sıfırsa varsayılan (0 fiyat harcama onayını atlatırdı). */
export function voyslityUsdPer1k(value: string | undefined): number {
  const usd = Number(value?.trim().replace(",", "."));
  return Number.isFinite(usd) && usd > 0 ? usd : VOYSLITY_USD_PER_1K_CHARS;
}

export const VOYSLITY_MAX_CHARS = 5000;
export const voyslityVoicesUrl = `${VOYSLITY_ENDPOINT}?action=voices&language=tr&page_size=1`;

export interface VoysLityTiming {
  /** Durum sorgusu aralığı (belge: 3-5 sn) ve toplam bekleme. */
  intervalMs?: number;
  timeoutMs?: number;
  /** Retry-After'sız 429 (5 paralel iş dolu) için ilk bekleme; her denemede artar, 15 sn'de kalır. */
  busyMs?: number;
  /** Retry-After'sız 429 dahil en çok gönderim denemesi. */
  attempts?: number;
  /** Tek HTTP isteğinin süre sınırı. */
  requestMs?: number;
}

const POLL_INTERVAL_MS = 4_000;
/** İş 600 sn'de "late" olur; bekleme onu görecek kadar uzundur. */
const POLL_TIMEOUT_MS = 12 * 60_000;
const BUSY_MS = 6_000;
const BUSY_MAX_MS = 15_000;
const ATTEMPTS = 30;
const REQUEST_TIMEOUT_MS = 120_000;
const JOB_ID = /^[A-Za-z0-9_-]{1,80}$/;

export type VoysLityReason = "key" | "licence" | "request" | "busy" | "capacity" | "server" | "notFound" | "network" | "timeout" | "answer" | "late" | "running" | "empty" | "content" | "voice" | "failed";

const reasonText = (reason: VoysLityReason): Msg => msg(`gw.voyslity.reason.${reason}`);

/** Servisin gövdesi olmadan hata: durum kodu (ya da bağlantı kodu) ve bizim nedenimiz. */
export class VoysLityError extends LocalizedError {
  readonly status?: number;
  readonly code?: string;
  constructor(readonly reason: VoysLityReason, detail: { status?: number; code?: string } = {}) {
    super(detail.status === undefined ? msg("gw.voyslity.error", { reason: reasonText(reason) }) : msg("gw.voyslity.http", { status: detail.status, reason: reasonText(reason) }));
    this.status = detail.status;
    this.code = detail.code;
  }
}

export const voyslityStatusReason = (status: number): VoysLityReason =>
  status === 401 ? "key" : status === 403 ? "licence" : status === 404 ? "notFound" : status === 429 ? "busy" : status === 503 ? "capacity" : status >= 500 ? "server" : "request";

/**
 * Servisin "status: error" iletisi yalnız türünü ayırmak için okunur; kendisi dışarı verilmez. Kredi iade edilmiştir.
 */
function rejected(message: unknown, status: number): LocalizedError {
  const text = typeof message === "string" ? message : "";
  // İleti "İşleminiz tamamlanamadı ... (Hata: <neden>)" biçimindedir; yalnız nedene bakılır.
  const why = /\(Hata:(.*)\)/s.exec(text)?.[1] ?? text;
  if (/politika|kurallar|küfür|şiddet/i.test(why)) return new ContentRejectedError(msg("gw.voyslity.error", { reason: reasonText("content") }));
  const reason: VoysLityReason = /yoğun/i.test(why) ? "busy" : /voice|ses\s*id|model/i.test(why) ? "voice" : "failed";
  return new VoysLityError(reason, status === 200 ? {} : { status });
}

interface Reply {
  status: number;
  retryAfter: string | null;
  body: { status?: unknown; job_id?: unknown; late?: unknown; message?: unknown; data?: { audio_base64?: unknown; remaining_credits?: unknown } };
}

type Outcome = { audio: Uint8Array } | { failed: LocalizedError } | { missing: VoysLityError };

export class VoysLityTtsAdapter implements ProviderAdapter {
  readonly local = false;
  readonly verified = false;
  readonly capabilities: readonly Capability[] = ["tts"];
  readonly limits: ProviderLimits = { requiresVoiceId: true };
  readonly id: string;
  readonly qualityPrior: number;
  readonly price: PriceRule;
  readonly priceSource = SOURCE;

  constructor(
    private readonly apiKey: string,
    readonly model: VoysLityModel,
    usdPer1k = VOYSLITY_USD_PER_1K_CHARS,
    private readonly timing: VoysLityTiming = {},
  ) {
    this.id = `voyslity:${model}`;
    this.qualityPrior = QUALITY[model];
    this.price = { unit: "per_1k_chars", usd: usdPer1k };
  }

  async generate(req: GenerationRequest, ctx: GenerateContext): Promise<GenerationResult> {
    if (!req.voiceId || !req.text?.trim()) throw new LocalizedError(msg("gw.voyslity.missing"));
    if (req.text.length > VOYSLITY_MAX_CHARS) {
      throw new LocalizedError(msg("gw.voyslity.tooLong", { max: VOYSLITY_MAX_CHARS, chars: req.text.length }));
    }
    const jobId = await this.submit(
      JSON.stringify({
        text: req.text,
        voice_id: req.voiceId,
        model_id: this.model,
        ...(req.language ? { language_code: req.language.split("-")[0] } : {}),
        async: true,
      }),
      ctx,
    );
    ctx.onProgress?.(`iş kabul edildi: ${jobId}`);
    // Kredi alındı: açık "status: error" (iade) dışındaki her sonuçsuzluk iş kimliğiyle bildirilir.
    const outcome = await afterSubmit(jobId, async () => {
      const done = await this.wait(jobId, ctx);
      if ("missing" in done) throw done.missing;
      return done;
    });
    if ("failed" in outcome) throw outcome.failed;
    return this.result(jobId, outcome.audio);
  }

  /**
   * Daha önce kabul edilmiş işin sonucu (yeni ücretli istek yok). undefined: servis "hata" (iade) ya da "iş yok" dedi,
   * yeni istek gönderilebilir. Sürüyorsa ya da sorulamıyorsa hata fırlatır.
   */
  async resume(jobId: string, ctx: GenerateContext): Promise<GenerationResult | undefined> {
    const done = await this.wait(jobId, ctx);
    return "audio" in done ? this.result(jobId, done.audio) : undefined;
  }

  private result(jobId: string, audio: Uint8Array): GenerationResult {
    return { files: [{ bytes: audio, mimeType: "audio/mpeg" }], providerMeta: { requestId: jobId } };
  }

  /** Tek HTTP isteği. Ağ hatasının kendi metni alınmaz; bozuk gövde boş nesne sayılır. */
  private async send(url: string, init: RequestInit, ctx: GenerateContext): Promise<Reply> {
    const timeout = AbortSignal.timeout(this.timing.requestMs ?? REQUEST_TIMEOUT_MS);
    try {
      const res = await ctx.fetch(url, {
        ...init,
        redirect: "error",
        headers: { ...init.headers, Authorization: `Bearer ${this.apiKey}` },
        signal: ctx.signal ? AbortSignal.any([ctx.signal, timeout]) : timeout,
      });
      const text = await res.text();
      let body: unknown;
      try {
        body = JSON.parse(text);
      } catch {
        body = undefined;
      }
      return { status: res.status, retryAfter: res.headers.get("retry-after"), body: typeof body === "object" && body !== null ? body : {} };
    } catch (e) {
      if (timeout.aborted) throw new VoysLityError("timeout", { code: "ETIMEDOUT" });
      const source = e as { code?: unknown; cause?: { code?: unknown } } | null | undefined;
      const code = source?.cause?.code ?? source?.code;
      throw new VoysLityError("network", typeof code === "string" && /^[A-Z0-9_]{1,40}$/.test(code) ? { code } : {});
    }
  }

  /** İşi başlatır ve kimliğini döndürür. Yanıtı belirsiz gönderim SubmittedJobError'dır ve tekrarlanmaz. */
  private async submit(payload: string, ctx: GenerateContext): Promise<string> {
    const attempts = this.timing.attempts ?? ATTEMPTS;
    for (let attempt = 1; ; attempt++) {
      ctx.signal?.throwIfAborted();
      let reply: Reply;
      try {
        reply = await this.send(VOYSLITY_ENDPOINT, { method: "POST", headers: { "Content-Type": "application/json" }, body: payload }, ctx);
      } catch (e) {
        // İstek sunucuya ulaşmış olabilir (zaman aşımı, kopan bağlantı, durdurma).
        throw new SubmittedJobError(msg("gw.voyslity.unclear", { error: errorText(e) }), undefined, e);
      }
      const { status, body } = reply;
      if (status >= 200 && status < 300) {
        if (body.status === "error") throw rejected(body.message, status);
        if (typeof body.job_id === "string" && JOB_ID.test(body.job_id)) return body.job_id;
      } else if (status === 429) {
        if (attempt >= attempts) throw new VoysLityError("busy", { status });
        // 429'da kredi alınmaz. Retry-After dakika sınırıdır; başlık yoksa 5 paralel iş şeridi doludur. Reddedilen
        // istek de dakika sınırına sayıldığı için bekleme uzayarak artar.
        const busy = Math.min(BUSY_MAX_MS, (this.timing.busyMs ?? BUSY_MS) * (1 + (attempt - 1) / 2));
        await sleep(retryAfterMs(reply.retryAfter) ?? busy, ctx.signal);
        continue;
      } else if (status === 503 || (status >= 400 && status < 500 && status !== 408)) {
        // Açık ret: iş başlamadı (503'te kredi iade edilir).
        throw new VoysLityError(voyslityStatusReason(status), { status });
      }
      const unclear = new VoysLityError(status >= 200 && status < 300 ? "answer" : "server", { status });
      throw new SubmittedJobError(msg("gw.voyslity.unclear", { error: errorText(unclear) }), undefined, unclear);
    }
  }

  /** İş bitene kadar sorar. Geçici hatalarda beklemeyi sürdürür; sonuç alınamayacaksa hata fırlatır. */
  private async wait(jobId: string, ctx: GenerateContext): Promise<Outcome> {
    let last: VoysLityError | undefined;
    try {
      return await pollUntil<Outcome>(
        async () => {
          ctx.signal?.throwIfAborted();
          let reply: Reply;
          try {
            reply = await this.send(`${VOYSLITY_ENDPOINT}?action=status&job_id=${encodeURIComponent(jobId)}`, { method: "GET" }, ctx);
          } catch (e) {
            ctx.signal?.throwIfAborted();
            last = e as VoysLityError;
            return undefined;
          }
          const { status, body } = reply;
          if (status === 404) return { missing: new VoysLityError("notFound", { status }) };
          if (status === 401 || status === 403) throw new VoysLityError(voyslityStatusReason(status), { status });
          // Üretim hatası durum sorgusunda 200 ya da 400 ile gelir; 5xx gövdesindeki "error" işin sonucu değildir.
          if (body.status === "error" && (status === 200 || status === 400)) return { failed: rejected(body.message, status) };
          if (status !== 200) {
            last = new VoysLityError(voyslityStatusReason(status), { status });
            return undefined;
          }
          if (body.status === "success") {
            const audio = typeof body.data?.audio_base64 === "string" ? fromBase64(body.data.audio_base64) : undefined;
            if (!audio?.byteLength) throw new VoysLityError("empty");
            const left = body.data?.remaining_credits;
            if (typeof left === "number") ctx.onProgress?.(`kalan kredi: ${left}`);
            return { audio };
          }
          if (body.late === true) throw new VoysLityError("late");
          last = undefined;
          return undefined;
        },
        { intervalMs: this.timing.intervalMs ?? POLL_INTERVAL_MS, timeoutMs: this.timing.timeoutMs ?? POLL_TIMEOUT_MS, signal: ctx.signal },
      );
    } catch (e) {
      // Süre doldu: son sorgular hata verdiyse neden odur, yoksa iş hâlâ sürüyordur.
      if (e instanceof PollTimeoutError) throw last ?? new VoysLityError("running", { code: "ETIMEDOUT" });
      throw e;
    }
  }
}
