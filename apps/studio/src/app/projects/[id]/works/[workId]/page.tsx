import { notFound } from "next/navigation";
import Link from "next/link";
import { VideoWorkInput } from "@ys/core/video-presets";
import { ProjectRepo } from "@ys/pipeline/light";
import { GameAssetForm } from "../../../../game-asset-form";
import { isMissingEpisode } from "../../../../../lib/api";
import { getI18n } from "../../../../../lib/locale";
import { repo, store } from "../../../../../lib/server";
import { WorkShell } from "../../../../../ui/work-shell";

export default async function ProjectWorkPage({ params }: { params: Promise<{ id: string; workId: string }> }) {
  const { id, workId } = await params;
  const work = await new ProjectRepo(store()).getWork(id, workId);
  const project = await new ProjectRepo(store()).get(id);
  const { t } = await getI18n();
  if (!work) notFound();
  if (work.kind === "video") {
    const input = VideoWorkInput.safeParse(work.input);
    if (!input.success) return <WorkShell><p role="status">{t("video.episodeDeleted")}</p></WorkShell>;
    try {
      await repo().load(input.data.episodeId);
    } catch (error) {
      if (!isMissingEpisode(error)) throw error;
      return <WorkShell><p role="status">{t("video.episodeDeleted")}</p></WorkShell>;
    }
    return <WorkShell><Link className="text-sm text-accent" href={`/episodes/${input.data.episodeId}`}>{t("video.openEpisode")}</Link></WorkShell>;
  }
  if (work.kind !== "game-asset") notFound();
  return <WorkShell><nav aria-label={t("projects.breadcrumb")} className="text-sm text-muted"><Link className="text-accent" href="/projects">{t("projects.title")}</Link> › <Link className="text-accent" href={`/projects/${id}`}>{project?.name ?? id}</Link> › <span aria-current="page">{t("gameAsset.workTitle")}</span></nav><header><h1 className="text-2xl font-semibold">{String(work.input.names ?? t("gameAsset.workTitle"))}</h1><p className="mt-2 text-sm text-muted">{project?.name ?? id}</p></header><GameAssetForm initialWork={work} /></WorkShell>;
}
