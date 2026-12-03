import { notFound } from "next/navigation";
import Link from "next/link";
import { VideoWorkInput } from "@ys/core/video-presets";
import { ProjectRepo } from "@ys/pipeline/light";
import { GameAssetForm } from "../../../../game-asset-form";
import { isMissingEpisode } from "../../../../../lib/api";
import { getI18n } from "../../../../../lib/locale";
import { repo, store } from "../../../../../lib/server";

export default async function ProjectWorkPage({ params }: { params: Promise<{ id: string; workId: string }> }) {
  const { id, workId } = await params;
  const work = await new ProjectRepo(store()).getWork(id, workId);
  const { t } = await getI18n();
  if (!work) notFound();
  if (work.kind === "video") {
    const input = VideoWorkInput.safeParse(work.input);
    if (!input.success) return <main className="mx-auto max-w-3xl space-y-6 px-4 py-8"><p role="status">{t("video.episodeDeleted")}</p></main>;
    try {
      await repo().load(input.data.episodeId);
    } catch (error) {
      if (!isMissingEpisode(error)) throw error;
      return <main className="mx-auto max-w-3xl space-y-6 px-4 py-8"><p role="status">{t("video.episodeDeleted")}</p></main>;
    }
    return <main className="mx-auto max-w-3xl space-y-6 px-4 py-8"><Link className="text-sm text-accent" href={`/episodes/${input.data.episodeId}`}>{t("video.openEpisode")}</Link></main>;
  }
  if (work.kind !== "game-asset") notFound();
  return <main className="mx-auto max-w-6xl space-y-6 px-4 py-8"><header><h1 className="text-2xl font-semibold">{t("gameAsset.workTitle")}</h1><p className="mt-2 text-sm text-muted">{work.id}</p></header><GameAssetForm initialWork={work} /></main>;
}
