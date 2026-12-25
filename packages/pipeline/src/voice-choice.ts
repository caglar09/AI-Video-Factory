import { LocalizedError, msg } from "@ys/core";
import type { GenerationRequest, ProviderAdapter, RoutePolicy } from "@ys/media-gateway";
import { keepsPlan, plansShots, voiceChangeable, type VoiceSelection } from "./actions.ts";
import { pronunciationLanguage, pronunciationTerms, type loadPronunciationBook } from "./pronunciation-settings.ts";
import { restoreWords, sayPlan } from "./pronounce.ts";
import type { EpisodeInput, EpisodeState, SceneVoice } from "./state.ts";
import { estimateWordTimings, retimeShots } from "./timing.ts";

/*
 * Videoya seçilen ses (servis + model + ses adı): isteğe nasıl yansıdığı, gelen seçimin denetimi ve seçim uygulanınca
 * neyin yeniden yapılacağı. Uygulama `actions.ts` `setVoice`, örnek dinleme `voice-sample.ts`.
 */

/** Ses isteğinin seçime bağlı alanları. Seçim yoksa eski istek birebir aynıdır (aynı önbellek). */
export function voiceFields(input: Pick<EpisodeInput, "voiceId" | "voiceChoice">): Pick<GenerationRequest, "voiceId" | "providerId" | "voicePinned"> {
  const choice = input.voiceChoice;
  if (!choice) return { voiceId: input.voiceId };
  return { providerId: choice.providerId, voicePinned: true, ...(choice.voiceId ? { voiceId: choice.voiceId } : {}) };
}

/** Seçilmiş serviste yedek yoktur ve kalite tabanı onu elemez: sıra yalnız odur. */
export function voicePolicy(input: Pick<EpisodeInput, "voiceChoice">, policy: RoutePolicy): RoutePolicy {
  const choice = input.voiceChoice;
  return choice ? { ...policy, order: [choice.providerId], allow: [choice.providerId] } : policy;
}

export const speaks = (adapter: Pick<ProviderAdapter, "capabilities">): boolean =>
  adapter.capabilities.includes("tts") || adapter.capabilities.includes("tts_timestamps");

const VOICE_ID_MAX = 128;

/** İstemciden (Stüdyo, CLI, MCP) gelen seçim. `providerId` boşsa "Otomatik": Ayarlar'daki sıra, eskisi gibi. */
export function readVoiceChoice(raw: { providerId?: unknown; voiceId?: unknown }, providers: readonly ProviderAdapter[]): VoiceSelection {
  const text = (value: unknown): string => {
    if (value === undefined || value === null) return "";
    if (typeof value !== "string" || value.length > VOICE_ID_MAX || /\p{Cc}/u.test(value)) throw new LocalizedError(msg("err.voice.choice"));
    return value.trim();
  };
  const providerId = text(raw.providerId), voiceId = text(raw.voiceId);
  if (!providerId) return voiceId ? { voiceId } : {};
  const adapter = providers.find((p) => p.id === providerId && speaks(p));
  if (!adapter) throw new LocalizedError(msg("err.voice.chosenMissing", { provider: providerId }));
  if (adapter.limits.requiresVoiceId && !voiceId) throw new LocalizedError(msg("err.voice.voiceRequired", { provider: providerId }));
  return { providerId, ...(voiceId ? { voiceId } : {}) };
}

/** Sağlayıcı kotası işi bitirmeye yetmiyor; para harcanmadan önce durulur. */
export class QuotaError extends LocalizedError {}

type Book = Awaited<ReturnType<typeof loadPronunciationBook>>;

/**
 * Sahnenin elindeki ses eskidi mi: yok ya da metni ("text"), okunuşu ("pronunciation") sonradan değişti. Ses aşaması
 * bunları yeniden okur; hazır seslerde "eskidi" diye gösterilir.
 */
export function outdatedVoice(narration: string, previous: SceneVoice | undefined, terms: Parameters<typeof sayPlan>[1], language: Parameters<typeof sayPlan>[2]): "text" | "pronunciation" | undefined {
  if (!previous || previous.text !== undefined && previous.text !== narration) return "text";
  const spoken = previous.spoken ?? previous.text;
  return spoken !== undefined && spoken !== spokenOf(narration, previous.lines, terms, language) ? "pronunciation" : undefined;
}

/** Sesin okuması gereken metin. Diyalogda her replik ayrı okunur; okunuşlar replik replik uygulanıp birleştirilir. */
export function spokenOf(narration: string, lines: readonly { text: string }[] | undefined, terms: Parameters<typeof sayPlan>[1], language: Parameters<typeof sayPlan>[2]): string {
  return lines ? lines.map((l) => sayPlan(l.text, terms, language).spoken).join(" ") : sayPlan(narration, terms, language).spoken;
}

/**
 * Çekim planı yeni sese yerleşir mi: kelime sayısı yalnız metinden ve okunuş kurallarından gelir, sesten değil. Kurallar
 * ilk seslendirmeden sonra değiştiyse sayı tutmayabilir; o zaman çekimler yeniden planlanır.
 */
function retimable(state: EpisodeState, book: Book): boolean {
  const terms = pronunciationTerms(state, book), language = pronunciationLanguage(state.input.lang);
  const voice: Record<string, SceneVoice> = {};
  for (const scene of state.script!.scenes) {
    if (!scene.narration.trim()) continue;
    const plan = sayPlan(scene.narration, terms, language);
    const words = restoreWords(estimateWordTimings(plan.spoken, 60_000), plan);
    voice[scene.id] = { key: "", mimeType: "", durationMs: 60_000, words, estimatedTiming: true };
  }
  return retimeShots(structuredClone(state.shots!), state.shotPlan!, state.script!.scenes.map((s) => s.id), voice);
}

/**
 * Seçim uygulanınca ne olur; ekran "Uygula"dan önce bunu söyler.
 * - `none`: bu videoda değiştirilecek ses yok ya da (çıktısı hazır footage/film) kopyalanamaz.
 * - `save`: henüz ses yok, yalnız seçim kaydedilir.
 * - `retime`: ses yenilenir; çekim planı ve çizimler durur, zamanlar yeni sese uyar.
 * - `rebuild`: ses ve çekim planı yeniden yapılır.
 * - `voice`: henüz çekim planı yok; ses ve sonrası üretilir.
 * - `local`: footage ve film; kurgu süreleri yeni sese göre bilgisayarda yeniden hesaplanır.
 *
 * Videosu çıkmış bölümde de aynı: ses yerinde değişir, eski MP4 kalır (ayrı kopya `voiceCopy`).
 */
export type VoiceImpact = "none" | "save" | "retime" | "rebuild" | "voice" | "local";

export function voiceImpact(state: EpisodeState, book: Book): VoiceImpact {
  if (!voiceChangeable(state.input)) return "none";
  if (state.voice === undefined) return "save";
  if (!plansShots(state.input)) return "local";
  if (!state.shots?.length) return "voice";
  return keepsPlan(state) && retimable(state, book) ? "retime" : "rebuild";
}
