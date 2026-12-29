import { describe, expect, it, vi } from "vitest";
import { fetchVoicePreview, listVoysLityVoices, voicePreviewAllowed, VoysLityBusyError, VoysLityError } from "../src/index.ts";

/* Ses listesi ve örnek dinleme. Gerçek istek yok: fetch sahtedir. */

const KEY = "VL-GIZLI-ANAHTAR";
const PREVIEW = "https://storage.googleapis.com/eleven/ayse.mp3";

const reply = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers });
const listed = (voices: unknown[], extra: Record<string, unknown> = {}) => reply({ status: "success", data: { voices, ...extra } });

describe("VoysLity ses listesi", () => {
  it("yalnız verilen filtreleri gönderir ve ekranın gösterdiği alanları okur", async () => {
    const calls: { url: URL; init: RequestInit }[] = [];
    const fake = vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url: new URL(url), init });
      return listed([
        { voice_id: "ses1", name: "  Ayşe\n‮Hanım ", gender: "female", age: "young", accent: "istanbul", use_case: "narrative_story", description: "d".repeat(400), language: "tr", languages: [{ language: "tr" }, { language: "en" }, {}], preview_url: PREVIEW, usable: true, secret: "x" },
        { voice_id: "ses2", descriptive: "calm", preview_url: "https://evil.example/a.mp3", usable: false, restriction: "PAID" },
        { voice_id: "ses3", name: "Kilitli", restriction: "LOCKED", languages: "bozuk", language: "Türkçe" },
        { voice_id: "bad id", name: "atılır" },
        { voice_id: "ses4", name: " \u200B ", preview_url: 5 },
        null,
      ], { total_count: 240, has_more: true });
    });
    const page = await listVoysLityVoices({ search: "ayşe", language: "tr", gender: "female", age: "young", quality: "famous", useCase: "social_media", sort: "latest", page: 2, pageSize: 20 }, { apiKey: KEY, fetch: fake as never });
    expect(Object.fromEntries(calls[0]!.url.searchParams)).toEqual({ action: "voices", page: "2", page_size: "20", search: "ayşe", language: "tr", gender: "female", age: "young", quality: "famous", use_case: "social_media", sort: "latest" });
    expect(calls[0]!.init.headers).toEqual({ Authorization: `Bearer ${KEY}` });
    expect(calls[0]!.init.redirect).toBe("error");
    expect(page.total).toBe(240);
    expect(page.hasMore).toBe(true);
    expect(page.voices).toHaveLength(4);
    expect(page.voices[3]).toEqual({ id: "ses4", name: "ses4", languages: [], usable: true });
    expect(page.voices[0]).toEqual({ id: "ses1", name: "Ayşe Hanım", gender: "female", age: "young", accent: "istanbul", useCase: "narrative_story", description: "d".repeat(240), languages: ["tr", "en"], previewUrl: PREVIEW, usable: true });
    expect(page.voices[1]).toEqual({ id: "ses2", name: "ses2", description: "calm", languages: [], usable: false, restriction: "paid" });
    expect(page.voices[2]).toMatchObject({ usable: false, restriction: "locked", languages: [] });
  });

  it("filtresiz istek yalnız sayfayı gönderir; sayaç alanları yoksa yazılmaz", async () => {
    let asked = "";
    const page = await listVoysLityVoices({ page: 1, pageSize: 5 }, { apiKey: KEY, fetch: (async (url: string) => { asked = url; return listed([], { total_count: -1 }); }) as never, signal: new AbortController().signal });
    expect(new URL(asked).search).toBe("?action=voices&page=1&page_size=5");
    expect(page).toEqual({ voices: [], hasMore: false });
  });

  it.each([
    [reply("", 401), "key"],
    [reply("", 403), "licence"],
    [reply("", 400), "request"],
    [reply("", 503), "capacity"],
    [reply("", 500), "server"],
    [reply("bozuk"), "answer"],
    [reply({ status: "error", message: `GIZLI ${KEY}` }), "answer"],
    [reply("null"), "answer"],
  ])("hata yanıtı gövdesiz nedene çevrilir (%#)", async (response, reason) => {
    const error = await listVoysLityVoices({ page: 1, pageSize: 5 }, { apiKey: KEY, fetch: (async () => response) as never }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(VoysLityError);
    expect((error as VoysLityError).reason).toBe(reason);
    expect((error as Error).message).not.toContain(KEY);
  });

  it("429'da yeniden denemez, bekleme süresini taşır", async () => {
    const fake = vi.fn(async () => reply("", 429, { "retry-after": "7" }));
    const error = await listVoysLityVoices({ page: 1, pageSize: 5 }, { apiKey: KEY, fetch: fake as never }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(VoysLityBusyError);
    expect((error as VoysLityBusyError).retryAfterMs).toBe(7000);
    expect(fake).toHaveBeenCalledTimes(1);
  });

  it("bağlantı hatası ve zaman aşımı ayrılır", async () => {
    const down = await listVoysLityVoices({ page: 1, pageSize: 5 }, { apiKey: KEY, fetch: (async () => { throw new Error(KEY); }) as never }).catch((e: unknown) => e);
    expect((down as VoysLityError).reason).toBe("network");
    const slow = await listVoysLityVoices({ page: 1, pageSize: 5 }, {
      apiKey: KEY,
      timeoutMs: 5,
      fetch: ((_url: string, init: RequestInit) => new Promise((_resolve, reject) => init.signal!.addEventListener("abort", () => reject(new Error("abort"))))) as never,
    }).catch((e: unknown) => e);
    expect((slow as VoysLityError).reason).toBe("timeout");
  });
});

describe("örnek dinleme", () => {
  it.each([
    "http://storage.googleapis.com/a.mp3",
    "https://storage.googleapis.com.evil.example/a.mp3",
    "https://evil.example/a.mp3",
    "https://user@storage.googleapis.com/a.mp3",
    "https://:pw@storage.googleapis.com/a.mp3",
    "https://storage.googleapis.com:8443/a.mp3",
    "https://127.0.0.1/a.mp3",
    "bozuk adres",
    `https://storage.googleapis.com/${"a".repeat(3000)}`,
    undefined,
  ])("izinli olmayan adrese istek gitmez: %s", async (address) => {
    const fake = vi.fn();
    expect(voicePreviewAllowed(address)).toBe(false);
    expect(await fetchVoicePreview(address as string, { fetch: fake as never })).toBeUndefined();
    expect(fake).not.toHaveBeenCalled();
  });

  const sound = (body: BodyInit | null, type = "audio/mpeg", status = 200, extra: Record<string, string> = {}) => new Response(body, { status, headers: { "content-type": type, ...extra } });
  const ask = (response: Response, maxBytes?: number) => {
    const fake = vi.fn(async () => response);
    return { fake, result: fetchVoicePreview(PREVIEW, { fetch: fake as never, maxBytes, signal: new AbortController().signal }) };
  };

  it("ses dosyasını yönlendirmesiz ve anahtarsız alır", async () => {
    const { fake, result } = ask(sound("abc", "audio/mpeg; charset=x"));
    expect(await result).toEqual({ bytes: new TextEncoder().encode("abc"), mimeType: "audio/mpeg" });
    const [url, init] = fake.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(PREVIEW);
    expect(init.redirect).toBe("error");
    expect(init.headers).toBeUndefined();
  });

  it.each([
    ["ses olmayan içerik", () => sound("<html>", "text/html")],
    ["tür yok", () => new Response(new Uint8Array([1]))],
    ["hata durumu", () => sound("abc", "audio/mpeg", 404)],
    ["bildirilen boy büyük", () => sound("abc", "audio/mpeg", 200, { "content-length": "99" })],
    ["gövde yok", () => sound(null)],
    ["okurken sınır aşılır", () => sound("abcdefgh")],
    ["boş dosya", () => sound("")],
  ])("%s reddedilir", async (_name, response) => {
    expect(await ask(response(), 4).result).toBeUndefined();
  });

  // 29 Ara 2026 gerçek deneme: depo 16 örneğin 5'ini "text/plain" başlığıyla verdi, içerik MP3'tü.
  it.each([
    ["ID3 etiketli, text/plain", "text/plain", [0x49, 0x44, 0x33, 0x04, 0x00]],
    ["çıplak MP3 karesi, application/octet-stream", "application/octet-stream", [0xff, 0xfb, 0x90, 0x00]],
  ])("türü yanlış yazılmış MP3 kabul edilir: %s", async (_name, type, head) => {
    expect(await ask(sound(new Uint8Array(head), type)).result).toEqual({ bytes: new Uint8Array(head), mimeType: "audio/mpeg" });
  });

  it.each([
    ["düz metin", "text/plain", new TextEncoder().encode("merhaba")],
    ["UTF-16 metin", "text/plain", new Uint8Array([0xff, 0xfe, 0x61, 0x00])],
    ["tek bayt", "text/plain", new Uint8Array([0xff])],
    ["HTML başlığıyla MP3", "text/html", new Uint8Array([0x49, 0x44, 0x33])],
  ])("ses olmayan reddedilir: %s", async (_name, type, bytes) => {
    expect(await ask(sound(bytes, type)).result).toBeUndefined();
  });

  it("bağlantı hatası undefined döndürür", async () => {
    expect(await fetchVoicePreview(PREVIEW, { fetch: (async () => { throw new Error("x"); }) as never, timeoutMs: 100 })).toBeUndefined();
  });
});
