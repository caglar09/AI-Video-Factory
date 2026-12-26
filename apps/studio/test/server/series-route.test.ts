import { describe, expect, it, vi } from "vitest";
import { InMemoryLedger, MediaGateway, type ProviderAdapter } from "@ys/media-gateway";
import { MemStore } from "../../../../packages/pipeline/test/pipeline-harness.ts";

const deps = vi.hoisted(() => ({ store: undefined as unknown, gateway: undefined as unknown, ledger: undefined as unknown, providers: [] as unknown[] }));
vi.mock("../../src/lib/server.ts", () => ({
  store: () => deps.store, listenGateway: () => deps.gateway, ledger: () => deps.ledger, catalog: () => ({ providers: deps.providers }),
}));
const list = await import("../../src/app/api/series/route.ts");
const one = await import("../../src/app/api/series/[id]/route.ts");
const voice = await import("../../src/app/api/series/voice/route.ts");

const request = (method: string, body?: unknown) =>
  new Request("http://localhost/", { method, ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }), headers: { "content-type": "application/json", "accept-language": "en" } });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

/** Depoda hazır bir çizim karakteri (kayıt biçimi kütüphaneninkidir). */
async function fixture() {
  const store = new MemStore(), ledger = new InMemoryLedger();
  const meta = { realHeight: 1.7, grounded: true, check: { kind: "character", name: "Walt", passed: true, recognizable: 9, fidelity: 9, guess: "a man", defects: [] }, identity: { name: "Walt", description: "host", artStyle: "flat", lineStyle: "outline", pack: "office-comedy", episodes: [], bank: true, mascotOf: [], voices: { tr: { providerId: "say:tts" } } } };
  await store.put("library/vector/character/" + "a".repeat(32) + ".svg.json", new TextEncoder().encode(JSON.stringify(meta)));
  await store.put("library/vector/character/" + "a".repeat(32) + ".svg", new TextEncoder().encode("<svg/>"));
  const generate = vi.fn(async () => ({ files: [{ bytes: new Uint8Array([1]), mimeType: "audio/mpeg" }] }));
  const adapter: ProviderAdapter = { id: "say:tts", local: true, capabilities: ["tts"], limits: {}, qualityPrior: 0.5, price: { unit: "free" }, generate };
  Object.assign(deps, { store, ledger, providers: [adapter], gateway: new MediaGateway({ providers: [adapter], store, ledger }) });
  return { store, generate, walt: "a".repeat(32) };
}

describe("seri uçları", () => {
  it("kurar, listeler, okur, sürümle değiştirir ve siler", async () => {
    const { walt } = await fixture();
    const created = await list.POST(request("POST", { name: "Desk", cast: [{ characterId: walt }] }));
    expect([created.status, created.status === 201 ? "" : await created.clone().json()]).toEqual([201, ""]);
    const { series } = await created.json();
    expect((await (await list.GET(request("GET"))).json()).series).toHaveLength(1);
    expect((await (await one.GET(request("GET"), ctx(series.id))).json()).series.name).toBe("Desk");
    const saved = await one.PUT(request("PUT", { version: 1, name: "Night Desk" }), ctx(series.id));
    expect((await saved.json()).series).toMatchObject({ version: 2, name: "Night Desk", aliases: ["Desk"] });
    expect((await one.PUT(request("PUT", { version: 1, name: "X" }), ctx(series.id))).status).toBe(409);
    for (const version of [undefined, "2", 1.5, 0]) expect((await one.DELETE(request("DELETE", { version }), ctx(series.id))).status).toBe(400);
    expect((await one.DELETE(request("DELETE", { version: 2 }), ctx(series.id))).status).toBe(200);
    expect((await one.GET(request("GET"), ctx(series.id))).status).toBe(404);
  });

  it("geçersiz istek 400, okunamayan kayıt 500", async () => {
    const { store } = await fixture();
    expect((await list.POST(request("POST", "nope"))).status).toBe(400);
    expect((await list.POST(request("POST", { name: "A", cast: [] }))).status).toBe(400);
    expect((await one.PUT(request("PUT", "nope"), ctx("abcdefgh"))).status).toBe(400);
    await store.put("series/abcdefgh.json", new TextEncoder().encode("{"));
    expect((await list.GET(request("GET"))).status).toBe(500);
    deps.store = { list: async () => { throw new Error("disk"); }, get: async () => null };
    expect((await list.GET(request("GET"))).status).toBe(500);
  });

  it("ses: önce tutar, sonra örnek; bozuk istek reddedilir", async () => {
    const { generate } = await fixture();
    const quote = await voice.POST(request("POST", { type: "quote", providerId: "say:tts", lang: "en" }));
    expect(quote.headers.get("cache-control")).toBe("no-store");
    expect(await quote.json()).toMatchObject({ sentence: "Hi! This is how I sound in this series.", sample: { usd: 0 } });
    expect(generate).not.toHaveBeenCalled();
    const sample = await voice.POST(request("POST", { type: "sample", providerId: "say:tts", usd: 0, unpriced: ["a", 3] }));
    expect(await sample.json()).toEqual({ key: expect.stringContaining("assets/") });
    expect((await voice.POST(request("POST", { type: "sample", providerId: "say:tts" }))).status).toBe(200);
    const dialogue = await voice.POST(request("POST", { type: "dialogue", lang: "tr", parts: [{ providerId: "say:tts", text: "a" }] }));
    expect(await dialogue.json()).toEqual({ usd: 0, priceKnown: true, unknownProviders: [] });
    for (const body of [{ type: "other" }, { type: "quote", usd: -1 }, { type: "quote", usd: "1" }]) {
      expect((await voice.POST(request("POST", body))).status).toBe(400);
    }
    expect((await voice.POST(request("POST", { type: "quote", providerId: "none:tts" }))).status).toBe(400);
  });
});
