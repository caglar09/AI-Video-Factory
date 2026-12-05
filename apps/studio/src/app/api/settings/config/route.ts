import { errorResponse, readJson, requestLocale } from "../../../../lib/api";
import { applyStudioConfigUpdate, getStudioConfigSnapshot, type ConfigUpdateBody } from "../../../../lib/config-api";
import { reloadCatalog } from "../../../../lib/server";

/** Tüm yapılandırma durumunu döndürür (gizli anahtar değerleri asla dönmez). */
export async function GET(req: Request) {
  try {
    await reloadCatalog();
    return Response.json(getStudioConfigSnapshot(requestLocale(req)));
  } catch (e) {
    return errorResponse(req, e);
  }
}

/** Panel yapılandırmasını günceller, kataloğu anında yeniler ve güncel anlık görüntüyü döndürür. */
export async function PUT(req: Request) {
  try {
    const body = await readJson<ConfigUpdateBody>(req);
    return Response.json(await applyStudioConfigUpdate(body, requestLocale(req)));
  } catch (e) {
    const status = (e as { text?: { key?: string } })?.text?.key === "api.config.secretsDisabled" ? 403 : 400;
    return errorResponse(req, e, status);
  }
}
