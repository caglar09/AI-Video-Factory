import { z } from "zod";
import { LocalizedError, msg } from "./messages/index.ts";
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
  tts?: boolean;
}

export interface OpenAiProviderModels {
  chat?: string[];
  t2i?: string;
  tts?: string;
  ttsVoice?: string;
}

export type OpenAiProviderBilling =
  | { kind: "free" }
  | {
      kind: "paid";
      chatInputPer1M?: Micros;
      chatOutputPer1M?: Micros;
      t2iPerImage?: Micros;
      ttsPer1kChars?: Micros;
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
}

export type OpenAiUrlErrorReason =
  | "openaiInvalidUrl"
  | "openaiRemoteHttpsRequired"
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

function normalizeHostname(rawHost: string): string {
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

function isBlockedIpv6Groups(groups: readonly number[]): boolean {
  const [g0, g1, g2, g3, g4, g5, g6, g7] = groups as [number, number, number, number, number, number, number, number];
  const zeroPrefix = g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0;
  // :: ve ::1
  if (zeroPrefix && g5 === 0 && g6 === 0 && (g7 === 0 || g7 === 1)) return true;
  // IPv4-mapped ::ffff:0:0/96
  if (zeroPrefix && g5 === 0xffff) {
    return isBlockedIpv4([(g6 >> 8) & 0xff, g6 & 0xff, (g7 >> 8) & 0xff, g7 & 0xff]);
  }
  // 6to4 2002::/16 içinde gömülü IPv4
  if (g0 === 0x2002) {
    return isBlockedIpv4([(g1 >> 8) & 0xff, g1 & 0xff, (g2 >> 8) & 0xff, g2 & 0xff]);
  }
  // link-local fe80::/10, site-local fec0::/10, ULA fc00::/7, multicast ff00::/8
  if ((g0 & 0xffc0) === 0xfe80 || (g0 & 0xffc0) === 0xfec0 || (g0 & 0xfe00) === 0xfc00 || (g0 & 0xff00) === 0xff00) {
    return true;
  }
  // discard 100::/64 ve dokümantasyon 2001:db8::/32
  if (g0 === 0x0100 && g1 === 0 && g2 === 0 && g3 === 0) return true;
  if (g0 === 0x2001 && g1 === 0x0db8) return true;
  return false;
}

/** Verilen IP adresinin özel, loopback, link-local, metadata veya ayrılmış aralıkta olup olmadığını denetler. */
export function isPrivateOrReservedIp(ip: string): boolean {
  const trimmed = ip.trim();
  const ipv4 = parseIpv4(trimmed);
  if (ipv4) return isBlockedIpv4(ipv4);
  const ipv6 = parseIpv6(trimmed);
  if (ipv6 === "zone") return true;
  if (ipv6) return isBlockedIpv6Groups(ipv6);
  return true;
}

function isIpLiteral(hostname: string): boolean {
  const clean = normalizeHostname(hostname);
  return parseIpv4(clean) !== undefined || parseIpv6(clean) !== undefined;
}

/**
 * OpenAI uyumlu temel URL'yi statik olarak doğrular ve normalleştirir:
 * - Loopback (`localhost`, `127.0.0.1`, `[::1]`) için HTTP ve HTTPS izinli.
 * - `YS_ALLOW_REMOTE_URLS=1` kapalıyken uzak adreslerde HTTPS + özel/metadata IP engeli + allowlist zorunlu.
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

  const normalizedUrl = trimmed.replace(/\/+$/, "");
  const loopback = isLoopbackHost(parsed.hostname);
  if (loopback || options.allowRemoteUrls) {
    return { ok: true, value: normalizedUrl, isLoopback: loopback };
  }

  if (parsed.protocol !== "https:") {
    return { ok: false, reason: "openaiRemoteHttpsRequired" };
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
  return { ok: true, value: normalizedUrl, isLoopback: false };
}

/**
 * Uzak URL'leri statik kurallara ek olarak DNS üzerinden çözümler ve özel/loopback/link-local/metadata
 * IP adreslerine çözümlenen (DNS rebinding vb.) hedefleri engeller.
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

function urlHostFallback(raw: string): string {
  try {
    return new URL(raw.trim()).hostname;
  } catch {
    return raw.trim();
  }
}

/** URL doğrulamasını çalıştırır; başarısızsa yerelleştirilmiş `LocalizedError` fırlatır. */
export async function assertSafeOpenAiUrl(raw: string, options: OpenAiUrlCheckOptions = {}): Promise<string> {
  const check = await resolveAndCheckOpenAiUrl(raw, options);
  if (check.ok) return check.value;
  throw new LocalizedError(msg(`api.config.${check.reason}`, { host: urlHostFallback(raw), key: raw }));
}

/**
 * OpenAI uyumlu uç noktalara SSRF korumalı HTTP isteği gönderir:
 * çağrıdan önce DNS/IP doğrulaması yapar ve HTTP yönlendirmelerini (`redirect: "manual"`) engeller.
 */
export async function safeOpenAiFetch(
  url: string,
  init: RequestInit | undefined,
  options: OpenAiSafeFetchOptions = {},
): Promise<Response> {
  const safeUrl = await assertSafeOpenAiUrl(url, options);
  const fetchFn = options.fetchFn ?? fetch;
  const res = await fetchFn(safeUrl, { ...init, redirect: "manual" });
  if (res.status >= 300 && res.status < 400) {
    throw new LocalizedError(msg("api.config.openaiRedirectBlocked"));
  }
  return res;
}

const RawOpenAiCapabilities = z.object({
  chat: z.boolean().optional(),
  t2i: z.boolean().optional(),
  tts: z.boolean().optional(),
});

const RawOpenAiModels = z.object({
  chat: z.array(z.string()).max(100).optional(),
  t2i: z.string().optional(),
  tts: z.string().optional(),
  ttsVoice: z.string().optional(),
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
  if (raw === undefined || raw === null) return { kind: "free" };
  if (typeof raw !== "object" || Array.isArray(raw)) {
    throw new LocalizedError(msg("api.config.openaiInvalidBilling", { id }));
  }
  const obj = raw as Record<string, unknown>;
  if (obj.kind === "free") return { kind: "free" };
  if (obj.kind !== "paid") {
    throw new LocalizedError(msg("api.config.openaiInvalidBilling", { id }));
  }
  const chatInputPer1M = parseMicroField(obj.chatInputPer1M, id);
  const chatOutputPer1M = parseMicroField(obj.chatOutputPer1M, id);
  const t2iPerImage = parseMicroField(obj.t2iPerImage, id);
  const ttsPer1kChars = parseMicroField(obj.ttsPer1kChars, id);
  return {
    kind: "paid",
    ...(chatInputPer1M !== undefined ? { chatInputPer1M } : {}),
    ...(chatOutputPer1M !== undefined ? { chatOutputPer1M } : {}),
    ...(t2iPerImage !== undefined ? { t2iPerImage } : {}),
    ...(ttsPer1kChars !== undefined ? { ttsPer1kChars } : {}),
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

/** Tek bir OpenAI uyumlu sağlayıcı tanımını doğrular ve normalleştirir (boş model alanları silinir). */
export function normalizeOpenAiProvider(raw: unknown, options: OpenAiUrlValidationOptions = {}): OpenAiProviderConfig {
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
    throw new LocalizedError(msg(`api.config.${urlCheck.reason}`, { host: urlHostFallback(data.baseUrl), key: id }));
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
  const t2i = normalizeOptionalModel(data.models?.t2i, OPENAI_MODEL_ID_RE);
  const tts = normalizeOptionalModel(data.models?.tts, OPENAI_MODEL_ID_RE);
  const ttsVoice = normalizeOptionalModel(data.models?.ttsVoice, OPENAI_VOICE_RE);

  const models: OpenAiProviderModels = {
    ...(chatSet.size > 0 ? { chat: [...chatSet] } : {}),
    ...(t2i !== undefined ? { t2i } : {}),
    ...(tts !== undefined ? { tts } : {}),
    ...(ttsVoice !== undefined ? { ttsVoice } : {}),
  };

  return {
    id,
    label,
    baseUrl: urlCheck.value,
    enabled: data.enabled ?? true,
    capabilities: {
      chat: Boolean(data.capabilities?.chat),
      t2i: Boolean(data.capabilities?.t2i),
      tts: Boolean(data.capabilities?.tts),
    },
    models,
    billing: normalizeBilling(data.billing, id),
    qualityPrior,
  };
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

/** Bozuk veya yetkisiz kayıtları sessizce atarak OpenAI sağlayıcı listesini süzer. */
export function cleanOpenAiProviders(
  rawList: unknown,
  options: OpenAiUrlValidationOptions = {},
): OpenAiProviderConfig[] {
  if (!Array.isArray(rawList)) return [];
  const seen = new Set<string>();
  const out: OpenAiProviderConfig[] = [];
  for (const item of rawList.slice(0, MAX_OPENAI_PROVIDERS)) {
    try {
      const clean = normalizeOpenAiProvider(item, options);
      if (seen.has(clean.id)) continue;
      seen.add(clean.id);
      out.push(clean);
    } catch {
      // Geçersiz ya da güvenlik politikasına aykırı kayıt sessizce atlanır.
    }
  }
  return out;
}

/** Etkin ortam değişkenindeki (`YS_OPENAI_PROVIDERS`) OpenAI uyumlu sağlayıcı listesini okur. */
export function readOpenAiProvidersFromEnv(
  env: Readonly<Record<string, string | undefined>>,
  options: OpenAiUrlValidationOptions = {},
): OpenAiProviderConfig[] {
  const raw = env.YS_OPENAI_PROVIDERS?.trim();
  if (!raw) return [];
  try {
    return cleanOpenAiProviders(JSON.parse(raw) as unknown, options);
  } catch {
    return [];
  }
}
