import { videoHref } from "../../../../../lib/routes";
import Link from "next/link";
import { notFound } from "next/navigation";
import { VideoWorkInput } from "@ys/core/video-presets";
import { ACTIVITY_LIMIT, CharacterRepository, isShownProject, listGallery, liveLock, liveLockForKey, ProjectRepo, summarizeEpisode, workStatus, type EpisodeState, type WorkStatusInfo } from "@ys/pipeline/light";
import { GameAssetForm } from "../../../../game-asset-form";
import { isMissingEpisode } from "../../../../../lib/api";
import { getI18n } from "../../../../../lib/locale";
import { getJob, repo, store } from "../../../../../lib/server";
import { workErrorDetailText } from "../../../../../lib/work-failure";
import { Model3dWorkView } from "./model3d-work-view";
import { EmptyState, OutputCard, WorkShell } from "../../../../../ui/work-shell";
import { VideoWorkActivity } from "./video-work-activity";
import { WorkLivePanel } from "../../../../../ui/work-activity-panel";
import { WorkErrorDetails } from "../../../../../ui/work-error-details";
import { DeleteWorkButton } from "../../../../../ui/delete-work-button";
import { WorkAlternateModelLink } from "../../../../../ui/work-alternate-model-link";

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
  const locked = Boolean(await liveLockForKey(storage, `${id}/${workId}`, `projects/${id}/works/${workId}/lock`).catch(() => Boolean(work.activeStage)));
  let status: WorkStatusInfo = workStatus(work, { jobStatus: job?.status === "running" ? "running" : undefined, locked });
  const characterName = work.kind === "character" && typeof work.input.characterId === "string"
    ? (await new CharacterRepository(storage).get(work.input.characterId).catch(() => null))?.name
    : undefined;
  const title = work.kind === "photo" ? String(work.input.prompt ?? work.id)
    : work.kind === "character" ? String(characterName ?? work.input.characterId ?? work.id)
      : work.kind === "model3d" ? String((work.input.model3dRecipe as { title?: string } | undefined)?.title ?? work.input.prompt ?? work.id)
        : work.kind === "game-asset" ? (Array.isArray(work.input.names) ? work.input.names.join(", ") : String(work.input.description ?? work.id)) : work.id;
  // Sistem projesindeki, projesi silinmiş ya da eski otomatik projedeki iş "Projesiz üretimler"e aittir.
  const projectless = project ? !isShownProject(project, await projectRepo.listWorks(id)) : false;
  const home = projectless ? "/projects/projesiz" : `/projects/${id}`;
  const characterHref = typeof work.input.characterId === "string" ? `/characters/${encodeURIComponent(work.input.characterId)}` : "/characters";
  const breadcrumb = <nav aria-label={t("projects.breadcrumb")} className="min-w-0 break-words text-sm text-muted [overflow-wrap:anywhere]"><Link className="text-accent" href="/projects">{t("projects.title")}</Link> › <Link className="text-accent" href={home}>{projectless ? t("projects.inbox") : project?.name ?? id}</Link> › <span aria-current="page">{title}</span></nav>;

  const del = (running: boolean) => <div className="w-fit"><DeleteWorkButton projectId={id} workId={workId} title={title} running={running} kind={work.kind} redirectTo={home} /></div>;

  if (work.kind === "video") {
    const input = VideoWorkInput.safeParse(work.input);
    if (!input.success) return <WorkShell>{breadcrumb}{del(false)}{work.lastError && <WorkErrorDetails error={workErrorDetailText(work.lastError, locale)} label={t("projects.work.details")} />}<p role="status">{t("video.episodeDeleted")}</p></WorkShell>;
    let episode: EpisodeState;
    try { episode = await repo().load(input.data.episodeId); }
    catch (error) {
      if (!isMissingEpisode(error)) throw error;
      return <WorkShell>{breadcrumb}{del(false)}{work.lastError && <WorkErrorDetails error={workErrorDetailText(work.lastError, locale)} label={t("projects.work.details")} />}<p role="status">{t("video.episodeDeleted")}</p></WorkShell>;
    }
    const providers = [...new Set(Object.values(episode.clips ?? {}).map((clip) => clip.providerId).filter((provider): provider is string => Boolean(provider)))];
    const episodeJob = getJob(input.data.episodeId) ?? job;
    const episodeLocked = Boolean(await liveLock(storage, input.data.episodeId).catch(() => false));
    status = workStatus(work, {
      jobStatus: episodeJob?.status === "running" ? "running" : undefined,
      locked: locked || episodeLocked,
      episode: summarizeEpisode(episode),
    });
    const episodeActivity = (Array.isArray(episode.activity) ? episode.activity : []).slice(-ACTIVITY_LIMIT);
    return (
      <WorkShell>
        {breadcrumb}
        {del(status.status === "running")}
        <WorkAlternateModelLink work={work} />
        {providers.length > 0 && <p className="text-sm text-muted">{t("modelPicker.used", { model: providers.join(", ") })}</p>}
        <VideoWorkActivity initialWork={work} initialJob={episodeJob} initialStatus={status} initialActivity={episodeActivity} episodeId={input.data.episodeId} title={title} />
        <Link className="text-sm text-accent" href={videoHref(input.data.episodeId)}>{t("video.openEpisode")}</Link>
      </WorkShell>
    );
  }

  if (work.kind === "model3d") return <WorkShell>{breadcrumb}{del(status.status === "running")}<WorkAlternateModelLink work={work} /><Model3dWorkView initialWork={work} initialJob={job} initialStatus={status} /></WorkShell>;
  if (work.kind === "game-asset") return <WorkShell>{breadcrumb}{del(status.status === "running")}<WorkAlternateModelLink work={work} /><GameAssetForm initialWork={work} initialJob={job} initialStatus={status} /></WorkShell>;

  const outputs = (await listGallery(storage, { sourceProjectId: id })).filter((item) => item.source.workId === work.id);
  return (
    <WorkShell>
      {breadcrumb}
      {del(status.status === "running")}
      <WorkLivePanel initialWork={work} initialJob={job} initialStatus={status} title={title} subtitle={t(`work.kind.${work.kind}.title`)}>
        {work.waitingFor && <p className="card border-accent/40 text-sm text-accent">{t("projects.work.waiting", { gate: work.waitingFor })}</p>}
        <WorkAlternateModelLink work={work} />
        {work.kind === "character" && <Link className="text-sm text-accent underline" href={characterHref}>{t("projects.tabs.characters")}</Link>}
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">{t("projects.detail.outputsSection")}</h2>
          {outputs.length ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{outputs.map((item) => (
            <OutputCard key={item.id} className="overflow-hidden p-0">
              <img className="aspect-square w-full object-cover" src={`/api/assets/${item.key}`} alt={item.title ?? t("gallery.imageAlt")} />
              <p className="px-3 py-2 text-xs text-muted">{item.title ?? t("gallery.untitled")}{item.providerId ? ` · ${t("modelPicker.used", { model: item.providerId })}` : ""}</p>
            </OutputCard>
          ))}</div> : <EmptyState>{t("projects.detail.outputsEmpty")}</EmptyState>}
        </section>
      </WorkLivePanel>
    </WorkShell>
  );
}
