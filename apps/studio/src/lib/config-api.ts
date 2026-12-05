import "server-only";
import {
  BOOTSTRAP_KEYS,
  CONFIG_FIELDS,
  CONFIG_KEYS,
  EXEC_PATH_KEYS,
  formatText,
  LocalizedError,
  msg,
  SECRET_KEYS,
  type ConfigFieldKey,
  type ConfigSource,
  type ExecPathKey,
  type SecretKey,
} from "@ys/core";
import {
  allowedAcpCommands,
  allowedExecPathMap,
  configValidationFromEnv,
  detectExecCandidates,
  listComfyWorkflowSlots,
  patchConfigSettings,
  patchLocalSecrets,
  type ComfyWorkflowSlotStatus,
  type ExecCandidate,
} from "@ys/pipeline/light";
import type { Locale } from "./i18n";
import { catalog, reloadCatalog, ROOT, store, studioConfigState } from "./server";

/** Bootstrap alanlarından kimlik/parola içerebilenlerin değerini asla geri döndürmeyiz. */
const REDACTED_BOOTSTRAP = new Set<string>(["DATABASE_URL", "REDIS_URL", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"]);

export interface SecretStatus {
  configured: boolean;
  source: ConfigSource;
}

export interface BootstrapStatus {
  key: string;
  configured: boolean;
  value?: string;
}

export interface StudioConfigSnapshot {
  values: Partial<Record<ConfigFieldKey, string>>;
  effectiveValues: Partial<Record<ConfigFieldKey, string>>;
  sources: Record<string, ConfigSource>;
  secrets: Record<SecretKey, SecretStatus>;
  bootstrap: BootstrapStatus[];
  flags: {
    allowSecrets: boolean;
    allowExecPaths: boolean;
    allowRemoteUrls: boolean;
    studioHostsConfigured: boolean;
    platform: NodeJS.Platform;
  };
  execCandidates: Record<ExecPathKey, ExecCandidate[]>;
  allowedAcpCommands: string[];
  comfyWorkflows: ComfyWorkflowSlotStatus[];
  catalog: {
    providers: { id: string; local: boolean; billing: "free" | "subscription" | "paid"; capabilities: readonly string[] }[];
    skipped: string[];
  };
}

/** Stüdyo yapılandırma merkezinin tam anlık görüntüsünü oluşturur (API anahtarları asla dönmez). */
export function getStudioConfigSnapshot(locale: Locale): StudioConfigSnapshot {
  const { config, sources, effectiveEnv } = studioConfigState();
  const { providers, skipped } = catalog();
  const execCandidates = detectExecCandidates({ rootDir: ROOT, env: effectiveEnv });

  const effectiveValues: Partial<Record<ConfigFieldKey, string>> = {};
  for (const key of CONFIG_KEYS) {
    const val = effectiveEnv[key];
    if (val !== undefined) effectiveValues[key] = val;
    else if ("defaultValue" in CONFIG_FIELDS[key]) {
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
  };
}

export interface ConfigUpdateBody {
  values?: Record<string, string | null>;
  execCandidateIds?: Record<string, string | null>;
  secrets?: Record<string, string | null>;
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

  if (body.secrets && typeof body.secrets === "object" && !Array.isArray(body.secrets)) {
    const cleanSecrets: Record<string, string | null> = {};
    for (const [k, v] of Object.entries(body.secrets)) {
      if (v === null || typeof v === "string") cleanSecrets[k] = v;
      else throw new LocalizedError(msg("api.config.invalidValue", { key: k }));
    }
    if (Object.keys(cleanSecrets).length > 0) {
      patchLocalSecrets(ROOT, cleanSecrets, effectiveEnv.YS_STUDIO_ALLOW_SECRETS !== "0");
    }
  }

  if (Object.keys(mergedPatch).length > 0) {
    await patchConfigSettings(store(), mergedPatch, validation);
  }

  await reloadCatalog();
  return getStudioConfigSnapshot(locale);
}
