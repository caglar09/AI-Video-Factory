import { isLocalizedError, msg, stylePackOf, VideoProjectDefaultsPatch } from "@ys/core";
import { customStyleIdOf } from "@ys/core/styles";
import { loadCustomStyle, ProjectRepo, setProjectCover } from "@ys/pipeline/light";
import { deleteProjectById } from "@ys/pipeline/service";
import { VOICES } from "../../../../lib/voices";
import { apiError, errorResponse, readJson } from "../../../../lib/api";
import { loadProjectDeleteImpact, loadProjectDetail } from "../../../../lib/projects";
import { episodeBusy, forgetJob, getJob, repo, store, workDirOf } from "../../../../lib/server";

const isNotFound = (e: unknown) => isLocalizedError(e) && e.text.key === "err.work.invalidId";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    const query = new URL(req.url).searchParams;
    if (query.get("impact") === "1") {
      const impact = await loadProjectDeleteImpact(id);
      if (!impact) return apiError(req, msg("err.work.projectMissing", { id }), 404);
      return Response.json({ impact, keep: impact.keep, withWorks: impact.withWorks, hasRunningWork: impact.hasRunningWork });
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
    const body = await readJson<{ name?: unknown; promote?: unknown; defaultStylePackId?: unknown; defaultCharacterIds?: unknown; defaults?: unknown; cover?: unknown }>(req);
    // Kapak tek başına gelir (kapak penceresi); geçerli bir resim kimliği ya da kolaja dönmek için null.
    if (body.cover !== undefined) {
      if (body.cover !== null && typeof body.cover !== "string") return apiError(req, msg("api.project.cover"));
      const updated = await setProjectCover(store(), id, body.cover);
      if (!updated) return apiError(req, msg("err.work.projectMissing", { id }), 404);
      return Response.json({ project: updated });
    }
    const hasName = body.name !== undefined;
    const promote = body.promote === true;
    const hasDefaults = body.defaultStylePackId !== undefined || body.defaultCharacterIds !== undefined || body.defaults !== undefined;
    if (!hasName && !promote && !hasDefaults) return apiError(req, msg("api.badJson"));
    const defaults = VideoProjectDefaultsPatch.optional().safeParse(body.defaults);
    if (!defaults.success || (defaults.data?.voiceId !== undefined && !VOICES.some((voice) => voice.id === defaults.data?.voiceId))) return apiError(req, msg("api.project.defaults"));
    const stylePack = body.defaultStylePackId;
    const characterIds = body.defaultCharacterIds;
    const customStyleId = customStyleIdOf(stylePack);
    const validStyle = customStyleId ? Boolean(await loadCustomStyle(store(), customStyleId)) : typeof stylePack === "string" && Boolean(stylePackOf(stylePack));
    if ((stylePack !== undefined && stylePack !== null && !validStyle) ||
      (characterIds !== undefined && (!Array.isArray(characterIds) || characterIds.length > 20 || characterIds.some((id) => typeof id !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(id))))) {
      return apiError(req, msg("api.badJson"));
    }
    const name = hasName ? (typeof body.name === "string" ? body.name.trim().slice(0, 100) : "") : undefined;
    if (hasName && !name) return apiError(req, msg("api.project.name"));
    const projects = new ProjectRepo(store());
    if ((await projects.get(id))?.deletedAt) return apiError(req, msg("err.work.projectMissing", { id }), 404);
    const updated = await projects.update(id, {
      ...(name !== undefined ? { name } : {}),
      ...(promote ? { kind: "standard" } : {}),
      ...(stylePack !== undefined ? { defaultStylePackId: stylePack as string | null } : {}),
      ...(defaults.data !== undefined ? { defaults: defaults.data } : {}),
      ...(characterIds !== undefined ? { defaultCharacterIds: characterIds as string[] } : {}),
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
    const mode = new URL(req.url).searchParams.get("mode");
    const result = await deleteProjectById({ store: store(), repo: repo(), workDirOf, forgetJob, isBusy: episodeBusy, getJob }, id, mode);
    return Response.json({ ok: true, ...result });
  } catch (e) {
    const status = (e as { ysHttpStatus?: unknown })?.ysHttpStatus;
    return errorResponse(req, e, typeof status === "number" ? status : isNotFound(e) ? 404 : 500);
  }
}
