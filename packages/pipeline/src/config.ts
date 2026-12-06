import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";
import {
  cleanAcpSettings,
  cleanConfigSettings,
  cleanConfigSettingsWithWarnings,
  cleanModelSettings,
  CONFIG_FIELDS,
  getRuntimeEnvMeta,
  mergeEffectiveEnv,
  OPENAI_INSTANCE_ID_RE,
  parseAllowedRemoteHosts,
  readOpenAiProvidersFromEnv,
  validateConfigEntry,
  validateOpenAiProviders,
  type ConfigFieldKey,
  type ConfigSettings,
  type ConfigSource,
  type ConfigValidationOptions,
  type OpenAiProviderConfig,
  type OpenAiProviderWarning,
} from "@ys/core";
import { getJson, putJson, type AssetStore } from "@ys/storage";

import { allowedExecPathMap, detectExecCandidates } from "./exec-candidates.ts";
import { deleteOpenAiInstanceSecret, loadLocalSecretsSync, syncSecretRedaction } from "./secrets.ts";

export const CONFIG_KEY = "settings/config.json";

/** Sunucu ortam değişkenlerinden doğrulama sınırlarını okur (`rootDir` verilirse aday yolları da ekler). */
export function configValidationFromEnv(
  env: Readonly<Record<string, string | undefined>> = process.env,
  rootDir?: string,
  dotenvLoadedKeys?: ReadonlySet<string>,
): ConfigValidationOptions {
  const rawAllowedHosts = dotenvLoadedKeys?.has("YS_ALLOWED_REMOTE_HOSTS") ? undefined : env.YS_ALLOWED_REMOTE_HOSTS;
  const allowedRemoteHosts = parseAllowedRemoteHosts(rawAllowedHosts);
  return {
    allowRemoteUrls: env.YS_ALLOW_REMOTE_URLS === "1",
    allowExecPaths: env.YS_ALLOW_EXEC_PATHS === "1",
    ...(allowedRemoteHosts.length > 0 ? { allowedRemoteHosts } : {}),
    ...(rootDir ? { allowedExecPaths: allowedExecPathMap(detectExecCandidates({ rootDir, env })) } : {}),
  };
}

/** `.env` dosyasını Node `parseEnv` ile okur; dosya yoksa veya okunamazsa boş nesne döner. */
export function readDotenvFile(envFilePath: string): Record<string, string> {
  if (!existsSync(envFilePath)) return {};
  try {
    return parseEnv(readFileSync(envFilePath, "utf8")) as Record<string, string>;
  } catch {
    return {};
  }
}

/**
 * `.env` dosyasını `targetEnv` içine yalnızca henüz tanımlanmamış anahtarlar için yükler
 * (`process.loadEnvFile` davranışı) ve `.env`'den yüklenen anahtar kümesini döndürür.
 */
export function loadDotenvInto(
  envFilePath: string,
  targetEnv: Record<string, string | undefined> = process.env,
): { dotenv: Record<string, string>; loadedKeys: Set<string> } {
  const dotenv = readDotenvFile(envFilePath);
  const loadedKeys = new Set<string>();
  for (const [key, value] of Object.entries(dotenv)) {
    if (targetEnv[key] === undefined) {
      targetEnv[key] = value;
      loadedKeys.add(key);
    }
  }
  return { dotenv, loadedKeys };
}

/** `settings/config.json` dosyasını depodan okur ve güvenlik kurallarına göre süzer. */
export async function loadConfigSettings(store: AssetStore, options?: ConfigValidationOptions): Promise<ConfigSettings> {
  return cleanConfigSettings(await getJson(store, CONFIG_KEY), options);
}

/** Tüm `ConfigSettings` nesnesini doğrulayıp `settings/config.json` olarak kaydeder. */
export async function saveConfigSettings(
  store: AssetStore,
  raw: unknown,
  options?: ConfigValidationOptions,
): Promise<ConfigSettings> {
  const clean = cleanConfigSettings(raw, options);
  await putJson(store, CONFIG_KEY, clean);
  return clean;
}

/**
 * Yapılandırma alanlarını kısmi günceller. Değeri `null` olan anahtarlar silinir
 * (böylece `.env` veya kod varsayılanına geri döner).
 */
export async function patchConfigSettings(
  store: AssetStore,
  patch: Record<string, string | null>,
  options: ConfigValidationOptions = {},
): Promise<ConfigSettings> {
  const current = await loadConfigSettings(store, { ...options, allowExecPaths: true, allowRemoteUrls: true });
  const next: Partial<Record<ConfigFieldKey, string>> = { ...current.values };
  for (const [key, rawValue] of Object.entries(patch)) {
    if (rawValue === null) {
      if (!Object.hasOwn(CONFIG_FIELDS, key)) validateConfigEntry(key, "", options);
      delete next[key as ConfigFieldKey];
      continue;
    }
    const validated = validateConfigEntry(key, rawValue, options);
    if (validated === "" && CONFIG_FIELDS[key as ConfigFieldKey].kind !== "toggle") {
      delete next[key as ConfigFieldKey];
      continue;
    }
    next[key as ConfigFieldKey] = validated;
  }
  const saved: ConfigSettings = {
    values: next,
    ...(current.openaiProviders !== undefined ? { openaiProviders: current.openaiProviders } : {}),
  };
  await putJson(store, CONFIG_KEY, saved);
  return saved;
}

function collectRawProviderIds(rawList: unknown): string[] {
  if (!Array.isArray(rawList)) return [];
  const ids: string[] = [];
  for (const item of rawList) {
    const rawId = item && typeof item === "object" ? (item as { id?: unknown }).id : undefined;
    if (typeof rawId === "string" && OPENAI_INSTANCE_ID_RE.test(rawId.trim())) {
      ids.push(rawId.trim());
    }
  }
  return ids;
}

/**
 * Panelden gönderilen OpenAI uyumlu sağlayıcı listesini katı doğrular, kaydeder,
 * yalnızca panelin açıkça sildiği örneklerin (terminal `YS_OPENAI_PROVIDERS` içinde tanımlı olmayanların)
 * gizli anahtarlarını temizler ve geçersiz ajan model seçimlerini günceller.
 */
export async function saveOpenAiProviders(
  store: AssetStore,
  rootDir: string,
  rawProviders: unknown,
  options: ConfigValidationOptions = {},
  allowedAcp: readonly string[] = [],
  shellEnv: Readonly<Record<string, string | undefined>> = process.env,
  dotenvLoadedKeys?: ReadonlySet<string>,
): Promise<OpenAiProviderConfig[]> {
  const validated = validateOpenAiProviders(rawProviders, options);
  const rawCurrent = await getJson<{ values?: unknown; openaiProviders?: unknown }>(store, CONFIG_KEY);
  const current = cleanConfigSettings(rawCurrent, { ...options, allowExecPaths: true, allowRemoteUrls: true });
  const saved: ConfigSettings = {
    values: current.values,
    openaiProviders: validated,
  };
  await putJson(store, CONFIG_KEY, saved);

  const meta = getRuntimeEnvMeta();
  const effectiveDotenvKeys = dotenvLoadedKeys ?? meta?.dotenvLoadedKeys;
  const shellOnlyOpenAi =
    !(shellEnv === process.env && effectiveDotenvKeys?.has("YS_OPENAI_PROVIDERS"))
      ? readOpenAiProvidersFromEnv(shellEnv, { allowRemoteUrls: true })
      : [];
  const terminalIds = new Set(shellOnlyOpenAi.map((p) => p.id));
  const newPanelIds = new Set(validated.map((p) => p.id));
  for (const oldId of collectRawProviderIds(rawCurrent?.openaiProviders)) {
    if (!newPanelIds.has(oldId) && !terminalIds.has(oldId)) {
      deleteOpenAiInstanceSecret(rootDir, oldId);
    }
  }

  const rawModels = await getJson(store, "settings/models.json");
  if (rawModels) {
    const acp = cleanAcpSettings(await getJson(store, "settings/acp.json"), allowedAcp);
    const { providers } = await resolveEffectiveOpenAiProviders({ store, rootDir, baseEnv: shellEnv, validation: options });
    await putJson(store, "settings/models.json", cleanModelSettings(rawModels, acp.backends, providers));
  }
  return validated;
}

function readRawLocalConfigSync(rootDir: string): unknown {
  const file = join(rootDir, ".data", "assets", "settings", "config.json");
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, "utf8")) as unknown;
  } catch {
    return null;
  }
}

/** Yerel dosya sistemi deposundan senkron `config.json` okur (Studio/Worker senkron başlatması için). */
export function loadLocalConfigSync(rootDir: string, options?: ConfigValidationOptions): ConfigSettings {
  return cleanConfigSettings(readRawLocalConfigSync(rootDir), options);
}

export interface ResolveEffectiveEnvInput {
  store: AssetStore;
  rootDir: string;
  baseEnv?: Readonly<Record<string, string | undefined>>;
  dotenv?: Readonly<Record<string, string | undefined>>;
  dotenvLoadedKeys?: ReadonlySet<string>;
  secrets?: Readonly<Record<string, string | undefined>>;
  validation?: ConfigValidationOptions;
}

export interface ResolvedEffectiveEnv {
  env: Record<string, string | undefined>;
  sources: Record<string, ConfigSource>;
  config: ConfigSettings;
  dotenv: Record<string, string>;
  openaiProviders: OpenAiProviderConfig[];
  openaiProviderWarnings: OpenAiProviderWarning[];
}

function resolveFromRawConfig(
  rawConfig: unknown,
  validation: ConfigValidationOptions,
  { rootDir, baseEnv = process.env, dotenv, dotenvLoadedKeys = new Set<string>(), secrets }: Omit<ResolveEffectiveEnvInput, "store" | "validation">,
): ResolvedEffectiveEnv {
  const { config, openaiProviderWarnings: panelWarnings } = cleanConfigSettingsWithWarnings(rawConfig, validation);
  const resolvedDotenv = dotenv ? ({ ...dotenv } as Record<string, string>) : readDotenvFile(join(rootDir, ".env"));
  const resolvedSecrets = secrets ?? loadLocalSecretsSync(rootDir);
  const merged = mergeEffectiveEnv({
    baseEnv,
    dotenv: resolvedDotenv,
    dotenvLoadedKeys,
    configValues: config.values,
    secrets: resolvedSecrets,
    openaiProviders: config.openaiProviders,
    validation,
  });
  merged.env.YS_COMFY_WORKFLOWS_DIR ??= join(rootDir, ".data", "comfy-workflows");
  const openaiProviderWarnings =
    merged.sources.YS_OPENAI_PROVIDERS === "panel" ? panelWarnings : merged.openaiProviderWarnings;
  // Doğrulamadan düşen örneklerin secrets.json anahtarları sessizce silinmez; sadece redaksiyona eklenir.
  syncSecretRedaction(merged.env, resolvedSecrets);
  return {
    ...merged,
    config,
    dotenv: resolvedDotenv,
    openaiProviders: merged.openaiProviders,
    openaiProviderWarnings,
  };
}

/** `AssetStore` üzerinden tüm katmanları birleştirerek etkin çalışma ortamını çözer. */
export async function resolveEffectiveEnv(input: ResolveEffectiveEnvInput): Promise<ResolvedEffectiveEnv> {
  const effectiveValidation =
    input.validation ?? configValidationFromEnv(input.baseEnv, input.rootDir, input.dotenvLoadedKeys);
  const rawConfig = await getJson(input.store, CONFIG_KEY);
  return resolveFromRawConfig(rawConfig, effectiveValidation, input);
}

/** Yerel dosya sisteminden senkron olarak etkin çalışma ortamını çözer. */
export function resolveEffectiveEnvSync(input: Omit<ResolveEffectiveEnvInput, "store">): ResolvedEffectiveEnv {
  const effectiveValidation =
    input.validation ?? configValidationFromEnv(input.baseEnv, input.rootDir, input.dotenvLoadedKeys);
  const rawConfig = readRawLocalConfigSync(input.rootDir);
  return resolveFromRawConfig(rawConfig, effectiveValidation, input);
}

export interface ResolveOpenAiProvidersInput {
  store: AssetStore;
  rootDir?: string;
  baseEnv?: Readonly<Record<string, string | undefined>>;
  dotenv?: Readonly<Record<string, string | undefined>>;
  dotenvLoadedKeys?: ReadonlySet<string>;
  validation?: ConfigValidationOptions;
}

/**
 * Tüm çalışma zamanları ve `settings.ts` için tek OpenAI uyumlu sağlayıcı çözümleyicisi:
 * terminal (shell) > panel > .env > varsayılan önceliğini ve aynı HTTPS/allowlist URL kurallarını uygular.
 */
export async function resolveEffectiveOpenAiProviders(
  input: ResolveOpenAiProvidersInput,
): Promise<{
  providers: OpenAiProviderConfig[];
  warnings: OpenAiProviderWarning[];
  source: ConfigSource;
}> {
  const meta = getRuntimeEnvMeta();
  const rootDir = input.rootDir ?? meta?.rootDir;
  const baseEnv = input.baseEnv ?? process.env;
  const dotenvLoadedKeys = input.dotenvLoadedKeys ?? meta?.dotenvLoadedKeys ?? new Set<string>();
  const dotenv = input.dotenv ?? meta?.dotenv ?? (rootDir ? readDotenvFile(join(rootDir, ".env")) : {});
  const validation = input.validation ?? configValidationFromEnv(baseEnv, rootDir, dotenvLoadedKeys);
  const rawConfig = await getJson(input.store, CONFIG_KEY);
  const { config, openaiProviderWarnings: panelWarnings } = cleanConfigSettingsWithWarnings(rawConfig, validation);
  const merged = mergeEffectiveEnv({
    baseEnv,
    dotenv,
    dotenvLoadedKeys,
    configValues: config.values,
    secrets: {},
    openaiProviders: config.openaiProviders,
    validation,
  });
  const source = merged.sources.YS_OPENAI_PROVIDERS!;
  return {
    providers: merged.openaiProviders,
    warnings: source === "panel" ? panelWarnings : merged.openaiProviderWarnings,
    source,
  };
}
