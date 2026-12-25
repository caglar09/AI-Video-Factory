import { LocalizedError, msg } from "@ys/core";
import { billingOfAdapter, priceKnown, type CostLedger, type MediaGateway, type ProviderAdapter } from "@ys/media-gateway";
import type { AssetStore } from "@ys/storage";
import type { VoiceSelection } from "./actions.ts";
import { listenCost, listenWord, type ListenCost } from "./listen.ts";
import { loadPronunciationBook, pronunciationLanguage, pronunciationTerms } from "./pronunciation-settings.ts";
import { sayPlan } from "./pronounce.ts";
import type { EpisodeState } from "./state.ts";
import { speaks } from "./voice-choice.ts";

/*
 * "Sesi değiştir": seçmeden önce videonun kendi cümlesiyle kısa örnek dinleme. Video değişmez; aynı servis, model, ses
 * ve cümle ikinci kez dinlenince ağ geçidinin önbelleğinden gelir. Okunuş ses aşamasıyla aynıdır (`sayPlan`), para
 * yolu "Dinle" ile aynıdır: ücretli çağrı yalnız ekranda görülen tutarla yapılır.
 */

/** Örnek cümlenin en uzun hali: kısa tutulur ki ücretli serviste küçük kalsın. */
export const SAMPLE_CHARS = 160;

export interface VoiceService {
  /** Ağ geçidi kimliği: servis ve model. */
  id: string;
  /** Servis: aynı servisin modelleri tek başlıkta toplanır ("openai:omni", "elevenlabs", "say"). */
  service: string;
  /** Kullanıcının servise verdiği ad; yerleşik serviste yoktur. */
  name?: string;
  model: string;
  billing: "free" | "paid" | "subscription" | "unknown";
  needsVoiceId: boolean;
}

/** Bağlı seslendirme servisleri; anahtar ya da adres taşımaz. */
export function voiceServices(providers: readonly ProviderAdapter[]): VoiceService[] {
  return providers.filter(speaks).map((a) => {
    const { model, instance } = a as { model?: string; instance?: { label: string } };
    const openai = a.id.startsWith("openai:");
    return {
      id: a.id,
      service: openai ? a.id.split(":", 2).join(":") : a.id === "local:say" ? "say" : a.id.split(":")[0]!,
      ...(instance ? { name: instance.label } : {}),
      model: model ?? a.id.split(":").at(-1)!,
      billing: billingOfAdapter(a),
      needsVoiceId: Boolean(a.limits.requiresVoiceId),
    };
  });
}

const narrations = (state: EpisodeState): string[] => (state.script?.scenes ?? []).map((s) => s.narration.trim()).filter(Boolean);

/** Videonun ilk cümlesi (uzunsa kelime sınırında kesilir). */
export function sampleSentence(state: EpisodeState): string {
  const first = narrations(state)[0];
  if (!first) throw new LocalizedError(msg("err.action.scriptFirst"));
  const sentence = first.split(/(?<=[.!?…])\s+/)[0]!;
  if (sentence.length <= SAMPLE_CHARS) return sentence;
  const cut = sentence.slice(0, SAMPLE_CHARS + 1);
  return cut.slice(0, cut.lastIndexOf(" ") > 0 ? cut.lastIndexOf(" ") : SAMPLE_CHARS);
}

/** Seçim uygulanmış gibi bir bölüm: ağ geçidi aynı isteği kurar, saklı bölüm değişmez. */
function chosen(state: EpisodeState, choice: VoiceSelection): EpisodeState {
  const { voiceChoice: _choice, voiceId: _voice, ...input } = state.input;
  const { providerId, voiceId } = choice;
  const voice = providerId ? { voiceChoice: { providerId, ...(voiceId ? { voiceId } : {}) } } : voiceId ? { voiceId } : {};
  return { ...state, voiceProviderId: undefined, input: { ...input, ...voice } };
}

async function spoken(state: EpisodeState, store: AssetStore, texts: readonly string[]): Promise<string> {
  const book = await loadPronunciationBook(store);
  const terms = pronunciationTerms(state, book), language = pronunciationLanguage(state.input.lang);
  return texts.map((text) => sayPlan(text, terms, language).spoken).join(" ");
}

export interface VoiceQuote {
  /** Örnek cümle (ekranda yazdığı gibi). */
  sentence: string;
  sample: ListenCost;
  /** Bütün anlatımı bu sesle okutmanın tahmini. */
  all: ListenCost;
}

export async function voiceQuote(state: EpisodeState, store: AssetStore, gateway: MediaGateway, choice: VoiceSelection): Promise<VoiceQuote> {
  const sentence = sampleSentence(state), target = chosen(state, choice);
  return {
    sentence,
    sample: await listenCost(target, gateway, await spoken(state, store, [sentence])),
    all: await listenCost(target, gateway, await spoken(state, store, narrations(state))),
  };
}

export async function voiceSample(opts: {
  state: EpisodeState;
  store: AssetStore;
  gateway: MediaGateway;
  ledger: CostLedger;
  choice: VoiceSelection;
  approvedUsd?: number;
  approvedUnpriced?: readonly string[];
}): Promise<{ key: string }> {
  const { state, store, choice, ...rest } = opts;
  const text = await spoken(state, store, [sampleSentence(state)]);
  return listenWord({ ...rest, state: chosen(state, choice), text, refId: "voice-sample" });
}
