"use client";

import Link from "next/link";
import { AlertTriangle, CircleAlert, RotateCcw } from "lucide-react";
import type { WorkState, WorkStatusInfo } from "@ys/pipeline/light";
import { useI18n } from "../app/locale-provider";
import { PhotoRetryButton } from "../app/projects/[id]/photo-retry-button";
import { describeWorkFailure } from "../lib/work-failure";
import { WorkRetryButton } from "./work-retry-button";

/** Hatalı veya takılmış işin üstünde neyin neden başarısız olduğunu ve sonraki adımları gösterir. */
export function WorkFailureSummary({
  work,
  status,
  onRetry,
  onStarted,
  retrying = false,
  hideRetry = false,
  hideAnotherModel = false,
  running = false,
}: {
  work: WorkState;
  status: WorkStatusInfo;
  /** Üst bileşen özel yeniden deneme akışı sağlıyorsa (ör. 3D model) çağrılır. */
  onRetry?: () => void;
  /** Retry isteği kabul edildiğinde canlı yoklamayı başlatmak için. */
  onStarted?: () => void;
  retrying?: boolean;
  hideRetry?: boolean;
  hideAnotherModel?: boolean;
  running?: boolean;
}) {
  const { t, locale } = useI18n();
  const retryRunning = status.status === "running" || running;
  const info = describeWorkFailure(work, status, locale);
  if (!info) return null;

  const items = work.kind === "game-asset" ? work.items ?? [] : [];
  // Başarısız öğe varsa hiç gönderilmemişler de gider: üretim ilk hatada durur.
  const failedIndices = items.some((i) => i.status === "failed")
    ? items.filter((i) => i.status === "failed" || i.status === "pending").map((i) => i.index)
    : [];
  // Sonucu belirsiz öğe ücretlenmiş olabilir: toplu düğme onu göndermez, kullanıcı öğe listesinden seçer.
  const pickOnly = !failedIndices.length && items.some((i) => i.status === "unknown");

  return (
    <section
      role="region"
      aria-label={info.title}
      className={`card space-y-3 ${info.stalled ? "border-warn/50 bg-warn/10" : "border-bad/50 bg-bad/10"}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          {info.stalled
            ? <AlertTriangle size={18} className="mt-0.5 shrink-0 text-warn" />
            : <CircleAlert size={18} className="mt-0.5 shrink-0 text-bad" />}
          <div className="min-w-0 space-y-1">
            <h2 className={`text-sm font-semibold ${info.stalled ? "text-warn" : "text-bad"}`}>{info.title}</h2>
            {(info.provider || info.model) && (
              <div className="flex flex-wrap gap-1.5 text-[11px] text-muted">
                {info.provider && <span className="rounded border border-line px-1.5 py-0.5 font-mono">{info.provider}</span>}
                {info.model && <span className="rounded border border-line px-1.5 py-0.5 font-mono">{info.model}</span>}
              </div>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!hideRetry && !pickOnly && (onRetry ? (
            <button type="button" disabled={retrying || retryRunning} onClick={onRetry} className="btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs">
              <RotateCcw size={13} />
              {retryRunning ? t("work.live.title") : retrying ? t("work.fail.retrying") : t("work.fail.retry")}
            </button>
          ) : work.kind === "photo" ? (
            <PhotoRetryButton
              projectId={work.projectId}
              workId={work.id}
              input={work.input}
              initialBudgetUsd={typeof work.input.budgetUsd === "number" ? work.input.budgetUsd : undefined}
              disabled={retryRunning}
              running={retryRunning}
              onStarted={onStarted}
            />
          ) : work.kind !== "video" ? (
            <WorkRetryButton
              projectId={work.projectId}
              workId={work.id}
              retryItems={failedIndices.length ? failedIndices : undefined}
              disabled={retryRunning}
              running={retryRunning}
              onStarted={onStarted}
            />
          ) : null)}
          {!hideAnotherModel && <Link href={info.tryAnotherModelHref} className="btn-ghost px-3 py-1.5 text-xs">{t("work.fail.tryAnotherModel")}</Link>}
          {info.agentSettingsHref && (
            <Link href={info.agentSettingsHref} className="btn-ghost px-3 py-1.5 text-xs">
              {t("work.fail.agentSettings")}
            </Link>
          )}
        </div>
      </div>

      <dl className="grid gap-1.5 text-xs sm:grid-cols-[auto_1fr] sm:gap-x-3">
        <dt className="font-medium text-muted">{t("work.fail.why")}:</dt>
        <dd className="min-w-0 break-words [overflow-wrap:anywhere]">{info.reason}</dd>
        <dt className="font-medium text-muted">{t("work.fail.nextStep")}:</dt>
        <dd className="min-w-0 break-words text-muted [overflow-wrap:anywhere]">{info.nextStep}</dd>
      </dl>
    </section>
  );
}
