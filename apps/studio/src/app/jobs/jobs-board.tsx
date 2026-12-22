"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { HubData, HubItem } from "../../lib/jobs-hub";
import type { MessageKey } from "../../lib/i18n";
import { resolveStageLabel } from "../../lib/work-failure";
import { ActivityLine } from "../../ui/activity-log";
import { StatusChip } from "../../ui/status-chip";
import { useI18n } from "../locale-provider";

type Filter = "all" | "running" | "waiting" | "error" | "done";
const FILTERS: Filter[] = ["all", "running", "waiting", "error", "done"];
const GROUPS: Record<Filter, string[]> = { all: [], running: ["running"], waiting: ["waiting"], error: ["error", "stalled"], done: ["done"] };
const POLL_MS = 4000;

/** Sol: bütün işler ve durumları. Sağ: seçili işin ne yaptığı, nerede takıldığı ve son günlük satırları. */
export function JobsBoard() {
  const { t } = useI18n();
  const [hub, setHub] = useState<HubData>();
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [selectedId, setSelectedId] = useState<string>();

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/jobs/hub");
      if (!res.ok) throw new Error("hub");
      setHub((await res.json()) as HubData);
      setFailed(false);
    } catch { setFailed(true); }
  }, []);
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(timer);
  }, [load]);

  const shown = useMemo(() => (hub?.items ?? []).filter((item) => filter === "all" || GROUPS[filter].includes(item.status)), [hub, filter]);
  const selected = shown.find((item) => item.id === selectedId) ?? shown[0];
  const countOf = (f: Filter) => !hub ? 0 : f === "all" ? hub.counts.total : f === "running" ? hub.counts.running : f === "waiting" ? hub.counts.waiting : f === "error" ? hub.counts.error : hub.counts.done;

  return <section className="grid gap-4">
    <div role="tablist" aria-label={t("jobs.hub.title")} className="flex flex-wrap gap-2">
      {FILTERS.map((f) => <button key={f} type="button" role="tab" aria-selected={filter === f} className={`${filter === f ? "btn-primary" : "btn-ghost"} px-3 py-1.5 text-xs`} onClick={() => setFilter(f)}>{t(`jobs.hub.filter.${f}` as MessageKey)} ({countOf(f)})</button>)}
    </div>
    {failed && <p role="alert" className="text-sm text-bad">{t("jobs.hub.loadFailed")}</p>}
    {!hub && !failed && <p role="status" className="text-sm text-muted">{t("jobs.hub.loading")}</p>}
    {hub && !shown.length && <p className="card text-sm text-muted">{t("jobs.hub.empty")}</p>}
    {shown.length > 0 && <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <ul className="grid content-start gap-2" aria-label={t("jobs.hub.list")}>
        {shown.map((item) => <li key={item.id}>
          <button type="button" aria-pressed={selected?.id === item.id} onClick={() => setSelectedId(item.id)} className={`card grid w-full gap-1 p-3 text-left transition hover:border-accent ${selected?.id === item.id ? "border-accent" : ""}`}>
            <span className="flex flex-wrap items-center gap-2"><StatusChip status={item.status} /><span className="text-xs text-muted">{t(`work.kind.${item.kind}.title` as MessageKey)}{item.projectName ? ` · ${item.projectName}` : ""}</span></span>
            <span className="break-words font-medium [overflow-wrap:anywhere]">{item.title}</span>
            <span className="text-xs text-muted">{summaryLine(item, t)}</span>
          </button>
        </li>)}
      </ul>
      {selected && <JobDetail item={selected} />}
    </div>}
  </section>;
}

/** Tek satırlık düz dil özeti: ne yapıyor, ne bekliyor ya da neden durdu. */
export function summaryLine(item: HubItem, t: (key: MessageKey, vars?: Record<string, string | number>) => string): string {
  const stage = item.stage ? resolveStageLabel(t as never, item.stage) : "";
  if (item.status === "running") return stage ? t("jobs.hub.now", { stage }) : t("jobs.hub.nowPlain");
  if (item.status === "waiting") return t("jobs.hub.waitingYou");
  if (item.status === "error") return item.error ?? t("jobs.hub.failed");
  if (item.status === "stalled") return t("jobs.hub.stalled", { stage: stage || "—" });
  if (item.status === "done") return t("jobs.hub.finished");
  return t("jobs.hub.notStarted");
}

function JobDetail({ item }: { item: HubItem }) {
  const { t } = useI18n();
  return <section className="card grid content-start gap-3" aria-label={item.title}>
    <div className="flex flex-wrap items-center gap-2"><StatusChip status={item.status} /><h2 className="min-w-0 break-words font-semibold [overflow-wrap:anywhere]">{item.title}</h2></div>
    <p className="text-sm">{summaryLine(item, t)}</p>
    {item.status === "stalled" && <p className="text-sm text-muted">{t("jobs.hub.stalledHelp")}</p>}
    {item.status === "waiting" && <p className="text-sm text-muted">{t("jobs.hub.waitingHelp")}</p>}
    <div className="flex flex-wrap gap-3 text-sm"><Link className="btn-primary px-3 py-1.5" href={item.href}>{t("jobs.hub.open")}</Link><Link className="text-accent underline" href={item.logHref}>{t("jobs.hub.openLog")}</Link></div>
    <div>
      <h3 className="text-sm font-medium">{t("jobs.hub.recent")}</h3>
      {item.activity.length ? <ul className="mt-1 divide-y divide-line/40">{item.activity.map((entry, i) => <ActivityLine key={`${entry.at}-${i}`} entry={entry} />)}</ul> : <p className="mt-1 text-sm text-muted">{t("jobs.hub.noLog")}</p>}
    </div>
  </section>;
}
