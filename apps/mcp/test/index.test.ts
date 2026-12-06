import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocalizedError, msg } from "@ys/core";

const connectSpy = vi.fn(async () => undefined);
const transportSpy = vi.fn();
const startHttpSpy = vi.fn(async () => ({ url: "http://127.0.0.1:8765/mcp", port: 8765, close: async () => undefined }));

vi.mock("@modelcontextprotocol/sdk/server/stdio.js", () => ({
  StdioServerTransport: class FakeStdioTransport {
    constructor() {
      transportSpy();
    }
  },
}));

vi.mock("../src/server.ts", () => ({
  createDefaultMcpDeps: () => ({}),
  createMcpServer: () => ({ connect: connectSpy }),
  resolveMcpLocale: () => "en",
}));

vi.mock("../src/http.ts", () => ({
  startHttpMcp: startHttpSpy,
}));

describe("apps/mcp index entrypoint", () => {
  const stderrChunks: string[] = [];
  let writeSpy: ReturnType<typeof vi.spyOn>;
  let exitSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.resetModules();
    connectSpy.mockReset();
    connectSpy.mockResolvedValue(undefined);
    transportSpy.mockReset();
    startHttpSpy.mockReset();
    startHttpSpy.mockResolvedValue({ url: "http://127.0.0.1:8765/mcp", port: 8765, close: async () => undefined });
    stderrChunks.length = 0;
    delete process.env.YS_MCP_HTTP;
    writeSpy = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
      stderrChunks.push(String(chunk));
      return true;
    });
    exitSpy = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
  });

  afterEach(() => {
    delete process.env.YS_MCP_HTTP;
    writeSpy.mockRestore();
    exitSpy.mockRestore();
  });

  it("connects McpServer to StdioServerTransport by default and supports HTTP via --http or YS_MCP_HTTP=1", async () => {
    const mod = await import("../src/index.ts");
    await new Promise((r) => setTimeout(r, 10));
    expect(transportSpy).toHaveBeenCalledTimes(1);
    expect(connectSpy).toHaveBeenCalledTimes(1);
    expect(startHttpSpy).not.toHaveBeenCalled();
    expect(exitSpy).not.toHaveBeenCalled();

    expect(mod.shouldStartHttp(["--http"], {})).toBe(true);
    expect(mod.shouldStartHttp([], { YS_MCP_HTTP: "1" })).toBe(true);
    expect(mod.shouldStartHttp([], { YS_MCP_HTTP: "0" })).toBe(false);

    await mod.startMcpFromCli(["--http"], {});
    expect(startHttpSpy).toHaveBeenCalledTimes(1);
    expect(stderrChunks.join("")).toContain("http://127.0.0.1:8765/mcp");

    await mod.startMcpFromCli([], { YS_MCP_HTTP: "1" });
    expect(startHttpSpy).toHaveBeenCalledTimes(2);
  });

  it("writes fatal LocalizedError, Error, and non-Error startup failures to stderr and exits with 1", async () => {
    connectSpy.mockRejectedValueOnce(new Error("transport failed"));
    await import("../src/index.ts");
    await new Promise((r) => setTimeout(r, 10));
    expect(stderrChunks.join("")).toContain("transport failed");
    expect(exitSpy).toHaveBeenCalledWith(1);

    vi.resetModules();
    connectSpy.mockRejectedValueOnce("string failure");
    await import("../src/index.ts");
    await new Promise((r) => setTimeout(r, 10));
    expect(stderrChunks.join("")).toContain("string failure");
    expect(exitSpy).toHaveBeenCalledWith(1);

    vi.resetModules();
    process.env.YS_MCP_HTTP = "1";
    startHttpSpy.mockRejectedValueOnce(new LocalizedError(msg("mcp.http.missingToken")));
    await import("../src/index.ts");
    await new Promise((r) => setTimeout(r, 10));
    expect(stderrChunks.join("")).toContain("YS_MCP_HTTP_TOKEN");
    expect(exitSpy).toHaveBeenCalledWith(1);
  });
});
