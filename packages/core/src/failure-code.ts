import { isMsg, type Text } from "./messages/index.ts";

/** Durum kodu taşımayan hataların türü; kartın cümlesi ve deneme kaydı bu adları kullanır. */
const CODES: Record<string, readonly string[]> = {
  ETIMEDOUT: ["gw.timeout.request", "gw.timeout.poll", "gw.say.timeout", "agent.timeout", "api.config.openaiRequestTimeout"],
  invalid_json: ["gw.openai.badJson", "gw.openai.badImage", "gw.openai.badVideo", "agent.schema"],
  empty_response: [
    "gw.noFiles", "gw.emptyHttp", "gw.gemini.noImage", "gw.gemini.noImageText", "gw.gemini.noAudio", "gw.veo.noVideo", "gw.omni.noVideo",
    "gw.omniroute.noImage", "gw.openai.noImage", "gw.openai.noAudio", "gw.openai.noVideo", "agent.noResult", "agent.acpStop", "err.photo.noOutput",
  ],
  content_rejected: ["gw.fal.contentRejected", "gw.fal.nsfw", "gw.gemini.blocked", "agent.codex.refused", "err.character.photoRejected", "err.character.photoMultiple"],
  quota: ["agent.codex.quota"],
  reference_limit: ["gw.codex.refs", "err.photo.maxRefs"],
  no_provider: ["gw.noProvider", "gw.noSelected", "agent.routingMissing", "agent.acpMissing", "agent.openaiMissing"],
  paid_fallback_off: ["gw.paidFallbackOff", "gw.allFailed.paidOff"],
  all_failed: ["gw.allFailed"],
  budget: ["gw.budget", "gw.budget.failed", "err.photo.budgetRequired", "err.gameAsset.capRequired"],
  quality_gate: ["err.photo.qualityGate", "err.character.qualityGate", "err.character.gateUnscored", "err.character.drawsExhausted", "err.asset.rejected"],
};
const CODE_OF = new Map(Object.entries(CODES).flatMap(([code, keys]) => keys.map((key) => [key, code] as const)));

/** Servis "resim yok" derken nedeni güvenlik süzgeciyse bu boş cevap değil, içerik reddidir. */
const SAFETY = /safety|policy|prohibited|blocklist|nsfw/i;
/** Abonelikli CLI'lar kota dolduğunda durum kodu vermez, yalnız düz metin yazar. */
const QUOTA = /usage limit|limit reached|quota/i;

/** Çevrilebilir hatanın türü; bilinmeyen anahtarda undefined. Sarmalanan hatanın türü korunur. */
export function failureCode(text: Text | undefined): string | undefined {
  if (!isMsg(text)) return undefined;
  const { reason, error, result, detail } = text.params ?? {};
  if (text.key === "gw.submitted") return failureCode(error as Text);
  if (text.key === "agent.apiError" || text.key === "agent.acpError") return QUOTA.test(textOf(result ?? detail)) ? "quota" : undefined;
  const code = CODE_OF.get(text.key);
  return code === "empty_response" && SAFETY.test(textOf(reason)) ? "content_rejected" : code;
}

const textOf = (value: unknown): string => isMsg(value) ? String(value.params?.text ?? "") : typeof value === "string" ? value : "";
