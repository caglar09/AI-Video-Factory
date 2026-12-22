import { isLocalizedError, msg } from "@ys/core/messages";
import { apiError, errorResponse, readJson } from "../../../../lib/api";
import { deleteHubItems, loadJobsHubCached } from "../../../../lib/jobs-hub";
import { HUB_DELETE_MAX, HUB_FILTERS, HUB_LIMIT, HUB_LIMIT_MAX, type HubDeleteTarget, type HubFilter } from "../../../../lib/jobs-hub-types";
import { getI18n } from "../../../../lib/locale";

export const dynamic = "force-dynamic";

/** İşler sayfası ve üst çubuk göstergesi için bütün işlerin durum özeti (`?summary=1` yalnız sayaçları verir). */
export async function GET(req: Request) {
  try {
    const { locale } = await getI18n();
    const params = new URL(req.url).searchParams;
    const filter = HUB_FILTERS.find((f) => f === params.get("filter")) ?? ("all" as HubFilter);
    const asked = Number(params.get("limit"));
    const limit = Number.isInteger(asked) && asked > 0 ? Math.min(asked, HUB_LIMIT_MAX) : HUB_LIMIT;
    const hub = await loadJobsHubCached(locale, filter, limit, { project: params.get("project") ?? undefined, job: params.get("job") ?? undefined });
    if (params.get("summary") === "1") return Response.json({ counts: hub.counts, approvalCount: hub.approvalCount });
    return Response.json(hub);
  } catch (error) {
    return errorResponse(req, error, 500);
  }
}

/** Seçilen işleri toplu siler (`{ items: [{ id, projectId? }] }`). Yanıt her iş için sonucu verir. */
export async function DELETE(req: Request) {
  try {
    const body = await readJson<{ items?: unknown }>(req);
    const items = Array.isArray(body.items) ? body.items : [];
    const targets: HubDeleteTarget[] = [];
    for (const raw of items) {
      const entry = raw as { id?: unknown; projectId?: unknown } | null;
      if (!entry || typeof entry.id !== "string" || !entry.id || (entry.projectId !== undefined && typeof entry.projectId !== "string")) {
        return apiError(req, msg("api.badJson"), 400);
      }
      targets.push({ id: entry.id, ...(entry.projectId ? { projectId: entry.projectId as string } : {}) });
    }
    if (!targets.length || targets.length > HUB_DELETE_MAX) return apiError(req, msg("api.badJson"), 400);
    const { locale } = await getI18n();
    return Response.json({ results: await deleteHubItems(locale, targets) });
  } catch (error) {
    return errorResponse(req, error, isLocalizedError(error) ? 400 : 500);
  }
}
