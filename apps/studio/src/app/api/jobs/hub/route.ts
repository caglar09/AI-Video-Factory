import { errorResponse } from "../../../../lib/api";
import { loadJobsHub } from "../../../../lib/jobs-hub";
import { getI18n } from "../../../../lib/locale";

export const dynamic = "force-dynamic";

/** İşler sayfası ve üst çubuk göstergesi için bütün işlerin durum özeti (`?summary=1` yalnız sayaçları verir). */
export async function GET(req: Request) {
  try {
    const { locale } = await getI18n();
    const hub = await loadJobsHub(locale);
    if (new URL(req.url).searchParams.get("summary") === "1") return Response.json({ counts: hub.counts });
    return Response.json(hub);
  } catch (error) {
    return errorResponse(req, error, 500);
  }
}
