"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/**
 * Kenardan kenara açılan sayfalar: Stüdyo (araç rayı, panel, akış), sonuç ekranı (`/library/<çıktı>`, 03) ve bir videonun
 * durakları (kendi durak çizgisini çizer, F16).
 */
const FULL_WIDTH = /^\/(?:videos\/[^/]+(?:\/.*)?|library\/[^/]+)?$/;

/** Sayfa gövdesi. Kenardan kenara sayfalar dışındakiler ortalanmış ve boşluklu. */
export function MainFrame({ children }: { children: ReactNode }) {
  const studio = FULL_WIDTH.test(usePathname() ?? "");
  return (
    <main id="main" tabIndex={-1} className={studio ? "focus:outline-none" : "mx-auto max-w-screen-2xl px-4 py-8 pb-24 xl:pb-8 focus:outline-none"}>
      {children}
    </main>
  );
}
