// OpenAI uyumlu servislerin formu: kayıt ↔ taslak çevirisi, hazır türler ve eski OmniRoute ayarının taşınması. Saf fonksiyonlar;
// pencere (app/settings/connections) ve satır üretimi (connections.ts) kullanır.
import type { ConfigSource, OpenAiProviderBilling, OpenAiProviderConfig } from "@ys/core";
import { openaiUsable } from "@ys/core/openai-providers";
import type { OpenAiProviderView, StudioConfigSnapshot } from "./config-types";

export interface OpenAiDraft {
  id: string;
  label: string;
  baseUrl: string;
  enabled: boolean;
  chat: boolean;
  t2i: boolean;
  tts: boolean;
  video: boolean;
  i2i: boolean;
  /** i2i'de bir istekte en çok kaç referans resim (boş = varsayılan 3). */
  i2iMaxRefs?: string;
  chatModelsText: string;
  t2iModel: string;
  ttsModel: string;
  ttsVoice: string;
  videoModel: string;
  billingKind: OpenAiProviderBilling["kind"];
  chatInputUsd: string;
  chatOutputUsd: string;
  t2iUsd: string;
  ttsUsd: string;
  videoUsd: string;
  qualityPrior: string;
  secretConfigured: boolean;
  secretSource: ConfigSource;
}

export interface OpenAiTemplate {
  key: string;
  id: string;
  label: string;
  baseUrl: string;
  chat: boolean;
  t2i: boolean;
  tts: boolean;
  video: boolean;
  billingKind: OpenAiProviderBilling["kind"];
}

export const OPENAI_TEMPLATES: readonly OpenAiTemplate[] = [
  { key: "ollama", id: "ollama", label: "Ollama", baseUrl: "http://localhost:11434", chat: true, t2i: false, tts: false, video: false, billingKind: "free" },
  { key: "lm-studio", id: "lm-studio", label: "LM Studio", baseUrl: "http://localhost:1234", chat: true, t2i: false, tts: false, video: false, billingKind: "free" },
  { key: "omniroute", id: "omniroute", label: "OmniRoute", baseUrl: "http://localhost:20128", chat: true, t2i: true, tts: true, video: true, billingKind: "unknown" },
  { key: "openai", id: "openai", label: "OpenAI", baseUrl: "https://api.openai.com", chat: true, t2i: true, tts: true, video: false, billingKind: "paid" },
  { key: "openrouter", id: "openrouter", label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", chat: true, t2i: false, tts: false, video: false, billingKind: "paid" },
  { key: "groq", id: "groq", label: "Groq", baseUrl: "https://api.groq.com/openai", chat: true, t2i: false, tts: false, video: false, billingKind: "paid" },
  { key: "together", id: "together", label: "Together", baseUrl: "https://api.together.xyz", chat: true, t2i: true, tts: false, video: false, billingKind: "paid" },
];

const microsToUsdInput = (micros: number | undefined): string =>
  micros === undefined ? "" : String(micros / 1_000_000);

function toUsdMicros(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < 0) return Number.NaN;
  return Math.round(num * 1_000_000);
}

export const MODEL_FIELDS = [
  ["chat", "chatModelsText"],
  ["t2i", "t2iModel"],
  ["video", "videoModel"],
  ["tts", "ttsModel"],
] as const;

/** Kayıtlı servisi pencerenin düzenlediği metin alanlarına çevirir. */
export function toDraft(item: OpenAiProviderView): OpenAiDraft {
  const paid = item.billing.kind === "paid" ? item.billing : undefined;
  return {
    id: item.id,
    label: item.label,
    baseUrl: item.baseUrl,
    // Fiyatsız "ücretli" kayıt kapalı görünür; kapalı kaydedilmesi diğer servislerin kaydını engellemez.
    enabled: openaiUsable(item),
    chat: Boolean(item.capabilities.chat),
    t2i: Boolean(item.capabilities.t2i),
    tts: Boolean(item.capabilities.tts),
    video: Boolean(item.capabilities.video),
    i2i: Boolean(item.capabilities.i2i),
    i2iMaxRefs: item.capabilities.i2iMaxRefs ? String(item.capabilities.i2iMaxRefs) : "",
    chatModelsText: (item.models.chat ?? []).join(", "),
    t2iModel: [item.models.t2i, ...(item.models.t2iMore ?? [])].filter(Boolean).join(", "),
    ttsModel: [item.models.tts, ...(item.models.ttsMore ?? [])].filter(Boolean).join(", "),
    ttsVoice: item.models.ttsVoice ?? "",
    videoModel: [item.models.video, ...(item.models.videoMore ?? [])].filter(Boolean).join(", "),
    billingKind: item.billing.kind,
    chatInputUsd: microsToUsdInput(paid?.chatInputPer1M),
    chatOutputUsd: microsToUsdInput(paid?.chatOutputPer1M),
    t2iUsd: microsToUsdInput(paid?.t2iPerImage),
    ttsUsd: microsToUsdInput(paid?.ttsPer1kChars),
    videoUsd: microsToUsdInput(paid?.videoPerSec),
    qualityPrior: String(item.qualityPrior ?? 0.8),
    secretConfigured: item.secretConfigured,
    secretSource: item.secretSource,
  };
}

/** Pencerenin açtığı taslak: fiyatı yazılınca servis kendiliğinden açılsın diye kayıttaki açık/kapalı hâli korunur. */
export const editDraft = (item: OpenAiProviderView): OpenAiDraft => ({ ...toDraft(item), enabled: item.enabled });

/** Kartta "ücretli" seçili ama açık bir resim, ses ya da video yeteneğinin fiyatı boş. */
export function draftNeedsPrice(draft: OpenAiDraft): boolean {
  if (draft.billingKind !== "paid") return false;
  return Boolean((draft.t2i && !draft.t2iUsd.trim()) || (draft.tts && !draft.ttsUsd.trim()) || (draft.video && !draft.videoUsd.trim()));
}

/** Alınmış kimliklerden kaçınır: "ollama", "ollama-2"… */
export function uniqueId(base: string, ids: Iterable<string>): string {
  const taken = new Set(ids);
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

export function buildProviderPayload(draft: OpenAiDraft, badPriceMessage: string): OpenAiProviderConfig {
  const qualityNum = draft.qualityPrior.trim() ? Number(draft.qualityPrior) : 0.8;
  const chat = draft.chatModelsText.split(",").map((s) => s.trim()).filter(Boolean);
  const list = (text: string): string[] => text.split(",").map((s) => s.trim()).filter(Boolean);
  const [t2iFirst, ...t2iRest] = list(draft.t2iModel);
  const [ttsFirst, ...ttsRest] = list(draft.ttsModel);
  const [videoFirst, ...videoRest] = list(draft.videoModel);
  let billing: OpenAiProviderBilling = { kind: draft.billingKind === "unknown" ? "unknown" : "free" };
  if (draft.billingKind === "paid") {
    const chatInputPer1M = draft.chat ? toUsdMicros(draft.chatInputUsd) : undefined;
    const chatOutputPer1M = draft.chat ? toUsdMicros(draft.chatOutputUsd) : undefined;
    const t2iPerImage = draft.t2i ? toUsdMicros(draft.t2iUsd) : undefined;
    const ttsPer1kChars = draft.tts ? toUsdMicros(draft.ttsUsd) : undefined;
    const videoPerSec = draft.video ? toUsdMicros(draft.videoUsd) : undefined;
    // Ücretli seçilen resim, ses ve video için fiyat zorunlu; bilmeyen "bildirmiyor"u seçer.
    const missing = draft.enabled && draftNeedsPrice(draft);
    if (missing || [chatInputPer1M, chatOutputPer1M, t2iPerImage, ttsPer1kChars, videoPerSec].some((v) => Number.isNaN(v))) {
      throw new Error(badPriceMessage);
    }
    billing = {
      kind: "paid",
      ...(chatInputPer1M !== undefined ? { chatInputPer1M } : {}),
      ...(chatOutputPer1M !== undefined ? { chatOutputPer1M } : {}),
      ...(t2iPerImage !== undefined ? { t2iPerImage } : {}),
      ...(ttsPer1kChars !== undefined ? { ttsPer1kChars } : {}),
      ...(videoPerSec !== undefined ? { videoPerSec } : {}),
    };
  }
  return {
    id: draft.id.trim(),
    label: draft.label.trim(),
    baseUrl: draft.baseUrl.trim(),
    enabled: draft.enabled,
    capabilities: { chat: draft.chat, t2i: draft.t2i, tts: draft.tts, video: draft.video, ...(draft.t2i && draft.i2i ? { i2i: true, ...(Number.isInteger(Number(draft.i2iMaxRefs)) && Number(draft.i2iMaxRefs) >= 1 && Number(draft.i2iMaxRefs) <= 10 ? { i2iMaxRefs: Number(draft.i2iMaxRefs) } : {}) } : {}) },
    models: {
      ...(chat.length > 0 ? { chat } : {}),
      ...(t2iFirst ? { t2i: t2iFirst } : {}),
      ...(t2iFirst && t2iRest.length > 0 ? { t2iMore: t2iRest } : {}),
      ...(ttsFirst ? { tts: ttsFirst } : {}),
      ...(ttsFirst && ttsRest.length > 0 ? { ttsMore: ttsRest } : {}),
      ...(draft.ttsVoice.trim() ? { ttsVoice: draft.ttsVoice.trim() } : {}),
      ...(videoFirst ? { video: videoFirst } : {}),
      ...(videoFirst && videoRest.length > 0 ? { videoMore: videoRest } : {}),
    },
    billing,
    qualityPrior: qualityNum,
  };
}

/** Servisin anahtarının saklandığı ad (`OPENAI_COMPAT_KEY__<KİMLİK>`). */
export const openaiKeyName = (id: string): string => `OPENAI_COMPAT_KEY__${id.trim().toUpperCase().replaceAll("-", "_")}`;

/** Kayıtlı servislerin hepsi, kaydedilecek biçimde (biri değişince liste bütün gönderilir). */
export const savedPayloads = (items: readonly OpenAiProviderView[]): OpenAiProviderConfig[] => items.map((item) => buildProviderPayload(toDraft(item), ""));

/** Yeni servisin boş taslağı. */
export function draftFromTemplate(tpl: OpenAiTemplate, ids: Iterable<string>): OpenAiDraft {
  return {
    id: uniqueId(tpl.id, ids), label: tpl.label, baseUrl: tpl.baseUrl, enabled: true,
    chat: tpl.chat, t2i: tpl.t2i, tts: tpl.tts, video: tpl.video, i2i: false,
    chatModelsText: "", t2iModel: "", ttsModel: "", ttsVoice: "", videoModel: "",
    billingKind: tpl.billingKind, chatInputUsd: "", chatOutputUsd: "", t2iUsd: "", ttsUsd: "", videoUsd: "",
    qualityPrior: "0.8", secretConfigured: false, secretSource: "none",
  };
}

const sameRoot = (a: string, b: string): boolean => a.trim().replace(/\/+$/, "").replace(/\/v1$/i, "").toLowerCase() === b.trim().replace(/\/+$/, "").replace(/\/v1$/i, "").toLowerCase();

/** Eski OMNIROUTE_* ortam değişkenleriyle tanımlı OmniRoute'u tek bir OpenAI uyumlu bağlantıya taşıma önerisi (yoksa null). */
export function omnirouteMigration(config: StudioConfigSnapshot): OpenAiProviderConfig | null {
  const url = config.effectiveValues.OMNIROUTE_URL?.trim();
  const model = config.effectiveValues.OMNIROUTE_IMAGE_MODEL?.trim();
  if (!url || !model) return null;
  if (config.openaiProviders.items.some((p) => openaiUsable(p) && Boolean(p.capabilities.t2i) && sameRoot(p.baseUrl, url))) return null;
  const id = uniqueId("omniroute", config.openaiProviders.items.map((p) => p.id));
  const i2i = config.effectiveValues.OMNIROUTE_I2I_ENABLED === "1";
  return {
    id,
    label: "OmniRoute",
    baseUrl: url,
    enabled: true,
    capabilities: { t2i: true, ...(i2i ? { i2i: true } : {}) },
    models: { t2i: model },
    // OmniRoute fiyat bildirmez (§7.10): eski kayıtla aynı ücret türünde kalır, ücretsiz sayılmaz.
    billing: { kind: "unknown" },
    qualityPrior: 0.85,
  };
}

/** Eski OMNIROUTE_URL zaten bir OpenAI uyumlu bağlantıyla karşılanıyorsa eski kart gizlenir. */
export function legacyOmniRouteCovered(config: StudioConfigSnapshot): boolean {
  const url = config.effectiveValues.OMNIROUTE_URL?.trim();
  if (!url) return false;
  return config.openaiProviders.items.some((p) => openaiUsable(p) && sameRoot(p.baseUrl, url));
}
