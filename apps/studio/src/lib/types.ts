import type { CostGroup, Quota } from "@ys/media-gateway";
import type { EpisodeEstimate, EpisodeState, EpisodeSummary, LibraryCharacter, MotionMode, Progress, RunStatus, Stage } from "@ys/pipeline/light";
export type EpisodePanel = "overview" | "script" | "concept" | "shots" | "costs" | "activity" | "youtube" | "details";
export interface EpisodeStatusResponse {
  revision: string;
  summary: EpisodeSummary;
  status: EpisodeResponse["status"];
  progress: Progress | null;
}

/** Sunucu ile istemci arasında paylaşılan yanıt tipleri (sadece tip; çalışma anı kodu yok). */

export interface JobView {
  label: string;
  status: "running" | "done" | "error";
  log: string[];
  startedAt: string;
  endedAt?: string;
}

export interface QuotaView {
  providerId: string;
  quota: Quota;
  /** Kalan aşamalar için gereken miktar (karakter). */
  needed: number;
}

/** Kadro durağının kimlik kartı bilgisi (gerçekçi modlar). */
export interface CastCards {
  /** Kadro kimliği → bağlı kimlik kartlı karakter. */
  cards: Record<string, { characterId: string; name: string; shaky: boolean }>;
  /** "Değiştir" ve "Eksik bir şey ekle"de seçilebilecek kartlar; `image` ön görünüşün depo anahtarı. */
  options: { id: string; name: string; image?: string; shaky: boolean }[];
}

export interface EpisodeResponse {
  hasAuditTimeline?: boolean;
  /** Onay eylemlerinin geri gönderdiği "görülen içerik" özetleri. */
  gateDigests?: Record<"script" | "concept" | "preview", string>;
  sourceRevision?: string;
  outputVersions?: { main?: string; short?: string };
  revision?: string;
  panel?: EpisodePanel;
  counts?: EpisodeSummary["counts"];
  /** Senaryo panelinde sahne başına çekim sayısı: anlatım düzeltmesinin etki cümlesi ("sesi ve 3 çekimi yenilenecek"). */
  sceneShots?: Record<string, number>;
  /** Bitti: hareketli planlanıp resim olarak kalan çekimlerin kimlikleri. */
  stillClips?: string[];
  /** Çıkmış bir video var (yenisi bekleniyor olsa da): Bitti durağı açık kalır. `render` alanı her panele gitmez. */
  hasVideo?: true;
  /** Render kaynakları yalnız CLI'da kullanılır; sık sorgulanan Studio yanıtına girmez. */
  state: Omit<EpisodeState, "timeline">;
  /** Bu bölümün stilinde kütüphanedeki onaylı karakterler (tekrar kullanmak için). */
  library: LibraryCharacter[];
  /** Yalnız Kadro panelinde ve gerçekçi modlarda. */
  castCards?: CastCards;
  /** Yalnız Kadro panelinde: stil paketinin örnek dekorunun anahtarı; örnek çizilmediyse alan yoktur. */
  styleSample?: string;
  job: JobView | null;
  /** Ücretli API harcaması (bütçe tavanına sayılan). */
  spentUsd: number;
  /** Claude ajan çağrıları: tavana sayılmaz, ayrıca gösterilir. */
  claudeUsd: number;
  estimates: Record<MotionMode, EpisodeEstimate>;
  /** Defterden aşama ve sağlayıcı bazında gerçekleşen. */
  actual: { byStage: CostGroup[]; byProvider: CostGroup[] };
  progress: Progress | null;
  /** Tek bakışta durum; Stüdyo'nun kendi işi sürüyorsa her zaman "running". */
  status: { status: RunStatus; stage?: Stage; cost?: true };
  quota: QuotaView | null;
}
