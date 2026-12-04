"use client";

import Link from "next/link";
import { useI18n } from "../app/locale-provider";
import type { MessageKey } from "../lib/i18n";
import { EmptyState } from "./work-shell";

/** Bölüm veya kök rota yüklenirken paylaşılan erişilebilir yükleme görünümü. */
export function RouteLoading() {
  const { t } = useI18n();
  return (
    <section role="status" aria-live="polite" className="mx-auto max-w-5xl space-y-4">
      <EmptyState>
        <span className="block font-medium text-white">{t("state.loading")}</span>
        <span className="mt-1 block text-xs text-muted">{t("state.loadingHint")}</span>
      </EmptyState>
      <div className="grid gap-3 sm:grid-cols-2" aria-hidden="true">
        <div className="card h-24 animate-pulse bg-panel-2/60" />
        <div className="card h-24 animate-pulse bg-panel-2/60" />
      </div>
    </section>
  );
}

/** Hata sınırları için yığın izi göstermeyen, sıfırlama düğmeli ortak istemci görünümü. */
export function RouteError({
  reset,
  backHref = "/",
  backKey = "state.backHome",
}: {
  error?: Error & { digest?: string };
  reset: () => void;
  backHref?: string;
  backKey?: MessageKey;
}) {
  const { t } = useI18n();
  return (
    <section role="alert" className="mx-auto max-w-2xl space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">{t("state.errorTitle")}</h1>
      <EmptyState
        action={
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={reset} className="btn-primary px-4 py-2">
              {t("state.retry")}
            </button>
            <Link href={backHref} className="btn-ghost px-4 py-2">
              {t(backKey)}
            </Link>
          </div>
        }
      >
        {t("state.errorBody")}
      </EmptyState>
    </section>
  );
}
