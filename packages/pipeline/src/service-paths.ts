import { createHash } from "node:crypto";
import { constants as fsConstants, lstatSync, realpathSync } from "node:fs";
import { mkdir, open } from "node:fs/promises";
import { basename, delimiter, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { isLocalizedError, LocalizedError, msg, readRuntimeEnv } from "@ys/core";
import type { AssetStore } from "@ys/storage";
import { FOOTAGE_TYPES, isFootageExt, sniffFootage, type FootageExt } from "./footage.ts";

const IMAGE_FOOTAGE_EXTS = new Set<FootageExt>(["jpg", "jpeg", "png", "webp"]);

/** MCP görsel okumalarında desteklenen dosya uzantıları ve MIME türleri. */
export const MCP_IMAGE_MIME: Record<string, "image/png" | "image/jpeg" | "image/webp"> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

/** MCP görsel okumalarında tek yanıt için varsayılan boyut sınırı (5 MB). */
export const MAX_MCP_IMAGE_BYTES = 5 * 1024 * 1024;

/** Kabuk veya runtime yapılandırmasından footage yükleme sınırını (MB) okur. */
export function resolveFootageMaxMb(): number {
  return Number(readRuntimeEnv("YS_FOOTAGE_MAX_MB")) || 1024;
}

/** Yüklenen dosya adını yol ayraçlarından arındırıp en fazla 120 karaktere kısaltır. */
export function sanitizeFootageName(rawName: string): string {
  return rawName.replace(/[\\/]/g, "_").trim().slice(-120);
}

/** İzin verilen azami USD bütçe tavanını doğrular. */
export function enforceMaxBudget(budget: number, maxBudgetUsd?: number): void {
  if (maxBudgetUsd !== undefined && budget > maxBudgetUsd) {
    throw new LocalizedError(msg("api.budget.exceedsMax", { max: maxBudgetUsd }));
  }
}

/** Depo anahtarının yol traversal parçaları içermediğini doğrular. */
export function isSafeStoreKey(key: string): boolean {
  if (!key || key.startsWith("/") || key.includes("\\") || key.includes("\0")) return false;
  return key.split("/").every((part) => Boolean(part) && part !== "." && part !== "..");
}

/** Anahtar veya dosya adının küçük harfli uzantısını döndürür. */
export function imageExtOf(target: string): string {
  return target.includes(".") ? target.split(".").pop()!.toLowerCase() : "";
}

/**
 * Ham baytları uzantı izin listesi, boyut sınırı ve magic byte imzasıyla doğrulayıp
 * içerik adresli bekleme alanına (`uploads/footage/<sha24>.<ext>`) yazar.
 */
export async function storeFootageUpload(
  store: AssetStore,
  params: { name: string; bytes: Uint8Array; maxMb?: number; imagesOnly?: boolean },
): Promise<{ key: string; name: string; size: number; ext: FootageExt }> {
  const name = sanitizeFootageName(params.name);
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  if (!isFootageExt(ext) || (params.imagesOnly && !IMAGE_FOOTAGE_EXTS.has(ext))) {
    throw new LocalizedError(msg("api.footage.type", { name: name || "?" }));
  }
  const maxMb = params.maxMb ?? resolveFootageMaxMb();
  const limit = maxMb * 1024 * 1024;
  if (params.bytes.byteLength > limit) {
    const err = new LocalizedError(msg("api.footage.tooLarge", { name, mb: maxMb }));
    throw Object.assign(err, { ysHttpStatus: 413 });
  }
  if (!sniffFootage(params.bytes.subarray(0, 16), ext)) {
    throw new LocalizedError(msg("api.footage.type", { name }));
  }
  const key = `uploads/footage/${createHash("sha256").update(params.bytes).digest("hex").slice(0, 24)}.${ext}`;
  await store.put(key, params.bytes, FOOTAGE_TYPES[ext]);
  return { key, name, size: params.bytes.byteLength, ext };
}

/** Dizin yolunu mümkünse `realpathSync` ile kanonik biçime çevirir. */
export function canonicalDir(dirPath: string): string {
  try {
    return realpathSync(dirPath);
  } catch {
    return resolve(dirPath);
  }
}

/** Hedef yolun verilen taban dizininin kesinlikle içinde olup olmadığını kontrol eder. */
export function isPathInsideDir(baseDir: string, targetPath: string): boolean {
  const rel = relative(baseDir, targetPath);
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

/** Hedef yolun verilen taban dizinine eşit veya içinde olup olmadığını kontrol eder. */
export function isPathInsideOrEqualDir(baseDir: string, targetPath: string): boolean {
  const rel = relative(baseDir, targetPath);
  return rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

/** Kabuk ortamındaki `YS_MCP_ALLOWED_DIRS` değerinden geçerli mutlak izinli dizinleri çözer. */
export function resolveAllowedDirs(raw: string | undefined): string[] {
  if (!raw?.trim()) return [];
  const dirs: string[] = [];
  for (const part of raw.split(delimiter)) {
    const trimmed = part.trim();
    if (!trimmed || !isAbsolute(trimmed)) continue;
    dirs.push(canonicalDir(trimmed));
  }
  return dirs;
}

/** Verilen yerel dosya yolunu önce sözlüksel olarak, ardından `realpath` ile çözüp izinli dizinler altında olduğunu doğrular. */
export function resolveAllowedFilePath(rawPath: string, allowedDirs: readonly string[]): string {
  if (!allowedDirs.length) throw new LocalizedError(msg("mcp.files.noAllowedDirs"));
  const candidate = rawPath.trim();
  if (!candidate || !isAbsolute(candidate)) {
    throw new LocalizedError(msg("mcp.files.outsideAllowedDirs", { path: rawPath || "?" }));
  }
  const lexicalPath = resolve(candidate);
  const lexicalAllowed = allowedDirs.some(
    (dir) => isPathInsideDir(resolve(dir), lexicalPath) || isPathInsideDir(canonicalDir(dir), lexicalPath),
  );
  if (!lexicalAllowed) {
    throw new LocalizedError(msg("mcp.files.outsideAllowedDirs", { path: rawPath }));
  }
  let realPath: string;
  try {
    realPath = realpathSync(lexicalPath);
  } catch {
    try {
      if (lstatSync(lexicalPath).isSymbolicLink()) {
        throw new LocalizedError(msg("mcp.files.outsideAllowedDirs", { path: rawPath }));
      }
    } catch (e) {
      if (isLocalizedError(e)) throw e;
    }
    throw new LocalizedError(msg("mcp.files.notFound", { path: rawPath }));
  }
  if (!allowedDirs.some((dir) => isPathInsideDir(canonicalDir(dir), realPath))) {
    throw new LocalizedError(msg("mcp.files.outsideAllowedDirs", { path: rawPath }));
  }
  return realPath;
}

/**
 * İzinli yerel klasörlerdeki medya dosyalarını `O_RDONLY | O_NOFOLLOW` ile açıp doğrulayarak depo bekleme alanına kopyalar.
 */
export async function importLocalFootageFiles(
  store: AssetStore,
  filePaths: readonly string[],
  allowedDirs: readonly string[],
  opts: { imagesOnly?: boolean; maxMb?: number; maxCount?: number } = {},
): Promise<{ key: string; name: string; size: number; ext: FootageExt }[]> {
  if (opts.maxCount !== undefined && filePaths.length > opts.maxCount) {
    throw new LocalizedError(msg(opts.imagesOnly ? "api.motion.uploads" : "api.footage.uploads"));
  }
  const maxMb = opts.maxMb ?? resolveFootageMaxMb();
  const limit = maxMb * 1024 * 1024;
  const imported: { key: string; name: string; size: number; ext: FootageExt }[] = [];
  for (const filePath of filePaths) {
    const realPath = resolveAllowedFilePath(filePath, allowedDirs);
    const name = basename(realPath);
    let handle: Awaited<ReturnType<typeof open>>;
    try {
      handle = await open(realPath, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
    } catch {
      throw new LocalizedError(msg("mcp.files.notFound", { path: filePath }));
    }
    try {
      const info = await handle.stat();
      if (!info.isFile()) {
        throw new LocalizedError(msg("mcp.files.notFound", { path: filePath }));
      }
      if (info.size > limit) {
        throw new LocalizedError(msg("api.footage.tooLarge", { name, mb: maxMb }));
      }
      const bytes = new Uint8Array(await handle.readFile());
      imported.push(await storeFootageUpload(store, { name, bytes, maxMb, imagesOnly: opts.imagesOnly }));
    } finally {
      await handle.close();
    }
  }
  return imported;
}

/**
 * Dışa aktarım klasörünün sözlüksel ve gerçek yol olarak `YS_MCP_ALLOWED_DIRS` içinde kaldığını doğrular,
 * sembolik bağları reddeder ve gerekirse klasörü oluşturur.
 */
export async function resolveAllowedOutputDir(rawDir: string, allowedDirs: readonly string[]): Promise<string> {
  if (!allowedDirs.length) throw new LocalizedError(msg("mcp.files.noAllowedDirs"));
  const candidate = rawDir.trim();
  if (!candidate || !isAbsolute(candidate)) {
    throw new LocalizedError(msg("mcp.files.outsideAllowedDirs", { path: rawDir || "?" }));
  }
  const lexicalPath = resolve(candidate);
  const lexicalAllowed = allowedDirs.some(
    (dir) => isPathInsideOrEqualDir(resolve(dir), lexicalPath) || isPathInsideOrEqualDir(canonicalDir(dir), lexicalPath),
  );
  if (!lexicalAllowed) {
    throw new LocalizedError(msg("mcp.files.outsideAllowedDirs", { path: rawDir }));
  }

  let probe = lexicalPath;
  let existingStat: ReturnType<typeof lstatSync>;
  for (;;) {
    try {
      existingStat = lstatSync(probe);
      break;
    } catch {
      const parent = dirname(probe);
      /* v8 ignore next -- mutlak yol en geç dosya sistemi kökünde mevcut olur */
      if (parent === probe) throw new LocalizedError(msg("mcp.files.notDirectory", { path: rawDir }));
      probe = parent;
    }
  }

  if (existingStat.isSymbolicLink() || !existingStat.isDirectory()) {
    throw new LocalizedError(msg("mcp.files.notDirectory", { path: rawDir }));
  }
  const realProbe = canonicalDir(probe);
  const probeAllowed = allowedDirs.some((dir) => {
    const realAllowed = canonicalDir(dir);
    return isPathInsideOrEqualDir(realAllowed, realProbe) || isPathInsideOrEqualDir(realProbe, realAllowed);
  });
  if (!probeAllowed) {
    throw new LocalizedError(msg("mcp.files.outsideAllowedDirs", { path: rawDir }));
  }

  await mkdir(lexicalPath, { recursive: true });
  const finalStat = lstatSync(lexicalPath);
  /* v8 ignore next -- mkdir sonrası yalnızca eşzamanlı TOCTOU yarışında sembolik bağ veya dosya olabilir */
  if (finalStat.isSymbolicLink() || !finalStat.isDirectory()) {
    throw new LocalizedError(msg("mcp.files.notDirectory", { path: rawDir }));
  }
  const realDir = canonicalDir(lexicalPath);
  /* v8 ignore next -- mkdir sonrası yalnızca eşzamanlı TOCTOU yarışında izin verilen klasör dışına çıkabilir */
  if (!allowedDirs.some((dir) => isPathInsideOrEqualDir(canonicalDir(dir), realDir))) {
    throw new LocalizedError(msg("mcp.files.outsideAllowedDirs", { path: rawDir }));
  }
  return realDir;
}

/** Doğrulanmış klasöre `O_NOFOLLOW` ile sembolik bağları izlemeden güvenli dosya yazar. */
export async function writeAllowedOutputFile(dirPath: string, fileName: string, bytes: Uint8Array): Promise<string> {
  const targetPath = join(dirPath, fileName);
  const handle = await open(
    targetPath,
    fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_TRUNC | fsConstants.O_NOFOLLOW,
    0o644,
  );
  try {
    await handle.writeFile(bytes);
  } finally {
    await handle.close();
  }
  return targetPath;
}
