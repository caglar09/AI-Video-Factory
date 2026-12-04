import type { DashboardAttentionItem } from "../lib/dashboard.ts";
import type { Locale, MessageKey } from "../lib/i18n.ts";
import { DashboardAttentionList } from "./dashboard-attention-list.tsx";

export function DashboardAttentionPanels({ waitingItems, errorItems, t, locale = "tr" }: {
  waitingItems: DashboardAttentionItem[];
  errorItems: DashboardAttentionItem[];
  t: (key: MessageKey, values?: Record<string, string | number>) => string;
  locale?: Locale;
}) {
  return (
    <section className="grid items-start gap-4 lg:grid-cols-2" aria-label={t("dashboard.attentionTitle")}>
      <div className={`card min-w-0 space-y-3 ${waitingItems.length > 0 ? "border-accent/40" : ""}`}>
        <h2 className="text-base font-semibold text-accent">{t("dashboard.waiting")}</h2>
        {waitingItems.length === 0 ? <p className="text-sm text-muted">{t("dashboard.waitingNone")}</p> : <DashboardAttentionList items={waitingItems} t={t} locale={locale} />}
      </div>
      <div className={`card min-w-0 space-y-3 ${errorItems.length > 0 ? "border-bad/40" : ""}`}>
        <h2 className="text-base font-semibold text-bad">{t("dashboard.errors")}</h2>
        {errorItems.length === 0 ? <p className="text-sm text-muted">{t("dashboard.errorsNone")}</p> : <DashboardAttentionList items={errorItems} t={t} locale={locale} />}
      </div>
    </section>
  );
}
