"use client";

import { AGENT_ROLES, redactMsg, type AgentRole, type Msg } from "@ys/core";
import { formatText } from "@ys/core/messages";
import type { WorkActivityEntry } from "@ys/pipeline/light";
import { AlertTriangle, ChevronRight, CircleAlert, Play } from "lucide-react";
import { useMemo, useState } from "react";
import { useI18n } from "../app/locale-provider";
import { dashboardErrorDetails } from "../lib/dashboard-error";
import { formatters, type Locale, type MessageKey, type Translate } from "../lib/i18n";
import type { JobView } from "../lib/types";
import { resolveStageLabel } from "../lib/work-failure";
import { plainRoleName } from "../lib/role-name";

const LEVEL_STYLE: Record<WorkActivityEntry["level"], string> = {
  stage: "text-white font-medium",
  info: "text-muted",
  warn: "text-accent",
  error: "text-bad",
};

function LevelIcon({ level }: { level: WorkActivityEntry["level"] }) {
  if (level === "stage") return <Play size={11} className="mt-1 shrink-0 text-run" />;
  if (level === "warn") return <AlertTriangle size={11} className="mt-1 shrink-0 text-accent" />;
  if (level === "error") return <CircleAlert size={11} className="mt-1 shrink-0 text-bad" />;
  return <ChevronRight size={11} className="mt-1 shrink-0 text-line" />;
}

/** Ajan satırlarında iç rol kimliği ("art-director") yerine arayüzdeki kısa ad gösterilir; bilinmeyen kimlik olduğu gibi kalır. */
function plainAgentName(text: Msg, t: Translate): Msg {
  const agent = text.params?.agent;
  if (!text.key.startsWith("log.work.agent") || typeof agent !== "string" || !(agent in AGENT_ROLES)) return text;
  return { ...text, params: { ...text.params, agent: plainRoleName(agent as AgentRole, t as never) } };
}

/** Pipeline'ın eski makine dilindeki aşama satırlarını ("▶ script", "✓ story (29 sn)") ve yeni çevrilebilir satırları arayüz diline çevirir. */
function readable(
  entry: WorkActivityEntry,
  t: Translate,
  duration: (s: number) => string,
  locale: Locale,
  stageText: (stage: string) => string,
): string {
  if (entry.text) return formatText(locale, redactMsg(plainAgentName(entry.text, t), 160));
  const start = /^▶ (\w+)/.exec(entry.msg);
  if (start) return t("act.started", { stage: stageText(start[1]!) });
  const done = /^✓ (\w+)(?: \((\d+) sn\))?/.exec(entry.msg);
  if (done) return t("act.finished", { stage: stageText(done[1]!), time: done[2] ? ` · ${duration(Number(done[2]))}` : "" });
  const wait = /^⏸ onay bekleniyor: (\w+)/.exec(entry.msg);
  if (wait) return t("act.waiting", { gate: t(wait[1] === "concept" ? "step.concept" : wait[1] === "preview" ? "step.preview" : "step.script") });
  return dashboardErrorDetails(entry.msg);
}

/** Tek günlük satırı: saat · aşama · mesaj ve varsa sağlayıcı/model/süre/maliyet etiketleri. */
export function ActivityLine({
  entry,
  showStage = true,
  stageLabel,
}: {
  entry: WorkActivityEntry;
  showStage?: boolean;
  stageLabel?: (stage: string) => string;
}) {
  const { t, fmt, locale } = useI18n();
  const format = fmt ?? formatters(locale);
  const labelForStage = stageLabel ?? ((s: string) => resolveStageLabel(t, s));
  const hasMeta = Boolean(entry.provider || entry.model || (entry.costMicros !== undefined && entry.costMicros > 0) || (entry.durationMs !== undefined && entry.level !== "stage"));
  return (
    <li className="flex min-w-0 items-start gap-2 py-1 text-[13px] leading-snug">
      <span className="w-[70px] shrink-0 font-mono text-[11px] leading-5 text-muted tabular-nums">{format.time(entry.at)}</span>
      <LevelIcon level={entry.level} />
      {showStage && entry.stage && entry.level !== "stage" && (
        <span className="shrink-0 rounded bg-panel-2 px-1.5 text-[11px] leading-5 text-muted">{labelForStage(entry.stage)}</span>
      )}
      <div className="min-w-0 flex-1">
        <span className={`block min-w-0 break-words whitespace-pre-wrap [overflow-wrap:anywhere] ${LEVEL_STYLE[entry.level]}`}>
          {readable(entry, t, format.duration, locale, labelForStage)}
        </span>
        {hasMeta && (
          <div className="mt-0.5 flex flex-wrap gap-1.5 text-[11px] text-muted [overflow-wrap:anywhere]">
            {entry.provider && <span className="rounded border border-line/70 px-1.5 py-0.2 font-mono">{entry.provider}</span>}
            {entry.model && <span className="rounded border border-line/70 px-1.5 py-0.2 font-mono">{entry.model}</span>}
            {entry.durationMs !== undefined && entry.level !== "stage" && (
              <span>{format.duration(Math.max(0, Math.round(entry.durationMs / 1000)))}</span>
            )}
            {entry.costMicros !== undefined && entry.costMicros > 0 && (
              <span>{format.usd(entry.costMicros / 1_000_000)}</span>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

export type ActivityJobInfo = Pick<JobView, "status"> & { label?: string; log?: string[]; startedAt?: string };

/** Bölüm ve iş sayfalarının paylaştığı filtrelenebilir etkinlik günlüğü paneli. */
export function ActivityLog({
  activity,
  job = null,
  stage,
  onStage,
  stageLabel,
  emptyMessage,
  live = false,
  stalled = false,
}: {
  activity: WorkActivityEntry[];
  job?: ActivityJobInfo | null;
  stage?: string;
  onStage?: (s: string | undefined) => void;
  stageLabel?: (stage: string) => string;
  emptyMessage?: string;
  live?: boolean;
  stalled?: boolean;
}) {
  const { t } = useI18n();
  const [internalStage, setInternalStage] = useState<string | undefined>(undefined);
  const [warnOnly, setWarnOnly] = useState(false);
  const activeStage = onStage ? stage : internalStage;
  const selectStage = onStage ?? setInternalStage;
  const labelForStage = stageLabel ?? ((s: string) => resolveStageLabel(t, s));

  const stages = useMemo(
    () => [...new Set(activity.map((a) => a.stage).filter((s): s is string => Boolean(s)))],
    [activity],
  );
  const rows = activity
    .filter((a) => !activeStage || a.stage === activeStage)
    .filter((a) => !warnOnly || a.level === "warn" || a.level === "error")
    .slice()
    .reverse();

  return (
    <div className="grid gap-4">
      {stalled && (
        <p role="status" className="rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-xs text-warn">
          {t("act.stalledBanner")}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button className={`chip ${!activeStage ? "chip-on" : ""}`} onClick={() => selectStage(undefined)}>
          {t("act.all")}
        </button>
        {stages.map((s) => (
          <button key={s} className={`chip ${activeStage === s ? "chip-on" : ""}`} onClick={() => selectStage(s)}>
            {labelForStage(s)}
          </button>
        ))}
        <span className="mx-1 h-5 w-px bg-line" />
        <button className={`chip ${warnOnly ? "chip-on" : ""}`} onClick={() => setWarnOnly(!warnOnly)}>
          <AlertTriangle size={12} /> {t("act.warn")}
        </button>
        <div className="ml-auto flex items-center gap-2 text-xs text-muted">
          {live && <span className="inline-flex items-center gap-1 text-run">● {t("act.live")}</span>}
          <span>{t("act.count", { n: rows.length })}</span>
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line p-6 text-center text-sm text-muted">
          {emptyMessage ?? t("act.empty")}
        </p>
      ) : (
        <ul tabIndex={0} aria-label={t("video-stops.details.activity")} className="max-h-[560px] divide-y divide-line/40 overflow-auto rounded-xl border border-line bg-ink/60 px-3 py-1">
          {rows.map((e, i) => (
            <ActivityLine key={`${e.at}-${i}`} entry={e} showStage={!activeStage} stageLabel={labelForStage} />
          ))}
        </ul>
      )}
      {job && job.log && job.log.length > 0 && (
        <details className="rounded-xl border border-line bg-panel-2/40">
          <summary className="cursor-pointer px-4 py-2.5 text-sm text-muted">
            {t("act.raw")}
            {job.label ? ` · ${job.label.startsWith("job.") ? t(job.label as MessageKey) : job.label}` : ""}
          </summary>
          <pre className="max-h-80 overflow-auto border-t border-line px-4 py-3 font-mono text-xs leading-relaxed text-muted">
            {dashboardErrorDetails(job.log.join("\n"))}
          </pre>
        </details>
      )}
    </div>
  );
}
