import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";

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
