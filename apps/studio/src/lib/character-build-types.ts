import type { CostRequest } from "@ys/core";
import type { CardState } from "./card-state";
import type { CharacterVectorState } from "./character-library-types";

/** Karakter kurma (06) ve görünüm onayı (07) ekranlarının verisi; sunucu `character-build.ts` kurar (F15). */

export type LookGroup = "direction" | "expression" | "pose" | "custom";

export interface LookBox {
  slotId: string;
  group: LookGroup;
  /** Özel görünümün adı ve tarifi; sabit kutuların adı sözlükten gelir. */
  label?: string;
  description?: string;
  itemId?: string;
  /** Depo anahtarı. */
  image?: string;
  /** Denetimin bulduğu kusurlar, ekran dilinde. */
  reasons: string[];
  /** Kusuruna rağmen kullanıcı kabul etti. */
  accepted: boolean;
  /** İşte istenmiş ama henüz (yeniden) çizilmemiş. */
  requested: boolean;
}

export interface BuildWork {
  id: string;
  projectId: string;
  state: CardState;
  /** Bekleyen adım: "main", "views", "review" ya da "cost". */
  gate?: string;
  /** Hata durumunda tek cümle. */
  error?: string;
  cost?: CostRequest;
  /** Ana resim adayları çiziliyor. */
  drawingMain: boolean;
  /** İşin model seçimi: onay ekranının tutarı işin gerçekten kullanacağı servisi göstersin. */
  engine?: { tier: string; providerId?: string; fallbackProviderIds?: string[] };
}

export interface CharacterBuild {
  id: string;
  name: string;
  description: string;
  distinctive: string[];
  stylePack?: string;
  lineStyle?: string;
  role?: string;
  /** Karakter bir çizimdir (banka kaydı): sayfanın resmi ve ana eylemi çizimidir. */
  drawnOnly: boolean;
  /** Fotoğraf görünümü onaylanmadı: yeni resim çizdirmeden önce servis, sayı ve tutar onaylanır. */
  photoConfirm: boolean;
  /** On iki sabit kutu ve özel görünümler. */
  boxes: LookBox[];
  /** Karttaki, hiçbir kutuda gösterilmeyen resimler (eski kimlikli ifade/pozlar): onay bunları da adıyla gönderir. */
  hiddenItems?: string[];
  candidates: { itemId: string; image: string }[];
  front?: { itemId: string; image: string };
  work?: BuildWork;
  hasCard: boolean;
  /** Önden görünüm var. */
  usable: boolean;
  approved: boolean;
  /** Kartın resmi (depo anahtarı): önden görünüm, yoksa çizgi çizimi, yoksa ilk örnek fotoğraf. Çizim karakterinde çizim öndedir. */
  image?: string;
  /** Resim çizgi çizimi: sığdırılarak gösterilir. */
  drawn: boolean;
  vector: CharacterVectorState;
  drawingError?: boolean;
  /** Çizgi çiziminin kitaplık kimliği: seri yüzü bununla seçilir. */
  libraryId?: string;
  series: string[];
  seriesChoices: string[];
  /** Karaktere bağlı örnek fotoğraflar. */
  references: string[];
  referenceChoices: { id: string; title?: string }[];
}
