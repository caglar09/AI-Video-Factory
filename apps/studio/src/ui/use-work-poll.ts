"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { WorkActivityEntry, WorkState, WorkStatusInfo } from "@ys/pipeline/light";
import type { JobView } from "../lib/types";

const POLL_MS = 1500;
const REQUEST_TIMEOUT_MS = 30_000;

export type PollJob = Pick<JobView, "status"> & { label?: string; log?: string[] };

export const isWorkPollActive = (status: WorkStatusInfo, job: PollJob | null | undefined): boolean =>
  status.status === "running" || status.status === "stalled" || job?.status === "running";

export interface WorkPollPayload<TJob extends PollJob> {
  work?: WorkState;
  job?: TJob | null;
  status?: WorkStatusInfo;
  activity?: WorkActivityEntry[];
}

/**
 * İş detay sayfaları için ortak canlı durum yoklama kancası.
 * Sonraki yoklamayı önceki istek tamamlandıktan sonra zamanlar, `stalled` dahil aktif durumları izler ve unmount'ta iptal eder.
 */
export function useWorkPoll<TJob extends PollJob>({
  projectId,
  workId,
  initialStatus,
  initialJob,
  onPayload,
}: {
  projectId: string;
  workId: string;
  initialStatus: WorkStatusInfo;
  initialJob: TJob | null;
  onPayload: (payload: WorkPollPayload<TJob>, fallbackStatus: (work: WorkState, job: TJob | null) => WorkStatusInfo) => WorkStatusInfo;
}) {
  const router = useRouter();
  const [loadFailed, setLoadFailed] = useState(false);
  // Takılmış iş CLI üzerinden hâlâ sürüyor olabileceğinden Studio işi yokken bile yoklama devam eder.
  const [polling, setPolling] = useState(() => isWorkPollActive(initialStatus, initialJob));

  const requestId = useRef(0);
  const inFlight = useRef<AbortController | undefined>(undefined);
  const wasActive = useRef(polling);
  const onPayloadRef = useRef(onPayload);
  onPayloadRef.current = onPayload;

  const refresh = useCallback(async () => {
    const id = ++requestId.current;
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(`/api/projects/${projectId}/works/${workId}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!res.ok) throw new Error("work_load_failed");
      const body = (await res.json()) as WorkPollPayload<TJob>;
      if (id !== requestId.current || !body.work) return false;
      const nextStatus = onPayloadRef.current(body, (work, job) =>
        job?.status === "running"
          ? { status: "running" }
          : work.lastError
            ? { status: "error", stage: work.lastError.stage }
            : work.waitingFor
              ? { status: "waiting", gate: work.waitingFor }
              : { status: "done" },
      );
      setLoadFailed(false);
      const stillActive = isWorkPollActive(nextStatus, body.job);
      if (wasActive.current && !stillActive) {
        wasActive.current = false;
        setPolling(false);
        router.refresh();
      }
      return stillActive;
    } catch {
      if (id === requestId.current) setLoadFailed(true);
      return wasActive.current;
    } finally {
      window.clearTimeout(timeout);
      if (inFlight.current === controller) inFlight.current = undefined;
    }
  }, [projectId, workId, router]);

  useEffect(() => () => {
    requestId.current++;
    inFlight.current?.abort();
    inFlight.current = undefined;
  }, [workId]);

  useEffect(() => {
    if (!polling) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const keepGoing = await refresh();
      if (active && keepGoing) {
        timer = setTimeout(() => void poll(), POLL_MS);
      }
    };
    timer = setTimeout(() => void poll(), POLL_MS);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [polling, refresh]);

  const startPolling = useCallback(() => {
    wasActive.current = true;
    setPolling(true);
  }, []);

  return { polling, loadFailed, startPolling, refresh };
}

/** Stüdyo yoklaması (§8.3): süren iş varken 2,5 sn, yokken 15 sn; sekme gizliyken durur, görünür olunca hemen yoklar. */
export const POLL_ACTIVE_MS = 2500;
export const POLL_IDLE_MS = 15_000;

/**
 * Görünür sekmede `load`'u aralıkla çağırır. Bir istek bitmeden ikincisi başlamaz; `active` süren iş olup olmadığını söyler.
 * `key` değişince (proje ya da süzgeç) hemen yeniden yoklar.
 */
export function useVisiblePoll(load: (signal: AbortSignal) => Promise<void>, active: boolean, key: string) {
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    let inFlight: AbortController | undefined;
    const run = async () => {
      if (document.hidden || inFlight) return;
      const controller = new AbortController();
      inFlight = controller;
      try {
        await loadRef.current(controller.signal);
      } finally {
        inFlight = undefined;
      }
    };
    const timer = setInterval(() => void run(), active ? POLL_ACTIVE_MS : POLL_IDLE_MS);
    const onVisible = () => { if (!document.hidden) void run(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      inFlight?.abort();
    };
  }, [active, key]);
}
