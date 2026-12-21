import {
  cleanAcpSettings,
  cleanModelSettings,
  cleanRouting,
  type Capability,
  llmFallbacks,
  routedModels,
  type AcpBackend,
  type AcpSettings,
  type ModelSettings,
  type OpenAiProviderConfig,
  type RoutingSettings,
} from "@ys/core";
import { routingFromSettings, type ProviderAdapter } from "@ys/media-gateway";
import { getJson, putJson, type AssetStore } from "@ys/storage";
import { resolveEffectiveOpenAiProviders, type ResolveOpenAiProvidersInput } from "./config.ts";

const MODELS_KEY = "settings/models.json";
const ACP_KEY = "settings/acp.json";
const ROUTING_KEY = "settings/routing.json";

export type AgentSettingsResolveOptions = Omit<ResolveOpenAiProvidersInput, "store">;

/**
 * Hazır tanımların dışında çalıştırılmasına izin verilen ACP komut satırları (sunucu ortamı; argümanlarıyla tam satır,
 * noktalı virgül ya da satır sonuyla ayrılır; ör. "claude-code-acp; gemini --experimental-acp").
 */
export const allowedAcpCommands = (): string[] =>
  (process.env.YS_ACP_COMMANDS ?? "")
    .split(/[;\n]/)
    .map((s) => s.trim())
    .filter(Boolean);

/** Tanımlı ACP ajanları (Stüdyo → Modeller). Dosya yoksa ya da bozuksa hiç ajan yok. */
export async function loadAcpSettings(store: AssetStore): Promise<AcpSettings> {
  return cleanAcpSettings(await getJson(store, ACP_KEY), allowedAcpCommands());
}

/** Yalnız geçerli ajanlar yazılır; artık var olmayan bir ajanın modeline bağlı seçimler de düşer. */
export async function saveAcpSettings(
  store: AssetStore,
  raw: unknown,
  options?: AgentSettingsResolveOptions,
): Promise<AcpSettings> {
  const clean = cleanAcpSettings(raw, allowedAcpCommands());
  await putJson(store, ACP_KEY, clean);
  const { providers } = await resolveEffectiveOpenAiProviders({ store, ...options });
  await putJson(store, MODELS_KEY, cleanModelSettings(await getJson(store, MODELS_KEY), clean.backends, providers));
  return clean;
}

export interface AgentSettings {
  /** Etkin model seçimi: ajan başına açık seçim, yoksa görev yönlendirmesinin birincil modeli (çağrılarda bu kullanılır). */
  models: ModelSettings;
  /** Yalnız ajan başına açık seçimler (`settings/models.json`); düzenleyiciler bunu okuyup yazar. */
  roleModels: ModelSettings;
  acp: AcpBackend[];
  openaiProviders: OpenAiProviderConfig[];
  /** Görev yönlendirmesi (`settings/routing.json`). */
  routing: RoutingSettings;
  /** Ajan rolü → sıralı yedek modeller (ücretli yedekler izin verilmedikçe yok). */
  fallbacks: Record<string, string[]>;
}

/** Görev yönlendirmesi; dosya yoksa ya da bozuksa boş: her görev otomatik. */
export async function loadRoutingSettings(store: AssetStore, options?: AgentSettingsResolveOptions): Promise<RoutingSettings> {
  const [{ backends }, { providers }] = await Promise.all([
    loadAcpSettings(store),
    resolveEffectiveOpenAiProviders({ store, ...options }),
  ]);
  return cleanRouting(await getJson(store, ROUTING_KEY), { acp: backends, openaiProviders: providers });
}

/** Yalnız geçerli seçimler yazılır; medya sağlayıcı kimlikleri çağıranın bildiği listeyle (`providerIds`) doğrulanır. */
export async function saveRoutingSettings(
  store: AssetStore,
  raw: unknown,
  options?: AgentSettingsResolveOptions & { providerIds?: readonly string[] },
): Promise<RoutingSettings> {
  const [{ backends }, { providers }] = await Promise.all([
    loadAcpSettings(store),
    resolveEffectiveOpenAiProviders({ store, ...options }),
  ]);
  const clean = cleanRouting(raw, { acp: backends, openaiProviders: providers, providerIds: options?.providerIds });
  await putJson(store, ROUTING_KEY, clean);
  return clean;
}

/**
 * Ajan çağrılarının ayarları: model seçimi, görev yönlendirmesi ve ACP ajanları birlikte. ACP ve OpenAI seçimleri
 * yalnız tanımlı ve etkin bir örneğin modeliyse kalır (silinen sağlayıcı çağrıyı düşürmesin).
 */
export async function loadAgentSettings(
  store: AssetStore,
  options?: AgentSettingsResolveOptions,
): Promise<AgentSettings> {
  const [{ backends }, { providers }] = await Promise.all([
    loadAcpSettings(store),
    resolveEffectiveOpenAiProviders({ store, ...options }),
  ]);
  const roleModels = cleanModelSettings(await getJson(store, MODELS_KEY), backends, providers);
  const routing = cleanRouting(await getJson(store, ROUTING_KEY), { acp: backends, openaiProviders: providers });
  return {
    models: routedModels(routing, roleModels),
    roleModels,
    acp: backends,
    openaiProviders: providers,
    routing,
    fallbacks: llmFallbacks(routing, roleModels, providers),
  };
}

/** Kullanıcının ajan başına açık model seçimi (Stüdyo → Modeller). Dosya yoksa ya da bozuksa boş. */
export async function loadModelSettings(
  store: AssetStore,
  options?: AgentSettingsResolveOptions,
): Promise<ModelSettings> {
  return (await loadAgentSettings(store, options)).roleModels;
}

/** Yalnız geçerli seçimler yazılır; varsayılanla aynı olan seçim de saklanır (kullanıcı bilerek seçti). */
export async function saveModelSettings(
  store: AssetStore,
  raw: unknown,
  options?: AgentSettingsResolveOptions,
): Promise<ModelSettings> {
  const [{ backends }, { providers }] = await Promise.all([
    loadAcpSettings(store),
    resolveEffectiveOpenAiProviders({ store, ...options }),
  ]);
  const clean = cleanModelSettings(raw, backends, providers);
  await putJson(store, MODELS_KEY, clean);
  return clean;
}

/**
 * `MediaGateway` için görev yönlendirmesi kancası: her çağrıda ayar dosyası okunur (Stüdyo'da değişiklik sonraki
 * üretimde geçerli olur, yeniden başlatma gerekmez). Okunamazsa otomatik seçim.
 */
export function createMediaRouting(
  store: AssetStore,
  providers: readonly Pick<ProviderAdapter, "id" | "billing" | "local">[],
  options?: AgentSettingsResolveOptions,
): (capability: Capability) => Promise<string[] | undefined> {
  return async (capability) => {
    try {
      return routingFromSettings(await loadRoutingSettings(store, options), providers)(capability);
    } catch {
      return undefined;
    }
  };
}
