import { describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ContentRejectedError,
  OmniRouteImageAdapter,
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

  it("size presetine göre istek boyutunu değiştirir", async () => {
    const { fetch, calls } = mock(() => json({ data: [{ b64_json: Buffer.from([1]).toString("base64") }] }));
    const a = new OmniRouteImageAdapter({ baseUrl: "http://x:1", model: "m" });
    await a.generate({ ...req, aspectRatio: "1:1", sizePreset: "small" } as GenerationRequest, { fetch });
    expect(JSON.parse(String(calls[0]!.init.body)).size).toBe("512x512");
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
});
