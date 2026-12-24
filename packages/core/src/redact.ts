import { failureCode } from "./failure-code.ts";
import { isLocalizedError, isMsg, msg, type Msg, type MsgParam, type Text } from "./messages/index.ts";

const URL_QUERY_RE = /(https?:\/\/[^\s"'<>?#]+)\?[^\s"'<>#)]*/gi;
// "session/prompt:" gibi yol/yöntem adları istem yankısı değildir; başında harf, rakam, "_" ya da "/" olmamalı.
const PROMPT_ECHO_RE = /(?<![\w/])["']?(?:prompt|negative[_ -]?prompt)\b["']?\s*[:=]/i;
// Ajan CLI'larının bilinen, kullanıcıya yol gösteren düz metin sonuçları (istem ya da yanıt gövdesi içermez).
const KNOWN_AGENT_TEXT_RE = /not logged in|please run \/login|\/login\b|usage limit|limit reached|prompt is too long|credit balance|rate limit|overloaded|invalid api key|session expired/i;
const API_ERROR_RE = /^API Error:/;
const HTML_BODY_RE = /<!doctype\b|<html\b/i;
// Dosya ve süreç hataları (ENOENT, ENOSPC…) da "E" ile başlar; onlar bağlantı hatası değildir.
const NETWORK_CODE = /^(?:ECONN[A-Z]+|EAI_[A-Z]+|ENOTFOUND|ETIMEDOUT|EPIPE|EPROTO|EHOST[A-Z]+|ENET[A-Z]+|UND_ERR_[A-Z_]+)$/;
const HTTP_PREFIX_RE = /^HTTP\s+(\d{3})\b/i;

/** URL adreslerindeki sorgu dizelerini (?token=..., ?key=...) temizler. */
export function stripUrlQuery(text: string): string {
  return text.replace(URL_QUERY_RE, "$1").replace(/(https?:\/\/)[^\s/"'<>@]+@/gi, "$1");
}

/** Anahtar taşıyan başlık adı ve ayracı: düz, `=`li, JSON, kaçışlı JSON, nesne dökümü ve dizi yazımları. */
const KEY_HEADER = String.raw`\b((?:proxy-)?authorization|(?:x-|xi-)?api-key)((?:\\*["'])?\s*[:=]\s*(?:\[\s*(?=\\*["']))?)`;
/** Tırnaklı değer bütünüyle gider; kesilmiş metinde kapanış tırnağı olmayabilir. */
const QUOTED_HEADER_RE = new RegExp(String.raw`${KEY_HEADER}(\\*["'])(?:(?!\3)(?:\\.|[^\n]))*(?:\3)?`, "gi");
/** Tırnaksız değerde şema sözü ve ardındaki değer birlikte gider; çok parçalı şemalarda satırın kalanı. */
const PLAIN_HEADER_RE = new RegExp(String.raw`${KEY_HEADER}(?!\\*["']|\[gizli\]|\[\s*\\*["'])(?:(?:digest|hawk|aws4-[\w-]+)[ \t][^\n]*|(?:(?:basic|bearer|negotiate|ntlm|[\w-]*(?:key|token))[ \t]+)?[^\s,;"'}]+)`, "gi");
/** Kayıtlı olmasa da biçiminden tanınan anahtarlar (GitHub, Hugging Face, Replicate, AWS, Google). */
const KNOWN_KEY_RE = /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_\w{20,}|(?:hf|r8)_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}\b|AIza[\w-]{30,})/g;
/** Ev klasörü yolu kullanıcının adını taşır; adresin içindeki /Users/… sayılmaz. */
const HOME_RE = /(?<![\w.~-])(?:\/(?:Users|home)\/[^\s\\/"'<>:]+|[A-Za-z]:[\\/]+Users[\\/]+[^\\/"'<>:\n]+)/g;

const activeSecrets = new Set<string>();
let sortedSecrets: string[] = [];

/**
 * Bellekteki gerçek gizli anahtar değerlerini çalışma anı redaksiyon listesine kaydeder.
 * `sk-` öneki taşımayan anahtarların da hata veya log metinlerine sızmasını engeller.
 */
export function setRedactedSecrets(values: Iterable<string>): void {
  activeSecrets.clear();
  for (const raw of values) {
    const value = raw.trim();
    if (value.length >= 4) activeSecrets.add(value);
  }
  sortedSecrets = [...activeSecrets].sort((a, b) => b.length - a.length);
}

/**
 * Hata ve günlük metinlerindeki gizli belirteçleri, API anahtarlarını ve parola değerlerini `[gizli]` ile değiştirir.
 * ACP istemcisi, iş günlüğü ve Studio hata panelleri aynı kuralı paylaşır.
 */
export function redactSecrets(text: string): string {
  let out = text
    .replace(QUOTED_HEADER_RE, "$1$2$3[gizli]$3")
    .replace(PLAIN_HEADER_RE, "$1$2[gizli]")
    .replace(/\bBearer\s+\S+/gi, "Bearer [gizli]")
    .replace(KNOWN_KEY_RE, "[gizli]")
    .replace(/\bsk[-_][A-Za-z0-9._-]+/g, "[gizli]")
    .replace(/("(?:[^"]*(?:token|key|secret|password|apikey|api_key)[^"]*)"\s*:\s*)"[^"]*(?:"|$)/gi, '$1"[gizli]"')
    .replace(/([A-Za-z0-9_.-]*(?:token|key|secret|password|apikey|api_key))\s*=\s*([^\s,;&]+)/gi, "$1=[gizli]");
  for (const secret of sortedSecrets) {
    if (out.includes(secret)) out = out.split(secret).join("[gizli]");
  }
  return out;
}

function mapText(text: Text, mask: (value: string) => string): Text {
  if (typeof text === "string") return mask(text);
  if (!text.params) return text;
  return { key: text.key, params: Object.fromEntries(Object.entries(text.params).map(([key, value]) => [key, typeof value === "number" ? value : mapText(value, mask)])) };
}

/** Metnin biçimini (satırlar, parametreler) bozmadan yalnız gizli değerleri maskeler: bölümün son hatası için. */
export const maskSecrets = (text: Text): Text => mapText(text, (value) => redactSecrets(stripUrlQuery(value)));

/** İndirilip paylaşılabilen teknik logda ev klasörünü "~" yapar. Araçların döndürdüğü gerçek yollar buradan geçmez. */
export const maskHome = <T extends Text>(text: T): T => mapText(text, (value) => value.replace(HOME_RE, "~")) as T;

function cleanReasonFragment(value: string, maxLen: number): string | undefined {
  const cleaned = redactSecrets(stripUrlQuery(value)).replace(/\s+/g, " ").trim();
  if (!cleaned || PROMPT_ECHO_RE.test(cleaned) || HTML_BODY_RE.test(cleaned)) return undefined;
  return cleaned.slice(0, maxLen);
}

function readStringField(record: Record<string, unknown>, key: string): string | undefined {
  const v = record[key];
  return typeof v === "string" ? v : undefined;
}

/**
 * Sağlayıcı/ajan hata gövdelerinden yalnızca bilinen güvenli neden alanlarını (`error.message`, `detail`, `message`, `reason`)
 * çıkarır ve redakte eder (`loose`: `{"error": "metin"}` ve tek satırlık düz metin gövdesini de kabul eder; yalnız doğrudan sağlayıcı yanıtları için). Ham yanıt gövdesini, HTML sayfalarını ve prompt yankılarını asla geçirmez.
 */
export function extractSafeErrorReason(raw: string, maxLen = 160, loose = false): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (!parsed || typeof parsed !== "object") return undefined;
    const obj = parsed as Record<string, unknown>;
    const nestedError = obj.error && typeof obj.error === "object" ? obj.error as Record<string, unknown> : undefined;
    const detailArr = Array.isArray(obj.detail) ? obj.detail[0] : undefined;
    const firstDetail = detailArr && typeof detailArr === "object" ? detailArr as Record<string, unknown> : undefined;
    const candidates = [
      loose ? readStringField(obj, "error") : undefined,
      nestedError ? readStringField(nestedError, "message") : undefined,
      nestedError ? readStringField(nestedError, "detail") : undefined,
      readStringField(obj, "detail"),
      firstDetail ? readStringField(firstDetail, "msg") ?? readStringField(firstDetail, "message") : undefined,
      readStringField(obj, "message"),
      readStringField(obj, "reason"),
      readStringField(obj, "title"),
    ];
    for (const candidate of candidates) {
      if (!candidate) continue;
      const safe = cleanReasonFragment(candidate, maxLen);
      if (safe) return safe;
    }
    return undefined;
  } catch {
    return loose ? plainReason(trimmed, maxLen) : undefined;
  }
}

/** JSON olmayan, tek satırlık kısa düz metin gövdesi ("voice is required"); HTML ve prompt yankısı cleanReasonFragment'te elenir. */
function plainReason(trimmed: string, maxLen: number): string | undefined {
  if (trimmed.includes("\n") || trimmed.startsWith("{") || trimmed.startsWith("[")) return undefined;
  return cleanReasonFragment(trimmed, maxLen);
}

function sanitizeStringError(raw: string, maxLen: number): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const httpStatus = HTTP_PREFIX_RE.exec(trimmed)?.[1];
  const jsonStart = trimmed.indexOf("{");
  if (jsonStart !== -1) {
    const prefix = jsonStart > 0 ? cleanReasonFragment(trimmed.slice(0, jsonStart), maxLen) : undefined;
    const extracted = extractSafeErrorReason(trimmed.slice(jsonStart), maxLen);
    if (prefix && extracted) return `${prefix}: ${extracted}`.slice(0, maxLen);
    if (extracted) return extracted;
    if (prefix) return prefix;
    return undefined;
  }
  if (HTML_BODY_RE.test(trimmed) || PROMPT_ECHO_RE.test(trimmed)) {
    return httpStatus ? `HTTP ${httpStatus}` : undefined;
  }
  if (trimmed.includes("\n")) {
    if (httpStatus) return `HTTP ${httpStatus}`;
    return cleanReasonFragment(trimmed.split(/\r?\n/, 1)[0]!, maxLen);
  }
  return cleanReasonFragment(trimmed, maxLen);
}

/** Hata metnini sorgu dizeleri ve gizli anahtarlardan arındırıp kısa özet satırına sınırlar. */
export function summarizeError(text: string, maxLen = 160): string {
  return redactSecrets(stripUrlQuery(text)).trim().slice(0, maxLen);
}

const BODY_PARAM_KEYS: Record<string, string[]> = {
  "gw.http": ["body"],
  "gw.fal.contentRejected": ["body"],
  "gw.gemini.noImageText": ["text"],
  "gw.comfy.error": ["detail"],
  "agent.apiError": ["result"],
};

/**
 * Ajan sonucu "API Error: 400 {json}" biçiminde ya da düz metin gelebilir: JSON kısmından güvenli neden alınır,
 * CLI'nın "API Error:" satırı ve bilinen düz metinler (giriş yok, kullanım sınırı, istem çok uzun…) geçirilir;
 * bilinmeyen metin gizli kalır.
 */
function agentResultReason(value: string, maxLen: number): MsgParam {
  const trimmed = value.trim();
  if (!trimmed) return "";
  // Süzülmüş neden `gw.reason` iletisine sarılır: ikinci kez süzülürken (günlük, hata ekranı) iletinin parametresi
  // genel kurallardan geçer ve görünür kalır; ham metin ise her seferinde yeniden denetlenir.
  const safe = (text: string): MsgParam => msg("gw.reason", { text });
  if (trimmed.includes("{")) {
    const reason = sanitizeStringError(trimmed, maxLen);
    if (reason) return safe(reason);
  }
  // "API Error: …" satırını CLI kendisi yazar (bağlantı reddi, HTTP hatası): nedeni yalnız o söyler. Modelin
  // yazdığı serbest metin gizli kalır.
  if ((API_ERROR_RE.test(trimmed) || KNOWN_AGENT_TEXT_RE.test(trimmed)) && !HTML_BODY_RE.test(trimmed) && !PROMPT_ECHO_RE.test(trimmed)) {
    return safe(redactSecrets(stripUrlQuery(trimmed.split(/\r?\n/, 1)[0]!)).replace(/\s+/g, " ").trim().slice(0, maxLen));
  }
  return msg("gw.rawOutput");
}

function sanitizeParam(messageKey: string, paramKey: string, value: MsgParam, maxParamLen: number, paramsStatus?: MsgParam): MsgParam {
  if (isMsg(value)) return redactMsg(value, maxParamLen);
  if (typeof value !== "string") return value;
  if (paramKey === "url") return redactSecrets(stripUrlQuery(value)).trim().slice(0, maxParamLen);
  if (paramKey === "status" && messageKey === "agent.apiError") return redactSecrets(value).slice(0, 24);
  const bodyParams = BODY_PARAM_KEYS[messageKey];
  if (messageKey === "agent.apiError" && paramKey === "result") return agentResultReason(value, maxParamLen);
  if (bodyParams?.includes(paramKey)) {
    return extractSafeErrorReason(value, maxParamLen)
      ?? (typeof paramsStatus === "number" ? msg("gw.emptyHttp", { status: paramsStatus }) : msg("gw.unreadableResponse"));
  }
  if (!value.trim()) return "";
  return sanitizeStringError(value, maxParamLen) ?? msg("gw.unreadableResponse");
}

/**
 * Çevrilebilir mesaj içindeki URL sorgularını, gizli belirteçleri ve ham sağlayıcı/ajan yanıt gövdelerini temizler.
 */
export function redactMsg(message: Msg, maxParamLen = 160): Msg {
  if (!message.params) return message;
  const params: Record<string, MsgParam> = {};
  for (const [key, value] of Object.entries(message.params)) {
    params[key] = sanitizeParam(message.key, key, value, maxParamLen, message.params.status);
  }
  return { key: message.key, params };
}

/**
 * Ham metin veya `Msg` değerini iş günlüğü / hata özeti için güvenli, sızdırmaz biçime dönüştürür.
 */
export function sanitizeWorkText(text: Text, maxReasonLen = 160): Text {
  if (typeof text !== "string") return redactMsg(text, maxReasonLen);
  return sanitizeStringError(text, maxReasonLen) ?? msg("gw.unreadableResponse");
}

/**
 * Herhangi bir hatayı (HTTP yanıt gövdesi, prompt yankısı ve gizli anahtarlardan arındırılmış) güvenli iş hatasına çevirir.
 */
export function safeErrorText(error: unknown, maxLen = 160): Text {
  if (isLocalizedError(error)) return redactMsg(error.text, maxLen);
  const raw = error instanceof Error ? error.message : String(error);
  const { httpStatus, code } = failureDiagnostic(error);
  if (code && NETWORK_CODE.test(code)) return msg("gw.connectionCode", { code });
  return sanitizeStringError(raw, maxLen) ?? (httpStatus ? msg("gw.emptyHttp", { status: httpStatus }) : msg("gw.unreadableResponse"));
}

/** Teknik kayda girecek metni, kaydetmeden ve kısaltmadan önce süzer. */
export function redactFailureRaw(raw: string, echoes: readonly (string | undefined)[] = []): string {
  let text = HTML_BODY_RE.test(raw)
    ? /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(raw)?.[1] ?? ""
    : raw;
  for (const echo of echoes) {
    if (!echo) continue;
    for (const value of new Set([echo, JSON.stringify(echo).slice(1, -1), new URLSearchParams({ q: echo }).toString().slice(2).replaceAll("+", "%20")])) {
      text = value.length < 4
        ? text.replace(new RegExp(`(?<![\\p{L}\\p{N}_])${value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}_])`, "gu"), "[gizli]")
        : text.split(value).join("[gizli]");
    }
  }
  const marker = PROMPT_ECHO_RE.exec(text);
  if (marker) text = text.slice(0, marker.index);
  const safe = maskHome(redactSecrets(stripUrlQuery(text))).trim();
  return new TextDecoder().decode(new TextEncoder().encode(safe).subarray(0, 4096)).replace(/\uFFFD$/, "");
}

export interface FailureDiagnostic {
  httpStatus?: number;
  code?: string;
  raw?: string;
}

/** Hata olayı için güvenli ağ tanısı. fetch, bağlantı kodunu cause içinde taşır. */
export function failureDiagnostic(error: unknown): FailureDiagnostic {
  const source = error as (FailureDiagnostic & { status?: unknown; text?: Text; cause?: FailureDiagnostic & { status?: unknown } }) | null | undefined;
  const status = source?.httpStatus ?? source?.status ?? source?.cause?.httpStatus ?? source?.cause?.status;
  const code = source?.code ?? source?.cause?.code ?? failureCode(source?.text);
  const text = source?.raw ?? (error instanceof Error ? error.message : String(error));
  return {
    httpStatus: typeof status === "number" ? status : undefined,
    code: typeof code === "string" && /^[a-zA-Z0-9_-]{1,60}$/.test(code) ? code : undefined,
    raw: redactFailureRaw(text) || undefined,
  };
}
