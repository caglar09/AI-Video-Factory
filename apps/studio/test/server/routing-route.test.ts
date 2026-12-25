import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { saveAcpSettings, saveOpenAiProviders } from "@ys/pipeline/light";
import { FsAssetStore } from "@ys/storage";

vi.mock("server-only", () => ({}));
const state = vi.hoisted(() => ({ store: undefined as FsAssetStore | undefined }));
vi.mock("../../src/lib/server", () => ({
  catalog: () => ({
    providers: [
      { id: "local:img", local: true, capabilities: ["t2i"], price: { unit: "free" } },
      { id: "fal:img", local: false, billing: "paid", capabilities: ["t2i"], price: { unit: "per_output", usd: 0.02 } },
      { id: "tts:x", local: false, capabilities: ["tts"], price: { unit: "free" } },
      { id: "omni:img", local: false, capabilities: ["t2i"], price: { unit: "unknown" } },
    ],
    skipped: [],
  }),
  store: () => state.store!,
}));

import { GET, PUT } from "../../src/app/api/settings/routing/route";

const dirs: string[] = [];
afterEach(() => {
  state.store = undefined;
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const open = () => {
  const dir = mkdtempSync(join(tmpdir(), "ys-routing-"));
  dirs.push(dir);
  state.store = new FsAssetStore(dir);
};
/** Formun göndereceği sürüm: ayarı şimdi okumuş gibi. */
const current = async () => (await (await GET(new Request("http://localhost/api/settings/routing"))).json()).revision as string;

describe("/api/settings/routing", () => {
  it("returns options and the effective model of every task", async () => {
    open();
    const body = await (await GET(new Request("http://localhost/api/settings/routing"))).json();
    expect(body.routing).toEqual({ tasks: {} });
    expect(body.llmOptions.length).toBeGreaterThan(0);
    expect(body.mediaOptions.image.map((o: { id: string }) => o.id)).toEqual(["local:img", "fal:img", "omni:img"]);
    expect(body.mediaOptions.speech.map((o: { id: string }) => o.id)).toEqual(["tts:x"]);
    expect(body.tasks.find((t: { id: string }) => t.id === "story")).toMatchObject({ source: "default" });
  });

  it("saves the order as written, keeps a disconnected service and reports the new effective state", async () => {
    open();
    const response = await PUT(
      new Request("http://localhost/api/settings/routing", {
        method: "PUT",
        headers: { "content-type": "application/json", "x-settings-revision": await current() },
        body: JSON.stringify({ tasks: { image: { models: ["local:img", "fal:img", "ghost"], allowPaidFallback: false }, story: { models: ["claude-haiku-5-5"] } } }),
      }),
    );
    const body = await response.json();
    expect(body.routing.tasks.image.models).toEqual(["local:img", "fal:img", "ghost"]);
    expect(body.tasks.find((t: { id: string }) => t.id === "image")).toMatchObject({ model: "local:img", source: "task", fallbacks: [] });
    expect(body.tasks.find((t: { id: string }) => t.id === "story")).toMatchObject({ model: "claude-haiku-5-5", source: "task" });
  });

  it("reads an old record, keeps the paid-backup switch and reports a priceless server as unknown billing", async () => {
    open();
    // Eski kayıtta `autoPaidFallback` yok.
    await state.store!.put("settings/routing.json", Buffer.from(JSON.stringify({ tasks: { image: { models: ["fal:img"], allowPaidFallback: false } } })));
    const old = await (await GET(new Request("http://localhost/api/settings/routing"))).json();
    expect(old.routing.tasks.image).toEqual({ models: ["fal:img"], allowPaidFallback: false });
    const response = await PUT(
      new Request("http://localhost/api/settings/routing", {
        method: "PUT",
        headers: { "content-type": "application/json", "x-settings-revision": await current() },
        body: JSON.stringify({ tasks: { speech: { models: [], allowPaidFallback: false, autoPaidFallback: true } } }),
      }),
    );
    expect((await response.json()).routing.tasks.speech).toEqual({ models: [], allowPaidFallback: false, autoPaidFallback: true });
    expect(old.mediaOptions.image.find((o: { id: string }) => o.id === "omni:img")).toMatchObject({ billing: "unknown" });
  });

  it("offers ACP and OpenAI-compatible chat models with their billing", async () => {
    open();
    await saveAcpSettings(state.store!, { backends: [{ id: "agy", label: "Antigravity", command: "agy", args: ["acp"], models: [{ id: "gemini-pro", name: "Gemini Pro" }], custom: [], efforts: [], images: false }] });
    const dir = dirs[0]!;
    await saveOpenAiProviders(state.store!, dir, [
      { id: "ollama", label: "Ollama", baseUrl: "http://localhost:11434", enabled: true, capabilities: { chat: true }, models: { chat: ["qwen:7b"] }, billing: { kind: "free" } },
      // Fiyat yazılmamış kayıt ücretsiz sayılmaz.
      { id: "plain", label: "Plain", baseUrl: "http://localhost:11438", enabled: true, capabilities: { chat: true }, models: { chat: ["m"] } },
      { id: "cloud", label: "Cloud", baseUrl: "http://localhost:11437", enabled: true, capabilities: { chat: true }, models: { chat: ["big"] }, billing: { kind: "paid", chatInputPer1M: 1, chatOutputPer1M: 1 } },
    ]);
    const body = await (await GET(new Request("http://localhost/api/settings/routing"))).json();
    const byValue = Object.fromEntries(body.llmOptions.map((o: { id: string; billing: string }) => [o.id, o.billing]));
    expect(byValue["acp:agy:gemini-pro"]).toBe("subscription");
    expect(byValue["openai:ollama:qwen:7b"]).toBe("free");
    expect(byValue["openai:cloud:big"]).toBe("paid");
    expect(byValue["openai:plain:m"]).toBe("unknown");
  });

  it("answers bad bodies and failures with an error response", async () => {
    open();
    const bad = await PUT(new Request("http://localhost/api/settings/routing", { method: "PUT", headers: { "content-type": "application/json" }, body: "not json" }));
    expect(bad.status).toBe(400);
    state.store = undefined;
    const failed = await GET(new Request("http://localhost/api/settings/routing"));
    expect(failed.status).toBeGreaterThanOrEqual(400);
  });

  it("yeni ayarı eski formla değiştirtmez: uyuşmayan ya da eksik sürüm 409 alır ve hiçbir şey yazılmaz", async () => {
    open();
    await state.store!.put("settings/routing.json", Buffer.from(JSON.stringify({ tasks: { image: { models: ["local:img", "fal:img"], allowPaidFallback: true }, clip: { models: ["fal:img"], allowPaidFallback: true } } })));
    const read = async () => (await GET(new Request("http://localhost/api/settings/routing"))).json();
    // İki sekme aynı hâli okur.
    const first = await read();
    const second = await read();
    expect(first.revision).toBe(second.revision);
    const put = (body: unknown, revision?: string) =>
      PUT(new Request("http://localhost/api/settings/routing", {
        method: "PUT",
        headers: { "content-type": "application/json", ...(revision === undefined ? {} : { "x-settings-revision": revision }) },
        body: JSON.stringify(body),
      }));
    const off = { tasks: { image: { models: ["local:img", "fal:img"], allowPaidFallback: false }, clip: { models: ["fal:img"], allowPaidFallback: false } } };
    const closed = await (await put(off, first.revision)).json();
    expect(closed.revision).not.toBe(first.revision);
    // İkinci sekme yalnız sırayı değiştirir ama eski izinleri de taşır.
    const stale = { tasks: { image: { models: ["fal:img", "local:img"], allowPaidFallback: true }, clip: { models: ["fal:img"], allowPaidFallback: true } } };
    for (const revision of [second.revision, undefined]) {
      const refused = await put(stale, revision);
      expect(refused.status).toBe(409);
      expect((await refused.json()).error).toBeTruthy();
      expect((await read()).routing).toEqual(off);
    }
    expect((await put(stale, closed.revision)).status).toBe(200);
  });
});
