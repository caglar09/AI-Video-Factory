import { WORK_KINDS } from "@ys/core";
import { isLocalizedError, msg } from "@ys/core/messages";
import { apiError, errorResponse, readJson } from "../../../../lib/api";
import { deleteHubItems, loadJobsHubCached } from "../../../../lib/jobs-hub";
import { HUB_DELETE_MAX, HUB_FILTERS, HUB_LIMIT, HUB_LIMIT_MAX, type HubDeleteTarget, type HubFilter } from "../../../../lib/jobs-hub-types";
import { getI18n } from "../../../../lib/locale";
import { loadStudioFeed } from "../../../../lib/studio-feed";
import { FEED_FILTERS } from "../../../../lib/studio-feed-types";

export const dynamic = "force-dynamic";

/**
 * İşler sayfası ve üst çubuk göstergesi için bütün işlerin durum özeti (`?summary=1` yalnız sayaçları verir).
 * `?feed=1` Stüdyo akışıdır (02): en yeni kartlar, `filter=all|running|waiting|done`, `project=<id>|projesiz`,
 * `type=video|photo|character|game-asset|model3d`.
 */
export async function GET(req: Request) {
  try {
    const { locale } = await getI18n();
    const params = new URL(req.url).searchParams;
    if (params.get("feed") === "1") {
      const filter = FEED_FILTERS.find((f) => f === params.get("filter")) ?? "all";
      const type = WORK_KINDS.find((kind) => kind === params.get("type"));
      return Response.json(await loadStudioFeed(locale, { filter, type, project: params.get("project") || undefined }));
    }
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

/**
 * Seçilen işleri siler (`{ items: [{ id, projectId? }], done?, waiting? }`; `done` bitenleri, `waiting` onay bekleyeni de siler:
 * onu yalnız tek işin onaylanmış silmesi gönderir, toplu seçim göndermez). Yanıt her iş için sonucu verir.
 */
export async function DELETE(req: Request) {
  try {
    const body = await readJson<{ items?: unknown; done?: unknown; waiting?: unknown }>(req);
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
    return Response.json({ results: await deleteHubItems(locale, targets, { done: body.done === true, waiting: body.waiting === true }) });
  } catch (error) {
    return errorResponse(req, error, isLocalizedError(error) ? 400 : 500);
  }
}
