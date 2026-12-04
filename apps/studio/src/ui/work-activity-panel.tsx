"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { WorkState, WorkStatusInfo } from "@ys/pipeline/light";
import { useI18n } from "../app/locale-provider";
import type { JobView } from "../lib/types";
import { ActivityLog } from "./activity-log";
import { StatusChip } from "./status-chip";
import { WorkFailureSummary } from "./work-failure-summary";

const POLL_MS = 1500;
const REQUEST_TIMEOUT_MS = 30_000;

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
  const { t } = useI18n();
  const router = useRouter();
  const [work, setWork] = useState<WorkState>(initialWork);
  const [job, setJob] = useState<JobView | null>(initialJob);
  const [status, setStatus] = useState<WorkStatusInfo>(initialStatus);
  const [loadFailed, setLoadFailed] = useState(false);
  const [polling, setPolling] = useState(() => initialStatus.status === "running" || initialJob?.status === "running");

  const requestId = useRef(0);
  const inFlight = useRef<AbortController | undefined>(undefined);
  const wasRunning = useRef(polling);

  const refresh = useCallback(async () => {
    const id = ++requestId.current;
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(`/api/projects/${work.projectId}/works/${work.id}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!res.ok) throw new Error("work_load_failed");
      const body = (await res.json()) as { work?: WorkState; job?: JobView | null; status?: WorkStatusInfo };
      if (id !== requestId.current || !body.work) return false;
      setWork(body.work);
      setJob(body.job ?? null);
      const nextStatus: WorkStatusInfo = body.status ?? (body.job?.status === "running"
        ? { status: "running" }
        : body.work.lastError
          ? { status: "error", stage: body.work.lastError.stage }
          : body.work.waitingFor
            ? { status: "waiting", gate: body.work.waitingFor }
            : { status: "done" });
      setStatus(nextStatus);
      setLoadFailed(false);
      const stillRunning = nextStatus.status === "running" || body.job?.status === "running";
      if (wasRunning.current && !stillRunning) {
        wasRunning.current = false;
        setPolling(false);
        router.refresh();
      }
      return stillRunning;
    } catch {
      if (id === requestId.current) setLoadFailed(true);
      return wasRunning.current;
    } finally {
      window.clearTimeout(timeout);
      if (inFlight.current === controller) inFlight.current = undefined;
    }
  }, [work.projectId, work.id, router]);

  useEffect(() => () => {
    requestId.current++;
    inFlight.current?.abort();
    inFlight.current = undefined;
  }, [work.id]);

  useEffect(() => {
    if (!polling) return;
    let active = true;
    let timer: number | undefined;
    const poll = async () => {
      const keepGoing = await refresh();
      if (active && keepGoing) {
        timer = window.setTimeout(() => void poll(), POLL_MS);
      }
    };
    timer = window.setTimeout(() => void poll(), POLL_MS);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [polling, refresh]);

  const handleRetryStarted = () => {
    wasRunning.current = true;
    setStatus({ status: "running", stage: status.stage });
    setPolling(true);
  };

  return (
    <div className="space-y-6">
      <header className="card flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="break-words text-2xl font-semibold [overflow-wrap:anywhere]">{title}</h1>
          <p className="mt-1 text-sm text-muted">{subtitle}</p>
        </div>
        <StatusChip status={status.status} />
      </header>

      {loadFailed && (
        <p role="status" className="rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-xs text-warn">
          {t("work.fail.staleWarning")}
        </p>
      )}

      {work.waitingFor && status.status === "waiting" && (
        <p className="card border-accent/40 text-sm text-accent">{t("projects.work.waiting", { gate: work.waitingFor })}</p>
      )}

      <WorkFailureSummary work={work} status={status} onStarted={handleRetryStarted} />

      {children}

      <section className="card space-y-3">
        <h2 className="text-lg font-semibold">{t("act.title")}</h2>
        <ActivityLog
          activity={work.activity ?? []}
          job={job}
          emptyMessage={t("act.work.empty")}
          live={polling || status.status === "running"}
          stalled={status.status === "stalled"}
        />
      </section>
    </div>
  );
}
