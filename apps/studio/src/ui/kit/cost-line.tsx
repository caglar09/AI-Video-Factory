"use client";

import { useI18n } from "../../app/locale-provider";
import type { Locale, Translate } from "../../lib/i18n";

/** Sunucunun tahmini. priceKnown false ise usd yalnız fiyatı bilinen kısımdır (yoksa null). */
export interface Estimate {
  usd: number | null;
  priceKnown: boolean;
  unknownProviders: readonly string[];
  minutes?: number;
  /** usd onaylanmış tavandır: "en çok". Fiyatı bilinmeyen servis varsa tavan sözü verilmez. */
  ceiling?: boolean;
  /** Tutar sıfırken neden sıfır olduğu. */
  paidBy?: "subscription" | "local";
}

/** Dolar tutarı, dilin ondalık işaretiyle: "$0,40", "$0.40". */
export function money(usd: number, locale: Locale): string {
  const digits = new Intl.NumberFormat(locale === "tr" ? "tr-TR" : "en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `$${digits.format(usd)}`;
}

/** Tahminin cümlesi. Bilinen tutar ile fiyat bildirmeyen servis ayrı yazılır; bilinmeyene "$0", "ücretsiz" ya da "en çok" denmez. */
export function costText(estimate: Estimate, t: Translate, locale: Locale): string {
  const { usd, unknownProviders, minutes, paidBy } = estimate;
  const known = estimate.priceKnown && usd !== null;
  const parts: string[] = [];
  if (minutes !== undefined) {
    const n = Math.max(1, Math.round(minutes));
    parts.push(n === 1 ? t("common.cost.minute") : t("common.cost.minutes", { n }));
  }
  if (usd) {
    const amount = usd < 0.01 ? t("common.cost.tiny", { amount: money(0.01, locale) }) : money(usd, locale);
    parts.push(usd < 0.01 ? amount : t(known && estimate.ceiling ? "common.cost.upTo" : "common.cost.about", { amount }));
  } else if (known) {
    parts.push(t(paidBy ? `common.cost.${paidBy}` : "common.cost.none"));
  }
  // Servis adı kendi yazılışıyla kalır; cümle başı yalnız sözlük metninde büyütülür.
  const own = parts.length > 0 || unknownProviders.length === 0;
  if (!known) {
    const service = new Intl.ListFormat(locale, { type: "conjunction" }).format(unknownProviders);
    parts.push(!service ? t("common.cost.unknownService") : t(unknownProviders.length > 1 ? "common.cost.unknownMany" : "common.cost.unknown", { service }));
  }
  const text = parts.join(" · ");
  return own ? text.charAt(0).toLocaleUpperCase(locale) + text.slice(1) : text;
}

/** Süre ve tutar satırı. */
export function TutarSatiri({ estimate, part }: { estimate: Estimate; part?: string }) {
  const { t, locale } = useI18n();
  return <p data-part={part} className="text-kit-small text-kit-soft">{costText(estimate, t, locale)}</p>;
}
