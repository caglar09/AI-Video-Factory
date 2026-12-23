import type { CharacterIdentityCard, SharedCharacter } from "@ys/core";
import type { CardState } from "./card-state";

/**
 * "Foto, animasyon" satırının durumu (05). ready: onaylı ve yönleri tam; incomplete: önden görünümü var ama eksik ya da onaysız;
 * running, waiting, stopped, failed: karakterin son işi bitmemiş; none: gerçekçi görünüm yok.
 */
export type CharacterPhotoState = "ready" | "incomplete" | "running" | "waiting" | "stopped" | "failed" | "none";

/** "Çizgi video" satırının durumu: çizgi çizimi var, şu an çiziliyor ya da yok. */
export type CharacterVectorState = "ready" | "drawing" | "none";

/** Karakterin en yeni, bitmemiş karakter işi: "Devam et" ve "Nedenini gör" bunu kullanır. */
export interface CharacterWorkRef {
  id: string;
  projectId: string;
  state: Exclude<CardState, "done">;
  /** Beklediği adım ("main", "views", "review", "cost"). */
  gate?: string;
}

/** Kütüphane kartının özeti; `GET /api/characters/all` her karaktere bunu ekler (F14). */
export interface CharacterSummary {
  photo: CharacterPhotoState;
  vector: CharacterVectorState;
  /** Kart onaylı mı (eski `status: "ready"` de sayılır). */
  approved: boolean;
  /** Önden görünüm var: foto ve oyun varlığında seçilebilir. */
  usable: boolean;
  /** 12'li setten eksik görünüm sayısı (kart yoksa 0). */
  missing: number;
  work?: CharacterWorkRef;
  /** Kartın resmi (depo anahtarı): önce önden görünüm, sonra çizgi çizimi, sonra ilk örnek fotoğraf. */
  image?: string;
  /** Resim çizgi çizimi mi (kartta sığdırılarak gösterilir). */
  drawn?: boolean;
  /** Video aracının bu karakter için kullandığı kimlik; çizgi çizimi yoksa yok. */
  videoId?: string;
}

/** Kütüphanenin tek kaydı: banka ve stüdyo kaydı aynı kimlikte birleşmiş karakter, kartı ve özeti. */
export type CharacterEntry = SharedCharacter & {
  identityCard: CharacterIdentityCard | null;
  summary: CharacterSummary;
  /** Bankada çizilenlerin genel rolü. */
  role?: string;
  /** Maskotu olduğu seriler. */
  series?: string[];
};
