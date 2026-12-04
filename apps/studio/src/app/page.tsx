import { WORK_KINDS, type WorkKindId } from "@ys/core";
import { AlertTriangle, CheckCircle2, Clock, Film, FolderKanban, Plus } from "lucide-react";
import Link from "next/link";
import type { MessageKey } from "../lib/i18n";
import { loadDashboardData, type DashboardAttentionItem } from "../lib/dashboard";
import { getI18n } from "../lib/locale";
import { EmptyState, OutputCard } from "../ui/work-shell";
import { StatusChip } from "../ui/status-chip";
import { AutoRefresh } from "./auto-refresh";

export const dynamic = "force-dynamic";

export default async function Home() {
  const [data, { t, fmt }] = await Promise.all([loadDashboardData(), getI18n()]);

  return (
    <div className="grid gap-8">
      {data.runningCount > 0 && <AutoRefresh everyMs={4000} />}

      <section className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">{t("dashboard.title")}</h1>
          <p className="text-sm text-muted">
            {t("dashboard.summary", {
              projects: fmt.number(data.projectCount),
              works: fmt.number(data.totalWorks),
              running: fmt.number(data.runningCount),
              spent: fmt.usd(data.monthMicros / 1_000_000),
            })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/videos" className="btn-ghost text-sm">
            <Film size={15} /> {t("dashboard.allVideos")}
          </Link>
          <Link href="/create" className="btn-primary text-sm">
            <Plus size={15} /> {t("nav.create")}
          </Link>
        </div>
      </section>

      {data.indexNotices > 0 && (
        <p role="alert" className="text-sm text-accent">
          {t("home.indexWarning", { n: data.indexNotices })}
        </p>
      )}

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className={`card px-4 py-3 ${data.waitingCount > 0 ? "border-accent/40" : ""}`}>
          <div className="flex items-center justify-between text-xs font-medium tracking-wide text-muted uppercase">
            <span>{t("dashboard.waiting")}</span>
            <Clock size={14} className={data.waitingCount > 0 ? "text-accent" : "text-muted"} />
          </div>
          <div className={`mt-1 text-2xl font-semibold tabular-nums ${data.waitingCount > 0 ? "text-accent" : ""}`}>
            {fmt.number(data.waitingCount)}
          </div>
        </div>

        <div className={`card px-4 py-3 ${data.errorCount > 0 ? "border-bad/40" : ""}`}>
          <div className="flex items-center justify-between text-xs font-medium tracking-wide text-muted uppercase">
            <span>{t("dashboard.errors")}</span>
            <AlertTriangle size={14} className={data.errorCount > 0 ? "text-bad" : "text-muted"} />
          </div>
          <div className={`mt-1 text-2xl font-semibold tabular-nums ${data.errorCount > 0 ? "text-bad" : ""}`}>
            {fmt.number(data.errorCount)}
          </div>
        </div>

        <div className={`card px-4 py-3 ${data.runningCount > 0 ? "border-run/40" : ""}`}>
          <div className="flex items-center justify-between text-xs font-medium tracking-wide text-muted uppercase">
            <span>{t("dashboard.running")}</span>
            <CheckCircle2 size={14} className={data.runningCount > 0 ? "text-run" : "text-muted"} />
          </div>
          <div className={`mt-1 text-2xl font-semibold tabular-nums ${data.runningCount > 0 ? "text-run" : ""}`}>
            {fmt.number(data.runningCount)}
          </div>
        </div>

        <div className="card grid gap-2 px-4 py-3">
          <div className="text-xs font-medium tracking-wide text-muted uppercase">{t("nav.create")}</div>
          <div className="flex flex-wrap gap-1.5">
            {WORK_KINDS.map((kind) => (
              <Link
                key={kind}
                href={`/create/${kind}`}
                className="rounded-lg border border-line bg-panel-2 px-2.5 py-1 text-xs transition hover:border-accent hover:text-white"
              >
                {t(`work.kind.${kind}.title` as MessageKey)}
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-2" aria-label={t("dashboard.attentionTitle")}>
        <div className={`card space-y-3 ${data.waitingItems.length > 0 ? "border-accent/40" : ""}`}>
          <h2 className="text-base font-semibold text-accent">{t("dashboard.waiting")}</h2>
          {data.waitingItems.length === 0 ? (
            <p className="text-sm text-muted">{t("dashboard.waitingNone")}</p>
          ) : (
            <AttentionList items={data.waitingItems} t={t} />
          )}
        </div>

        <div className={`card space-y-3 ${data.errorItems.length > 0 ? "border-bad/40" : ""}`}>
          <h2 className="text-base font-semibold text-bad">{t("dashboard.errors")}</h2>
          {data.errorItems.length === 0 ? (
            <p className="text-sm text-muted">{t("dashboard.errorsNone")}</p>
          ) : (
            <AttentionList items={data.errorItems} t={t} />
          )}
        </div>
      </section>

      {data.runningItems.length > 0 && (
        <section className="card space-y-3 border-run/40">
          <h2 className="text-base font-semibold text-run">{t("dashboard.running")}</h2>
          <AttentionList items={data.runningItems} t={t} />
        </section>
      )}

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">{t("dashboard.recentOutputs")}</h2>
          <Link href="/library" className="text-sm text-accent hover:underline">
            {t("dashboard.openLibrary")} →
          </Link>
        </div>
        {data.recentOutputs.length === 0 ? (
          <EmptyState
            action={
              <Link href="/create" className="btn-primary inline-flex px-3 py-1.5 text-sm">
                <Plus size={14} /> {t("nav.create")}
              </Link>
            }
          >
            {t("dashboard.outputsEmpty")}
          </EmptyState>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {data.recentOutputs.map((item) => (
              <OutputCard key={item.id} className="overflow-hidden p-0">
                <Link href={`/library/${encodeURIComponent(item.id)}`} className="block hover:text-accent">
                  {item.media === "model3d" ? (
                    <span className="flex aspect-square w-full items-center justify-center bg-panel-2 text-xs font-medium text-accent">
                      3D · GLB
                    </span>
                  ) : item.media === "video" ? (
                    <video className="aspect-square w-full object-cover" src={`/api/assets/${item.key}`} preload="metadata" />
                  ) : item.media === "audio" ? (
                    <span className="flex aspect-square w-full items-center justify-center bg-panel-2 text-xs font-medium text-accent">
                      {t("gallery.audio")}
                    </span>
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={`/api/assets/${item.key}`}
                      alt={item.title ?? t("gallery.imageAlt")}
                      className="aspect-square w-full object-cover"
                      loading="lazy"
                    />
                  )}
                  <div className="space-y-1 px-2.5 py-2">
                    <div className="truncate text-xs font-medium">{item.title ?? t("gallery.untitled")}</div>
                    <div className="truncate text-[11px] text-muted">
                      {t(`work.kind.${item.source.kind}.title` as MessageKey)} · {fmt.day(item.createdAt)}
                    </div>
                  </div>
                </Link>
              </OutputCard>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">{t("dashboard.projects")}</h2>
          <Link href="/projects" className="text-sm text-accent hover:underline">
            {t("dashboard.allProjects")} →
          </Link>
        </div>
        {data.projects.length === 0 ? (
          <EmptyState
            action={
              <Link href="/projects" className="btn-primary inline-flex px-3 py-1.5 text-sm">
                <FolderKanban size={14} /> {t("dashboard.createProject")}
              </Link>
            }
          >
            {t("dashboard.projectsEmpty")}
          </EmptyState>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {data.projects.map((row) => (
              <li key={row.project.id} className="card flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/projects/${row.project.id}`} className="font-medium hover:text-accent">
                      {row.project.name}
                    </Link>
                    {row.autoVideo && (
                      <span className="rounded-full border border-line bg-panel-2 px-2 py-0.5 text-[11px] text-muted">
                        {t("projects.autoBadge")}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
                    {(Object.entries(row.counts) as [WorkKindId, number][])
                      .filter(([, count]) => count > 0)
                      .map(([kind, count]) => (
                        <span key={kind}>
                          {t(`work.kind.${kind}.title` as MessageKey)}: {fmt.number(count)}
                        </span>
                      ))}
                    {row.totalWorks === 0 && <span>{t("projects.counts.works", { n: 0 })}</span>}
                  </div>
                </div>
                <Link href={`/projects/${row.project.id}`} className="btn-ghost text-xs">
                  {t("dashboard.open")} →
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function AttentionList({
  items,
  t,
}: {
  items: DashboardAttentionItem[];
  t: Awaited<ReturnType<typeof getI18n>>["t"];
}) {
  return (
    <ul className="grid gap-2">
      {items.map((item) => {
        const stageLabel = item.stage
          ? t(`${item.kind === "video" ? "stage" : "work.stage"}.${item.stage}` as MessageKey)
          : undefined;
        const meta = [item.projectName, item.gate ?? stageLabel].filter(Boolean).join(" · ");
        return (
          <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel-2 px-3 py-2 text-sm">
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded border border-line px-1.5 py-0.5 text-xs text-muted">
                  {t(`work.kind.${item.kind}.title` as MessageKey)}
                </span>
                <span className="truncate font-medium">{item.title}</span>
                <StatusChip status={item.status} />
              </div>
              <div className="flex flex-wrap gap-1.5 text-xs text-muted">
                <span>{meta}</span>
                {item.error && <span className="text-bad">{item.error}</span>}
              </div>
            </div>
            <Link href={item.href} className="shrink-0 text-xs font-medium text-accent hover:underline">
              {t("dashboard.open")} →
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
