import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";
import {
  cleanConfigSettings,
  CONFIG_FIELDS,
  mergeEffectiveEnv,
  validateConfigEntry,
  type ConfigFieldKey,
  type ConfigSettings,
  type ConfigSource,
  type ConfigValidationOptions,
  type SecretKey,
} from "@ys/core";
import { getJson, putJson, type AssetStore } from "@ys/storage";

import { allowedExecPathMap, detectExecCandidates } from "./exec-candidates.ts";
import { loadLocalSecretsSync, syncSecretRedaction } from "./secrets.ts";

export const CONFIG_KEY = "settings/config.json";

/** Sunucu ortam değişkenlerinden doğrulama sınırlarını okur (`rootDir` verilirse aday yolları da ekler). */
export function configValidationFromEnv(
  env: Readonly<Record<string, string | undefined>> = process.env,
  rootDir?: string,
): ConfigValidationOptions {
  return {
    allowRemoteUrls: env.YS_ALLOW_REMOTE_URLS === "1",
    allowExecPaths: env.YS_ALLOW_EXEC_PATHS === "1",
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
  const saved: ConfigSettings = { values: next };
  await putJson(store, CONFIG_KEY, saved);
  return saved;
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
  secrets?: Partial<Record<SecretKey, string>>;
  validation?: ConfigValidationOptions;
}

export interface ResolvedEffectiveEnv {
  env: Record<string, string | undefined>;
  sources: Record<string, ConfigSource>;
  config: ConfigSettings;
  dotenv: Record<string, string>;
}

function finishResolve(
  config: ConfigSettings,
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
  });
  merged.env.YS_COMFY_WORKFLOWS_DIR ??= join(rootDir, ".data", "comfy-workflows");
  syncSecretRedaction(merged.env, resolvedSecrets);
  return { ...merged, config, dotenv: resolvedDotenv };
}

/** `AssetStore` üzerinden tüm katmanları birleştirerek etkin çalışma ortamını çözer. */
export async function resolveEffectiveEnv(input: ResolveEffectiveEnvInput): Promise<ResolvedEffectiveEnv> {
  const effectiveValidation = input.validation ?? configValidationFromEnv(input.baseEnv, input.rootDir);
  const config = await loadConfigSettings(input.store, effectiveValidation);
  return finishResolve(config, input);
}

/** Yerel dosya sisteminden senkron olarak etkin çalışma ortamını çözer. */
export function resolveEffectiveEnvSync(input: Omit<ResolveEffectiveEnvInput, "store">): ResolvedEffectiveEnv {
  const effectiveValidation = input.validation ?? configValidationFromEnv(input.baseEnv, input.rootDir);
  const config = loadLocalConfigSync(input.rootDir, effectiveValidation);
  return finishResolve(config, input);
}
