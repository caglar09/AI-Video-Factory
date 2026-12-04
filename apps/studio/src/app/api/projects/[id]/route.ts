import { isLocalizedError, msg } from "@ys/core";
import { ProjectRepo } from "@ys/pipeline/light";
import { apiError, errorResponse, readJson } from "../../../../lib/api";
import { loadProjectDeleteImpact, loadProjectDetail } from "../../../../lib/projects";
import { store } from "../../../../lib/server";

const isNotFound = (e: unknown) => isLocalizedError(e) && e.text.key === "err.work.invalidId";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    const query = new URL(req.url).searchParams;
    if (query.get("impact") === "1") {
      const impact = await loadProjectDeleteImpact(id);
      if (!impact) return apiError(req, msg("err.work.projectMissing", { id }), 404);
      return Response.json({ impact });
    }
    const detail = await loadProjectDetail(id);
    if (!detail) return apiError(req, msg("err.work.projectMissing", { id }), 404);
    return Response.json({
      project: detail.summary.project,
      summary: detail.summary,
      impact: detail.impact,
      works: detail.works,
      gallery: detail.gallery,
    });
  } catch (e) {
    return errorResponse(req, e, isNotFound(e) ? 404 : 500);
  }
}

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    const body = await readJson<{ name?: unknown; promote?: unknown }>(req);
    const hasName = body.name !== undefined;
    const promote = body.promote === true;
    if (!hasName && !promote) return apiError(req, msg("api.badJson"));
    const name = hasName ? (typeof body.name === "string" ? body.name.trim().slice(0, 100) : "") : undefined;
    if (hasName && !name) return apiError(req, msg("api.project.name"));
    const updated = await new ProjectRepo(store()).update(id, {
      ...(name !== undefined ? { name } : {}),
      ...(promote ? { kind: "standard" } : {}),
    });
    if (!updated) return apiError(req, msg("err.work.projectMissing", { id }), 404);
    return Response.json({ project: updated });
  } catch (e) {
    return errorResponse(req, e, isNotFound(e) ? 404 : isLocalizedError(e) ? 400 : 500);
  }
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    const impact = await loadProjectDeleteImpact(id);
    if (!impact) return apiError(req, msg("err.work.projectMissing", { id }), 404);
    if (impact.hasRunningWork) return apiError(req, msg("api.busy"), 409);
    const deleted = await new ProjectRepo(store()).delete(id);
    return Response.json({ ok: true, deleted });
  } catch (e) {
    return errorResponse(req, e, isNotFound(e) ? 404 : 500);
  }
}
