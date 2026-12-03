import { msg } from "@ys/core";
import { ProjectRepo } from "@ys/pipeline/light";
import { apiError, errorResponse, readJson } from "../../../lib/api";
import { store } from "../../../lib/server";

export async function GET() {
  return Response.json({ projects: await new ProjectRepo(store()).list() });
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
