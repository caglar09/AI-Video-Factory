"use client";

import { useState } from "react";
import type { AttemptRecord, WorkActivityEntry } from "@ys/pipeline/light";
import { useI18n } from "../../app/locale-provider";
import { durationText, errorAttempts, jobLogLines, logDownloadHref } from "../../lib/job-log-text";
import { resolveStageLabel } from "../../lib/work-failure";
import { ActivityLine } from "../activity-log";
import { buttonClass, Dugme } from "./button";

interface AttemptProps {
  attempts: AttemptRecord[] | null;
  onlyErrors?: boolean;
  activity?: WorkActivityEntry[];
  /** İş sürüyor: deneme kaydı henüz yazılmamış olabilir. */
  running?: boolean;
}

/** Eski sürümde yapılan iş: bir şeyler olmuş ama deneme dosyası yok. Yeni açılmış ya da süren iş eski sayılmaz. */
const isLegacy = ({ attempts, activity = [], running }: AttemptProps) => !attempts && !running && activity.length > 0;

const shownActivity = (activity: WorkActivityEntry[], errors?: boolean) =>
  errors ? activity.filter(({ level }) => level === "error") : activity;

const heading = (entry: AttemptRecord) => [entry.httpStatus && `HTTP ${entry.httpStatus}`, entry.code, entry.message].filter(Boolean).join(" · ");

const TONE: Partial<Record<AttemptRecord["outcome"], string>> = { ok: "text-kit-green", failed: "text-kit-red", budget: "text-kit-red" };

/** Servisin ham cevabı üç satırda kesilir; basınca tamamı açılır (uzun cevap tabloyu bozmasın). */
function Raw({ text }: { text: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return <button type="button" aria-expanded={open} title={t(open ? "job-failure.attempts.less" : "job-failure.attempts.more")} onClick={() => setOpen(!open)} className="kit-focus block w-full cursor-pointer rounded text-left font-mono text-kit-tiny text-kit-soft">
    <span className={`block whitespace-pre-wrap [overflow-wrap:anywhere] ${open ? "" : "line-clamp-3"}`}>{text}</span>
  </button>;
}

/** Teknik tablo geniş ekranda dört sütun, dar ekranda kart sıraları kullanır. */
export function AttemptTable({ attempts, onlyErrors, activity = [], running }: AttemptProps) {
  const { locale, t } = useI18n();
  if (isLegacy({ attempts, activity, running })) {
    return <div className="grid gap-2">
      <p className="text-kit text-kit-soft">{t("job-failure.attempts.legacy")}</p>
      <ul>{shownActivity(activity, onlyErrors).map((entry, index) => <ActivityLine key={`${entry.at}-${index}`} entry={entry} />)}</ul>
    </div>;
  }
  const rows = errorAttempts(attempts ?? [], onlyErrors);
  if (!rows.length) return <p className="text-kit text-kit-soft">{t("job-failure.attempts.empty")}</p>;
  const columns = ["job-failure.attempts.stage", "job-failure.attempts.provider", "job-failure.attempts.result", "job-failure.attempts.duration"] as const;
  return <div role="table" aria-label={t("job-failure.attempts.title")} data-part="deneme-tablosu" className="divide-y divide-kit-line">
    <div role="row" className="sr-only text-kit-small text-kit-soft sm:not-sr-only sm:grid sm:grid-cols-[16fr_26fr_40fr_18fr] sm:gap-2"><>{columns.map((column) => <span key={column} role="columnheader">{t(column)}</span>)}</></div>
    {rows.map((entry) => <div key={entry.id} role="row" className="grid gap-2 py-3 text-kit [overflow-wrap:anywhere] sm:grid-cols-[16fr_26fr_40fr_18fr]">
      <div role="cell" className="font-medium">{resolveStageLabel(t, entry.stage)}{entry.item && <span className="block font-normal text-kit-soft">{entry.item}</span>}</div>
      <div role="cell">{[entry.providerId, entry.model].filter(Boolean).join(" · ") || "—"}</div>
      <div role="cell">
        <span className={TONE[entry.outcome]}>{heading(entry) || t(`job-failure.attempts.outcome.${entry.outcome}`)}</span>
        {entry.fallbackTo && <span className="block text-kit-soft">{t("job-failure.attempts.fallback", { name: entry.fallbackTo })}</span>}
        {entry.raw && <Raw text={entry.raw} />}
      </div>
      <div role="cell" className="text-kit-soft">{durationText(entry.durationMs, locale)}</div>
    </div>)}
  </div>;
}

/** Kopyala düğmesi ve sonucu; İşler'in "Bütün loglar" sekmesi de kullanır. */
export function CopyButton({ text }: { text: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState<"job-failure.attempts.copied" | "job-failure.attempts.copyFailed">();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied("job-failure.attempts.copied");
    } catch {
      setCopied("job-failure.attempts.copyFailed");
    }
  };
  return <>
    <Dugme size={36} onClick={() => void copy()} disabled={!text}>{t("job-failure.attempts.copy")}</Dugme>
    <span role="status" className="text-kit-small text-kit-soft">{copied && t(copied)}</span>
  </>;
}

/** Log metninin kutusu (§8.1: 12,5/21 eş aralıklı). */
export function LogBox({ text }: { text: string }) {
  return <pre className="rounded-xl bg-kit-ground px-4 py-3.5 font-mono text-[12.5px]/[21px] whitespace-pre-wrap text-kit-log [overflow-wrap:anywhere]">{text}</pre>;
}

export function TechnicalLog({ attempts, onlyErrors, activity = [], running, downloadHref }: AttemptProps & { downloadHref?: string }) {
  const { locale, t } = useI18n();
  const legacy = isLegacy({ attempts, activity, running });
  const text = jobLogLines(t, locale, { attempts, activity }, { errors: onlyErrors }).join("\n");
  return <section aria-label={t("job-failure.attempts.log")} className="grid gap-3">
    <div className="flex flex-wrap items-center gap-2">
      <CopyButton text={text} />
      {downloadHref && <a className={buttonClass("secondary", 36)} href={logDownloadHref(downloadHref, onlyErrors)} download>{t("job-failure.attempts.download")}</a>}
    </div>
    {legacy && <p className="text-kit text-kit-soft">{t("job-failure.attempts.legacy")}</p>}
    {text ? <LogBox text={text} /> : !legacy && <p className="text-kit text-kit-soft">{t("job-failure.attempts.empty")}</p>}
  </section>;
}
