import { msg } from "@ys/core";
import { migrateEpisodes } from "@ys/pipeline/light";
import { apiError, errorResponse, readJson } from "../../../../lib/api.ts";
import { store } from "../../../../lib/server.ts";

export async function POST(req: Request) {
  try {
    const body = await readJson<{ action?: string }>(req);
    if (body.action === "preview") return Response.json(await migrateEpisodes(store(), { dryRun: true }));
    if (body.action === "apply") return Response.json(await migrateEpisodes(store()));
    if (body.action === "rollback") return Response.json(await migrateEpisodes(store(), { rollback: true }));
    return apiError(req, msg("api.projectMigration.action"));
  } catch (error) {
    return errorResponse(req, error, 500);
  }
}
