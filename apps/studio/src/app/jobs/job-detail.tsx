"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { AttemptRecord, WorkActivityEntry } from "@ys/pipeline/light";
import type { MessageKey } from "../../lib/i18n";
import type { HubItem } from "../../lib/jobs-hub-types";
import { toolHref, videoStopHref } from "../../lib/routes";
import { tryAnotherModelHref } from "../../lib/work-failure";
import { AttemptTable, TechnicalLog } from "../../ui/kit/attempts";
import { Dugme } from "../../ui/kit/button";
import { CONNECTIONS_HREF, TASK_MODELS_HREF } from "../../ui/kit/links";
import { useVisiblePoll } from "../../ui/use-work-poll";
import { useI18n } from "../locale-provider";
import { DeleteAsk } from "./delete-ask";
import { cardOf, rowLine, statusText } from "./job-line";
import { currentFailure, OtherModel, retryTarget, type ModelChoice } from "./other-model";

type Log = { attempts: AttemptRecord[] | null; activity: WorkActivityEntry[] };

const TONE = { error: "text-kit-red", waiting: "text-kit-accent", running: "text-kit-blue", done: "text-kit-green", stopped: "text-kit-soft" } as const;

/** Onay bekleyen işin tek düğmesi: karar kendi ekranında verilir (Stüdyo kartındaki sözlerle). */
export function waitingAction(item: HubItem): { label: MessageKey; href: string } {
  const video = item.episodeId;
  if (item.gate === "cost") return { label: "studio.action.approve", href: item.href };
  if (video && item.gate === "script") return { label: "studio.action.script", href: videoStopHref(video, "script") };
  if (video && item.gate === "concept") return { label: "studio.action.cast", href: videoStopHref(video, "cast") };
  if (video && item.gate === "preview") return { label: "studio.action.preview", href: videoStopHref(video, "preview") };
  if (video) return { label: "studio.action.analysis", href: videoStopHref(video, "analysis") };
  if (item.gate === "review") return { label: "studio.action.review", href: item.href };
  if (item.kind === "character") return { label: "studio.action.views", href: item.href };
  return { label: "studio.action.open", href: item.href };
}

/** `level`: başlık düzeyi; sayfa başlığının hemen altında duran kutu 2 ister. */
export function Kutu({ title, children, tools, level = 3 }: { title?: string; children: ReactNode; tools?: ReactNode; level?: 2 | 3 }) {
  const Baslik = `h${level}` as const;
  return (
    <div className="flex flex-col gap-4 rounded-[18px] border border-kit-line bg-kit-card p-5">
      {(title || tools) && <div className="flex flex-wrap items-center gap-2">
        {title && <Baslik className="flex-[1_1_200px] text-[16px]/[23px] font-semibold">{title}</Baslik>}
        {tools}
      </div>}
      {children}
    </div>
  );
}

/** Log süzgeci: "Hepsi" ya da "Yalnız hatalar". */
export function LogFilter({ errors, onChange }: { errors: boolean; onChange: (errors: boolean) => void }) {
  const { t } = useI18n();
  const chip = (value: boolean, label: string) => (
    <button type="button" aria-pressed={errors === value} onClick={() => onChange(value)} className={`kit-focus min-h-9 cursor-pointer rounded-[10px] border px-3.5 text-kit whitespace-nowrap ${errors === value ? "border-kit-accent bg-kit-selected text-kit-accent" : "border-kit-line bg-kit-card text-kit-soft"}`}>{label}</button>
  );
  return <div role="group" aria-label={t("jobs.view.filter")} className="flex gap-2">{chip(false, t("jobs.view.all"))}{chip(true, t("jobs.view.errorsOnly"))}</div>;
}

interface Props {
  item: HubItem;
  /** Silme sürüyor. */
  deleting: boolean;
  onDelete: () => Promise<void>;
  /** İş yeniden başlatıldı: liste hemen yenilensin. */
  onChanged: () => void;
}

/** Seçili işin ayrıntısı: ne oldu, hangi denemede takıldı, teknik log. */
export function JobDetail({ item, deleting, onDelete, onChanged }: Props) {
  const { t, locale } = useI18n();
  const [log, setLog] = useState<Log>();
  const [logFailed, setLogFailed] = useState(false);
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; failed?: boolean }>();
  const [asking, setAsking] = useState(false);

  const query = new URLSearchParams({ job: item.id, ...(item.projectId ? { project: item.projectId } : {}) }).toString();
  const load = async (signal: AbortSignal) => {
    try {
      const response = await fetch(`/api/jobs/logs?${query}`, { signal });
      // Kaydı olmayan iş (karakter bankasına çizim): deneme yok, listedeki olaylar gösterilir.
      if (response.status === 404) setLog({ attempts: null, activity: item.activity });
      else if (!response.ok) throw new Error(String(response.status));
      else setLog((await response.json()) as Log);
      setLogFailed(false);
    } catch {
      if (!signal.aborted) setLogFailed(true);
    }
  };
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    const controller = new AbortController();
    void loadRef.current(controller.signal);
    return () => controller.abort();
  }, [query, item.status, item.at]);
  useVisiblePoll(load, item.status === "running", query);

  const card = cardOf(item);
  // Banka çizimi deneme kaydı tutmaz: kaydın olmaması "eski sürümde yapıldı" demek değildir.
  const drawingJob = item.kind === "character" && !item.projectId;
  const unrecorded = item.status === "running" || drawingJob;
  const localizedFailure = item.failureByLocale?.[locale];
  // Seçili dilin kaydı varsa ayrıntısı da oradandır; yoksa öteki dilin ayrıntısı gösterilmez.
  const failureDetail = localizedFailure ? localizedFailure.detail : item.failureDetail;
  const broken = card === "error" || card === "stopped";
  // Karakter bankasına çizimin iş kaydı yoktur; videosu silinmiş iş de sürdürülemez.
  const resumable = broken && item.draftReason !== "videoMissing" && (item.kind === "video" ? Boolean(item.episodeId) : Boolean(item.projectId));
  const target = resumable && !item.itemRetry ? retryTarget(item, log?.attempts ?? null) : undefined;
  const failed = currentFailure(item, log?.attempts ?? null);

  const resume = async (choice: ModelChoice = {}) => {
    setBusy(true);
    setNote(undefined);
    try {
      const [url, body] = item.kind === "video" && item.episodeId
        ? [`/api/episodes/${encodeURIComponent(item.episodeId)}/action`, { type: "resume", ...choice }]
        : [`/api/projects/${encodeURIComponent(item.projectId!)}/works`, { workId: item.id, ...choice }];
      const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (!response.ok) {
        const answer = (await response.json().catch(() => ({}))) as { error?: string };
        setNote({ text: answer.error ?? t("common.actionFailed"), failed: true });
        return;
      }
      setNote({ text: t("jobs.view.started") });
      onChanged();
    } catch {
      setNote({ text: t("common.actionFailed"), failed: true });
    } finally {
      setBusy(false);
    }
  };

  /** "Ne oldu?" kutusundaki tek bağlantı: hatayı düzelten ekran. */
  const fix = !broken ? undefined
    : item.failureAction === "connections"
      ? { label: localizedFailure?.button ?? item.failureButton ?? t("job-failure.button.connections"), href: failed?.providerId ? `${CONNECTIONS_HREF}?service=${encodeURIComponent(failed.providerId)}` : CONNECTIONS_HREF }
      : item.failureAction === "models" ? { label: localizedFailure?.button ?? item.failureButton ?? t("job-failure.button.models"), href: TASK_MODELS_HREF }
      : item.failureAction === "approve-cost" ? { label: localizedFailure?.button ?? item.failureButton ?? t("job-failure.button.limit"), href: item.href }
      : undefined;
  const formHref = () => item.projectId ? tryAnotherModelHref({ id: item.id, kind: item.kind, projectId: item.projectId }) : toolHref(item.kind);
  // İçerik reddinde tarif değişir: videoda videonun kendi ekranında, ötekilerde girdileriyle açılan formda. Model listesi
  // kurulamıyorsa "Başka modelle dene" de eski yolundan, formdan ya da Görev modelleri'nden yapılır.
  const otherHref = broken && item.failureRecipe ? (item.kind === "video" ? item.href : formHref())
    : !target && log && item.failureAction === "other-model" ? (item.kind === "video" ? TASK_MODELS_HREF : formHref())
      : undefined;
  const retryLabel = t(card === "error" ? "job-failure.button.retry" : item.draftReason === "notStarted" ? "jobs.view.start" : "studio.action.resume");
  const waiting = card === "waiting" ? waitingAction(item) : undefined;
  // Süren iş önce durdurulur; onay bekleyen iş de tek tek silinebilir.
  const deletable = item.status !== "running";

  return (
    <section aria-label={item.title} className="flex min-w-0 flex-col gap-4">
      <Kutu>
        <div className="flex flex-wrap items-start gap-3">
          <div className="flex-[1_1_320px]">
            <h2 className="text-[22px]/8 font-semibold tracking-[-.02em] [overflow-wrap:anywhere]">{item.title}</h2>
            <p className={`text-kit ${TONE[card]}`}>{statusText(item, t, locale)}</p>
          </div>
          {/* Oyun varlığı öğesi seçimi ve hakkı dolan fotoğrafın ücretli yeni çizimi iş sayfasında yapılır. */}
          {resumable && (item.itemRetry
            ? <Dugme look="primary" size={48} href={item.href}>{retryLabel}</Dugme>
            : <Dugme look="primary" size={48} busy={busy} onClick={() => void resume()}>{retryLabel}</Dugme>)}
          {target && <OtherModel target={target} busy={busy} onPick={(choice) => void resume(choice)} />}
          {otherHref && <Dugme size={48} href={otherHref}>{localizedFailure?.button ?? item.failureButton ?? t("job-failure.button.model")}</Dugme>}
          {waiting && <Dugme look="primary" size={48} href={waiting.href}>{t(waiting.label)}</Dugme>}
          <Dugme look={card === "done" ? "primary" : "secondary"} size={48} href={item.href}>{t("jobs.view.openWork")}</Dugme>
        </div>
        {note && <p role={note.failed ? "alert" : "status"} className={`text-kit ${note.failed ? "text-kit-red" : "text-kit-soft"}`}>{note.text}</p>}
        {broken && <div className="flex flex-col items-start gap-1.5 rounded-[14px] bg-kit-field p-4">
          <h3 className="text-[15px]/[22px] font-semibold">{t("jobs.view.what")}</h3>
          <p className="[overflow-wrap:anywhere]">{rowLine(item, t, locale)}</p>
          {failureDetail && <p className="text-kit-soft [overflow-wrap:anywhere]">{t("jobs.view.failureDetail", { message: failureDetail })}</p>}
          {card === "error" && failed?.message && <p className="text-kit-soft [overflow-wrap:anywhere]">{t("jobs.view.service", { message: failed.message })}</p>}
          {item.status === "stalled" && <p className="text-kit-soft">{t("jobs.hub.stalledHelp")}</p>}
          {fix && <Link href={fix.href} className="kit-focus mt-1.5 inline-flex min-h-11 items-center rounded font-medium text-kit-accent">{fix.label}</Link>}
        </div>}
        {waiting && <p className="text-kit-soft">{t("jobs.hub.waitingHelp")}</p>}
      </Kutu>
      {logFailed && <p role="alert" className="text-kit text-kit-red">{t("jobs.view.logsFailed")}</p>}
      {!log && !logFailed && <p role="status" className="text-kit text-kit-soft">{t("common.loading")}</p>}
      {log && <>
        {!drawingJob && <Kutu title={t("jobs.view.attempts")}><AttemptTable attempts={log.attempts} activity={log.activity} running={unrecorded} /></Kutu>}
        <Kutu title={t("job-failure.attempts.log")} tools={<LogFilter errors={errorsOnly} onChange={setErrorsOnly} />}>
          <TechnicalLog attempts={log.attempts} activity={log.activity} onlyErrors={errorsOnly} running={unrecorded} downloadHref={item.projectId || item.episodeId || drawingJob ? `/api/jobs/logs?${query}&download=1` : undefined} />
        </Kutu>
      </>}
      {deletable && (asking
        ? <DeleteAsk items={[item]} busy={deleting} onKeep={() => setAsking(false)} onDelete={() => void onDelete().then(() => setAsking(false))} />
        : <div><Dugme look="ghost" size={40} onClick={() => setAsking(true)}>{t("jobs.view.delete")}</Dugme></div>)}
    </section>
  );
}
