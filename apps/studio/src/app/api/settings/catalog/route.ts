import { billingOfAdapter } from "@ys/media-gateway";
import { buildModelCatalog } from "@ys/core/model-catalog";
import { loadAgentSettings } from "@ys/pipeline/light";
import { claudeCatalogModels } from "@ys/pipeline/refresh";
import { errorResponse } from "../../../../lib/api";
import { catalog, store } from "../../../../lib/server";

/** Model kataloğu: tüm sağlayıcılar ve keşfedilen/ayarlanmış modelleri (Ayarlar → Model kataloğu). Salt okunur. */
export async function GET(req: Request) {
  try {
    const settings = await loadAgentSettings(store());
    const media = catalog().providers.map((p) => ({
      id: p.id,
      capabilities: p.capabilities,
      billing: billingOfAdapter(p),
      local: p.local,
    }));
    const claude = await claudeCatalogModels(store());
    return Response.json(buildModelCatalog({ acp: settings.acp, openaiProviders: settings.openaiProviders, media, claude }));
  } catch (e) {
    return errorResponse(req, e);
  }
}
