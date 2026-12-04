import { beforeEach, describe, expect, it, vi } from "vitest";
import { runSetup } from "./setup-checks.mjs";

const setupMocks = vi.hoisted(() => ({
  existsSync: vi.fn(() => true),
  copyFileSync: vi.fn(),
  spawnSync: vi.fn(() => ({ status: 0, error: undefined })),
}));

vi.mock("node:fs", () => ({ existsSync: setupMocks.existsSync, copyFileSync: setupMocks.copyFileSync }));
vi.mock("node:child_process", () => ({ spawnSync: setupMocks.spawnSync }));

beforeEach(() => {
  setupMocks.existsSync.mockReset().mockReturnValue(true);
  setupMocks.copyFileSync.mockReset();
  setupMocks.spawnSync.mockReset().mockReturnValue({ status: 0, error: undefined });
});

const fixture = (overrides: Partial<Parameters<typeof runSetup>[0]> = {}) => {
  const calls: unknown[][] = [];
  const print = vi.fn();
  const options = {
    nodeVersion: "v24.0.0",
    platform: "linux",
    cwd: "/project",
    exists: vi.fn(() => false),
    copy: vi.fn(),
    run: vi.fn((name: string) => ({ status: name === "pnpm" ? 0 : 1, error: undefined })),
    print,
    ...overrides,
  };
  return { options, calls, print };
};

describe("runSetup", () => {
  it("runs with no arguments using the safe defaults", () => {
    expect(runSetup()).toBe(0);
    expect(setupMocks.spawnSync).toHaveBeenCalledTimes(4);
    expect(setupMocks.existsSync).toHaveBeenCalled();
    expect(setupMocks.copyFileSync).not.toHaveBeenCalled();
  });

  it("checks required and optional tools and creates .env once without reading it", () => {
    const { options, print } = fixture();
    expect(runSetup(options)).toBe(0);
    expect(options.run).toHaveBeenCalledTimes(4);
    expect(options.copy).toHaveBeenCalledWith("/project/.env.example", "/project/.env");
    expect(options.exists).toHaveBeenCalledWith("/project/.env");
    expect(print).toHaveBeenCalledWith(expect.stringContaining("no values were read or printed"));
  });

  it("preserves an existing .env and reports missing required commands", () => {
    const { options, print } = fixture({
      exists: vi.fn(() => true),
      run: vi.fn(() => ({ status: 1, error: undefined })),
    });
    expect(runSetup(options)).toBe(1);
    expect(options.copy).not.toHaveBeenCalled();
    expect(print).toHaveBeenCalledWith("✗ pnpm is required.");
    expect(print).toHaveBeenCalledWith("✓ .env already exists (left unchanged).");
  });

  it("rejects unsupported Node versions and supports Windows command shims", () => {
    const { options, print } = fixture({ nodeVersion: "v20.10.0", platform: "win32" });
    expect(runSetup(options)).toBe(1);
    expect(print).toHaveBeenCalledWith(expect.stringContaining("Node.js 24 or newer is required"));
    expect(options.run).toHaveBeenCalledWith("pnpm", ["--version"], expect.objectContaining({ shell: true }));
  });

  it("handles invalid Node versions and errors from command lookup", () => {
    const { options } = fixture({
      nodeVersion: "not-a-version",
      run: vi.fn(() => ({ status: null, error: new Error("missing") })),
    });
    expect(runSetup(options)).toBe(1);
  });
});
