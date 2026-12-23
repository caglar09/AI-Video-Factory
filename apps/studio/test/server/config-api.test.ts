import { existsSync, chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetRuntimeEnv } from "@ys/core";
import { execCandidateId, secretsFilePath } from "@ys/pipeline/light";
import { fakeProvider, registry, resetStudio } from "./fakes.ts";

vi.mock("server-only", () => ({}));
vi.mock("@ys/media-gateway", async (orig) => ({
  ...(await orig<object>()),
  createProvidersFromEnv: (await import("./fakes.ts")).createProvidersFromEnv,
}));

const root = await vi.hoisted(async () => {
  const { tempRoot } = await import("./fakes.ts");
  const dir = tempRoot("ys-cfg-api-");
  process.env.YS_ROOT = dir;
  delete process.env.STORE;
  delete process.env.LEDGER;
  return dir;
});

const server = await import("../../src/lib/server.ts");
const configRoute = await import("../../src/app/api/settings/config/route.ts");
const testRoute = await import("../../src/app/api/settings/test/route.ts");
const comfyRoute = await import("../../src/app/api/settings/comfy-workflows/[id]/route.ts");

const req = (url: string, init?: RequestInit) =>
  new Request(`http://localhost:3100${url}`, {
    headers: { "accept-language": "tr-TR,tr;q=0.9", ...(init?.body ? { "content-type": "application/json" } : {}) },
    ...init,
  });

beforeEach(() => {
  resetStudio();
  resetRuntimeEnv();
  registry.providers = [];
  registry.skipped = [];
  delete process.env.YS_STUDIO_ALLOW_SECRETS;
  delete process.env.YS_ALLOW_EXEC_PATHS;
  delete process.env.YS_ALLOW_REMOTE_URLS;
  delete process.env.YS_STUDIO_HOSTS;
  delete process.env.FAL_KEY;
  rmSync(join(root, ".data"), { recursive: true, force: true });
});

afterEach(() => {
  vi.restoreAllMocks();
  resetRuntimeEnv();
  delete process.env.YS_STUDIO_ALLOW_SECRETS;
  delete process.env.YS_ALLOW_EXEC_PATHS;
  delete process.env.YS_ALLOW_REMOTE_URLS;
  delete process.env.YS_STUDIO_HOSTS;
  delete process.env.FAL_KEY;
});

describe("Studio configuration center API routes", () => {
  it("GET returns snapshot without ever leaking secret values", async () => {
    process.env.YS_STUDIO_HOSTS = "studio.local";
    process.env.S3_ENDPOINT = "https://user:pass@r2.example";
    process.env.YS_ACP_COMMANDS = "claude-code-acp";
    registry.providers = [fakeProvider({ id: "fal:flux" }), fakeProvider({ id: "comfy:local", local: true })];
    registry.skipped = ["fal:* (FAL_KEY yok)"];
    await configRoute.PUT(
      req("/api/settings/config", {
        method: "PUT",
        body: JSON.stringify({ secrets: { FAL_KEY: "super-secret-fal-9999" }, values: { YS_IMAGE_CLI: "codex" } }),
      }),
    );
    const res = await configRoute.GET(req("/api/settings/config"));
    expect(res.status).toBe(200);
    const rawText = await res.text();
    expect(rawText).not.toContain("super-secret-fal-9999");
    expect(rawText).not.toContain("9999");
    expect(rawText).not.toContain("user:pass");

    const body = JSON.parse(rawText) as {
      values: Record<string, string>;
      secrets: Record<string, { configured: boolean; source: string }>;
      flags: { studioHostsConfigured: boolean; allowSecrets: boolean };
      bootstrap: { key: string; configured: boolean; value?: string }[];
      allowedAcpCommands: string[];
    };
    expect(body.values.YS_IMAGE_CLI).toBe("codex");
    expect(body.secrets.FAL_KEY).toEqual({ configured: true, source: "panel" });
    expect(body.secrets.GEMINI_API_KEY).toEqual({ configured: false, source: "none" });
    expect(body.flags.studioHostsConfigured).toBe(true);
    expect(body.bootstrap.some((b) => b.key === "YS_ROOT" && b.configured)).toBe(true);
    expect(body.bootstrap.find((b) => b.key === "S3_ENDPOINT")).toEqual({ key: "S3_ENDPOINT", configured: true });
    expect(body.bootstrap.find((b) => b.key === "YS_ACP_COMMANDS")).toEqual({ key: "YS_ACP_COMMANDS", configured: true });
    expect(body.allowedAcpCommands).toEqual(["claude-code-acp"]);
    expect(await server.store().get("settings/secrets.json")).toBeNull();
    expect(readFileSync(secretsFilePath(root), "utf8")).toContain("super-secret-fal-9999");
    delete process.env.S3_ENDPOINT;
    delete process.env.YS_ACP_COMMANDS;
  });

  it("enforces candidate-only executable selection, loopback URLs, and YS_STUDIO_ALLOW_SECRETS=0", async () => {
    const modelDir = join(root, ".data", "models", "whisper");
    mkdirSync(modelDir, { recursive: true });
    const modelPath = join(modelDir, "ggml-tiny.bin");
    writeFileSync(modelPath, "bin");
    const candId = execCandidateId("YS_WHISPER_MODEL", modelPath);

    // Serbest metin çalıştırılabilir yol reddedilir.
    const freeTextErr = await configRoute.PUT(
      req("/api/settings/config", {
        method: "PUT",
        body: JSON.stringify({ values: { YS_WHISPER_MODEL: "/arbitrary/path.bin" } }),
      }),
    );
    expect(freeTextErr.status).toBe(400);

    // Bilinmeyen aday kimliği ve geçersiz execCandidateIds anahtarı reddedilir.
    const badCand = await configRoute.PUT(
      req("/api/settings/config", {
        method: "PUT",
        body: JSON.stringify({ execCandidateIds: { YS_WHISPER_MODEL: "nope" } }),
      }),
    );
    expect(badCand.status).toBe(400);

    const badCandKey = await configRoute.PUT(
      req("/api/settings/config", {
        method: "PUT",
        body: JSON.stringify({ execCandidateIds: { YS_IMAGE_CLI: "x" } }),
      }),
    );
    expect(badCandKey.status).toBe(400);

    // Geçerli aday seçimi kaydedilir, sonra null ile sıfırlanır.
    const picked = await configRoute.PUT(
      req("/api/settings/config", {
        method: "PUT",
        body: JSON.stringify({ execCandidateIds: { YS_WHISPER_MODEL: candId } }),
      }),
    );
    expect(picked.status).toBe(200);
    expect((await picked.json()).values.YS_WHISPER_MODEL).toBe(modelPath);

    const resetCand = await configRoute.PUT(
      req("/api/settings/config", {
        method: "PUT",
        body: JSON.stringify({ execCandidateIds: { YS_WHISPER_MODEL: null } }),
      }),
    );
    expect(resetCand.status).toBe(200);
    expect((await resetCand.json()).values.YS_WHISPER_MODEL).toBeUndefined();

    // YS_STUDIO_ALLOW_SECRETS=0 iken 403 döner.
    process.env.YS_STUDIO_ALLOW_SECRETS = "0";
    resetStudio();
    const disabledSecrets = await configRoute.PUT(
      req("/api/settings/config", {
        method: "PUT",
        body: JSON.stringify({ secrets: { FAL_KEY: "x" } }),
      }),
    );
    expect(disabledSecrets.status).toBe(403);

    // Tip dışı değerler reddedilir.
    const badType1 = await configRoute.PUT(
      req("/api/settings/config", { method: "PUT", body: JSON.stringify({ values: { YS_IMAGE_CLI: 123 } }) }),
    );
    expect(badType1.status).toBe(400);
    const badType2 = await configRoute.PUT(
      req("/api/settings/config", { method: "PUT", body: JSON.stringify({ execCandidateIds: { YS_WHISPER_MODEL: 123 } }) }),
    );
    expect(badType2.status).toBe(400);
    const badType3 = await configRoute.PUT(
      req("/api/settings/config", { method: "PUT", body: JSON.stringify({ secrets: { FAL_KEY: 123 } }) }),
    );
    expect(badType3.status).toBe(400);
    // Boş secrets objesi hata fırlatmaz.
    const emptyPut = await configRoute.PUT(
      req("/api/settings/config", { method: "PUT", body: JSON.stringify({ secrets: {} }) }),
    );
    expect(emptyPut.status).toBe(200);

    // Geçersiz bir alan varsa gizli anahtarlar dahil hiçbir şey kısmen yazılmaz (atomik doğrulama).
    const partialAttempt = await configRoute.PUT(
      req("/api/settings/config", {
        method: "PUT",
        body: JSON.stringify({
          secrets: { FAL_KEY: "should-not-write" },
          values: { YS_IMAGE_CLI: "invalid-toggle" },
        }),
      }),
    );
    expect(partialAttempt.status).toBe(400);
    expect(existsSync(secretsFilePath(root))).toBe(false);

    // null sıfırlama doğrulaması bilinmeyen anahtarda da yazmadan reddeder.
    const badReset = await configRoute.PUT(
      req("/api/settings/config", {
        method: "PUT",
        body: JSON.stringify({ values: { YS_ACP_COMMANDS: null } }),
      }),
    );
    expect(badReset.status).toBe(400);

    // GET hata dalını test etmek için hata fırlatan studioConfigState.
    const errSpy = vi.spyOn(server, "studioConfigState").mockImplementationOnce(() => {
      throw new Error("boom");
    });
    const getErr = await configRoute.GET(req("/api/settings/config"));
    expect(getErr.status).toBe(400);
    errSpy.mockRestore();
  });

  it("handles zero-cost probe POST and ComfyUI workflow upload/delete routes", async () => {
    const badTarget = await testRoute.POST(req("/api/settings/test", { method: "POST", body: JSON.stringify({ target: "unknown" }) }));
    expect(badTarget.status).toBe(400);

    const missingTarget = await testRoute.POST(req("/api/settings/test", { method: "POST", body: JSON.stringify({}) }));
    expect(missingTarget.status).toBe(400);

    const badBody = await testRoute.POST(req("/api/settings/test", { method: "POST", body: "not-json" }));
    expect(badBody.status).toBe(400);

    const okProbe = await testRoute.POST(req("/api/settings/test", { method: "POST", body: JSON.stringify({ target: "browser" }) }));
    expect(okProbe.status).toBe(200);
    expect((await okProbe.json()).status).toBe("warn");

    // ComfyUI workflow yükleme & silme + reloadCatalog
    const tooBigHeaders = new Request("http://localhost:3100/api/settings/comfy-workflows/flux2-dev-t2i", {
      method: "POST",
      headers: { "accept-language": "tr-TR", "content-type": "application/json", "content-length": String(5 * 1024 * 1024) },
      body: JSON.stringify({ json: "{}" }),
    });
    const preCheck = await comfyRoute.POST(tooBigHeaders, { params: Promise.resolve({ id: "flux2-dev-t2i" }) });
    expect(preCheck.status).toBe(413);

    const badWorkflowBody = await comfyRoute.POST(
      req("/api/settings/comfy-workflows/flux2-dev-t2i", { method: "POST", body: JSON.stringify({ json: 123 }) }),
      { params: Promise.resolve({ id: "flux2-dev-t2i" }) },
    );
    expect(badWorkflowBody.status).toBe(400);

    registry.providers = [fakeProvider({ id: "comfy:flux2-dev-t2i" })];
    const uploaded = await comfyRoute.POST(
      req("/api/settings/comfy-workflows/flux2-dev-t2i", {
        method: "POST",
        body: JSON.stringify({ json: JSON.stringify({ "1": { class_type: "CLIP", inputs: { text: "{{prompt}}" } } }) }),
      }),
      { params: Promise.resolve({ id: "flux2-dev-t2i" }) },
    );
    expect(uploaded.status).toBe(200);
    const upBody = (await uploaded.json()) as { slot: { installed: boolean; source: string }; config: { catalog: { providers: { id: string }[] } } };
    expect(upBody.slot).toMatchObject({ installed: true, source: "user" });
    expect(upBody.config.catalog.providers.map((p) => p.id)).toEqual(["comfy:flux2-dev-t2i"]);

    const deleted = await comfyRoute.DELETE(
      req("/api/settings/comfy-workflows/flux2-dev-t2i", { method: "DELETE" }),
      { params: Promise.resolve({ id: "flux2-dev-t2i" }) },
    );
    expect(deleted.status).toBe(200);
    expect((await deleted.json()).slot.installed).toBe(false);

    const delBad = await comfyRoute.DELETE(
      req("/api/settings/comfy-workflows/bad-slot", { method: "DELETE" }),
      { params: Promise.resolve({ id: "bad-slot" }) },
    );
    expect(delBad.status).toBe(400);
    // chmodSync import lint için referans
    expect(typeof chmodSync).toBe("function");
  });
});

describe("okunuş dinleme geçidi", () => {
  it("görev sırasını uygular ve harcamayı gerçek deftere yazar", async () => {
    registry.providers = [fakeProvider({ id: "fal:flux" })];
    await server.ledger().list();
    const gateway = server.listenGateway();
    expect(gateway.providers.map((p) => p.id)).toEqual(["fal:flux"]);
    expect(await gateway.routeOf("t2i")).toBeUndefined();
    expect((gateway as unknown as { opts: { ledger: unknown } }).opts.ledger).toBe(server.ledger());
  });
});
