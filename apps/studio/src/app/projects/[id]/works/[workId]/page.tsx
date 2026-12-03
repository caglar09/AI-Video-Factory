import { notFound } from "next/navigation";
import { ProjectRepo } from "@ys/pipeline/light";
import { GameAssetForm } from "../../../../game-asset-form";
import { getI18n } from "../../../../../lib/locale";
import { store } from "../../../../../lib/server";

export default async function GameAssetWorkPage({ params }: { params: Promise<{ id: string; workId: string }> }) {
  const { id, workId } = await params;
  const work = await new ProjectRepo(store()).getWork(id, workId);
  if (!work || work.kind !== "game-asset") notFound();
  const { t } = await getI18n();
  return <main className="mx-auto max-w-6xl space-y-6 px-4 py-8"><header><h1 className="text-2xl font-semibold">{t("gameAsset.workTitle")}</h1><p className="mt-2 text-sm text-muted">{work.id}</p></header><GameAssetForm initialWork={work} /></main>;
}
