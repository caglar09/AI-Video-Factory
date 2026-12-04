import { notFound } from "next/navigation";
import { ProjectRepo } from "@ys/pipeline/light";
import { getJob, store } from "../../../../../lib/server";
import { Model3dWorkView } from "./model3d-work-view";

export const dynamic = "force-dynamic";

export default async function Model3dWorkPage({ params }: { params: Promise<{ projectId: string; workId: string }> }) {
  const { projectId, workId } = await params;
  const work = await new ProjectRepo(store()).getWork(projectId, workId).catch(() => null);
  if (!work || work.kind !== "model3d") notFound();
  return (
    <div className="mx-auto max-w-5xl">
      <Model3dWorkView initialWork={work} initialJob={getJob(workId) ?? null} />
    </div>
  );
}
