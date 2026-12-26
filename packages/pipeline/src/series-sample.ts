import { DIALOGUE_LIMITS, formatText, LocalizedError, msg } from "@ys/core";
import type { CostLedger, MediaGateway, ProviderAdapter } from "@ys/media-gateway";
import type { AssetStore } from "@ys/storage";
import { listenCost, listenWord, type ListenCost } from "./listen.ts";
import { loadPronunciationBook, pronunciationLanguage, pronunciationTerms } from "./pronunciation-settings.ts";
import { sayPlan } from "./pronounce.ts";
import type { EpisodeState } from "./state.ts";
import { readVoiceChoice } from "./voice-choice.ts";
import { SAMPLE_CHARS } from "./voice-sample.ts";

/*
 * Seri ve yeni bölüm ekranlarındaki "Dinle": henüz bölüm yokken bir konuşanın sesiyle tek cümle okur. Para yolu
 * "Dinle" ile aynıdır: ücretli çağrı yalnız ekranda görülen tutarla yapılır.
 */

export interface CastSampleInput {
  lang?: unknown;
  providerId?: unknown;
  voiceId?: unknown;
  /** Verilmezse dilde hazır bir tanışma cümlesi okunur. */
  text?: unknown;
}

async function request(store: AssetStore, providers: readonly ProviderAdapter[], raw: CastSampleInput) {
  const lang = typeof raw.lang === "string" && /^[a-z]{2,3}(-[A-Z]{2})?$/.test(raw.lang) ? raw.lang : "tr";
  const choice = readVoiceChoice(raw, providers);
  if (!choice.providerId) throw new LocalizedError(msg("err.voice.choice"));
  const asked = typeof raw.text === "string" ? raw.text.trim().replace(/\s+/g, " ").slice(0, SAMPLE_CHARS) : "";
  const sentence = asked || formatText(lang.startsWith("tr") ? "tr" : "en", msg("log.series.sample"));
  const { providerId, voiceId } = choice;
  // Kayıtlı bir bölüm yok: defterde ortak bir kimlikle tutulur.
  const state = { id: "voice-sample", input: { lang, tier: "standard", voiceChoice: { providerId, ...(voiceId ? { voiceId } : {}) } } } as unknown as EpisodeState;
  const book = await loadPronunciationBook(store);
  return { state, sentence, spoken: sayPlan(sentence, pronunciationTerms(state, book), pronunciationLanguage(lang)).spoken };
}

export async function castVoiceQuote(store: AssetStore, gateway: MediaGateway, providers: readonly ProviderAdapter[], raw: CastSampleInput): Promise<{ sentence: string; sample: ListenCost }> {
  const { state, sentence, spoken } = await request(store, providers, raw);
  return { sentence, sample: await listenCost(state, gateway, spoken) };
}

export async function castVoiceSample(
  deps: { store: AssetStore; gateway: MediaGateway; ledger: CostLedger; providers: readonly ProviderAdapter[] },
  raw: CastSampleInput,
  approval: { approvedUsd?: number; approvedUnpriced?: readonly string[] } = {},
): Promise<{ key: string }> {
  const { state, spoken } = await request(deps.store, deps.providers, raw);
  return listenWord({ state, gateway: deps.gateway, ledger: deps.ledger, text: spoken, refId: "voice-sample", ...approval });
}

/** Yeni bölüm formunun ses tutarı: her konuşanın replikleri kendi sesiyle tek metin sayılır. Çağrı yapmaz. */
export async function dialogueVoiceQuote(
  store: AssetStore,
  gateway: MediaGateway,
  providers: readonly ProviderAdapter[],
  raw: { lang?: unknown; parts?: unknown },
): Promise<{ usd: number; priceKnown: boolean; unknownProviders: string[] }> {
  if (!Array.isArray(raw.parts) || raw.parts.length > DIALOGUE_LIMITS.speakers) throw new LocalizedError(msg("err.voice.choice"));
  let usd = 0;
  const unknown = new Set<string>();
  for (const part of raw.parts as { providerId?: unknown; voiceId?: unknown; text?: unknown }[]) {
    const text = typeof part?.text === "string" ? part.text.slice(0, DIALOGUE_LIMITS.lines * DIALOGUE_LIMITS.textMax) : "";
    if (!text.trim()) continue;
    const { state } = await request(store, providers, { lang: raw.lang, providerId: part.providerId, voiceId: part.voiceId });
    const cost = await listenCost(state, gateway, text);
    usd += cost.usd;
    for (const id of cost.unknownProviders) unknown.add(id);
  }
  return { usd, priceKnown: unknown.size === 0, unknownProviders: [...unknown] };
}
