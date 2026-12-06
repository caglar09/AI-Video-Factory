import { randomUUID } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  isManagedSecretKey,
  isOpenAiSecretKey,
  LocalizedError,
  msg,
  OPENAI_INSTANCE_ID_RE,
  openaiInstanceIdFromSecretKey,
  openaiSecretKey,
  readOpenAiProvidersFromEnv,
  setRedactedSecrets,
} from "@ys/core";

export const secretsFilePath = (rootDir: string) => join(rootDir, ".data", "secrets.json");

function readKnownOpenAiIdsSync(rootDir: string): Set<string> {
  const ids = new Set<string>();
  const configFile = join(rootDir, ".data", "assets", "settings", "config.json");
  if (existsSync(configFile)) {
    try {
      const parsed = JSON.parse(readFileSync(configFile, "utf8")) as { openaiProviders?: unknown };
      if (Array.isArray(parsed?.openaiProviders)) {
        for (const item of parsed.openaiProviders) {
          const rawId = item && typeof item === "object" ? (item as { id?: unknown }).id : undefined;
          if (typeof rawId === "string" && OPENAI_INSTANCE_ID_RE.test(rawId.trim())) {
            ids.add(rawId.trim());
          }
        }
      }
    } catch {
      // Bozuk config dosyası kimlik okumasını durdurmaz.
    }
  }
  for (const p of readOpenAiProvidersFromEnv(process.env, { allowRemoteUrls: true })) {
    ids.add(p.id);
  }
  return ids;
}

/**
 * Yerel `ROOT/.data/secrets.json` dosyasını okur. Asla `AssetStore`/S3 üzerine yazılmaz
 * ve bozuk dosya çalışmayı durdurmaz.
 */
export function loadLocalSecretsSync(rootDir: string): Partial<Record<string, string>> {
  const file = secretsFilePath(rootDir);
  if (!existsSync(file)) return {};
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as { values?: unknown };
    if (!parsed || typeof parsed !== "object" || !parsed.values || typeof parsed.values !== "object") return {};
    const out: Partial<Record<string, string>> = {};
    const raw = parsed.values as Record<string, unknown>;
    for (const [key, value] of Object.entries(raw)) {
      if (!isManagedSecretKey(key)) continue;
      if (typeof value === "string" && value.trim()) out[key] = value.trim();
    }
    return out;
  } catch {
    return {};
  }
}

/** Gizli anahtarları atomik olarak `0o600` izinle yerel `.data/secrets.json` dosyasına yazar. */
export function saveLocalSecretsSync(rootDir: string, values: Partial<Record<string, string>>): void {
  const dataDir = join(rootDir, ".data");
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const target = secretsFilePath(rootDir);
  const tmp = join(dataDir, `secrets.json.tmp-${randomUUID()}`);
  writeFileSync(tmp, JSON.stringify({ values }, null, 2), { flag: "wx", mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, target);
  chmodSync(target, 0o600);
}

/** Panelden gönderilen API anahtarı güncellemelerini diske yazmadan doğrular. */
export function validateSecretPatch(
  patch: Record<string, string | null>,
  allowSecrets = true,
  knownOpenAiInstanceIds?: ReadonlySet<string> | readonly string[],
): Partial<Record<string, string | null>> {
  if (!allowSecrets) throw new LocalizedError(msg("api.config.secretsDisabled"));
  const knownIds = knownOpenAiInstanceIds
    ? (knownOpenAiInstanceIds instanceof Set ? knownOpenAiInstanceIds : new Set(knownOpenAiInstanceIds))
    : undefined;
  const out: Partial<Record<string, string | null>> = {};
  for (const [key, value] of Object.entries(patch)) {
    if (!isManagedSecretKey(key)) {
      throw new LocalizedError(msg("api.config.unknownKey", { key }));
    }
    if (knownIds && isOpenAiSecretKey(key)) {
      const instanceId = openaiInstanceIdFromSecretKey(key)!;
      if (!knownIds.has(instanceId)) {
        throw new LocalizedError(msg("api.config.unknownKey", { key }));
      }
    }
    if (value === null || value.trim() === "") {
      out[key] = null;
      continue;
    }
    if (/[\r\n\0]/.test(value)) {
      throw new LocalizedError(msg("api.config.invalidValue", { key }));
    }
    out[key] = value.trim();
  }
  return out;
}

/**
 * Panelden gönderilen API anahtarı güncellemelerini uygular (`null` veya boş dizge anahtarı siler).
 * Bilinmeyen OpenAI örnek kimliklerine ait `OPENAI_COMPAT_KEY__*` anahtarlarını reddeder.
 * `YS_STUDIO_ALLOW_SECRETS=0` iken yazmayı reddeder.
 */
export function patchLocalSecrets(
  rootDir: string,
  patch: Record<string, string | null>,
  allowSecrets = true,
  knownOpenAiInstanceIds?: ReadonlySet<string> | readonly string[],
): Partial<Record<string, string>> {
  const knownIds = knownOpenAiInstanceIds ?? readKnownOpenAiIdsSync(rootDir);
  const validated = validateSecretPatch(patch, allowSecrets, knownIds);
  const next = loadLocalSecretsSync(rootDir);
  for (const [key, value] of Object.entries(validated)) {
    if (value === null) delete next[key];
    else next[key] = value;
  }
  saveLocalSecretsSync(rootDir, next);
  return next;
}

/** Tek bir OpenAI uyumlu sağlayıcı örneğinin yerel gizli anahtarını siler (yoksa işlem yapmaz). */
export function deleteOpenAiInstanceSecret(rootDir: string, instanceId: string): void {
  const key = openaiSecretKey(instanceId);
  const current = loadLocalSecretsSync(rootDir);
  if (!(key in current)) return;
  delete current[key];
  saveLocalSecretsSync(rootDir, current);
}

/** Etkin listede artık bulunmayan OpenAI uyumlu örneklerin gizli anahtarlarını temizler. */
export function pruneOpenAiInstanceSecrets(rootDir: string, activeInstanceIds: readonly string[]): void {
  const activeKeys = new Set(activeInstanceIds.map((id) => openaiSecretKey(id)));
  const current = loadLocalSecretsSync(rootDir);
  let changed = false;
  for (const key of Object.keys(current)) {
    if (isOpenAiSecretKey(key) && !activeKeys.has(key)) {
      delete current[key];
      changed = true;
    }
  }
  if (changed) saveLocalSecretsSync(rootDir, current);
}

/** Etkin ortamdaki ve yerel dosyadaki tüm gizli değerleri exact-value redaksiyon listesine kaydeder. */
export function syncSecretRedaction(
  ...sources: Readonly<Record<string, string | undefined>>[]
): void {
  const collected: string[] = [];
  for (const source of sources) {
    for (const [key, value] of Object.entries(source)) {
      if (isManagedSecretKey(key) && value) collected.push(value);
    }
  }
  setRedactedSecrets(collected);
}
