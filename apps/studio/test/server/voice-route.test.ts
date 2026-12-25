import { describe, expect, it, vi } from "vitest";
import { InMemoryLedger, MediaGateway, type ProviderAdapter } from "@ys/media-gateway";
import { EpisodeRepo, type EpisodeState } from "@ys/pipeline/light";
import { makeState, MemStore, scene } from "../../../../packages/pipeline/test/pipeline-harness.ts";

const deps = vi.hoisted(() => ({ store: undefined as unknown, repo: undefined as unknown, gateway: undefined as unknown, ledger: undefined as unknown, providers: [] as unknown[], busy: false }));
vi.mock("../../src/lib/server.ts", () => ({
  store: () => deps.store, repo: () => deps.repo, episodeBusy: async () => deps.busy, listenGateway: () => deps.gateway, ledger: () => deps.ledger,
  catalog: () => ({ providers: deps.providers }),
}));
const route = await import("../../src/app/api/episodes/[id]/voice/route.ts");

const ID = "ses-fixture";
const ctx = (id = ID) => ({ params: Promise.resolve({ id }) });
const get = (id?: string) => route.GET(new Request("http://localhost/"), ctx(id));
const post = (body: unknown, id?: string) => route.POST(new Request("http://localhost/", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", "accept-language": "en" } }), ctx(id));

async function fixture(over: Partial<EpisodeState> = {}, input: Partial<EpisodeState["input"]> = {}) {
  const store = new MemStore(), repo = new EpisodeRepo(store), ledger = new InMemoryLedger();
  const state = makeState(input, { script: { scenes: [scene("s1", "Kahve yasaktı. Halk yine de içti.")] }, ...over });
  state.id = ID;
  await repo.save(state);
  const generate = vi.fn(async () => ({ files: [{ bytes: new TextEncoder().encode("ses"), mimeType: "audio/mpeg" }] }));
  const adapter: ProviderAdapter = { id: "omni:tts", local: false, capabilities: ["tts"], limits: {}, qualityPrior: 0.5, price: { unit: "unknown" }, generate };
  Object.assign(deps, { store, repo, ledger, providers: [adapter], busy: false, gateway: new MediaGateway({ providers: [adapter], store, ledger }) });
  return { generate, repo };
}

describe("ses bölümünün ucu", () => {
  it("servisleri, seçimi, etkiyi ve örnek cümleyi verir; anahtar ve adres taşımaz", async () => {
    await fixture({}, { voiceChoice: { providerId: "omni:tts", voiceId: "nova" } });
    const res = await get();
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({
      impact: "save",
      services: [{ id: "omni:tts", service: "omni", model: "tts", billing: "unknown", needsVoiceId: false }],
      choice: { providerId: "omni:tts", voiceId: "nova" },
      voiceId: "",
      sentence: "Kahve yasaktı.",
    });
  });

  it("senaryo yoksa ya da anlatım boşsa cümle yoktur; sesi olmayan videoda da", async () => {
    await fixture({ script: undefined });
    expect(await (await get()).json()).not.toHaveProperty("sentence");
    await fixture({ script: { scenes: [scene("s1", "  ")] } });
    expect(await (await get()).json()).not.toHaveProperty("sentence");
    await fixture({}, { motion: { narration: false, colors: [], images: [] } });
    const view = await (await get()).json();
    expect(view).toMatchObject({ impact: "none", voiceId: "" });
    expect(view).not.toHaveProperty("sentence");
  });

  it("tutarı çağrısız söyler; örnek yalnız adı yazan servisle üretilir ve video değişmez", async () => {
    const { generate, repo } = await fixture();
    const before = await repo.load(ID);
    const quote = await (await post({ type: "quote", providerId: "omni:tts" })).json();
    expect(quote).toMatchObject({ sentence: "Kahve yasaktı.", sample: { priceKnown: false, unknownProviders: ["omni:tts"] } });
    expect(generate).not.toHaveBeenCalled();
    expect((await post({ type: "sample", providerId: "omni:tts", usd: 0 })).status).not.toBe(200);
    expect((await post({ type: "sample", providerId: "omni:tts", usd: 0, unpriced: [3] })).status).not.toBe(200);
    expect(generate).not.toHaveBeenCalled();
    const made = await post({ type: "sample", providerId: "omni:tts", usd: 0, unpriced: quote.sample.unknownProviders });
    expect(made.status).toBe(200);
    expect((await made.json()).key).toMatch(/^assets\//);
    expect(await repo.load(ID)).toEqual(before);
  });

  it("bozuk istek, bilinmeyen servis ve çalışan iş reddedilir", async () => {
    const { generate } = await fixture();
    for (const body of [null, {}, { type: "uygula" }, { type: "sample", usd: "1" }, { type: "sample", usd: -1 }, { type: "sample", usd: 1000 }, { type: "quote", providerId: "yok:tts" }]) expect((await post(body)).status).toBe(400);
    deps.busy = true;
    expect((await post({ type: "sample", providerId: "omni:tts", usd: 0 })).status).toBe(409);
    // Tutar sormak iş sürerken de serbesttir.
    expect((await post({ type: "quote", providerId: "omni:tts" })).status).toBe(200);
    expect(generate).not.toHaveBeenCalled();
    expect((await get("..")).status).toBe(400);
    expect((await post({ type: "quote" }, "..")).status).toBe(400);
    expect((await get("yok-boyle")).status).not.toBe(200);
  });
});
