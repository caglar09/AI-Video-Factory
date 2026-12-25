import { billingOfAdapter } from "@ys/media-gateway";
import { buildModelCatalog, modelsFor, type CatalogModel } from "@ys/core/model-catalog";
import { routingView, type RoutingProviderInfo } from "@ys/core/model-tasks";
import { loadAgentSettings, loadSavedModelSettings, loadSavedRouting, modelSettingsRevision, routingRevision, saveRoutingSettings } from "@ys/pipeline/light";
import { loadClaudeModels } from "@ys/pipeline/refresh";
import { readJson } from "../../../../lib/api";
import { TASKS, type ModelOption, type RoutingSummary } from "../../../../lib/routing-draft";
import { catalog, store } from "../../../../lib/server";
import { SETTINGS_REVISION_HEADER } from "../../../../lib/routing-draft";
import { settingsError } from "../../../../lib/settings-revision";

/** Sağlayıcı kataloğunun görev yönlendirmesinin bildiği özeti (ücret türü açık değilse yerel ücretsiz, diğerleri ücretli). */
function providerInfos(): RoutingProviderInfo[] {
  return catalog().providers.map((p) => ({
    id: p.id,
    capabilities: p.capabilities,
    billing: billingOfAdapter(p),
    local: p.local,
  }));
}

/**
 * Görev modelleri ekranının verisi. `routing` ve `roleModels` kayıttakidir (bağlı olmayan servis de içinde),
 * seçenekler yalnız bağlı servislerdir; `tasks` üretimin çözeceği etkin özettir (araç adım şeridi).
 */
async function summary(): Promise<RoutingSummary> {
  const s = store();
  // Sürümler veriden önce okunur: arada yazılan değişiklik bu yanıtı alan formun yazımını reddettirir.
  const [revision, roleRevision] = await Promise.all([routingRevision(s), modelSettingsRevision(s)]);
  const [settings, routing, roleModels, claude] = await Promise.all([loadAgentSettings(s), loadSavedRouting(s), loadSavedModelSettings(s), loadClaudeModels(s)]);
  const providers = providerInfos();
  const all = buildModelCatalog({ acp: settings.acp, openaiProviders: settings.openaiProviders, media: providers, claude: claude.models });
  const blind = new Set(settings.acp.filter((b) => !b.images).map((b) => `acp:${b.id}`));
  const prices = new Map(catalog().providers.map((p) => [p.id, p.price]));
  const option = (m: CatalogModel): ModelOption => ({ id: m.id, name: m.name, group: m.providerLabel, billing: m.billing });
  const llmOptions = modelsFor(all, "llm").map((m) => ({ ...option(m), vision: !blind.has(m.providerId) }));
  const mediaOptions = Object.fromEntries(
    TASKS.flatMap((task) => {
      if (task.kind !== "media") return [];
      const fits = all.models.filter((m) => m.providerId !== "claude" && task.capabilities.some((c) => m.capabilities.includes(c)));
      return [[
        task.id,
        fits.map((m) => {
          const price = prices.get(m.id);
          return { ...option(m), ...(price?.unit === "per_output" ? { usd: price.usd } : {}) };
        }),
      ]];
    }),
  );
  return {
    revision,
    roleRevision,
    routing,
    roleModels,
    llmOptions,
    mediaOptions,
    tasks: routingView({ routing: settings.routing, roleModels: settings.roleModels, effectiveModels: settings.models, openaiProviders: settings.openaiProviders, providers }),
    claude,
    backends: settings.acp,
  };
}

/** Görev yönlendirmesi: hangi görevde hangi model ve yedekleri (Ayarlar → Görev modelleri). Bir sonraki çalıştırmada geçerli olur. */
export async function GET(req: Request) {
  try {
    return Response.json(await summary());
  } catch (e) {
    return settingsError(req, e);
  }
}

/** Yazım, formun okuduğu sürümü ister; o arada ayar değiştiyse 409 döner ve hiçbir şey yazılmaz. */
export async function PUT(req: Request) {
  try {
    const body = await readJson(req);
    await saveRoutingSettings(store(), body, { revision: req.headers.get(SETTINGS_REVISION_HEADER) ?? "" });
    return Response.json(await summary());
  } catch (e) {
    return settingsError(req, e);
  }
}
