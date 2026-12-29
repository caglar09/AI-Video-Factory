import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemStore } from "../../../../packages/pipeline/test/pipeline-harness.ts";

/* VoysLity ses uçları: liste, ad ve örnek. Gerçek istek yok: global fetch sahtedir. */

const deps = vi.hoisted(() => ({ store: undefined as unknown, env: {} as Record<string, string | undefined> }));
vi.mock("server-only", () => ({}));
vi.mock("../../src/lib/server.ts", () => ({ store: () => deps.store, studioConfigState: () => ({ effectiveEnv: deps.env }) }));

const list = await import("../../src/app/api/voices/voyslity/route.ts");
const names = await import("../../src/app/api/voices/voyslity/names/route.ts");
const preview = await import("../../src/app/api/voices/voyslity/preview/route.ts");
const lib = await import("../../src/lib/voyslity-voices.ts");

const KEY = "VL-GIZLI-ANAHTAR";
const PREVIEW = "https://storage.googleapis.com/eleven/ayse.mp3";
const ORIGIN = "http://localhost:3100";

const voice = (id: string, over: Record<string, unknown> = {}) => ({ voice_id: id, name: `Ad ${id}`, preview_url: PREVIEW, usable: true, ...over });
const listed = (voices: unknown[] = [voice("ses1")]) => new Response(JSON.stringify({ status: "success", data: { voices, total_count: voices.length, has_more: false } }));
let upstream: ReturnType<typeof vi.fn>;
let store: MemStore;

const get = (route: { GET: (req: Request) => Promise<Response> }, path: string, headers: Record<string, string> = {}) => route.GET(new Request(`${ORIGIN}${path}`, { headers }));
const ask = (query = "") => get(list, `/api/voices/voyslity${query}`);

beforeEach(() => {
  lib.resetVoiceLibrary();
  store = new MemStore();
  deps.store = store;
  deps.env = { VOYSLITY_API_KEY: ` ${KEY} ` };
  upstream = vi.fn(async (url: string) => (url.startsWith("https://api.voyslity.com") ? listed() : new Response("MP3!", { headers: { "content-type": "audio/mpeg" } })));
  vi.stubGlobal("fetch", upstream);
});
afterEach(() => vi.unstubAllGlobals());

describe("ses listesi ucu", () => {
  it("yalnız ekranın alanlarını verir: anahtar ve örnek adresi yanıtta yoktur", async () => {
    const res = await ask("?search=%20ay%20&language=tr&gender=female&age=old&quality=professional&useCase=conversational&sort=most_users&page=2");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const text = await res.text();
    expect(text).not.toContain(KEY);
    expect(text).not.toContain("googleapis");
    expect(JSON.parse(text)).toEqual({ voices: [{ id: "ses1", name: "Ad ses1", languages: [], preview: true, usable: true }], total: 1, hasMore: false });
    const sent = new URL(upstream.mock.calls[0]![0] as string);
    expect(Object.fromEntries(sent.searchParams)).toEqual({ action: "voices", page: "2", page_size: "20", search: "ay", language: "tr", gender: "female", age: "old", quality: "professional", use_case: "conversational", sort: "most_users" });
  });

  it.each(["?language=xx", "?gender=other", "?sort=random", "?page=0", "?page=1.5", "?page=501", `?search=${"a".repeat(101)}`, "?search=a%00b", "?url=https://evil.example", "?language=tr&language=en"])("izin listesi dışındaki sorgu servise gitmez: %s", async (query) => {
    const res = await ask(query);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ code: "filter" });
    expect(upstream).not.toHaveBeenCalled();
  });

  it("anahtar yoksa istek gitmez; başka sitenin isteği reddedilir", async () => {
    expect((await get(list, "/api/voices/voyslity", { "sec-fetch-site": "cross-site" })).status).toBe(403);
    deps.env = { VOYSLITY_API_KEY: "  " };
    const res = await ask();
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ code: "noKey" });
    deps.env = {};
    expect((await ask()).status).toBe(409);
    expect(upstream).not.toHaveBeenCalled();
  });

  it.each([
    [401, 502, "key"],
    [403, 502, "licence"],
    [400, 400, "filter"],
    [503, 502, "unavailable"],
  ])("servisin %s yanıtı gövdesiz koda çevrilir", async (status, ours, code) => {
    upstream.mockResolvedValueOnce(new Response(`GIZLI ${KEY}`, { status }));
    const res = await ask();
    expect(res.status).toBe(ours);
    expect(await res.json()).toEqual({ code });
  });

  it("beklenmeyen hata da servis yanıt vermiyor sayılır", async () => {
    deps.store = { get: async () => null, put: async () => "" };
    upstream.mockImplementationOnce(() => { throw new TypeError("x"); });
    expect(await (await ask()).json()).toEqual({ code: "unavailable" });
  });

  it("servisin 429'u: bekleme süresi verilir ve dolana kadar yeni istek gitmez", async () => {
    upstream.mockResolvedValueOnce(new Response("", { status: 429, headers: { "retry-after": "30" } }));
    const res = await ask();
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("30");
    expect(await res.json()).toEqual({ code: "busy", retryAfter: 30 });
    expect((await ask("?page=2")).status).toBe(429);
    expect(upstream).toHaveBeenCalledTimes(1);
  });

  it("Retry-After'sız 429 bir dakika bekletir", async () => {
    upstream.mockResolvedValueOnce(new Response("", { status: 429 }));
    expect(await (await ask()).json()).toEqual({ code: "busy", retryAfter: 60 });
  });
});

describe("kota ve önbellek", () => {
  const filters = { search: "", language: "", gender: "", age: "", quality: "", useCase: "", sort: "" };
  let clock = 1_000_000;
  const deps_ = () => ({ apiKey: KEY, store, fetch: upstream as unknown as typeof fetch, now: () => clock });

  it("aynı sorgu önbellekten gelir, süresi dolunca yeniden sorulur", async () => {
    await lib.searchVoices(filters, 1, deps_());
    await lib.searchVoices(filters, 1, deps_());
    expect(upstream).toHaveBeenCalledTimes(1);
    clock += lib.LIST_CACHE_MS;
    await lib.searchVoices(filters, 1, deps_());
    expect(upstream).toHaveBeenCalledTimes(2);
  });

  it("aynı anda gelen aynı sorgu tek istek olur", async () => {
    await Promise.all([lib.searchVoices(filters, 1, deps_()), lib.searchVoices(filters, 1, deps_())]);
    expect(upstream).toHaveBeenCalledTimes(1);
  });

  it("dakikada en çok on liste isteği gider; kalan pay seslendirmeye kalır", async () => {
    for (let page = 1; page <= lib.LIST_PER_MINUTE; page++) await lib.searchVoices(filters, page, deps_());
    await expect(lib.searchVoices(filters, 99, deps_())).rejects.toMatchObject({ reason: "busy", retryAfterMs: 60_000 });
    expect(upstream).toHaveBeenCalledTimes(lib.LIST_PER_MINUTE);
    // Önbellekteki sayfa sınırdayken de verilir.
    await lib.searchVoices(filters, 1, deps_());
    clock += 60_000;
    await lib.searchVoices(filters, 99, deps_());
    expect(upstream).toHaveBeenCalledTimes(lib.LIST_PER_MINUTE + 1);
  });

  it("anahtar değişince eski anahtarın listesi verilmez", async () => {
    await lib.searchVoices(filters, 1, deps_());
    await lib.searchVoices(filters, 1, { ...deps_(), apiKey: "baska" });
    expect(upstream).toHaveBeenCalledTimes(2);
  });

  it("önbellek sınırlıdır: en eski sayfa düşer", async () => {
    for (let page = 1; page <= 101; page++) {
      clock += 7000;
      await lib.searchVoices(filters, page, deps_());
    }
    clock += 7000;
    await lib.searchVoices(filters, 101, deps_());
    expect(upstream).toHaveBeenCalledTimes(101);
    // 700 sn geçti: süre de dolduğundan ilk sayfa yeniden sorulur.
    await lib.searchVoices(filters, 1, deps_());
    expect(upstream).toHaveBeenCalledTimes(102);
  });
});

describe("ses adları", () => {
  const nameOf = async (ids: string) => (await (await get(names, `/api/voices/voyslity/names?ids=${ids}`)).json()) as { names: Record<string, string> };

  it("listede görülen adları saklar; bilinmeyen kimlik yanıtta yoktur", async () => {
    await ask();
    upstream.mockClear();
    expect(await nameOf("ses1,yok,,__proto__")).toEqual({ names: { ses1: "Ad ses1" } });
    expect((await (await get(names, "/api/voices/voyslity/names")).json())).toEqual({ names: {} });
    expect(upstream).not.toHaveBeenCalled();
  });

  it("bozuk ya da eski biçimli kayıt boş sayılır ve yeniden yazılır", async () => {
    for (const saved of ["bozuk{", "{}", JSON.stringify({ voices: { a: { name: 5 }, b: null, c: { name: "C" } } })]) {
      await store.put(lib.KNOWN_VOICES_KEY, new TextEncoder().encode(saved));
      expect((await nameOf("a,b")).names).toEqual({});
    }
    expect((await nameOf("c")).names).toEqual({ c: "C" });
    await ask();
    expect((await nameOf("c,ses1")).names).toEqual({ c: "C", ses1: "Ad ses1" });
  });

  it("kayıt sınırlıdır: en eski adlar düşer", async () => {
    const old = Object.fromEntries(Array.from({ length: lib.KNOWN_VOICES_MAX }, (_, i) => [`v${i}`, { name: `N${i}` }]));
    await store.put(lib.KNOWN_VOICES_KEY, new TextEncoder().encode(JSON.stringify({ voices: old })));
    await ask();
    expect((await nameOf("v0,v1,ses1")).names).toEqual({ v1: "N1", ses1: "Ad ses1" });
  });

  it("örneği olmayan sesin yalnız adı saklanır", async () => {
    upstream.mockResolvedValueOnce(listed([voice("sessiz", { preview_url: undefined })]));
    expect(await (await ask()).json()).toMatchObject({ voices: [{ id: "sessiz", preview: false }] });
    expect(store.json(lib.KNOWN_VOICES_KEY)).toEqual({ voices: { sessiz: { name: "Ad sessiz" } } });
  });

  it("boş liste kayda dokunmaz", async () => {
    upstream.mockResolvedValueOnce(listed([]));
    await ask();
    expect(store.map.has(lib.KNOWN_VOICES_KEY)).toBe(false);
  });

  it("yazma yarışında yeniden dener; yazılamazsa liste yine gelir", async () => {
    const real = store.compareAndSwap.bind(store);
    const swap = vi.spyOn(store, "compareAndSwap").mockResolvedValueOnce(false).mockImplementation(real);
    await ask();
    expect(swap).toHaveBeenCalledTimes(2);
    swap.mockResolvedValue(false);
    expect((await ask("?page=2")).status).toBe(200);
    expect(swap).toHaveBeenCalledTimes(5);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    swap.mockRejectedValue(new Error("disk"));
    expect((await ask("?page=3")).status).toBe(200);
    swap.mockRejectedValue("disk");
    expect((await ask("?page=4")).status).toBe(200);
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  it("karşılaştırmalı yazma bilmeyen depoda düz yazar", async () => {
    const plain = { get: (key: string) => store.get(key), put: vi.fn((key: string, bytes: Uint8Array) => store.put(key, bytes)) };
    deps.store = plain;
    await ask();
    expect(plain.put).toHaveBeenCalledTimes(1);
    expect((await nameOf("ses1")).names).toEqual({ ses1: "Ad ses1" });
  });
});

describe("örnek dinleme ucu", () => {
  const listen = (id: string, headers: Record<string, string> = {}) => get(preview, `/api/voices/voyslity/preview?id=${id}`, headers);

  it("yalnız listede görülen sesin örneğini verir; ikinci dinleme bellekten gelir", async () => {
    await ask();
    upstream.mockClear();
    const res = await listen("ses1");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("audio/mpeg");
    expect(res.headers.get("content-length")).toBe("4");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await res.text()).toBe("MP3!");
    expect(await (await listen("ses1")).text()).toBe("MP3!");
    expect(upstream).toHaveBeenCalledTimes(1);
    expect(upstream.mock.calls[0]![0]).toBe(PREVIEW);
  });

  it("parça isteklerini karşılar", async () => {
    await ask();
    const part = await listen("ses1", { range: "bytes=1-2" });
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe("bytes 1-2/4");
    expect(await part.text()).toBe("P3");
    const rest = await listen("ses1", { range: "bytes=2-" });
    expect(await rest.text()).toBe("3!");
    expect((await listen("ses1", { range: "bytes=1-99" })).headers.get("content-range")).toBe("bytes 1-3/4");
    expect((await listen("ses1", { range: "bytes=9-" })).status).toBe(416);
    expect((await listen("ses1", { range: "bytes=3-1" })).status).toBe(416);
  });

  it("sunucu yeniden başlasa da saklanan adresten dinlenir", async () => {
    await ask();
    lib.resetVoiceLibrary();
    expect((await listen("ses1")).status).toBe(200);
  });

  it("bilinmeyen kimlik, adres gönderme, izinli olmayan kayıtlı adres ve alınamayan dosya 404'tür", async () => {
    await store.put(lib.KNOWN_VOICES_KEY, new TextEncoder().encode(JSON.stringify({ voices: { kotu: { name: "K", preview: "https://evil.example/a.mp3" }, adsiz: { name: "A" } } })));
    for (const id of ["yok", "kotu", "adsiz", encodeURIComponent(PREVIEW), ""]) expect((await listen(id)).status).toBe(404);
    expect((await get(preview, "/api/voices/voyslity/preview")).status).toBe(404);
    expect(upstream).not.toHaveBeenCalled();
    lib.resetVoiceLibrary();
    await ask();
    upstream.mockResolvedValueOnce(new Response("", { status: 500 }));
    expect((await listen("ses1")).status).toBe(404);
    // Başarısızlık saklanmaz: sonraki basışta yeniden denenir.
    expect((await listen("ses1")).status).toBe(200);
  });

  it("başka sitenin isteği reddedilir", async () => {
    expect((await listen("ses1", { "sec-fetch-site": "cross-site" })).status).toBe(403);
  });
});
