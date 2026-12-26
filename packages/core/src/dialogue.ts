import { z } from "zod";

/*
 * Diyalog: sırayla söylenen replikler, her biri adı olan bir konuşanın kendi sesiyle (1–4 konuşan). Replik metni
 * kullanıcının yazdığı gibidir; hiçbir ajan değiştirmez. Sahnenin `narration`'ı her zaman repliklerinin birleşimidir
 * (narrationOf): anlatımı okuyan bütün aşamalar olduğu gibi çalışır.
 */

export const DIALOGUE_LIMITS = { speakers: 4, scenes: 40, lines: 200, textMax: 1000, noteMax: 600, nameMax: 60, locationMax: 120, elements: 100, elementTextMax: 1000, elementItems: 20 } as const;

const elementText = z.string().min(1).max(DIALOGUE_LIMITS.elementTextMax).refine((s) => s.trim().length > 0);
export const DialogueElement = z.object({
  id: z.string().regex(/^e[1-9]\d*$/),
  text: elementText,
  kind: z.enum(["card", "strip", "list", "label"]).optional(),
  items: z.array(elementText).min(1).max(DIALOGUE_LIMITS.elementItems).optional(),
  speaker: z.string().min(1).max(20).optional(),
  scene: z.string().min(1).max(20).optional(),
  line: z.string().min(1).max(20).optional(),
  note: z.string().max(DIALOGUE_LIMITS.noteMax).optional(),
});
export type DialogueElement = z.infer<typeof DialogueElement>;

/** Bir ses: servis (model kimliğin içindedir) ve o servisin ses adı. */
export const VoicePick = z.object({ providerId: z.string().min(1).max(128), voiceId: z.string().max(128).optional() });
export type VoicePick = z.infer<typeof VoicePick>;

export const LANG_KEY = /^[a-z]{2,3}(-[A-Z]{2})?$/;

/** Karakterin varsayılan sesleri, dil başına (aynı karakter Türkçe ve İngilizce videoda oynayabilir). */
export const VoicesByLang = z.record(z.string().regex(LANG_KEY), VoicePick);
export type VoicesByLang = z.infer<typeof VoicesByLang>;

/**
 * Videonun dilindeki varsayılan ses: tam dil ("en-US"), yoksa ana dil ("en"). Başka bir dilin sesine düşülmez; yoksa
 * çağıran açık ses ister ya da durur.
 */
export function voiceForLang(voices: VoicesByLang | undefined, lang: string): VoicePick | undefined {
  return voices?.[lang] ?? voices?.[lang.split("-")[0]!];
}

/** Senaryo sahnesindeki replik. `id` metin ve konuşan değişse de sabittir; `note` videoda görünmez ve okunmaz. */
export interface DialogueLine {
  id: string;
  /** Konuşanın kimliği (s1…). */
  speaker: string;
  text: string;
  /** Yapımcı için açıklama (ne demek, neden komik, argo uyarısı): yalnız Stüdyo'da. */
  note?: string;
}

/** Bölümün konuşanı; ses bölümün kendi kopyasıdır (karakterdeki varsayılan sonra değişse de bölüm değişmez). */
export interface DialogueSpeaker {
  id: string;
  name: string;
  /** Kütüphane karakteri; verilmezse ekranda görünmeyen anlatıcı. */
  characterId?: string;
  voice: VoicePick;
}

/** Sahnenin anlatımı: repliklerin sırayla birleşimi. */
export const narrationOf = (lines: readonly Pick<DialogueLine, "text">[]): string => lines.map((l) => l.text).join(" ");

/** Konuşma hızı ve replik arası: süre tahmini ve sözcük bütçesi aynı hesabı kullanır. */
const WORDS_PER_SEC = 2.5;
const LINE_GAP_SEC = 0.22;

/** Repliklerin yaklaşık süresi: saniyede 2,5 kelime ve replik araları. Gerçek süre sesten gelir. */
export function spokenSeconds(lines: readonly { text: string }[]): number {
  const words = lines.reduce((n, l) => n + l.text.split(/\s+/).length, 0);
  return Math.min(1800, Math.max(5, Math.round(words / WORDS_PER_SEC + lines.length * LINE_GAP_SEC)));
}

/** Hedef süreye sığan yaklaşık sözcük sayısı (ortalama replik 10 sözcük sayılır). */
export const dialogueWordBudget = (targetSec: number): number => Math.round(targetSec / (1 / WORDS_PER_SEC + LINE_GAP_SEC / 10));
