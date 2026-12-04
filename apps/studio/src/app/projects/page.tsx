import { loadProjectSummaries } from "../../lib/projects";
import { AutoRefresh } from "../auto-refresh";
import { ProjectsBoard } from "./projects-board";

export const dynamic = "force-dynamic";

export default async function ProjectsPage() {
  const summaries = await loadProjectSummaries();
  const hasRunning = summaries.some((item) => item.running > 0);
  return (
    <>
      {hasRunning && <AutoRefresh everyMs={4000} />}
      <ProjectsBoard initialProjects={summaries} />
    </>
  );
}
