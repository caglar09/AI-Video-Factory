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
    expect(bankFormOf(["bank", "fix", "a".repeat(32), "--note=x"])).toEqual({ drawing: "a".repeat(32) });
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
    await putJson(store, key, { id: "work", projectId: "proj", kind: "photo", done: {}, activeStage: "generate", lastError: { message: "failed" } });
    const job = spawnCliJob({ rootDir: dir, episodeId: "work", label: "photo", args: ["photo", "run", "proj", "work"], store });
    cancelCliJob(job);
    child.emit("exit", null, "SIGTERM");
    await vi.waitFor(async () => expect(await getJson(store, key)).toEqual({
      id: "work", projectId: "proj", kind: "photo", done: {}, stoppedAt: expect.any(String),
    }));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

describe("persistCliStop", () => {
  const at = "2026-12-22T10:00:00.000Z";
  async function withStore(run: (store: import("@ys/storage").FsAssetStore) => Promise<void>) {
    const { FsAssetStore } = await import("@ys/storage");
    const { mkdtemp, rm } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const dir = await mkdtemp(join(tmpdir(), "ys-stop-"));
    try { await run(new FsAssetStore(dir)); } finally { await rm(dir, { recursive: true, force: true }); }
  }

  it("closes the open stage of a killed episode and clears its error, but never touches newer or already stopped records", () => withStore(async (store) => {
    const { persistCliStop } = await import("../src/cli-jobs.ts");
    const { putJson, getJson } = await import("@ys/storage");
    const episode = (id: string, over: object = {}) => putJson(store, `episodes/${id}/state.json`, { id, createdAt: at, input: { topic: "t", lang: "tr", targetSec: 60, tier: "economy" }, done: {}, agentCostUsd: 0, ...over });
    const read = (id: string) => getJson<Record<string, unknown>>(store, `episodes/${id}/state.json`);
    const stop = (id: string, args = ["episode", "run", id]) => persistCliStop(store, args, { episodeId: id, startedAt: at, endedAt: at });
    await episode("open", { lastError: { stage: "voice", message: "SIGTERM", at }, stats: { style: { startedAt: at, endedAt: "earlier" }, voice: { startedAt: at } } });
    await stop("open");
    expect(await read("open")).toMatchObject({ stoppedAt: at, stats: { style: { endedAt: "earlier" }, voice: { endedAt: at } } });
    expect(await read("open")).not.toHaveProperty("lastError");
    await episode("plain");
    await stop("plain");
    expect(await read("plain")).toMatchObject({ stoppedAt: at });
    await episode("newer", { heartbeatAt: "2026-12-22T11:00:00.000Z" });
    await stop("newer");
    expect(await read("newer")).not.toHaveProperty("stoppedAt");
    await episode("before", { stoppedAt: "2026-12-22T09:00:00.000Z" });
    await stop("before");
    expect(await read("before")).toMatchObject({ stoppedAt: "2026-12-22T09:00:00.000Z" });
    // Durdurma onay kapısında ya da iş bittikten sonra geldiyse iş "durdu" olmaz.
    await episode("gate", { done: { style: at, story: at, script: at } });
    await stop("gate");
    expect(await read("gate")).not.toHaveProperty("stoppedAt");
    await stop("absent");
    expect(await read("absent")).toBeNull();
    // Üretim çalıştırmayan komutlar ve güvensiz kimlikler kayda dokunmaz.
    await stop("plain", ["bank", "add"]);
    await stop("plain", ["photo", "run", "../x"]);
    await stop("plain", []);
    await stop("plain", ["photo", "run"]);
    await stop("../plain");
  }));

  it("keeps a redacted line in the job log when the stop cannot be saved", async () => {
    const { spawnCliJob, cancelCliJob } = await import("../src/cli-jobs.ts");
    const child = Object.assign(new EventEmitter(), { kill: vi.fn() });
    spawnMock.mockReturnValueOnce(child);
    const fail = async () => { throw new Error("offline token=fake-token"); };
    const store = { get: fail, version: fail, compareAndSwap: fail, putVersioned: fail } as never;
    const job = spawnCliJob({ rootDir: "/tmp", episodeId: "e", label: "run", args: ["episode", "run", "e"], store });
    cancelCliJob(job);
    child.emit("exit", null, "SIGTERM");
    await vi.waitFor(() => expect(job.log.join("\n")).toContain("token=[gizli]"));
  });
});
