"use client";

import { useEffect, useState } from "react";
import { RotateCcw } from "lucide-react";
import type { WorkActivityEntry, WorkState, WorkStatusInfo } from "@ys/pipeline/light";
import { useI18n } from "../app/locale-provider";
import type { MessageKey } from "../lib/i18n";

type RunningJob = { status: string; startedAt?: string } | null;

/** Çalışan işin aşamasını, seçili modeli ve son canlılık bilgisini gösterir. */
export function WorkRunningSummary({ work, job, status, activity }: { work: WorkState; job: RunningJob; status: WorkStatusInfo; activity?: WorkActivityEntry[] }) {
  const { t, fmt } = useI18n();
  const [now, setNow] = useState(Date.now());
  const running = job?.status === "running" || status.status === "running";

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [running]);

  if (!running) return null;

  const stage = work.activeStage ?? status.stage;
  const latest = [...(activity ?? work.activity ?? [])].reverse().find((entry) => !stage || entry.stage === stage);
  const provider = latest?.provider ?? (typeof work.input.providerId === "string" ? work.input.providerId : undefined);
  const models = work.input.agentModels;
  const model = latest?.model ?? (models && typeof models === "object" ? Object.values(models).filter((item): item is string => typeof item === "string").join(", ") : undefined);
  const since = job?.startedAt ?? latest?.at;
  const elapsed = since ? Math.max(0, Math.floor((now - Date.parse(since)) / 1000)) : undefined;
  const heartbeat = work.heartbeatAt ?? latest?.at;

  return (
    <section role="status" aria-live="polite" className="card space-y-1 border-accent/40 bg-accent/5 text-sm">
      <p className="font-medium text-accent">{t("work.live.title")}</p>
      {stage && <p>{t("work.live.stage", { stage: t(("work.stage." + stage) as MessageKey) })}</p>}
      {(provider || model) && <p className="break-words text-muted [overflow-wrap:anywhere]">{t("work.live.model", { model: [provider, model].filter(Boolean).join(" · ") })}</p>}
      {elapsed !== undefined && <p className="text-muted">{t("work.live.elapsed", { time: fmt.duration(elapsed) })}</p>}
      {heartbeat && <p className="text-xs text-muted">{t("work.live.heartbeat", { time: fmt.time(heartbeat) })}</p>}
      <button type="button" disabled className="btn-ghost mt-2 inline-flex items-center gap-1.5 px-3 py-1 text-xs opacity-70"><RotateCcw size={12} />{t("work.live.retry")}</button>
    </section>
  );
}
