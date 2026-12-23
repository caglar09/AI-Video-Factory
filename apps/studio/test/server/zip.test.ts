import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32 } from "node:zlib";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { ZipEntry } from "../../src/lib/zip.ts";

const { safePart, uniqueNames, zipStream, zipTooLarge, ZIP_MAX_BYTES } = await import("../../src/lib/zip.ts");

const bytes = (text: string) => new TextEncoder().encode(text);
const file = (name: string, content: Uint8Array, date = new Date("2026-12-23T10:20:30Z")): ZipEntry => ({
  name, size: content.byteLength, date,
  async *read() {
    // İki parça: yazıcı parçaları birleştirmeden akıtmalı.
    yield content.subarray(0, 1);
    yield content.subarray(1);
  },
});

async function collect(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  const reader = stream.getReader();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    parts.push(value);
  }
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.byteLength; }
  return out;
}

/** Küçük ZIP okuyucu: merkez dizini okur, her dosyanın yerel başlığını ve CRC'sini denetler (unzip'in yaptığı gibi). */
function unzip(zip: Uint8Array): { name: string; data: string; flags: number; time: number; date: number }[] {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const end = zip.byteLength - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50);
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const files = [];
  for (let i = 0; i < count; i++) {
    expect(view.getUint32(at, true)).toBe(0x02014b50);
    const flags = view.getUint16(at + 8, true);
    const crc = view.getUint32(at + 16, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const offset = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(zip.subarray(at + 46, at + 46 + nameLength));
    expect(view.getUint32(offset, true)).toBe(0x04034b50);
    expect(view.getUint16(offset + 8, true)).toBe(0); // sıkıştırmasız
    expect(view.getUint32(offset + 14, true)).toBe(crc);
    const localName = view.getUint16(offset + 26, true);
    const data = zip.subarray(offset + 30 + localName, offset + 30 + localName + size);
    expect(crc32(data)).toBe(crc);
    files.push({ name, data: new TextDecoder().decode(data), flags, time: view.getUint16(offset + 10, true), date: view.getUint16(offset + 12, true) });
    at += 46 + nameLength;
  }
  return files;
}

describe("sıkıştırmasız ZIP yazıcı", () => {
  it("iç dizini, Türkçe adı ve aynı adı doğru yazar; CRC ve başlıklar okunur", async () => {
    const zip = await collect(zipStream([
      file("Kırmızı demlik.png", bytes("demlik")),
      file("Mira/önden.png", bytes("ön")),
      file("Mira/önden.png", bytes("ikinci")),
      file("kırmızı demlik.png", bytes("küçük harf")),
      file("Boş.txt", new Uint8Array(0), new Date("1970-01-01T00:00:00Z")),
    ]));
    // Elle denemek için örnek dosya (plan F24 kabul ölçütü: macOS ve `unzip -t` ile açılır).
    writeFileSync(join(tmpdir(), "ys-zip-ornek.zip"), zip);
    const files = unzip(zip);
    expect(files.map((entry) => entry.name)).toEqual(["Kırmızı demlik.png", "Mira/önden.png", "Mira/önden (2).png", "kırmızı demlik (2).png", "Boş.txt"]);
    expect(files.map((entry) => entry.data)).toEqual(["demlik", "ön", "ikinci", "küçük harf", ""]);
    // UTF-8 işareti: macOS ve unzip Türkçe adı bozmadan açar.
    expect(files.every((entry) => entry.flags === 0x0800)).toBe(true);
    // 2026-12-23 10:20:30 → DOS tarihi; 1980 öncesi 1980'e çekilir.
    expect(files[0]!.date).toBe(((2026 - 1980) << 9) | (12 << 5) | 23);
    expect(files[0]!.time).toBe((10 << 11) | (20 << 5) | 15);
    expect(files[4]!.date).toBe((1 << 5) | 1);
  });

  it("boyu değişen ya da okunamayan dosyada akışı hatayla keser; vazgeçince okumayı bırakır", async () => {
    const changed: ZipEntry = { name: "a.bin", size: 99, read: async function* () { yield bytes("kısa"); } };
    await expect(collect(zipStream([changed]))).rejects.toThrow("size changed");
    let reads = 0;
    const shrinking: ZipEntry = { name: "b.bin", size: 3, read: async function* () { reads++; yield bytes(reads === 1 ? "abc" : "ab"); } };
    await expect(collect(zipStream([shrinking]))).rejects.toThrow("size changed");
    const reader = zipStream([file("c.txt", bytes("ccc")), file("d.txt", bytes("ddd"))]).getReader();
    await reader.read();
    await reader.cancel();
  });

  it("dosya adını temizler, sınırı toplam boydan ölçer", () => {
    expect(safePart('  a/b\\c:d*e?"f<g>h|i\u0001 ', "yedek")).toBe("a b c d e f g h i");
    expect(safePart("...", "yedek")).toBe("yedek");
    expect(safePart("ş".repeat(120), "yedek")).toHaveLength(80);
    expect(uniqueNames(["x", "X", "noext", "noext"])).toEqual(["x", "X (2)", "noext", "noext (2)"]);
    expect(zipTooLarge([{ name: "a", size: ZIP_MAX_BYTES, read: async function* () {} }])).toBe(false);
    expect(zipTooLarge([{ name: "a", size: ZIP_MAX_BYTES, read: async function* () {} }, { name: "b", size: 1, read: async function* () {} }])).toBe(true);
  });
});
