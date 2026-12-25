import { z } from "zod";
import { DIALOGUE_LIMITS, VoicesByLang } from "./dialogue.ts";
import { FontChoice } from "./typography.ts";
import { LineStyle } from "./vector.ts";

/*
 * Seri kaydı: aynı kurulumla arka arkaya bölüm üretmek için (kadro ve sesleri, görünüm, en boy, dil, mekân). Bölüm
 * açılırken gerekenin KOPYASINI alır; kayıtta sonradan yapılan değişiklik açılmış bölümlere dokunmaz. Kayıtsız (yalnız
 * adla yazılmış) eski seriler olduğu gibi çalışır.
 */

export const SERIES_LIMITS = {
  name: 80,
  /** Aynı anda etkin oyuncu: bir diyalogdaki konuşan sınırı. */
  cast: DIALOGUE_LIMITS.speakers,
  /** Çıkarılanlarla birlikte hatırlanan oyuncu. */
  entries: 20,
  memberName: DIALOGUE_LIMITS.nameMax,
  role: 300,
  setting: DIALOGUE_LIMITS.locationMax,
} as const;

export const SERIES_ID = /^[a-z0-9]{8,32}$/;

export const SeriesTempo = z.enum(["relaxed", "normal", "brisk"]);
export type SeriesTempo = z.infer<typeof SeriesTempo>;

/** Replikler arasındaki sessizlik (ms). "normal" diyaloğun varsayılanıdır. */
export const TEMPO_GAP_MS: Readonly<Record<SeriesTempo, number>> = { relaxed: 420, normal: 220, brisk: 90 };

export const SeriesLayoutPreference = z.enum(["auto", "wide", "close", "split"]);
export type SeriesLayoutPreference = z.infer<typeof SeriesLayoutPreference>;

/**
 * Biçim tercihleri düz veri olarak ayrı bir nesnede durur: ileride adıyla kaydedilip başka serilerle paylaşılacak
 * "format" tarifi bunun üzerine kurulur.
 */
export const SeriesFormat = z.object({
  tempo: SeriesTempo.default("normal"),
  layout: SeriesLayoutPreference.default("auto"),
});
export type SeriesFormat = z.infer<typeof SeriesFormat>;

export const SeriesMember = z.object({
  characterId: z.string().min(1).max(64),
  /** Serideki adı: repliklerde bu adla yazılır. */
  name: z.string().min(1).max(SERIES_LIMITS.memberName),
  /** Rolü ya da konuşma tonu: yapımcının notu. */
  role: z.string().max(SERIES_LIMITS.role).optional(),
  /** Serinin kendi ses kopyası, dil başına: karakterin varsayılanı değişse de seri aynı sesle konuşur. */
  voices: VoicesByLang,
  /** Çıkarılan oyuncu silinmez, pasif olur: geri dönünce aynı sesle döner. */
  active: z.boolean(),
});
export type SeriesMember = z.infer<typeof SeriesMember>;

export const SeriesLook = z.object({
  /** Etkin oyuncuların çizildiği stil paketi ve çizgi stili. */
  stylePack: z.string().max(64).optional(),
  lineStyle: LineStyle.optional(),
  fontChoice: FontChoice.optional(),
});
export type SeriesLook = z.infer<typeof SeriesLook>;

export const SeriesRecord = z.object({
  id: z.string().regex(SERIES_ID),
  /** Her kayıtta bir artar ("kurulum 3"); bölüm hangisinden açıldığını yazar. */
  version: z.number().int().min(1),
  name: z.string().min(1).max(SERIES_LIMITS.name),
  /** Eski adlar: o adla açılmış bölümler serinin bölümü olmayı sürdürür. */
  aliases: z.array(z.string().min(1).max(SERIES_LIMITS.name)).max(20),
  cast: z.array(SeriesMember).min(1).max(SERIES_LIMITS.entries),
  look: SeriesLook,
  lang: z.string().regex(/^[a-z]{2,3}(-[A-Z]{2})?$/),
  aspect: z.enum(["16:9", "9:16", "1:1"]),
  /** Bölümlerin geçtiği yer; verilirse her bölümde aynı arka plan kullanılır. */
  setting: z.string().min(1).max(SERIES_LIMITS.setting).optional(),
  captions: z.boolean(),
  music: z.boolean(),
  sfx: z.boolean(),
  format: SeriesFormat,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type SeriesRecord = z.infer<typeof SeriesRecord>;

export const activeMembers = (series: Pick<SeriesRecord, "cast">): SeriesMember[] => series.cast.filter((m) => m.active);
