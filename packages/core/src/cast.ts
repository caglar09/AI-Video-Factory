/*
 * Kadro durağının (ekran 09) saf kuralları. Stüdyo'nun istemci bileşenleri de kullanır: çalışma bağımlılığı yoktur.
 */

/** Yapımcının "Eksik bir şey ekle" ile eklediği şeyin türü. */
export const CAST_ADD_KINDS = ["person", "place", "thing"] as const;
export type CastAddKind = (typeof CAST_ADD_KINDS)[number];

export const CAST_NAME_MAX = 60;
export const CAST_DESCRIPTION_MAX = 500;

/** Kadrodan gelen nesne (eşya, hayvan): casting'in "c<n>" kimliği ya da yapımcının eklediği; harita, bayrak, mekân ve set eşyası değil. */
export function isCastProp(
  state: { vectorProps?: Record<string, { map?: unknown; flag?: unknown; set?: string; kind?: string }>; added?: readonly { id: string }[] },
  id: string,
): boolean {
  const prop = state.vectorProps?.[id];
  if (!prop || prop.map || prop.flag || prop.set !== undefined || prop.kind === "background") return false;
  return /^c\d+$/.test(id) || Boolean(state.added?.some((a) => a.id === id));
}

const fold = (text: string) => text.toLocaleLowerCase("tr").replaceAll("ı", "i").replaceAll("İ", "i");

/** Ad (ya da adın üç harften uzun bir sözcüğü) metinde geçiyor mu; Türkçe ekler sözcüğün devamı sayılır. */
export function nameInText(text: string, name: string): boolean {
  const haystack = fold(text), needle = fold(name.trim());
  if (!needle) return false;
  if (haystack.includes(needle)) return true;
  return needle.split(/\s+/).some((word) => word.length > 3 && haystack.includes(word));
}

/** Adın geçtiği sahnelerin kimlikleri. */
export function scenesNaming(scenes: readonly { id: string; narration: string; visualIntent?: string }[], name: string): string[] {
  return scenes.filter((s) => nameInText(`${s.narration} ${s.visualIntent ?? ""}`, name)).map((s) => s.id);
}
