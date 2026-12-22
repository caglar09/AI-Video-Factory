import { billingOfAdapter } from "@ys/media-gateway";
import { buildModelCatalog, modelsFor } from "@ys/core/model-catalog";
import { MODEL_TASKS, routingView, type RoutingProviderInfo } from "@ys/core/model-tasks";
import { loadAgentSettings, saveRoutingSettings } from "@ys/pipeline/light";
import { errorResponse, readJson } from "../../../../lib/api";
import { catalog, store } from "../../../../lib/server";

/** Sağlayıcı kataloğunun görev yönlendirmesinin bildiği özeti (ücret türü açık değilse yerel ücretsiz, diğerleri ücretli). */
function providerInfos(): RoutingProviderInfo[] {
  return catalog().providers.map((p) => ({
    id: p.id,
    capabilities: p.capabilities,
    billing: billingOfAdapter(p),
    local: p.local,
  }));
}

async function summary() {
  const settings = await loadAgentSettings(store());
  const providers = providerInfos();
  const catalog_ = buildModelCatalog({ acp: settings.acp, openaiProviders: settings.openaiProviders, media: providers });
  const llmOptions = modelsFor(catalog_, "llm").map((m) => ({ value: m.id, label: m.name, group: m.providerLabel, billing: m.billing }));
  const mediaOptions = Object.fromEntries(
    MODEL_TASKS.filter((t) => t.kind === "media").map((t) => [
      t.id,
      catalog_.models
        .filter((m) => m.providerId !== "claude" && (t as { capabilities: readonly string[] }).capabilities.some((c) => m.capabilities.includes(c)))
        .map((m) => ({ id: m.id, label: m.name, group: m.providerLabel, billing: m.billing, local: providers.find((p) => p.id === m.id)!.local })),
    ]),
  );
  return {
    routing: settings.routing,
    llmOptions,
    mediaOptions,
    catalog: catalog_,
    tasks: routingView({ routing: settings.routing, roleModels: settings.roleModels, openaiProviders: settings.openaiProviders, providers }),
  };
}

/** Görev yönlendirmesi: hangi görevde hangi model ve yedekleri (Ayarlar → Görev yönlendirme). Bir sonraki çalıştırmada geçerli olur. */
export async function GET(req: Request) {
  try {
    return Response.json(await summary());
  } catch (e) {
    return errorResponse(req, e);
  }
}

export async function PUT(req: Request) {
  try {
    const body = await readJson(req);
    await saveRoutingSettings(store(), body, { providerIds: providerInfos().map((p) => p.id) });
    return Response.json(await summary());
  } catch (e) {
    return errorResponse(req, e);
  }
}
