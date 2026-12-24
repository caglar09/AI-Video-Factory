import { z } from "zod";
import { LocalizedError, msg, type Msg } from "./messages/index.ts";
import type { Micros } from "./money.ts";

/** OpenAI uyumlu sağlayıcı örnek kimliği (slug): küçük harf, rakam ve tire, en fazla 32 karakter. */
export const OPENAI_INSTANCE_ID_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;
/** Model kimliği (ör. gpt-4o, meta-llama/llama-3.3-70b-instruct:free, fal-ai/flux). */
export const OPENAI_MODEL_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._/:@-]{0,119}$/;
/** TTS ses kimliği. */
export const OPENAI_VOICE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
/** Yerel `secrets.json` ve ortam değişkenlerinde kullanılan dinamik gizli anahtar ön eki. */
export const OPENAI_SECRET_PREFIX = "OPENAI_COMPAT_KEY__";
/** Dinamik OpenAI gizli anahtar adı doğrulaması (`OPENAI_COMPAT_KEY__<INSTANCE_ID>`). */
export const OPENAI_SECRET_KEY_RE = /^OPENAI_COMPAT_KEY__[A-Z0-9][A-Z0-9_]{0,31}$/;

export const DEFAULT_OPENAI_QUALITY_PRIOR = 0.8;
export const MAX_OPENAI_PROVIDERS = 20;
export const DEFAULT_OPENAI_REQUEST_TIMEOUT_MS = 60_000;
export const DEFAULT_OPENAI_MAX_RESPONSE_BYTES = 16 * 1024 * 1024;

/** Ek sunucu yapılandırması olmadan HTTPS üzerinden izin verilen yerleşik uzak OpenAI uyumlu sunucular. */
export const BUILTIN_ALLOWED_REMOTE_HOSTS = [
  "api.openai.com",
  "openrouter.ai",
  "api.groq.com",
  "api.together.xyz",
] as const;

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export interface OpenAiProviderCapabilities {
  chat?: boolean;
  t2i?: boolean;
  /** Referans görselle üretim: `POST /v1/images/edits`; `t2i` modelini kullanır (t2i açık olmalı). */
  i2i?: boolean;
  /** `i2i` için bir istekte en çok kaç referans görsel gönderilir (1-10, verilmezse 3); sağlayıcı katmanına göre değişir. */
  i2iMaxRefs?: number;
  tts?: boolean;
  /** Metinden/görselden video: `POST /v1/videos/generations` (OmniRoute ve uyumlu yönlendiriciler). */
  video?: boolean;
}

export interface OpenAiProviderModels {
  chat?: string[];
  t2i?: string;
  /** Birincil `t2i` modeline ek görsel modelleri (her biri katalogda ayrı model; aynı fiyat uygulanır). */
  t2iMore?: string[];
  tts?: string;
  ttsMore?: string[];
  ttsVoice?: string;
  video?: string;
  videoMore?: string[];
}

export type OpenAiProviderBilling =
  | { kind: "free" }
  /** Servis fiyat bildirmiyor: tutar uydurulmaz, onay ve tavan uygulanamaz (plan §7.10). */
  | { kind: "unknown" }
  | {
      kind: "paid";
      chatInputPer1M?: Micros;
      chatOutputPer1M?: Micros;
      t2iPerImage?: Micros;
      ttsPer1kChars?: Micros;
      videoPerSec?: Micros;
    };

export interface OpenAiProviderConfig {
  id: string;
  label: string;
  baseUrl: string;
  enabled: boolean;
  capabilities: OpenAiProviderCapabilities;
  models: OpenAiProviderModels;
  billing: OpenAiProviderBilling;
  qualityPrior: number;
}

export interface OpenAiProviderWarning {
  id?: string;
  reason: Msg;
}

export interface OpenAiUrlValidationOptions {
  /** `YS_ALLOW_REMOTE_URLS=1` karşılığı: uzak HTTP ve özel ağ adreslerine izin verir. */
  allowRemoteUrls?: boolean;
  /** Sunucu başlangıç ortamından (`YS_ALLOWED_REMOTE_HOSTS`) gelen ek izinli uzak alan adları. */
  allowedRemoteHosts?: readonly string[];
}

export interface OpenAiUrlCheckOptions extends OpenAiUrlValidationOptions {
  /** DNS çözümlemesi (testler için enjekte edilebilir). */
  resolveHost?: (hostname: string) => Promise<string[]>;
}

export interface OpenAiSafeFetchOptions extends OpenAiUrlCheckOptions {
  /** İstek fonksiyonu (testler için sahte `fetch` enjekte edilebilir). */
  fetchFn?: typeof fetch;
  /** İstek zaman aşımı (ms). Varsayılan `DEFAULT_OPENAI_REQUEST_TIMEOUT_MS`. */
  timeoutMs?: number;
  /** Yanıt gövdesi azami bayt sınırı. Varsayılan `DEFAULT_OPENAI_MAX_RESPONSE_BYTES`. */
  maxResponseBytes?: number;
}

export type OpenAiUrlErrorReason =
  | "openaiInvalidUrl"
  | "openaiRemoteHttpsRequired"
  | "openaiRemotePortNotAllowed"
  | "openaiRemoteHostNotAllowed"
  | "openaiBlockedIp"
  | "openaiDnsFailed";

/** Bir örnek kimliğini `.data/secrets.json` ve ortam değişkeni anahtarına dönüştürür. */
export function openaiSecretKey(instanceId: string): string {
  const trimmed = instanceId.trim();
  if (!OPENAI_INSTANCE_ID_RE.test(trimmed)) {
    throw new LocalizedError(msg("api.config.openaiInvalidId", { id: trimmed || "(empty)" }));
  }
  return `${OPENAI_SECRET_PREFIX}${trimmed.toUpperCase().replaceAll("-", "_")}`;
}

/** Anahtar adının geçerli bir dinamik OpenAI uyumlu gizli anahtarı olup olmadığını denetler. */
export function isOpenAiSecretKey(key: string): boolean {
  return OPENAI_SECRET_KEY_RE.test(key);
}

/** Dinamik gizli anahtar adından örnek kimliğini çözer; geçersizse `undefined` döner. */
export function openaiInstanceIdFromSecretKey(key: string): string | undefined {
  if (!isOpenAiSecretKey(key)) return undefined;
  return key.slice(OPENAI_SECRET_PREFIX.length).toLowerCase().replaceAll("_", "-");
}

/** `YS_ALLOWED_REMOTE_HOSTS` değerini temiz küçük harf alan adı listesine ayrıştırır. */
export function parseAllowedRemoteHosts(raw?: string): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  for (const part of raw.split(/[\s,;]+/)) {
    const host = part.trim().replace(/\.$/, "").toLowerCase();
    if (host) seen.add(host);
  }
  return [...seen];
}

/** Hata mesajlarında kimlik bilgisi veya sorgu dizgesi sızmaması için yalnızca güvenli alan adını çıkarır. */
export function safeUrlHost(raw: string): string {
  try {
    return new URL(raw.trim()).hostname || "(invalid)";
  } catch {
    return "(invalid)";
  }
}

export function normalizeHostname(rawHost: string): string {
  const lower = rawHost.trim().toLowerCase().replace(/\.$/, "");
  return lower.startsWith("[") && lower.endsWith("]") ? lower.slice(1, -1) : lower;
}

/** Verilen URL sunucu adının yerel loopback adresi olup olmadığını denetler. */
export function isLoopbackHost(hostname: string): boolean {
  const norm = hostname.trim().toLowerCase();
  return LOOPBACK_HOSTS.has(norm) || norm === "::1";
}

function parseIpv4(ip: string): [number, number, number, number] | undefined {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return undefined;
  const parts: number[] = [];
  for (let i = 1; i <= 4; i++) {
    const seg = m[i]!;
    const n = Number(seg);
    if (!Number.isInteger(n) || n < 0 || n > 255 || String(n) !== seg) return undefined;
    parts.push(n);
  }
  return parts as [number, number, number, number];
}

function isBlockedIpv4(bytes: readonly [number, number, number, number]): boolean {
  const [b0, b1, b2] = bytes;
  if (b0 === 0 || b0 === 10 || b0 === 127) return true;
  if (b0 === 100 && b1 >= 64 && b1 <= 127) return true;
  if (b0 === 169 && b1 === 254) return true;
  if (b0 === 172 && b1 >= 16 && b1 <= 31) return true;
  if (b0 === 192 && b1 === 0 && (b2 === 0 || b2 === 2)) return true;
  if (b0 === 192 && b1 === 88 && b2 === 99) return true;
  if (b0 === 192 && b1 === 168) return true;
  if (b0 === 198 && (b1 === 18 || b1 === 19)) return true;
  if (b0 === 198 && b1 === 51 && b2 === 100) return true;
  if (b0 === 203 && b1 === 0 && b2 === 113) return true;
  if (b0 >= 224) return true;
  return false;
}

function parseIpv6(raw: string): number[] | "zone" | undefined {
  const host = normalizeHostname(raw);
  if (!host.includes(":")) return undefined;
  if (host.includes("%")) return "zone";
  const halves = host.split("::");
  if (halves.length > 2) return undefined;

  const parseSide = (side: string, allowIpv4Tail: boolean): number[] | undefined => {
    if (!side) return [];
    const tokens = side.split(":");
    const out: number[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i]!;
      if (tok.includes(".")) {
        if (!allowIpv4Tail || i !== tokens.length - 1) return undefined;
        const ipv4 = parseIpv4(tok);
        if (!ipv4) return undefined;
        out.push((ipv4[0] << 8) | ipv4[1], (ipv4[2] << 8) | ipv4[3]);
      } else {
        if (!/^[0-9a-f]{1,4}$/i.test(tok)) return undefined;
        out.push(Number.parseInt(tok, 16));
      }
    }
    return out;
  };

  const left = parseSide(halves[0]!, halves.length === 1);
  if (!left) return undefined;
  if (halves.length === 1) return left.length === 8 ? left : undefined;

  const right = parseSide(halves[1]!, true);
  if (!right) return undefined;
  const fill = 8 - left.length - right.length;
  if (fill < 1) return undefined;
  return [...left, ...Array<number>(fill).fill(0), ...right];
}

function embeddedIpv4FromWords(hi: number, lo: number): [number, number, number, number] {
  return [(hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff];
}

function isBlockedIpv6Groups(groups: readonly number[]): boolean {
  const [g0, g1, g2, g3, g4, g5, g6, g7] = groups as [number, number, number, number, number, number, number, number];
  const zeroPrefix = g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0;
  // :: , ::1 ve IPv4-compatible ::a.b.c.d (RFC 4291)
  if (zeroPrefix && g5 === 0) {
    if (g6 === 0 && (g7 === 0 || g7 === 1)) return true;
    return isBlockedIpv4(embeddedIpv4FromWords(g6, g7));
  }
  // IPv4-mapped ::ffff:0:0/96
  if (zeroPrefix && g5 === 0xffff) {
    return isBlockedIpv4(embeddedIpv4FromWords(g6, g7));
  }
  // NAT64 well-known 64:ff9b::/96 (gömmülü IPv4 kontrolü) ve local-use 64:ff9b:1::/48 (RFC 8215)
  if (g0 === 0x0064 && g1 === 0xff9b) {
    if (g2 === 0x0001) return true;
    if (g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
      return isBlockedIpv4(embeddedIpv4FromWords(g6, g7));
    }
  }
  // Teredo 2001::/32
  if (g0 === 0x2001 && g1 === 0x0000) {
    return true;
  }
  // 6to4 2002::/16 içinde gömülü IPv4
  if (g0 === 0x2002) {
    return isBlockedIpv4(embeddedIpv4FromWords(g1, g2));
  }
  // link-local fe80::/10, site-local fec0::/10, ULA fc00::/7, multicast ff00::/8, SRv6 5f00::/16
  if (
    (g0 & 0xffc0) === 0xfe80 ||
    (g0 & 0xffc0) === 0xfec0 ||
    (g0 & 0xfe00) === 0xfc00 ||
    (g0 & 0xff00) === 0xff00 ||
    g0 === 0x5f00
  ) {
    return true;
  }
  // discard 100::/64 ve dokümantasyon 2001:db8::/32, 3fff::/20 (RFC 9637)
  if (g0 === 0x0100 && g1 === 0 && g2 === 0 && g3 === 0) return true;
  if (g0 === 0x2001 && g1 === 0x0db8) return true;
  if (g0 === 0x3fff && (g1 & 0xf000) === 0) return true;
  return false;
}

/** Verilen IP adresinin özel, loopback, link-local, metadata, Teredo/NAT64/6to4 veya ayrılmış aralıkta olup olmadığını denetler. */
export function isPrivateOrReservedIp(ip: string): boolean {
  const trimmed = ip.trim();
  const ipv4 = parseIpv4(trimmed);
  if (ipv4) return isBlockedIpv4(ipv4);
  const ipv6 = parseIpv6(trimmed);
  if (ipv6 === "zone") return true;
  if (ipv6) return isBlockedIpv6Groups(ipv6);
  return true;
}

export function isIpLiteral(hostname: string): boolean {
  const clean = normalizeHostname(hostname);
  return parseIpv4(clean) !== undefined || parseIpv6(clean) !== undefined;
}

/**
 * OpenAI uyumlu temel URL'yi statik olarak doğrular ve kanonik biçime (`origin + pathname`, sondaki `/` olmadan) çevirir:
 * - Loopback (`localhost`, `127.0.0.1`, `[::1]`) için HTTP ve HTTPS izinli.
 * - `YS_ALLOW_REMOTE_URLS=1` kapalıyken uzak adreslerde HTTPS + 443/varsayılan port + özel/metadata IP engeli + allowlist zorunlu.
 */
export function validateOpenAiBaseUrl(
  raw: string,
  options: OpenAiUrlValidationOptions = {},
): { ok: true; value: string; isLoopback: boolean } | { ok: false; reason: OpenAiUrlErrorReason } {
  const trimmed = raw.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: "openaiInvalidUrl" };
  }
  if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash) {
    return { ok: false, reason: "openaiInvalidUrl" };
  }

  const canonicalPath = parsed.pathname.replace(/\/+$/, "");
  const canonicalUrl = `${parsed.origin}${canonicalPath}`;
  const loopback = isLoopbackHost(parsed.hostname);
  if (loopback || options.allowRemoteUrls) {
    return { ok: true, value: canonicalUrl, isLoopback: loopback };
  }

  if (parsed.protocol !== "https:") {
    return { ok: false, reason: "openaiRemoteHttpsRequired" };
  }
  if (parsed.port !== "" && parsed.port !== "443") {
    return { ok: false, reason: "openaiRemotePortNotAllowed" };
  }

  const host = normalizeHostname(parsed.hostname);
  if (isIpLiteral(host) && isPrivateOrReservedIp(host)) {
    return { ok: false, reason: "openaiBlockedIp" };
  }

  const allowed = new Set<string>(BUILTIN_ALLOWED_REMOTE_HOSTS);
  for (const extra of options.allowedRemoteHosts ?? []) {
    const clean = extra.trim().replace(/\.$/, "").toLowerCase();
    if (clean) allowed.add(clean);
  }
  if (!allowed.has(host)) {
    return { ok: false, reason: "openaiRemoteHostNotAllowed" };
  }
  return { ok: true, value: canonicalUrl, isLoopback: false };
}

/**
 * Uzak URL'leri statik kurallara ek olarak DNS üzerinden çözümler ve özel/loopback/link-local/metadata
 * IP adreslerine çözümlenen hedefleri engeller.
 */
export async function resolveAndCheckOpenAiUrl(
  raw: string,
  options: OpenAiUrlCheckOptions = {},
): Promise<{ ok: true; value: string; isLoopback: boolean } | { ok: false; reason: OpenAiUrlErrorReason }> {
  const staticCheck = validateOpenAiBaseUrl(raw, options);
  if (!staticCheck.ok) return staticCheck;
  if (staticCheck.isLoopback || options.allowRemoteUrls) return staticCheck;

  const parsed = new URL(staticCheck.value);
  const host = normalizeHostname(parsed.hostname);
  if (isIpLiteral(host)) return staticCheck;

  let ips: string[];
  try {
    ips = options.resolveHost ? await options.resolveHost(host) : [];
  } catch {
    return { ok: false, reason: "openaiDnsFailed" };
  }
  if (ips.length === 0) {
    return { ok: false, reason: "openaiDnsFailed" };
  }
  if (ips.some((ip) => isPrivateOrReservedIp(ip))) {
    return { ok: false, reason: "openaiBlockedIp" };
  }
  return staticCheck;
}

/** URL doğrulamasını çalıştırır; başarısızsa ham URL yerine yalnızca alan adıyla yerelleştirilmiş `LocalizedError` fırlatır. */
export async function assertSafeOpenAiUrl(raw: string, options: OpenAiUrlCheckOptions = {}): Promise<string> {
  const check = await resolveAndCheckOpenAiUrl(raw, options);
  if (check.ok) return check.value;
  throw new LocalizedError(msg(`api.config.${check.reason}`, { host: safeUrlHost(raw) }));
}

/** Akışı sessizce iptal eder (zaten kilitli veya kapalıysa yok sayar). */
export async function cancelBodyQuietly(body: { cancel: () => Promise<void> } | null | undefined): Promise<void> {
  if (!body) return;
  try {
    await body.cancel();
  } catch {
    // Akış zaten kapalı olabilir.
  }
}

/** Yanıt gövdesini `maxResponseBytes` sınırına göre akış üzerinden güvenli biçimde okur ve yeniden sarar. */
export async function readCappedResponse(res: Response, host: string, maxResponseBytes: number): Promise<Response> {
  const contentLengthHeader = res.headers.get("content-length");
  if (contentLengthHeader !== null) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > maxResponseBytes) {
      await cancelBodyQuietly(res.body);
      throw new LocalizedError(msg("api.config.openaiResponseTooLarge", { host, maxBytes: maxResponseBytes }));
    }
  }
  if (!res.body) return res;

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxResponseBytes) {
        await cancelBodyQuietly(reader);
        throw new LocalizedError(msg("api.config.openaiResponseTooLarge", { host, maxBytes: maxResponseBytes }));
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new Response(combined, {
    status: res.status,
    statusText: res.statusText,
    headers: res.headers,
  });
}

const RawOpenAiCapabilities = z.object({
  chat: z.boolean().optional(),
  t2i: z.boolean().optional(),
  i2i: z.boolean().optional(),
  i2iMaxRefs: z.number().int().min(1).max(10).optional(),
  tts: z.boolean().optional(),
  video: z.boolean().optional(),
});

const RawOpenAiModels = z.object({
  chat: z.array(z.string()).max(100).optional(),
  t2i: z.string().optional(),
  t2iMore: z.array(z.string()).max(100).optional(),
  tts: z.string().optional(),
  ttsMore: z.array(z.string()).max(100).optional(),
  ttsVoice: z.string().optional(),
  video: z.string().optional(),
  videoMore: z.array(z.string()).max(100).optional(),
});

const RawOpenAiProvider = z.object({
  id: z.string(),
  label: z.string(),
  baseUrl: z.string(),
  enabled: z.boolean().optional(),
  capabilities: RawOpenAiCapabilities.optional(),
  models: RawOpenAiModels.optional(),
  billing: z.unknown().optional(),
  qualityPrior: z.number().optional(),
});

function parseMicroField(raw: unknown, id: string): Micros | undefined {
  if (raw === undefined || raw === null || raw === "") return undefined;
  if (typeof raw !== "number" || !Number.isSafeInteger(raw) || raw < 0) {
    throw new LocalizedError(msg("api.config.openaiInvalidBilling", { id }));
  }
  return raw;
}

function normalizeBilling(raw: unknown, id: string): OpenAiProviderBilling {
  // Fiyat yazılmamış kayıt ücretsiz sayılmaz: "bilinmiyor" ücretli gibi davranır (yalnız açık "free" ücretsizdir).
  if (raw === undefined || raw === null) return { kind: "unknown" };
  if (typeof raw !== "object" || Array.isArray(raw)) {
    throw new LocalizedError(msg("api.config.openaiInvalidBilling", { id }));
  }
  const obj = raw as Record<string, unknown>;
  if (obj.kind === "free") return { kind: "free" };
  if (obj.kind === "unknown") return { kind: "unknown" };
  if (obj.kind !== "paid") {
    throw new LocalizedError(msg("api.config.openaiInvalidBilling", { id }));
  }
  const chatInputPer1M = parseMicroField(obj.chatInputPer1M, id);
  const chatOutputPer1M = parseMicroField(obj.chatOutputPer1M, id);
  const t2iPerImage = parseMicroField(obj.t2iPerImage, id);
  const ttsPer1kChars = parseMicroField(obj.ttsPer1kChars, id);
  const videoPerSec = parseMicroField(obj.videoPerSec, id);
  return {
    kind: "paid",
    ...(chatInputPer1M !== undefined ? { chatInputPer1M } : {}),
    ...(chatOutputPer1M !== undefined ? { chatOutputPer1M } : {}),
    ...(t2iPerImage !== undefined ? { t2iPerImage } : {}),
    ...(ttsPer1kChars !== undefined ? { ttsPer1kChars } : {}),
    ...(videoPerSec !== undefined ? { videoPerSec } : {}),
  };
}

function normalizeOptionalModel(raw: string | undefined, pattern: RegExp): string | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (!pattern.test(trimmed)) {
    throw new LocalizedError(msg("api.config.openaiInvalidModel", { model: trimmed.slice(0, 60) }));
  }
  return trimmed;
}

/** Tek bir OpenAI uyumlu sağlayıcı tanımını doğrular ve normalleştirir (etkin yetenekler model/ses/ücret gerektirir). */
export function normalizeOpenAiProvider(
  raw: unknown,
  options: OpenAiUrlValidationOptions = {},
  /** Kayıtlı listeyi okurken: fiyatsız "ücretli" resim/ses/video kaydı düşürülmez (kapalıdır, bkz. `openaiNeedsPrice`). */
  allowUnpricedMedia = false,
): OpenAiProviderConfig {
  const parsed = RawOpenAiProvider.safeParse(raw);
  if (!parsed.success) {
    const rawId = raw && typeof raw === "object" && typeof (raw as { id?: unknown }).id === "string"
      ? (raw as { id: string }).id
      : "(invalid)";
    throw new LocalizedError(msg("api.config.openaiInvalidId", { id: rawId.slice(0, 40) || "(empty)" }));
  }

  const data = parsed.data;
  const id = data.id.trim();
  if (!OPENAI_INSTANCE_ID_RE.test(id)) {
    throw new LocalizedError(msg("api.config.openaiInvalidId", { id: id.slice(0, 40) || "(empty)" }));
  }

  const label = data.label.trim();
  if (!label || label.length > 80) {
    throw new LocalizedError(msg("api.config.openaiInvalidLabel", { id }));
  }

  const urlCheck = validateOpenAiBaseUrl(data.baseUrl, options);
  if (!urlCheck.ok) {
    throw new LocalizedError(msg(`api.config.${urlCheck.reason}`, { host: safeUrlHost(data.baseUrl) }));
  }

  const qualityPrior = data.qualityPrior ?? DEFAULT_OPENAI_QUALITY_PRIOR;
  if (!Number.isFinite(qualityPrior) || qualityPrior < 0 || qualityPrior > 1) {
    throw new LocalizedError(msg("api.config.openaiInvalidQuality", { id }));
  }

  const rawChat = data.models?.chat ?? [];
  const chatSet = new Set<string>();
  for (const item of rawChat) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    if (!OPENAI_MODEL_ID_RE.test(trimmed)) {
      throw new LocalizedError(msg("api.config.openaiInvalidModel", { model: trimmed.slice(0, 60) }));
    }
    chatSet.add(trimmed);
  }
  const moreOf = (primary: string | undefined, raw: string[] | undefined): string[] => {
    const out = new Set<string>();
    for (const item of raw ?? []) {
      const trimmed = item.trim();
      if (!trimmed || trimmed === primary) continue;
      if (!OPENAI_MODEL_ID_RE.test(trimmed)) {
        throw new LocalizedError(msg("api.config.openaiInvalidModel", { model: trimmed.slice(0, 60) }));
      }
      out.add(trimmed);
    }
    return [...out];
  };
  const t2i = normalizeOptionalModel(data.models?.t2i, OPENAI_MODEL_ID_RE);
  const tts = normalizeOptionalModel(data.models?.tts, OPENAI_MODEL_ID_RE);
  const ttsVoice = normalizeOptionalModel(data.models?.ttsVoice, OPENAI_VOICE_RE);
  const video = normalizeOptionalModel(data.models?.video, OPENAI_MODEL_ID_RE);
  const t2iMore = moreOf(t2i, data.models?.t2iMore);
  const ttsMore = moreOf(tts, data.models?.ttsMore);
  const videoMore = moreOf(video, data.models?.videoMore);

  const capabilities: OpenAiProviderCapabilities = {
    chat: Boolean(data.capabilities?.chat),
    t2i: Boolean(data.capabilities?.t2i),
    ...(data.capabilities?.i2i ? { i2i: true } : {}),
    ...(data.capabilities?.i2i && data.capabilities.i2iMaxRefs ? { i2iMaxRefs: data.capabilities.i2iMaxRefs } : {}),
    tts: Boolean(data.capabilities?.tts),
    video: Boolean(data.capabilities?.video),
  };
  const billing = normalizeBilling(data.billing, id);

  // Kapalı bırakılan kayıt fiyatsız saklanabilir: açılana dek zaten çağrılmaz.
  const priceRequired = !allowUnpricedMedia && (data.enabled ?? true);
  // Etkinleştirilen her yetenek için ilgili model (ve TTS sesi) + ücretli modda tam sayı mikro-dolar fiyat zorunludur.
  if (capabilities.chat) {
    if (chatSet.size === 0) throw new LocalizedError(msg("api.config.openaiMissingChatModels", { id }));
    if (billing.kind === "paid" && (billing.chatInputPer1M === undefined || billing.chatOutputPer1M === undefined)) {
      throw new LocalizedError(msg("api.config.openaiMissingPaidPrice", { id }));
    }
  }
  if (capabilities.t2i) {
    if (t2i === undefined) throw new LocalizedError(msg("api.config.openaiMissingT2iModel", { id }));
    if (priceRequired && billing.kind === "paid" && billing.t2iPerImage === undefined) {
      throw new LocalizedError(msg("api.config.openaiMissingPaidPrice", { id }));
    }
  }
  if (capabilities.i2i && !capabilities.t2i) throw new LocalizedError(msg("api.config.openaiI2iNeedsT2i", { id }));
  if (capabilities.tts) {
    if (tts === undefined) throw new LocalizedError(msg("api.config.openaiMissingTtsModel", { id }));
    if (priceRequired && billing.kind === "paid" && billing.ttsPer1kChars === undefined) {
      throw new LocalizedError(msg("api.config.openaiMissingPaidPrice", { id }));
    }
  }

  if (capabilities.video) {
    if (video === undefined) throw new LocalizedError(msg("api.config.openaiMissingVideoModel", { id }));
    if (priceRequired && billing.kind === "paid" && billing.videoPerSec === undefined) {
      throw new LocalizedError(msg("api.config.openaiMissingPaidPrice", { id }));
    }
  }

  const models: OpenAiProviderModels = {
    ...(chatSet.size > 0 ? { chat: [...chatSet] } : {}),
    ...(t2i !== undefined ? { t2i } : {}),
    ...(t2i !== undefined && t2iMore.length > 0 ? { t2iMore } : {}),
    ...(tts !== undefined ? { tts } : {}),
    ...(tts !== undefined && ttsMore.length > 0 ? { ttsMore } : {}),
    ...(ttsVoice !== undefined ? { ttsVoice } : {}),
    ...(video !== undefined ? { video } : {}),
    ...(video !== undefined && videoMore.length > 0 ? { videoMore } : {}),
  };

  return {
    id,
    label,
    baseUrl: urlCheck.value,
    enabled: data.enabled ?? true,
    capabilities,
    models,
    billing,
    qualityPrior,
  };
}

/** "Ücretli" seçili ama açık bir resim, ses ya da video yeteneğinin fiyatı yazılmamış: çağrılmaz (ne 0 ne "bilinmiyor" sayılır). */
export function openaiNeedsPrice(p: OpenAiProviderConfig): boolean {
  const { billing, capabilities } = p;
  if (billing.kind !== "paid") return false;
  return Boolean(
    (capabilities.t2i && billing.t2iPerImage === undefined) ||
      (capabilities.tts && billing.ttsPer1kChars === undefined) ||
      (capabilities.video && billing.videoPerSec === undefined),
  );
}

/** Örnek çağrılabilir mi: etkin ve fiyat bildirimi tam. Çağrıya giden her yol `enabled` yerine bunu sorar. */
export function openaiUsable(p: OpenAiProviderConfig): boolean {
  return p.enabled && !openaiNeedsPrice(p);
}

/** Sağlayıcı listesini panel kaydı için katı biçimde doğrular; yinelenen kimliklerde hata fırlatır. */
export function validateOpenAiProviders(
  rawList: unknown,
  options: OpenAiUrlValidationOptions = {},
): OpenAiProviderConfig[] {
  if (!Array.isArray(rawList)) {
    throw new LocalizedError(msg("api.badJson"));
  }
  if (rawList.length > MAX_OPENAI_PROVIDERS) {
    throw new LocalizedError(msg("api.config.openaiTooMany", { max: MAX_OPENAI_PROVIDERS }));
  }
  const seen = new Set<string>();
  const out: OpenAiProviderConfig[] = [];
  for (const item of rawList) {
    const clean = normalizeOpenAiProvider(item, options);
    if (seen.has(clean.id)) {
      throw new LocalizedError(msg("api.config.openaiDuplicateId", { id: clean.id }));
    }
    seen.add(clean.id);
    out.push(clean);
  }
  return out;
}

/** Bozuk veya yetkisiz kayıtları süzüp atılan her kayıt için yapılandırılmış uyarı döndürür. */
export function cleanOpenAiProvidersWithWarnings(
  rawList: unknown,
  options: OpenAiUrlValidationOptions = {},
): { providers: OpenAiProviderConfig[]; warnings: OpenAiProviderWarning[] } {
  if (!Array.isArray(rawList)) {
    return rawList === undefined
      ? { providers: [], warnings: [] }
      : { providers: [], warnings: [{ reason: msg("api.badJson") }] };
  }
  const warnings: OpenAiProviderWarning[] = [];
  if (rawList.length > MAX_OPENAI_PROVIDERS) {
    warnings.push({ reason: msg("api.config.openaiTooMany", { max: MAX_OPENAI_PROVIDERS }) });
  }
  const seen = new Set<string>();
  const providers: OpenAiProviderConfig[] = [];
  for (const item of rawList.slice(0, MAX_OPENAI_PROVIDERS)) {
    const rawId = item && typeof item === "object" && typeof (item as { id?: unknown }).id === "string"
      ? (item as { id: string }).id.trim() || undefined
      : undefined;
    try {
      const clean = normalizeOpenAiProvider(item, options, true);
      if (seen.has(clean.id)) {
        warnings.push({ id: clean.id, reason: msg("api.config.openaiDuplicateId", { id: clean.id }) });
        continue;
      }
      seen.add(clean.id);
      providers.push(clean);
      if (clean.enabled && openaiNeedsPrice(clean)) warnings.push({ id: clean.id, reason: msg("api.config.openaiNeedsPrice", { id: clean.id }) });
    } catch (error) {
      warnings.push({
        ...(rawId ? { id: rawId } : {}),
        reason: (error as LocalizedError).text,
      });
    }
  }
  return { providers, warnings };
}

/** Bozuk veya yetkisiz kayıtları sessizce atarak OpenAI sağlayıcı listesini süzer. */
export function cleanOpenAiProviders(
  rawList: unknown,
  options: OpenAiUrlValidationOptions = {},
): OpenAiProviderConfig[] {
  return cleanOpenAiProvidersWithWarnings(rawList, options).providers;
}

/** Etkin ortam değişkenindeki (`YS_OPENAI_PROVIDERS`) OpenAI uyumlu sağlayıcı listesini ve düşen uyarılarını okur. */
export function readOpenAiProvidersFromEnvWithWarnings(
  env: Readonly<Record<string, string | undefined>>,
  options: OpenAiUrlValidationOptions = {},
): { providers: OpenAiProviderConfig[]; warnings: OpenAiProviderWarning[] } {
  const raw = env.YS_OPENAI_PROVIDERS?.trim();
  if (!raw) return { providers: [], warnings: [] };
  try {
    return cleanOpenAiProvidersWithWarnings(JSON.parse(raw) as unknown, options);
  } catch {
    return { providers: [], warnings: [{ reason: msg("api.badJson") }] };
  }
}

/** Etkin ortam değişkenindeki (`YS_OPENAI_PROVIDERS`) OpenAI uyumlu sağlayıcı listesini okur. */
export function readOpenAiProvidersFromEnv(
  env: Readonly<Record<string, string | undefined>>,
  options: OpenAiUrlValidationOptions = {},
): OpenAiProviderConfig[] {
  return readOpenAiProvidersFromEnvWithWarnings(env, options).providers;
}
