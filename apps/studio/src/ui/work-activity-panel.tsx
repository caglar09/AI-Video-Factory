"use client";

import { useState, type ReactNode } from "react";
import type { WorkState, WorkStatusInfo } from "@ys/pipeline/light";
import { useI18n } from "../app/locale-provider";
import type { JobView } from "../lib/types";
import { ActivityLog } from "./activity-log";
import { approveWorkCostRequest, CostApprovalCard } from "./cost-approval-card";
import { StatusChip } from "./status-chip";
import { useWorkPoll } from "./use-work-poll";
import { WorkFailureSummary } from "./work-failure-summary";
import { WorkRunningSummary } from "./work-running-summary";
import { WorkErrorDetails } from "./work-error-details";
import { workErrorDetailText } from "../lib/work-failure";

/**
 * Fotoğraf ve karakter gibi iş sayfalarında durum çipi, üst hata özeti ve canlı etkinlik günlüğünü yönetir.
 * Studio okuma kurallarına uyar: sonraki yoklama önceki istek tamamlandıktan sonra zamanlanır.
 */
export function WorkLivePanel({
  initialWork,
  initialJob,
  initialStatus,
  title,
  subtitle,
  children,
}: {
  initialWork: WorkState;
  initialJob: JobView | null;
  initialStatus: WorkStatusInfo;
  title: string;
  subtitle: string;
  children?: ReactNode;
}) {
  const { t, locale } = useI18n();
  const [work, setWork] = useState<WorkState>(initialWork);
  const [job, setJob] = useState<JobView | null>(initialJob);
  const [status, setStatus] = useState<WorkStatusInfo>(() => initialJob?.status === "running" ? { status: "running", stage: initialWork.activeStage ?? initialStatus.stage } : initialStatus);

  const { polling, loadFailed, startPolling, refresh } = useWorkPoll<JobView>({
    projectId: work.projectId,
    workId: work.id,
    initialStatus,
    initialJob,
    onPayload: (body, fallbackStatus) => {
      const nextWork = body.work!;
      const nextJob = body.job ?? null;
      const nextStatus = body.status ?? fallbackStatus(nextWork, nextJob);
      setWork(nextWork);
      setJob(nextJob);
      setStatus(nextStatus);
      return nextStatus;
    },
  });

  const handleRetryStarted = () => {
    setStatus({ status: "running", stage: status.stage });
    startPolling();
  };

  return (
    <div className="space-y-6">
      <header className="card flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="break-words text-2xl font-semibold [overflow-wrap:anywhere]">{title}</h1>
          <p className="mt-1 text-sm text-muted">{subtitle}</p>
        </div>
        <StatusChip status={status.status} stopped={Boolean(work.stoppedAt)} />
      </header>

      {loadFailed && (
        <p role="status" className="rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-xs text-warn">
          {t("work.fail.staleWarning")}
        </p>
      )}

      {work.waitingFor === "cost" && work.costRequest ? (
        job?.status !== "running" && (
          <CostApprovalCard request={work.costRequest} onApprove={async () => {
            // Reddedilirse kayıt yeniden okunur: kart güncel soruyu gösterir.
            await approveWorkCostRequest(work.projectId, work.id, work.costRequest!).catch(async (e: unknown) => { await refresh(); throw e; });
            handleRetryStarted();
          }} />
        )
      ) : work.waitingFor && (
        <p className="card border-accent/40 text-sm text-accent">
          {t("projects.work.waiting", { gate: work.waitingFor })}
        </p>
      )}

      <WorkRunningSummary work={work} job={job} status={status} />
      <WorkFailureSummary work={work} status={status} onStarted={handleRetryStarted} hideAnotherModel running={job?.status === "running"} />
      {job?.status !== "running" && status.status !== "running" && work.lastError && <WorkErrorDetails error={workErrorDetailText(work.lastError, locale)} label={t("projects.work.details")} />}

      {children}

      <section className="card space-y-3">
        <h2 className="text-lg font-semibold">{t("act.title")}</h2>
        <ActivityLog
          activity={work.activity ?? []}
          job={job}
          live={polling}
          stalled={status.status === "stalled"}
          emptyMessage={t("act.work.empty")}
        />
      </section>
    </div>
  );
}
