"use client";

import { Trash2 } from "lucide-react";
import Link from "next/link";
import { toolsHref } from "../../lib/routes";
import { useCallback, useEffect, useRef, useState } from "react";
import { HUB_DELETABLE, HUB_DELETE_MAX, HUB_FILTERS, HUB_LIMIT, HUB_LIMIT_MAX, type HubData, type HubDeleteResult, type HubFilter, type HubItem } from "../../lib/jobs-hub-types";
import type { MessageKey } from "../../lib/i18n";
import { resolveStageLabel, tryAnotherModelHref } from "../../lib/work-failure";
import { ActivityLine } from "../../ui/activity-log";
import { CONNECTIONS_HREF, TASK_MODELS_HREF } from "../../ui/kit/links";
import { StatusChip } from "../../ui/status-chip";
import { useI18n } from "../locale-provider";

const POLL_MS = 4000;
const REQUEST_MS = 20_000;
const keyOf = (item: Pick<HubItem, "id" | "projectId">) => `${item.projectId ?? ""}/${item.id}`;
const deletable = (item: HubItem) => HUB_DELETABLE.includes(item.status);
type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** Sol: bütün işler ve durumları. Sağ: seçili işin ne yaptığı, nerede takıldığı ve son günlük satırları. */
export function JobsBoard({ initialFilter = "all", initialJob }: { initialFilter?: HubFilter; initialJob?: string }) {
  const { t } = useI18n();
  const [hub, setHub] = useState<HubData>();
  // Süzgeç yüklenirken sekme sayıları sıfırlanmasın: son gelen sayılar kalır (liste temizlense de).
  const [counts, setCounts] = useState<HubData["counts"]>();
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<HubFilter>(initialFilter);
  const [project, setProject] = useState("");
  const [projects, setProjects] = useState<HubData["projects"]>();
  const [limit, setLimit] = useState(HUB_LIMIT);
  // Yalnız kullanıcının kendi seçtiği iş sabitlenir; seçmediyse panel her zaman listenin ilk işini gösterir.
  const [selectedId, setSelectedId] = useState(initialJob);
  // Seçili iş süzgeçten çıksa da ayrıntısı açık kalır: son görülen hâli burada tutulur.
  const [pinned, setPinned] = useState<HubItem>();
  const inFlight = useRef(false);
  // Toplu silme: işaretli işler, onay sorusu, süren istek ve sonuç/hata iletisi.
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [asking, setAsking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteNote, setDeleteNote] = useState<string>();

  const abort = useRef<AbortController>(undefined);
  // İlk açılışta panelde gösterilen iş: yoklama listeyi yeniden sıralasa da panel kendiliğinden başka işe atlamaz.
  const [autoId, setAutoId] = useState<string>();

  const load = useCallback(async () => {
    // Önceki istek bitmeden yenisi gönderilmez (yavaş taramada istekler üst üste binmesin).
    if (inFlight.current) return;
    inFlight.current = true;
    const controller = new AbortController();
    abort.current = controller;
    try {
      // Yanıt gelmezse istek zaman aşımına uğrar; liste "yüklenemedi" gösterir ve sonraki yoklama yeniden dener.
      const query = new URLSearchParams({ filter, limit: String(limit) });
      if (initialJob) query.set("job", initialJob);
      if (project) query.set("project", project);
      const res = await fetch(`/api/jobs/hub?${query}`, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(REQUEST_MS)]) });
      if (!res.ok) throw new Error("hub");
      const body = (await res.json()) as HubData;
      if (!controller.signal.aborted) { setHub(body); setCounts(body.counts); setProjects(body.projects); setFailed(false); }
    } catch { if (!controller.signal.aborted) setFailed(true); } finally { if (abort.current === controller) inFlight.current = false; }
  }, [filter, limit, initialJob, project]);
  // Silme sonrası yenileme, o anki süzgeçle çalışsın diye son `load` burada tutulur.
  const loadRef = useRef(load);
  useEffect(() => { loadRef.current = load; }, [load]);
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), POLL_MS);
    // Süzgeç değişince süren eski istek iptal edilir; eski liste yeni süzgecin yerine yazılmaz.
    return () => { clearInterval(timer); abort.current?.abort(); inFlight.current = false; };
  }, [load]);

  const shown = hub?.items ?? [];
  const fresh = shown.find((item) => item.id === selectedId);
  useEffect(() => { if (fresh) setPinned(fresh); }, [fresh]);
  useEffect(() => { if (!autoId && shown[0]) setAutoId(shown[0].id); }, [autoId, shown]);
  const selected = fresh ?? (selectedId ? pinned : undefined) ?? shown.find((item) => item.id === autoId) ?? shown[0];
  const removable = shown.filter(deletable);
  // Süzgeç ya da yenileme sonrası ekranda olmayan işler seçimden düşer; silinecek şey her zaman görünendir.
  const marked = removable.filter((item) => checked.has(keyOf(item)));
  const toggle = (item: HubItem) => setChecked((prev) => { const next = new Set(prev); if (!next.delete(keyOf(item))) next.add(keyOf(item)); return next; });
  // İşaretli iş kalmadıysa (silindi, süzgeçten çıktı) açık onay sorusu da kapanır.
  useEffect(() => { if (!marked.length) setAsking(false); }, [marked.length]);
  const videoCount = marked.filter((item) => item.kind === "video").length;
  const atlasCount = marked.filter((item) => item.kind === "game-asset").length;
  const askText = (videoCount ? t("jobs.hub.delete.askVideos", { n: marked.length, v: videoCount }) : t("jobs.hub.delete.ask", { n: marked.length })) + (atlasCount ? ` ${t("jobs.hub.delete.atlasNote")}` : "");
  const allMarked = removable.length > 0 && marked.length === removable.length;
  const removeItems = async (items: HubItem[]) => {
    setDeleting(true);
    setDeleteNote(undefined);
    try {
      // Sunucu tek istekte en çok HUB_DELETE_MAX iş siler; daha çok seçim parçalara bölünür. Bir parça başarısız olursa durulur.
      const results: HubDeleteResult[] = [];
      let stopped: string | undefined;
      for (let from = 0; from < items.length; from += HUB_DELETE_MAX) {
        try {
          const res = await fetch("/api/jobs/hub", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ items: items.slice(from, from + HUB_DELETE_MAX).map((item) => ({ id: item.id, ...(item.projectId ? { projectId: item.projectId } : {}) })) }) });
          const body = (await res.json().catch(() => ({}))) as { results?: HubDeleteResult[]; error?: string };
          if (!res.ok || !body.results) { stopped = body.error ?? t("common.actionFailed"); break; }
          results.push(...body.results);
        } catch {
          // Ağ koptuysa o ana kadar silinenler sayılır; kalanlar "durduruldu" olarak bildirilir.
          stopped = t("common.actionFailed");
          break;
        }
      }
      if (!results.length) { setDeleteNote(stopped); return; }
      const failed = results.filter((r) => !r.ok);
      const okIds = new Set(results.filter((r) => r.ok).map((r) => r.id));
      const okCount = okIds.size;
      const unprocessed = items.length - results.length;
      const reason = (failed.map((r) => `${r.title ?? r.id}: ${r.error ?? ""}`).join("; ") + (stopped ? ` ${stopped}` : "")).trim();
      setDeleteNote(failed.length || stopped ? t("jobs.hub.delete.partial", { ok: okCount, failed: failed.length + unprocessed, reason }) : t("jobs.hub.delete.done", { n: okCount }));
      // Yalnız silinenler işaretten düşer; silinemeyenler ve başka işaretler kalır.
      setChecked((prev) => { const next = new Set(prev); for (const item of items) if (okIds.has(item.id)) next.delete(keyOf(item)); return next; });
      setAsking(false);
      setSelectedId(undefined);
      setPinned(undefined);
      setAutoId(undefined);
      // Süren eski yoklama varsa bırakılır; liste o anki süzgeçle hemen yenilenir.
      abort.current?.abort();
      inFlight.current = false;
      await loadRef.current();
    } catch { setDeleteNote(t("common.actionFailed")); } finally { setDeleting(false); }
  };
  // "Daha fazla göster" listenin hem üstünde hem altında olur; sınıra varılınca nedeni söylenir.
  const moreBar = hub?.truncated ? <p className="flex flex-wrap items-center gap-3 text-xs text-muted">{t("jobs.hub.truncated", { n: shown.length })}{limit < HUB_LIMIT_MAX ? <button type="button" className="btn-ghost px-3 py-1" onClick={() => setLimit((current) => Math.min(current + HUB_LIMIT, HUB_LIMIT_MAX))}>{t("jobs.hub.showMore")}</button> : <span>{t("jobs.hub.maxReached", { n: HUB_LIMIT_MAX })}</span>}</p> : null;
  const countOf = (f: HubFilter) => !counts ? 0 : f === "all" ? counts.total : counts[f];

  return <section className="grid gap-4">
    {projects && <label className="flex w-fit max-w-full flex-wrap items-center gap-2 text-sm">{t("job-failure.hub.projectFilter")}
      <select className="max-w-full rounded border border-line bg-card px-2 py-1" value={project} onChange={(event) => {
        setProject(event.target.value); setHub(undefined); setLimit(HUB_LIMIT); setAutoId(undefined); setSelectedId(undefined); setPinned(undefined);
      }}>
        <option value="">{t("job-failure.hub.projectsAll")}</option>
        <option value="projesiz">{t("job-failure.hub.projectless")}</option>
        {projects.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label>}
    <div role="tablist" aria-label={t("jobs.hub.title")} className="flex flex-wrap gap-2">
      {HUB_FILTERS.map((f) => <button key={f} type="button" role="tab" aria-selected={filter === f} className={`${filter === f ? "btn-primary" : "btn-ghost"} px-3 py-1.5 text-xs`} onClick={() => { setFilter(f); setLimit(HUB_LIMIT); setHub(undefined); setAutoId(undefined); }}>{t(`jobs.hub.filter.${f}` as MessageKey)} ({countOf(f)})</button>)}
    </div>
    {removable.length > 0 && <div className="card flex flex-wrap items-center gap-3 p-3 text-sm">
      <label className="flex cursor-pointer items-center gap-2"><input type="checkbox" checked={allMarked} onChange={() => setChecked(allMarked ? new Set() : new Set(removable.map(keyOf)))} /> {t("jobs.hub.delete.selectAll", { n: removable.length })}</label>
      {marked.length > 0 && !asking && <button type="button" className="btn-ghost inline-flex items-center gap-1.5 px-3 py-1.5 text-xs hover:text-bad" onClick={() => setAsking(true)}><Trash2 size={14} /> {t("jobs.hub.delete.selected", { n: marked.length })}</button>}
      {asking && marked.length > 0 && <span role="alertdialog" aria-label={askText} className="flex flex-wrap items-center gap-2 rounded-lg border border-bad/50 px-3 py-1.5">
        <span>{askText}</span>
        <button type="button" className="btn-ghost px-3 py-1" disabled={deleting} onClick={() => setAsking(false)}>{t("home.delete.no")}</button>
        <button type="button" className="btn bg-bad px-3 py-1 text-white hover:brightness-110" disabled={deleting} autoFocus onClick={() => void removeItems(marked)}><Trash2 size={14} /> {t("home.delete.yes")}</button>
      </span>}
    </div>}
    {deleteNote && <p role="status" className="text-sm text-muted">{deleteNote}</p>}
    {failed && <p role="alert" className="text-sm text-bad">{t("jobs.hub.loadFailed")}</p>}
    {!hub && !failed && <p role="status" className="text-sm text-muted">{t("jobs.hub.loading")}</p>}
    {hub && !shown.length && <div className="card grid gap-2 text-sm text-muted"><p>{t(hub.counts.total ? "jobs.hub.empty" : "jobs.hub.emptyAll")}</p><Link className="btn-primary w-fit px-3 py-1.5" href={toolsHref()}>{t("jobs.hub.create")}</Link></div>}
    {moreBar}
    {selected && <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <div className="grid content-start gap-2"><ul className="grid content-start gap-2" aria-label={t("jobs.hub.list")}>
        {shown.map((item) => <li key={keyOf(item)} className="flex items-start gap-2">
          {deletable(item) ? <input type="checkbox" className="mt-4" aria-label={t("jobs.hub.delete.select", { title: item.title })} checked={checked.has(keyOf(item))} onChange={() => toggle(item)} /> : <span className="w-[13px] shrink-0" aria-hidden />}
          <button type="button" aria-pressed={selected.id === item.id} onClick={() => { setSelectedId(item.id); setPinned(item); }} className={`card grid min-w-0 flex-1 gap-1 p-3 text-left transition hover:border-accent ${selected.id === item.id ? "border-accent" : ""}`}>
            <span className="flex flex-wrap items-center gap-2"><StatusChip status={item.status} stopped={item.cardState === "stopped"} /><span className="text-xs text-muted">{t(`work.kind.${item.kind}.title` as MessageKey)}{item.projectName ? ` · ${item.projectName}` : ""}</span></span>
            <span className="break-words font-medium [overflow-wrap:anywhere]">{item.title}</span>
            <span className="text-xs text-muted">{summaryLine(item, t)}</span>
          </button>
        </li>)}
      </ul>{shown.length > 10 && moreBar}</div>
      {/* Dar ekranda ayrıntı listenin üstünde, geniş ekranda uzun listede kaydırırken sağda yapışık kalır. */}
      <div className="max-lg:order-first lg:sticky lg:top-4 lg:self-start"><JobDetail key={keyOf(selected)} item={selected} outside={!shown.some((item) => item.id === selected.id)} busy={deleting} onDelete={deletable(selected) ? () => removeItems([selected]) : undefined} /></div>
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

function JobDetail({ item, outside, busy, onDelete }: { item: HubItem; outside: boolean; busy: boolean; onDelete?: () => Promise<void> }) {
  const { t } = useI18n();
  const [confirm, setConfirm] = useState(false);
  const action = item.failureAction;
  const href = action === "connections" ? CONNECTIONS_HREF
    : action === "models" ? TASK_MODELS_HREF
    : action === "wait" ? item.logHref ?? item.href
      : action === "other-model" && item.projectId && item.kind !== "video"
        ? tryAnotherModelHref({ ...item, projectId: item.projectId }) : item.href;
  return <section className="card grid content-start gap-3" aria-label={item.title}>
    <div className="flex flex-wrap items-center gap-2"><StatusChip status={item.status} stopped={item.cardState === "stopped"} /><h2 className="min-w-0 break-words font-semibold [overflow-wrap:anywhere]">{item.title}</h2></div>
    {outside && <p className="text-xs text-muted">{t("jobs.hub.notInFilter")}</p>}
    <p className="text-sm">{summaryLine(item, t)}</p>
    {item.status === "stalled" && <p className="text-sm text-muted">{t("jobs.hub.stalledHelp")}</p>}
    {item.status === "waiting" && <p className="text-sm text-muted">{t("jobs.hub.waitingHelp")}</p>}
    <div className="flex flex-wrap gap-3 text-sm"><Link className="btn-primary px-3 py-1.5" href={href}>{item.failureButton ?? t("jobs.hub.open")}</Link>{item.logHref && <Link className="text-accent underline" href={item.logHref}>{t("jobs.hub.openLog")}</Link>}</div>
    {onDelete && (confirm
      ? <div role="alertdialog" aria-label={t("work.delete")} className="grid gap-2 rounded-xl border border-bad/50 p-3 text-sm"><p>{t(item.kind === "game-asset" ? "work.delete.askAtlas" : "work.delete.ask", { title: item.title })}</p><div className="flex justify-end gap-2"><button type="button" className="btn-ghost px-3 py-1" disabled={busy} onClick={() => setConfirm(false)}>{t("home.delete.no")}</button><button type="button" className="btn bg-bad px-3 py-1 text-white hover:brightness-110" disabled={busy} autoFocus onClick={() => void onDelete().then(() => setConfirm(false))}><Trash2 size={14} /> {t("home.delete.yes")}</button></div></div>
      : <button type="button" className="btn-ghost inline-flex w-fit items-center gap-1.5 px-3 py-1.5 text-xs hover:text-bad" onClick={() => setConfirm(true)}><Trash2 size={14} /> {t("work.delete")}</button>)}
    <div>
      <h3 className="text-sm font-medium">{t("jobs.hub.recent")}</h3>
      {item.activity.length ? <ul className="mt-1 divide-y divide-line/40">{item.activity.map((entry, i) => <ActivityLine key={`${entry.at}-${i}`} entry={entry} />)}</ul> : <p className="mt-1 text-sm text-muted">{t(item.kind === "video" ? "jobs.hub.noLogVideo" : "jobs.hub.noEvents")}</p>}
    </div>
  </section>;
}
