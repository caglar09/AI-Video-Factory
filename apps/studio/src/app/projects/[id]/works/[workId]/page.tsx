import Link from "next/link";
import { notFound } from "next/navigation";
import { VideoWorkInput } from "@ys/core/video-presets";
import { listGallery, liveLockForKey, ProjectRepo, summarizeEpisode, workStatus, type EpisodeState, type WorkStatusInfo } from "@ys/pipeline/light";
import { GameAssetForm } from "../../../../game-asset-form";
import { isMissingEpisode } from "../../../../../lib/api";
import { getI18n } from "../../../../../lib/locale";
import { getJob, repo, store } from "../../../../../lib/server";
import { workErrorDetailText } from "../../../../../lib/work-failure";
import { Model3dWorkView } from "./model3d-work-view";
import { ActivityLog } from "../../../../../ui/activity-log";
import { EmptyState, OutputCard, WorkShell } from "../../../../../ui/work-shell";
import { StatusChip } from "../../../../../ui/status-chip";
import { WorkActivityPanelPlaceholder } from "./video-work-activity";
import { WorkLivePanel } from "../../../../../ui/work-activity-panel";
import { WorkErrorDetails } from "../../../../../ui/work-error-details";

export const dynamic = "force-dynamic";

export default async function ProjectWorkPage({ params }: { params: Promise<{ id: string; workId: string }> }) {
  const { id, workId } = await params;
  const storage = store();
  const projectRepo = new ProjectRepo(storage);
  const work = await projectRepo.getWork(id, workId).catch(() => null);
  const project = await projectRepo.get(id).catch(() => null);
  const { t, locale } = await getI18n();
  if (!work) notFound();
  const job = getJob(workId) ?? null;
  const locked = Boolean(await liveLockForKey(storage, `${id}/${workId}`, `projects/${id}/works/${workId}/lock`).catch(() => false));
  let status: WorkStatusInfo = workStatus(work, { jobStatus: job?.status === "running" ? "running" : undefined, locked });
  const title = work.kind === "photo" ? String(work.input.prompt ?? work.id)
    : work.kind === "character" ? String(work.input.characterId ?? work.id)
      : work.kind === "model3d" ? String((work.input.model3dRecipe as { title?: string } | undefined)?.title ?? work.input.prompt ?? work.id)
        : work.kind === "game-asset" ? (Array.isArray(work.input.names) ? work.input.names.join(", ") : String(work.input.description ?? work.id)) : work.id;
  const characterHref = typeof work.input.characterId === "string" ? `/characters/${encodeURIComponent(work.input.characterId)}` : "/characters";
  const breadcrumb = <nav aria-label={t("projects.breadcrumb")} className="min-w-0 break-words text-sm text-muted [overflow-wrap:anywhere]"><Link className="text-accent" href="/projects">{t("projects.title")}</Link> › <Link className="text-accent" href={`/projects/${id}`}>{project?.name ?? id}</Link> › <span aria-current="page">{title}</span></nav>;

  if (work.kind === "video") {
    const input = VideoWorkInput.safeParse(work.input);
    if (!input.success) return <WorkShell>{breadcrumb}{work.lastError && <WorkErrorDetails error={workErrorDetailText(work.lastError, locale)} label={t("projects.work.details")} />}<p role="status">{t("video.episodeDeleted")}</p></WorkShell>;
    let episode: EpisodeState;
    try { episode = await repo().load(input.data.episodeId); }
    catch (error) {
      if (!isMissingEpisode(error)) throw error;
      return <WorkShell>{breadcrumb}{work.lastError && <WorkErrorDetails error={workErrorDetailText(work.lastError, locale)} label={t("projects.work.details")} />}<p role="status">{t("video.episodeDeleted")}</p></WorkShell>;
    }
    status = workStatus(work, { jobStatus: job?.status === "running" ? "running" : undefined, locked, episode: summarizeEpisode(episode) });
    const episodeActivity = Array.isArray(episode.activity) ? episode.activity : [];
    return (
      <WorkShell>
        {breadcrumb}
        <header className="card flex min-w-0 flex-wrap items-center justify-between gap-3">
          <h1 className="min-w-0 break-words text-2xl font-semibold [overflow-wrap:anywhere]">{title}</h1>
          <StatusChip status={status.status} />
        </header>
        {work.lastError && <WorkErrorDetails error={workErrorDetailText(work.lastError, locale)} label={t("projects.work.details")} />}
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <Link className="text-accent" href={`/episodes/${input.data.episodeId}`}>{t("video.openEpisode")}</Link>
          <Link className="text-muted hover:text-accent" href={`/episodes/${input.data.episodeId}#activity`}>{t("live.allLog")}</Link>
        </div>
        {episodeActivity.length > 0 && (
          <WorkActivityPanelPlaceholder>
            <ActivityLog activity={episodeActivity} stalled={status.status === "stalled"} />
          </WorkActivityPanelPlaceholder>
        )}
      </WorkShell>
    );
  }

  if (work.kind === "model3d") return <WorkShell>{breadcrumb}<Model3dWorkView initialWork={work} initialJob={job} initialStatus={status} />{work.lastError && <WorkErrorDetails error={workErrorDetailText(work.lastError, locale)} label={t("projects.work.details")} />}</WorkShell>;
  if (work.kind === "game-asset") return <WorkShell>{breadcrumb}<header className="flex min-w-0 flex-wrap items-center justify-between gap-3"><h1 className="min-w-0 break-words text-2xl font-semibold [overflow-wrap:anywhere]">{title}</h1><StatusChip status={status.status} /></header>{work.lastError && <WorkErrorDetails error={workErrorDetailText(work.lastError, locale)} label={t("projects.work.details")} />}<GameAssetForm initialWork={work} /></WorkShell>;

  const outputs = (await listGallery(storage, { projectId: id })).filter((item) => item.source.workId === work.id);
  return (
    <WorkShell>
      {breadcrumb}
      <WorkLivePanel
        initialWork={work}
        initialJob={job}
        initialStatus={status}
        title={title}
        subtitle={t(`work.kind.${work.kind}.title`)}
      >
        {work.kind === "character" && <Link className="text-sm text-accent underline" href={characterHref}>{t("projects.tabs.characters")}</Link>}
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">{t("projects.detail.outputsSection")}</h2>
          {outputs.length ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {outputs.map((item) => (
                <OutputCard key={item.id} className="overflow-hidden p-0">
                  <img className="aspect-square w-full object-cover" src={`/api/assets/${item.key}`} alt={item.title ?? t("gallery.imageAlt")} />
                  <p className="px-3 py-2 text-xs text-muted">{item.title ?? t("gallery.untitled")}</p>
                </OutputCard>
              ))}
            </div>
          ) : (
            <EmptyState>{t("projects.detail.outputsEmpty")}</EmptyState>
          )}
        </section>
      </WorkLivePanel>
    </WorkShell>
  );
}
