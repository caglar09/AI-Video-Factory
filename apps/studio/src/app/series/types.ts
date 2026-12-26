import type { VoicesByLang } from "@ys/core";

/** Seriye ya da diyaloğa girebilen çizim: kütüphane karakteri, resmi ve dil başına varsayılan sesi. */
export interface CastCharacter {
  id: string;
  name: string;
  image: string;
  /** Aynı bölümde yalnız aynı stil ve çizgide çizilmiş karakterler oynar. */
  pack: string;
  lineStyle: string;
  voices: VoicesByLang;
}

export type EpisodeStatus = "running" | "waiting" | "stopped" | "error" | "done";

export interface SeriesEpisodeRow {
  id: string;
  /** Serideki sırası: en eski 1. */
  number: number;
  title: string;
  status: EpisodeStatus;
  /** Açıldığı kurulum; kurulumsuz eski bölümde yoktur. */
  version?: number;
}
