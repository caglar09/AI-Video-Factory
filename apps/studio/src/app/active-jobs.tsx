"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { MessageKey } from "../lib/i18n";
import { useI18n } from "./locale-provider";

interface RunningJob { episodeId: string; label: string; startedAt: string; lastLog?: string }

/** Çalışan işlerin şeridi: sayfa yenilense de görünür, her iş iptal edilebilir (alt süreçler dahil durdurulur). */
export function ActiveJobs() {
  const { t } = useI18n();
  // Stüdyo'da süren işler kart olarak görünür; şerit orada çizilmez (plan §3.2).
  const studio = usePathname() === "/";
  const [jobs, setJobs] = useState<RunningJob[]>([]);
  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/jobs");
      if (res.ok) setJobs(((await res.json()) as { jobs: RunningJob[] }).jobs);
    } catch { /* ağ kesintisi: bir sonraki turda yeniden denenir */ }
  }, []);
  useEffect(() => {
    if (studio) return;
    void load();
    const timer = setInterval(() => void load(), 4000);
    return () => clearInterval(timer);
  }, [load, studio]);
  const cancel = async (episodeId: string) => {
    await fetch("/api/jobs/cancel", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ episodeId }) });
    await load();
  };
  if (studio || jobs.length === 0) return null;
  return (
    <div className="border-b border-amber-500/40 bg-amber-500/5" role="status" aria-label={t("jobs.title")}>
      <div className="mx-auto grid max-w-screen-2xl gap-1 px-4 py-2 text-xs">
        <span className="font-medium">{t("jobs.title", { n: jobs.length })}</span>
        {jobs.map((job) => (
          <div key={job.episodeId} className="flex flex-wrap items-center gap-2">
            <code>{job.episodeId}</code>
            <span className="text-muted">{t(job.label as MessageKey)}</span>
            {job.lastLog && <span className="min-w-0 flex-1 truncate text-muted">{job.lastLog}</span>}
            <button type="button" className="btn-ghost py-0.5 text-xs" onClick={() => void cancel(job.episodeId)}>{t("jobs.cancel")}</button>
          </div>
        ))}
      </div>
    </div>
  );
}
