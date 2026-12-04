"use client";

import { useI18n } from "../app/locale-provider";

export type WorkStatus = "draft" | "running" | "waiting" | "error" | "stalled" | "done";

const styles: Record<WorkStatus, string> = {
  draft: "border-line text-muted", running: "border-accent/40 text-accent", waiting: "border-warn/40 text-warn",
  error: "border-bad/40 text-bad", stalled: "border-warn/40 text-warn", done: "border-good/40 text-good",
};

/** Üretim durumunu ortak simge, renk ve etiketle gösterir. */
export function StatusChip({ status }: { status: WorkStatus }) {
  const { t } = useI18n();
  return <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs ${styles[status]}`}><span aria-hidden="true">{status === "done" ? "✓" : status === "error" ? "!" : status === "running" ? "◌" : "•"}</span>{t(`work.status.${status}`)}</span>;
}
