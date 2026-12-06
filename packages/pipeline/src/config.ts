import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";
import {
  cleanAcpSettings,
  cleanConfigSettings,
  cleanModelSettings,
  CONFIG_FIELDS,
  mergeEffectiveEnv,
  parseAllowedRemoteHosts,
  readOpenAiProvidersFromEnv,
  validateConfigEntry,
  validateOpenAiProviders,
  type ConfigFieldKey,
  type ConfigSettings,
  type ConfigSource,
  type ConfigValidationOptions,
  type OpenAiProviderConfig,
} from "@ys/core";
import { getJson, putJson, type AssetStore } from "@ys/storage";

import { allowedExecPathMap, detectExecCandidates } from "./exec-candidates.ts";
import { loadLocalSecretsSync, pruneOpenAiInstanceSecrets, syncSecretRedaction } from "./secrets.ts";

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

/**
 * Panelden gönderilen OpenAI uyumlu sağlayıcı listesini katı doğrular, kaydeder,
 * silinen örneklerin yerel gizli anahtarlarını ve geçersiz ajan model seçimlerini temizler.
 */
export async function saveOpenAiProviders(
  store: AssetStore,
  rootDir: string,
  rawProviders: unknown,
  options: ConfigValidationOptions = {},
  allowedAcp: readonly string[] = [],
): Promise<OpenAiProviderConfig[]> {
  const validated = validateOpenAiProviders(rawProviders, options);
  const current = await loadConfigSettings(store, { ...options, allowExecPaths: true, allowRemoteUrls: true });
  const saved: ConfigSettings = {
    values: current.values,
    openaiProviders: validated,
  };
  await putJson(store, CONFIG_KEY, saved);
  pruneOpenAiInstanceSecrets(rootDir, validated.map((p) => p.id));

  const rawModels = await getJson(store, "settings/models.json");
  if (rawModels) {
    const acp = cleanAcpSettings(await getJson(store, "settings/acp.json"), allowedAcp);
    await putJson(store, "settings/models.json", cleanModelSettings(rawModels, acp.backends, validated));
  }
  return validated;
}

/** Yerel dosya sistemi deposundan senkron `config.json` okur (Studio/Worker senkron başlatması için). */
export function loadLocalConfigSync(rootDir: string, options?: ConfigValidationOptions): ConfigSettings {
  const file = join(rootDir, ".data", "assets", "settings", "config.json");
  if (!existsSync(file)) return { values: {} };
  try {
    return cleanConfigSettings(JSON.parse(readFileSync(file, "utf8")) as unknown, options);
  } catch {
    return { values: {} };
  }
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
}

function finishResolve(
  config: ConfigSettings,
  validation: ConfigValidationOptions,
  { rootDir, baseEnv = process.env, dotenv, dotenvLoadedKeys = new Set<string>(), secrets }: Omit<ResolveEffectiveEnvInput, "store" | "validation">,
): ResolvedEffectiveEnv {
  const resolvedDotenv = dotenv ? ({ ...dotenv } as Record<string, string>) : readDotenvFile(join(rootDir, ".env"));
  const resolvedSecrets = secrets ?? loadLocalSecretsSync(rootDir);
  const merged = mergeEffectiveEnv({
    baseEnv,
    dotenv: resolvedDotenv,
    dotenvLoadedKeys,
    configValues: config.values,
    secrets: resolvedSecrets,
    openaiProviders: config.openaiProviders,
  });
  merged.env.YS_COMFY_WORKFLOWS_DIR ??= join(rootDir, ".data", "comfy-workflows");
  const source = merged.sources.YS_OPENAI_PROVIDERS;
  const openaiProviders =
    source === "shell" || source === "dotenv"
      ? readOpenAiProvidersFromEnv(merged.env, validation)
      : (config.openaiProviders ?? []);
  syncSecretRedaction(merged.env, resolvedSecrets);
  return { ...merged, config, dotenv: resolvedDotenv, openaiProviders };
}

/** `AssetStore` üzerinden tüm katmanları birleştirerek etkin çalışma ortamını çözer. */
export async function resolveEffectiveEnv(input: ResolveEffectiveEnvInput): Promise<ResolvedEffectiveEnv> {
  const effectiveValidation =
    input.validation ?? configValidationFromEnv(input.baseEnv, input.rootDir, input.dotenvLoadedKeys);
  const config = await loadConfigSettings(input.store, effectiveValidation);
  return finishResolve(config, effectiveValidation, input);
}

/** Yerel dosya sisteminden senkron olarak etkin çalışma ortamını çözer. */
export function resolveEffectiveEnvSync(input: Omit<ResolveEffectiveEnvInput, "store">): ResolvedEffectiveEnv {
  const effectiveValidation =
    input.validation ?? configValidationFromEnv(input.baseEnv, input.rootDir, input.dotenvLoadedKeys);
  const config = loadLocalConfigSync(input.rootDir, effectiveValidation);
  return finishResolve(config, effectiveValidation, input);
}
