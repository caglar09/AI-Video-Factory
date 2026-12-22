"use client";

import { useEffect, useRef, useState } from "react";
import type { HubData } from "../lib/jobs-hub-types";
import type { JobCounts } from "../ui/kit/top-nav";

export function useJobCounts(): JobCounts | undefined {
  const [counts, setCounts] = useState<JobCounts>();
  const inFlight = useRef<AbortController | null>(null);
  const interval = counts?.running ? 2500 : 15000;

  useEffect(() => {
    async function load() {
      if (document.hidden || inFlight.current) return;
      const controller = new AbortController();
      inFlight.current = controller;
      try {
        const res = await fetch("/api/jobs/hub?summary=1", {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
        });
        if (!res.ok) return;
        const { counts } = await res.json() as { counts: HubData["counts"] };
        if (!controller.signal.aborted) {
          setCounts({ running: counts.running, waiting: counts.waiting, failed: counts.error });
        }
      } catch {
        // Son başarılı sayılar bir sonraki yoklamaya kadar kalır.
      } finally {
        inFlight.current = null;
      }
    }

    void load();
    const timer = setInterval(() => void load(), interval);
    document.addEventListener("visibilitychange", load);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, [interval]);

  useEffect(() => () => inFlight.current?.abort(), []);
  return counts;
}
