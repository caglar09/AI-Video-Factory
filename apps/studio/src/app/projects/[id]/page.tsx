import { PROJECT_TABS, projectHref, workDetailHref } from "../../../lib/routes";
import Link from "next/link";
import { notFound } from "next/navigation";
import { WORK_KINDS, type WorkKindId } from "@ys/core";
import type { WorkStatusId } from "@ys/pipeline/light";
import type { MessageKey } from "../../../lib/i18n";
import { getI18n } from "../../../lib/locale";
import { gateLabel } from "../../../lib/status";
import { loadProjectDetail } from "../../../lib/projects";
import { workErrorSummaryText } from "../../../lib/work-failure";
import { AutoRefresh } from "../../auto-refresh";
import { ProjectActions } from "../project-actions";
import { PhotoRetryButton } from "./photo-retry-button";
import ProjectTabPage from "./[tab]/page";
import { ProjectDefaults } from "./project-defaults";
import { spentText } from "../../../lib/limit.ts";
import { loadStyleSamples } from "@ys/pipeline/light";
import { store } from "../../../lib/server";

export const dynamic = "force-dynamic";

const STATUS_TONE: Record<WorkStatusId, string> = {
  done: "border-ok/40 bg-ok/12 text-ok",
  running: "border-run/40 bg-run/12 text-run",
  waiting: "border-accent/40 bg-accent/12 text-accent",
  error: "border-bad/40 bg-bad/12 text-bad",
  stalled: "border-bad/40 bg-bad/12 text-bad",
  draft: "border-line bg-panel-2 text-muted",
};

export default async function ProjectDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams?: Promise<Record<string, string | undefined>> }) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const kind = query?.view === "library" ? "library" : query?.kind;
  if (kind && Object.hasOwn(PROJECT_TABS, kind)) {
    const tab = PROJECT_TABS[kind as keyof typeof PROJECT_TABS];
    return ProjectTabPage({ params: Promise.resolve({ id, tab }), searchParams });
  }
  const [detail, { t, fmt, locale }, samples] = await Promise.all([
    loadProjectDetail(id).catch(() => null),
    getI18n(),
    loadStyleSamples(store()),
  ]);
  if (!detail) notFound();

  const { summary, impact, works, gallery } = detail;
  const { project } = summary;
  // Sistem projesi: adı sabittir, silinmez, varsayılanı yoktur; üretimleri projesizdir.
  const inbox = project.kind === "inbox";
  const name = inbox ? t("projects.inbox") : project.name;
  const waitingWorks = works.filter((item) => item.status.status === "waiting");
  const errorWorks = works.filter((item) => item.status.status === "error" || item.status.status === "stalled");
  const recentOutputs = gallery.slice(0, 6);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {summary.running > 0 && <AutoRefresh everyMs={4000} />}

      <nav aria-label={t("projects.detail.breadcrumb")} className="flex items-center gap-2 text-sm text-muted">
        <Link href="/projects" className="hover:text-white">
          {t("projects.detail.breadcrumb")}
        </Link>
        <span>›</span>
        <span className="min-w-0 break-words text-white [overflow-wrap:anywhere]">{name}</span>
      </nav>

      <header className="card grid gap-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="min-w-0 break-words text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">{name}</h1>
              {summary.autoVideo && (
                <span className="rounded-full border border-line bg-panel-2 px-2.5 py-0.5 text-xs text-muted">
                  {t("projects.autoBadge")}
                </span>
              )}
            </div>
            {inbox && <p className="text-sm text-muted">{t("projects.inboxHint")}</p>}
            <p className="text-xs text-muted">
              {!inbox && <>{t("projects.createdAt", { date: fmt.date(project.createdAt) })}{" · "}</>}
              {summary.lastOutputAt
                ? t("projects.lastOutput", { date: fmt.date(summary.lastOutputAt) })
                : t("projects.noOutputYet")}
            </p>
          </div>
          <Link href={projectHref(project.id, "library")} className="btn-ghost text-xs">
            {t("projects.detail.openGallery")} →
          </Link>
        </div>

        {!inbox && <ProjectActions
          projectId={project.id}
          projectName={project.name}
          autoVideo={summary.autoVideo}
          running={summary.running > 0}
          initialImpact={impact}
          redirectAfterDelete="/projects"
        />}
      </header>

      <section className="grid gap-3 md:grid-cols-6">
        {WORK_KINDS.map((kind: WorkKindId) => {
          const c = summary.byKind[kind];
          return (
            <div key={kind} className="card p-4">
              <div className="text-xs text-muted">{t(`work.kind.${kind}.title` as MessageKey)}</div>
              <div className="mt-1 text-xl font-semibold">{fmt.number(c.works)}</div>
              <div className="mt-1 text-xs text-muted">{t("projects.counts.outputs", { n: c.outputs })}</div>
            </div>
          );
        })}
        <div className="card p-4">
          <div className="text-xs text-muted">{t("projects.cost.total")}</div>
          <div className="mt-1 text-xl font-semibold">{spentText(t, fmt.usd, summary.cost.totalMicros / 1_000_000, summary.cost.unpriced)}</div>
          <div className="mt-1 text-xs text-muted">
            {t("projects.cost.paid")}: {spentText(t, fmt.usd, summary.cost.mediaMicros / 1_000_000, summary.cost.unpriced)}
            {" · "}
            {t("projects.cost.agent")}: {fmt.usd(summary.cost.agentMicros / 1_000_000)}
          </div>
        </div>
      </section>

      <nav aria-label={t("projects.tabs.label")} className="flex flex-wrap gap-2 border-b border-line pb-3">
        {[
          ["overview", t("projects.tabs.overview"), undefined],
          ["videos", t("projects.tabs.videos"), summary.byKind.video.works],
          ["photos", t("projects.tabs.photos"), summary.byKind.photo.works],
          ["characters", t("projects.tabs.characters"), summary.byKind.character.works],
          ["game-assets", t("projects.tabs.gameAssets"), summary.byKind["game-asset"].works],
          ["models", t("projects.tabs.models"), summary.byKind.model3d.works],
          ["library", t("projects.tabs.library"), detail.gallery.length],
        ].map(([tab, label, count]) => <Link key={String(tab)} className="btn-ghost px-3 py-1.5 text-xs" href={tab === "overview" ? `/projects/${project.id}` : projectHref(project.id, String(tab))}>{String(label)}{count !== undefined && ` (${count})`}</Link>)}
      </nav>

      {!inbox && <ProjectDefaults projectId={project.id} stylePackId={project.defaultStylePackId} characterIds={project.defaultCharacterIds} characters={detail.characters} samples={samples} />}

      {waitingWorks.length > 0 && (
        <section className="card space-y-3 border-accent/40">
          <h2 className="text-base font-semibold text-accent">{t("projects.detail.waitingSection")}</h2>
          <ul className="grid gap-2">
            {waitingWorks.map((item) => (
              <li key={item.work.id} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border border-line bg-panel-2 px-3 py-2 text-sm">
                <div className="min-w-0 break-words [overflow-wrap:anywhere]">
                  <span className="mr-2 text-xs text-muted">{t(`work.kind.${item.work.kind}.title` as MessageKey)}</span>
                  <span className="font-medium">{item.title}</span>
                  {item.status.gate && <span className="ml-2 text-xs text-accent">· {gateLabel(t, item.status.gate)}</span>}
                </div>
                {item.href && (
                    <Link href={item.href} className="shrink-0 whitespace-nowrap text-xs font-medium text-accent hover:underline">
                    {t(item.work.kind === "video" ? "projects.detail.openEpisode" : "projects.detail.openWork")} →
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {errorWorks.length > 0 && (
        <section className="card space-y-3 border-bad/40">
          <h2 className="text-base font-semibold text-bad">{t("projects.detail.errorsSection")}</h2>
          <ul className="grid gap-2">
            {errorWorks.map((item) => {
              const budget = typeof item.work.input.budgetUsd === "number" ? item.work.input.budgetUsd : undefined;
              return (
                <li key={item.work.id} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border border-line bg-panel-2 px-3 py-2 text-sm">
                  <div className="min-w-0 space-y-0.5">
                    <div>
                      <span className="mr-2 text-xs text-muted">{t(`work.kind.${item.work.kind}.title` as MessageKey)}</span>
                      <span className="break-words font-medium [overflow-wrap:anywhere]">{item.title}</span>
                    </div>
                    {item.work.lastError && <p className="break-words text-xs text-bad [overflow-wrap:anywhere]">{workErrorSummaryText(item.work.lastError, locale)}</p>}
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {item.work.kind === "photo" && (
                      <PhotoRetryButton projectId={item.work.projectId} workId={item.work.id} initialBudgetUsd={budget} />
                    )}
                    {item.work.kind === "photo" ? (
                      <Link href={workDetailHref(item.work.projectId, item.work.id)} className="text-xs font-medium text-accent hover:underline">
                        {t("projects.detail.openWork")} →
                      </Link>
                    ) : item.href && (
                      <Link href={item.href} className="text-xs font-medium text-accent hover:underline">
                        {t(item.work.kind === "video" ? "projects.detail.openEpisode" : "projects.detail.openWork")} →
                      </Link>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {recentOutputs.length > 0 && (
        <section className="card space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold">{t("projects.detail.outputsSection")}</h2>
            <Link href={projectHref(project.id, "library")} className="text-xs text-accent hover:underline">
              {t("projects.detail.openGallery")} →
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {recentOutputs.map((item) => (
              <div key={item.id} className="min-w-0 overflow-hidden rounded-xl border border-line bg-panel-2">
                {item.media === "model3d" ? (
                  /* İşi silinmiş çıktının "kaynak iş" bağlantısı olmaz (sayfa bulunamaz). */
                  works.some((w) => w.work.id === item.source.workId) ? <Link
                    href={workDetailHref(item.source.projectId, item.source.workId)}
                    className="flex aspect-square items-center justify-center text-xs font-medium text-accent hover:bg-panel"
                  >
                    3D · GLB
                  </Link> : <span className="flex aspect-square items-center justify-center text-xs font-medium text-muted">3D · GLB</span>
                ) : item.source.kind === "game-asset" ? (
                  <div className="flex aspect-square w-full items-center justify-center bg-panel p-2">
                    <img src={`/api/assets/${item.key}`} alt={item.title ?? t("gallery.imageAlt")} className="h-full w-full object-contain" />
                  </div>
                ) : (
                  <img src={`/api/assets/${item.key}`} alt={item.title ?? t("gallery.imageAlt")} className="aspect-square w-full object-cover" />
                )}
                <div className="truncate px-2 py-1.5 text-xs text-muted">{item.title ?? t("gallery.untitled")}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="card space-y-3">
        <h2 className="text-base font-semibold">{t("projects.detail.worksSection")}</h2>
        {works.length === 0 ? (
          <p className="text-sm text-muted">{t("projects.detail.worksEmpty")}</p>
        ) : (
          <ul className="grid gap-2">
            {works.map((item) => {
              const budget = typeof item.work.input.budgetUsd === "number" ? item.work.input.budgetUsd : undefined;
              const stopped = Boolean(item.work.stoppedAt) && item.status.status !== "running";
              const isPhotoFailed = item.work.kind === "photo" && (stopped || item.status.status === "error");
              return (
                <li key={item.work.id} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border border-line bg-panel-2 px-3 py-2.5 text-sm">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded border border-line px-1.5 py-0.5 text-xs text-muted">
                        {t(`work.kind.${item.work.kind}.title` as MessageKey)}
                      </span>
                      <span className="min-w-0 break-words font-medium [overflow-wrap:anywhere]">{item.title}</span>
                      <span className={`shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs ${STATUS_TONE[item.status.status]}`}>
                        {t(stopped ? "job-failure.hub.cardStopped" : `work.status.${item.status.status}` as MessageKey)}
                      </span>
                    </div>
                    <div className="text-xs text-muted">
                      {fmt.date(item.work.createdAt)} · {spentText(t, fmt.usd, item.costMicros / 1_000_000, item.unpriced)}
                      {item.outputs.length > 0 && ` · ${t("projects.counts.outputs", { n: item.outputs.length })}`}
                    </div>
                    {item.work.lastError && <p className="break-words text-xs text-bad [overflow-wrap:anywhere]">{workErrorSummaryText(item.work.lastError, locale)}</p>}
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {isPhotoFailed && (
                      <PhotoRetryButton projectId={item.work.projectId} workId={item.work.id} initialBudgetUsd={budget} />
                    )}
                    {item.episodeDeleted ? (
                      <span className="text-xs text-muted">{t("projects.detail.episodeDeleted")}</span>
                    ) : (
                      (item.work.kind === "photo" ? workDetailHref(item.work.projectId, item.work.id) : item.href) && (
                        <Link href={item.work.kind === "photo" ? workDetailHref(item.work.projectId, item.work.id) : item.href!} className="text-xs font-medium text-accent hover:underline">
                          {t(item.work.kind === "video" ? "projects.detail.openEpisode" : "projects.detail.openWork")} →
                        </Link>
                      )
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
