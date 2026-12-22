import { loadProjectOverview } from "../../lib/projects";
import { AutoRefresh } from "../auto-refresh";
import { ProjectMigration } from "./project-migration";
import { ProjectsBoard } from "./projects-board";

export const dynamic = "force-dynamic";

export default async function ProjectsPage() {
  const { projects, inbox } = await loadProjectOverview();
  const hasRunning = [...projects, ...(inbox ? [inbox] : [])].some((item) => item.running > 0);
  return (
    <>
      {hasRunning && <AutoRefresh everyMs={4000} />}
      <ProjectMigration />
      <ProjectsBoard initialProjects={projects} inbox={inbox} />
    </>
  );
}
