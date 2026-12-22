import { describe, expect, it, vi } from "vitest";
import { formatText, isLocalizedError, type OpenAiProviderConfig } from "@ys/core";
import {
  buildOpenAiCompatProviders,
  buildVideoPayload,
  ContentRejectedError,
  OpenAiCompatVideoAdapter,
  parseVideoReply,
  SubmittedJobError,
} from "../src/index.ts";

const instance = (over: Partial<OpenAiProviderConfig> = {}): OpenAiProviderConfig => ({
  id: "omniroute",
  label: "OmniRoute",
  baseUrl: "http://localhost:20128",
  enabled: true,
  capabilities: { video: true },
  models: { video: "runway/gen-3" },
  billing: { kind: "free" },
  qualityPrior: 0.8,
  ...over,
});

const jsonRes = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
const videoRes = (mime = "video/mp4", bytes = [1, 2, 3]) =>
  new Response(new Uint8Array(bytes), { status: 200, headers: { "content-type": mime } });

function mock(handler: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} });
    return handler(String(input), init ?? {});
  }) as typeof fetch;
  return { fetch: fn, calls };
}

const req = { capability: "t2v" as const, quality: "draft" as const, prompt: "a ball", durationSec: 4 };
const ctx = (fetch: typeof globalThis.fetch) => ({ fetch });
const fast = { intervalMs: 1, timeoutMs: 200 };
const text = (e: unknown) => (isLocalizedError(e) ? formatText("en", e.text) : String(e));

describe("parseVideoReply", () => {
  it("tanır: data[] url, b64, data URI, iç içe video, iş kimliği, hata, durum", () => {
    expect(parseVideoReply(null)).toEqual({});
    expect(parseVideoReply({ data: [{ url: "https://x/v.mp4" }] }).url).toBe("https://x/v.mp4");
    expect(parseVideoReply({ data: [{ b64_json: "AAAA" }] }).b64).toBe("AAAA");
    const d = parseVideoReply({ video: { url: "data:video/webm;base64,QUJD" } });
    expect(d.b64).toBe("QUJD");
    expect(d.mimeType).toBe("video/webm");
    expect(parseVideoReply({ output: ["https://x/o.mp4"] }).url).toBe("https://x/o.mp4");
    expect(parseVideoReply({ result: { video_url: "https://x/r.mp4", mime_type: "video/mp4" } })).toMatchObject({ url: "https://x/r.mp4", mimeType: "video/mp4" });
    expect(parseVideoReply({ id: "j1", status: "queued" })).toMatchObject({ jobId: "j1", status: "queued" });
    expect(parseVideoReply({ id: "j1", url: "https://x/a.mp4" }).jobId).toBeUndefined();
    expect(parseVideoReply({ task_id: "t", links: { self: "https://x/s" } })).toMatchObject({ jobId: "t", pollUrl: "https://x/s" });
    expect(parseVideoReply({ error: { message: "no" } }).error).toBe("no");
    expect(parseVideoReply({ status: "failed", message: "boom" }).error).toBe("boom");
    expect(parseVideoReply({ data: ["https://x/s.mp4"] }).url).toBe("https://x/s.mp4");
    expect(parseVideoReply({ data: [{ data: "QUJD" }], error: 5 }).b64).toBe("QUJD");
  });

  it("hata nesnesinde error ve reason alanları da okunur; boş data URI video sayılmaz", () => {
    expect(parseVideoReply({ error: { error: "iç" } }).error).toBe("iç");
    expect(parseVideoReply({ error: { reason: "kota" } }).error).toBe("kota");
    expect(parseVideoReply({ error: {} }).error).toBeUndefined();
    expect(parseVideoReply({ url: "data:video/mp4;base64," })).toEqual({ pollUrl: undefined, jobId: undefined });
  });
});

describe("buildVideoPayload", () => {
  it("boyut, süre ve kare referanslarını yazar", () => {
    const p = buildVideoPayload("m", {
      ...req,
      aspectRatio: "9:16",
      negativePrompt: "blur",
      refs: [
        { role: "first_frame", bytes: new Uint8Array([1]), mimeType: "image/png" },
        { role: "last_frame", bytes: new Uint8Array([2]), mimeType: "image/png" },
      ],
    });
    expect(p).toMatchObject({ model: "m", size: "720x1280", duration: 4, seconds: "4" });
    expect(String(p.image)).toMatch(/^data:image\/png;base64,/);
    expect(p.last_image).toBeDefined();
    const character = buildVideoPayload("m", { ...req, refs: [{ role: "character", bytes: new Uint8Array([3]), mimeType: "image/png" }] });
    expect(String(character.image)).toMatch(/^data:image\/png;base64,/);
    expect(character.last_image).toBeUndefined();
    expect(buildVideoPayload("m", { ...req, aspectRatio: "1:1" }).size).toBe("720x720");
    expect(buildVideoPayload("m", { capability: "t2v", quality: "draft" })).toMatchObject({ size: "1280x720", duration: 5 });
  });
});

describe("OpenAiCompatVideoAdapter", () => {
  it("özellikler: ücretsiz ve ücretli fiyat, yerel", () => {
    const free = new OpenAiCompatVideoAdapter(instance(), "m");
    expect(free).toMatchObject({ id: "openai:omniroute:m", local: true, billing: "free", price: { unit: "free" }, verified: false });
    const paid = new OpenAiCompatVideoAdapter(instance({ baseUrl: "https://api.openai.com", billing: { kind: "paid", videoPerSec: 100_000 }, qualityPrior: undefined as never }), "m");
    expect(paid.price).toEqual({ unit: "per_second", usd: 0.1 });
    const bad = new OpenAiCompatVideoAdapter(instance({ baseUrl: "nonsense", billing: { kind: "paid" } }), "m");
    expect(bad.local).toBe(false);
    expect(bad.price).toEqual({ unit: "unknown" });
    expect(bad.billing).toBe("paid");
  });

  it("senkron: base64 video", async () => {
    const m = mock(() => jsonRes({ data: [{ b64_json: Buffer.from([9, 8]).toString("base64") }] }));
    const r = await new OpenAiCompatVideoAdapter(instance(), "m").generate(req, ctx(m.fetch));
    expect(Array.from(r.files[0]!.bytes)).toEqual([9, 8]);
    expect(r.files[0]!.mimeType).toBe("video/mp4");
    expect(m.calls[0]!.url).toBe("http://localhost:20128/v1/videos/generations");
    expect(JSON.parse(String(m.calls[0]!.init.body)).model).toBe("m");
  });

  it("senkron: url indirir; octet-stream kabul, html reddedilir, boş reddedilir", async () => {
    const run = (dl: Response) =>
      new OpenAiCompatVideoAdapter(instance(), "m").generate(req, ctx(mock((u) => (u.endsWith("generations") ? jsonRes({ url: "http://localhost:20128/f.mp4" }) : dl)).fetch));
    expect((await run(videoRes("application/octet-stream"))).files[0]!.mimeType).toBe("video/mp4");
    expect((await run(videoRes("video/webm"))).files[0]!.mimeType).toBe("video/webm");
    await expect(run(videoRes("text/html"))).rejects.toThrow();
    await expect(run(videoRes("video/mp4", []))).rejects.toBeInstanceOf(ContentRejectedError);
  });

  it("içerik türü olmayan indirme mp4 sayılır", async () => {
    const m = mock((u) => (u.endsWith("generations") ? jsonRes({ url: "http://localhost:20128/f" }) : new Response(new Uint8Array([7]))));
    const r = await new OpenAiCompatVideoAdapter(instance(), "m").generate(req, ctx(m.fetch));
    expect(r.files[0]!.mimeType).toBe("video/mp4");
  });

  it("boş base64 reddedilir", async () => {
    const m = mock(() => jsonRes({ b64_json: "=" }));
    await expect(new OpenAiCompatVideoAdapter(instance(), "m").generate(req, ctx(m.fetch))).rejects.toBeInstanceOf(ContentRejectedError);
  });

  it("sorgulamalı iş: kuyruk → tamamlandı → indirme", async () => {
    let polls = 0;
    const m = mock((u) => {
      if (u.endsWith("/generations")) return jsonRes({ id: "job 1", status: "queued" });
      if (u.endsWith("/generations/job%201")) return polls++ < 1 ? jsonRes({ status: "processing" }) : jsonRes({ status: "completed", video: { url: "http://localhost:20128/o.mp4" } });
      return videoRes();
    });
    const r = await new OpenAiCompatVideoAdapter(instance(), "m", {}, fast).generate(req, ctx(m.fetch));
    expect(r.files).toHaveLength(1);
    expect(r.providerMeta).toEqual({ requestId: "job 1" });
    expect(polls).toBe(2);
  });

  it("sorgulama adresi yanıttan gelir (poll_url)", async () => {
    const m = mock((u) => {
      if (u.endsWith("/generations")) return jsonRes({ poll_url: "http://localhost:20128/q/9" });
      if (u.endsWith("/q/9")) return jsonRes({ data: [{ b64_json: "QUJD" }] });
      throw new Error("beklenmeyen " + u);
    });
    expect((await new OpenAiCompatVideoAdapter(instance(), "m", {}, fast).generate(req, ctx(m.fetch))).files).toHaveLength(1);
  });

  it("hatalar: gönderim hatası, yanıtsız, iş başarısız, çıktısız tamamlandı, zaman aşımı", async () => {
    const a = (h: (u: string) => Response) => new OpenAiCompatVideoAdapter(instance(), "m", {}, fast).generate(req, ctx(mock(h).fetch));
    await expect(a(() => jsonRes({ error: "yasak" }))).rejects.toBeInstanceOf(ContentRejectedError);
    await expect(a(() => jsonRes({}))).rejects.toBeInstanceOf(ContentRejectedError);
    await expect(a(() => jsonRes({ status: "queued" }))).rejects.toBeInstanceOf(ContentRejectedError);
    const failed = await a((u) => (u.endsWith("/generations") ? jsonRes({ id: "j" }) : jsonRes({ status: "failed", error: "gpu yok" }))).catch((e) => e);
    expect(failed).toBeInstanceOf(SubmittedJobError);
    expect(text(failed)).toContain("gpu yok");
    await expect(a((u) => (u.endsWith("/generations") ? jsonRes({ id: "j" }) : jsonRes({ status: "completed" })))).rejects.toBeInstanceOf(ContentRejectedError);
    await expect(a((u) => (u.endsWith("/generations") ? jsonRes({ id: "j" }) : jsonRes({ status: "running" })))).rejects.toBeInstanceOf(SubmittedJobError);
  });

  it("sorgu ayarı verilmezse varsayılan aralıkla bekler", async () => {
    vi.useFakeTimers();
    try {
      let polls = 0;
      const m = mock((u) => {
        if (u.endsWith("/generations")) return jsonRes({ id: "j" });
        return polls++ === 0 ? jsonRes({ status: "processing" }) : jsonRes({ data: [{ b64_json: "QUJD" }] });
      });
      const done = new OpenAiCompatVideoAdapter(instance(), "m").generate(req, ctx(m.fetch));
      await vi.advanceTimersByTimeAsync(60_000);
      expect((await done).files).toHaveLength(1);
      expect(polls).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("registry", () => {
  it("video yeteneği olan örnek adaptör üretir, modeli yoksa atlar", () => {
    const built = buildOpenAiCompatProviders({}, { providers: [instance(), instance({ id: "x", models: {} })], warnings: [] });
    expect(built.providers.map((p) => p.id)).toEqual(["openai:omniroute:runway/gen-3"]);
    expect(built.providers[0]!.capabilities).toEqual(["t2v", "i2v"]);
  });
});
