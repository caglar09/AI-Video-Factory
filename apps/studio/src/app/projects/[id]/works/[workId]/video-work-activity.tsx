"use client";

import type { ReactNode } from "react";
import { useI18n } from "../../../../locale-provider";

/** Video iş sayfasında bölüm günlüğü bölümünü başlıkla sarmalar (bölüm günlüğü tek doğruluk kaynağıdır). */
export function WorkActivityPanelPlaceholder({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  return (
    <section className="card space-y-3">
      <h2 className="text-lg font-semibold">{t("act.title")}</h2>
      {children}
    </section>
  );
}
