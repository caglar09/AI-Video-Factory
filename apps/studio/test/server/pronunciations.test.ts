import { describe, expect, it, vi } from "vitest";
import { InMemoryLedger, MediaGateway, type ProviderAdapter } from "@ys/media-gateway";
import { EpisodeRepo } from "@ys/pipeline/light";
import { makeState, MemStore, scene, voiceOf } from "../../../../packages/pipeline/test/pipeline-harness.ts";

const deps = vi.hoisted(() => ({ store: undefined as unknown, repo: undefined as unknown, gateway: undefined as unknown, ledger: undefined as unknown, busy: false }));
vi.mock("../../src/lib/server.ts", () => ({ store: () => deps.store, repo: () => deps.repo, episodeBusy: async () => deps.busy, listenGateway: () => deps.gateway, ledger: () => deps.ledger }));
const route = await import("../../src/app/api/episodes/[id]/pronunciations/route.ts");
const ctx = { params: Promise.resolve({ id: "pronunciation-fixture" }) };
const post = (body: unknown) => route.POST(new Request("http://localhost/", { method: "POST", body: JSON.stringify(body), headers: { "accept-language": "en" } }), ctx);
const get = () => route.GET(new Request("http://localhost/"), ctx);
async function fixture() {
  const store = new MemStore(), repo = new EpisodeRepo(store), state = makeState({}, { script: { scenes: [scene("s1", "C++")] }, voice: { s1: { ...voiceOf("s1"), text: "C++", spoken: "si pılas pılas" } }, done: { voice: "done", render: "done" }, render: { path: "old.mp4", at: "old", exportId: "old-export" } }); state.id = "pronunciation-fixture";
  await repo.save(state); deps.store = store; deps.repo = repo; deps.busy = false; return { state, repo };
}
describe("pronunciation dictionary API", () => {
  it("saves shared and episode rules without synthesis, then applies only the reviewed impact", async () => {
    const f = await fixture(), before = await (await get()).json();
    expect((await post({ type: "put", scope: "shared", written: "c++", spoken: "shared", revision: before.revision })).status).toBe(200);
    expect(await f.repo.load(f.state.id)).toEqual(f.state);
    const global = await (await get()).json(); expect(global.shared).toHaveLength(1);
    expect((await post({ type: "put", scope: "episode", written: "C++", spoken: "episode", fingerprint: global.fingerprint })).status).toBe(200);
    const local = await f.repo.load(f.state.id); expect(local.voice).toEqual(f.state.voice); expect(local.done.voice).toBe("done");
    const preview = await (await post({ type: "preview" })).json(); expect(preview.affected).toEqual(["s1"]); expect(preview.scenes[0].spoken).toBe("episode");
    expect((await post({ type: "apply", ...preview })).status).toBe(200);
    const applied = await f.repo.load(f.state.id); expect(applied.voice?.s1).toBeUndefined(); expect(applied.render).toEqual(f.state.render);
    expect((await post({ type: "apply", ...preview })).status).toBe(400);
    expect((await get()).headers.get("cache-control")).toBe("no-store");
  });
  it("rejects stale revisions, forged data and a live producer", async () => {
    await fixture();
    expect((await post({ type: "put", scope: "shared", written: "Alpha", spoken: "alfa", revision: 0 })).status).toBe(200);
    expect((await post({ type: "put", scope: "shared", written: "Beta", spoken: "beta", revision: 0 })).status).toBe(400);
    expect((await post({ type: "put", scope: "episode", written: "__proto__", spoken: "x", fingerprint: "forged" })).status).toBe(400);
    expect((await post({ type: "apply", revision: "bad" })).status).toBe(400);
    deps.busy = true; expect((await post({ type: "preview" })).status).toBe(400);
    expect((await route.GET(new Request("http://localhost/"), { params: Promise.resolve({ id: ".." }) })).status).toBe(400);
  });
  it("removes only a local preference and retains the shared fallback", async () => {
    await fixture();
    let view = await (await get()).json();
    await post({ type: "put", scope: "shared", written: "C++", spoken: "shared", revision: view.revision });
    await post({ type: "put", scope: "episode", written: "C++", spoken: "local", fingerprint: view.fingerprint });
    view = await (await get()).json();
    expect((await post({ type: "remove", scope: "episode", written: "c++", fingerprint: view.fingerprint })).status).toBe(200);
    view = await (await get()).json(); expect(view.effective.find((e: { written: string }) => e.written === "C++").spoken).toBe("shared");
  });
  it("rejects malformed/oversized requests before changing records and reports unreadable dictionaries", async () => {
    const f = await fixture();
    for (const body of [null, {}, { type: "put", scope: "invalid" }, { type: "put", scope: "shared", written: "Word", spoken: "word" }, { type: "put", scope: "episode", written: "Word", spoken: "word" }, { type: "apply", fingerprint: "fp", rulesFingerprint: "rules", revision: .5 }]) expect((await post(body)).status).toBe(400);
    expect((await route.POST(new Request("http://localhost/", { method: "POST", body: "x".repeat(4097) }), ctx)).status).toBe(400);
    expect((await route.POST(new Request("http://localhost/", { method: "POST", body: "{}" }), { params: Promise.resolve({ id: ".." }) })).status).toBe(400);
    expect(await f.repo.load(f.state.id)).toEqual(f.state);
    (deps.store as MemStore).putText("settings/pronunciations.json", "invalid JSON"); expect((await get()).status).toBe(400);
  });
});

describe("listening to one word", () => {
  function paidVoice() {
    const generate = vi.fn(async () => ({ files: [{ bytes: new TextEncoder().encode("ses"), mimeType: "audio/mpeg" }] }));
    const adapter: ProviderAdapter = { id: "paid:tts", local: false, capabilities: ["tts"], limits: {}, qualityPrior: 0.5, price: { unit: "per_1k_chars", usd: 100 }, generate };
    const ledger = new InMemoryLedger();
    deps.ledger = ledger;
    deps.gateway = new MediaGateway({ providers: [adapter], store: deps.store as MemStore, ledger });
    return generate;
  }
  const listen = (over: Record<string, unknown>) => post({ type: "listen", written: "Hz.", spoken: "hazreti", ...over });

  it("tells the price without calling and calls only with the price the user saw", async () => {
    await fixture();
    const generate = paidVoice();
    expect(await (await listen({ estimate: true })).json()).toEqual({ usd: 0.7, priceKnown: true, unknownProviders: [] });
    expect((await listen({})).status).not.toBe(200);
    expect((await listen({ usd: 0.1 })).status).not.toBe(200);
    expect(generate).not.toHaveBeenCalled();
    const made = await listen({ usd: 0.7 });
    expect(made.status).toBe(200);
    expect((await made.json()).key).toMatch(/^assets\//);
  });

  it("calls a voice with no reported price only when the request names it", async () => {
    await fixture();
    const generate = vi.fn(async () => ({ files: [{ bytes: new TextEncoder().encode("ses"), mimeType: "audio/mpeg" }] }));
    deps.ledger = new InMemoryLedger();
    deps.gateway = new MediaGateway({ providers: [{ id: "omni:tts", local: false, capabilities: ["tts"], limits: {}, qualityPrior: 0.5, price: { unit: "unknown" }, generate }], store: deps.store as MemStore, ledger: deps.ledger as InMemoryLedger });
    expect((await listen({ usd: 0 })).status).not.toBe(200);
    expect((await listen({ usd: 0, unpriced: ["other", 3] })).status).not.toBe(200);
    expect(generate).not.toHaveBeenCalled();
    expect((await listen({ usd: 0, unpriced: ["omni:tts"] })).status).toBe(200);
    expect(generate).toHaveBeenCalledOnce();
  });

  it("adds a voice estimate for the scenes to be read again, without calling", async () => {
    await fixture();
    const generate = paidVoice();
    // Kayıtlı okunuş güncel: yeniden okunacak sahne yok, tutar da yok.
    expect((await (await post({ type: "preview" })).json()).voiceCost).toBeUndefined();
    const view = await (await get()).json();
    await post({ type: "put", scope: "episode", written: "C++", spoken: "sipp", fingerprint: view.fingerprint });
    expect((await (await post({ type: "preview" })).json()).voiceCost).toEqual({ usd: 0.4, priceKnown: true, unknownProviders: [] });
    // Ses servisi yoksa tutar yazılmaz; etki yine döner.
    deps.gateway = new MediaGateway({ providers: [], store: deps.store as MemStore, ledger: new InMemoryLedger() });
    const bare = await (await post({ type: "preview" })).json();
    expect(bare.affected).toEqual(["s1"]);
    expect(bare.voiceCost).toBeUndefined();
    expect(generate).not.toHaveBeenCalled();
  });

  it("refuses a bad word or amount and waits for a running job", async () => {
    await fixture();
    const generate = paidVoice();
    for (const body of [{ written: "" }, { spoken: 4 }, { usd: "1" }, { usd: -1 }, { usd: 1000 }]) expect((await listen(body)).status).toBe(400);
    deps.busy = true;
    expect((await listen({ usd: 0.7 })).status).toBe(400);
    expect(generate).not.toHaveBeenCalled();
  });
});
