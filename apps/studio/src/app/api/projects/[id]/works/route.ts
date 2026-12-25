import { isLocalizedError } from "@ys/core";
import { createOrResumeProjectWork, listProjectWorks } from "@ys/pipeline/service";
import { errorResponse, readJson } from "../../../../../lib/api";
import { catalog, getJob, startJob, store } from "../../../../../lib/server";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    const kind = new URL(req.url).searchParams.get("kind");
    const works = await listProjectWorks(store(), id, kind);
    return Response.json({ works });
  } catch (e) {
    const explicit = typeof (e as { ysHttpStatus?: unknown })?.ysHttpStatus === "number"
      ? (e as { ysHttpStatus: number }).ysHttpStatus
      : undefined;
    const notFound = isLocalizedError(e) && e.text.key === "err.work.invalidId";
    return errorResponse(req, e, notFound ? 404 : explicit ?? 500);
  }
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    const body = await readJson<{ input?: unknown; workId?: unknown; kind?: unknown; budgetUsd?: unknown; retryItems?: unknown; request?: unknown }>(req);
    const result = await createOrResumeProjectWork(
      {
        store: store(),
        providers: () => catalog().providers,
        startJob,
        isBusy: async (workId) => getJob(workId)?.status === "running",
      },
      id,
      body,
      { startRun: true },
    );
    return Response.json({ work: result.work, job: result.job }, { status: result.status });
  } catch (e) {
    const explicit = typeof (e as { ysHttpStatus?: unknown })?.ysHttpStatus === "number"
      ? (e as { ysHttpStatus: number }).ysHttpStatus
      : undefined;
    const missingProject = isLocalizedError(e) && (e.text.key === "err.work.projectMissing" || e.text.key === "err.work.invalidId");
    const invalidInput = e instanceof Error && e.name === "ZodError";
    return errorResponse(req, e, missingProject ? 404 : explicit ?? (isLocalizedError(e) || invalidInput ? 400 : 500));
  }
}
