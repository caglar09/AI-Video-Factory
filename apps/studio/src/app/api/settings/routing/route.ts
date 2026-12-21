import { llmBilling, MODEL_TASKS, routingView, type RoutingProviderInfo } from "@ys/core/model-tasks";
import { acpChoice, MODEL_CHOICES, openaiChoice } from "@ys/core/models";
import { loadAgentSettings, saveRoutingSettings } from "@ys/pipeline/light";
import { errorResponse, readJson } from "../../../../lib/api";
import { catalog, store } from "../../../../lib/server";

/** Sağlayıcı kataloğunun görev yönlendirmesinin bildiği özeti (ücret türü açık değilse yerel ücretsiz, diğerleri ücretli). */
function providerInfos(): RoutingProviderInfo[] {
  return catalog().providers.map((p) => ({
    id: p.id,
    capabilities: p.capabilities,
    billing: p.billing ?? (p.local ? "free" : "paid"),
    local: p.local,
  }));
}

async function summary() {
  const settings = await loadAgentSettings(store());
  const providers = providerInfos();
  const llmOptions = [
    ...MODEL_CHOICES.map((m) => ({ value: m as string, label: m as string, group: "Claude", billing: "subscription" as const })),
    ...settings.acp.flatMap((b) => b.models.map((m) => ({ value: acpChoice(b.id, m.id), label: m.name, group: b.label, billing: "subscription" as const }))),
    ...settings.openaiProviders
      .filter((p) => p.enabled && Boolean(p.capabilities.chat))
      .flatMap((p) => (p.models.chat ?? []).map((m) => ({ value: openaiChoice(p.id, m), label: m, group: p.label, billing: llmBilling(openaiChoice(p.id, m), settings.openaiProviders) }))),
  ];
  const mediaOptions = Object.fromEntries(
    MODEL_TASKS.filter((t) => t.kind === "media").map((t) => [
      t.id,
      providers
        .filter((p) => (t as { capabilities: readonly string[] }).capabilities.some((c) => (p.capabilities as readonly string[]).includes(c)))
        .map((p) => ({ id: p.id, billing: p.billing, local: p.local })),
    ]),
  );
  return {
    routing: settings.routing,
    llmOptions,
    mediaOptions,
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
