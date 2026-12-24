import type { CardState } from "./card-state";
import type { FailureAction } from "../ui/kit/failure-line";
import type { WorkKindId } from "@ys/core";
import type { WorkActivityEntry, WorkStatusId } from "@ys/pipeline/light";
import type { Locale } from "./i18n";

/** İşler sayfasının süzgeçleri ve hangi durumları kapsadıkları (istemci ve sunucu ortak kullanır). */
export type HubFilter = "all" | "running" | "waiting" | "error" | "draft" | "done";
export const HUB_FILTERS: HubFilter[] = ["all", "running", "waiting", "error", "draft", "done"];
export const HUB_GROUPS: Record<HubFilter, WorkStatusId[]> = {
  all: [], running: ["running"], waiting: ["waiting"], error: ["error", "stalled"], draft: ["draft"], done: ["done"],
};
/** Tek yanıtta en çok kaç iş döner; süzgeç uygulandıktan sonra kesilir. */
export const HUB_LIMIT = 200;
/** "Daha fazla göster" ile çıkılabilecek en büyük liste uzunluğu. */
export const HUB_LIMIT_MAX = 2000;

/** Taslağın nedeni: hiç başlamamış, yarıda bırakılmış ya da bağlı video silinmiş. */
export type DraftReason = "notStarted" | "abandoned" | "videoMissing";

/** İşler sayfasındaki tek satır: her iş, türü ne olursa olsun aynı alanlarla anlatılır. */
export interface HubItem {
  id: string;
  kind: WorkKindId;
  status: WorkStatusId;
  cardState?: CardState;
  failureAction?: FailureAction;
  /** Eylemin ekranda yazan düğmesi (§10.4). */
  failureButton?: string;
  /** Servis tarifi reddetti: düğme tarifin değiştiği ekrana götürür. */
  failureRecipe?: boolean;
  /** Yeniden deneme iş sayfasında yapılır: oyun varlığında öğe seçilir, hakkı dolan fotoğrafta ücretli yeni çizim. */
  itemRetry?: boolean;
  projectIds?: string[];
  title: string;
  projectId?: string;
  projectName?: string;
  stage?: string;
  gate?: string;
  draftReason?: DraftReason;
  /** Hatanın kısa, seçili dildeki özeti. */
  error?: string;
  /** Hata, farklı bir dil seçilince sayfa yenilenmeden çevrilebilir. */
  failureByLocale?: Partial<Record<Locale, { error: string; detail?: string; button?: string }>>;
  /** Kaydedilmiş üretim hatasının kullanıcıya gösterilebilen açıklaması. */
  failureDetail?: string;
  at: string;
  /** İşin çıktısı olmayan resmi (reddedilen karakter çizimi): kartta bu görünür. */
  picture?: string;
  /** Kaydın açıldığı an (Stüdyo akışı en yeniyi önce gösterir). */
  createdAt?: string;
  /** Video işlerinde bölüm kimliği: durdurma ve tekrar deneme bölümün işine gider. */
  episodeId?: string;
  /** İşin kendi sayfası (video için bölüm, diğerleri için iş sayfası). */
  href: string;
  /** Günlüğün tamamının olduğu sayfa. */
  /** Günlüğün açıldığı yer; günlüğü olmayan işte yoktur. */
  logHref?: string;
  /** Son günlük satırları (video bölümlerinin günlüğü bölüm sayfasındadır). */
  activity: WorkActivityEntry[];
}

export interface HubData {
  items: HubItem[];
  approvalCount?: number;
  projects?: { id: string; name: string }[];
  /** Süzgece uyan iş sayısı limiti aştıysa true: ekranda "ilk N iş" denir. */
  truncated: boolean;
  counts: { running: number; waiting: number; error: number; draft: number; done: number; total: number };
}

/** Toplu silinebilen durumlar: hata verenler, yarıda durmuşlar ve taslaklar. Çalışan, onay bekleyen ve biten işler seçilemez. */
export const HUB_DELETABLE: WorkStatusId[] = ["error", "stalled", "draft"];
/** Tek istekte en çok kaç iş silinir. */
export const HUB_DELETE_MAX = 200;

/** Silinecek işin adresi: iş kaydı için projectId + iş kimliği, projeye bağlanmamış video için yalnız bölüm kimliği. */
export interface HubDeleteTarget { id: string; projectId?: string }
export interface HubDeleteResult { id: string; ok: boolean; /** Silinemeyen işin adı (bulunamadıysa kimliği). */ title?: string; error?: string }
