"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { formatters, translator, type Locale } from "../lib/i18n";

const LocaleContext = createContext<Locale>("tr");

export function LocaleProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>;
}

/** İstemci bileşenleri için çevirmen ve biçimlendiriciler. */
export function useI18n() {
  const locale = useContext(LocaleContext);
  return useMemo(() => ({ locale, t: translator(locale), fmt: formatters(locale) }), [locale]);
}
