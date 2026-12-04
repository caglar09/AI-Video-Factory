import { notFound } from "next/navigation";
import { ProjectRepo } from "@ys/pipeline/light";
import { getJob, store } from "../../../../../lib/server";
import { Model3dWorkView } from "./model3d-work-view";
import Link from "next/link";
import { getI18n } from "../../../../../lib/locale";
import { WorkShell } from "../../../../../ui/work-shell";
import type { MessageKey } from "../../../../../lib/i18n";

export const dynamic = "force-dynamic";

export default async function Model3dWorkPage({ params }: { params: Promise<{ projectId: string; workId: string }> }) {
  const { projectId, workId } = await params;
  const work = await new ProjectRepo(store()).getWork(projectId, workId).catch(() => null);
  if (!work || work.kind !== "model3d") notFound();
  const project = await new ProjectRepo(store()).get(projectId);
  const { t } = await getI18n();
  return (
    <WorkShell>
      <nav aria-label={t("projects.breadcrumb")} className="text-sm text-muted"><Link className="text-accent" href="/projects">{t("projects.title")}</Link> › <Link className="text-accent" href={`/projects/${projectId}`}>{project?.name ?? projectId}</Link> › <span aria-current="page">{t("work.kind.model3d.title" as MessageKey)}</span></nav>
      <Model3dWorkView initialWork={work} initialJob={getJob(workId) ?? null} />
    </WorkShell>
  );
}
