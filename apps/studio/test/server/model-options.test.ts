import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { msg } from "@ys/core";
import { saveAcpSettings, saveModelSettings, saveOpenAiProviders, saveRoutingSettings } from "@ys/pipeline/light";
import { FsAssetStore } from "@ys/storage";

vi.mock("server-only", () => ({}));
const state = vi.hoisted(() => ({ fail: false, store: undefined as FsAssetStore | undefined }));
vi.mock("../../src/lib/server", () => ({
  catalog: () => {
    if (state.fail) throw new Error("catalog failed");
    return {
      providers: [
        { id: "fal:test", local: false, billing: "paid", capabilities: ["t2i"], price: { unit: "per_output", usd: 0.02 }, verified: true, priceSource: { url: "https://example.test/price" } },
        { id: "legacy:test", local: false, capabilities: ["t2i"], price: { unit: "per_output", usd: 0.01 } },
        { id: "other:test", local: true, capabilities: ["i2v"], price: { unit: "free" } },
      ],
      skipped: [msg("gw.skip.noKey", { scope: "fal:*", key: "FAL_KEY" })],
    };
  },
  get store() {
    return state.store ? () => state.store! : undefined;
  },
}));

import { GET } from "../../src/app/api/model-options/route";

const dirs: string[] = [];
afterEach(() => {
  state.fail = false;
  state.store = undefined;
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("GET /api/model-options", () => {
  it("kullanılabilir modeli kalmayan görevin iç işaretini varsayılan diye göstermez", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ys-mo-"));
    dirs.push(dir);
    state.store = new FsAssetStore(dir);
    await saveRoutingSettings(state.store, { tasks: { story: { models: ["acp:gone:x"] } } });
    const body = await (await GET(new Request("http://localhost/api/model-options"))).json();
    expect(body.effectiveDefaults["story-architect"]).toBeUndefined();
    expect(body.effectiveDefaults.screenwriter).toBeTruthy();
  });

  it("lists only registered providers for the requested capability with localized availability", async () => {
    const response = await GET(new Request("http://localhost/api/model-options?capability=t2i&locale=en"));
    const body = await response.json();
    expect(body.providers).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "fal:test", verified: true, priceSource: { url: "https://example.test/price" }, billing: "paid" }),
      expect.objectContaining({ id: "legacy:test", verified: false }),
    ]));
    expect(body.providers).toHaveLength(2);
    expect(body.unavailable[0]).toContain("FAL_KEY");
    const turkish = await GET(new Request("http://localhost/api/model-options?capability=t2i&locale=tr"));
    expect((await turkish.json()).unavailable[0]).toContain("FAL_KEY");
    const either = await GET(new Request("http://localhost/api/model-options?capability=t2i,i2v"));
    expect((await either.json()).providers.map((p: { id: string }) => p.id)).toEqual(["fal:test", "legacy:test", "other:test"]);
    const local = await GET(new Request("http://localhost/api/model-options?capability=i2v"));
    expect((await local.json()).providers).toMatchObject([{ id: "other:test", billing: "free", verified: false }]);
  });

  it("includes discovered ACP choices and effective defaults when server.store is available", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ys-mo-"));
    dirs.push(dir);
    state.store = new FsAssetStore(dir);
    await saveAcpSettings(state.store, {
      backends: [
        {
          id: "agy",
          label: "Antigravity",
          command: "agy",
          args: ["acp"],
          models: [{ id: "gemini-pro", name: "Gemini Pro" }],
          custom: [],
          efforts: [],
          images: false,
        },
      ],
    });
    await saveOpenAiProviders(state.store, dir, [
      {
        id: "ollama",
        label: "Ollama",
        baseUrl: "http://localhost:11434",
        enabled: true,
        capabilities: { chat: true },
        models: { chat: ["qwen:7b"] },
      },
      {
        id: "off-oa",
        label: "Off",
        baseUrl: "http://localhost:11435",
        enabled: false,
        capabilities: { chat: true },
        models: { chat: ["hidden"] },
      },
      {
        id: "t2i-oa",
        label: "T2I Only",
        baseUrl: "http://localhost:11436",
        enabled: true,
        capabilities: { t2i: true },
        models: { t2i: "flux" },
      },
    ]);
    await saveModelSettings(state.store, { director: "acp:agy:gemini-pro" });
    const response = await GET(new Request("http://localhost/api/model-options?capability=t2i"));
    const body = await response.json();
    expect(body.agentChoices).toContain("acp:agy:gemini-pro");
    expect(body.agentChoices).toContain("openai:ollama:qwen:7b");
    expect(body.agentChoices).not.toContain("openai:off-oa:hidden");
    expect(body.effectiveDefaults.director).toBe("acp:agy:gemini-pro");
    expect(body.roles).toContain("director");
  });

  it("rejects an unknown capability and reports catalog failures", async () => {
    // Yetenek verilmezse yalnız ajan modelleri gelir; sağlayıcı listesi boştur.
    const agentsOnly = await GET(new Request("http://localhost/api/model-options"));
    expect(agentsOnly.status).toBe(200);
    expect((await agentsOnly.json()).providers).toEqual([]);
    expect((await GET(new Request("http://localhost/api/model-options?capability=custom"))).status).toBe(400);
    state.fail = true;
    expect((await GET(new Request("http://localhost/api/model-options?capability=t2i"))).status).toBe(400);
  });
});
