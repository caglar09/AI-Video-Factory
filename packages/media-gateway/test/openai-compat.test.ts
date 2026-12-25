import { cacheEntryKey } from "../src/gateway.ts";
import { InMemoryLedger, MediaGateway, SubmittedJobError, UnknownResultError } from "../src/index.ts";
import { MemStore } from "../../pipeline/test/pipeline-harness.ts";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  formatText,
  isLocalizedError,
  openaiSecretKey,
  resetRuntimeEnv,
  setRuntimeEnv,
  type OpenAiProviderConfig,
} from "@ys/core";
import {
  buildOpenAiCompatProviders,
  clearOpenAiTtsFormatCache,
  ContentRejectedError,
  createProvidersFromEnv,
  OPENAI_IMAGE_TIMEOUT_MS,
  OPENAI_TTS_MAX_RESPONSE_BYTES,
  OPENAI_TTS_TIMEOUT_MS,
  OpenAiCompatI2IAdapter,
  OpenAiCompatImageAdapter,
  OpenAiCompatTtsAdapter,
  probeOpenAiModels,
  rankProviders,
  type ProviderAdapter,
} from "../src/index.ts";

const dirs: string[] = [];
const emptyComfy = () => {
  const d = mkdtempSync(join(tmpdir(), "ys-oa-comfy-"));
  dirs.push(d);
  return d;
};

afterEach(() => {
  clearOpenAiTtsFormatCache();
  resetRuntimeEnv();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const jsonRes = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

function mockFetch(handler: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit; headers: Record<string, string> }[] = [];
  const fn = (async (input: string | URL | Request, init?: RequestInit) => {
    const rawHeaders = (init?.headers ?? {}) as Record<string, string>;
    calls.push({ url: String(input), init: init ?? {}, headers: rawHeaders });
    return handler(String(input), init ?? {});
  }) as typeof fetch;
  return { fetch: fn, calls };
}

const localInstance = (overrides: Partial<OpenAiProviderConfig> = {}): OpenAiProviderConfig => ({
  id: "local-oa",
  label: "Local OA",
  baseUrl: "http://localhost:11434/v1",
  enabled: true,
  capabilities: { chat: true, t2i: true, tts: true },
  models: { chat: ["qwen2.5"], t2i: "flux-dev", tts: "kokoro", ttsVoice: "alloy" },
  billing: { kind: "free" },
  qualityPrior: 0.8,
  ...overrides,
});

const remotePaidInstance = (overrides: Partial<OpenAiProviderConfig> = {}): OpenAiProviderConfig => ({
  id: "openai-main",
  label: "OpenAI",
  baseUrl: "https://api.openai.com",
  enabled: true,
  capabilities: { t2i: true, tts: true },
  models: { t2i: "gpt-image-1", tts: "gpt-4o-mini-tts", ttsVoice: "nova" },
  billing: { kind: "paid", t2iPerImage: 40_000, ttsPer1kChars: 15_000 },
  qualityPrior: 0.85,
  ...overrides,
});

describe("OpenAiCompatImageAdapter (t2i)", () => {
  it("holds a paid generation when its returned image cannot be downloaded", async () => {
    const request = mockFetch((url) => {
      if (url.endsWith("/image")) throw new Error("download failed");
      return jsonRes({ data: [{ url: "https://api.openai.com/image" }] });
    });
    const first = new OpenAiCompatImageAdapter(remotePaidInstance(), "first", { resolveHost: async () => ["104.18.7.192"] });
    const second = new OpenAiCompatImageAdapter(remotePaidInstance({ id: "second" }), "second", { resolveHost: async () => ["104.18.7.192"] });
    const ledger = new InMemoryLedger();
    const gateway = new MediaGateway({ providers: [first, second], store: new MemStore(), ledger, fetch: request.fetch });
    const req = { capability: "t2i" as const, quality: "standard" as const, prompt: "cat" };
    const run = { policy: { tier: "standard" as const, order: [first.id, second.id] }, episodeId: "e1", stage: "photo", refId: "1", holdUnknown: true, budgetCapMicros: 1_000_000 };
    await expect(gateway.generate(req, run)).rejects.toBeInstanceOf(UnknownResultError);
    await expect(gateway.generate(req, run)).rejects.toBeInstanceOf(UnknownResultError);
    expect(request.calls.filter((call) => call.init.method === "POST")).toHaveLength(1);
    expect(ledger.entries).toHaveLength(1);
    expect(ledger.entries[0]!.estimateMicros).toBe(40_000);
  });
  it("generates images from b64_json and falls back to safe url download", async () => {
    const b64 = Buffer.from([1, 2, 3, 4]).toString("base64");
    const m1 = mockFetch(() => jsonRes({ data: [{ b64_json: b64 }] }));
    const inst = localInstance();
    const adapter = new OpenAiCompatImageAdapter(inst, "flux-dev");

    expect(adapter.id).toBe("openai:local-oa:flux-dev");
    expect(adapter.verified).toBe(false);
    expect(adapter.local).toBe(true);
    expect(adapter.billing).toBe("free");
    expect(adapter.price).toEqual({ unit: "free" });
    expect(adapter.qualityPrior).toBe(0.8);

    // Anahtar yokken Authorization başlığı gönderilmez.
    const res1 = await adapter.generate({ capability: "t2i", quality: "standard", prompt: "cat", aspectRatio: "1:1" }, { fetch: m1.fetch });
    expect([...res1.files[0]!.bytes]).toEqual([1, 2, 3, 4]);
    expect(res1.files[0]!.mimeType).toBe("image/png");
    expect(m1.calls[0]!.url).toBe("http://localhost:11434/v1/images/generations");
    expect(m1.calls[0]!.headers.Authorization).toBeUndefined();

    // url fallback: indirme de safeOpenAiNodeFetch üzerinden geçer ve Authorization sadece key varsa eklenir.
    setRuntimeEnv({ [openaiSecretKey("openai-main")]: "sk-test-secret" });
    const m2 = mockFetch((url) =>
      url.endsWith("/out.webp")
        ? new Response(new Uint8Array([9, 8]), { headers: { "content-type": "image/webp" } })
        : jsonRes({ data: [{ url: "https://api.openai.com/files/out.webp" }] }),
    );
    const remote = new OpenAiCompatImageAdapter(remotePaidInstance(), "gpt-image-1", {
      resolveHost: async () => ["104.18.7.192"],
    });
    expect(remote.local).toBe(false);
    expect(remote.billing).toBe("paid");
    expect(remote.price).toEqual({ unit: "per_output", usd: 0.04 });

    const res2 = await remote.generate({ capability: "t2i", quality: "hero", prompt: "dog" }, { fetch: m2.fetch });
    expect(res2.files[0]).toEqual({ bytes: new Uint8Array([9, 8]), mimeType: "image/webp" });
    expect(m2.calls[0]!.headers.Authorization).toBe("Bearer sk-test-secret");
    expect(m2.calls[1]!.url).toBe("https://api.openai.com/files/out.webp");

    // application/octet-stream veya content-type olmayan URL yanıtı image/png olarak kabul edilir.
    const m3 = mockFetch((url) =>
      url.endsWith("/raw")
        ? new Response(new Uint8Array([5]), { headers: { "content-type": "application/octet-stream" } })
        : jsonRes({ data: [{ url: "http://localhost:11434/raw" }] }),
    );
    const res3 = await adapter.generate({ capability: "t2i", quality: "draft", prompt: "x" }, { fetch: m3.fetch });
    expect(res3.files[0]!.mimeType).toBe("image/png");

    const m4 = mockFetch((url) =>
      url.endsWith("/noct")
        ? new Response(new Uint8Array([6]))
        : jsonRes({ data: [{ url: "http://localhost:11434/noct" }] }),
    );
    const res4 = await adapter.generate({ capability: "t2i", quality: "draft", prompt: "x" }, { fetch: m4.fetch });
    expect(res4.files[0]!.mimeType).toBe("image/png");

    // YS_ALLOWED_REMOTE_HOSTS env üzerinden okunur ve paid billing fiyat yoksa 0'a düşer.
    setRuntimeEnv({ YS_ALLOWED_REMOTE_HOSTS: "custom.oa.internal" });
    const customHostAdapter = new OpenAiCompatImageAdapter(
      remotePaidInstance({ baseUrl: "https://custom.oa.internal", billing: { kind: "paid" } }),
      "img-0",
      { resolveHost: async () => ["104.18.7.192"] },
    );
    expect(customHostAdapter.price).toEqual({ unit: "unknown" });
    expect(customHostAdapter.billing).toBe("paid");
    const m5 = mockFetch(() => jsonRes({ data: [{ b64_json: b64 }] }));
    await customHostAdapter.generate({ capability: "t2i", quality: "draft", prompt: "ok" }, { fetch: m5.fetch });
    expect(m5.calls[0]!.url).toBe("https://custom.oa.internal/v1/images/generations");
  });

  it("rejects 4xx/5xx without leaking prompt echo, bad JSON, missing data, bad mime, and oversize", async () => {
    const adapter = new OpenAiCompatImageAdapter(localInstance(), "flux-dev", { maxResponseBytes: 64 });

    // 500 yanıtında prompt yankısı hata mesajına sızmaz.
    const err500 = await adapter
      .generate(
        { capability: "t2i", quality: "standard", prompt: "SECRET_PROMPT_TEXT" },
        {
          fetch: mockFetch(() =>
            new Response('prompt: SECRET_PROMPT_TEXT failed at upstream', { status: 502 }),
          ).fetch,
        },
      )
      .catch((e) => e);
    expect(isLocalizedError(err500)).toBe(true);
    const msg500 = formatText("en", err500.text);
    expect(msg500).toContain("502");
    expect(msg500).not.toContain("SECRET_PROMPT_TEXT");

    // Bad JSON
    await expect(
      adapter.generate(
        { capability: "t2i", quality: "draft", prompt: "x" },
        { fetch: mockFetch(() => new Response("{bad", { status: 200 })).fetch },
      ),
    ).rejects.toMatchObject({ text: { key: "gw.openai.badJson" } });

    // Missing / empty data (error string, error object, empty array)
    await expect(
      adapter.generate(
        { capability: "t2i", quality: "draft", prompt: "x" },
        { fetch: mockFetch(() => jsonRes({ error: { message: "quota reached" } })).fetch },
      ),
    ).rejects.toBeInstanceOf(ContentRejectedError);
    await expect(
      adapter.generate(
        { capability: "t2i", quality: "draft", prompt: "x" },
        { fetch: mockFetch(() => jsonRes({ data: [] })).fetch },
      ),
    ).rejects.toBeInstanceOf(ContentRejectedError);

    // Bad download MIME & empty downloaded bytes
    await expect(
      adapter.generate(
        { capability: "t2i", quality: "draft", prompt: "x" },
        {
          fetch: mockFetch((u) =>
            u.endsWith("/bad")
              ? new Response("<html/>", { headers: { "content-type": "text/html" } })
              : jsonRes({ data: [{ url: "http://localhost:11434/bad" }] }),
          ).fetch,
        },
      ),
    ).rejects.toBeInstanceOf(SubmittedJobError);

    await expect(
      adapter.generate(
        { capability: "t2i", quality: "draft", prompt: "x" },
        {
          fetch: mockFetch((u) =>
            u.endsWith("/empty")
              ? new Response(new Uint8Array([]), { headers: { "content-type": "image/png" } })
              : jsonRes({ data: [{ url: "http://localhost:11434/empty" }] }),
          ).fetch,
        },
      ),
    ).rejects.toBeInstanceOf(SubmittedJobError);

    // Oversize response
    await expect(
      adapter.generate(
        { capability: "t2i", quality: "draft", prompt: "x" },
        { fetch: mockFetch(() => new Response("x".repeat(200), { status: 200 })).fetch },
      ),
    ).rejects.toMatchObject({ text: { key: "api.config.openaiResponseTooLarge" } });
  });
});

describe("OpenAiCompatTtsAdapter (tts)", () => {
  it("requests wav, accepts wav and mp3, and maps paid pricing per 1k chars", async () => {
    const mWav = mockFetch(() => new Response(new Uint8Array([82, 73, 70, 70]), { headers: { "content-type": "audio/wav" } }));
    const localTts = new OpenAiCompatTtsAdapter(localInstance(), "kokoro");
    expect(localTts.id).toBe("openai:local-oa:kokoro");
    expect(localTts.verified).toBe(false);
    expect(localTts.local).toBe(true);
    expect(localTts.price).toEqual({ unit: "free" });

    const wavRes = await localTts.generate({ capability: "tts", quality: "standard", text: "Merhaba" }, { fetch: mWav.fetch });
    expect(wavRes.files[0]).toEqual({ bytes: new Uint8Array([82, 73, 70, 70]), mimeType: "audio/wav" });
    expect(JSON.parse(String(mWav.calls[0]!.init.body))).toEqual({
      model: "kokoro",
      input: "Merhaba",
      voice: "alloy",
      response_format: "wav",
    });

    // MP3 header ve MIME kabul edilir; paid fiyatlandırma per_1k_chars olarak eşlenir.
    const mMp3 = mockFetch(() => new Response(new Uint8Array([0x49, 0x44, 0x33, 1]), { headers: { "content-type": "audio/mpeg" } }));
    const paidTts = new OpenAiCompatTtsAdapter(remotePaidInstance(), "gpt-4o-mini-tts", {
      resolveHost: async () => ["104.18.7.192"],
    });
    expect(paidTts.billing).toBe("paid");
    expect(paidTts.price).toEqual({ unit: "per_1k_chars", usd: 0.015 });

    // Bölüm girdisinden gelen yabancı voiceId görmezden gelinir; her zaman instance.models.ttsVoice gönderilir.
    const mp3Res = await paidTts.generate(
      { capability: "tts", quality: "standard", text: "Hi", voiceId: "elevenlabs-Rachel" },
      { fetch: mMp3.fetch },
    );
    expect(mp3Res.files[0]!.mimeType).toBe("audio/mpeg");
    expect(JSON.parse(String(mMp3.calls[0]!.init.body)).voice).toBe("nova");

    // octet-stream içinde ID3 / MPEG frame veya varsayılan wav tespiti
    const mId3Mp3 = mockFetch(() => new Response(new Uint8Array([0x49, 0x44, 0x33, 0x04]), { headers: { "content-type": "application/octet-stream" } }));
    expect((await localTts.generate({ capability: "tts", quality: "draft", text: "x" }, { fetch: mId3Mp3.fetch })).files[0]!.mimeType).toBe("audio/mpeg");

    const mOctetMp3 = mockFetch(() => new Response(new Uint8Array([0xff, 0xfb, 0x90, 0x00]), { headers: { "content-type": "application/octet-stream" } }));
    expect((await localTts.generate({ capability: "tts", quality: "draft", text: "x" }, { fetch: mOctetMp3.fetch })).files[0]!.mimeType).toBe("audio/mpeg");

    const mOctetWav = mockFetch(() => new Response(new Uint8Array([1, 2, 3, 4])));
    expect((await localTts.generate({ capability: "tts", quality: "draft", text: "x" }, { fetch: mOctetWav.fetch })).files[0]!.mimeType).toBe("audio/wav");

    const paidNoPriceTts = new OpenAiCompatTtsAdapter(remotePaidInstance({ billing: { kind: "paid" } }), "m");
    expect(paidNoPriceTts.price).toEqual({ unit: "unknown" });
    expect(paidNoPriceTts.billing).toBe("paid");
  });

  it("exposes the voice as cache salt, empty string when no voice is set", () => {
    expect(new OpenAiCompatTtsAdapter(localInstance(), "kokoro").cacheSalt).toBe("alloy");
    expect(new OpenAiCompatTtsAdapter(localInstance({ models: { tts: "kokoro" } }), "kokoro").cacheSalt).toBe("");
  });

  it("keeps the real error and adds a voice hint on 400/422 when the voice is empty", async () => {
    const noVoice = new OpenAiCompatTtsAdapter(localInstance({ models: { tts: "kokoro" } }), "kokoro");
    const withVoice = new OpenAiCompatTtsAdapter(localInstance(), "kokoro");
    const req = { capability: "tts", quality: "draft", text: "hi" } as const;
    const bodies: Array<[number, string, BodyInit, string]> = [
      [400, "json", JSON.stringify({ error: "voice is required" }), "voice is required"],
      [400, "text", "voice is required", "voice is required"],
      [422, "fastapi", JSON.stringify({ detail: [{ type: "missing", loc: ["body", "voice"], msg: "Field required" }] }), "Field required"],
    ];
    for (const [status, , body, expected] of bodies) {
      const err = await noVoice.generate(req, { fetch: mockFetch(() => new Response(body, { status })).fetch }).catch((e: unknown) => e);
      const text = formatText("en", (err as { text: never }).text);
      expect(text).toContain(`HTTP ${status}`);
      expect(text).toContain(expected);
      expect(text).toContain("The voice is empty");
      expect(formatText("tr", (err as { text: never }).text)).toContain("Ses kimliği boş");
      // Ses kimliği doluysa ipucu eklenmez.
      const plain = await withVoice.generate(req, { fetch: mockFetch(() => new Response(body, { status })).fetch }).catch((e: unknown) => e);
      expect(formatText("en", (plain as { text: never }).text)).not.toContain("The voice is empty");
    }
    // 400/422 dışındaki hatalar değişmez.
    const err500 = await noVoice.generate(req, { fetch: mockFetch(() => new Response("boom", { status: 500 })).fetch }).catch((e: unknown) => e);
    expect(formatText("en", (err500 as { text: never }).text)).not.toContain("The voice is empty");
    // Gövdesiz 400 için HTTP kodu ve ses ipucu korunur.
    const empty = await noVoice.generate(req, { fetch: mockFetch(() => new Response("", { status: 400 })).fetch }).catch((e: unknown) => e);
    expect(formatText("en", (empty as { text: never }).text)).toContain("The voice is empty");
  });

  it("videoda seçilen sesi gönderir; seçim boşsa karttaki sesi değil sunucunun varsayılanını kullanır", async () => {
    const tts = new OpenAiCompatTtsAdapter(localInstance(), "kokoro");
    const audio = () => new Response(new Uint8Array([1, 2, 3, 4]), { headers: { "content-type": "audio/wav" } });
    const body = async (extra: { voiceId?: string; voicePinned?: true }) => {
      const m = mockFetch(audio);
      await tts.generate({ capability: "tts", quality: "draft", text: "hi", ...extra }, { fetch: m.fetch });
      return JSON.parse(String(m.calls[0]!.init.body)) as { voice?: string };
    };
    expect((await body({ voiceId: "george" })).voice).toBe("alloy");
    expect((await body({ voiceId: "nova", voicePinned: true })).voice).toBe("nova");
    expect(await body({ voicePinned: true })).not.toHaveProperty("voice");
    // Seçimde ipucu "Sesi değiştir" bölümünü gösterir.
    const err = await tts.generate({ capability: "tts", quality: "draft", text: "hi", voicePinned: true }, { fetch: mockFetch(() => new Response("x", { status: 400 })).fetch }).catch((e: unknown) => e);
    expect(formatText("en", (err as { text: never }).text)).toContain("Change the voice");
    expect(cacheEntryKey(tts)).toBe(`${tts.id}#alloy`);
    expect(cacheEntryKey(tts, true)).toBe(tts.id);
    expect(cacheEntryKey({ id: "local:say", cacheSalt: "r=200" }, true)).toBe("local:say#r=200");
  });

  it("validates TTS text/voice and rejects empty, non-audio, 4xx/5xx and oversize responses", async () => {
    const tts = new OpenAiCompatTtsAdapter(localInstance(), "kokoro", { maxResponseBytes: 64 });
    const noVoice = new OpenAiCompatTtsAdapter(localInstance({ models: { tts: "kokoro" } }), "kokoro");

    await expect(tts.generate({ capability: "tts", quality: "draft", text: "  " }, { fetch: mockFetch(() => new Response()).fetch })).rejects.toMatchObject({
      text: { key: "gw.openai.missingText" },
    });
    // Ses kimliği boşsa istekte `voice` alanı hiç yer almaz (sunucu modelin varsayılan sesini seçer).
    const mNoVoice = mockFetch(() => new Response(new Uint8Array([1, 2, 3, 4]), { headers: { "content-type": "audio/wav" } }));
    await noVoice.generate({ capability: "tts", quality: "draft", text: "hi" }, { fetch: mNoVoice.fetch });
    expect(JSON.parse(String(mNoVoice.calls[0]!.init.body))).toEqual({ model: "kokoro", input: "hi", response_format: "wav" });
    await expect(
      tts.generate({ capability: "tts", quality: "draft", text: "hi" }, { fetch: mockFetch(() => new Response(new Uint8Array([]))).fetch }),
    ).rejects.toMatchObject({ text: { key: "gw.openai.noAudio" } });
    await expect(
      tts.generate(
        { capability: "tts", quality: "draft", text: "hi" },
        { fetch: mockFetch(() => jsonRes({ ok: false })).fetch },
      ),
    ).rejects.toMatchObject({ text: { key: "gw.openai.noAudio" } });
    await expect(
      tts.generate(
        { capability: "tts", quality: "draft", text: "hi" },
        { fetch: mockFetch(() => jsonRes({ error: { message: "bad voice" } }, 400)).fetch },
      ),
    ).rejects.toMatchObject({ text: { key: "gw.openai.httpError" } });
    await expect(
      tts.generate(
        { capability: "tts", quality: "draft", text: "hi" },
        { fetch: mockFetch(() => new Response(new Uint8Array(100), { headers: { "content-type": "audio/wav" } })).fetch },
      ),
    ).rejects.toMatchObject({ text: { key: "api.config.openaiResponseTooLarge" } });
  });
});

describe("probeOpenAiModels, key rotation, router ranking and registry wiring", () => {
  it("probes GET /v1/models via safeOpenAiNodeFetch and handles malformed payloads", async () => {
    const m = mockFetch(() => jsonRes({ data: [null, { id: " gpt-4o " }, { id: "gpt-4o" }, { id: "" }, { nope: 1 }] }));
    const ids = await probeOpenAiModels(localInstance(), { fetchFn: m.fetch });
    expect(ids).toEqual(["gpt-4o"]);
    expect(m.calls[0]!.url).toBe("http://localhost:11434/v1/models");
    expect(m.calls[0]!.headers.Authorization).toBeUndefined();

    const mAuth = mockFetch(() => jsonRes({ nope: [] }));
    expect(await probeOpenAiModels(localInstance(), { fetchFn: mAuth.fetch, apiKey: "sk-probe" })).toEqual([]);
    expect(mAuth.calls[0]!.headers.Authorization).toBe("Bearer sk-probe");

    await expect(
      probeOpenAiModels(localInstance(), { fetchFn: mockFetch(() => new Response("bad", { status: 200 })).fetch }),
    ).rejects.toMatchObject({ text: { key: "gw.openai.badJson" } });

    // Gerçek lokal sunucu üzerinden loopback safeOpenAiNodeFetch doğrulaması
    const srv = createServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: [{ id: "local-model-1" }] }));
    });
    await new Promise<void>((resolve) => srv.listen(0, "127.0.0.1", resolve));
    const port = (srv.address() as { port: number }).port;
    try {
      expect(await probeOpenAiModels({ id: "srv", baseUrl: `http://127.0.0.1:${port}` })).toEqual(["local-model-1"]);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  });

  it("resolves rotated API keys at call time without reconstructing the adapter", async () => {
    const inst = localInstance();
    const adapter = new OpenAiCompatImageAdapter(inst, "flux-dev");
    const m = mockFetch(() => jsonRes({ data: [{ b64_json: Buffer.from([1]).toString("base64") }] }));

    setRuntimeEnv({ [openaiSecretKey("local-oa")]: "key-v1" });
    await adapter.generate({ capability: "t2i", quality: "draft", prompt: "a" }, { fetch: m.fetch });
    expect(m.calls[0]!.headers.Authorization).toBe("Bearer key-v1");

    setRuntimeEnv({ [openaiSecretKey("local-oa")]: "key-v2" });
    await adapter.generate({ capability: "t2i", quality: "draft", prompt: "a" }, { fetch: m.fetch });
    expect(m.calls[1]!.headers.Authorization).toBe("Bearer key-v2");

    // getApiKey hook ile özel çözümleyici ve geçersiz URL için isLoopback fallback
    const badBase = new OpenAiCompatImageAdapter({ ...inst, baseUrl: "not-url" }, "flux-dev");
    expect(badBase.local).toBe(false);
    const customHookRes = await probeOpenAiModels(inst, {
      getApiKey: () => "custom-hook-key",
      fetchFn: m.fetch,
    });
    expect(customHookRes).toEqual([]);
    expect(m.calls.at(-1)!.headers.Authorization).toBe("Bearer custom-hook-key");
  });

  it("builds one adapter per extra image, video and speech model", () => {
    const inst = localInstance({
      capabilities: { t2i: true, i2i: true, tts: true, video: true },
      models: { t2i: "a", t2iMore: ["b"], tts: "t1", ttsMore: ["t2"], ttsVoice: "v", video: "v1", videoMore: ["v2"] },
    });
    const ids = buildOpenAiCompatProviders({}, { providers: [inst] }).providers.map((p) => p.id);
    expect(ids).toEqual(expect.arrayContaining([
      `openai:${inst.id}:a`, `openai:${inst.id}:b`, `openai-i2i:${inst.id}:a`, `openai-i2i:${inst.id}:b`,
      `openai:${inst.id}:t1`, `openai:${inst.id}:t2`, `openai:${inst.id}:v1`, `openai:${inst.id}:v2`,
    ]));
  });

  it("ranks free OpenAI-compatible instances ahead of paid providers and skips disabled/chat-only instances", () => {
    const providersList = [
      localInstance(),
      localInstance({ id: "disabled-inst", enabled: false }),
      localInstance({ id: "chat-only", capabilities: { chat: true }, models: { chat: ["qwen"] } }),
      remotePaidInstance(),
    ];

    const built = buildOpenAiCompatProviders({}, {
      providers: providersList,
      warnings: [{ id: "dropped", reason: { key: "api.badJson" } }],
    });
    expect(buildOpenAiCompatProviders({}, { providers: [] })).toEqual({ providers: [], skipped: [] });
    expect(built.providers.map((p) => p.id)).toEqual([
      "openai:local-oa:flux-dev",
      "openai:local-oa:kokoro",
      "openai:openai-main:gpt-image-1",
      "openai:openai-main:gpt-4o-mini-tts",
    ]);
    expect(built.skipped).toEqual([{ key: "api.badJson" }]);

    // Free instance q=0.8 ücretli Gemini/fal adaptörünün önüne geçer.
    const envReport = createProvidersFromEnv(
      {
        GEMINI_API_KEY: "gem-k",
        YS_OPENAI_PROVIDERS: JSON.stringify([localInstance()]),
      },
      emptyComfy(),
    );
    const t2iRanked = rankProviders(envReport.providers as ProviderAdapter[], { capability: "t2i", quality: "standard" }, { tier: "standard" });
    expect(t2iRanked[0]!.adapter.id).toBe("openai:local-oa:flux-dev");
    const ttsRanked = rankProviders(envReport.providers as ProviderAdapter[], { capability: "tts", quality: "standard", text: "selam" }, { tier: "standard" });
    expect(ttsRanked[0]!.adapter.id).toBe("openai:local-oa:kokoro");
  });

  it("applies 300s/120s timeouts, 64 MB TTS cap, qualityPrior 0.8 default, and skipped ttsVoice missing", async () => {
    expect(OPENAI_IMAGE_TIMEOUT_MS).toBe(300_000);
    expect(OPENAI_TTS_TIMEOUT_MS).toBe(120_000);
    expect(OPENAI_TTS_MAX_RESPONSE_BYTES).toBe(64 * 1024 * 1024);

    // qualityPrior yoksa 0.8 varsayılanı uygulanır.
    const noPrior = { ...localInstance(), qualityPrior: undefined as unknown as number };
    expect(new OpenAiCompatImageAdapter(noPrior, "flux-dev").qualityPrior).toBe(0.8);
    expect(new OpenAiCompatTtsAdapter(noPrior, "kokoro").qualityPrior).toBe(0.8);

    // Image (hem üretim hem url indirme) 300 s, TTS 120 s zaman aşımı kullanır; opts.timeoutMs isterse ezer.
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout");
    try {
      const img = new OpenAiCompatImageAdapter(localInstance(), "flux-dev");
      const mImg = mockFetch((u) =>
        u.endsWith("/dl.png")
          ? new Response(new Uint8Array([7, 7]), { headers: { "content-type": "image/png" } })
          : jsonRes({ data: [{ url: "http://localhost:11434/dl.png" }] }),
      );
      await img.generate({ capability: "t2i", quality: "standard", prompt: "cat" }, { fetch: mImg.fetch });
      expect(timeoutSpy).toHaveBeenNthCalledWith(1, 300_000);
      expect(timeoutSpy).toHaveBeenNthCalledWith(2, 300_000);

      timeoutSpy.mockClear();
      const tts = new OpenAiCompatTtsAdapter(localInstance(), "kokoro");
      const mTts = mockFetch(() => new Response(new Uint8Array([82, 73, 70, 70]), { headers: { "content-type": "audio/wav" } }));
      await tts.generate({ capability: "tts", quality: "standard", text: "selam" }, { fetch: mTts.fetch });
      expect(timeoutSpy).toHaveBeenCalledExactlyOnceWith(120_000);

      timeoutSpy.mockClear();
      const customTimeoutTts = new OpenAiCompatTtsAdapter(localInstance(), "kokoro", { timeoutMs: 45_000 });
      await customTimeoutTts.generate({ capability: "tts", quality: "standard", text: "selam" }, { fetch: mTts.fetch });
      expect(timeoutSpy).toHaveBeenCalledExactlyOnceWith(45_000);
    } finally {
      timeoutSpy.mockRestore();
    }

    // TTS varsayılan yanıt sınırı 64 MB'dir (20 MB Content-Length geçer, 65 MB reddedilir).
    const ttsDefaultCap = new OpenAiCompatTtsAdapter(localInstance(), "kokoro");
    const res20MbHeader = await ttsDefaultCap.generate(
      { capability: "tts", quality: "draft", text: "hi" },
      {
        fetch: mockFetch(
          () => new Response(new Uint8Array([82, 73, 70, 70]), { headers: { "content-type": "audio/wav", "content-length": String(20 * 1024 * 1024) } }),
        ).fetch,
      },
    );
    expect(res20MbHeader.files[0]!.mimeType).toBe("audio/wav");

    await expect(
      ttsDefaultCap.generate(
        { capability: "tts", quality: "draft", text: "hi" },
        {
          fetch: mockFetch(
            () => new Response(new Uint8Array([82, 73, 70, 70]), { headers: { "content-type": "audio/wav", "content-length": String(65 * 1024 * 1024) } }),
          ).fetch,
        },
      ),
    ).rejects.toMatchObject({ text: { key: "api.config.openaiResponseTooLarge" } });

    // tts etkin ve ttsVoice boşsa adaptör yine kurulur; model adı yoksa kurulmaz.
    const missingVoiceBuilt = buildOpenAiCompatProviders(
      {},
      {
        providers: [
          localInstance({ id: "no-voice", capabilities: { tts: true }, models: { tts: "kokoro" } }),
          localInstance({ id: "no-tts-model", capabilities: { tts: true }, models: { ttsVoice: "alloy" } }),
        ],
      },
    );
    expect(missingVoiceBuilt.providers).toHaveLength(1);
    expect(missingVoiceBuilt.skipped).toEqual([]);
  });
});

describe("OpenAiCompatI2IAdapter referans sınırı", () => {
  it("örnekteki i2iMaxRefs sınırı belirler, yoksa 3", () => {
    const one = new OpenAiCompatI2IAdapter(localInstance({ capabilities: { chat: true, t2i: true, i2i: true, tts: true, i2iMaxRefs: 1 } }), "flux-dev");
    expect(one.limits.maxRefs).toBe(1);
    expect(one.limits.aspectRatios).toEqual(["16:9", "9:16", "1:1"]);
    expect(new OpenAiCompatI2IAdapter(localInstance({ capabilities: { chat: true, t2i: true, i2i: true, tts: true } }), "flux-dev").limits.maxRefs).toBe(3);
  });
});

describe("OpenAiCompatI2IAdapter (i2i_multiref)", () => {
  it("referansları /v1/images/edits'e çok parçalı gönderir; referanssız isteği reddeder", async () => {
    const b64 = Buffer.from([9, 8, 7]).toString("base64");
    const m = mockFetch(() => jsonRes({ data: [{ b64_json: b64 }] }));
    const inst = localInstance({ capabilities: { chat: true, t2i: true, i2i: true, tts: true } });
    const adapter = new OpenAiCompatI2IAdapter(inst, "flux-dev");
    expect(adapter.id).toBe("openai-i2i:local-oa:flux-dev");
    expect(adapter.capabilities).toEqual(["i2i_multiref"]);
    expect(adapter.limits.maxRefs).toBe(3);

    const res = await adapter.generate(
      { capability: "i2i_multiref", quality: "standard", prompt: "cat", negativePrompt: "blur", refs: [{ role: "character", bytes: new Uint8Array([1, 2]), mimeType: "image/png" }] },
      { fetch: m.fetch },
    );
    expect([...res.files[0]!.bytes]).toEqual([9, 8, 7]);
    expect(m.calls[0]!.url).toBe("http://localhost:11434/v1/images/edits");
    const body = m.calls[0]!.init.body as FormData;
    expect(body.get("model")).toBe("flux-dev");
    expect(body.getAll("image[]")).toHaveLength(1);
    expect(m.calls[0]!.headers["Content-Type"]).toBeUndefined();

    await expect(adapter.generate({ capability: "i2i_multiref", quality: "standard", prompt: "cat" }, { fetch: m.fetch })).rejects.toBeInstanceOf(ContentRejectedError);
    const square = await adapter.generate(
      { capability: "i2i_multiref", quality: "standard", prompt: "x", aspectRatio: "1:1", refs: [{ role: "style", bytes: new Uint8Array([3]), mimeType: "image/png" }] },
      { fetch: m.fetch },
    );
    expect(square.files).toHaveLength(1);
    expect((m.calls[1]!.init.body as FormData).get("size")).toBe("1024x1024");
    // en-boy oranı verilmezse varsayılan 16:9 boyutu kullanılır
    await adapter.generate({ capability: "i2i_multiref", quality: "standard", prompt: "y", refs: [{ role: "style", bytes: new Uint8Array([3]), mimeType: "image/png" }] }, { fetch: m.fetch });
    expect((m.calls[2]!.init.body as FormData).get("size")).toBe("1792x1024");
    await adapter.generate({ capability: "i2i_multiref", quality: "standard", refs: [{ role: "style", bytes: new Uint8Array([3]), mimeType: "image/png" }] }, { fetch: m.fetch });
    expect((m.calls[3]!.init.body as FormData).get("prompt")).toBe("");
  });

  it("kayıt defteri i2i yeteneği açık örnek için adaptörü kurar ve eski OmniRoute alanlarının tekrarını atlar", () => {
    const inst = localInstance({ id: "omniroute", baseUrl: "http://localhost:20128", capabilities: { t2i: true, i2i: true }, models: { t2i: "seedream" } });
    const env = { OMNIROUTE_IMAGE_MODEL: "seedream", OMNIROUTE_URL: "http://localhost:20128/v1", OMNIROUTE_I2I_ENABLED: "1" };
    const built = createProvidersFromEnv(env, emptyComfy(), new Date(), "linux", { providers: [inst] });
    const ids = built.providers.map((p) => p.id);
    expect(ids).toContain("openai:omniroute:seedream");
    expect(ids).toContain("openai-i2i:omniroute:seedream");
    expect(ids.some((id) => id.startsWith("omniroute:") || id.startsWith("omniroute-i2i:"))).toBe(false);
    expect(built.skipped.filter((m) => formatText("en", m).includes("duplicate"))).toHaveLength(2);

    // Farklı sunucu ya da i2i örnekte kapalıysa eski alanlar çalışmaya devam eder.
    const other = createProvidersFromEnv({ ...env, OMNIROUTE_URL: "http://localhost:9999" }, emptyComfy(), new Date(), "linux", { providers: [inst] });
    expect(other.providers.map((p) => p.id)).toEqual(expect.arrayContaining(["omniroute:seedream", "omniroute-i2i:seedream"]));
    const t2iOnly = localInstance({ id: "omniroute", baseUrl: "http://localhost:20128", capabilities: { t2i: true }, models: { t2i: "seedream" } });
    const partial = createProvidersFromEnv(env, emptyComfy(), new Date(), "linux", { providers: [t2iOnly] });
    expect(partial.providers.map((p) => p.id)).toEqual(expect.arrayContaining(["openai:omniroute:seedream", "omniroute-i2i:seedream"]));
    expect(partial.providers.map((p) => p.id)).not.toContain("omniroute:seedream");
  });
});

describe("OpenAiCompatTtsAdapter ses biçimi (wav reddedilirse mp3)", () => {
  const req = { capability: "tts", quality: "draft", text: "hi" } as const;
  const REASON = 'response_format "wav" is not supported by this provider. Supported: mp3, pcm.';
  const reject = (message = REASON, status = 400) => jsonRes({ error: { message } }, status);
  const mp3 = () => new Response(new Uint8Array([0x49, 0x44, 0x33, 4]), { headers: { "content-type": "audio/mpeg" } });
  const wav = () => new Response(new Uint8Array([82, 73, 70, 70]), { headers: { "content-type": "audio/wav" } });
  const format = (init: RequestInit) => (JSON.parse(String(init.body)) as { response_format: string }).response_format;
  const picky = () => mockFetch((_url, init) => (format(init) === "wav" ? reject() : mp3()));
  const tts = (overrides: Partial<OpenAiProviderConfig> = {}, model = "kokoro") => new OpenAiCompatTtsAdapter(localInstance(overrides), model);
  const failure = async (adapter: OpenAiCompatTtsAdapter, fetchFn: typeof fetch, extra: { voicePinned?: true } = {}) => {
    const err = await adapter.generate({ ...req, ...extra }, { fetch: fetchFn }).catch((e: unknown) => e);
    return formatText("en", (err as { text: never }).text);
  };

  it("wav kabul edilince tek istek gider", async () => {
    const m = mockFetch(wav);
    expect((await tts().generate(req, { fetch: m.fetch })).files[0]!.mimeType).toBe("audio/wav");
    expect(m.calls.map((c) => format(c.init))).toEqual(["wav"]);
  });

  it("biçim reddedilirse mp3 ile bir kez yineler, sonraki çağrı doğrudan mp3 ister", async () => {
    const m = picky();
    expect((await tts().generate(req, { fetch: m.fetch })).files[0]!.mimeType).toBe("audio/mpeg");
    await tts().generate(req, { fetch: m.fetch });
    expect(m.calls.map((c) => format(c.init))).toEqual(["wav", "mp3", "mp3"]);
    const [first, second] = m.calls.map((c) => JSON.parse(String(c.init.body)) as Record<string, unknown>);
    expect({ ...second, response_format: "wav" }).toEqual(first);
    // Başka model ve başka sunucu kendi biçimini ayrıca öğrenir.
    await tts({}, "other").generate(req, { fetch: m.fetch });
    await tts({ baseUrl: "http://localhost:9999/v1" }).generate(req, { fetch: m.fetch });
    expect(m.calls.slice(3).map((c) => format(c.init))).toEqual(["wav", "mp3", "wav", "mp3"]);
  });

  it("eşzamanlı sahnelerin her biri gönderdiği biçime göre yineler", async () => {
    const m = picky();
    const files = await Promise.all([1, 2, 3].map(() => tts().generate(req, { fetch: m.fetch })));
    expect(files.map((f) => f.files[0]!.mimeType)).toEqual(["audio/mpeg", "audio/mpeg", "audio/mpeg"]);
    expect(m.calls.map((c) => format(c.init)).sort()).toEqual(["mp3", "mp3", "mp3", "wav", "wav", "wav"]);
  });

  it("422 ve farklı yazılan biçim redlerini tanır", async () => {
    for (const message of ["Unsupported audio format", "wav is not supported for this model", "Invalid response format"]) {
      clearOpenAiTtsFormatCache();
      const m = mockFetch((_url, init) => (format(init) === "wav" ? reject(message, 422) : mp3()));
      await tts().generate(req, { fetch: m.fetch });
      expect(m.calls).toHaveLength(2);
    }
  });

  it("iki biçim de reddedilirse ilk neden görünür; ses ipucu ve çift nokta yoktur", async () => {
    for (const adapter of [tts(), tts({ models: { tts: "kokoro" } })]) {
      const m = mockFetch((_url, init) => reject(format(init) === "wav" ? REASON : 'response_format "mp3" is not supported.'));
      const text = await failure(adapter, m.fetch, { voicePinned: true });
      expect(m.calls).toHaveLength(2);
      expect(text).toContain("Supported: mp3, pcm");
      expect(text).not.toContain("The voice is empty");
      expect(text).not.toContain("..");
    }
  });

  it("mp3 isteği başka nedenle düşerse o hata görünür ve biçim saklanmaz", async () => {
    const m = mockFetch((_url, init) => (format(init) === "wav" ? reject() : reject("voice is required.")));
    const text = await failure(tts({ models: { tts: "kokoro" } }), m.fetch);
    expect(text).toContain("voice is required. The voice is empty");
    expect(text).not.toContain("..");
    await failure(tts({ models: { tts: "kokoro" } }), m.fetch);
    expect(m.calls.map((c) => format(c.init))).toEqual(["wav", "mp3", "wav", "mp3"]);
  });

  it("saklanan mp3 sonradan reddedilirse unutulur, aynı çağrıda yinelenmez", async () => {
    let refuse = false;
    const m = mockFetch((_url, init) => (format(init) === "wav" || refuse ? reject() : mp3()));
    await tts().generate(req, { fetch: m.fetch });
    refuse = true;
    await failure(tts(), m.fetch);
    expect(m.calls.map((c) => format(c.init))).toEqual(["wav", "mp3", "mp3"]);
    refuse = false;
    await tts().generate(req, { fetch: m.fetch });
    expect(m.calls.map((c) => format(c.init))).toEqual(["wav", "mp3", "mp3", "wav", "mp3"]);
  });

  it("saklı mp3 isteği biçim dışı bir hatayla düşerse biçim korunur", async () => {
    let down = false;
    const m = mockFetch((_url, init) => (format(init) === "wav" ? reject() : down ? reject("boom", 500) : mp3()));
    await tts().generate(req, { fetch: m.fetch });
    down = true;
    await failure(tts(), m.fetch);
    down = false;
    await tts().generate(req, { fetch: m.fetch });
    expect(m.calls.map((c) => format(c.init))).toEqual(["wav", "mp3", "mp3", "mp3"]);
  });

  it("biçimle ilgisiz 400, 5xx, zaman aşımı ve ağ hatasında yinelemez", async () => {
    for (const handler of [
      () => reject("voice is required"),
      () => reject("Unsupported language"),
      () => reject(REASON, 500),
      () => reject(REASON, 429),
      () => Promise.reject(new TypeError("fetch failed: response_format")),
      () => Promise.reject(new DOMException("timed out", "TimeoutError")),
    ]) {
      const m = mockFetch(handler);
      await expect(tts().generate(req, { fetch: m.fetch })).rejects.toBeDefined();
      expect(m.calls).toHaveLength(1);
    }
  });

  it("iptal edilmişse mp3 isteğini göndermez; iptal sinyali iki isteğe de geçer", async () => {
    const stop = new AbortController();
    const m = mockFetch(() => {
      stop.abort();
      return reject();
    });
    await expect(tts().generate(req, { fetch: m.fetch, signal: stop.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(m.calls).toHaveLength(1);
    const live = new AbortController();
    const ok = picky();
    await tts().generate(req, { fetch: ok.fetch, signal: live.signal });
    live.abort();
    expect(ok.calls.map((c) => c.init.signal?.aborted)).toEqual([true, true]);
  });

  it("gerçek yerel sunucudan 64 KB üstü mp3 yanıtını eksiksiz alır", async () => {
    const audio = Buffer.alloc(300_000, 7);
    audio.set([0x49, 0x44, 0x33]);
    const formats: string[] = [];
    const srv = createServer((request, res) => {
      let body = "";
      request.on("data", (chunk) => (body += chunk));
      request.on("end", () => {
        const asked = (JSON.parse(body) as { response_format: string }).response_format;
        formats.push(asked);
        if (asked === "wav") {
          res.writeHead(400, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: { message: REASON } }));
          return;
        }
        res.writeHead(200, { "content-type": "audio/mpeg" });
        res.end(audio);
      });
    });
    await new Promise<void>((resolve) => srv.listen(0, "127.0.0.1", resolve));
    const port = (srv.address() as { port: number }).port;
    try {
      const out = await tts({ baseUrl: `http://127.0.0.1:${port}/v1` }).generate(req, {} as never);
      expect(out.files[0]!.mimeType).toBe("audio/mpeg");
      expect(Buffer.from(out.files[0]!.bytes).equals(audio)).toBe(true);
      expect(formats).toEqual(["wav", "mp3"]);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  });
});
