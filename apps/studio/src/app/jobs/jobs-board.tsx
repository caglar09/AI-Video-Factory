"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { HUB_FILTERS, HUB_LIMIT, HUB_LIMIT_MAX, type HubData, type HubFilter, type HubItem } from "../../lib/jobs-hub-types";
import type { MessageKey } from "../../lib/i18n";
import { resolveStageLabel } from "../../lib/work-failure";
import { ActivityLine } from "../../ui/activity-log";
import { StatusChip } from "../../ui/status-chip";
import { useI18n } from "../locale-provider";

const POLL_MS = 4000;
type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** Sol: bütün işler ve durumları. Sağ: seçili işin ne yaptığı, nerede takıldığı ve son günlük satırları. */
export function JobsBoard() {
  const { t } = useI18n();
  const [hub, setHub] = useState<HubData>();
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<HubFilter>("all");
  const [limit, setLimit] = useState(HUB_LIMIT);
  // Yalnız kullanıcının kendi seçtiği iş sabitlenir; seçmediyse panel her zaman listenin ilk işini gösterir.
  const [selectedId, setSelectedId] = useState<string>();
  // Seçili iş süzgeçten çıksa da ayrıntısı açık kalır: son görülen hâli burada tutulur.
  const [pinned, setPinned] = useState<HubItem>();
  const inFlight = useRef(false);

  const abort = useRef<AbortController>(undefined);

  const load = useCallback(async () => {
    // Önceki istek bitmeden yenisi gönderilmez (yavaş taramada istekler üst üste binmesin).
    if (inFlight.current) return;
    inFlight.current = true;
    const controller = new AbortController();
    abort.current = controller;
    try {
      const res = await fetch(`/api/jobs/hub?filter=${filter}&limit=${limit}`, { signal: controller.signal });
      if (!res.ok) throw new Error("hub");
      const body = (await res.json()) as HubData;
      if (!controller.signal.aborted) { setHub(body); setFailed(false); }
    } catch { if (!controller.signal.aborted) setFailed(true); } finally { if (abort.current === controller) inFlight.current = false; }
  }, [filter, limit]);
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), POLL_MS);
    // Süzgeç değişince süren eski istek iptal edilir; eski liste yeni süzgecin yerine yazılmaz.
    return () => { clearInterval(timer); abort.current?.abort(); inFlight.current = false; };
  }, [load]);

  const shown = hub?.items ?? [];
  const fresh = shown.find((item) => item.id === selectedId);
  useEffect(() => { if (fresh) setPinned(fresh); }, [fresh]);
  const selected = fresh ?? (selectedId ? pinned : undefined) ?? shown[0];
  const countOf = (f: HubFilter) => !hub ? 0 : f === "all" ? hub.counts.total : hub.counts[f];

  return <section className="grid gap-4">
    <div role="tablist" aria-label={t("jobs.hub.title")} className="flex flex-wrap gap-2">
      {HUB_FILTERS.map((f) => <button key={f} type="button" role="tab" aria-selected={filter === f} className={`${filter === f ? "btn-primary" : "btn-ghost"} px-3 py-1.5 text-xs`} onClick={() => { setFilter(f); setLimit(HUB_LIMIT); }}>{t(`jobs.hub.filter.${f}` as MessageKey)} ({countOf(f)})</button>)}
    </div>
    {failed && <p role="alert" className="text-sm text-bad">{t("jobs.hub.loadFailed")}</p>}
    {!hub && !failed && <p role="status" className="text-sm text-muted">{t("jobs.hub.loading")}</p>}
    {hub && !shown.length && <div className="card grid gap-2 text-sm text-muted"><p>{t(hub.counts.total ? "jobs.hub.empty" : "jobs.hub.emptyAll")}</p><Link className="btn-primary w-fit px-3 py-1.5" href="/create">{t("jobs.hub.create")}</Link></div>}
    {hub?.truncated && <p className="flex flex-wrap items-center gap-3 text-xs text-muted">{t("jobs.hub.truncated", { n: shown.length })}{limit < HUB_LIMIT_MAX && <button type="button" className="btn-ghost px-3 py-1" onClick={() => setLimit((current) => Math.min(current + HUB_LIMIT, HUB_LIMIT_MAX))}>{t("jobs.hub.showMore")}</button>}</p>}
    {selected && <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <ul className="grid content-start gap-2" aria-label={t("jobs.hub.list")}>
        {shown.map((item) => <li key={item.id}>
          <button type="button" aria-pressed={selected.id === item.id} onClick={() => { setSelectedId(item.id); setPinned(item); }} className={`card grid w-full gap-1 p-3 text-left transition hover:border-accent ${selected.id === item.id ? "border-accent" : ""}`}>
            <span className="flex flex-wrap items-center gap-2"><StatusChip status={item.status} /><span className="text-xs text-muted">{t(`work.kind.${item.kind}.title` as MessageKey)}{item.projectName ? ` · ${item.projectName}` : ""}</span></span>
            <span className="break-words font-medium [overflow-wrap:anywhere]">{item.title}</span>
            <span className="text-xs text-muted">{summaryLine(item, t)}</span>
          </button>
        </li>)}
      </ul>
      {/* Dar ekranda ayrıntı listenin üstünde, geniş ekranda uzun listede kaydırırken sağda yapışık kalır. */}
      <div className="max-lg:order-first lg:sticky lg:top-4 lg:self-start"><JobDetail item={selected} outside={!shown.some((item) => item.id === selected.id)} /></div>
    </div>}
  </section>;
}

/** Aşama adı: İşler'de sade, ne yapıldığını anlatan ad; yoksa genel aşama adı. */
export function stageText(t: T, stage?: string): string {
  if (!stage) return "";
  const plain = `jobs.hub.stage.${stage}` as MessageKey;
  const label = t(plain);
  return label !== plain ? label : resolveStageLabel(t as never, stage);
}

/** Tek satırlık düz dil özeti: ne yapıyor, ne bekliyor ya da neden durdu. */
export function summaryLine(item: HubItem, t: T): string {
  const stage = stageText(t, item.stage);
  if (item.status === "running") return stage ? t("jobs.hub.now", { stage }) : t("jobs.hub.nowPlain");
  if (item.status === "waiting") return t("jobs.hub.waitingYou");
  if (item.status === "error") return item.error ?? t("jobs.hub.failed");
  if (item.status === "stalled") return t("jobs.hub.stalled", { stage: stage || "—" });
  if (item.status === "done") return t("jobs.hub.finished");
  return t(`jobs.hub.draft.${item.draftReason ?? "notStarted"}` as MessageKey);
}

function JobDetail({ item, outside }: { item: HubItem; outside: boolean }) {
  const { t } = useI18n();
  return <section className="card grid content-start gap-3" aria-label={item.title}>
    <div className="flex flex-wrap items-center gap-2"><StatusChip status={item.status} /><h2 className="min-w-0 break-words font-semibold [overflow-wrap:anywhere]">{item.title}</h2></div>
    {outside && <p className="text-xs text-muted">{t("jobs.hub.notInFilter")}</p>}
    <p className="text-sm">{summaryLine(item, t)}</p>
    {item.status === "stalled" && <p className="text-sm text-muted">{t("jobs.hub.stalledHelp")}</p>}
    {item.status === "waiting" && <p className="text-sm text-muted">{t("jobs.hub.waitingHelp")}</p>}
    <div className="flex flex-wrap gap-3 text-sm"><Link className="btn-primary px-3 py-1.5" href={item.href}>{t("jobs.hub.open")}</Link>{item.logHref && <Link className="text-accent underline" href={item.logHref}>{t("jobs.hub.openLog")}</Link>}</div>
    <div>
      <h3 className="text-sm font-medium">{t("jobs.hub.recent")}</h3>
      {item.activity.length ? <ul className="mt-1 divide-y divide-line/40">{item.activity.map((entry, i) => <ActivityLine key={`${entry.at}-${i}`} entry={entry} />)}</ul> : <p className="mt-1 text-sm text-muted">{t(item.kind === "video" ? "jobs.hub.noLogVideo" : "jobs.hub.noEvents")}</p>}
    </div>
  </section>;
}
