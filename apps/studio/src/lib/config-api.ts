import "server-only";
import {
  BOOTSTRAP_KEYS,
  CONFIG_FIELDS,
  CONFIG_KEYS,
  EXEC_PATH_KEYS,
  formatText,
  LocalizedError,
  msg,
  OPENAI_INSTANCE_ID_RE,
  openaiSecretKey,
  parseAllowedRemoteHosts,
  readOpenAiProvidersFromEnv,
  SECRET_KEYS,
  validateConfigEntry,
  validateOpenAiBaseUrl,
  validateOpenAiProviders,
  type ConfigFieldKey,
  type ExecPathKey,
  type ModelSettings,
  type OpenAiProviderConfig,
  type SecretKey,
} from "@ys/core";
import { probeOpenAiModels } from "@ys/media-gateway";
import {
  allowedAcpCommands,
  allowedExecPathMap,
  configValidationFromEnv,
  detectExecCandidates,
  listComfyWorkflowSlots,
  loadModelSettings,
  patchConfigSettings,
  patchLocalSecrets,
  saveOpenAiProviders,
  validateSecretPatch,
} from "@ys/pipeline/light";
import type {
  BootstrapStatus,
  ConfigUpdateBody,
  OpenAiProviderView,
  SecretStatus,
  StudioConfigSnapshot,
} from "./config-types";
import type { Locale } from "./i18n";
import { catalog, reloadCatalog, ROOT, store, studioConfigState } from "./server";

export type { BootstrapStatus, ConfigUpdateBody, OpenAiProviderView, SecretStatus, StudioConfigSnapshot };

/** Bootstrap alanlarından kimlik/parola içerebilenlerin ya da ham liste değerlerinin tamamını gizler. */
const REDACTED_BOOTSTRAP = new Set<string>([
  "DATABASE_URL",
  "REDIS_URL",
  "S3_ENDPOINT",
  "S3_ACCESS_KEY_ID",
  "S3_SECRET_ACCESS_KEY",
  "YS_ACP_COMMANDS",
]);

/** Stüdyo yapılandırma merkezinin tam anlık görüntüsünü oluşturur (API anahtarları asla dönmez). */
export function getStudioConfigSnapshot(locale: Locale): StudioConfigSnapshot {
  const { config, sources, effectiveEnv, openaiProviders, openaiProviderWarnings } = studioConfigState();
  const { providers, skipped } = catalog();
  const execCandidates = detectExecCandidates({ rootDir: ROOT, env: effectiveEnv });

  const effectiveValues: Partial<Record<ConfigFieldKey, string>> = {};
  for (const key of CONFIG_KEYS) {
    const val = effectiveEnv[key];
    if (val !== undefined) effectiveValues[key] = val;
    else if (CONFIG_FIELDS[key].kind !== "url" && "defaultValue" in CONFIG_FIELDS[key]) {
      effectiveValues[key] = (CONFIG_FIELDS[key] as { defaultValue: string }).defaultValue;
    }
  }

  const secrets = Object.fromEntries(
    SECRET_KEYS.map((key) => [
      key,
      {
        configured: Boolean(effectiveEnv[key]?.trim()),
        source: sources[key]!,
      },
    ]),
  ) as Record<SecretKey, SecretStatus>;

  const bootstrap: BootstrapStatus[] = BOOTSTRAP_KEYS.map((key) => {
    const val = effectiveEnv[key]?.trim();
    return {
      key,
      configured: Boolean(val),
      ...(val && !REDACTED_BOOTSTRAP.has(key) ? { value: val } : {}),
    };
  });

  return {
    values: config.values,
    effectiveValues,
    sources,
    secrets,
    bootstrap,
    flags: {
      allowSecrets: effectiveEnv.YS_STUDIO_ALLOW_SECRETS !== "0",
      allowExecPaths: effectiveEnv.YS_ALLOW_EXEC_PATHS === "1",
      allowRemoteUrls: effectiveEnv.YS_ALLOW_REMOTE_URLS === "1",
      studioHostsConfigured: Boolean(process.env.YS_STUDIO_HOSTS?.trim()),
      platform: process.platform,
    },
    execCandidates,
    allowedAcpCommands: allowedAcpCommands(),
    comfyWorkflows: listComfyWorkflowSlots(ROOT, effectiveEnv.YS_COMFY_WORKFLOWS_DIR),
    catalog: {
      providers: providers.map((p) => ({
        id: p.id,
        local: p.local,
        billing: p.billing ?? (p.local ? "free" : "paid"),
        capabilities: p.capabilities,
      })),
      skipped: skipped.map((m) => formatText(locale, m)),
    },
    openaiProviders: {
      items: openaiProviders.map((p): OpenAiProviderView => {
        const keyName = openaiSecretKey(p.id);
        return {
          ...p,
          secretConfigured: Boolean(effectiveEnv[keyName]?.trim()),
          secretSource: sources[keyName] ?? "none",
        };
      }),
      source: sources.YS_OPENAI_PROVIDERS ?? "none",
      warnings: openaiProviderWarnings.map((w) => formatText(locale, w.reason)),
      allowedRemoteHosts: parseAllowedRemoteHosts(effectiveEnv.YS_ALLOWED_REMOTE_HOSTS),
    },
  };
}

/** Panelden gelen ayar, tespitli ikili seçimi ve anahtar güncellemelerini uygulayıp kataloğu yeniler. */
export async function applyStudioConfigUpdate(body: ConfigUpdateBody, locale: Locale): Promise<StudioConfigSnapshot> {
  const { effectiveEnv } = studioConfigState();
  const candidates = detectExecCandidates({ rootDir: ROOT, env: effectiveEnv });
  const validation = {
    ...configValidationFromEnv(effectiveEnv, ROOT),
    allowedExecPaths: allowedExecPathMap(candidates),
  };

  const mergedPatch: Record<string, string | null> = {};
  if (body.values && typeof body.values === "object" && !Array.isArray(body.values)) {
    for (const [k, v] of Object.entries(body.values)) {
      if (v === null || typeof v === "string") mergedPatch[k] = v;
      else throw new LocalizedError(msg("api.config.invalidValue", { key: k }));
    }
  }

  if (body.execCandidateIds && typeof body.execCandidateIds === "object" && !Array.isArray(body.execCandidateIds)) {
    for (const [key, candId] of Object.entries(body.execCandidateIds)) {
      if (!EXEC_PATH_KEYS.includes(key as ExecPathKey)) {
        throw new LocalizedError(msg("api.config.unknownKey", { key }));
      }
      if (candId === null) {
        mergedPatch[key] = null;
        continue;
      }
      if (typeof candId !== "string") throw new LocalizedError(msg("api.config.invalidValue", { key }));
      const match = candidates[key as ExecPathKey].find((c) => c.id === candId);
      if (!match) throw new LocalizedError(msg("api.config.execPathLocked", { key }));
      mergedPatch[key] = match.path;
    }
  }

  // Önce tüm alanları ve gizli anahtarları doğrula: tek bir geçersiz alan varsa hiçbir şey diske yazılmaz.
  for (const [key, rawValue] of Object.entries(mergedPatch)) {
    if (rawValue === null) {
      if (!Object.hasOwn(CONFIG_FIELDS, key)) validateConfigEntry(key, "", validation);
    } else {
      validateConfigEntry(key, rawValue, validation);
    }
  }

  let secretUpdates: Record<string, string | null> | undefined;
  if (body.secrets && typeof body.secrets === "object" && !Array.isArray(body.secrets)) {
    const cleanSecrets: Record<string, string | null> = {};
    for (const [k, v] of Object.entries(body.secrets)) {
      if (v === null || typeof v === "string") cleanSecrets[k] = v;
      else throw new LocalizedError(msg("api.config.invalidValue", { key: k }));
    }
    if (Object.keys(cleanSecrets).length > 0) {
      validateSecretPatch(cleanSecrets, effectiveEnv.YS_STUDIO_ALLOW_SECRETS !== "0");
      secretUpdates = cleanSecrets;
    }
  }

  if (secretUpdates) {
    patchLocalSecrets(ROOT, secretUpdates, effectiveEnv.YS_STUDIO_ALLOW_SECRETS !== "0");
  }

  if (Object.keys(mergedPatch).length > 0) {
    await patchConfigSettings(store(), mergedPatch, validation);
  }

  await reloadCatalog();
  return getStudioConfigSnapshot(locale);
}

export interface OpenAiProvidersUpdateBody {
  providers?: unknown;
  secrets?: Record<string, unknown>;
  /** Eski OMNIROUTE_KEY değerini bu örneğin anahtarına sunucuda kopyalar (anahtar tarayıcıya gitmez). */
  migrateLegacyKeyTo?: unknown;
}

/** Panelden OpenAI uyumlu sağlayıcı listesini ve/veya dinamik anahtarları atomik olarak günceller. */
export async function updateStudioOpenAiProviders(
  body: OpenAiProvidersUpdateBody,
  locale: Locale,
): Promise<{ config: StudioConfigSnapshot; models: ModelSettings }> {
  const { sources, effectiveEnv, openaiProviders } = studioConfigState();
  const allowSecrets = effectiveEnv.YS_STUDIO_ALLOW_SECRETS !== "0";
  const validation = configValidationFromEnv(effectiveEnv, ROOT);

  let validatedProviders: OpenAiProviderConfig[] | undefined;
  if (body.providers !== undefined) {
    if (sources.YS_OPENAI_PROVIDERS === "shell") {
      throw new LocalizedError(msg("api.config.openaiShellLocked"));
    }
    validatedProviders = validateOpenAiProviders(body.providers, validation);
  }

  let cleanSecrets: Record<string, string | null> | undefined;
  const knownIds = new Set<string>([
    ...(validatedProviders ?? openaiProviders).map((p) => p.id),
    ...readOpenAiProvidersFromEnv(process.env, { allowRemoteUrls: true }).map((p) => p.id),
  ]);
  if (body.secrets && typeof body.secrets === "object" && !Array.isArray(body.secrets)) {
    const parsedSecrets: Record<string, string | null> = {};
    for (const [k, v] of Object.entries(body.secrets)) {
      if (v === null || typeof v === "string") parsedSecrets[k] = v;
      else throw new LocalizedError(msg("api.config.invalidValue", { key: k }));
    }
    if (Object.keys(parsedSecrets).length > 0) {
      validateSecretPatch(parsedSecrets, allowSecrets, knownIds);
      cleanSecrets = parsedSecrets;
    }
  }

  const legacyTarget = typeof body.migrateLegacyKeyTo === "string" ? body.migrateLegacyKeyTo.trim() : "";
  const legacyKey = effectiveEnv.OMNIROUTE_KEY?.trim();
  if (legacyTarget && legacyKey && (validatedProviders ?? []).some((p) => p.id === legacyTarget)) {
    const targetKey = openaiSecretKey(legacyTarget);
    const patch: Record<string, string | null> = { ...(cleanSecrets ?? {}) };
    if (!patch[targetKey]) patch[targetKey] = legacyKey;
    patch.OMNIROUTE_KEY = null;
    cleanSecrets = validateSecretPatch(patch, allowSecrets, knownIds) as Record<string, string | null>;
  }

  if (validatedProviders !== undefined) {
    await saveOpenAiProviders(store(), ROOT, validatedProviders, validation, allowedAcpCommands());
  }
  if (cleanSecrets) {
    patchLocalSecrets(ROOT, cleanSecrets, allowSecrets, knownIds);
  }

  await reloadCatalog();
  return {
    config: getStudioConfigSnapshot(locale),
    models: await loadModelSettings(store()),
  };
}

export interface OpenAiProbeBody {
  instanceId?: unknown;
  draft?: { id?: unknown; baseUrl?: unknown; apiKey?: unknown };
  /** Testlerde sahte `fetch` enjekte etmek için (üretim rotasından dışarıdan kabul edilmez). */
  fetchFn?: typeof fetch;
}

const noEnvKeyFallback = (): string | undefined => undefined;

function canonicalOpenAiBaseUrl(raw: string): string {
  const parsed = new URL(raw.trim());
  return `${parsed.origin}${parsed.pathname.replace(/\/+$/, "")}`;
}

/** Kayıtlı bir OpenAI uyumlu örneği veya gönderilen taslağı güvenli `GET /v1/models` ile yoklar (yalnızca model listesi döner). */
export async function probeStudioOpenAiModels(body: OpenAiProbeBody): Promise<string[]> {
  const { effectiveEnv, openaiProviders } = studioConfigState();
  const validation = configValidationFromEnv(effectiveEnv, ROOT);
  const netOpts = { ...validation, fetchFn: body.fetchFn };

  if (typeof body.instanceId === "string" && !body.draft) {
    const instance = openaiProviders.find((p) => p.id === body.instanceId);
    if (!instance) {
      throw new LocalizedError(msg("api.config.openaiUnknownInstance", { id: body.instanceId }));
    }
    const apiKey = effectiveEnv[openaiSecretKey(instance.id)];
    return probeOpenAiModels(instance, apiKey ? { ...netOpts, apiKey } : { ...netOpts, getApiKey: noEnvKeyFallback });
  }

  if (body.draft && typeof body.draft === "object" && !Array.isArray(body.draft)) {
    if (typeof body.draft.baseUrl !== "string") {
      throw new LocalizedError(msg("api.config.openaiInvalidUrl", { host: "(empty)" }));
    }
    const rawId = typeof body.draft.id === "string" && OPENAI_INSTANCE_ID_RE.test(body.draft.id.trim())
      ? body.draft.id.trim()
      : "probe-draft";
    const draftKey = typeof body.draft.apiKey === "string" && body.draft.apiKey.trim()
      ? body.draft.apiKey.trim()
      : undefined;
    const saved = rawId !== "probe-draft" ? openaiProviders.find((p) => p.id === rawId) : undefined;
    const draftCheck = validateOpenAiBaseUrl(body.draft.baseUrl, validation);
    const sameSavedBaseUrl = Boolean(
      saved && draftCheck.ok && canonicalOpenAiBaseUrl(saved.baseUrl) === draftCheck.value,
    );
    const savedKey = sameSavedBaseUrl ? effectiveEnv[openaiSecretKey(rawId)] : undefined;
    const apiKey = draftKey ?? savedKey;
    return probeOpenAiModels(
      { id: rawId, baseUrl: body.draft.baseUrl },
      apiKey ? { ...netOpts, apiKey } : { ...netOpts, getApiKey: noEnvKeyFallback },
    );
  }

  throw new LocalizedError(msg("api.badJson"));
}
