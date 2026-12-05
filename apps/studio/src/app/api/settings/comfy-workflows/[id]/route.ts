import { LocalizedError, msg } from "@ys/core";
import { deleteComfyWorkflowSlot, MAX_COMFY_WORKFLOW_BYTES, saveComfyWorkflowSlot } from "@ys/pipeline/light";
import { apiError, errorResponse, readJson, requestLocale } from "../../../../../lib/api";
import { getStudioConfigSnapshot } from "../../../../../lib/config-api";
import { reloadCatalog, ROOT, studioConfigState } from "../../../../../lib/server";

const MAX_BODY_BYTES = MAX_COMFY_WORKFLOW_BYTES + 65_536;

/** Belirtilen ComfyUI yuvasına doğrulanmış workflow JSON yükler ve kataloğu yeniler. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const len = Number(req.headers.get("content-length"));
    if (Number.isFinite(len) && len > MAX_BODY_BYTES) {
      return apiError(req, msg("api.config.comfyTooLarge"), 413);
    }
    const { id } = await ctx.params;
    const body = await readJson<{ json?: unknown }>(req);
    if (typeof body.json !== "string") throw new LocalizedError(msg("api.config.comfyBadJson"));
    const userDir = studioConfigState().effectiveEnv.YS_COMFY_WORKFLOWS_DIR;
    const slot = saveComfyWorkflowSlot(ROOT, id, body.json, userDir);
    await reloadCatalog();
    return Response.json({ slot, config: getStudioConfigSnapshot(requestLocale(req)) });
  } catch (e) {
    return errorResponse(req, e);
  }
}

/** Kullanıcı tarafından yüklenmiş ComfyUI workflow JSON dosyasını kaldırır ve kataloğu yeniler. */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const userDir = studioConfigState().effectiveEnv.YS_COMFY_WORKFLOWS_DIR;
    const slot = deleteComfyWorkflowSlot(ROOT, id, userDir);
    await reloadCatalog();
    return Response.json({ slot, config: getStudioConfigSnapshot(requestLocale(req)) });
  } catch (e) {
    return errorResponse(req, e);
  }
}
