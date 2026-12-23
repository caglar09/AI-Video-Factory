import {
  AGENT_ROLES,
  resolveBareChatModel,
  tierModel,
  cleanAcpSettings,
  cleanModelSettings,
  cleanRouting,
  LocalizedError,
  msg,
  type Capability,
  llmFallbacks,
  llmFallbackAllowed,
  MODEL_TASKS,
  missingLlmTasks,
  MISSING_MODEL_PREFIX,
  routedModels,
  taskById,
  type ModelTask,
  type AgentRole,
  type AcpBackend,
  type AcpSettings,
  type ModelSettings,
  type OpenAiProviderConfig,
  type RoutingSettings,
} from "@ys/core";
import { routingFromSettings, type ProviderAdapter, type RouteChoice } from "@ys/media-gateway";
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

/** Görev yönlendirmesi; dosya yoksa boş: her görev otomatik. Bozuk kayıtlar tek tek atılır. */
export async function loadRoutingSettings(store: AssetStore, options?: AgentSettingsResolveOptions): Promise<RoutingSettings> {
  const [{ backends }, { providers }] = await Promise.all([
    loadAcpSettings(store),
    resolveEffectiveOpenAiProviders({ store, ...options }),
  ]);
  return cleanRouting(await readRouting(store), { acp: backends, openaiProviders: providers });
}

/**
 * Yönlendirme kaydının kendisi (yalnız yapıca süzülür): o an bağlı olmayan servis de listede kalır. Görev modelleri
 * ekranı bunu okur; çalışma `loadRoutingSettings` ile bağlı olmayanları atlar.
 */
export async function loadSavedRouting(store: AssetStore): Promise<RoutingSettings> {
  return cleanRouting(await readRouting(store));
}

/**
 * Kayıtlı yönlendirme dosyası; yoksa null. Okunamıyorsa (bozuk JSON, yanlış biçim) açık hata: elle yazılmış sıra
 * bilinmeden hiçbir servis denenmez (plan §7.10).
 */
async function readRouting(store: AssetStore): Promise<unknown> {
  let stored: unknown;
  try {
    stored = await getJson<unknown>(store, ROUTING_KEY);
  } catch {
    throw new LocalizedError(msg("err.routing.unreadable"));
  }
  const tasks = (stored as { tasks?: unknown } | null | undefined)?.tasks;
  if (stored !== null && (typeof tasks !== "object" || tasks === null)) throw new LocalizedError(msg("err.routing.unreadable"));
  return stored;
}

/**
 * Yalnız yapıca geçerli seçimler yazılır (bilinmeyen görev, bozuk ya da yinelenen model düşer). Bağlı olmayan servis
 * sıradan silinmez: servis yeniden bağlanınca sıra olduğu gibi geçerli olur (plan §7.10).
 */
export async function saveRoutingSettings(store: AssetStore, raw: unknown): Promise<RoutingSettings> {
  const clean = cleanRouting(raw);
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
  const rawRoleModels = await getJson(store, MODELS_KEY);
  const savedRoleModels = cleanModelSettings(rawRoleModels);
  const roleModels = cleanModelSettings(rawRoleModels, backends, providers);
  const stored = await readRouting(store);
  const routing = cleanRouting(stored, { acp: backends, openaiProviders: providers });
  const savedRouting = cleanRouting(stored);
  const paidOn = MODEL_TASKS.every((task) => {
    const route = savedRouting.tasks[task.id];
    return route?.models.length ? route.allowPaidFallback : task.kind !== "media" || route?.autoPaidFallback === true;
  });
  const models: Partial<Record<AgentRole, string>> = { ...routedModels(routing, roleModels) };
  // Görevin yazılı modellerinin hepsi silinmişse varsayılan modele düşülmez: o ajan çağrısı açık hata verir.
  for (const id of missingLlmTasks(stored, routing)) {
    // Liste yalnız LLM görevlerinden oluşur.
    for (const role of (taskById(id) as Extract<ModelTask, { kind: "llm" }>).roles) if (!Object.hasOwn(roleModels, role)) models[role] = `${MISSING_MODEL_PREFIX}${id}`;
  }
  const fallbacks = llmFallbacks(routing, providers);
  // Bağlantısı kopan ajan seçiminin yerine görevdeki ücretli model izinsiz geçmez.
  for (const task of MODEL_TASKS) {
    if (task.kind !== "llm") continue;
    const route = routing.tasks[task.id];
    if (route?.allowPaidFallback || (!savedRouting.tasks[task.id] && paidOn)) continue;
    for (const role of task.roles) {
      if (!savedRoleModels[role] || roleModels[role]) continue;
      // Yazılı sırası olmayan görev eskisi gibi seviye varsayılanıyla çalışır; yalnız o varsayılan ücretliyse (YS_MODEL_*) durur.
      if (!savedRouting.tasks[task.id] && llmFallbackAllowed(resolveBareChatModel(tierModel(AGENT_ROLES[role]), providers), providers)) continue;
      models[role] = route?.models.find((model) => llmFallbackAllowed(model, providers)) as ModelSettings[AgentRole] ?? `${MISSING_MODEL_PREFIX}${task.id}`;
      if (fallbacks[role]) fallbacks[role] = fallbacks[role].filter((model) => model !== models[role]);
    }
  }
  return {
    models: models as ModelSettings,
    roleModels,
    acp: backends,
    openaiProviders: providers,
    routing,
    fallbacks,
  };
}

/** Kullanıcının ajan başına açık model seçimi (Stüdyo → Modeller). Dosya yoksa ya da bozuksa boş. */
export async function loadModelSettings(
  store: AssetStore,
  options?: AgentSettingsResolveOptions,
): Promise<ModelSettings> {
  return (await loadAgentSettings(store, options)).roleModels;
}

/** Ajan başına seçim kaydının kendisi: bağlı olmayan servisin modeli de görünür (Görev modelleri ekranı). */
export async function loadSavedModelSettings(store: AssetStore): Promise<ModelSettings> {
  return cleanModelSettings(await getJson(store, MODELS_KEY));
}

/**
 * Yalnız geçerli seçimler yazılır; varsayılanla aynı olan seçim de saklanır (kullanıcı bilerek seçti).
 * `keepUnavailable`: biçimi geçerli her seçim saklanır (ekran bütün listeyi yazar; bağlı olmayanınki kaybolmasın).
 */
export async function saveModelSettings(
  store: AssetStore,
  raw: unknown,
  options?: AgentSettingsResolveOptions & { keepUnavailable?: boolean },
): Promise<ModelSettings> {
  const [{ backends }, { providers }] = await Promise.all([
    loadAcpSettings(store),
    resolveEffectiveOpenAiProviders({ store, ...options }),
  ]);
  const clean = options?.keepUnavailable ? cleanModelSettings(raw) : cleanModelSettings(raw, backends, providers);
  await putJson(store, MODELS_KEY, clean);
  return clean;
}

/**
 * `MediaGateway` için görev yönlendirmesi kancası: her çağrıda ayar dosyası okunur (Stüdyo'da değişiklik sonraki
 * üretimde geçerli olur, yeniden başlatma gerekmez). Ayar okunamazsa hata yukarı çıkar (otomatik seçime düşülmez).
 */
export function createMediaRouting(
  store: AssetStore,
  providers: readonly (Pick<ProviderAdapter, "id" | "billing" | "local"> & { price?: ProviderAdapter["price"] })[],
  options?: AgentSettingsResolveOptions,
): (capability: Capability) => Promise<RouteChoice | undefined> {
  return async (capability) => routingFromSettings(await loadRoutingSettings(store, options), providers)(capability);
}
