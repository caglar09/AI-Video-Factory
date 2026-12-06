/**
 * Çalışma zamanı ortam değişkeni katmanı: CLI, worker veya Studio `resolveEffectiveEnv` ile
 * çözülmüş ortamı kaydettiğinde modüller doğrudan `process.env` yerine bu değerleri okur.
 * `process.env` üzerinde sonradan yapılan doğrudan atamalar (`snapshot` dışı) yine en yüksek önceliği alır.
 */
export interface RuntimeEnvMeta {
  rootDir?: string;
  dotenv?: Readonly<Record<string, string>>;
  dotenvLoadedKeys?: ReadonlySet<string>;
}

let runtimeEnvOverlay: Readonly<Record<string, string | undefined>> | undefined;
let runtimeBaseSnapshot: Readonly<Record<string, string | undefined>> | undefined;
let runtimeEnvMeta: RuntimeEnvMeta | undefined;

/** Etkin çalışma ortamını ayarlar (`undefined` verilirse `process.env` moduna döner). */
export function setRuntimeEnv(
  env: Readonly<Record<string, string | undefined>> | undefined,
  baseSnapshot: Readonly<Record<string, string | undefined>> = { ...process.env },
  meta?: RuntimeEnvMeta,
): void {
  runtimeEnvOverlay = env;
  runtimeBaseSnapshot = env ? baseSnapshot : undefined;
  runtimeEnvMeta = env ? meta : undefined;
}

/** Çalışma zamanı ortam geçersiz kılmasını temizler (test temizliği için). */
export function resetRuntimeEnv(): void {
  runtimeEnvOverlay = undefined;
  runtimeBaseSnapshot = undefined;
  runtimeEnvMeta = undefined;
}

/** Aktif çalışma ortamı meta verisini (kök dizin ve `.env` yükleme bilgisi) döndürür. */
export function getRuntimeEnvMeta(): RuntimeEnvMeta | undefined {
  return runtimeEnvMeta;
}

/** Verilen anahtarın etkin çalışma değerini döndürür. */
export function readRuntimeEnv(key: string): string | undefined {
  if (!runtimeEnvOverlay) return process.env[key];
  if (process.env[key] !== runtimeBaseSnapshot![key]) return process.env[key];
  return runtimeEnvOverlay[key];
}

/** Alt süreçlere aktarılacak birleşik ortam nesnesini döndürür (yalnızca tanımlı dizgeler). */
export function getRuntimeEnv(): Record<string, string> {
  if (!runtimeEnvOverlay) return { ...(process.env as Record<string, string>) };
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(runtimeEnvOverlay)) {
    if (v !== undefined) out[k] = v;
  }
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== runtimeBaseSnapshot![k]) out[k] = v!;
  }
  for (const k of Object.keys(runtimeBaseSnapshot!)) {
    if (process.env[k] === undefined) delete out[k];
  }
  return out;
}
