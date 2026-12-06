import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const connectSpy = vi.fn(async () => undefined);
const transportSpy = vi.fn();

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
    stderrChunks.length = 0;
    writeSpy = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
      stderrChunks.push(String(chunk));
      return true;
    });
    exitSpy = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
  });

  afterEach(() => {
    writeSpy.mockRestore();
    exitSpy.mockRestore();
  });

  it("connects McpServer to StdioServerTransport on startup", async () => {
    await import("../src/index.ts");
    await new Promise((r) => setTimeout(r, 10));
    expect(transportSpy).toHaveBeenCalledTimes(1);
    expect(connectSpy).toHaveBeenCalledTimes(1);
    expect(exitSpy).not.toHaveBeenCalled();
  });

  it("writes fatal Error and non-Error startup failures to stderr and exits with 1", async () => {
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
  });
});
