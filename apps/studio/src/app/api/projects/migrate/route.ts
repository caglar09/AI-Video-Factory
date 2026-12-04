import { isLocalizedError, LocalizedError, msg } from "@ys/core";
import { liveLock, migrateEpisodes } from "@ys/pipeline/light";
import { apiError, errorResponse, readJson } from "../../../../lib/api.ts";
import { hasRunningJobs, store } from "../../../../lib/server.ts";

async function migrationBusy(): Promise<boolean> {
  if (hasRunningJobs()) return true;
  const ids = (await store().list("episodes/")).filter((key) => /^episodes\/[^/]+\/state\.json$/.test(key)).map((key) => key.split("/")[1]!);
  for (const id of ids) {
    try { if (await liveLock(store(), id)) return true; }
    catch (error) { if (!(isLocalizedError(error) && error.text.key === "err.lock.invalid")) throw error; }
  }
  return false;
}

export async function POST(req: Request) {
  try {
    const body = await readJson<{ action?: string }>(req);
    if (body.action === "preview") return Response.json(await migrateEpisodes(store(), { dryRun: true }));
    if (body.action === "apply" || body.action === "rollback") {
      if (await migrationBusy()) return errorResponse(req, new LocalizedError(msg("api.projectMigration.busy")), 409);
      return Response.json(await migrateEpisodes(store(), body.action === "rollback" ? { rollback: true } : {}));
    }
    return apiError(req, msg("api.projectMigration.action"));
  } catch (error) {
    return errorResponse(req, error, 500);
  }
}
