import "server-only";
import { crc32 } from "node:zlib";

/**
 * Sıkıştırmasız (STORE) ZIP yazıcı, akış hâlinde. Bağımlılık eklenmez (plan F24). Her dosya iki kez okunur: önce CRC ve
 * boy hesaplanır, sonra başlıkla birlikte yazılır; böylece "veri tanımlayıcısı" gerekmez ve macOS Arşiv İzlencesi ile
 * `unzip` dosyayı sorunsuz açar. Bellekte aynı anda yalnız okunan parça durur. Toplam boy 2 GB'ı geçemez: ZIP64
 * yazılmaz (4 GB sınırının altında kalınır) ve büyük indirme sunucuyu uzun süre meşgul etmez.
 */

/** İndirmenin üst sınırı (bayt). */
export const ZIP_MAX_BYTES = 2 * 1024 ** 3;
/** Tek indirmede en çok seçim (adres `?ids=` ile taşınır; uzun adres tarayıcıda kesilir). */
export const ZIP_MAX_PICKS = 200;
/** Tek indirmedeki en çok dosya (bir karakter birden çok dosya getirir). */
export const ZIP_MAX_ENTRIES = 1000;
/** Dosya adı parçasının en çok uzunluğu (uzantı hariç). */
const NAME_MAX = 80;

export interface ZipEntry {
  /** ZIP içindeki yol; "/" iç dizin ayracıdır. */
  name: string;
  /** Beklenen boy; okunan boy farklıysa akış hatayla kesilir. */
  size: number;
  date?: Date;
  /** Dosyanın baytları; iki kez çağrılır. */
  read: () => AsyncIterable<Uint8Array>;
}

/** Dosya adında sorun çıkaran karakterler ayıklanır, Türkçe harfler kalır; boş kalırsa yedek ad kullanılır. */
export function safePart(raw: string, fallback: string): string {
  const clean = raw.replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().replace(/^[.\s]+|[.\s]+$/g, "");
  const cut = [...clean].slice(0, NAME_MAX).join("").trim();
  return cut || fallback;
}

/**
 * Aynı yol iki kez geçerse ikinciye " (2)", üçüncüye " (3)" eklenir. Büyük küçük harf ayrımı yapılmaz: macOS'un dosya
 * sistemi "Kupa.png" ile "kupa.png"yi aynı sayar, açarken biri ötekinin üstüne yazardı.
 */
export function uniqueNames(names: readonly string[]): string[] {
  const used = new Set<string>();
  return names.map((name) => {
    const slash = name.lastIndexOf("/");
    const dir = name.slice(0, slash + 1);
    const file = name.slice(slash + 1);
    const dot = file.lastIndexOf(".");
    const [stem, ext] = dot > 0 ? [file.slice(0, dot), file.slice(dot)] : [file, ""];
    let candidate = name;
    for (let n = 2; used.has(candidate.toLocaleLowerCase("tr")); n++) candidate = `${dir}${stem} (${n})${ext}`;
    used.add(candidate.toLocaleLowerCase("tr"));
    return candidate;
  });
}

function dosTime(date: Date): { time: number; date: number } {
  const year = Math.min(2107, Math.max(1980, date.getUTCFullYear()));
  return {
    time: (date.getUTCHours() << 11) | (date.getUTCMinutes() << 5) | (date.getUTCSeconds() >> 1),
    date: ((year - 1980) << 9) | ((date.getUTCMonth() + 1) << 5) | date.getUTCDate(),
  };
}

const UTF8_FLAG = 0x0800;
const VERSION = 20;

function localHeader(name: Uint8Array, crc: number, size: number, stamp: { time: number; date: number }): Uint8Array {
  const out = new Uint8Array(30 + name.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x04034b50, true);
  view.setUint16(4, VERSION, true);
  view.setUint16(6, UTF8_FLAG, true);
  view.setUint16(8, 0, true);
  view.setUint16(10, stamp.time, true);
  view.setUint16(12, stamp.date, true);
  view.setUint32(14, crc, true);
  view.setUint32(18, size, true);
  view.setUint32(22, size, true);
  view.setUint16(26, name.length, true);
  view.setUint16(28, 0, true);
  out.set(name, 30);
  return out;
}

function centralHeader(name: Uint8Array, crc: number, size: number, stamp: { time: number; date: number }, offset: number): Uint8Array {
  const out = new Uint8Array(46 + name.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x02014b50, true);
  view.setUint16(4, VERSION, true);
  view.setUint16(6, VERSION, true);
  view.setUint16(8, UTF8_FLAG, true);
  view.setUint16(10, 0, true);
  view.setUint16(12, stamp.time, true);
  view.setUint16(14, stamp.date, true);
  view.setUint32(16, crc, true);
  view.setUint32(20, size, true);
  view.setUint32(24, size, true);
  view.setUint16(28, name.length, true);
  // Ek alan, yorum, disk numarası ve öznitelikler sıfır.
  view.setUint32(42, offset, true);
  out.set(name, 46);
  return out;
}

function endRecord(count: number, size: number, offset: number): Uint8Array {
  const out = new Uint8Array(22);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x06054b50, true);
  view.setUint16(8, count, true);
  view.setUint16(10, count, true);
  view.setUint32(12, size, true);
  view.setUint32(16, offset, true);
  return out;
}

/** Dosyayı okuyup CRC ve gerçek boyu verir. */
async function measure(entry: ZipEntry): Promise<{ crc: number; size: number }> {
  let crc = 0;
  let size = 0;
  for await (const chunk of entry.read()) {
    crc = crc32(chunk, crc);
    size += chunk.byteLength;
  }
  return { crc, size };
}

/** Bütün dosyaların toplam boyu sınırı aşıyor mu (yazmaya başlamadan bakılır). */
export const zipTooLarge = (entries: readonly ZipEntry[]): boolean => entries.reduce((sum, entry) => sum + entry.size, 0) > ZIP_MAX_BYTES;

/**
 * ZIP'i akış olarak üretir. Bir dosyanın boyu okurken değişirse ya da okunamazsa akış hatayla kesilir; yarım ZIP
 * tarayıcıda "indirme başarısız" olarak görünür.
 */
export function zipStream(entries: readonly ZipEntry[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const names = uniqueNames(entries.map((entry) => entry.name));
  async function* body(): AsyncGenerator<Uint8Array> {
    const central: Uint8Array[] = [];
    let offset = 0;
    for (const [index, entry] of entries.entries()) {
      const name = encoder.encode(names[index]!);
      const { crc, size } = await measure(entry);
      if (size !== entry.size) throw new Error(`size changed: ${names[index]}`);
      const stamp = dosTime(entry.date ?? new Date());
      const head = localHeader(name, crc, size, stamp);
      yield head;
      let written = 0;
      for await (const chunk of entry.read()) {
        written += chunk.byteLength;
        yield chunk;
      }
      if (written !== size) throw new Error(`size changed: ${names[index]}`);
      central.push(centralHeader(name, crc, size, stamp, offset));
      offset += head.byteLength + size;
    }
    const centralSize = central.reduce((sum, part) => sum + part.byteLength, 0);
    for (const part of central) yield part;
    yield endRecord(entries.length, centralSize, offset);
  }
  const chunks = body();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { value, done } = await chunks.next();
        if (done) controller.close();
        else controller.enqueue(value);
      } catch (error) {
        controller.error(error);
      }
    },
    async cancel() {
      await chunks.return(undefined);
    },
  });
}
