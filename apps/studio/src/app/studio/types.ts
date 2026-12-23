import type { CharacterBox } from "../../ui/kit/character-boxes";
import type { ProjectChoice } from "../../ui/kit/project-switch";
import type { RefItem } from "../../ui/kit/reference-drop";
import type { StyleSamples } from "../../ui/kit/style-picker";

export type PhotoAspect = "16:9" | "9:16" | "1:1";
export type PhotoSize = "small" | "medium" | "large";

/** Seçicideki proje ve panele dolacak varsayılanları (§7.14). */
export interface StudioProject extends ProjectChoice {
  defaultStylePackId?: string;
  defaultCharacterIds?: string[];
  aspect?: PhotoAspect;
}

/** Karakter kutusu ve kullanılabilir mi (önden görünümü var mı; §7.8). `order` son kullanım sırasıdır. */
export interface StudioCharacter extends CharacterBox { usable: boolean; order: number }

/** Panelin alanları; taslakta saklanan değerler bunlardır (useDraft). */
export interface PhotoValues extends Record<string, unknown> {
  prompts: string[];
  characterIds: string[];
  refs: RefItem[];
  aspect: PhotoAspect;
  /** Stil paketi; "auto" stilsiz demektir. */
  style: string;
  count: number;
  size: PhotoSize;
  improve: boolean;
  styleLock: boolean;
  /** Harcama sınırı yazısı; boş "Sınır yok". */
  limit: string;
  model: string;
  backups: string[];
  improveModel: string;
}

/** Adresle gelen bir kerelik dolgu: örnek, "Buna benzer üret" (önceki işin girdisi), dönüşte seçilen karakter, örnek resim. */
export interface PhotoPrefill { values?: Partial<PhotoValues>; picks?: string[] }

export interface StudioViewProps {
  tool?: "photo";
  project?: string;
  projects: StudioProject[];
  characters: StudioCharacter[];
  samples?: StyleSamples;
  prefill?: PhotoPrefill;
}
