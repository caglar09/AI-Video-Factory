import { msg } from "@ys/core";
import { INBOX_PROJECT_ID, isAutoVideoProject, isListedProject, ProjectRepo } from "@ys/pipeline/light";
import { apiError, errorResponse, readJson } from "../../../lib/api";
import { loadProjectOverview } from "../../../lib/projects";
import { store } from "../../../lib/server";

export async function GET(req: Request) {
  try {
    const query = new URL(req.url).searchParams;
    // Sistem projesi ("Projesiz") seçilebilir proje değildir; ayrı `inbox` alanında gelir.
    if (query.get("summary") === "1") {
      const { projects, inbox } = await loadProjectOverview();
      return Response.json({ projects, inbox });
    }
    const repo = new ProjectRepo(store());
    const records = await repo.list();
    const inbox = records.find((project) => project.id === INBOX_PROJECT_ID) ?? null;
    const all = records.filter(isListedProject);
    if (query.get("includeAuto") === "1") {
      return Response.json({ projects: all, inbox });
    }
    // D2: video ön ayarının otomatik açtığı projeler seçicilerde gizlenir.
    const visible = (
      await Promise.all(
        all.map(async (project) => {
          if (project.kind === "auto-video") return null;
          if (project.kind === "standard") return project;
          const works = await repo.listWorks(project.id);
          return isAutoVideoProject(project, works) ? null : project;
        }),
      )
    ).filter((project): project is NonNullable<typeof project> => project !== null);
    return Response.json({ projects: visible, inbox });
  } catch (e) {
    return errorResponse(req, e, 500);
  }
}

export async function POST(req: Request) {
  try {
    const body = await readJson<{ name?: unknown }>(req);
    const name = typeof body.name === "string" ? body.name.trim().slice(0, 100) : "";
    if (!name) return apiError(req, msg("api.project.name"));
    return Response.json({ project: await new ProjectRepo(store()).create(name) }, { status: 201 });
  } catch (e) {
    return errorResponse(req, e);
  }
}
