import Link from "next/link";
import type { Locale, MessageKey } from "../lib/i18n";
import type { DashboardAttentionItem } from "../lib/dashboard";
import { gateLabel } from "../lib/status";
import { workErrorSummaryText } from "../lib/work-failure";
import { StatusChip } from "./status-chip";

export function DashboardAttentionList({ items, t, locale = "tr" }: {
  items: DashboardAttentionItem[];
  t: (key: MessageKey, values?: Record<string, string | number>) => string;
  locale?: Locale;
}) {
  return (
    <ul className="grid gap-2">
      {items.map((item) => {
        const stageLabel = item.stage
          ? t(`${item.kind === "video" ? "stage" : "work.stage"}.${item.stage}` as MessageKey)
          : undefined;
        const meta = [item.projectName, item.gate ? gateLabel(t, item.gate) : stageLabel].filter(Boolean).join(" · ");
        const error = item.errorKey ? t(item.errorKey as MessageKey) : item.error || item.errorText
          ? workErrorSummaryText({ message: item.error ?? "", text: item.errorText }, locale)
          : "";
        return (
          <li key={item.id} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border border-line bg-panel-2 px-3 py-2 text-sm">
            <div className="min-w-0 space-y-0.5">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="shrink-0 whitespace-nowrap rounded border border-line px-1.5 py-0.5 text-xs text-muted">
                  {t(`work.kind.${item.kind}.title` as MessageKey)}
                </span>
                <span className="min-w-0 flex-[1_0_8ch] truncate font-medium" title={item.titleKey ? t(item.titleKey as MessageKey) : item.title}>{item.titleKey ? t(item.titleKey as MessageKey) : item.title}</span>
                <span className="shrink-0"><StatusChip status={item.status} /></span>
              </div>
              {meta && <div className="min-w-0 break-words text-xs text-muted [overflow-wrap:anywhere]">{meta}</div>}
              {(item.error || item.errorText || item.errorKey) && <p className="line-clamp-3 min-w-0 break-words text-xs text-bad [overflow-wrap:anywhere]" title={error || undefined}>{error || t("dashboard.errorFallback")}</p>}
            </div>
            <Link href={item.href} className="shrink-0 whitespace-nowrap text-xs font-medium text-accent hover:underline">
              {t("dashboard.open")} →
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
