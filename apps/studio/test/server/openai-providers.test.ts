import { readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetRuntimeEnv } from "@ys/core";
import { loadModelSettings, saveModelSettings, secretsFilePath } from "@ys/pipeline/light";
import { resetStudio } from "./fakes.ts";

vi.mock("server-only", () => ({}));
vi.mock("@ys/media-gateway", async (orig) => ({
  ...(await orig<object>()),
  createProvidersFromEnv: (await import("./fakes.ts")).createProvidersFromEnv,
}));

const root = await vi.hoisted(async () => {
  const { tempRoot } = await import("./fakes.ts");
  const dir = tempRoot("ys-oa-api-");
  process.env.YS_ROOT = dir;
  delete process.env.STORE;
  delete process.env.LEDGER;
  return dir;
});

const server = await import("../../src/lib/server.ts");
const configApi = await import("../../src/lib/config-api.ts");
const oaRoute = await import("../../src/app/api/settings/openai-providers/route.ts");
const probeRoute = await import("../../src/app/api/settings/openai-providers/probe/route.ts");

const req = (url: string, init?: RequestInit) =>
  new Request(`http://localhost:3100${url}`, {
    headers: { "accept-language": "en-US,en;q=0.9", ...(init?.body ? { "content-type": "application/json" } : {}) },
    ...init,
  });

beforeEach(() => {
  resetStudio();
  resetRuntimeEnv();
  delete process.env.YS_OPENAI_PROVIDERS;
  delete process.env.YS_STUDIO_ALLOW_SECRETS;
  delete process.env.YS_ALLOW_REMOTE_URLS;
  rmSync(join(root, ".data"), { recursive: true, force: true });
});

afterEach(() => {
  vi.restoreAllMocks();
  resetRuntimeEnv();
  delete process.env.YS_OPENAI_PROVIDERS;
  delete process.env.YS_STUDIO_ALLOW_SECRETS;
  delete process.env.YS_ALLOW_REMOTE_URLS;
});

describe("OpenAI-compatible providers Studio API routes", () => {
  it("GET and PUT save providers and write-only secrets, clean stale models/secrets, and never return keys", async () => {
    const emptyGet = await oaRoute.GET(req("/api/settings/openai-providers"));
    expect(emptyGet.status).toBe(200);
    expect(await emptyGet.json()).toMatchObject({ items: [], source: "none" });

    const putRes = await oaRoute.PUT(
      req("/api/settings/openai-providers", {
        method: "PUT",
        body: JSON.stringify({
          providers: [
            {
              id: "ollama",
              label: "Ollama",
              baseUrl: "http://localhost:11434/",
              enabled: true,
              capabilities: { chat: true, t2i: true },
              models: { chat: ["qwen:7b"], t2i: "flux" },
              billing: { kind: "paid", chatInputPer1M: 1000, chatOutputPer1M: 2000, t2iPerImage: 40000 },
              qualityPrior: 0.85,
            },
          ],
          secrets: { OPENAI_COMPAT_KEY__OLLAMA: "sk-very-secret-value" },
        }),
      }),
    );
    expect(putRes.status).toBe(200);
    const rawPut = await putRes.text();
    expect(rawPut).not.toContain("sk-very-secret-value");

    const parsed = JSON.parse(rawPut) as {
      config: { openaiProviders: { items: { id: string; secretConfigured: boolean; secretSource: string }[]; source: string } };
      models: Record<string, string>;
    };
    expect(parsed.config.openaiProviders.source).toBe("panel");
    expect(parsed.config.openaiProviders.items[0]).toMatchObject({
      id: "ollama",
      baseUrl: "http://localhost:11434",
      secretConfigured: true,
      secretSource: "panel",
    });
    expect(readFileSync(secretsFilePath(root), "utf8")).toContain("sk-very-secret-value");

    // Seçilen model kaydedilip sağlayıcı silindiğinde model ve anahtar temizlenir.
    await saveModelSettings(server.store(), { director: "openai:ollama:qwen:7b" }, { rootDir: root });
    const cleared = await oaRoute.PUT(
      req("/api/settings/openai-providers", {
        method: "PUT",
        body: JSON.stringify({ providers: [] }),
      }),
    );
    expect(cleared.status).toBe(200);
    expect(await loadModelSettings(server.store(), { rootDir: root })).toEqual({});
    expect(readFileSync(secretsFilePath(root), "utf8")).not.toContain("sk-very-secret-value");
  });

  it("validates before writing, enforces YS_STUDIO_ALLOW_SECRETS=0 (403) and shell lock", async () => {
    // Geçersiz URL veya boş secret map/kötü değer reddedilir ve diske yazılmaz.
    const badUrl = await oaRoute.PUT(
      req("/api/settings/openai-providers", {
        method: "PUT",
        body: JSON.stringify({
          providers: [{ id: "remote", label: "R", baseUrl: "http://evil.example/v1", enabled: true, capabilities: { chat: true }, models: { chat: ["m"] } }],
          secrets: { OPENAI_COMPAT_KEY__REMOTE: "should-never-write" },
        }),
      }),
    );
    expect(badUrl.status).toBe(400);
    expect(await oaRoute.GET(req("/api/settings/openai-providers"))).toBeDefined();

    const badSecretType = await oaRoute.PUT(
      req("/api/settings/openai-providers", {
        method: "PUT",
        body: JSON.stringify({ secrets: { OPENAI_COMPAT_KEY__OLLAMA: 123 } }),
      }),
    );
    expect(badSecretType.status).toBe(400);

    // Empty secrets object does not fail
    const noopPut = await oaRoute.PUT(
      req("/api/settings/openai-providers", { method: "PUT", body: JSON.stringify({ secrets: {} }) }),
    );
    expect(noopPut.status).toBe(200);

    // YS_STUDIO_ALLOW_SECRETS=0 -> 403
    process.env.YS_STUDIO_ALLOW_SECRETS = "0";
    resetStudio();
    const forbidden = await oaRoute.PUT(
      req("/api/settings/openai-providers", {
        method: "PUT",
        body: JSON.stringify({ secrets: { OPENAI_COMPAT_KEY__OLLAMA: "x" } }),
      }),
    );
    expect(forbidden.status).toBe(403);
    delete process.env.YS_STUDIO_ALLOW_SECRETS;

    // Shell YS_OPENAI_PROVIDERS -> liste salt okunur (400), ama aynı kimliğe anahtar kaydedilebilir.
    process.env.YS_OPENAI_PROVIDERS = JSON.stringify([
      {
        id: "shell-oa",
        label: "Shell OA",
        baseUrl: "http://localhost:11434",
        enabled: true,
        capabilities: { chat: true },
        models: { chat: ["qwen"] },
      },
    ]);
    resetStudio();
    const locked = await oaRoute.PUT(
      req("/api/settings/openai-providers", {
        method: "PUT",
        body: JSON.stringify({ providers: [] }),
      }),
    );
    expect(locked.status).toBe(400);
    const keyForShell = await oaRoute.PUT(
      req("/api/settings/openai-providers", {
        method: "PUT",
        body: JSON.stringify({ secrets: { OPENAI_COMPAT_KEY__SHELL_OA: "shell-key-1" } }),
      }),
    );
    expect(keyForShell.status).toBe(200);

    // GET hata dalı + warnings biçimleme dalı + boş sources fallback dalı
    process.env.YS_OPENAI_PROVIDERS = "{bad-json";
    resetStudio();
    const warnGet = await oaRoute.GET(req("/api/settings/openai-providers"));
    expect((await warnGet.json()).warnings.length).toBeGreaterThan(0);
    delete process.env.YS_OPENAI_PROVIDERS;
    resetStudio();

    vi.spyOn(server, "studioConfigState").mockReturnValueOnce({
      config: { values: {} },
      sources: {},
      dotenv: {},
      effectiveEnv: {},
      openaiProviders: [
        {
          id: "unkeyed",
          label: "U",
          baseUrl: "http://localhost:1",
          enabled: true,
          capabilities: { chat: true },
          models: { chat: ["m"] },
          billing: { kind: "free" },
          qualityPrior: 0.8,
        },
      ],
      openaiProviderWarnings: [],
    });
    const fallbackView = await (await oaRoute.GET(req("/api/settings/openai-providers"))).json();
    expect(fallbackView.source).toBe("none");
    expect(fallbackView.items[0]).toMatchObject({ secretConfigured: false, secretSource: "none" });

    vi.spyOn(server, "studioConfigState").mockImplementationOnce(() => {
      throw new Error("boom");
    });
    expect((await oaRoute.GET(req("/api/settings/openai-providers"))).status).toBe(400);
  });

  it("probes saved instances and drafts via safe fetch and rejects SSRF URLs or unknown instances", async () => {
    const authSeen: (string | null)[] = [];
    const srv = createServer((httpReq, res) => {
      authSeen.push(httpReq.headers.authorization ?? null);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: [{ id: "m-one" }, { id: "m-two" }] }));
    });
    const otherAuthSeen: (string | null)[] = [];
    const otherSrv = createServer((httpReq, res) => {
      otherAuthSeen.push(httpReq.headers.authorization ?? null);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: [{ id: "other-model" }] }));
    });
    await new Promise<void>((resolve) => srv.listen(0, "127.0.0.1", resolve));
    await new Promise<void>((resolve) => otherSrv.listen(0, "127.0.0.1", resolve));
    const port = (srv.address() as { port: number }).port;
    const otherPort = (otherSrv.address() as { port: number }).port;

    try {
      await oaRoute.PUT(
        req("/api/settings/openai-providers", {
          method: "PUT",
          body: JSON.stringify({
            providers: [
              {
                id: "local-srv",
                label: "Local",
                baseUrl: `http://127.0.0.1:${port}`,
                enabled: true,
                capabilities: { chat: true },
                models: { chat: ["m-one"] },
              },
              {
                id: "no-key-srv",
                label: "NoKey",
                baseUrl: `http://127.0.0.1:${otherPort}`,
                enabled: true,
                capabilities: { chat: true },
                models: { chat: ["other-model"] },
              },
            ],
            secrets: { OPENAI_COMPAT_KEY__LOCAL_SRV: "sk-saved-srv" },
          }),
        }),
      );

      // Kayıtlı instance ile yoklama (kaydedilmiş gizli anahtarı kullanır; anahtarsız instance'da başlık göndermez)
      const savedProbe = await probeRoute.POST(
        req("/api/settings/openai-providers/probe", {
          method: "POST",
          body: JSON.stringify({ instanceId: "local-srv" }),
        }),
      );
      expect(savedProbe.status).toBe(200);
      expect(await savedProbe.json()).toEqual({ models: ["m-one", "m-two"] });
      expect(authSeen).toEqual(["Bearer sk-saved-srv"]);

      const unkeyedProbe = await probeRoute.POST(
        req("/api/settings/openai-providers/probe", {
          method: "POST",
          body: JSON.stringify({ instanceId: "no-key-srv" }),
        }),
      );
      expect(unkeyedProbe.status).toBe(200);
      expect(otherAuthSeen).toEqual([null]);

      // Taslak ile yoklama (taslak apiKey ile; kayıtlı key olmasa da çalışır)
      const draftProbe = await probeRoute.POST(
        req("/api/settings/openai-providers/probe", {
          method: "POST",
          body: JSON.stringify({ draft: { baseUrl: `http://127.0.0.1:${port}`, apiKey: "sk-draft-probe" } }),
        }),
      );
      expect(draftProbe.status).toBe(200);
      expect(authSeen).toEqual(["Bearer sk-saved-srv", "Bearer sk-draft-probe"]);

      // Taslak id bilinen instance ise ve canonical baseUrl eşleşiyorsa (sondaki `/` dahil) kayıtlı anahtar kullanılır.
      expect(
        await configApi.probeStudioOpenAiModels({
          draft: { id: "local-srv", baseUrl: `http://127.0.0.1:${port}/` },
        }),
      ).toEqual(["m-one", "m-two"]);
      expect(authSeen).toEqual(["Bearer sk-saved-srv", "Bearer sk-draft-probe", "Bearer sk-saved-srv"]);

      // Taslak id bilinen instance ile eşleşse bile canonical baseUrl değişmişse kayıtlı anahtar GÖNDERİLMEZ (env fallback dahil).
      process.env.OPENAI_COMPAT_KEY__LOCAL_SRV = "sk-saved-srv";
      const changedHostNoKey = await probeRoute.POST(
        req("/api/settings/openai-providers/probe", {
          method: "POST",
          body: JSON.stringify({ draft: { id: "local-srv", baseUrl: `http://127.0.0.1:${otherPort}` } }),
        }),
      );
      expect(changedHostNoKey.status).toBe(200);
      expect(await changedHostNoKey.json()).toEqual({ models: ["other-model"] });

      // Değişmiş hosta aynı istekte açıkça apiKey gönderilirse yalnızca o istekteki anahtar kullanılır.
      const changedHostWithDraftKey = await probeRoute.POST(
        req("/api/settings/openai-providers/probe", {
          method: "POST",
          body: JSON.stringify({
            draft: { id: "local-srv", baseUrl: `http://127.0.0.1:${otherPort}`, apiKey: "sk-explicit-new" },
          }),
        }),
      );
      expect(changedHostWithDraftKey.status).toBe(200);
      expect(otherAuthSeen).toEqual([null, null, "Bearer sk-explicit-new"]);

      // Hata durumları: bilinmeyen instance, eksik baseUrl, SSRF uzak URL, boş body
      expect(
        (await probeRoute.POST(req("/api/settings/openai-providers/probe", { method: "POST", body: JSON.stringify({ instanceId: "nope" }) }))).status,
      ).toBe(400);
      expect(
        (await probeRoute.POST(req("/api/settings/openai-providers/probe", { method: "POST", body: JSON.stringify({ draft: {} }) }))).status,
      ).toBe(400);
      expect(
        (await probeRoute.POST(req("/api/settings/openai-providers/probe", { method: "POST", body: JSON.stringify({}) }))).status,
      ).toBe(400);

      const ssrfRes = await probeRoute.POST(
        req("/api/settings/openai-providers/probe", {
          method: "POST",
          body: JSON.stringify({ draft: { baseUrl: "http://user:secret@169.254.169.254/latest" } }),
        }),
      );
      expect(ssrfRes.status).toBe(400);
      const ssrfText = await ssrfRes.text();
      expect(ssrfText).not.toContain("secret");
      expect(ssrfText).toContain("169.254.169.254");
    } finally {
      delete process.env.OPENAI_COMPAT_KEY__LOCAL_SRV;
      await new Promise<void>((resolve) => srv.close(() => resolve()));
      await new Promise<void>((resolve) => otherSrv.close(() => resolve()));
    }
  });

  it("keeps a typed key over the legacy one, and leaves the legacy key alone when no connections are sent", async () => {
    process.env.OMNIROUTE_KEY = "legacy-secret-key";
    resetRuntimeEnv();
    const put = (body: unknown) => oaRoute.PUT(req("/api/settings/openai-providers", { method: "PUT", body: JSON.stringify(body) }));
    const provider = { id: "typed", label: "Typed", baseUrl: "http://localhost:20128", enabled: true, capabilities: { chat: true }, models: { chat: ["a/b"] }, billing: { kind: "free" } };
    const secrets = () => { try { return readFileSync(secretsFilePath(root), "utf8"); } catch { return ""; } };
    try {
      const before = secrets();
      expect((await put({ migrateLegacyKeyTo: "typed" })).status).toBe(200);
      expect(secrets()).toBe(before);
      expect((await put({ providers: [provider], migrateLegacyKeyTo: "typed", secrets: { OPENAI_COMPAT_KEY__TYPED: "typed-by-user" } })).status).toBe(200);
      // Kullanıcının yazdığı anahtar kalır, eski anahtar bu bağlantıya kopyalanmaz.
      expect(secrets()).toContain("typed-by-user");
      expect(secrets()).not.toContain("legacy-secret-key");
    } finally {
      delete process.env.OMNIROUTE_KEY;
      delete process.env.OPENAI_COMPAT_KEY__TYPED;
    }
  });

  it("migrates the legacy OMNIROUTE_KEY to the new instance on the server and never returns it", async () => {
    process.env.OMNIROUTE_KEY = "legacy-secret-key";
    resetRuntimeEnv();
    try {
      const res = await oaRoute.PUT(
        req("/api/settings/openai-providers", {
          method: "PUT",
          body: JSON.stringify({
            providers: [{ id: "omniroute", label: "OmniRoute", baseUrl: "http://localhost:20128", enabled: true, capabilities: { chat: true }, models: { chat: ["a/b"] }, billing: { kind: "free" } }],
            migrateLegacyKeyTo: "omniroute",
          }),
        }),
      );
      expect(res.status).toBe(200);
      expect(JSON.stringify(await res.json())).not.toContain("legacy-secret-key");
      expect(readFileSync(secretsFilePath(root), "utf8")).toContain("OPENAI_COMPAT_KEY__OMNIROUTE");
    } finally {
      delete process.env.OMNIROUTE_KEY;
    }
  });
});
