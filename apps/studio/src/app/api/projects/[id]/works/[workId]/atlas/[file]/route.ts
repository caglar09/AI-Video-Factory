import { isLocalizedError, msg } from "@ys/core";
import { ProjectRepo } from "@ys/pipeline/light";
import { errorResponse, textResponse } from "../../../../../../../../lib/api";
import { store } from "../../../../../../../../lib/server";

const FILES = {
  manifest: { field: "atlasManifestKey", name: "manifest.json", type: "application/json" },
  sheet: { field: "atlasSheetKey", name: "sheet.png", type: "image/png" },
  preview: { field: "atlasPreviewKey", name: "preview.png", type: "image/png" },
} as const;

export async function GET(req: Request, ctx: { params: Promise<{ id: string; workId: string; file: string }> }) {
  const { id, workId, file } = await ctx.params;
  const descriptor = FILES[file as keyof typeof FILES];
  if (!descriptor) return textResponse(req, msg("api.notFound"), 404);
  try {
    const storage = store();
    const work = await new ProjectRepo(storage).getWork(id, workId);
    if (!work || work.kind !== "game-asset") return textResponse(req, msg("api.notFound"), 404);
    const key = work.input[descriptor.field];
    const atlasId = work.input.atlasId;
    if (typeof key !== "string" || typeof atlasId !== "string" || key !== `projects/${id}/works/${workId}/atlas/${atlasId}/${descriptor.name}`) return textResponse(req, msg("api.notFound"), 404);
    const bytes = await storage.get(key);
    if (!bytes) return textResponse(req, msg("api.notFound"), 404);
    const body = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const disposition = file === "preview" ? "inline" : `attachment; filename="${descriptor.name}"`;
    return new Response(body, { headers: { "content-type": descriptor.type, "content-disposition": disposition, "x-content-type-options": "nosniff" } });
  } catch (error) {
    const notFound = isLocalizedError(error) && error.text.key === "err.work.invalidId";
    return errorResponse(req, error, notFound ? 404 : 500);
  }
}
