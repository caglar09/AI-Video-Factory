"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { HUB_DELETABLE, HUB_DELETE_MAX, HUB_LIMIT, HUB_LIMIT_MAX, type HubData, type HubDeleteResult, type HubItem } from "../../lib/jobs-hub-types";
import { jobHref, toolsHref } from "../../lib/routes";
import { Dugme } from "../../ui/kit/button";
import { BosDurum } from "../../ui/kit/empty";
import { SecimKutusu } from "../../ui/kit/select-box";
import { useVisiblePoll } from "../../ui/use-work-poll";
import { useI18n } from "../locale-provider";
import { AllLogsView } from "./all-logs";
import { DeleteAsk } from "./delete-ask";
import { JobDetail } from "./job-detail";
import { cardOf, firstJob, groupOf, JOB_GROUPS, rowLine, type JobGroup } from "./job-line";

const REQUEST_MS = 20_000;
export type JobsTab = "jobs" | "logs";

const DOT = { error: "bg-kit-red", waiting: "bg-kit-accent", running: "bg-kit-blue", done: "bg-kit-green", stopped: "bg-kit-dim" } as const;

const keyOf = (item: Pick<HubItem, "id" | "projectId">) => `${item.projectId ?? ""}/${item.id}`;
/** Toplu silinebilenler: hata, duran, taslak ve bitenler. Süren ve onay bekleyen seçilemez. */
const deletable = (item: HubItem) => HUB_DELETABLE.includes(item.status) || item.status === "done";

/** İşler (16): solda "Sana iş düşenler", "Sürenler", "Bitenler"; sağda seçili işin nedeni, denemeleri ve logu. */
export function JobsView({ initialJob, initialGroup, initialTab = "jobs" }: { initialJob?: string; initialGroup?: string; initialTab?: JobsTab }) {
  const { t, locale } = useI18n();
  const [tab, setTab] = useState<JobsTab>(initialTab);
  const [hub, setHub] = useState<HubData>();
  const [failed, setFailed] = useState(false);
  const [project, setProject] = useState("");
  const [limit, setLimit] = useState(HUB_LIMIT);
  const [selectedId, setSelectedId] = useState(initialJob);
  const [selecting, setSelecting] = useState<JobGroup>();
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [asking, setAsking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteNote, setDeleteNote] = useState<string>();
  // Sıra numarası: geç gelen eski yanıt yenisinin üstüne yazmaz. Bekleyen yeni istek eskisinin yanıtını düşürmez;
  // yoksa yavaş bir taramada hiçbir yanıt ekrana çıkamaz.
  const request = useRef({ sent: 0, shown: 0, scope: "" });
  const scope = `${project}/${limit}`;
  request.current.scope = scope;

  const load = useCallback(async (signal?: AbortSignal) => {
    const id = ++request.current.sent;
    const stale = () => request.current.scope !== scope || id < request.current.shown;
    try {
      const query = new URLSearchParams({ filter: "all", limit: String(limit) });
      if (initialJob) query.set("job", initialJob);
      if (project) query.set("project", project);
      const timeout = AbortSignal.timeout(REQUEST_MS);
      const response = await fetch(`/api/jobs/hub?${query}`, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
      if (!response.ok) throw new Error(String(response.status));
      const body = (await response.json()) as HubData;
      if (stale()) return;
      request.current.shown = id;
      setHub(body);
      setFailed(false);
    } catch {
      // Ekrandan ayrılırken iptal edilen istek hata sayılmaz.
      if (!stale() && !signal?.aborted) setFailed(true);
    }
  }, [limit, project, scope, initialJob]);
  useEffect(() => { void load(); }, [load]);
  const items = hub?.items ?? [];
  useVisiblePoll(load, items.some((item) => cardOf(item) === "running"), scope);

  // Açılışta seçilen iş sabitlenir: yoklama listeyi yeniden sıralasa da ayrıntı başka işe atlamaz.
  const found = items.find((item) => item.id === selectedId);
  const selected = found ?? firstJob(items, initialGroup);
  useEffect(() => { if (!found && selected) setSelectedId(selected.id); }, [found, selected]);

  const select = (item: HubItem) => {
    setSelectedId(item.id);
    window.history.replaceState(null, "", jobHref({ job: item.id }));
  };
  const show = (next: JobsTab) => {
    setTab(next);
    window.history.replaceState(null, "", jobHref(next === "logs" ? { tab: "logs" } : {}));
  };
  const stopSelecting = () => {
    setSelecting(undefined);
    setChecked(new Set());
    setAsking(false);
  };

  const removable = items.filter((item) => groupOf(item) === selecting && deletable(item));
  // Ekrandan düşen iş seçimden de düşer; silinecek şey her zaman görünendir.
  const marked = removable.filter((item) => checked.has(keyOf(item)));
  const toggle = (item: HubItem) => setChecked((current) => {
    const next = new Set(current);
    if (!next.delete(keyOf(item))) next.add(keyOf(item));
    return next;
  });

  const remove = async (targets: HubItem[]) => {
    setDeleting(true);
    setDeleteNote(undefined);
    try {
      // Sunucu tek istekte en çok HUB_DELETE_MAX iş siler; bir parça başarısız olursa durulur.
      const results: HubDeleteResult[] = [];
      let stopped: string | undefined;
      for (let from = 0; from < targets.length; from += HUB_DELETE_MAX) {
        const part = targets.slice(from, from + HUB_DELETE_MAX);
        try {
          const response = await fetch("/api/jobs/hub", {
            method: "DELETE", headers: { "content-type": "application/json" },
            body: JSON.stringify({
              items: part.map((item) => ({ id: item.id, ...(item.projectId ? { projectId: item.projectId } : {}) })),
              ...(part.some((item) => item.status === "done") ? { done: true } : {}),
              // Toplu seçimde onay bekleyen iş olmaz: bu bayrak yalnız ayrıntıdaki tek silmeden gider.
              ...(part.some((item) => item.status === "waiting") ? { waiting: true } : {}),
            }),
          });
          const body = (await response.json().catch(() => ({}))) as { results?: HubDeleteResult[]; error?: string };
          if (!response.ok || !body.results) { stopped = body.error ?? t("common.actionFailed"); break; }
          results.push(...body.results);
        } catch {
          stopped = t("common.actionFailed");
          break;
        }
      }
      if (!results.length) { setDeleteNote(stopped); return; }
      const lost = results.filter((result) => !result.ok);
      const ok = results.length - lost.length;
      const reason = [lost.map((result) => `${result.title ?? result.id}: ${result.error ?? ""}`).join("; "), stopped].filter(Boolean).join(" ");
      setDeleteNote(lost.length || stopped
        ? t("jobs.hub.delete.partial", { ok, failed: targets.length - ok, reason })
        : t("jobs.hub.delete.done", { n: ok }));
      if (lost.length || stopped) {
        // Silinemeyenlerin işareti durur; yeniden denenebilir.
        const gone = new Set(results.filter((result) => result.ok).map((result) => result.id));
        setChecked((current) => new Set([...current].filter((key) => !targets.some((item) => keyOf(item) === key && gone.has(item.id)))));
        setAsking(false);
      } else {
        stopSelecting();
      }
      await load();
    } finally {
      setDeleting(false);
    }
  };

  const row = (item: HubItem) => {
    const chosen = selected && keyOf(selected) === keyOf(item);
    return (
      <li key={keyOf(item)} className="flex items-center gap-2">
        {selecting === groupOf(item) && (deletable(item)
          ? <input type="checkbox" className="kit-focus size-5 flex-none accent-kit-accent" aria-label={t("jobs.view.selectOne", { title: item.title })} checked={checked.has(keyOf(item))} onChange={() => toggle(item)} />
          : <span className="size-5 flex-none" aria-hidden="true" />)}
        <button type="button" aria-pressed={chosen} onClick={() => select(item)} className={`kit-focus flex w-full min-w-0 cursor-pointer items-center gap-3.5 rounded-[14px] border bg-kit-card px-4 py-3.5 text-left ${chosen ? "border-kit-accent" : "border-kit-line"}`}>
          <span className={`size-2 flex-none rounded-full ${DOT[cardOf(item)]}`} aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block font-medium [overflow-wrap:anywhere]">{item.title}</span>
            <span className="block text-kit-small text-kit-soft [overflow-wrap:anywhere]">{rowLine(item, t, locale)}</span>
          </span>
        </button>
      </li>
    );
  };

  const group = (name: JobGroup) => {
    const rows = items.filter((item) => groupOf(item) === name);
    const open = selecting === name;
    return (
      <section key={name} aria-label={t(`jobs.view.group.${name}`)} className="flex flex-col gap-2">
        <div className="flex items-center gap-3">
          <h2 className="flex-1 text-[16px]/[23px] font-semibold">{t(`jobs.view.group.${name}`)}</h2>
          {rows.some(deletable) && <Dugme look="ghost" size={36} onClick={() => { stopSelecting(); if (!open) setSelecting(name); }}>{t(open ? "jobs.view.selectDone" : "jobs.view.select")}</Dugme>}
        </div>
        {open && <div className="flex flex-wrap items-center gap-2">
          <Dugme size={36} onClick={() => setChecked(new Set(removable.map(keyOf)))}>{t("jobs.view.selectAll", { n: removable.length })}</Dugme>
          {marked.length > 0 && !asking && <Dugme size={36} onClick={() => setAsking(true)}>{t("jobs.view.deleteSelected", { n: marked.length })}</Dugme>}
          {asking && marked.length > 0 && <DeleteAsk items={marked} busy={deleting} onKeep={() => setAsking(false)} onDelete={() => void remove(marked)} />}
        </div>}
        {rows.length ? <ul className="flex flex-col gap-2">{rows.map(row)}</ul> : <p className="text-kit-small text-kit-soft">{t(`jobs.view.group.${name}Empty`)}</p>}
      </section>
    );
  };

  const tabButton = (name: JobsTab, count?: number) => (
    <button type="button" role="tab" aria-selected={tab === name} onClick={() => show(name)} className={`kit-focus -mb-px min-h-11 cursor-pointer border-b-2 px-0.5 ${tab === name ? "border-kit-accent font-semibold text-kit-text" : "border-transparent text-kit-soft"}`}>
      {t(`jobs.view.tab.${name}`)}{count !== undefined && <span className="ml-1 font-normal text-kit-soft">{count}</span>}
    </button>
  );

  return (
    <div className="mx-auto flex w-full max-w-[1312px] flex-col gap-[22px] text-kit text-kit-text">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <h1 className="flex-[1_1_160px] text-kit-title font-semibold tracking-[-.02em]">{t("jobs.hub.title")}</h1>
        <div role="tablist" aria-label={t("jobs.view.tabs")} data-part="sekmeler" className="flex flex-wrap gap-x-[22px] gap-y-1 border-b border-kit-line">
          {tabButton("jobs", hub?.counts.total)}
          {tabButton("logs")}
        </div>
      </div>
      {tab === "logs" ? <AllLogsView /> : <>
        {hub?.projects && hub.projects.length > 0 && <div className="w-full max-w-64">
          <SecimKutusu label={t("job-failure.hub.projectFilter")} value={project} onChange={(value) => {
            setProject(value); setHub(undefined); setLimit(HUB_LIMIT); setSelectedId(undefined); stopSelecting();
          }}>
            <option value="">{t("job-failure.hub.projectsAll")}</option>
            <option value="projesiz">{t("job-failure.hub.projectless")}</option>
            {hub.projects.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </SecimKutusu>
        </div>}
        {deleteNote && <p role="status" className="text-kit-soft">{deleteNote}</p>}
        {failed && <p role="alert" className="text-kit-red">{t("jobs.hub.loadFailed")}</p>}
        {!hub && !failed && <p role="status" className="text-kit-soft">{t("jobs.hub.loading")}</p>}
        {hub && !items.length && <BosDurum text={t(project ? "jobs.hub.empty" : "jobs.hub.emptyAll")} action={{ label: t("jobs.hub.create"), href: toolsHref() }} />}
        {hub && items.length > 0 && <div className="flex flex-wrap items-start gap-7">
          <div data-part="is-listesi" className="flex max-w-[400px] flex-[1_1_340px] flex-col gap-[26px] max-[1100px]:max-w-none">
            {JOB_GROUPS.map(group)}
            {hub.truncated && <div className="flex flex-wrap items-center gap-3 text-kit-small text-kit-soft">
              <p>{t("jobs.hub.truncated", { n: items.length })}</p>
              {limit < HUB_LIMIT_MAX
                ? <Dugme size={36} onClick={() => setLimit((current) => Math.min(current + HUB_LIMIT, HUB_LIMIT_MAX))}>{t("jobs.hub.showMore")}</Dugme>
                : <p>{t("jobs.hub.maxReached", { n: HUB_LIMIT_MAX })}</p>}
            </div>}
          </div>
          {/* Dar ekranda ayrıntı listenin üstüne gelir. */}
          <div data-part="is-ayrintisi" className="min-w-0 flex-[999_1_560px] max-[1100px]:order-first max-[1100px]:basis-full">
            {selected && <JobDetail key={keyOf(selected)} item={selected} deleting={deleting} onDelete={() => remove([selected])} onChanged={() => void load()} />}
          </div>
        </div>}
      </>}
    </div>
  );
}
