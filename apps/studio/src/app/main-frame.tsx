"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/**
 * Sayfa gövdesi. Stüdyo (`/`) ve sonuç ekranı (`/library/<çıktı>`, 03) kenardan kenara açılır; öteki sayfalar ortalanmış
 * ve boşluklu.
 */
export function MainFrame({ children }: { children: ReactNode }) {
  const path = usePathname();
  const studio = path === "/" || /^\/library\/[^/]+$/.test(path);
  return (
    <main id="main" tabIndex={-1} className={studio ? "focus:outline-none" : "mx-auto max-w-screen-2xl px-4 py-8 pb-24 xl:pb-8 focus:outline-none"}>
      {children}
    </main>
  );
}
