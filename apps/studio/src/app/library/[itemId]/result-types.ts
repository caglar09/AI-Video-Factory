import type { CostRequest, GalleryMedia, Msg, WorkKindId } from "@ys/core";

/** Sonuç ekranının türü (§6.17): orta alan ve sağdaki soru buna göre değişir. Video bu sayfaya gelmez, durağına gider. */
export type ResultKind = "photo" | "model3d" | "game-asset" | "character" | "other";

/** Ekrandaki küçük bir çıktı: küçük resim, oyun varlığı kutusu. */
export interface ResultThumb { id: string; key: string; title: string; media: GalleryMedia }

export interface GameTile extends ResultThumb {
  /** Otomatik denetim bir sorun buldu; öğe ızgarada "Gözden geçir" işaretiyle görünür. */
  review: boolean;
}

/** İncelemedeki bir öğe (§6.13). `key` zemini silinmiş resim, `original` ham çizim. */
export interface GameReviewItem {
  index: number;
  name: string;
  /** Otomatik denetimin bulduğu kusurlar (`low-alpha`, `background`, `halo`); boşsa öğe işaretli gelir. */
  issues: string[];
  /** Çizim bitmedi ya da sonucu bilinmiyor: seçilemez, yeniden çizilebilir. */
  unfinished: boolean;
  key?: string;
  original?: string;
}

/** İnceleme bekleyen ya da öğesi yeniden çizilen oyun varlığı işi. */
export interface GameReview {
  items: GameReviewItem[];
  /** İnceleme bekliyor: her öğe yeniden çizilebilir. */
  waiting: boolean;
  /** Gösterilen görsellerin listesi (`gameReviewSeen`); onayla birlikte gider. */
  seen: string;
  /** Hazır öğeler seçilip onaylanabilir (yeniden çizim yarıda kalmış olsa da). */
  approvable: boolean;
  /** Son çizimin neden durduğu. */
  error?: { message: string; text?: Msg };
  cost?: CostRequest;
}

/** Maliyet satırı: bilinen tutar (mikro dolar), bildirmeyen servis ya da tutarsız (yerel, abonelik). */
export type ResultCost =
  | { kind: "known"; micros: number; paidBy?: "local" | "subscription" }
  | { kind: "unknown"; service: string };

/** Sonuç sayfasının sunucuda hazırlanan verisi; bağlantıları istemci `routes.ts` ile kurar. */
export interface ResultData {
  id: string;
  kind: ResultKind;
  media: GalleryMedia;
  key: string;
  mimeType: string;
  width?: number;
  height?: number;
  title?: string;
  createdAt: string;
  sourceKind: WorkKindId;
  /** Kullanıcının yüklediği resim (F9): işi yoktur, "Buna benzer" ve log gösterilmez. */
  upload: boolean;
  /** Yeni üretimin açılacağı proje (`itemHomes`): çıktının kaynak projesi silinmiş olabilir. */
  home: string;
  /** Bağlı olduğu görünen projeler; boşsa projesizdir. */
  projects: { id: string; name: string }[];
  style?: string;
  /** Hazır stilin adı; kendi stil ya da bilinmeyen kimlikte yok, kimlik yazılır. */
  styleName?: { tr: string; en: string };
  model?: { label: string; id: string };
  cost?: ResultCost;
  characters: { id: string; name: string }[];
  parentId?: string;
  /** Videodan alınan karede: hangi video ve kaçıncı saniye. */
  video?: { episodeId: string; atSec: number; output?: "short" };
  /** Aynı işin diğer sonuçları (kendisi dahil); tek sonuçta son çıktılar, `recent` ile işaretli. */
  thumbs: ResultThumb[];
  recent: boolean;
  /** Bu sonucun aynı iş içindeki sırası; tek sonuçta yok. */
  position?: { n: number; total: number };
  /** Kaynak iş. Yoksa (yükleme ya da silinmiş iş) log ve "Buna benzer" gizlenir, nedeni yazılır. */
  work?: { projectId: string; id: string };
  /** Tarif: işin girdisinden, iş yoksa kaydın kendisinden. İyileştirilmiş tarif yalnız farklıysa. */
  prompt?: { text: string; improved?: string };
  /** 3D modelin onay durumu (§6.17): onay bekliyorsa sayfanın üstünde sorulur. */
  model3d?: { waiting: boolean; running: boolean };
  /** `running`: iş sürüyor (yeniden çizim ya da onaydan sonraki tek sayfa); sayfa kendini yoklar. */
  game?: { tiles: GameTile[]; zip?: string[]; sheet: boolean; preview?: boolean; running: boolean; failure?: string; review?: GameReview };
}
