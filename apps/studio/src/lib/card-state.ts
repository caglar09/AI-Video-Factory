import type { RunStatus, WorkStatusId } from "@ys/pipeline/light";

export type CardState = "running" | "waiting" | "stopped" | "error" | "done";

const byStatus: Record<RunStatus | WorkStatusId, CardState> = {
  running: "running", waiting: "waiting", idle: "stopped", draft: "stopped",
  stalled: "stopped", error: "error", done: "done",
};

/** Depodaki durum ve canlılık bilgisi hazırlandıktan sonra kartın beş durumunu eşler. */
export const cardState = (record: { stoppedAt?: string }, status: RunStatus | WorkStatusId): CardState =>
  record.stoppedAt ? "stopped" : byStatus[status];
