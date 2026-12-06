import {
  cleanAcpSettings,
  cleanModelSettings,
  type AcpBackend,
  type AcpSettings,
  type ModelSettings,
  type OpenAiProviderConfig,
} from "@ys/core";
import { getJson, putJson, type AssetStore } from "@ys/storage";
import { resolveEffectiveOpenAiProviders, type ResolveOpenAiProvidersInput } from "./config.ts";

const MODELS_KEY = "settings/models.json";
const ACP_KEY = "settings/acp.json";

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

/**
 * Ajan çağrılarının ayarları: model seçimi ve ACP ajanları birlikte. ACP ve OpenAI seçimleri
 * yalnız tanımlı ve etkin bir örneğin modeliyse kalır (silinen sağlayıcı çağrıyı düşürmesin).
 */
export async function loadAgentSettings(
  store: AssetStore,
  options?: AgentSettingsResolveOptions,
): Promise<{ models: ModelSettings; acp: AcpBackend[]; openaiProviders: OpenAiProviderConfig[] }> {
  const [{ backends }, { providers }] = await Promise.all([
    loadAcpSettings(store),
    resolveEffectiveOpenAiProviders({ store, ...options }),
  ]);
  return {
    models: cleanModelSettings(await getJson(store, MODELS_KEY), backends, providers),
    acp: backends,
    openaiProviders: providers,
  };
}

/** Kullanıcının ajan başına model seçimi (Stüdyo → Modeller). Dosya yoksa ya da bozuksa boş: varsayılanlar geçerli. */
export async function loadModelSettings(
  store: AssetStore,
  options?: AgentSettingsResolveOptions,
): Promise<ModelSettings> {
  return (await loadAgentSettings(store, options)).models;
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
