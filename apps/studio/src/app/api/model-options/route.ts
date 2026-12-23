import { billingOfAdapter } from "@ys/media-gateway";
import {
  acpChoice,
  AGENT_ROLES,
  Capability,
  formatText,
  MISSING_MODEL_PREFIX,
  MODEL_CHOICES,
  modelFor,
  msg,
  openaiChoice,
  openaiUsable,
  resolveBareChatModel,
  tierModel,
  type AgentRole,
} from "@ys/core";
import { buildModelCatalog, modelsFor } from "@ys/core/model-catalog";
import { loadAgentSettings } from "@ys/pipeline/light";
import { claudeCatalogModels } from "@ys/pipeline/refresh";
import { apiError, errorResponse } from "../../../lib/api";
import * as server from "../../../lib/server";

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const capability = url.searchParams.get("capability");
    // Yetenek verilmezse yalnız ajan modelleri istenir (ör. video çizimi formu): sağlayıcı listesi boş döner.
    const requested = capability ? capability.split(",").map((value) => Capability.safeParse(value)) : [];
    const capabilities = requested.flatMap((value) => (value.success ? [value.data] : []));
    if (capabilities.length !== requested.length) return apiError(req, msg("api.badJson"));

    const { providers, skipped } = server.catalog();
    const agentSettings = typeof server.store === "function"
      ? await loadAgentSettings(server.store())
      : { models: {}, acp: [], openaiProviders: [] };
    const claude = typeof server.store === "function" ? await claudeCatalogModels(server.store()) : MODEL_CHOICES.map((id) => ({ id, name: id }));
    const agentChoices = [
      ...claude.map((m) => m.id),
      ...agentSettings.acp.flatMap((b) => b.models.map((m) => acpChoice(b.id, m.id))),
      ...agentSettings.openaiProviders
        .filter((p) => openaiUsable(p) && Boolean(p.capabilities.chat))
        .flatMap((p) => p.models.chat!.map((m) => openaiChoice(p.id, m))),
    ];
    const catalogView = buildModelCatalog({
      acp: agentSettings.acp,
      openaiProviders: agentSettings.openaiProviders,
      claude,
      media: providers.map((p) => ({ id: p.id, capabilities: p.capabilities, billing: billingOfAdapter(p), local: p.local })),
    });
    const agentOptions = modelsFor(catalogView, "llm").map((m) => ({ value: m.id, label: m.name, group: m.providerLabel }));
    const providerLabels = Object.fromEntries(catalogView.models.map((m) => [m.id, { name: m.name, group: m.providerLabel }]));
    // "Kullanılabilir model yok" iç işareti ekrana model adı olarak çıkmaz.
    const effectiveDefaults = Object.fromEntries(
      (Object.keys(AGENT_ROLES) as AgentRole[])
        .map((role) => [role, resolveBareChatModel(modelFor(role, tierModel(AGENT_ROLES[role]), agentSettings.models), agentSettings.openaiProviders)] as const)
        .filter(([, model]) => !model.startsWith(MISSING_MODEL_PREFIX)),
    );

    return Response.json({
      providers: providers
        // Virgüllü liste "herhangi biri" demektir: yalnız t2i sunan (OpenAI uyumlu vb.) sağlayıcı da görünür.
        .filter((provider) => capabilities.length > 0 && capabilities.some((value) => provider.capabilities.includes(value)))
        .map((provider) => ({
          id: provider.id,
          // Katalog her medya sağlayıcısı için bir model üretir: kayıt her zaman vardır.
          name: providerLabels[provider.id]!.name,
          group: providerLabels[provider.id]!.group,
          local: provider.local,
          billing: billingOfAdapter(provider),
          price: provider.price,
          verified: provider.verified ?? false,
          priceSource: provider.priceSource,
        })),
      unavailable: skipped.map((reason) => formatText(url.searchParams.get("locale") === "en" ? "en" : "tr", reason)),
      models: claude.map((m) => m.id),
      agentChoices,
      agentOptions,
      effectiveDefaults,
      roles: Object.keys(AGENT_ROLES),
    });
  } catch (error) {
    return errorResponse(req, error);
  }
}
