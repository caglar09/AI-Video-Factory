import type { WorkKindId } from "@ys/core";
import type { SeriesRecord } from "@ys/core/series";
import type { VideoLook } from "@ys/core/look";
import type { VideoPresetId } from "@ys/core/video-presets";
import type { SeriesSummary, VoiceService } from "@ys/pipeline/light";
import type { MotionChoice } from "../../ui/kit/motion-choice";
import type { CharacterBox } from "../../ui/kit/character-boxes";
import type { ProjectChoice } from "../../ui/kit/project-switch";
import type { RefItem } from "../../ui/kit/reference-drop";
import type { DialogueDraft } from "../../lib/dialogue-draft";
import type { ReturnRequest } from "../../lib/return-to";
import type { CastCharacter } from "../series/types";
import type { CustomStyleOption } from "../../ui/kit/style-picker";

export type PhotoAspect = "16:9" | "9:16" | "1:1";
export type PhotoSize = "small" | "medium" | "large";

/** Seçicideki proje ve panele dolacak varsayılanları (§7.14). */
export interface StudioProject extends ProjectChoice {
  defaultStylePackId?: string;
  defaultCustomStyleId?: string;
  defaultCharacterIds?: string[];
  aspect?: PhotoAspect;
  lang?: string;
  voiceId?: string;
  look?: VideoLook;
}

/** Karakterin çizgi çizimi: çizgi videoda kadro bu kimlikle seçilir; aynı videoda yalnız aynı stil ve çizgi olur. */
export interface StudioDrawing { id: string; pack: string; lineStyle: string; image: string; mascotOf: string[] }

/** Karakter kutusu ve kullanılabilir mi (önden görünümü var mı; §7.8). `order` son kullanım sırasıdır. */
export interface StudioCharacter extends CharacterBox {
  usable: boolean;
  order: number;
  drawn?: StudioDrawing;
  /** Karakterin kayıtlı stili: seçilince fotoğraf ve oyun varlığı panellerinde ön seçilir. */
  style?: string;
  customStyleId?: string;
}

/** Panelin alanları; taslakta saklanan değerler bunlardır (useDraft). */
export interface PhotoValues extends Record<string, unknown> {
  prompts: string[];
  characterIds: string[];
  refs: RefItem[];
  aspect: PhotoAspect;
  /** Stil paketi; "auto" stilsiz demektir. */
  style: string;
  customStyleId?: string;
  count: number;
  size: PhotoSize;
  improve: boolean;
  styleLock: boolean;
  /** Kullanıcı stili ya da sıkı bağlılığı kendisi seçti: karakterin stili bunun üstüne yazmaz. */
  styleChosen?: boolean;
  lockChosen?: boolean;
  /** Harcama sınırı yazısı; boş "Sınır yok". */
  limit: string;
  model: string;
  backups: string[];
  improveModel: string;
}

/** Adresle gelen bir kerelik dolgu: örnek, "Buna benzer üret" (önceki işin girdisi), dönüşte seçilen karakter, örnek resim. */
export interface PhotoPrefill { values?: Partial<PhotoValues>; picks?: string[] }

/** Videonun başlangıcı: konu, kendi çekimlerin, YouTube videosu, yazı ve grafik, hazır diyalog. */
export type VideoSource = "topic" | "footage" | "youtube" | "motion" | "dialogue";
export type VideoAspect = PhotoAspect;
/** Bekleme alanına yüklenmiş dosya (`POST /api/footage`). `gallery`: Kütüphane'den eklendiyse öğenin kimliği. */
export interface UploadedFile { key: string; name: string; gallery?: string }

/** Video panelinin alanları; bütün kaynaklar aynı taslağı paylaşır, kaynak değişince ortak alanlar korunur. */
export interface VideoValues extends Record<string, unknown> {
  source: VideoSource;
  /** "Ne anlatılsın?", "Ne anlatsın?" ve filmin tarifi. */
  topic: string;
  /** Sayı alanları yazı olarak tutulur: yazarken boş kalabilir. */
  minutes: string;
  look: VideoLook;
  /** Boşsa görünümün varsayılanı. */
  motion: MotionChoice | "";
  motionBrief: string;
  ratio: number;
  characterIds: string[];
  /** Anlatan karakter (yalnız Çizgi). */
  presenter: string;
  sceneRefs: RefItem[];
  sceneNotes: Record<string, string>;
  style: string;
  customStyleId: string;
  styleHint: string;
  lineStyle: string;
  aspect: VideoAspect;
  preset: VideoPresetId;
  lang: string;
  voiceId: string;
  /** Yazı tipi seçimi (katalog kimliği; "" = otomatik) ve altyazı görünümü. */
  headingFont: string;
  bodyFont: string;
  captionLook: "" | "plain" | "bold";
  quality: "economy" | "standard" | "premium";
  limit: string;
  captions: boolean;
  music: boolean;
  sfx: boolean;
  short: boolean;
  qa: boolean;
  realism: boolean;
  sideViews: boolean;
  reverseViews: boolean;
  setDressing: boolean;
  world: boolean;
  series: string;
  model: string;
  backups: string[];
  planModel: string;
  /** Kendi çekimlerim ve grafik film: saniye. */
  sec: string;
  files: UploadedFile[];
  texts: string;
  footageNarration: boolean;
  transcribe: boolean;
  url: string;
  count: string;
  minSec: string;
  maxSec: string;
  note: string;
  colors: string;
  filmFiles: UploadedFile[];
  filmNarration: boolean;
  dialogue: DialogueDraft;
}

/**
 * Adresle gelen bir kerelik dolgu. `refs` videoda sahne olacak resimlerdir; kaynak "kendi çekimlerim" ise o dosyalara
 * eklenir. `picks` karakter ya da çizgi çizimi kimlikleridir.
 */
export interface VideoPrefill { values?: Partial<VideoValues>; picks?: string[]; refs?: RefItem[]; seriesId?: string }

/** Kaydedilmiş kendi stili ve seriler: video panelinin seçimleri. */
export interface VideoChoices { customs: CustomStyleOption[]; series: SeriesSummary[]; dialogue?: DialogueSources }

/** Diyalog kaynağının seçimleri: kayıtlı seriler, kütüphanedeki çizimler ve ses servisleri. */
export interface DialogueSources { cast: CastCharacter[]; series: SeriesRecord[]; services: VoiceService[] }

/** Karakter paneli (04, §6.7). `set`: yalnız yönler, tam set ya da `slots`'taki seçim. */
export interface CharacterValues extends Record<string, unknown> {
  name: string;
  description: string;
  distinctive: string;
  refs: RefItem[];
  set: "angles" | "full" | "custom";
  slots: string[];
  style: string;
  customStyleId?: string;
  /** "Nerede kullanacaksın?": foto ve animasyon, çizgi video. */
  photo: boolean;
  drawn: boolean;
  role: string;
  reference: string;
  lineStyle: string;
  limit: string;
  model: string;
  backups: string[];
  gateModel: string;
  guessModel: string;
  planModel: string;
  drawModel: string;
}

/** `returnTo`: başka bir panelden gelindiyse kurulan karakterle dönülecek yer (§7.8). */
/** `characterId`: önceki işin kaydı; kayıt alanları değişmediyse yeni kayıt açılmaz ("Başka modelle dene"). */
export interface CharacterPrefill { values?: Partial<CharacterValues>; returnTo?: ReturnRequest; characterId?: string }

/** Oyun varlığı paneli (§6.13). Sayı alanları yazı olarak tutulur. */
export interface GameAssetValues extends Record<string, unknown> {
  names: string[];
  assetType: "icon" | "item" | "tile" | "ui";
  style: string;
  customStyleId?: string;
  /** Serbest stil tarifi; doluysa stil çipinin yerine geçer. */
  styleText: string;
  /** Kullanıcı stili kendisi seçti: karakterin stili bunun üstüne yazmaz. */
  styleChosen?: boolean;
  perItem: string;
  characterIds: string[];
  background: string;
  description: string;
  size: string;
  padding: string;
  extrude: string;
  sheetSize: string;
  limit: string;
  model: string;
  backups: string[];
}

export interface GameAssetPrefill { values?: Partial<GameAssetValues>; picks?: string[] }

export interface Model3dValues extends Record<string, unknown> {
  prompt: string;
  refs: RefItem[];
  style: string;
  customStyleId: string;
  characterId: string;
  designModel: string;
}

export interface Model3dPrefill { values: Partial<Model3dValues> }

export interface StudioViewProps {
  tool?: "photo" | "video" | "character" | "game-asset" | "model3d";
  characterPrefill?: CharacterPrefill;
  gameAssetPrefill?: GameAssetPrefill;
  model3dPrefill?: Model3dPrefill;
  project?: string;
  /** Akışın içerik türü süzgeci (`?type=`). */
  type?: WorkKindId;
  projects: StudioProject[];
  characters: StudioCharacter[];
  video?: VideoChoices;
  prefill?: PhotoPrefill;
  videoPrefill?: VideoPrefill;
}
