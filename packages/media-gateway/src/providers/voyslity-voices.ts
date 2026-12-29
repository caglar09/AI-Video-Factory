import { retryAfterMs } from "../http.ts";
import { VOYSLITY_ENDPOINT, VoysLityError, voyslityStatusReason } from "./voyslity.ts";

/*
 * VoysLity ses kütüphanesi (`?action=voices`): kredi harcamaz, ama seslendirmeyle ortak dakikada 20 istek sınırına
 * sayılır. verified: false — alanlar belgeden (https://voyslity.com/docs.php, v1.7, 29 Ara 2026), gerçek çağrıyla
 * doğrulanmadı. Burada yeniden deneme yoktur: sınıra takılan liste isteği beklemeden hata verir, böylece kota
 * seslendirmeye kalır. Yanıt gövdesi hiçbir hataya girmez; ses adı ve açıklaması başkasının yazdığı veridir.
 */

export interface VoysLityVoiceQuery {
  search?: string;
  language?: string;
  gender?: string;
  age?: string;
  quality?: string;
  useCase?: string;
  sort?: string;
  /** 1'den başlar. */
  page: number;
  pageSize: number;
}

export interface VoysLityVoice {
  id: string;
  name: string;
  gender?: string;
  age?: string;
  accent?: string;
  useCase?: string;
  description?: string;
  languages: string[];
  /** Yalnız izinli adresten (bkz. `voicePreviewAllowed`). Tarayıcıya verilmez. */
  previewUrl?: string;
  usable: boolean;
  restriction?: "paid" | "locked";
}

export interface VoysLityVoicePage {
  voices: VoysLityVoice[];
  total?: number;
  hasMore: boolean;
}

export const VOYSLITY_VOICE_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Örnek dinleme dosyaları yalnız bu adresten alınır (belgedeki `preview_url`). */
const PREVIEW_HOSTS = new Set(["storage.googleapis.com"]);
/** Örnek birkaç saniyelik bir MP3'tür; bundan büyüğü örnek değildir. */
export const VOICE_PREVIEW_MAX_BYTES = 5 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 15_000;

/*
 * Depo bazı örnekleri "text/plain" başlığıyla verir (29 Ara 2026 denemesinde 16 örneğin 5'i), içerik MP3'tür. Bu genel
 * türlerde dosyanın başına bakılır: ID3 etiketi ya da MP3 (katman III) kare başlığı.
 */
const GENERIC_TYPES = new Set(["text/plain", "application/octet-stream"]);
const looksLikeMp3 = (b: Uint8Array): boolean => (b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) || (b[0] === 0xff && (b[1]! & 0xe6) === 0xe2);

export function voicePreviewAllowed(address: unknown): address is string {
  if (typeof address !== "string" || address.length > 2048) return false;
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return false;
  }
  return url.protocol === "https:" && !url.username && !url.password && !url.port && PREVIEW_HOSTS.has(url.hostname);
}

interface Call {
  fetch: typeof fetch;
  signal?: AbortSignal;
  timeoutMs?: number;
}

/** Ekranda tek satır yazılacak metin: denetim karakterleri ve fazla boşluk atılır, uzunsa kesilir. */
function plain(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim();
  return text ? [...text].slice(0, max).join("") : undefined;
}

const record = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {});

function readVoice(raw: unknown): VoysLityVoice | undefined {
  const voice = record(raw);
  const id = voice.voice_id;
  if (typeof id !== "string" || !VOYSLITY_VOICE_ID.test(id)) return undefined;
  const languages = [voice.language, ...(Array.isArray(voice.languages) ? voice.languages.map((one) => record(one).language) : [])];
  const restriction = voice.restriction === "PAID" ? "paid" : voice.restriction === "LOCKED" ? "locked" : undefined;
  return {
    id,
    name: plain(voice.name, 80) ?? id,
    gender: plain(voice.gender, 20),
    age: plain(voice.age, 20),
    accent: plain(voice.accent, 40),
    useCase: plain(voice.use_case, 40),
    description: plain(voice.description, 240) ?? plain(voice.descriptive, 240),
    languages: [...new Set(languages.flatMap((one) => (typeof one === "string" && /^[a-z]{2,3}$/.test(one) ? [one] : [])))],
    ...(voicePreviewAllowed(voice.preview_url) ? { previewUrl: voice.preview_url } : {}),
    usable: voice.usable !== false && !restriction,
    ...(restriction ? { restriction } : {}),
  };
}

const signalOf = (call: Call, timeout: AbortSignal) => (call.signal ? AbortSignal.any([call.signal, timeout]) : timeout);

/** Bir sayfa ses. Hata her zaman `VoysLityError`'dur; 429'da `retryAfterMs` ile. */
export async function listVoysLityVoices(query: VoysLityVoiceQuery, call: Call & { apiKey: string }): Promise<VoysLityVoicePage> {
  const params = new URLSearchParams({ action: "voices", page: String(query.page), page_size: String(query.pageSize) });
  for (const [name, value] of [["search", query.search], ["language", query.language], ["gender", query.gender], ["age", query.age], ["quality", query.quality], ["use_case", query.useCase], ["sort", query.sort]] as const) {
    if (value) params.set(name, value);
  }
  const timeout = AbortSignal.timeout(call.timeoutMs ?? REQUEST_TIMEOUT_MS);
  let status: number;
  let retryAfter: string | null;
  let body: Record<string, unknown>;
  try {
    const res = await call.fetch(`${VOYSLITY_ENDPOINT}?${params}`, { headers: { Authorization: `Bearer ${call.apiKey}` }, redirect: "error", signal: signalOf(call, timeout) });
    status = res.status;
    retryAfter = res.headers.get("retry-after");
    const text = await res.text();
    try {
      body = record(JSON.parse(text));
    } catch {
      body = {};
    }
  } catch {
    throw new VoysLityError(timeout.aborted ? "timeout" : "network");
  }
  if (status === 429) throw new VoysLityBusyError(retryAfterMs(retryAfter));
  if (status !== 200) throw new VoysLityError(voyslityStatusReason(status), { status });
  const data = record(body.data);
  if (body.status !== "success" || !Array.isArray(data.voices)) throw new VoysLityError("answer", { status });
  return {
    voices: data.voices.flatMap((raw) => readVoice(raw) ?? []),
    ...(typeof data.total_count === "number" && data.total_count >= 0 ? { total: data.total_count } : {}),
    hasMore: data.has_more === true,
  };
}

/** Dakika sınırı: servis (ya da bizim sayacımız) beklememizi istiyor. */
export class VoysLityBusyError extends VoysLityError {
  constructor(readonly retryAfterMs?: number) {
    super("busy", { status: 429 });
  }
}

/**
 * Örnek dinleme dosyası. Adres izinli değilse, yönlendirme, ses olmayan içerik ya da sınırı aşan boy varsa undefined.
 * Anahtar gönderilmez.
 */
export async function fetchVoicePreview(address: string, call: Call & { maxBytes?: number }): Promise<{ bytes: Uint8Array; mimeType: string } | undefined> {
  if (!voicePreviewAllowed(address)) return undefined;
  const max = call.maxBytes ?? VOICE_PREVIEW_MAX_BYTES;
  const timeout = AbortSignal.timeout(call.timeoutMs ?? REQUEST_TIMEOUT_MS);
  try {
    const res = await call.fetch(address, { redirect: "error", signal: signalOf(call, timeout) });
    const mimeType = res.headers.get("content-type")?.split(";")[0]!.trim().toLowerCase() ?? "";
    const audio = /^audio\/[a-z0-9.+-]+$/.test(mimeType);
    if (res.status !== 200 || (!audio && !GENERIC_TYPES.has(mimeType)) || Number(res.headers.get("content-length") ?? 0) > max || !res.body) {
      await res.body?.cancel();
      return undefined;
    }
    // Boy bildirilmese de sınır okurken uygulanır.
    const reader = res.body.getReader();
    const parts: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) {
        await reader.cancel();
        return undefined;
      }
      parts.push(value);
    }
    const bytes = new Uint8Array(Buffer.concat(parts));
    if (!size || (!audio && !looksLikeMp3(bytes))) return undefined;
    return { bytes, mimeType: audio ? mimeType : "audio/mpeg" };
  } catch {
    return undefined;
  }
}
