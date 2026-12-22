import { errorResponse } from "../../../../lib/api";
import { loadJobsHubCached } from "../../../../lib/jobs-hub";
import { HUB_FILTERS, type HubFilter } from "../../../../lib/jobs-hub-types";
import { getI18n } from "../../../../lib/locale";

export const dynamic = "force-dynamic";

/** İşler sayfası ve üst çubuk göstergesi için bütün işlerin durum özeti (`?summary=1` yalnız sayaçları verir). */
export async function GET(req: Request) {
  try {
    const { locale } = await getI18n();
    const params = new URL(req.url).searchParams;
    const filter = HUB_FILTERS.find((f) => f === params.get("filter")) ?? ("all" as HubFilter);
    const hub = await loadJobsHubCached(locale, filter);
    if (params.get("summary") === "1") return Response.json({ counts: hub.counts });
    return Response.json(hub);
  } catch (error) {
    return errorResponse(req, error, 500);
  }
}
