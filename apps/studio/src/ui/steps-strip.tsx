"use client";

import { useI18n } from "../app/locale-provider";
import type { MessageKey } from "../lib/i18n";

/** Bir üretim türünün düz dille adımları (ne yapılacak, nerede onay istenecek). Şu anki adım vurgulanır. */
export function StepsStrip({ steps, current = 0 }: { steps: MessageKey[]; current?: number }) {
  const { t } = useI18n();
  return (
    <ol aria-label={t("steps.title")} className="flex flex-wrap items-center gap-2 text-xs" data-testid="steps-strip">
      {steps.map((key, n) => (
        <li key={key} aria-current={n === current ? "step" : undefined} className={`rounded-full border px-3 py-1 ${n === current ? "border-accent bg-accent/10 text-accent" : "border-line text-muted"}`}>
          {n + 1}. {t(key)}
        </li>
      ))}
    </ol>
  );
}
