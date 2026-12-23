import type { GalleryMedia, WorkKindId } from "@ys/core";

/**
 * Kütüphane (15) birleşik listesi. Videolar ve karakterler galeri kaydı değildir (plan §7.3): sunucu okurken galeri
 * satırlarını bitmiş video özetleriyle ve karakter kayıtlarıyla birleştirir. Tarayıcı bu dosyadan yalnız tür alır.
 */

/** Altı tür çipi; "all" hepsi. */
export const LIBRARY_KINDS = ["all", "video", "photo", "character", "game-asset", "model3d"] as const;
export type LibraryKind = (typeof LIBRARY_KINDS)[number];
export const LIBRARY_SORTS = ["new", "old", "name"] as const;
export type LibrarySort = (typeof LIBRARY_SORTS)[number];
/** Proje süzgecinde "hiçbir projede değil". */
export const NO_PROJECT = "none";
/** Bir sayfadaki kart sayısı (kaydırınca bir sonraki sayfa gelir). */
export const LIBRARY_PAGE = 24;

/** Adreste ve uçta aynı adlarla taşınan süzgeçler (`/library?…`, `GET /api/gallery?view=library&…`). */
export interface LibraryQuery {
  kind: LibraryKind;
  /** Başlık, tarif, karakter ve proje adında arar. */
  q?: string;
  /** Boş: hepsi; `none`: projesiz; yoksa proje kimliği. */
  project?: string;
  sort: LibrarySort;
  /** "Süz" menüsü. */
  character?: string;
  style?: string;
  series?: string;
  from?: string;
  to?: string;
  /** Yalnız yüklenen resimler. */
  uploads?: boolean;
  /** Karakterlerin görünüm resimlerini de göster (varsayılan: karakter tek kart). */
  views?: boolean;
  /** Bir önceki sayfanın son kartı: `<sıralama anahtarı>:<kimlik>`. */
  cursor?: string;
}

/** Kartın türü: galeri çıktısı, bitmiş video ya da karakter kaydı. */
export type LibraryEntryType = "item" | "video" | "character";

export interface LibraryEntry {
  /** Liste içinde tek: galeri kimliği, `video~<bölüm>` ya da `character~<karakter>`. ZIP ucu da bunu alır. */
  uid: string;
  type: LibraryEntryType;
  kind: WorkKindId;
  id: string;
  title: string;
  at: string;
  /** Kart resmi (adres). */
  image?: string;
  /** Resim kırpılmadan sığdırılsın (oyun varlığı, çizim). */
  contain?: boolean;
  href: string;
  /** Göründüğü projelerin kimlikleri. */
  projects: string[];
  /** Projeye bağlama hedefi; yoksa bağlanamaz (iş kaydı olmayan eski video). */
  link?: { type: "item" | "work" | "character"; id: string };
  /** Tek dosya indirme; yoksa ZIP ile iner (karakter). */
  download?: { href: string; name: string };
  media?: GalleryMedia;
  /** Videoda kullanılabilir: fotoğraf resmi ya da karakter. */
  usable: boolean;
  /** Video aracının karakter kimliği (çizgi çizimi); yoksa karakterin kendi kimliği gider. */
  video?: string;
  /** Silinebilir mi: bitmiş video (iş kaydıyla birlikte). */
  remove?: { id: string; projectId?: string };
}

export interface LibraryPage {
  entries: LibraryEntry[];
  /** Sonraki sayfanın imleci; son sayfada null. */
  next: string | null;
  total: number;
}

export interface LibraryOptions {
  projects: { id: string; name: string }[];
  characters: { id: string; name: string }[];
  styles: string[];
  series: string[];
}

export interface LibraryData extends LibraryPage { options: LibraryOptions }
