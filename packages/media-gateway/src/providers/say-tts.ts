import { execFile, spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { errorText, LocalizedError, msg, type Capability } from "@ys/core";
import type { GenerateContext, GenerationRequest, GenerationResult, PriceRule, PriceSource, ProviderAdapter, ProviderLimits } from "../types.ts";

/** Desteklenen bölüm dilleri için varsayılan macOS `say` sesleri. */
export const SAY_VOICES: Record<string, string> = {
  en: "Samantha",
  tr: "Yelda",
};

/** `say -r` hız sınırları (kelime/dakika). */
export const SAY_RATE_MIN = 80;
export const SAY_RATE_MAX = 400;

const TIMEOUT_MS = 120_000;
const MAX_STDERR_BYTES = 16 * 1024;
/** Ses adı tireyle başlamaz, kabuk/yol karakteri taşımaz. */
const VOICE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 ()_.-]{0,63}$/;

export interface SayTtsOptions {
  /** `YS_SAY_VOICE` ile gelen ses adı geçersiz kılması. */
  voice?: string;
  /** `YS_SAY_RATE` ile gelen konuşma hızı (kelime/dk). */
  rate?: string;
  /** Testler için platform geçersiz kılması; varsayılan `process.platform`. */
  platform?: NodeJS.Platform;
}

/** Ses adını güvenli desenle doğrular. */
export function validateSayVoice(raw: string): string {
  const voice = raw.trim();
  if (!VOICE_PATTERN.test(voice)) throw new LocalizedError(msg("gw.say.badVoice", { voice: raw }));
  return voice;
}

/** Bölüm diline veya `YS_SAY_VOICE` ayarına göre kullanılacak sesi seçer. */
export function selectSayVoice(language?: string, override?: string): string {
  if (override?.trim()) return validateSayVoice(override);
  const lang = language?.split("-")[0]?.toLowerCase() ?? "en";
  return SAY_VOICES[lang] ?? "Samantha";
}

/** `YS_SAY_RATE` değerini ayrıştırır ve sınırlar içinde doğrular. */
export function parseSayRate(raw?: string): number | undefined {
  if (!raw?.trim()) return undefined;
  const n = Number(raw.trim());
  if (!Number.isFinite(n) || n < SAY_RATE_MIN || n > SAY_RATE_MAX) {
    throw new LocalizedError(msg("gw.say.badRate", { rate: raw, min: SAY_RATE_MIN, max: SAY_RATE_MAX }));
  }
  return Math.round(n);
}

/** macOS `say` komutunu kabuk açmadan (`shell: false`) çalıştırır. */
async function spawnSay(args: string[], voice: string, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) throw new LocalizedError(msg("gw.say.aborted"));
  await new Promise<void>((resolve, reject) => {
    const child = spawn("say", args, { shell: false, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let stderr = "";
    let settled = false;

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      child.kill("SIGKILL");
      reject(err);
    };

    const onAbort = () => fail(new LocalizedError(msg("gw.say.aborted")));
    const timer = setTimeout(() => fail(new LocalizedError(msg("gw.say.timeout"))), TIMEOUT_MS);
    signal?.addEventListener("abort", onAbort, { once: true });

    child.stderr?.setEncoding("utf8").on("data", (chunk: string) => {
      if (Buffer.byteLength(stderr) + Buffer.byteLength(chunk) <= MAX_STDERR_BYTES) stderr += chunk;
    });

    child.once("error", (err: NodeJS.ErrnoException) => {
      if (err.code === "ENOENT") fail(new LocalizedError(msg("gw.say.notFound")));
      else fail(new LocalizedError(msg("gw.say.failed", { detail: err.message })));
    });

    child.once("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      if (code === 0) {
        resolve();
        return;
      }
      if (/voice .* not found/i.test(stderr)) {
        reject(new LocalizedError(msg("gw.say.unknownVoice", { voice })));
        return;
      }
      reject(new LocalizedError(msg("gw.say.failed", { detail: stderr.trim() || `exit ${code}` })));
    });
  });
}

/**
 * macOS yerleşik `say` komutuyla yerel, ücretsiz TTS sağlayıcısı (`local:say`, `YS_TTS_LOCAL=say` ile isteğe bağlı açılır).
 * Kelime zamanlaması üretmez; seslendirme aşaması sessizlik tespiti + `alignWords` ile hizalar.
 * Açık olduğunda $0 fiyatı nedeniyle `ultra`/`economy`/`standard` seviyelerinde Gemini TTS'in önüne geçer (`premium`
 * seviyesinde `TIER_MIN_QUALITY` tarafından elenir); ElevenLabs ise aşama önce `tts_timestamps` istediği için kazanmaya
 * devam eder.
 */
export class SayTtsAdapter implements ProviderAdapter {
  readonly id = "local:say";
  readonly local = true;
  readonly capabilities: readonly Capability[] = ["tts"];
  readonly limits: ProviderLimits = {};
  readonly qualityPrior = 0.6;
  readonly price: PriceRule = { unit: "free" };
  readonly verified = false;
  readonly priceSource: PriceSource = {
    url: "https://support.apple.com/guide/mac-help/mh35733/mac",
    checked: "2026-12-04",
    note: msg("price.note.localSay"),
  };

  /** YS_SAY_VOICE / YS_SAY_RATE değişince eski sesli çıktı önbellekten gelmesin; ikisi de yoksa yalın kimlik kalır. */
  readonly cacheSalt: string | undefined;

  constructor(private readonly opts: SayTtsOptions = {}) {
    this.cacheSalt = opts.voice || opts.rate ? `v=${opts.voice ?? ""};r=${opts.rate ?? ""}` : undefined;
  }

  async generate(req: GenerationRequest, ctx: GenerateContext): Promise<GenerationResult> {
    const platform = this.opts.platform ?? process.platform;
    if (platform !== "darwin") throw new LocalizedError(msg("gw.say.nonDarwin", { platform }));
    if (!req.text?.trim()) throw new LocalizedError(msg("gw.say.missingText"));

    const voice = selectSayVoice(req.language, (req.voicePinned && req.voiceId) || this.opts.voice);
    const rate = parseSayRate(this.opts.rate);
    const dir = await mkdtemp(join(tmpdir(), "ys-say-"));

    try {
      const textPath = join(dir, "input.txt");
      const aiffPath = join(dir, "speech.aiff");
      const wavPath = join(dir, "speech.wav");
      // Metin tireyle başlayabileceği için komut argümanı yerine geçici dosyadan (`-f`) verilir.
      await writeFile(textPath, req.text, "utf8");
      const args = ["-f", textPath, "-v", voice, ...(rate !== undefined ? ["-r", String(rate)] : []), "-o", aiffPath];
      await spawnSay(args, voice, ctx.signal);

      try {
        await promisify(execFile)(
          "ffmpeg",
          ["-y", "-v", "error", "-i", aiffPath, "-ar", "44100", "-ac", "1", "-c:a", "pcm_s16le", wavPath],
          { signal: ctx.signal, windowsHide: true },
        );
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOENT") throw new LocalizedError(msg("gw.say.ffmpegMissing"));
        throw new LocalizedError(msg("gw.say.ffmpegFailed", { detail: errorText(err) }));
      }

      const bytes = new Uint8Array(await readFile(wavPath));
      return { files: [{ bytes, mimeType: "audio/wav" }] };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
}
