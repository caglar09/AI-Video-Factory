// Yazı tipi satırının değeri: video paneli, Önizleme ve Bitti aynı biçimi kullanır.
import type { ResolvedTypography } from "@ys/core/typography";

/** Seçicinin değeri: "" = otomatik. */
export interface FontValue { heading: string; body: string; captionLook: "" | "plain" | "bold" }

/** İstek alanları yalnız seçilince gider. */
export const fontChoiceOf = ({ heading, body, captionLook }: FontValue) => ({
  ...(heading ? { heading } : {}),
  ...(body ? { body } : {}),
  ...(captionLook ? { captionLook } : {}),
});

/** Videonun şimdiki yazı tipleri: seçicinin değeri, satırda yazılan adlar ve gerekçeler. */
export function videoFonts(fonts: ResolvedTypography | undefined) {
  const value: FontValue = { heading: fonts?.heading?.id ?? "", body: fonts?.body?.id ?? "", captionLook: fonts?.captionLook ?? "" };
  return { value, ...(fonts ? { names: { heading: fonts.heading?.family, body: fonts.body?.family }, reasons: fonts.reason } : {}) };
}
