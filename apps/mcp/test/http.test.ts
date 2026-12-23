import { createServer, request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EpisodeRepo } from "@ys/pipeline/light";
import { FsAssetStore } from "@ys/storage";
import {
  DEFAULT_MCP_HTTP_MAX_SESSIONS,
  DEFAULT_MCP_HTTP_PORT,
  DEFAULT_MCP_HTTP_SESSION_IDLE_MS,
  isAllowedHttpHost,
  isAllowedHttpOrigin,
  isValidBearerToken,
  MCP_HTTP_BIND_HOST,
  resolveAllowedMcpHosts,
  resolveHttpMaxSessions,
  resolveHttpPort,
  resolveHttpSessionIdleMs,
  resolveHttpToken,
  startHttpMcp,
  type RunningHttpMcp,
} from "../src/http.ts";
import { createJobRunner } from "../src/jobs.ts";
import type { McpServerDeps } from "../src/server.ts";

function rawHttpCall(opts: {
  port: number;
  method: string;
  path: string;
  headers?: Record<string, string>;
  body?: string;
}): Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: string }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: MCP_HTTP_BIND_HOST,
        port: opts.port,
        method: opts.method,
        path: opts.path,
        headers: opts.headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c) => chunks.push(Buffer.from(c)));
        res.on("end", () => {
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
      },
    );
    req.on("error", reject);
    if (opts.body !== undefined) req.write(opts.body);
    req.end();
  });
}

/** İşletim sisteminin o an boş verdiği bir port. */
async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, MCP_HTTP_BIND_HOST, resolve));
  const { port } = probe.address() as AddressInfo;
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  return port;
}

describe("apps/mcp Streamable HTTP transport", () => {
  let rootDir: string;
  let store: FsAssetStore;
  let running: RunningHttpMcp | undefined;

  const makeDeps = (): McpServerDeps => ({
    rootDir,
    store,
    repo: new EpisodeRepo(store),
    ledgerSnapshot: async () => ({ entries: [], revision: "rev-0" }),
    estimateContext: async () => ({ providers: [], latency: {}, models: {} }),
    providers: [],
    jobs: createJobRunner({ rootDir, store, spawnImpl: vi.fn() as never }),
    workDirOf: (id) => join(rootDir, ".data", "episodes", id),
    locale: "en",
  });

  beforeEach(() => {
    rootDir = mkdtempSync(join(tmpdir(), "ys-mcp-http-"));
    mkdirSync(join(rootDir, ".data", "episodes"), { recursive: true });
    store = new FsAssetStore(join(rootDir, ".data", "assets"));
  });

  afterEach(async () => {
    if (running) {
      await running.close();
      running = undefined;
    }
    delete process.env.YS_MCP_HTTP_TOKEN;
    delete process.env.YS_MCP_HTTP_PORT;
    delete process.env.YS_MCP_HOSTS;
    rmSync(rootDir, { recursive: true, force: true });
  });

  it("validates HTTP port, token, host allowlist, origin, and constant-time bearer auth", () => {
    expect(resolveHttpPort(undefined)).toBe(DEFAULT_MCP_HTTP_PORT);
    expect(resolveHttpPort("9001")).toBe(9001);
    expect(() => resolveHttpPort("abc")).toThrow();
    expect(() => resolveHttpPort("0")).toThrow();
    expect(() => resolveHttpPort("70000")).toThrow();

    expect(resolveHttpMaxSessions(undefined)).toBe(DEFAULT_MCP_HTTP_MAX_SESSIONS);
    expect(resolveHttpMaxSessions("4")).toBe(4);
    expect(resolveHttpMaxSessions("0")).toBe(DEFAULT_MCP_HTTP_MAX_SESSIONS);
    expect(resolveHttpSessionIdleMs(undefined)).toBe(DEFAULT_MCP_HTTP_SESSION_IDLE_MS);
    expect(resolveHttpSessionIdleMs("5000")).toBe(5000);
    expect(resolveHttpSessionIdleMs("bad")).toBe(DEFAULT_MCP_HTTP_SESSION_IDLE_MS);

    expect(() => resolveHttpToken(undefined)).toThrow(/YS_MCP_HTTP_TOKEN/);
    expect(() => resolveHttpToken("   ")).toThrow(/YS_MCP_HTTP_TOKEN/);
    expect(resolveHttpToken(" secret-tok ")).toBe("secret-tok");

    const hosts = resolveAllowedMcpHosts("dev.local, extra.box.,   ");
    expect(resolveAllowedMcpHosts(" , ; ").has("localhost")).toBe(true);
    expect(isAllowedHttpHost("localhost:8765", hosts)).toBe(true);
    expect(isAllowedHttpHost("127.0.0.1:8765", hosts)).toBe(true);
    expect(isAllowedHttpHost("[::1]:8765", hosts)).toBe(true);
    expect(isAllowedHttpHost("dev.local:8765", hosts)).toBe(true);
    expect(isAllowedHttpHost("extra.box:8765", hosts)).toBe(true);
    expect(isAllowedHttpHost("evil.example:8765", hosts)).toBe(false);
    expect(isAllowedHttpHost(undefined, hosts)).toBe(false);
    expect(isAllowedHttpHost("user:pass@localhost", hosts)).toBe(false);
    expect(isAllowedHttpHost("bad host/path", hosts)).toBe(false);

    expect(isAllowedHttpOrigin({ headers: {} }, "127.0.0.1:8765", hosts)).toBe(true);
    expect(isAllowedHttpOrigin({ headers: { origin: "http://127.0.0.1:8765" } }, "127.0.0.1:8765", hosts)).toBe(true);
    expect(isAllowedHttpOrigin({ headers: { origin: "http://evil.example:8765" } }, "127.0.0.1:8765", hosts)).toBe(false);
    expect(isAllowedHttpOrigin({ headers: { origin: "ftp://127.0.0.1:8765" } }, "127.0.0.1:8765", hosts)).toBe(false);
    expect(isAllowedHttpOrigin({ headers: { origin: "not-a-url" } }, "127.0.0.1:8765", hosts)).toBe(false);
    expect(isAllowedHttpOrigin({ headers: { origin: "" } }, "127.0.0.1:8765", hosts)).toBe(false);
    expect(isAllowedHttpOrigin({ headers: { "sec-fetch-site": "cross-site" } }, "127.0.0.1:8765", hosts)).toBe(false);

    expect(isValidBearerToken("Bearer my-token", "my-token")).toBe(true);
    expect(isValidBearerToken("bearer my-token", "my-token")).toBe(true);
    expect(isValidBearerToken("Bearer short", "my-token")).toBe(false);
    expect(isValidBearerToken("Basic abc", "my-token")).toBe(false);
    expect(isValidBearerToken(undefined, "my-token")).toBe(false);
  });

  it("refuses to start without YS_MCP_HTTP_TOKEN and propagates listen errors", async () => {
    await expect(startHttpMcp({ deps: makeDeps(), port: 0 })).rejects.toThrow(/YS_MCP_HTTP_TOKEN/);
    await expect(startHttpMcp({ deps: makeDeps(), port: 0, token: "" })).rejects.toThrow(/YS_MCP_HTTP_TOKEN/);

    running = await startHttpMcp({ deps: makeDeps(), port: 0, token: "tok-1" });
    await expect(startHttpMcp({ deps: makeDeps(), port: running.port, token: "tok-1" })).rejects.toThrow();
  });

  it("binds 127.0.0.1 only, enforces Host/Origin/Bearer auth, and serves Streamable HTTP MCP sessions", async () => {
    running = await startHttpMcp({
      deps: makeDeps(),
      port: 0,
      token: "test-http-token",
      hostsEnv: "studio.local",
      enableJsonResponse: true,
    });
    expect(running.server.address()).toMatchObject({ address: "127.0.0.1", port: running.port });

    // Token olmadan -> 401
    const noAuth = await rawHttpCall({
      port: running.port,
      method: "POST",
      path: "/mcp",
      headers: { host: `127.0.0.1:${running.port}`, "content-type": "application/json" },
      body: "{}",
    });
    expect(noAuth.status).toBe(401);
    expect(noAuth.headers["www-authenticate"]).toContain("Bearer");

    // Host başlığı olmadan -> 403 (Node http.request default host eklediği için doğrudan request olayı ile)
    const noHostRes = {
      headersSent: false,
      writeHead: vi.fn(),
      end: vi.fn(),
    };
    running.server.emit(
      "request",
      { headers: { authorization: "Bearer test-http-token" }, method: "POST", url: "/mcp" } as never,
      noHostRes as never,
    );
    await vi.waitFor(() => expect(noHostRes.writeHead).toHaveBeenCalledWith(403, expect.any(Object)));

    // Geçersiz URL -> 500 iç hata yakalama
    const badReqUrl = await rawHttpCall({
      port: running.port,
      method: "POST",
      path: "http://[::1",
      headers: { host: `127.0.0.1:${running.port}`, authorization: "Bearer test-http-token" },
      body: "{}",
    });
    expect(badReqUrl.status).toBe(500);

    // Request event req.url undefined -> "/" fallback -> 404
    const fakeRes = {
      headersSent: false,
      writeHead: vi.fn(),
      end: vi.fn(),
    };
    running.server.emit(
      "request",
      { headers: { host: `127.0.0.1:${running.port}`, authorization: "Bearer test-http-token" }, method: "GET" } as never,
      fakeRes as never,
    );
    await vi.waitFor(() => expect(fakeRes.writeHead).toHaveBeenCalledWith(404, expect.any(Object)));

    // Yabancı Host -> 403
    const badHost = await rawHttpCall({
      port: running.port,
      method: "POST",
      path: "/mcp",
      headers: { host: "evil.example:8765", authorization: "Bearer test-http-token" },
      body: "{}",
    });
    expect(badHost.status).toBe(403);

    // Yabancı Origin -> 403
    const badOrigin = await rawHttpCall({
      port: running.port,
      method: "POST",
      path: "/mcp",
      headers: {
        host: `127.0.0.1:${running.port}`,
        origin: "https://attacker.example",
        authorization: "Bearer test-http-token",
      },
      body: "{}",
    });
    expect(badOrigin.status).toBe(403);

    // YS_MCP_HOSTS içindeki özel host kabul edilir, yanlış path 404
    const wrongPath = await rawHttpCall({
      port: running.port,
      method: "GET",
      path: "/other",
      headers: { host: `studio.local:${running.port}`, authorization: "Bearer test-http-token" },
    });
    expect(wrongPath.status).toBe(404);

    // Session olmadan GET /mcp -> 400; bilinmeyen session -> 404; çoklu session header -> 400
    const getNoSession = await rawHttpCall({
      port: running.port,
      method: "GET",
      path: "/mcp",
      headers: { host: `127.0.0.1:${running.port}`, authorization: "Bearer test-http-token" },
    });
    expect(getNoSession.status).toBe(400);

    const unknownSession = await rawHttpCall({
      port: running.port,
      method: "POST",
      path: "/mcp",
      headers: {
        host: `127.0.0.1:${running.port}`,
        authorization: "Bearer test-http-token",
        "mcp-session-id": "non-existent",
      },
      body: "{}",
    });
    expect(unknownSession.status).toBe(404);

    // Başlatma olmayan POST -> session oluşmaz ve temizlenir
    const badInit = await rawHttpCall({
      port: running.port,
      method: "POST",
      path: "/mcp",
      headers: {
        host: `127.0.0.1:${running.port}`,
        authorization: "Bearer test-http-token",
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(badInit.status).toBeGreaterThanOrEqual(400);

    // Gerçek StreamableHTTPClientTransport ile initialize + tools/list + styles_list + session close
    const client = new Client({ name: "http-test-client", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(running.url), {
      requestInit: {
        headers: {
          authorization: "Bearer test-http-token",
        },
      },
    });
    await client.connect(transport);
    const listed = await client.listTools();
    expect(listed.tools.map((t) => t.name)).toEqual(
      expect.arrayContaining(["episode_list", "bank_list", "gallery_list", "work_create", "styles_list", "settings_models_get", "settings_providers_get"]),
    );

    const stylesRes = await client.callTool({ name: "styles_list", arguments: {} });
    expect(stylesRes.isError).not.toBe(true);
    const structured = stylesRes.structuredContent as { total: number; styles: { id: string }[] };
    expect(structured.total).toBeGreaterThan(0);

    await transport.terminateSession();
    await client.close();

    // Varsayılan env (YS_MCP_HTTP_TOKEN + YS_MCP_HTTP_PORT) ile başlatma ve aktif oturumla close()
    const defaultClient = new Client({ name: "http-default-client", version: "1.0.0" });
    const defaultTransport = new StreamableHTTPClientTransport(new URL(running.url), {
      requestInit: { headers: { authorization: "Bearer test-http-token" } },
    });
    await defaultClient.connect(defaultTransport);
    await running.close();
    running = undefined;
    await defaultClient.close();

    process.env.YS_MCP_HTTP_TOKEN = "env-tok";
    const port = await freePort();
    process.env.YS_MCP_HTTP_PORT = String(port);
    const defaultEnvServer = await startHttpMcp();
    await defaultEnvServer.close();
    const envServer = await startHttpMcp({ deps: { ...makeDeps(), locale: undefined } });
    try {
      expect(envServer.port).toBe(port);
      // headersSent=true iken 500 yazılmaya çalışılmaz; non-Error fırlatma String(err) yolunu çalıştırır
      const sentRes = { headersSent: true, writeHead: vi.fn(), end: vi.fn() };
      envServer.server.emit("request", { headers: { host: `127.0.0.1:${envServer.port}`, authorization: "Bearer env-tok" }, url: "http://[::1", method: "POST" } as never, sentRes as never);
      const nonErrRes = { headersSent: false, writeHead: vi.fn(), end: vi.fn() };
      envServer.server.emit(
        "request",
        {
          get headers() {
            throw "non-error-boom";
          },
        } as never,
        nonErrRes as never,
      );
      await vi.waitFor(() => expect(nonErrRes.writeHead).toHaveBeenCalledWith(500, expect.any(Object)));
      expect(sentRes.writeHead).not.toHaveBeenCalled();
    } finally {
      await envServer.close();
    }

    // Bulgu 6: eşzamanlı oturum sınırı (503) ve boşta kalma zaman aşımıyla otomatik kapanış
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const cappedServer = await startHttpMcp({
      deps: makeDeps(),
      port: 0,
      token: "cap-tok",
      maxSessions: 1,
      sessionIdleTimeoutMs: 60_000,
    });
    try {
      const c1 = new Client({ name: "c1", version: "1.0.0" });
      const t1 = new StreamableHTTPClientTransport(new URL(cappedServer.url), {
        requestInit: { headers: { authorization: "Bearer cap-tok" } },
      });
      await c1.connect(t1);

      const rejectSecond = await rawHttpCall({
        port: cappedServer.port,
        method: "POST",
        path: "/mcp",
        headers: {
          host: `127.0.0.1:${cappedServer.port}`,
          authorization: "Bearer cap-tok",
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "c2", version: "1.0.0" } },
        }),
      });
      expect(rejectSecond.status).toBe(503);

      // Etkin istek timer'ı yeniler; ardından idle timeout geçince oturum düşer (404)
      await c1.listTools();
      await vi.advanceTimersByTimeAsync(60_001);

      const afterTimeout = await rawHttpCall({
        port: cappedServer.port,
        method: "POST",
        path: "/mcp",
        headers: {
          host: `127.0.0.1:${cappedServer.port}`,
          authorization: "Bearer cap-tok",
          "mcp-session-id": t1.sessionId!,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
      });
      expect(afterTimeout.status).toBe(404);
      await c1.close();
    } finally {
      vi.useRealTimers();
      await cappedServer.close();
    }
  });
});
