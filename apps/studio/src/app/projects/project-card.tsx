"use client";

import Link from "next/link";
import { WORK_KINDS, type WorkKindId } from "@ys/core";
import type { ProjectSummary } from "@ys/pipeline/light";
import type { MessageKey } from "../../lib/i18n";
import { useI18n } from "../locale-provider";
import { ProjectActions } from "./project-actions";
import { spentText } from "../../lib/limit.ts";

/** Tek proje kartı: tür sayaçları, bekleyen/hatalı durum işaretleri, maliyet ve proje eylemleri. */
export function ProjectCard({ summary }: { summary: ProjectSummary }) {
  const { t, fmt } = useI18n();
  const { project } = summary;
  const totalUsd = summary.cost.totalMicros / 1_000_000;

  return (
    <article className="card grid gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/projects/${project.id}`} className="text-lg font-semibold hover:text-accent">
              {project.name}
            </Link>
            {summary.autoVideo && (
              <span className="rounded-full border border-line bg-panel-2 px-2 py-0.5 text-xs text-muted">
                {t("projects.autoBadge")}
              </span>
            )}
          </div>
          <p className="text-xs text-muted">
            {t("projects.createdAt", { date: fmt.date(project.createdAt) })}
            {" · "}
            {summary.lastOutputAt
              ? t("projects.lastOutput", { date: fmt.date(summary.lastOutputAt) })
              : t("projects.noOutputYet")}
          </p>
        </div>
        <div className="text-right">
          <div className="text-base font-semibold">{spentText(t, fmt.usd, totalUsd, summary.cost.unpriced)}</div>
          <div className="text-xs text-muted">{t("projects.counts.works", { n: summary.totalWorks })}</div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {WORK_KINDS.map((kind: WorkKindId) => {
          const c = summary.byKind[kind];
          const label = t(`work.kind.${kind}.title` as MessageKey);
          return (
            <div
              key={kind}
              className="flex flex-wrap items-center gap-1.5 rounded-xl border border-line bg-panel-2 px-2.5 py-1.5 text-xs"
            >
              <span className="font-medium">{label}</span>
              <span className="text-muted">{c.works}</span>
              {c.outputs > 0 && <span className="text-muted">({t("projects.counts.outputs", { n: c.outputs })})</span>}
              {c.running > 0 && <span className="text-run">· {t("projects.counts.running", { n: c.running })}</span>}
              {c.waiting > 0 && <span className="text-accent">· {t("projects.counts.waiting", { n: c.waiting })}</span>}
              {c.error > 0 && <span className="text-bad">· {t("projects.counts.error", { n: c.error })}</span>}
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line/60 pt-3">
        <ProjectActions
          projectId={project.id}
          projectName={project.name}
          autoVideo={summary.autoVideo}
          running={summary.running > 0}
        />
        <Link href={`/projects/${project.id}`} className="text-sm font-medium text-accent hover:underline">
          {t("projects.open")} →
        </Link>
      </div>
    </article>
  );
}
