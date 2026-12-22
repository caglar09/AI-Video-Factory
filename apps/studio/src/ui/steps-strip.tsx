"use client";

import { useI18n } from "../app/locale-provider";
import type { MessageKey } from "../lib/i18n";

/** Bir üretim türünün düz dille adımları: düğme sanılmasın diye çerçevesiz, okla bağlı düz yazı. Şu anki adım kalın. */
export function StepsStrip({ steps, current = 0 }: { steps: MessageKey[]; current?: number }) {
  const { t } = useI18n();
  return (
    <ol aria-label={t("steps.title")} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted" data-testid="steps-strip">
      {steps.map((key, n) => (
        <li key={key} aria-current={n === current ? "step" : undefined} className={`flex items-center gap-2 ${n === current ? "font-semibold text-white" : ""}`}>
          <span>{n + 1}. {t(key)}</span>
          {n < steps.length - 1 && <span aria-hidden="true">→</span>}
        </li>
      ))}
    </ol>
  );
}
