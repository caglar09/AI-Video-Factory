import { describe, expect, it, vi } from "vitest";
import type { AssetStore } from "@ys/storage";
import { resolveFont } from "../src/font-resolver.ts";
import { woffMetrics } from "@ys/core/woff-glyphs";
import { deflateSync } from "node:zlib";
import { hostname } from "node:os";

function fixture(weight = 400) {
  const os2 = Buffer.alloc(6); os2.writeUInt16BE(weight, 4);
  const head = Buffer.alloc(20); head.writeUInt16BE(1000, 18);
  const hhea = Buffer.alloc(36); hhea.writeUInt16BE(1, 34);
  const hmtx = Buffer.alloc(4); hmtx.writeUInt16BE(500);
  const cmap = Buffer.alloc(40);
  cmap.writeUInt16BE(1, 2); cmap.writeUInt16BE(3, 4); cmap.writeUInt16BE(10, 6); cmap.writeUInt32BE(12, 8);
  cmap.writeUInt16BE(12, 12); cmap.writeUInt32BE(28, 16); cmap.writeUInt32BE(1, 24);
  cmap.writeUInt32BE(0x20, 28); cmap.writeUInt32BE(0x17f, 32); cmap.writeUInt32BE(1, 36);
  const tables = [["OS/2", os2], ["head", head], ["hhea", hhea], ["hmtx", hmtx], ["cmap", cmap]] as const;
  const header = Buffer.alloc(44 + 20 * tables.length);
  header.write("wOFF"); header.writeUInt16BE(tables.length, 12);
  let offset = header.length;
  tables.forEach(([tag, table], i) => {
    const entry = 44 + i * 20;
    header.write(tag, entry); header.writeUInt32BE(offset, entry + 4);
    header.writeUInt32BE(table.length, entry + 8); header.writeUInt32BE(table.length, entry + 12);
    offset += table.length;
  });
  header.writeUInt32BE(offset, 8);
  return Buffer.concat([header, ...tables.map(([, table]) => table)]);
}

function memoryStore(files = new Map<string, Uint8Array>()): AssetStore {
  return {
    async get(key) { return files.get(key) ?? null; },
    async put(key, bytes) { files.set(key, bytes); return key; },
    async list(prefix) { return [...files.keys()].filter((key) => key.startsWith(prefix)); },
    async delete(key) { files.delete(key); },
    async compareAndSwap(key, expected, bytes) {
      const current = files.get(key) ?? null;
      if (current === null ? expected !== null : expected === null || !Buffer.from(current).equals(expected)) return false;
      files.set(key, bytes); return true;
    },
  };
}

function compressedFixture(extra = 0) {
  const source = fixture();
  const header = Buffer.from(source.subarray(0, 144));
  const parts: Buffer[] = [];
  let offset = header.length;
  for (let i = 0; i < 5; i++) {
    const entry = 44 + i * 20;
    const raw = source.subarray(source.readUInt32BE(entry + 4), source.readUInt32BE(entry + 4) + source.readUInt32BE(entry + 12));
    const packed = deflateSync(raw);
    const data = packed.length < raw.length ? packed : raw;
    header.writeUInt32BE(offset, entry + 4); header.writeUInt32BE(data.length, entry + 8);
    if (extra && data.length < raw.length) { header.writeUInt32BE(raw.length + extra, entry + 12); extra = 0; }
    offset += data.length; parts.push(data);
  }
  header.writeUInt32BE(offset, 8);
  return Buffer.concat([header, ...parts]);
}

describe("font resolver", () => {
  it("downloads pinned files, validates Turkish and reuses the cached pair", async () => {
    const store = memoryStore();
    const fetcher = vi.fn(async () => new Response(new Uint8Array(fixture())));
    const [a, b] = await Promise.all([resolveFont(store, ["ABeeZee"], 400, "tr", "İğüş", fetcher as typeof fetch), resolveFont(store, ["abeezee"], 400, "tr", "İğüş", fetcher as typeof fetch)]);
    expect(a).toEqual(b);
    expect(a).toMatchObject({ id: "abeezee", weight: 400, em: 0.5 });
    expect(fetcher).toHaveBeenCalledTimes(2);
    for (const [url, options] of fetcher.mock.calls as unknown as [string, RequestInit][]) {
      expect(url).toMatch(/^https:\/\/cdn\.jsdelivr\.net\/fontsource\/fonts\/abeezee@\d+\.\d+\.\d+\/latin(?:-ext)?-400-normal\.woff$/);
      expect(options.redirect).toBe("error");
    }
    await resolveFont(store, ["abeezee"], 400, "tr", "İ", fetcher as typeof fetch);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("tries the alternative when the first download fails and never requests unknown names", async () => {
    const fetcher = vi.fn(async (url: string | URL | Request) => String(url).includes("abeezee") ? new Response(null, { status: 503 }) : new Response(new Uint8Array(fixture())));
    const result = await resolveFont(memoryStore(), ["unknown", "abeezee", "abhaya-libre"], 400, "en", "Hello", fetcher as typeof fetch);
    expect(result?.id).toBe("abhaya-libre");
    expect(await resolveFont(memoryStore(), ["unknown"], 400, "en", "Hello", fetcher as typeof fetch)).toBeUndefined();
  });

  it("rejects unsupported glyphs, invalid weights, corrupt files and oversized responses", async () => {
    const valid = vi.fn(async () => new Response(new Uint8Array(fixture())));
    expect(await resolveFont(memoryStore(), ["abeezee"], 700, "en", "Hello", valid as typeof fetch)).toBeUndefined();
    expect(await resolveFont(memoryStore(), ["abeezee"], 400, "ja", "漢", valid as typeof fetch)).toBeUndefined();
    const wrongWeight = vi.fn(async () => new Response(new Uint8Array(fixture(700))));
    expect(await resolveFont(memoryStore(), ["abeezee"], 400, "tr", "", wrongWeight as typeof fetch)).toBeUndefined();
    const corrupt = vi.fn(async () => new Response(new Uint8Array(8)));
    expect(await resolveFont(memoryStore(), ["abeezee"], 400, "tr", "", corrupt as typeof fetch)).toBeUndefined();
    const large = vi.fn(async () => new Response(new Uint8Array(1), { headers: { "content-length": "2097153" } }));
    expect(await resolveFont(memoryStore(), ["abeezee"], 400, "tr", "", large as typeof fetch)).toBeUndefined();
    const streaming = vi.fn(async () => new Response(new Uint8Array(2 * 1024 * 1024 + 1)));
    expect(await resolveFont(memoryStore(), ["abeezee"], 400, "tr", "", streaming as typeof fetch)).toBeUndefined();
    const noBody = vi.fn(async () => new Response(null));
    expect(await resolveFont(memoryStore(), ["abeezee"], 400, "tr", "", noBody as typeof fetch)).toBeUndefined();
  });

  it("rejects malformed WOFF metrics and wrong cached weights", async () => {
    expect(() => woffMetrics(Buffer.alloc(4))).toThrow();
    const cases: Array<(b: Buffer) => void> = [
      (b) => b.writeUInt16BE(100, 12),
      (b) => b.write("xxxx", 44),
      (b) => b.writeUInt32BE(0, 52),
      (b) => b.writeUInt32BE(0xffffffff, 48),
      (b) => { b.writeUInt32BE(4, 52); b.writeUInt32BE(4, 56); },
      (b) => b.writeUInt16BE(0, 168),
      (b) => b.writeUInt16BE(0, 204),
    ];
    for (const change of cases) { const bytes = fixture(); change(bytes); expect(() => woffMetrics(bytes)).toThrow(); }
    for (const width of [0, 5000]) { const bytes = fixture(); bytes.writeUInt16BE(width, 206); expect(() => woffMetrics(bytes)).toThrow(); }
    expect(woffMetrics(compressedFixture()).em).toBe(0.5);
    expect(() => woffMetrics(compressedFixture(1))).toThrow();
    const store = memoryStore();
    await store.put("library/fonts/abeezee/5.3.1/400/latin.woff", fixture(700), "font/woff");
    await store.put("library/fonts/abeezee/5.3.1/400/latin-ext.woff", fixture(700), "font/woff");
    expect(await resolveFont(store, ["abeezee"], 400, "tr", "", vi.fn() as typeof fetch)).toBeUndefined();
  });

  it("uses monospace metadata and tolerates a removed stored file", async () => {
    const fetcher = vi.fn(async () => new Response(new Uint8Array(fixture())));
    expect((await resolveFont(memoryStore(), ["anonymous-pro"], 400, "en", "Hello", fetcher as typeof fetch))?.generic).toBe("monospace");
    const store = memoryStore();
    const read = store.get.bind(store); let reads = 0;
    store.get = async (key) => key.endsWith(".woff") && ++reads > 2 ? null : read(key);
    expect(await resolveFont(store, ["abeezee"], 400, "en", "Hello", fetcher as typeof fetch)).toBeUndefined();
  });

  it("serializes downloads across independent stores sharing the same library", async () => {
    const files = new Map<string, Uint8Array>();
    const a = memoryStore(files), b = memoryStore(files);
    const fetcher = vi.fn(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); return new Response(new Uint8Array(fixture())); });
    const [one, two] = await Promise.all([resolveFont(a, ["abeezee"], 400, "tr", "", fetcher as typeof fetch), resolveFont(b, ["abeezee"], 400, "tr", "", fetcher as typeof fetch)]);
    expect(one).toEqual(two);
    expect(one?.id).toBe("abeezee");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it("falls back on unsupported locks, storage errors and lock timeouts", async () => {
    const unsupported = memoryStore(); delete unsupported.compareAndSwap;
    expect(await resolveFont(unsupported, ["abeezee"], 400, "tr", "", vi.fn() as typeof fetch)).toBeUndefined();
    const broken = memoryStore(); broken.get = async () => { throw new Error("store error"); };
    expect(await resolveFont(broken, ["abeezee"], 400, "tr", "", vi.fn() as typeof fetch)).toBeUndefined();
    const busy = memoryStore();
    await busy.put("library/fonts/abeezee/5.3.1/400/download.lock.json", new TextEncoder().encode(JSON.stringify({ pid: process.pid, host: hostname(), startedAt: "now" })), "application/json");
    vi.useFakeTimers();
    try {
      const result = resolveFont(busy, ["abeezee"], 400, "tr", "", vi.fn() as typeof fetch);
      await vi.advanceTimersByTimeAsync(20_001);
      expect(await result).toBeUndefined();
    } finally { vi.useRealTimers(); }
  });
});
