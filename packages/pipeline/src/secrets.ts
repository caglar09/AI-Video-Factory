import { randomUUID } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { LocalizedError, msg, SECRET_KEYS, setRedactedSecrets, type SecretKey } from "@ys/core";

export const secretsFilePath = (rootDir: string) => join(rootDir, ".data", "secrets.json");

/**
 * Yerel `ROOT/.data/secrets.json` dosyasını okur. Asla `AssetStore`/S3 üzerine yazılmaz
 * ve bozuk dosya çalışmayı durdurmaz.
 */
export function loadLocalSecretsSync(rootDir: string): Partial<Record<SecretKey, string>> {
  const file = secretsFilePath(rootDir);
  if (!existsSync(file)) return {};
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as { values?: unknown };
    if (!parsed || typeof parsed !== "object" || !parsed.values || typeof parsed.values !== "object") return {};
    const out: Partial<Record<SecretKey, string>> = {};
    const raw = parsed.values as Record<string, unknown>;
    for (const key of SECRET_KEYS) {
      const value = raw[key];
      if (typeof value === "string" && value.trim()) out[key] = value.trim();
    }
    return out;
  } catch {
    return {};
  }
}

/** Gizli anahtarları atomik olarak `0o600` izinle yerel `.data/secrets.json` dosyasına yazar. */
export function saveLocalSecretsSync(rootDir: string, values: Partial<Record<SecretKey, string>>): void {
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
): Partial<Record<SecretKey, string | null>> {
  if (!allowSecrets) throw new LocalizedError(msg("api.config.secretsDisabled"));
  const out: Partial<Record<SecretKey, string | null>> = {};
  for (const [key, value] of Object.entries(patch)) {
    if (!SECRET_KEYS.includes(key as SecretKey)) {
      throw new LocalizedError(msg("api.config.unknownKey", { key }));
    }
    if (value === null || value.trim() === "") {
      out[key as SecretKey] = null;
      continue;
    }
    if (/[\r\n\0]/.test(value)) {
      throw new LocalizedError(msg("api.config.invalidValue", { key }));
    }
    out[key as SecretKey] = value.trim();
  }
  return out;
}

/**
 * Panelden gönderilen API anahtarı güncellemelerini uygular (`null` veya boş dizge anahtarı siler).
 * `YS_STUDIO_ALLOW_SECRETS=0` iken yazmayı reddeder.
 */
export function patchLocalSecrets(
  rootDir: string,
  patch: Record<string, string | null>,
  allowSecrets = true,
): Partial<Record<SecretKey, string>> {
  const validated = validateSecretPatch(patch, allowSecrets);
  const next = loadLocalSecretsSync(rootDir);
  for (const [key, value] of Object.entries(validated)) {
    if (value === null) delete next[key as SecretKey];
    else next[key as SecretKey] = value;
  }
  saveLocalSecretsSync(rootDir, next);
  return next;
}

/** Etkin ortamdaki ve yerel dosyadaki tüm gizli değerleri exact-value redaksiyon listesine kaydeder. */
export function syncSecretRedaction(
  ...sources: Readonly<Record<string, string | undefined>>[]
): void {
  const collected: string[] = [];
  for (const source of sources) {
    for (const key of SECRET_KEYS) {
      const value = source[key];
      if (value) collected.push(value);
    }
  }
  setRedactedSecrets(collected);
}
