import { msg, safeErrorText } from "@ys/core";
import { jobLog, jobLogs } from "@ys/pipeline/light";
import { apiError } from "../../../../lib/api";
import { getJob, store } from "../../../../lib/server";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const params = new URL(req.url).searchParams;
    const job = params.get("job");
    const errors = params.get("errors") === "1";
    const projectId = params.get("project") ?? undefined;
    const limit = Math.min(20, Math.max(1, Math.trunc(Number(params.get("limit"))) || 10));
    const cursor = params.get("cursor") ?? undefined;
    const storage = store();
    const possibleId = job?.replace(/-[0-9a-f]{8}$/, "");
    const id = possibleId && possibleId !== job && getJob(possibleId)?.jobId === job ? possibleId : job;
    const result = id ? await jobLog(storage, id, projectId, errors) : await jobLogs(storage, { cursor, limit, errors });
    if (!result) return apiError(req, msg("err.work.recordMissing"), 404);
    const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
    if (params.get("download") === "1") {
      return new Response(JSON.stringify(result, null, 2), {
        headers: { ...headers, "Content-Type": "application/json; charset=utf-8", "Content-Disposition": 'attachment; filename="job-logs.json"' },
      });
    }
    return Response.json(result, { headers });
  } catch (error) {
    return apiError(req, safeErrorText(error), 500);
  }
}
