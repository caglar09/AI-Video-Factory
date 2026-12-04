import { STYLE_PACKS } from "@ys/core";
import type { Locale } from "./i18n";

export function characterStylePackOptions(locale: Locale) {
  return STYLE_PACKS.map(({ id, name }) => ({ id, name: name[locale] }));
}
