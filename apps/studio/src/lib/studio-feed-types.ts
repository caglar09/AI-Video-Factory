import type { CostRequest, WorkKindId } from "@ys/core";
import type { CardState } from "./card-state";
import type { FailureAction } from "../ui/kit/failure-line";

/** Stüdyo akışının süzgeçleri (02): "Biten" yalnız bitenleri gösterir; hata ve duran işler yalnız "Hepsi"de görünür. */
export type FeedFilter = "all" | "running" | "waiting" | "done";
export const FEED_FILTERS: readonly FeedFilter[] = ["all", "running", "waiting", "done"];
/** Akışta en çok bu kadar kart durur; eskisi Kütüphane ve İşler'dedir (plan F10 riskleri). */
export const FEED_LIMIT = 60;

/** Kartın çıktısı: galeri kaydı ve dosyası. */
export interface FeedOutput { id: string; key: string; title?: string; media: string }

/** Akıştaki tek kart: işin, durumu ve kartın görseli için gereken ham bilgi. Süre ve metinler istemcide kurulur. */
export interface FeedItem {
  id: string;
  kind: WorkKindId;
  card: CardState;
  title: string;
  /** İş kaydının projesi; projeye bağlanmamış videoda yoktur. */
  projectId?: string;
  /** Kartın göründüğü projeler (bağlantılar dahil). */
  projectIds: string[];
  episodeId?: string;
  createdAt: string;
  /** Son canlılık ya da hata anı. */
  at: string;
  /** Sürüyorsa başladığı an. */
  startedAt?: string;
  stage?: string;
  /** Beklediği onay ("script", "cost", "views"…). */
  gate?: string;
  /** Aşama ilerlemesi: biten ve toplam aşama. */
  progress?: { done: number; total: number };
  /** Hatanın tek cümlesi ve eylemi (§7.9). */
  error?: string;
  failureAction?: FailureAction;
  failureButton?: string;
  /** Başarısız ve hiç gönderilmemiş oyun öğeleri (başarısız yoksa yok); karttan yeniden deneme bu listeyle sınırlıdır. */
  retryItems?: number[];
  /** Yeniden deneme bir seçim ister (fotoğrafta ücretli yeni çizim): kart bu sayfayı açar. */
  choiceHref?: string;
  /** Sonucu belirsiz öğeler için kullanıcı iş sayfasında seçim yapmalıdır. */
  unknownResult?: boolean;
  /** Senaryosu onay bekleyen videonun ilk cümleleri. */
  preview?: string[];
  /** Karakter işinin on iki görünümü (yoksa null). */
  slots?: (string | null)[];
  /** Karakter işi ana resmin seçilmesini bekliyorsa adaylar (kartta iki küçük resim). */
  mains?: { id: string; key: string }[];
  /** Reddedilen karakter çiziminin resmi (tam adres). */
  picture?: string;
  /** Videonun küçük resmi (galeri dışı dosya anahtarı). */
  thumbnail?: string;
  outputs: FeedOutput[];
  /** Harcama onayı bekleyen işin sorusu (F4 onay kartı). */
  costRequest?: CostRequest;
  /** İşin sayfası (onay, ayrıntı). */
  href: string;
}

export interface FeedData {
  items: FeedItem[];
  /** Süzgece uyan kart sayısı sınırı aştı. */
  truncated: boolean;
  /** Akışta hiç kart yok mu (süzgeçsiz): ilk açılış ekranı (01) buna bakar. */
  empty: boolean;
  /** Süren iş var mı: yoklama hızı buna göre (2,5 / 15 sn). */
  running: boolean;
}
