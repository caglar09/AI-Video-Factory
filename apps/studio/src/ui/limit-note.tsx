"use client";

import { useI18n } from "../app/locale-provider";

/** Yazılan sınır fiyat bildirmeyen servisi durduramaz; kullanıcı bunu alanın altında görür (§7.10). */
export function LimitNote({ services }: { services: readonly string[] }) {
  const { t, locale } = useI18n();
  if (!services.length) return null;
  const service = new Intl.ListFormat(locale, { type: "conjunction" }).format(services);
  return <p className="mt-1 text-xs text-warn">{t(services.length > 1 ? "limit.unknownMany" : "limit.unknown", { service })}</p>;
}
