import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";

const spawnMock = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", async (orig) => ({ ...(await orig<object>()), spawn: spawnMock }));

describe("killTree", () => {
  it("signals the whole process group, escalates to SIGKILL and falls back to the child", async () => {
    const { killTree } = await import("../src/cli-jobs.ts");
    vi.useFakeTimers();
    const kill = vi.spyOn(process, "kill").mockImplementation(() => true);
    const child = Object.assign(new EventEmitter(), { pid: 4242, kill: vi.fn() });
    killTree(child as never, "linux");
    expect(kill).toHaveBeenCalledWith(-4242, "SIGTERM");
    vi.advanceTimersByTime(3000);
    expect(kill).toHaveBeenCalledWith(-4242, "SIGKILL");
    kill.mockClear();
    killTree(child as never, "linux");
    child.emit("exit");
    vi.advanceTimersByTime(3000);
    expect(kill).toHaveBeenCalledTimes(1);
    kill.mockImplementation(() => { throw new Error("ESRCH"); });
    killTree(child as never, "linux");
    expect(child.kill).toHaveBeenCalledWith("SIGTERM");
    killTree(Object.assign(new EventEmitter(), { kill: vi.fn(), pid: undefined }) as never, "linux");
    killTree(undefined, "linux");
    const noPid = { kill: vi.fn() };
    killTree(noPid as never, "win32");
    expect(noPid.kill).toHaveBeenCalled();
    kill.mockRestore();
    vi.useRealTimers();
  });

  it("bankFormOf yalnız `bank add` komutundan form alanlarını okur; model ve resim anahtarlarını almaz", async () => {
    const { bankFormOf } = await import("../src/cli-jobs.ts");
    expect(bankFormOf(["episode", "run"])).toBeUndefined();
    expect(bankFormOf(["bank", "list"])).toBeUndefined();
    expect(bankFormOf(["bank", "add", "--name", "Mina", "--desc", "x", "--models", "{\"a\":1}", "--reference-images", "[]", "--pack", "p", "--line"])).toEqual({ name: "Mina", description: "x", pack: "p" });
  });
});

describe("killTree (Windows)", () => {
  const fakeChild = (pid: number) => Object.assign(new EventEmitter(), { pid, kill: vi.fn() });

  it("taskkill ile ağacı kapatır; taskkill açılamazsa yalnız alt süreci kapatır", async () => {
    const { killTree } = await import("../src/cli-jobs.ts");
    const killer = new EventEmitter();
    spawnMock.mockReturnValueOnce(killer);
    const child = fakeChild(77);
    killTree(child as never, "win32");
    expect(spawnMock).toHaveBeenLastCalledWith("taskkill", ["/pid", "77", "/T", "/F"], { windowsHide: true, stdio: "ignore" });
    expect(child.kill).not.toHaveBeenCalled();
    killer.emit("error", new Error("ENOENT"));
    expect(child.kill).toHaveBeenCalledTimes(1);

    spawnMock.mockImplementationOnce(() => { throw new Error("EPERM"); });
    const second = fakeChild(78);
    killTree(second as never, "win32");
    expect(second.kill).toHaveBeenCalledTimes(1);
  });
});

describe("checkEpisodeBusy", () => {
  it("bozuk kilit dışındaki depo hatası yutulmaz", async () => {
    const { checkEpisodeBusy } = await import("../src/cli-jobs.ts");
    const store = { get: async () => { throw new Error("disk okunamadı"); } };
    await expect(checkEpisodeBusy({ store: store as never, episodeId: "e1", state: {}, fileStatus: "idle" })).rejects.toThrow("disk okunamadı");
  });
});

it("bridges SIGINT and SIGTERM to the same graceful cancellation", async () => {
  const { withCliCancellation } = await import("../src/cli-jobs.ts");
  for (const name of ["SIGINT", "SIGTERM"] as const) {
    const before = process.listenerCount(name);
    await expect(withCliCancellation(async (signal) => {
      process.emit(name);
      signal.throwIfAborted();
    })).rejects.toThrow();
    expect(process.listenerCount(name)).toBe(before);
  }
});

it("records Studio's cancellation after a killed child exits", async () => {
  const { spawnCliJob, cancelCliJob } = await import("../src/cli-jobs.ts");
  const { FsAssetStore, putJson, getJson } = await import("@ys/storage");
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "ys-stop-"));
  try {
    const store = new FsAssetStore(dir);
    const child = Object.assign(new EventEmitter(), { kill: vi.fn() });
    spawnMock.mockReturnValueOnce(child);
    const key = "projects/proj/works/work/state.json";
    await putJson(store, key, { id: "work", projectId: "proj", activeStage: "generate", lastError: { message: "failed" } });
    const job = spawnCliJob({ rootDir: dir, episodeId: "work", label: "photo", args: ["photo", "run", "proj", "work"], store });
    cancelCliJob(job);
    child.emit("exit", null, "SIGTERM");
    await vi.waitFor(async () => expect(await getJson(store, key)).toEqual({
      id: "work", projectId: "proj", stoppedAt: expect.any(String),
    }));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
