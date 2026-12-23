"use client";

import { videoHref, videoStopHref } from "../../../../../lib/routes";
import Link from "next/link";
import { useState } from "react";
import type { WorkActivityEntry, WorkState, WorkStatusInfo } from "@ys/pipeline/light";
import { useI18n } from "../../../../locale-provider";
import { ActivityLog, type ActivityJobInfo } from "../../../../../ui/activity-log";
import { StatusChip } from "../../../../../ui/status-chip";
import { useWorkPoll } from "../../../../../ui/use-work-poll";
import { WorkFailureSummary } from "../../../../../ui/work-failure-summary";
import { WorkRunningSummary } from "../../../../../ui/work-running-summary";
import { WorkErrorDetails } from "../../../../../ui/work-error-details";
import { workErrorDetailText } from "../../../../../lib/work-failure";

const MAX_ACTIVITY = 400;

/**
 * Video işi için bağlı bölümün salt-okunur etkinliğini ve canlı durumunu gösterir.
 * Tek doğruluk kaynağı bölüm günlüğüdür; video işi kendi ikinci günlüğünü tutmaz.
 */
export function VideoWorkActivity({
  initialWork,
  initialJob,
  initialStatus,
  initialActivity,
  episodeId,
  title,
}: {
  initialWork: WorkState;
  initialJob: ActivityJobInfo | null;
  initialStatus: WorkStatusInfo;
  initialActivity: WorkActivityEntry[];
  episodeId: string;
  title: string;
}) {
  const { t, locale } = useI18n();
  const [work, setWork] = useState<WorkState>(initialWork);
  const [job, setJob] = useState<ActivityJobInfo | null>(initialJob);
  const [status, setStatus] = useState<WorkStatusInfo>(() => initialJob?.status === "running" ? { status: "running", stage: initialWork.activeStage ?? initialStatus.stage } : initialStatus);
  const [activity, setActivity] = useState<WorkActivityEntry[]>(() => initialActivity.slice(-MAX_ACTIVITY));

  const { polling, loadFailed } = useWorkPoll<ActivityJobInfo>({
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
      if (Array.isArray(body.activity)) setActivity(body.activity.slice(-MAX_ACTIVITY));
      setStatus(nextStatus);
      return nextStatus;
    },
  });

  return (
    <div className="space-y-6">
      <header className="card flex min-w-0 flex-wrap items-center justify-between gap-3">
        <h1 className="min-w-0 break-words text-2xl font-semibold [overflow-wrap:anywhere]">{title}</h1>
        <StatusChip status={status.status} />
      </header>

      {loadFailed && (
        <p role="status" className="rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-xs text-warn">
          {t("work.fail.staleWarning")}
        </p>
      )}

      <WorkFailureSummary work={work} status={status} hideAnotherModel />
      <WorkRunningSummary work={work} job={job} status={status} activity={activity} />
      {job?.status !== "running" && status.status !== "running" && work.lastError && <WorkErrorDetails error={workErrorDetailText(work.lastError, locale)} label={t("projects.work.details")} />}

      <div className="flex flex-wrap items-center gap-4 text-sm">
        <Link className="text-accent" href={videoHref(episodeId)}>{t("video.openEpisode")}</Link>
        <Link className="text-muted hover:text-accent" href={videoStopHref(episodeId, "details")}>{t("live.allLog")}</Link>
      </div>

      <section className="card space-y-3">
        <h2 className="text-lg font-semibold">{t("act.title")}</h2>
        <ActivityLog
          activity={activity}
          job={job}
          live={polling}
          stalled={status.status === "stalled"}
          emptyMessage={t("act.work.empty")}
        />
      </section>
    </div>
  );
}
