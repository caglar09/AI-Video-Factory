import {
  cleanAcpSettings,
  cleanConfigSettings,
  cleanModelSettings,
  getRuntimeEnv,
  readOpenAiProvidersFromEnv,
  type AcpBackend,
  type AcpSettings,
  type ModelSettings,
  type OpenAiProviderConfig,
} from "@ys/core";
import { getJson, putJson, type AssetStore } from "@ys/storage";
import { CONFIG_KEY } from "./config.ts";

const MODELS_KEY = "settings/models.json";
const ACP_KEY = "settings/acp.json";

/**
 * Hazır tanımların dışında çalıştırılmasına izin verilen ACP komut satırları (sunucu ortamı; argümanlarıyla tam satır,
 * noktalı virgül ya da satır sonuyla ayrılır; ör. "claude-code-acp; gemini --experimental-acp").
 */
export const allowedAcpCommands = (): string[] =>
  (process.env.YS_ACP_COMMANDS ?? "")
    .split(/[;\n]/)
    .map((s) => s.trim())
    .filter(Boolean);

async function loadConfiguredOpenAiProviders(store: AssetStore): Promise<OpenAiProviderConfig[]> {
  const cfg = cleanConfigSettings(await getJson(store, CONFIG_KEY), { allowRemoteUrls: true, allowExecPaths: true });
  if (cfg.openaiProviders !== undefined) return cfg.openaiProviders;
  return readOpenAiProvidersFromEnv(getRuntimeEnv(), { allowRemoteUrls: true });
}

/** Tanımlı ACP ajanları (Stüdyo → Modeller). Dosya yoksa ya da bozuksa hiç ajan yok. */
export async function loadAcpSettings(store: AssetStore): Promise<AcpSettings> {
  return cleanAcpSettings(await getJson(store, ACP_KEY), allowedAcpCommands());
}

/** Yalnız geçerli ajanlar yazılır; artık var olmayan bir ajanın modeline bağlı seçimler de düşer. */
export async function saveAcpSettings(store: AssetStore, raw: unknown): Promise<AcpSettings> {
  const clean = cleanAcpSettings(raw, allowedAcpCommands());
  await putJson(store, ACP_KEY, clean);
  const openaiProviders = await loadConfiguredOpenAiProviders(store);
  await putJson(store, MODELS_KEY, cleanModelSettings(await getJson(store, MODELS_KEY), clean.backends, openaiProviders));
  return clean;
}

/**
 * Ajan çağrılarının ayarları: model seçimi ve ACP ajanları birlikte. ACP ve OpenAI seçimleri
 * yalnız tanımlı ve etkin bir örneğin modeliyse kalır (silinen sağlayıcı çağrıyı düşürmesin).
 */
export async function loadAgentSettings(store: AssetStore): Promise<{ models: ModelSettings; acp: AcpBackend[] }> {
  const [{ backends }, openaiProviders] = await Promise.all([
    loadAcpSettings(store),
    loadConfiguredOpenAiProviders(store),
  ]);
  return { models: cleanModelSettings(await getJson(store, MODELS_KEY), backends, openaiProviders), acp: backends };
}

/** Kullanıcının ajan başına model seçimi (Stüdyo → Modeller). Dosya yoksa ya da bozuksa boş: varsayılanlar geçerli. */
export async function loadModelSettings(store: AssetStore): Promise<ModelSettings> {
  return (await loadAgentSettings(store)).models;
}

/** Yalnız geçerli seçimler yazılır; varsayılanla aynı olan seçim de saklanır (kullanıcı bilerek seçti). */
export async function saveModelSettings(store: AssetStore, raw: unknown): Promise<ModelSettings> {
  const [{ backends }, openaiProviders] = await Promise.all([
    loadAcpSettings(store),
    loadConfiguredOpenAiProviders(store),
  ]);
  const clean = cleanModelSettings(raw, backends, openaiProviders);
  await putJson(store, MODELS_KEY, clean);
  return clean;
}
