"use client";

import type { ActivityEntry, Stage } from "@ys/pipeline/light";
import type { JobView } from "../../../lib/types";
import { useI18n } from "../../locale-provider";
import { ActivityLine as SharedActivityLine, ActivityLog } from "../../../ui/activity-log";
import { stageKey } from "./parts";

/** Tek satır: saat · aşama · mesaj. Hem canlı panelde hem günlük sekmesinde kullanılır. */
export function ActivityLine({ entry, showStage = true }: { entry: ActivityEntry; showStage?: boolean }) {
  const { t } = useI18n();
  return <SharedActivityLine entry={entry} showStage={showStage} stageLabel={(s) => t(stageKey(s))} />;
}

export function ActivityTab({
  activity,
  job,
  stage,
  onStage,
}: {
  activity: ActivityEntry[];
  job: JobView | null;
  stage?: Stage;
  onStage: (s: Stage | undefined) => void;
}) {
  const { t } = useI18n();
  return (
    <ActivityLog
      activity={activity}
      job={job}
      stage={stage}
      onStage={(s) => onStage(s as Stage | undefined)}
      stageLabel={(s) => t(stageKey(s))}
    />
  );
}
