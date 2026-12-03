import { describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ContentRejectedError,
  OmniRouteImageAdapter,
  OmniRouteI2IAdapter,
  createProvidersFromEnv,
  omniRouteRoot,
  rankProviders,
  type GenerationRequest,
} from "../src/index.ts";

const json = (v: unknown) => new Response(JSON.stringify(v), { headers: { "content-type": "application/json" } });
const req: GenerationRequest = { capability: "t2i", quality: "standard", prompt: "bir kedi", negativePrompt: "yazı" };

function mock(handler: (url: string, init: RequestInit) => Response) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} });
    return handler(String(input), init ?? {});
  }) as typeof fetch;
  return { fetch: fn, calls };
}

describe("OmniRouteImageAdapter", () => {
  it("adresi normalleştirir", () => {
    expect(omniRouteRoot("http://localhost:20128/v1/")).toBe("http://localhost:20128");
    expect(omniRouteRoot("http://localhost:20128")).toBe("http://localhost:20128");
  });

  it("b64_json yanıtını çözer, anahtar ve boyutu gönderir", async () => {
    const { fetch, calls } = mock(() => json({ data: [{ b64_json: Buffer.from([1, 2]).toString("base64") }] }));
    const a = new OmniRouteImageAdapter({ baseUrl: "http://x:1/v1", model: "ag/img", apiKey: "k" });
    const out = await a.generate({ ...req, aspectRatio: "9:16" }, { fetch });
    expect([...out.files[0]!.bytes]).toEqual([1, 2]);
    expect(calls[0]!.url).toBe("http://x:1/v1/images/generations");
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe("Bearer k");
    const body = JSON.parse(String(calls[0]!.init.body));
    expect(body).toMatchObject({ model: "ag/img", size: "1024x1792", n: 1 });
    expect(body.prompt).toContain("Avoid: yazı");
  });

  it("url yanıtını indirir; anahtarsız ve varsayılan boyutla çalışır", async () => {
    const { fetch, calls } = mock((url) =>
      url.endsWith("/i.png") ? new Response(new Uint8Array([7]), { headers: { "content-type": "image/jpeg" } }) : json({ data: [{ url: "http://x:1/i.png" }] }),
    );
    const a = new OmniRouteImageAdapter({ baseUrl: "http://x:1", model: "m" });
    const out = await a.generate({ capability: "t2i", quality: "draft" }, { fetch });
    expect(out.files[0]).toMatchObject({ mimeType: "image/jpeg" });
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBeUndefined();
    expect(JSON.parse(String(calls[0]!.init.body)).size).toBe("1792x1024");
  });

  it("doğrulanmış kare boyutunu kullanır", async () => {
    const { fetch, calls } = mock(() => json({ data: [{ b64_json: Buffer.from([1]).toString("base64") }] }));
    const a = new OmniRouteImageAdapter({ baseUrl: "http://x:1", model: "m" });
    await a.generate({ ...req, aspectRatio: "1:1" } as GenerationRequest, { fetch });
    expect(JSON.parse(String(calls[0]!.init.body)).size).toBe("1024x1024");
  });

  it("görsel yoksa içerik reddi fırlatır (nedenli ve nedensiz)", async () => {
    const a = new OmniRouteImageAdapter({ baseUrl: "http://x:1", model: "m", qualityPrior: 0.7 });
    expect(a.qualityPrior).toBe(0.7);
    await expect(a.generate(req, { fetch: mock(() => json({ error: { message: "kota" } })).fetch })).rejects.toBeInstanceOf(ContentRejectedError);
    await expect(a.generate(req, { fetch: mock(() => json({ error: "yok" })).fetch })).rejects.toBeInstanceOf(ContentRejectedError);
    await expect(a.generate(req, { fetch: mock(() => json({})).fetch })).rejects.toBeInstanceOf(ContentRejectedError);
    await expect(a.generate(req, { fetch: mock(() => json({ data: [{}] })).fetch })).rejects.toBeInstanceOf(ContentRejectedError);
  });

  it("OMNIROUTE_IMAGE_MODEL ile kurulur ve her bütçe seviyesinde t2i için seçilir", () => {
    const empty = mkdtempSync(join(tmpdir(), "ys-comfy-bos-"));
    const env = { OMNIROUTE_IMAGE_MODEL: "ag/img" } as unknown as NodeJS.ProcessEnv;
    const { providers } = createProvidersFromEnv(env, empty);
    expect(providers.map((p) => p.id)).toEqual(["omniroute:ag/img"]);
    for (const tier of ["ultra", "economy", "standard", "premium"] as const) {
      expect(rankProviders(providers, req, { tier }).map((r) => r.adapter.id)).toEqual(["omniroute:ag/img"]);
    }
  });

  it("OmniRoute i2i multipart alanlarını mock fetch'e yollar ve doğrulanmamış kalır", async () => {
    const { fetch, calls } = mock(() => json({ data: [{ b64_json: Buffer.from([3, 4]).toString("base64") }] }));
    const adapter = new OmniRouteI2IAdapter({ baseUrl: "http://x:1/v1", model: "ag/img", apiKey: "secret" });
    const result = await adapter.generate({
      capability: "i2i_multiref", quality: "standard", prompt: "same character", aspectRatio: "1:1",
      refs: [{ role: "character", bytes: new Uint8Array([1, 2]), mimeType: "image/png" }],
    }, { fetch });
    const form = calls[0]!.init.body as FormData;
    expect(adapter.verified).toBe(false);
    expect(adapter.capabilities).toEqual(["i2i_multiref"]);
    expect(calls[0]!.url).toBe("http://x:1/v1/images/edits");
    expect(calls[0]!.init.method).toBe("POST");
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe("Bearer secret");
    expect((calls[0]!.init.headers as Record<string, string>)["Content-Type"]).toBeUndefined();
    expect(form.get("model")).toBe("ag/img");
    expect(form.get("prompt")).toBe("same character");
    expect(form.get("image[]")).toBeInstanceOf(Blob);
    expect([...result.files[0]!.bytes]).toEqual([3, 4]);
  });

  it("i2i adapter stays disabled unless explicitly enabled", () => {
    const empty = mkdtempSync(join(tmpdir(), "ys-comfy-bos-"));
    const base = { OMNIROUTE_IMAGE_MODEL: "ag/img" } as unknown as NodeJS.ProcessEnv;
    const defaultReport = createProvidersFromEnv(base, empty);
    expect(defaultReport.providers.map((p) => p.capabilities)).toEqual([["t2i"]]);
    const enabled = createProvidersFromEnv({ ...base, OMNIROUTE_I2I_ENABLED: "1" }, empty);
    expect(enabled.providers.map((p) => p.capabilities)).toEqual([["t2i"], ["i2i_multiref"]]);
  });

  it("i2i accepts a mock URL response, downloads the image, and rejects missing refs or empty data", async () => {
    const { fetch, calls } = mock((url) => url.endsWith("/out.png")
      ? new Response(new Uint8Array([7, 8]), { headers: { "content-type": "image/webp" } })
      : json({ data: [{ url: "http://x:1/out.png" }] }));
    const adapter = new OmniRouteI2IAdapter({ baseUrl: "http://x:1", model: "m" });
    const input = { capability: "i2i_multiref" as const, quality: "draft" as const, refs: [{ role: "character" as const, bytes: new Uint8Array([1]), mimeType: "image/png" }] };
    const output = await adapter.generate(input, { fetch });
    expect(output.files[0]).toMatchObject({ mimeType: "image/webp", bytes: new Uint8Array([7, 8]) });
    expect(calls).toHaveLength(2);
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBeUndefined();
    await expect(adapter.generate({ ...input, refs: [] }, { fetch })).rejects.toBeInstanceOf(ContentRejectedError);
    await expect(adapter.generate(input, { fetch: mock(() => json({ data: [] })).fetch })).rejects.toBeInstanceOf(ContentRejectedError);
    await expect(adapter.generate(input, { fetch: mock(() => json({ data: [{}] })).fetch })).rejects.toBeInstanceOf(ContentRejectedError);
    await expect(adapter.generate(input, { fetch: mock(() => json({ error: "route down" })).fetch })).rejects.toBeInstanceOf(ContentRejectedError);
    await expect(adapter.generate(input, { fetch: mock(() => json({ error: { message: "unsupported" } })).fetch })).rejects.toBeInstanceOf(ContentRejectedError);
  });
});
