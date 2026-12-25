/**
 * `ys backup`: kayıtların (proje, bölüm, karakter, galeri, ayar) sıkıştırılmış yedeği. Gizli dosyalar ve büyük
 * görsel, ses, video ve 3D dosyaları alınmaz. Arşiv standart tar.gz'dir; `.data/assets` içine açılınca geri yüklenir.
 */
import { createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGzip } from "node:zlib";
import type { AssetStore } from "@ys/storage";

export const BACKUP_PREFIXES = ["projects/", "episodes/", "series/", "library/characters/", "gallery/", "settings/"] as const;
const MEDIA = /\.(png|jpe?g|webp|gif|avif|bmp|tiff?|mp4|mov|webm|mkv|m4v|avi|wav|mp3|m4a|aac|ogg|flac|glb|gltf)$/i;
const SECRET = /(^|\/)(secrets\.json|\.env(\.[^/]*)?)$/i;
/** Kilit ve yarım dosyalar geri yüklenince yanlış "çalışıyor" gösterir. */
const TEMPORARY = /(^|[\/.])lock(\.json)?$|\.part$|\.tmp$/;

export interface BackupResult {
  file: string;
  files: number;
  bytes: number;
  /** Alınmayan medya ve gizli dosya sayıları. */
  excludedMedia: number;
  excludedSecrets: number;
}

const BLOCK = 512;
const octal = (value: number, width: number) => `${value.toString(8).padStart(width - 1, "0")}\0`;

/** Uzun yol ustar'ın ad/önek alanlarına sığmazsa `null`. */
function splitName(name: string): { name: string; prefix: string } | null {
  if (Buffer.byteLength(name) <= 100) return { name, prefix: "" };
  for (let at = name.indexOf("/"); at >= 0; at = name.indexOf("/", at + 1)) {
    const prefix = name.slice(0, at);
    const rest = name.slice(at + 1);
    if (Buffer.byteLength(prefix) <= 155 && Buffer.byteLength(rest) <= 100 && rest) return { name: rest, prefix };
  }
  return null;
}

function header(name: string, prefix: string, size: number, type: "0" | "x", mtime: number): Buffer {
  const block = Buffer.alloc(BLOCK);
  block.write(name, 0, 100);
  block.write(octal(0o644, 8), 100);
  block.write(octal(0, 8), 108);
  block.write(octal(0, 8), 116);
  block.write(octal(size, 12), 124);
  block.write(octal(mtime, 12), 136);
  block.fill(" ", 148, 156);
  block.write(type, 156);
  block.write("ustar\0", 257);
  block.write("00", 263);
  block.write(prefix, 345, 155);
  const sum = block.reduce((total, byte) => total + byte, 0);
  block.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148);
  return block;
}

const padding = (size: number) => Buffer.alloc((BLOCK - (size % BLOCK)) % BLOCK);

/** PAX kaydı: "<uzunluk> path=<ad>\n"; uzunluk kendi basamaklarını da sayar. */
function paxPath(path: string): Buffer {
  const body = ` path=${path}\n`;
  let length = Buffer.byteLength(body);
  while (length !== Buffer.byteLength(body) + String(length).length) length = Buffer.byteLength(body) + String(length).length;
  return Buffer.from(`${length}${body}`);
}

export function tarEntry(path: string, data: Uint8Array, mtime: number): Buffer {
  const parts: Uint8Array[] = [];
  let at = splitName(path);
  if (!at) {
    const record = paxPath(path);
    parts.push(header("PaxHeader", "", record.length, "x", mtime), record, padding(record.length));
    at = { name: path.slice(-90), prefix: "" };
  }
  parts.push(header(at.name, at.prefix, data.length, "0", mtime), data, padding(data.length));
  return Buffer.concat(parts);
}

export async function backupStore(store: AssetStore, dir: string, now = new Date()): Promise<BackupResult> {
  const keys = (await Promise.all(BACKUP_PREFIXES.map((prefix) => store.list(prefix)))).flat().sort();
  const result = { files: 0, excludedMedia: 0, excludedSecrets: 0 };
  const included = keys.filter((key) => {
    if (SECRET.test(key)) result.excludedSecrets++;
    else if (MEDIA.test(key)) result.excludedMedia++;
    else return !TEMPORARY.test(key);
    return false;
  });
  const mtime = Math.floor(now.getTime() / 1000);
  async function* archive() {
    for (const key of included) {
      const data = await store.get(key);
      // Listelemeyle okuma arasında silinen dosya atlanır.
      if (!data) continue;
      result.files++;
      yield tarEntry(key, data, mtime);
    }
    yield Buffer.alloc(BLOCK * 2);
  }
  await mkdir(dir, { recursive: true });
  const file = join(dir, `${now.toISOString().replace(/[:.]/g, "-")}.tar.gz`);
  const part = `${file}.part`;
  try {
    await pipeline(Readable.from(archive()), createGzip(), createWriteStream(part, { mode: 0o600 }));
    await rename(part, file);
  } catch (error) {
    await rm(part, { force: true });
    throw error;
  }
  return { file, bytes: (await stat(file)).size, ...result };
}
