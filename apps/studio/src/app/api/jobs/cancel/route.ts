import { errorResponse, readJson } from "../../../../lib/api";
import { cancelJob, listRunningJobs } from "../../../../lib/server";

/** Çalışan bir işi (alt süreçleriyle) durdurur; yalnız çalışan işlerin kimliği kabul edilir. */
export async function POST(req: Request) {
  try {
    const body = await readJson<{ episodeId?: unknown }>(req);
    const id = typeof body.episodeId === "string" ? body.episodeId : "";
    if (!listRunningJobs().some((job) => job.episodeId === id)) return Response.json({ ok: true, cancelled: false });
    cancelJob(id);
    return Response.json({ ok: true, cancelled: true });
  } catch (e) {
    return errorResponse(req, e);
  }
}
