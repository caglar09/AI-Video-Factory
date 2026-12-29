/*
 * VoysLity ses listesi: sunucu ucunun ve ekranın ortak tipleri. Filtre değerleri aynı zamanda ucun izin listesidir;
 * listede olmayan değer servise gitmez.
 */

export const VOICE_LANGS = ["tr", "en", "de", "fr", "es", "it", "pt", "nl", "pl", "ru", "uk", "ar", "hi", "ja", "ko", "zh", "id", "ms", "vi", "th", "ta", "el", "sv", "da", "no", "fi", "cs", "sk", "ro", "hu", "bg", "hr", "he", "fa"] as const;

export const VOICE_FILTERS = {
  language: VOICE_LANGS,
  gender: ["female", "male", "neutral"],
  age: ["young", "middle_aged", "old"],
  quality: ["high_quality", "professional", "famous"],
  useCase: ["narrative_story", "conversational", "characters_animation", "social_media", "entertainment_tv", "advertisement", "informative_educational"],
  sort: ["trending", "latest", "most_users", "character_usage"],
} as const;

export type VoiceFilterName = keyof typeof VOICE_FILTERS;
export type VoiceFilters = Record<VoiceFilterName | "search", string>;

export const VOICE_SEARCH_MAX = 100;
export const VOICE_PAGE_SIZE = 20;
export const VOICE_PAGE_MAX = 500;
export const VOICE_NAMES_MAX = 50;

/** Ekranın gördüğü ses: önizleme adresi yoktur, yalnız var olup olmadığı. */
export interface VoiceRow {
  id: string;
  name: string;
  gender?: string;
  age?: string;
  accent?: string;
  useCase?: string;
  description?: string;
  languages: string[];
  preview: boolean;
  usable: boolean;
  restriction?: "paid" | "locked";
}

export interface VoicePage {
  voices: VoiceRow[];
  total?: number;
  hasMore: boolean;
}

/** Ucun hata yanıtı `{ code }`; ekran metni kendi sözlüğünden yazar. */
export type VoiceListFailure = "noKey" | "key" | "licence" | "busy" | "filter" | "unavailable";
