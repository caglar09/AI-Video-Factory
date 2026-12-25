import type { LintIssue } from "@ys/video/lint";
import type { SeriesTempo, CastAddKind, ShotIntent, VideoLook, DialogueElement, DialogueLine, DialogueSpeaker, VoicePick } from "@ys/core";
import type { ResearchSnapshotSummary } from "./research.ts";
import type { VoiceAuditSummary } from "./voice-audit.ts";
import type { RenderAuditSummary } from "./render-audit.ts";
import type { StyleComparison, StyleReference, styleSamples } from "./style-comparison.ts";
import type { ArchiveImage, ArchiveCandidate } from "@ys/core";
import type { CastOut, LessonTarget, MotionMode, ScriptOut, ShotPlanOut, StoryOut, StyleBibleOut } from "@ys/agents";
import type { AgentModelOverrides, CostApproval, CostRequest, Ambience, AssetCheck, BudgetTier, FlagSpec, LineStyle, MapSpec, MotionFilm, Msg, SceneBelow, ShotReviewRecord, Timeline, VectorShot, WordTiming } from "@ys/core";
import { scenesBelow, stylePackOf } from "@ys/core";
import type { FootageAssets, FootageCut, FootageInput, FootagePlan, FootageScan } from "./footage.ts";
import type { YoutubeInput, YoutubeState } from "./youtube.ts";
import type { MotionInput } from "./motion.ts";
import type { FilmIssue } from "@ys/video/film";
import type { FontChoice, ResolvedTypography } from "@ys/core/typography";

export type { MotionMode };

/**
 * Altyazı kapalıyken kurulmuş eski film timeline'ında altyazı dizisi boştur, anlatımın kelimeleri `speech`'tedir: altyazı
 * sonradan açılınca (yeni seslendirme olmadan) oradan gelir.
 */
export const withFilmCaptions = (timeline: Timeline): Timeline =>
  timeline.motion && !timeline.captions.length && timeline.speech?.length ? { ...timeline, captions: timeline.speech } : timeline;

/** Ekranda gösterilecek zaman çizelgesi: altyazı gömülmeyecekse (`input.captions === false`) altyazısız. Render ve Stüdyo oynatıcısı ortak kullanır. */
export const onScreen = (state: { input: { captions?: boolean } }, timeline: Timeline): Timeline =>
  state.input.captions === false ? { ...timeline, captions: [] } : withFilmCaptions(timeline);

export const STAGES = [
  "style",
  "story",
  "script",
  "cast",
  "concept",
  "voice",
  "shots",
  "keyframes",
  "clips",
  "timeline",
  "render",
  /** Yayın paketi: YouTube başlığı, açıklama, bölümler, etiketler ve küçük resim. */
  "package",
  /** Dikey Short: paketin seçtiği sahne aralığı 9:16 olarak yeniden render edilir (API yok). */
  "short",
  /** Render sonrası inceleme: kareler denetlenir, dersler kalıcı deftere yazılır. */
  "review",
] as const;
export type Stage = (typeof STAGES)[number];

/** İnsan onayı gerektiren noktalar ve onaydan sonra açılan ilk aşama. */
export const GATES = {
  script: "cast",
  concept: "voice",
  /**
   * Önizleme onayı (4 Kas, kullanıcı: "render'a otomatik geçmesin, benden onay alsın"): çekimler, önizleme kareleri ve
   * timeline hazır olunca render'dan önce durulur; yapımcı çekimleri inceler, beğenmediğini notla yeniden oluşturur.
   */
  preview: "render",
} as const satisfies Record<string, Stage>;
export type Gate = keyof typeof GATES;

/** Videoda sahne olacak hazır resim; `note` nerede kullanılacağını söyleyen kısa istektir. */
export interface SceneImageInput {
  itemId: string;
  note?: string;
}

/** Bir çekimin yerine geçen galeri resmi. `about` yönetmene giden tariftir (istek, ad, çizim tarifi). */
export interface ShotImage extends AssetRef {
  itemId: string;
  /** cover: ekranı doldurur (biçimi videoya yakın); contain: kırpılmadan sığar. */
  fit: "cover" | "contain";
  about?: string;
}

/** Videoya seçilen ses: `providerId` servis ve model (ağ geçidi kimliği), `voiceId` yalnız o servisin ses adı (boş: servisin varsayılanı). */
export interface VoiceChoice {
  providerId: string;
  voiceId?: string;
}

export interface EpisodeInput {
  fontChoice?: FontChoice;
  topic: string;
  lang: string;
  targetSec: number;
  tier: BudgetTier;
  styleHint?: string;
  /** Kaydedilmiş, değişmez özel stil kimliği. */
  customStyleId?: string;
  /** animated: her çekim AI video · mixed: aiClipRatio kadarı · still: sadece hareketlendirilmiş resim. */
  motionMode?: MotionMode;
  look?: VideoLook;
  motionBrief?: string;
  /** mixed modda AI video oranı. */
  aiClipRatio: number;
  /**
   * Kullanıcının yazdığı harcama sınırı (USD); onay sayılır. Yoksa ilk fiyatı bilinen ücretli çağrıdan önce tutar
   * sorulur (`EpisodeState.costApproval`).
   */
  budgetUsd?: number;
  /** Video preset işinde isteğe bağlı sabit i2v sağlayıcısı. */
  providerId?: string;
  /** "Olmazsa denenecek": bu bölümün klip yedekleri; doluysa görevin sırası yerine geçer. */
  fallbackProviderIds?: string[];
  agentModels?: AgentModelOverrides;
  /** TTS ses kimliği (sağlayıcıya özgü). */
  voiceId?: string;
  /** Elle seçilmiş ses: varsa bütün sahneler ve yeniden seslendirmeler yalnız onunla yapılır; `voiceId` kullanılmaz. */
  voiceChoice?: VoiceChoice;
  /** true: onay kapılarında durma (CLI varsayılanı). Stüdyo false kullanır. */
  autoApprove?: boolean;
  /** Vektör modunda çizgi stili (kalın kontur, konturksuz, el çizimi, mürekkep). */
  /** Çizgi stili; verilmezse stil paketinin çizgi stili. */
  lineStyle?: LineStyle;
  /** Seri adı: bölümler seriye göre gruplanır, seri stil paketini ve karakterlerini paylaşır. */
  series?: string;
  /**
   * Bölüm bir seri kaydından açıldıysa hangi kurulumdan (kadro, ses, ayarlar bölüme kopyalanmıştır). Kayıt sonradan
   * değişse de bölüm değişmez.
   */
  seriesSetup?: { id: string; version: number; setting?: string };
  /** Stil paketi: "auto" (varsayılan, konuya göre ajan seçer), "custom" (serbest sanat yönetmeni) ya da paket kimliği. */
  stylePack?: string;
  /** Kare kalite kontrolü (görsel model). Varsayılan açık; false ile kapatılır. */
  qa?: boolean;
  /**
   * Gerçeklik denetimi: gerçek bir özne referans görsellerine sadık mı. Varsayılan açık; false ile geçici kapatılır
   * (tanınırlık denetimi her zaman açıktır).
   */
  realism?: boolean;
  /**
   * Vektör modunda yürüyen karakterlere yan görünüş çizilir (karakter başına bir tasarımcı + kapı çağrısı, kütüphanede
   * saklanır); yürürken o çizime döner. Varsayılan kapalı (ek Claude maliyeti).
   */
  sideViews?: boolean;
  /**
   * 3D sahne (world modu, 28 Kas): vektör bölümü three.js ile çizilir; karakterler 3D figür, kamera her çekimde hareket
   * eder (video world.ts). Açıkken her insan karakterin figür tarifi hazırlanır (paketin figürü yoksa mat yüzey).
   */
  world?: boolean;
  /**
   * Vektör modunda çok kullanılan odalara ters açı çizilir (oda başına bir tasarımcı + kapı çağrısı, en çok 3,
   * kütüphanede saklanır); aynı odada art arda gelen çekimler iki açı arasında gider. Verilmezse açık.
   */
  reverseViews?: boolean;
  /**
   * Vektör modunda her mekâna döneme uygun, yere basan en çok iki set eşyası seçilir ve çizilir (kare aşamasında bir
   * set düzenleyici çağrısı + eşya başına tasarımcı ve kapı); kod onları o mekânın geniş/orta çekimlerinde eylemin
   * arkasına koyar (@ys/video setDressing). Verilmezse açık.
   */
  setDressing?: boolean;
  /**
   * Altyazı videoya gömülsün mü. Verilmezse (eski bölümler, CLI) gömülür; Stüdyo formu açıkça seçtirir. Her durumda
   * videonun yanına .srt yazılır (YouTube'a ayrı altyazı olarak yüklenebilir).
   */
  captions?: boolean;
  /**
   * Vektör modunda animasyonlara kareye kilitli efekt sesi (kelime oturması, daktilo, sayaç, pıt, vınlama, kalem):
   * koddan sentezlenir, API yok. Verilmezse açık.
   */
  sfx?: boolean;
  /**
   * Arka plan müziği: koddan sentezlenir (API yok), bölümleri çekimlerin renk havasından, anlatımda kısılır.
   * Verilmezse açık.
   */
  music?: boolean;
  /** Yatay bölümden dikey Short (paketin seçtiği 20–60 sn) yerelde render edilir. Verilmezse açık. */
  short?: boolean;
  /**
   * Karakter bankasından ekrandaki sunucu (kütüphane kimliği): kadroya yeniden çizilmeden girer, anlatımı o konuşur;
   * yönetmen onu çekimlerin çoğuna koyar. Yalnız vektör modunda.
   */
  presenter?: string;
  /** Karakter bankasından kadroya eklenen karakterler (kütüphane kimlikleri); yönetmen uygun sahnelerde kullanır. */
  bankCast?: string[];
  /**
   * Kimlik kartı hazır karakterler (SharedCharacter kimlikleri): gerçekçi (raster) modda kadroya yeniden çizilmeden girer,
   * her karede kartın görselleri referans olur. Vektör modunda kullanılmaz (orada `bankCast` vardır).
   */
  cardCharacters?: string[];
  /** Videoda sahne olacak hazır resimler (galeri kimlikleri, en çok 6; scene-images.ts). Yalnız konudan yazılan videoda. */
  sceneImages?: SceneImageInput[];
  /**
   * Footage modu (22 Kas): kullanıcının kendi videolarından ve resimlerinden dikey Short. Verilince stil, kadro,
   * konsept ve kare aşamaları atlanır; kurgu ajanı parçaları seçer (footage.ts).
   */
  footage?: FootageInput;
  /**
   * YouTube analizi (22 Kas): verilen videonun sahne günlüğü, kesilecek yerleri ve Short adayları. Analiz bölümü render
   * etmez; seçilen adaylar ayrı footage Short bölümleri olur (youtube.ts).
   */
  youtube?: YoutubeInput;
  /**
   * Hareketli grafik filmi (22 Kas): insan figürü ve çizim olmadan, yazı, veri, diyagram, kart, parçacık ve 3D nesneden
   * koddan çizilen film (motion.ts). Verilince stil, kadro, konsept, kare, kesim ve inceleme aşamaları atlanır.
   */
  motion?: MotionInput;
  /** Bu Short bir YouTube analizinin adayından üretildi (Stüdyo analize ve videodaki yerine bağlar). */
  fromYoutube?: { analysis: string; candidate: string; url: string };
  /**
   * Diyaloglu video (yalnız vektör modunda): konuşanlar ve kullanıcının yazdığı replikler. Verilince hikâye ve senaryo
   * ajanları çalışmaz; senaryo bu repliklerden kurulur (dialogue.ts) ve her replik konuşanın sesiyle okunur.
   */
  dialogue?: DialogueInput;
  width: number;
  height: number;
  fps: number;
}

export interface DialogueSceneInput {
  location?: string;
  lines: { speaker: string; text: string; note?: string }[];
}

export interface DialogueInput {
  speakers: DialogueSpeaker[];
  scenes: DialogueSceneInput[];
  elements?: DialogueElement[];
  /** Replikler arası sessizlik tercihi; yoksa "normal". */
  tempo?: SeriesTempo;
}

/** Senaryo sahnesi; diyalogda `narration` repliklerin birleşimidir. */
export type ScriptScene = ScriptOut["scenes"][number] & { lines?: DialogueLine[] };
export type EpisodeScript = { scenes: ScriptScene[] };

/** Birleştirilmiş sahne sesindeki bir replik: kimin, hangi sesle, ne okuduğu (yalnız değişen replik yeniden üretilir). */
export interface VoicedLine {
  id: string;
  speaker: string;
  text: string;
  spoken?: string;
  voice: VoicePick;
}

export interface SceneVoice {
  key: string;
  mimeType: string;
  durationMs: number;
  /** Sahne içi kelime zamanlamaları (sahne başına göre). */
  words: WordTiming[];
  /** true: sağlayıcı zamanlama vermedi, harf sayısına göre tahmin edildi. */
  estimatedTiming: boolean;
  /** Seslendirilen metin: senaryo değişince eski ses kullanılmasın (yoksa eski kayıt, yeniden üretilmez). */
  text?: string;
  /** TTS'e giden okunuşlu metin, yazılıştan farklıysa (pronounce.ts). */
  spoken?: string;
  /** Üretimde kullanılan editör sözlüğü sürümü ve birleşik kuralların parmak izi. */
  pronunciation?: { revision: number; fingerprint: string };
  /** Diyalog: sahne sesini oluşturan replikler; kelimelerin `speaker`'ı konuşanın kimliğidir. */
  lines?: VoicedLine[];
}

export interface PlannedShotState {
  intent?: ShotIntent;
  id: string;
  sceneId: string;
  /** footage: kullanıcının videosundan kesilmiş parça (footage modu); motion_graphic: hareketli grafik filminin sahnesi (motion modu). */
  kind: "still_motion" | "ai_clip" | "footage" | "motion_graphic";
  /** Bölüm başına göre. */
  startMs: number;
  endMs: number;
  description: string;
  imagePrompt: string;
  motionPrompt: string;
  camera: "push_in" | "pull_out" | "pan_left" | "pan_right" | "static";
  /** Eski planlarda yok; yoksa "none". */
  ambience?: Ambience;
  /** Vektör modunda sahne tarifi; varsa kare/klip üretilmez. */
  vector?: VectorShot;
  characterIds?: string[];
  locationId?: string;
  /** Yönetmenin bu çekim için seçtiği hazır resmin sıra numarası (`input.sceneImages`, 1'den). */
  sceneImage?: number;
}

export interface EpisodeReview {
  at: string;
  /** Kontrol listesi rubriğinin sürümü (REVIEW_RUBRIC); eski, tek genel puanlı incelemelerde yok. */
  rubric?: number;
  /** Kare başına kayıt; kontrol listeli incelemede `checks` maddelerin kanıtı ve kararıdır, puanı kod hesaplar. */
  shots: Record<string, ShotReviewRecord>;
  /** Bu incelemede çıkan genel kurallar (deftere de yazılır). */
  lessons: { target: LessonTarget; rule: string }[];
}

export interface FrameQa {
  score: number;
  issues: { type: string; detail: string }[];
  /** Kaç kez çizildi (1 = ilk deneme kabul edildi). */
  attempts: number;
  passed: boolean;
  /** Denetçinin yeniden çizim için önerisi. */
  fix?: string;
  /** Kimlik kartlı karakterlerin karedeki kimlik puanları (gerçekçi mod); `score` bunların en düşüğüyle sınırlanır. */
  identity?: { name: string; present: boolean; score: number }[];
  /** Denetim yapılamadıysa nedeni (ajan hatası, görsel çok büyük…). */
  skipped?: string;
}

export interface AssetRef {
  key: string;
  mimeType: string;
}

/** Bir karenin referans planının özeti (ShotRefPlan.summary ile aynı). */
export interface RefPlanSummary {
  mode: "single" | "sheet" | "shared-sheet";
  limit: number;
  sent: number;
  items: string[];
  locationDropped: boolean;
}

/** Yapımcının eklediği kadro üyesi. `sceneId` yönetmene "bu sahnede mutlaka göster" denen sahnedir. */
export interface AddedCast {
  id: string;
  kind: CastAddKind;
  name: string;
  description: string;
  sceneId: string;
  /** Kütüphaneden eklenen çizgi karakterin SVG anahtarı. */
  key?: string;
  /** Kimlik kartlı karakter (Animasyon ve Gerçekçi). */
  characterId?: string;
}

export interface ConceptState {
  /** Karakter/mekân kimliği → aday görseller. */
  candidates: Record<string, AssetRef[]>;
  /** Karakter/mekân kimliği → seçilen referans görsel. */
  selected: Record<string, AssetRef>;
  /** Kaçıncı aday turu (yeniden üretimlerde seed değişsin diye). */
  round?: number;
  /** Seçilen referanslarla üretilmiş deneme kareleri. */
  previews?: (AssetRef & { caption: string })[];
  /** "Hareketi dene": ilk sahnenin karesinden üretilen tek klip. */
  trial?: AssetRef;
}

/** Bir aşamanın son çalışmasının zamanlaması (maliyet, defterden aşamaya göre toplanır). */
export interface StageStat {
  startedAt: string;
  endedAt?: string;
  durationMs?: number;
}

/** Bölüm veya iş günlüğünün bir satırı; CLI'dan da Stüdyo'dan da çalışsa kalıcıdır. */
export interface ActivityEntry<TStage extends string = Stage> {
  at: string;
  stage?: TStage;
  level: "stage" | "info" | "warn" | "error";
  /** Türkçe metin (CLI, eski kayıtlar). */
  msg: string;
  /** Çevrilebilir mesaj: varsa Stüdyo bunu seçili dilde gösterir. */
  text?: Msg;
  /** Varsa kullanılan sağlayıcı kimliği. */
  provider?: string;
  /** Varsa kullanılan model kimliği. */
  model?: string;
  /** İşlem süresi (ms). */
  durationMs?: number;
  /** Maliyet (tam sayı mikro-dolar). */
  costMicros?: number;
}

/** Üretim (work) günlük satırı; tüm work türleri aynı yapıyı paylaşır. */
export type WorkActivityEntry = ActivityEntry<string>;

/** Durumda tutulan günlük satırı sınırı (state.json büyümesin). */
export const ACTIVITY_LIMIT = 400;

export interface EpisodeError {
  stage: Stage;
  message: string;
  /** Çevrilebilir hata metni (varsa Stüdyo bunu seçili dilde gösterir). */
  text?: Msg;
  at: string;
}

export interface EpisodeState {
  fonts?: ResolvedTypography;
  id: string;
  createdAt: string;
  input: EpisodeInput;
  done: Partial<Record<Stage, string>>;
  stats?: Partial<Record<Stage, StageStat>>;
  /** Pipeline'ın son kaydı; çalışan bir aşama uzun süre güncellenmezse süreç düşmüş demektir. */
  heartbeatAt?: string;
  stoppedAt?: string;
  /** Son günlük satırları (en yeni sonda). */
  activity?: ActivityEntry[];
  /** Render ilerlemesi (0–100); sadece render sürerken anlamlı. */
  renderPct?: number;
  /** Son başarısız aşama; stüdyo sunucusu yeniden başlasa da görünür kalsın diye durumda tutulur. */
  lastError?: EpisodeError;
  /** Bölümün anlatıcı sesini üreten sağlayıcı; sahneler arasında ses karışmasın diye sabitlenir. */
  voiceProviderId?: string;
  /** Sağlayıcının çıktıyı etkileyen ayarı (örn. karttaki ses); yarıda kalan bölümde değişirse iki ses karışır, uyarılır. */
  voiceSalt?: string;
  approvals?: Partial<Record<Gate, string>>;
  /** Pipeline bir onay kapısında durduysa hangisi; "cost": harcama onayı bekleniyor (yeni bir kapı değildir). */
  waitingFor?: Gate | "cost";
  /** Sorulan ve henüz onaylanmamış tutar. */
  costRequest?: CostRequest;
  /** Verilen harcama onayı; tavanı `approvalCapMicros` hesaplar. */
  costApproval?: CostApproval;
  /** Ayrı onay bekleyen deneme klibinin onayı: resim ya da çekim klibi onayı sayılmaz, deneme bitince silinir. */
  trialApproval?: CostApproval;
  agentCostUsd: number;
  style?: StyleBibleOut;
  story?: StoryOut;
  script?: EpisodeScript;
  /**
   * Son elle anlatım düzenlemesi: tam durum parmak izi eşleşirse kayıtlı önceki sürüme dönülebilir. count: bu senaryoda
   * kaç elle düzeltme yapıldı (notla yeniden yazma ve dil değişimi bunların gideceğini söyler); eski kayıtlarda yok, 1 sayılır.
   * sceneId: düzeltilen sahne (Senaryo durağı "Geri al"ı o satırda gösterir); eski kayıtlarda yok.
   */
  narrationEdit?: { id: string; at: string; sceneId?: string; count?: number };
  /** Elle düzenlenen sahnede görsel tarifin yazıldığı anlatım (narration-intent.ts): anlatılan değiştiyse tarif gönderilmez. */
  intentSources?: Record<string, { narration: string; intent: string }>;
  /** Yapımcının "notla yeniden yaz" notu: senaryo aşaması mevcut senaryoyu bu notla yeniden yazdırır, sonra siler. */
  scriptNote?: string;
  /** Doktordan önce kaydedilen senarist taslağı (girdilerin parmak iziyle); senaryo aşaması bitince silinir. */
  scriptDraft?: { sig: string; script: ScriptOut };
  cast?: CastOut;
  /** Kadro kimliği (c1…) → kimlik kartlı karakterin kaydı (SharedCharacter kimliği); kare referansları karttan gelir. */
  cardCast?: Record<string, string>;
  /** Çekim kimliği → kare referansının nasıl kurulduğu (hangi kart görselleri, sınır, sayfa mı); Stüdyo çekim kartında gösterir. */
  refPlans?: Record<string, RefPlanSummary>;
  concept?: ConceptState;
  voice?: Record<string, SceneVoice>;
  /** Konuşma kayıtlarının ayrı denetimi; tam rapor normal yoklama yanıtına eklenmez. */
  voiceAudit?: VoiceAuditSummary;
  /**
   * Yabancı terimlerin seslendirmedeki okunuşu (yazılış → okunuş): telaffuz ajanının bulduğu ya da elle düzeltilen;
   * yerleşik sözlüğün (pronounce.ts LEXICON) üstüne yazar.
   */
  pronunciations?: Record<string, string>;
  /** Ajanın öğrenilmiş kayıtlarından ayrı, editörün bölüm tercihi (en yüksek öncelik). */
  pronunciationOverrides?: Record<string, string>;
  /** İncelenmiş değişiklik: üretimden önce editör kuralları tekrar değişirse yeni önizleme gerekir. */
  pronunciationPlan?: { revision: number; rulesFingerprint: string; scenes: string[]; at: string };
  shotPlan?: ShotPlanOut;
  /**
   * Yarıda kalan vektör çekim planı: sahne → (girdilerin parmak izi, çekimler). Aşama düşerse ödenmiş sahne planları
   * kaybolmasın; girdisi değişmeyen sahne devamda yeniden planlanmaz. Aşama bitince silinir.
   */
  shotPlanDraft?: Record<string, { sig: string; shots: ShotPlanOut["scenes"][number]["shots"] }>;
  shots?: PlannedShotState[];
  /** Footage modu: kaynak başına örneklenen kareler ve konuşma dökümü (story aşaması). */
  footageScan?: Record<string, FootageScan>;
  /** Footage modu: kurgu (script aşaması, onaydan önce). */
  footagePlan?: FootagePlan;
  /** Footage modu: hedefe ve ses süresine oturtulmuş parçalar (shots aşaması). */
  footageCuts?: FootageCut[];
  /** Footage modu: kesilmiş parçaların depo anahtarları; parmak izi değişmeyen parça yeniden kesilmez (clips aşaması). */
  footageAssets?: FootageAssets & { sig: Record<string, string> };
  /** Footage modu: parça başına kadraj denetimi (clips aşaması); özne kesildiyse düzeltilen odak ve kadraj. */
  footageCheck?: Record<string, { verdict: "ok" | "subject_cut" | "empty"; evidence: string; fixed?: { focusX: number; fit: "cover" | "contain" } }>;
  /** YouTube analizi: indirme, döküm, sahneler, pencere analizleri ve rapor. */
  youtube?: YoutubeState;
  /** Motion modu: yönetmenin kod kurallarından geçmiş filmi (senaryo aşaması). */
  motionFilm?: MotionFilm;
  /** Anlatıma göre vuruşla uzatılmış film (çekim aşaması); timeline bundan kurulur. */
  motionTimed?: MotionFilm;
  /** Filmin kod denetimi (kalan bulgular). */
  motionLint?: FilmIssue[];
  /** Yapımcının "notla yeniden yaz" notu: senaryo aşaması önceki filmi bu notla düzelttirir, sonra siler. */
  motionNote?: string;
  keyframes?: Record<string, AssetRef>;
  /** Human-selected real archive inserts; original generated shots stay available for restoration. */
  archives?: Record<string, ArchiveImage>;
  /**
   * Çekim → onun yerine gösterilen galeri resmi: videoya verilen hazır resimler ve Önizleme'de seçilenler. Resim çizilmez,
   * klibe çevrilmez, denetlenmez. Aynı çekimde arşiv görseli varsa o öne geçer (`shotInsert`).
   */
  shotImages?: Record<string, ShotImage>;
  /** "Böyle kalsın" denen çekim/sahne kimlikleri (plan §6.5): yalnız düzeltilecekler listesini kısaltır, barajı değiştirmez. */
  acceptedWeak?: string[];
  /** Sahne başına "sesi yenile" sayısı: seslendirmeye seed olarak gider, yoksa aynı istek önbellekten aynı sesi döndürürdü. */
  voiceRedraws?: Record<string, number>;
  /** "Sesi yenile" sonrası: çekim aşaması yeniden planlamaz, bu anlatımın planını yeni sese yerleştirir (`narrationKey`). */
  retime?: string;
  /** İnceleme aşamasının çekim kareleri (stüdyo küçük resmi de bunlar). */
  stills?: Record<string, AssetRef>;
  /** Manim tahtaları: çekim → saydam WebM'in depo anahtarı (timeline aşamasında üretilir). */
  mathBoards?: Record<string, string>;
  /** Render sonrası inceleme sonucu. */
  review?: EpisodeReview;
  /** Yayın paketi (package aşaması): yüklemeye hazır metinler; açıklama bölüm satırları ve hashtag'lerle birlikte. */
  package?: {
    title: string;
    thumbnailText: string;
    description: string;
    tags: string[];
    /** Short'a kesilecek sahne aralığı (dahil) ve başlığı; eski paketlerde yok. */
    short?: { from: string; to: string; title: string };
    at: string;
  };
  /** Dikey Short (short aşaması): videonun yanındaki dosya, başlık, sahneler ve süre. */
  short?: { path: string; title: string; scenes: string[]; sec: number; at: string; exportId?: string; audit?: RenderAuditSummary; auditRanges?: { id: string; startSec: number; endSec: number }[] };
  /** Render öncesi taslak kontrolü: ortalama puan ve yeniden planlanan sahneler. */
  draftReview?: EpisodeReview & { avg: number; revisedScenes: string[] };
  /**
   * Animasyon denetimi (@ys/video/lint): ilk bakışta bulunan görünür hata sayısı, yeniden planlanan sahneler ve son
   * plandaki bulgular (replan: false olanları render kodla düzeltir).
   */
  lint?: { found: number; revisedScenes: string[]; issues: LintIssue[] };
  /** Senaryo doktorunun düzelttiği sorunlar (bölümler arası öğrenme için saklanır). */
  scriptNotes?: string[];
  /** Vektör modunda çekimlerin kullandığı nesneler: kimlik → tarif ve çizildiyse SVG anahtarı. */
  vectorProps?: Record<
    string,
    {
      description: string;
      key?: string;
      kind?: "prop" | "background";
      map?: MapSpec;
      flag?: FlagSpec;
      reference?: string;
      /** Kalite kapısı bu tarifi reddetti: yönetmene sunulmaz, yeniden çizilmez (insan kararı ya da yeni tarif gerekir). */
      rejected?: boolean;
      /** Ana nesne (birden çok çekimde) reddedildi ve sade, ikon gibi bir çizimle bir kez daha denendi. */
      retried?: boolean;
      /** Set eşyası: bu mekânı döşer (set düzenleyici seçti, yönetmene sunulmaz; yerleşimi kod yapar). */
      set?: string;
      /** Kadrodaki nesnenin adı (Kadro durağındaki kart); yönetmenin uydurduğu nesnede yoktur. */
      name?: string;
    }
  >;
  /** Yapımcının Kadro durağında eklediği kişi, yer, eşya ya da kayıtlı karakter (yeniden casting'te korunur). */
  added?: AddedCast[];
  /** Kadro durağında istenen yeniden çizim ya da ekleme: konsept aşaması yalnız onu çizer (`only`), bitince silinir. */
  castDraw?: { id: string; note?: string; only: boolean };
  /** Kadro üyesi başına yeniden çizim sayısı: yeni seed ya da yeni kütüphane anahtarı. */
  castRounds?: Record<string, number>;
  /** Kartlı karaktere sonradan bağlanan kadro üyesinin kart görseli: başka aday seçilirse bağ kalkar. */
  cardKeys?: Record<string, string>;
  /**
   * Set düzenleyicinin döşediği mekânlar: mekân kimliği → set eşyalarının kimlikleri (vectorProps'ta; boş liste: o
   * yerde yere basan bir şey durmaz). Kayıtlı mekân yeniden sorulmaz.
   */
  sets?: Record<string, string[]>;
  /**
   * Yürüyen karakterlerin yan görünüşleri (input.sideViews): karakter kimliği → ön çizimden türeyen SVG anahtarı;
   * ok false: kapıdan geçemedi (karakter önden yürür, aynı ön çizim için yeniden çizilmez).
   */
  sideViews?: Record<string, { key: string; ok: boolean }>;
  /**
   * Odaların ters açıları (input.reverseViews): arka plan kimliği → asıl çizimden türeyen SVG anahtarı; ok false:
   * kapıdan geçemedi (oda tek açıdan görünür, aynı çizim için yeniden çizilmez). Çekimler `<oda>~rev` ile kullanır.
   */
  backgroundViews?: Record<string, { key: string; ok: boolean }>;
  /** Seçili karakterlerin 3D figür önizlemesi (3D paketler): SVG anahtarı → PNG anahtarı; Stüdyo konsept kartında. */
  figurePreviews?: Record<string, string>;
  /** Kalite kapısı sonuçları (varlık anahtarı → sonuç); reddedilenler de görünür. */
  assetChecks?: Record<string, AssetCheck>;
  /** Elle istenen yeniden çizim sayısı (çekim başına); seed olarak kullanılır. */
  redraws?: Record<string, number>;
  /**
   * Notla yeniden oluşturulacak sahneler (Stüdyo → Çekimler, vektör): sahne → yapımcının notu (boş olabilir), işaret
   * edilen çekimler ve o çekimlerin inceleme bulguları. Kare aşaması yalnız bunları yeniden planlatır, sonra siler.
   */
  replans?: Record<string, { note: string; shots: string[]; findings?: string[]; at: string }>;
  /** Çekim başına kare denetimi sonucu. */
  qa?: Record<string, FrameQa>;
  clips?: Record<string, AssetRef & { durationSec: number; providerId?: string }>;
  timeline?: Timeline;
  /**
   * Bu durumdan önceki çalışan taslak saklı duruyor (draft.ts): yeni taslak (rendered ise yeni video da) çıkana dek
   * izlenebilir ve "vazgeç" ile ona dönülür. file: saklandığı sürümün dosyası (versions.ts); yoksa eski
   * `kept-draft.json`.
   */
  keptDraft?: { at: string; rendered?: true; file?: string };
  /** thumbnail: videonun yanındaki küçük resim (1280×720 JPEG), üretilebildiyse. */
  styleReference?: StyleReference;
  render?: { path: string; at: string; exportId?: string; thumbnail?: string; research?: ResearchSnapshotSummary; audit?: RenderAuditSummary; auditRanges?: { id: string; startSec: number; endSec: number }[]; typography?: Timeline["typography"]; styleReference?: StyleReference; styleSampling?: ReturnType<typeof styleSamples>; styleComparison?: StyleComparison; archiveSources?: { shotId: string; source: ArchiveCandidate; key: string; originalSha256?: string; downloadedAt?: string }[] };
}

/** Çekimin çizilen görselinin yerine geçen hazır görsel: arşiv ya da galeri resmi. */
export const shotInsert = (state: Pick<EpisodeState, "archives" | "shotImages">, shotId: string): AssetRef | undefined =>
  state.archives?.[shotId] ?? state.shotImages?.[shotId];

/** Bu aşamaya geçmek için gereken onay (varsa). */
export function gateBefore(stage: Stage): Gate | undefined {
  return (Object.keys(GATES) as Gate[]).find((g) => GATES[g] === stage);
}

/**
 * Render öncesi denetimde 8 barajını geçemeyen sahneler (yalnız kontrol listeli taslak incelemesi, denetim açıkken).
 * Saklanmaz, her seferinde çekimlerden ve kayıtlardan hesaplanır: yeniden plan ya da silinen kayıt listeyi hemen değiştirir.
 */
export function draftBelow(state: EpisodeState): SceneBelow[] {
  if (state.input.qa === false || !state.shots) return [];
  return scenesBelow(state.shots, state.draftReview);
}

/** Düzeltilecekler listesinde belli bir çekime ait olmayan satırın (ör. videonun ses düzeyi) kimliği. */
export const VIDEO_FIX = "video";
/** Araştırma iddiası satırının kimlik öneki: aynı sahnenin ses satırından ayrı kabul edilir. */
export const CLAIM_FIX = "claim:";

export function isApproved(state: EpisodeState, gate: Gate): boolean {
  // YouTube analizinde onaylanacak bir şey yok: rapor biter, Short'lar kendi bölümlerinde onaylanır.
  if (state.input.youtube) return true;
  // Footage modunda konsept (karakter/mekân seçimi) yok: kapı kendiliğinden geçer.
  if (gate === "concept" && (state.input.footage || state.input.motion)) return true;
  // Barajı geçemeyen sahne varken render otomatik onaylanmaz: yapımcı ya yeniden oluşturur ya da bilerek onaylar (12 Kas).
  if (gate === "preview" && draftBelow(state).length) return Boolean(state.approvals?.preview);
  return Boolean(state.input.autoApprove || state.approvals?.[gate]);
}

export function motionModeOf(input: EpisodeInput): MotionMode {
  return input.motionMode ?? (input.aiClipRatio > 0 ? "mixed" : "still");
}

/** Bölümün çizgi stili: kullanıcı seçtiyse o, yoksa stil paketininki. */
export function lineStyleOf(state: Pick<EpisodeState, "input" | "style">): LineStyle {
  return state.input.lineStyle ?? state.style?.lineStyle ?? stylePackOf(state.style?.pack)?.lineStyle ?? "outline";
}
