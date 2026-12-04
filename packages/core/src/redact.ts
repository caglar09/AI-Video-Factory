import { isLocalizedError, isMsg, type Msg, type MsgParam, type Text } from "./messages/index.ts";

/**
 * Hata ve günlük metinlerindeki gizli belirteçleri, API anahtarlarını ve parola değerlerini `[gizli]` ile değiştirir.
 * ACP istemcisi, iş günlüğü ve Studio hata panelleri aynı kuralı paylaşır.
 */
export function redactSecrets(text: string): string {
  return text
    .replace(/\bBearer\s+\S+/gi, "Bearer [gizli]")
    .replace(/\b(x-api-key|api-key|xi-api-key|authorization)\s*:\s*([^\s,;]+)/gi, "$1: [gizli]")
    .replace(/\bsk[-_][A-Za-z0-9._-]+/g, "[gizli]")
    .replace(/("(?:[^"]*(?:token|key|secret|password|apikey|api_key)[^"]*)"\s*:\s*)"[^"]*(?:"|$)/gi, '$1"[gizli]"')
    .replace(/([A-Za-z0-9_.-]*(?:token|key|secret|password|apikey|api_key))\s*=\s*([^\s,;&]+)/gi, "$1=[gizli]");
}

/** Hata metnini redakte edip tek kısa özet satırına sınırlar. */
export function summarizeError(text: string, maxLen = 200): string {
  return redactSecrets(text).trim().slice(0, maxLen);
}

function redactParam(value: MsgParam, maxParamLen: number): MsgParam {
  if (typeof value === "string") return redactSecrets(value).trim().slice(0, maxParamLen);
  if (isMsg(value)) return redactMsg(value, maxParamLen);
  return value;
}

/** Çevrilebilir mesaj içindeki tüm metin parametrelerini redakte eder ve uzunluğunu sınırlar. */
export function redactMsg(message: Msg, maxParamLen = 200): Msg {
  if (!message.params) return message;
  const params: Record<string, MsgParam> = {};
  for (const [key, value] of Object.entries(message.params)) {
    params[key] = redactParam(value, maxParamLen);
  }
  return { key: message.key, params };
}

/** Herhangi bir hatayı redakte edilmiş ve mümkünse çevrilebilir kısa metne dönüştürür. */
export function safeErrorText(error: unknown, maxLen = 300): Text {
  if (isLocalizedError(error)) return redactMsg(error.text, maxLen);
  if (error instanceof Error) return summarizeError(error.message, maxLen);
  return summarizeError(String(error), maxLen);
}
