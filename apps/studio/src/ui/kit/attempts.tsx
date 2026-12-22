"use client";

import { useState } from "react";
import type { AttemptRecord, WorkActivityEntry } from "@ys/pipeline/light";
import { formatText } from "@ys/core/messages";
import { useI18n } from "../../app/locale-provider";
import { resolveStageLabel } from "../../lib/work-failure";
import { ActivityLine } from "../activity-log";

interface AttemptProps {
  attempts: AttemptRecord[] | null;
  onlyErrors?: boolean;
  activity?: WorkActivityEntry[];
}

const shownAttempts = (attempts: AttemptRecord[], errors?: boolean) =>
  errors ? attempts.filter(({ outcome }) => outcome === "failed" || outcome === "budget") : attempts;

const shownActivity = (activity: WorkActivityEntry[], errors?: boolean) =>
  errors ? activity.filter(({ level }) => level === "error") : activity;

const heading = (entry: AttemptRecord) => [entry.httpStatus && `HTTP ${entry.httpStatus}`, entry.code, entry.message].filter(Boolean).join(" · ");

function LegacyActivity({ activity = [], onlyErrors }: Omit<AttemptProps, "attempts">) {
  const { t } = useI18n();
  return <div className="grid gap-2">
    <p className="text-sm text-muted">{t("job-failure.attempts.legacy")}</p>
    <ul>{shownActivity(activity, onlyErrors).map((entry, index) => <ActivityLine key={`${entry.at}-${index}`} entry={entry} />)}</ul>
  </div>;
}

/** Teknik tablo geniş ekranda dört sütun, dar ekranda kart sıraları kullanır. */
export function AttemptTable({ attempts, onlyErrors, activity }: AttemptProps) {
  const { locale, t } = useI18n();
  if (!attempts) return <LegacyActivity activity={activity} onlyErrors={onlyErrors} />;
  const rows = shownAttempts(attempts, onlyErrors);
  if (!rows.length) return <p className="text-sm text-muted">{t("job-failure.attempts.empty")}</p>;
  const duration = new Intl.NumberFormat(locale, { style: "unit", unit: "millisecond" });
  const columns = ["job-failure.attempts.stage", "job-failure.attempts.provider", "job-failure.attempts.result", "job-failure.attempts.duration"] as const;
  return <div role="table" aria-label={t("job-failure.attempts.title")} className="divide-y divide-line">
    <div role="row" className="sr-only text-muted sm:not-sr-only sm:grid sm:grid-cols-[16fr_26fr_40fr_18fr] sm:gap-2"><>{columns.map((column) => <span key={column} role="columnheader">{t(column)}</span>)}</></div>
    {rows.map((entry) => <div key={entry.id} role="row" className="grid gap-2 py-2 text-sm [overflow-wrap:anywhere] sm:grid-cols-[16fr_26fr_40fr_18fr]">
      <div role="cell">{resolveStageLabel(t, entry.stage)}{entry.item && <span className="block text-muted">{entry.item}</span>}</div>
      <div role="cell">{[entry.providerId, entry.model].filter(Boolean).join(" · ") || "—"}</div>
      <div role="cell">
        {heading(entry) || t(`job-failure.attempts.outcome.${entry.outcome}`)}
        {entry.fallbackTo && <span className="block text-muted">{t("job-failure.attempts.fallback", { name: entry.fallbackTo })}</span>}
      </div>
      <div role="cell">{duration.format(entry.durationMs)}</div>
    </div>)}
  </div>;
}

export function TechnicalLog({ attempts, onlyErrors, activity = [], downloadHref }: AttemptProps & { downloadHref?: string }) {
  const { locale, t } = useI18n();
  const [copied, setCopied] = useState<"job-failure.attempts.copied" | "job-failure.attempts.copyFailed">();
  const lines = attempts ? shownAttempts(attempts, onlyErrors).map((entry) => [
    entry.at, resolveStageLabel(t, entry.stage), entry.item, entry.providerId, entry.model,
    t(`job-failure.attempts.outcome.${entry.outcome}`), heading(entry), entry.raw, `${entry.durationMs} ms`,
  ].filter(Boolean).join(" · ")) : shownActivity(activity, onlyErrors).map((entry) => `${entry.at} · ${formatText(locale, entry.text ?? entry.msg)}`);
  const text = lines.join("\n");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied("job-failure.attempts.copied");
    } catch {
      setCopied("job-failure.attempts.copyFailed");
    }
  };
  return <section aria-label={t("job-failure.attempts.log")} className="grid gap-2">
    <div className="flex flex-wrap gap-3 text-sm">
      <button type="button" onClick={() => void copy()} disabled={!text} className="btn-ghost">{t("job-failure.attempts.copy")}</button>
      {downloadHref && <a className="btn-ghost" href={downloadHref} download>{t("job-failure.attempts.download")}</a>}
      <span role="status">{copied && t(copied)}</span>
    </div>
    {attempts
      ? text ? <pre className="whitespace-pre-wrap text-xs leading-[21px] [overflow-wrap:anywhere]">{text}</pre>
        : <p className="text-sm text-muted">{t("job-failure.attempts.empty")}</p>
      : <LegacyActivity activity={activity} onlyErrors={onlyErrors} />}
  </section>;
}
