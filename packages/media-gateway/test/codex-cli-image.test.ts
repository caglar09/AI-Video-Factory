import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const mocked = vi.hoisted(() => ({ spawn: vi.fn(), failTemp: false, home: "" }));
vi.mock("node:child_process", () => ({ spawn: mocked.spawn }));
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return { ...actual, mkdtemp: (...args: Parameters<typeof actual.mkdtemp>) => mocked.failTemp ? Promise.reject(new Error("temp failed")) : actual.mkdtemp(...args) };
});
vi.mock("node:os", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:os")>();
  return { ...actual, homedir: () => mocked.home || actual.homedir() };
});
import { CodexCliImageAdapter } from "../src/index.ts";

const PNG = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(24)]);
const ctx = { fetch: globalThis.fetch };
const req = { capability: "t2i" as const, quality: "standard" as const, prompt: "simple apple" };
let home = "";

async function setupImage(file = "one.png", bytes = PNG) {
  home = mkdtempSync(join(tmpdir(), "ys-codex-home-"));
  mocked.home = home;
  const dir = join(home, "generated_images", "session");
  mkdirSync(dir, { recursive: true });
  const path = join(dir, file);
  writeFileSync(path, bytes);
  vi.stubEnv("CODEX_HOME", home);
  return path;
}

function completes(line: string) {
  mocked.spawn.mockImplementation(() => {
    const child = new EventEmitter() as EventEmitter & { stdout: PassThrough; stderr: PassThrough; kill: ReturnType<typeof vi.fn> };
    child.stdout = new PassThrough(); child.stderr = new PassThrough(); child.kill = vi.fn();
    queueMicrotask(() => { child.stdout.write(`${line}\n`); child.stdout.end(); child.stderr.end(); child.emit("close", 0); });
    return child;
  });
}

afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); if (home) rmSync(home, { recursive: true, force: true }); home = ""; mocked.home = ""; mocked.failTemp = false; vi.clearAllMocks(); });

describe("Codex CLI image adapter", () => {
  it("spawns one read-only ephemeral request and returns a validated PNG", async () => {
    const savedPath = await setupImage();
    completes(JSON.stringify({ type: "item.completed", item: { type: "imageGeneration", savedPath } }));
    const result = await new CodexCliImageAdapter().generate(req, ctx);
    expect(result.files[0]).toMatchObject({ mimeType: "image/png" });
    expect([...result.files[0]!.bytes]).toEqual([...PNG]);
    const [command, args, options] = mocked.spawn.mock.calls[0]!;
    expect(command).toBe("codex");
    expect(args).toContain("read-only"); expect(args).toContain("--ephemeral"); expect(args).toContain("--skip-git-repo-check"); expect(args).toContain("--ignore-user-config");
    expect(options).toMatchObject({ shell: false, cwd: args[args.indexOf("-C") + 1] });
    expect(args.at(-1)).toContain(JSON.stringify("simple apple"));
  });

  it("maps subscription quota JSONL errors to provider failures", async () => {
    completes(JSON.stringify({ type: "item.completed", item: { type: "error", error: { type: "usageLimitExceeded", limitId: "daily", resetsAt: "2030-01-01" } } }));
    await expect(new CodexCliImageAdapter().generate(req, ctx)).rejects.toThrow(/subscription quota exceeded.*daily/);
  });

  it("fills in missing quota metadata without leaking details", async () => {
    completes(JSON.stringify({ type: "error", error: { type: "usageLimitExceeded" } }));
    await expect(new CodexCliImageAdapter().generate(req, ctx)).rejects.toThrow(/unknown; resets unknown/);
  });

  it("rejects unsupported requests before starting Codex", async () => {
    const adapter = new CodexCliImageAdapter();
    await expect(adapter.generate({ ...req, capability: "i2i" as "t2i" }, ctx)).rejects.toThrow(/non-empty t2i/);
    await expect(adapter.generate({ ...req, prompt: " " }, ctx)).rejects.toThrow(/non-empty t2i/);
    expect(mocked.spawn).not.toHaveBeenCalled();
  });

  it("rejects a successful CLI run without an image event", async () => {
    completes(JSON.stringify({ type: "turn.completed", status: "completed" }));
    await expect(new CodexCliImageAdapter().generate(req, ctx)).rejects.toThrow(/savedPath/);
  });

  it("finds the single image saved for the current exec thread when JSONL omits it", async () => {
    await setupImage();
    const id = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
    const dir = join(home, "generated_images", id);
    mkdirSync(dir);
    writeFileSync(join(dir, "exec-e9e0fa39-6748-42e1-bd82-dd6b9639da09.png"), PNG);
    completes([
      { type: "thread.started", thread_id: id },
      { type: "turn.started" },
      { type: "item.completed", item: { type: "agent_message" } },
      { type: "item.completed", item: { type: "agent_message" } },
      { type: "turn.completed" },
    ].map((event) => JSON.stringify(event)).join("\n"));
    const result = await new CodexCliImageAdapter().generate(req, ctx);
    expect([...result.files[0]!.bytes]).toEqual([...PNG]);
    writeFileSync(join(dir, "exec-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.png"), PNG);
    await expect(new CodexCliImageAdapter().generate(req, ctx)).rejects.toThrow(/savedPath/);
  });

  it("rejects missing or invalid thread directories", async () => {
    home = mkdtempSync(join(tmpdir(), "ys-codex-home-"));
    vi.stubEnv("CODEX_HOME", home);
    completes(JSON.stringify({ type: "thread.started" }));
    await expect(new CodexCliImageAdapter().generate(req, ctx)).rejects.toThrow(/savedPath/);
    completes(JSON.stringify({ type: "thread.started", thread_id: "../../outside" }));
    await expect(new CodexCliImageAdapter().generate(req, ctx)).rejects.toThrow(/savedPath/);
    completes(JSON.stringify({ type: "thread.started", thread_id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee" }));
    await expect(new CodexCliImageAdapter().generate(req, ctx)).rejects.toThrow(/savedPath/);
    mkdirSync(join(home, "generated_images"));
    await expect(new CodexCliImageAdapter().generate(req, ctx)).rejects.toThrow(/savedPath/);
  });

  it("clears the concurrency guard when temporary workspace creation fails", async () => {
    completes(JSON.stringify({ type: "turn.completed" }));
    mocked.failTemp = true;
    const adapter = new CodexCliImageAdapter();
    await expect(adapter.generate(req, ctx)).rejects.toThrow("temp failed");
    mocked.failTemp = false;
    await expect(adapter.generate(req, ctx)).rejects.toThrow(/savedPath/);
  });

  it("rejects a saved path outside the generated image root", async () => {
    const savedPath = await setupImage();
    completes(JSON.stringify({ type: "item.completed", item: { type: "imageGeneration", savedPath: join(home, "outside.png") } }));
    await expect(new CodexCliImageAdapter().generate(req, ctx)).rejects.toThrow(/outside/);
    expect(savedPath).toContain("generated_images");
  });

  it.each([["broken.png", Buffer.concat([Buffer.alloc(8), Buffer.alloc(24)])], ["broken.jpg", PNG]])("rejects malformed or non-PNG output %s", async (file, bytes) => {
    const savedPath = await setupImage(file, bytes);
    completes(JSON.stringify({ type: "item.completed", item: { type: "imageGeneration", savedPath } }));
    await expect(new CodexCliImageAdapter().generate(req, ctx)).rejects.toThrow(/outside|PNG|size/);
  });

  it("rejects images over the size limit and files shorter than the PNG signature", async () => {
    const tooLarge = await setupImage("large.png", Buffer.alloc(25 * 1024 * 1024 + 1));
    completes(JSON.stringify({ type: "item.completed", item: { type: "imageGeneration", savedPath: tooLarge } }));
    await expect(new CodexCliImageAdapter().generate(req, ctx)).rejects.toThrow(/size/);
    const tooSmall = await setupImage("small.png", Buffer.alloc(7));
    completes(JSON.stringify({ type: "item.completed", item: { type: "imageGeneration", savedPath: tooSmall } }));
    await expect(new CodexCliImageAdapter().generate(req, ctx)).rejects.toThrow(/size/);
  });

  it("uses the default Codex home when CODEX_HOME is unset", async () => {
    await setupImage();
    const defaultRoot = join(home, ".codex");
    mkdirSync(join(defaultRoot, "generated_images"), { recursive: true });
    const savedPath = join(defaultRoot, "generated_images", "fallback.png");
    writeFileSync(savedPath, PNG);
    vi.stubEnv("CODEX_HOME", "");
    completes(JSON.stringify({ type: "item.completed", item: { type: "imageGeneration", savedPath } }));
    await expect(new CodexCliImageAdapter().generate(req, ctx)).resolves.toMatchObject({ files: [{ mimeType: "image/png" }] });
  });

  it("rejects CLI startup errors and non-zero exits", async () => {
    const child = new EventEmitter() as EventEmitter & { stdout: PassThrough; stderr: PassThrough; kill: ReturnType<typeof vi.fn> };
    child.stdout = new PassThrough(); child.stderr = new PassThrough(); child.kill = vi.fn();
    mocked.spawn.mockReturnValueOnce(child);
    const failedToStart = new CodexCliImageAdapter().generate(req, ctx);
    await vi.waitFor(() => expect(mocked.spawn).toHaveBeenCalledOnce());
    child.emit("error", new Error("spawn failed"));
    await expect(failedToStart).rejects.toThrow("spawn failed");
    mocked.spawn.mockImplementationOnce(() => {
      const exited = new EventEmitter() as EventEmitter & { stdout: PassThrough; stderr: PassThrough; kill: ReturnType<typeof vi.fn> };
      exited.stdout = new PassThrough(); exited.stderr = new PassThrough(); exited.kill = vi.fn();
      queueMicrotask(() => { exited.stderr.write("codex failed"); exited.emit("close", 2); });
      return exited;
    });
    await expect(new CodexCliImageAdapter().generate(req, ctx)).rejects.toThrow("codex failed");
    mocked.spawn.mockImplementationOnce(() => {
      const exited = new EventEmitter() as EventEmitter & { stdout: PassThrough; stderr: PassThrough; kill: ReturnType<typeof vi.fn> };
      exited.stdout = new PassThrough(); exited.stderr = new PassThrough(); exited.kill = vi.fn();
      queueMicrotask(() => exited.emit("close", 3));
      return exited;
    });
    await expect(new CodexCliImageAdapter().generate(req, ctx)).rejects.toThrow("Codex exited with status 3");
  });

  it("rejects a second concurrent request on the same adapter instance", async () => {
    const child = new EventEmitter() as EventEmitter & { stdout: PassThrough; stderr: PassThrough; kill: ReturnType<typeof vi.fn> };
    child.stdout = new PassThrough(); child.stderr = new PassThrough(); child.kill = vi.fn();
    mocked.spawn.mockReturnValue(child);
    const adapter = new CodexCliImageAdapter();
    const first = adapter.generate(req, ctx);
    await vi.waitFor(() => expect(mocked.spawn).toHaveBeenCalledOnce());
    await expect(adapter.generate(req, ctx)).rejects.toThrow(/one concurrent request/);
    child.emit("close", 0);
    await expect(first).rejects.toThrow(/savedPath/);
  });

  it("kills the child at the timeout", async () => {
    const child = new EventEmitter() as EventEmitter & { stdout: PassThrough; stderr: PassThrough; kill: ReturnType<typeof vi.fn> };
    child.stdout = new PassThrough(); child.stderr = new PassThrough(); child.kill = vi.fn();
    mocked.spawn.mockReturnValue(child);
    vi.spyOn(globalThis, "setTimeout").mockImplementation(((callback: () => void) => { queueMicrotask(callback); return 1; }) as typeof setTimeout);
    const pending = new CodexCliImageAdapter().generate(req, ctx);
    await expect(pending).rejects.toThrow(/timed out/);
    expect(child.kill).toHaveBeenCalledWith("SIGKILL");
  });
});
