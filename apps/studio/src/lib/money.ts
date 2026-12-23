import type { Locale } from "./i18n";

/** Dolar tutarı, dilin ondalık işaretiyle: "$0,40", "$0.40". */
export function money(usd: number, locale: Locale): string {
  const digits = new Intl.NumberFormat(locale === "tr" ? "tr-TR" : "en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `$${digits.format(usd)}`;
}
