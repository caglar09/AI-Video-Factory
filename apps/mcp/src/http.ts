import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { formatText, LocalizedError, msg, redactSecrets, type MessageLocale } from "@ys/core";
import { createDefaultMcpDeps, createMcpServer, resolveMcpLocale, type McpServerDeps } from "./server.ts";

/** Streamable HTTP aktarımı için varsayılan dinleme portu. */
export const DEFAULT_MCP_HTTP_PORT = 8765;
/** Varsayılan eşzamanlı oturum üst sınırı. */
export const DEFAULT_MCP_HTTP_MAX_SESSIONS = 16;
/** Varsayılan boşta kalan oturum zaman aşımı (30 dakika). */
export const DEFAULT_MCP_HTTP_SESSION_IDLE_MS = 30 * 60 * 1000;
/** Güvenlik gereği yalnızca loopback arayüzüne bağlanır. */
export const MCP_HTTP_BIND_HOST = "127.0.0.1";
/** Varsayılan izinli Host adları (DNS rebinding koruması). */
const DEFAULT_ALLOWED_HOSTS = ["localhost", "127.0.0.1", "[::1]", "::1"] as const;

export interface StartHttpMcpOptions {
  deps?: McpServerDeps;
  port?: number;
  token?: string;
  hostsEnv?: string;
  locale?: MessageLocale;
  enableJsonResponse?: boolean;
  maxSessions?: number;
  sessionIdleTimeoutMs?: number;
}

export interface RunningHttpMcp {
  server: Server;
  port: number;
  url: string;
  close: () => Promise<void>;
}

/** `YS_MCP_HTTP_PORT` değerini çözer; geçersizse yerelleştirilmiş hata fırlatır. */
export function resolveHttpPort(raw: string | undefined = process.env.YS_MCP_HTTP_PORT): number {
  if (!raw?.trim()) return DEFAULT_MCP_HTTP_PORT;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new LocalizedError(msg("mcp.http.badPort", { port: raw }));
  }
  const port = Number(trimmed);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new LocalizedError(msg("mcp.http.badPort", { port: raw }));
  }
  return port;
}

/** `YS_MCP_HTTP_TOKEN` değerini zorunlu olarak okur; eksikse sunucunun başlamasını reddeder. */
export function resolveHttpToken(raw: string | undefined = process.env.YS_MCP_HTTP_TOKEN): string {
  const token = raw?.trim() ?? "";
  if (!token) {
    throw new LocalizedError(msg("mcp.http.missingToken"));
  }
  return token;
}

/** `YS_MCP_HOSTS` ve yerleşik loopback adlarından izinli Host kümesini kurar. */
export function resolveAllowedMcpHosts(raw: string | undefined = process.env.YS_MCP_HOSTS): Set<string> {
  const allowed = new Set<string>(DEFAULT_ALLOWED_HOSTS);
  if (raw?.trim()) {
    for (const part of raw.split(/[\s,;]+/)) {
      const clean = part.trim().toLowerCase().replace(/\.$/, "");
      if (clean) allowed.add(clean);
    }
  }
  return allowed;
}

function normalizeHostName(rawHost: string): string | null {
  try {
    const parsed = new URL(`http://${rawHost.trim()}`);
    if (parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) {
      return null;
    }
    return parsed.hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    return null;
  }
}

/** Host başlığının izin verilen yerel veya `YS_MCP_HOSTS` listesinden biri olduğunu doğrular. */
export function isAllowedHttpHost(hostHeader: string | undefined, allowedHosts: ReadonlySet<string>): boolean {
  if (!hostHeader?.trim()) return false;
  const hostname = normalizeHostName(hostHeader);
  if (!hostname) return false;
  const unwrapped = hostname.startsWith("[") && hostname.endsWith("]") ? hostname.slice(1, -1) : hostname;
  return allowedHosts.has(hostname) || allowedHosts.has(unwrapped);
}

/** Tarayıcı köken (Origin) ve Sec-Fetch-Site başlıklarını DNS rebinding / CSRF saldırılarına karşı doğrular. */
export function isAllowedHttpOrigin(
  req: Pick<IncomingMessage, "headers">,
  hostHeader: string,
  allowedHosts: ReadonlySet<string>,
): boolean {
  const secFetchSite = typeof req.headers["sec-fetch-site"] === "string" ? req.headers["sec-fetch-site"].toLowerCase() : undefined;
  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    return false;
  }
  const originHeader = req.headers.origin;
  if (originHeader === undefined) return true;
  if (typeof originHeader !== "string" || !originHeader.trim()) return false;
  try {
    const originUrl = new URL(originHeader.trim());
    if (originUrl.protocol !== "http:" && originUrl.protocol !== "https:") return false;
    if (originUrl.host.toLowerCase() !== hostHeader.trim().toLowerCase()) return false;
    return isAllowedHttpHost(originUrl.host, allowedHosts);
  } catch {
    return false;
  }
}

/** Bearer belirtecini SHA-256 özeti üzerinden sabit zamanlı (`timingSafeEqual`) doğrular. */
export function isValidBearerToken(authHeader: string | undefined, expectedToken: string): boolean {
  const match = /^Bearer\s+(\S+)$/i.exec(authHeader?.trim() ?? "");
  const candidate = match ? match[1]! : "";
  const candidateDigest = createHash("sha256").update(candidate).digest();
  const expectedDigest = createHash("sha256").update(expectedToken).digest();
  return Boolean(match) && timingSafeEqual(candidateDigest, expectedDigest);
}

function sendJsonError(
  res: ServerResponse,
  status: number,
  locale: MessageLocale,
  key: Parameters<typeof msg>[0],
  params?: Record<string, string | number>,
  extraHeaders: Record<string, string> = {},
): void {
  const text = redactSecrets(formatText(locale, msg(key, params)));
  res.writeHead(status, {
    "content-type": "application/json",
    "cache-control": "no-store",
    ...extraHeaders,
  });
  res.end(JSON.stringify({ error: text, code: key }));
}

/** `YS_MCP_HTTP_MAX_SESSIONS` değerini çözer; geçersiz veya eksikse varsayılanı (16) döner. */
export function resolveHttpMaxSessions(raw: string | undefined = process.env.YS_MCP_HTTP_MAX_SESSIONS): number {
  const n = Number(raw?.trim());
  return Number.isInteger(n) && n >= 1 ? n : DEFAULT_MCP_HTTP_MAX_SESSIONS;
}

/** `YS_MCP_HTTP_IDLE_TIMEOUT_MS` değerini çözer; geçersiz veya eksikse 30 dakika döner. */
export function resolveHttpSessionIdleMs(raw: string | undefined = process.env.YS_MCP_HTTP_IDLE_TIMEOUT_MS): number {
  const n = Number(raw?.trim());
  return Number.isInteger(n) && n >= 1 ? n : DEFAULT_MCP_HTTP_SESSION_IDLE_MS;
}

interface HttpSessionEntry {
  server: McpServer;
  transport: StreamableHTTPServerTransport;
  idleTimer?: ReturnType<typeof setTimeout>;
}

/**
 * Streamable HTTP MCP sunucusunu yalnızca `127.0.0.1` üzerinde başlatır.
 * Bearer belirteci yoksa başlamayı reddeder; Host ve Origin denetimini her istekte uygular.
 */
export async function startHttpMcp(options: StartHttpMcpOptions = {}): Promise<RunningHttpMcp> {
  const deps = options.deps ?? createDefaultMcpDeps();
  const locale = options.locale ?? deps.locale ?? resolveMcpLocale();
  const port = options.port ?? resolveHttpPort();
  const token = options.token !== undefined ? resolveHttpToken(options.token) : resolveHttpToken();
  const maxSessions = Math.max(1, options.maxSessions ?? resolveHttpMaxSessions());
  const sessionIdleTimeoutMs = Math.max(1, options.sessionIdleTimeoutMs ?? resolveHttpSessionIdleMs());
  const allowedHosts = resolveAllowedMcpHosts(options.hostsEnv);
  const sessions = new Map<string, HttpSessionEntry>();

  const closeSession = async (sessionId: string, entry: HttpSessionEntry): Promise<void> => {
    sessions.delete(sessionId);
    clearTimeout(entry.idleTimer);
    await Promise.allSettled([entry.transport.close(), entry.server.close()]);
  };

  const touchSession = (sessionId: string, entry: HttpSessionEntry): void => {
    clearTimeout(entry.idleTimer);
    const timer = setTimeout(() => {
      void closeSession(sessionId, entry);
    }, sessionIdleTimeoutMs);
    timer.unref();
    entry.idleTimer = timer;
  };

  const handleHttpRequest = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const rawHost = typeof req.headers.host === "string" ? req.headers.host : "";
    if (!isAllowedHttpHost(rawHost, allowedHosts)) {
      sendJsonError(res, 403, locale, "mcp.http.forbiddenHost", { host: rawHost || "(empty)" });
      return;
    }

    if (!isAllowedHttpOrigin(req, rawHost, allowedHosts)) {
      sendJsonError(res, 403, locale, "mcp.http.forbiddenOrigin");
      return;
    }

    const authHeader = typeof req.headers.authorization === "string" ? req.headers.authorization : undefined;
    if (!isValidBearerToken(authHeader, token)) {
      sendJsonError(res, 401, locale, "mcp.http.unauthorized", undefined, {
        "www-authenticate": 'Bearer realm="ai-video-factory-mcp"',
      });
      return;
    }

    const url = new URL(req.url ?? "/", `http://${rawHost}`);
    if (url.pathname !== "/mcp") {
      sendJsonError(res, 404, locale, "api.notFound");
      return;
    }

    const rawSessionHeader = req.headers["mcp-session-id"];
    const sessionHeader = typeof rawSessionHeader === "string" ? rawSessionHeader : undefined;

    if (sessionHeader) {
      const existing = sessions.get(sessionHeader);
      if (!existing) {
        sendJsonError(res, 404, locale, "mcp.http.badSession");
        return;
      }
      touchSession(sessionHeader, existing);
      await existing.transport.handleRequest(req, res);
      return;
    }

    if (req.method !== "POST") {
      sendJsonError(res, 400, locale, "mcp.http.badSession");
      return;
    }

    if (sessions.size >= maxSessions) {
      sendJsonError(res, 503, locale, "mcp.http.tooManySessions");
      return;
    }

    const mcpServer = createMcpServer(deps);
    let transport: StreamableHTTPServerTransport;
    transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      enableJsonResponse: options.enableJsonResponse,
      onsessioninitialized: (sessionId) => {
        const entry: HttpSessionEntry = { server: mcpServer, transport };
        sessions.set(sessionId, entry);
        touchSession(sessionId, entry);
      },
    });
    transport.onclose = () => {
      const sid = transport.sessionId;
      const entry = sid ? sessions.get(sid) : undefined;
      if (sid) sessions.delete(sid);
      clearTimeout(entry?.idleTimer);
      void mcpServer.close();
    };

    await mcpServer.connect(transport);
    try {
      await transport.handleRequest(req, res);
    } finally {
      if (!transport.sessionId) {
        await Promise.allSettled([transport.close(), mcpServer.close()]);
      }
    }
  };

  const httpServer = createServer(async (req, res) => {
    try {
      await handleHttpRequest(req, res);
    } catch (err) {
      if (!res.headersSent) {
        res.writeHead(500, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: redactSecrets(err instanceof Error ? err.message : String(err)) }));
      }
    }
  });

  await new Promise<void>((resolveListen, rejectListen) => {
    const onError = (err: Error) => {
      httpServer.off("listening", onListening);
      rejectListen(err);
    };
    const onListening = () => {
      httpServer.off("error", onError);
      resolveListen();
    };
    httpServer.once("error", onError);
    httpServer.once("listening", onListening);
    httpServer.listen(port, MCP_HTTP_BIND_HOST);
  });

  const address = httpServer.address();
  /* v8 ignore next -- TCP listen başarıyla tamamlandıktan sonra address her zaman nesnedir */
  const boundPort = typeof address === "object" && address ? address.port : port;

  return {
    server: httpServer,
    port: boundPort,
    url: `http://${MCP_HTTP_BIND_HOST}:${boundPort}/mcp`,
    close: async () => {
      const entries = [...sessions.values()];
      sessions.clear();
      for (const e of entries) clearTimeout(e.idleTimer);
      await Promise.allSettled(entries.flatMap((e) => [e.transport.close(), e.server.close()]));
      await new Promise<void>((resolveClose) => {
        httpServer.close(() => resolveClose());
      });
    },
  };
}
