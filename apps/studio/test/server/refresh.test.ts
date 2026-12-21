import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetStudio } from "./fakes.ts";

vi.mock("server-only", () => ({}));
const refreshAllModels = vi.fn(async () => [{ id: "claude", label: "Claude Code", ok: true, source: "live", count: 2 }]);
vi.mock("@ys/pipeline/refresh", async () => {
  const actual = await vi.importActual<typeof import("@ys/pipeline/refresh")>("@ys/pipeline/refresh");
  return { ...actual, refreshAllModels: (...a: never[]) => (refreshAllModels as (...x: unknown[]) => unknown)(...a) };
});

await vi.hoisted(async () => {
  const { tempRoot } = await import("./fakes.ts");
  process.env.YS_ROOT = tempRoot();
  delete process.env.STORE;
  delete process.env.LEDGER;
});

const route = await import("../../src/app/api/settings/models/refresh/route.ts");
const startup = await import("../../src/lib/startup-refresh.ts");
const instrumentation = await import("../../src/instrumentation.ts");

beforeEach(() => resetStudio());

describe("model yenileme", () => {
  it("POST /api/settings/models/refresh raporu ve güncel listeleri döndürür", async () => {
    const res = await route.POST(new Request("http://localhost:3100/x", { method: "POST", body: "{}" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ report: [{ id: "claude", ok: true }], acp: { backends: [] }, models: {}, claude: { models: [] } });
  });

  it("hata 500 döner", async () => {
    refreshAllModels.mockRejectedValueOnce(new Error("boom"));
    expect((await route.POST(new Request("http://localhost:3100/x", { method: "POST" }))).status).toBeGreaterThanOrEqual(400);
  });

  it("açılışta süreç başına bir kez çalışır ve hatayı yutar", async () => {
    const g = globalThis as Record<symbol, unknown>;
    delete g[Symbol.for("ys.modelRefreshStarted")];
    const run = vi.fn(async () => { throw new Error("x"); });
    startup.refreshOnStartup(run);
    startup.refreshOnStartup(run);
    await new Promise((r) => setTimeout(r, 0));
    expect(run).toHaveBeenCalledTimes(1);
    delete g[Symbol.for("ys.modelRefreshStarted")];
    startup.refreshOnStartup();
    await new Promise((r) => setTimeout(r, 0));
    expect(refreshAllModels).toHaveBeenCalled();
  });

  it("instrumentation yalnız node çalışma zamanında ve kapatılmadıysa tetikler", async () => {
    const g = globalThis as Record<symbol, unknown>;
    refreshAllModels.mockClear();
    vi.stubEnv("NEXT_RUNTIME", "edge");
    await instrumentation.register();
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("YS_MODEL_REFRESH", "0");
    await instrumentation.register();
    await new Promise((r) => setTimeout(r, 0));
    expect(refreshAllModels).not.toHaveBeenCalled();
    vi.stubEnv("YS_MODEL_REFRESH", "1");
    delete g[Symbol.for("ys.modelRefreshStarted")];
    await instrumentation.register();
    await new Promise((r) => setTimeout(r, 0));
    expect(refreshAllModels).toHaveBeenCalledTimes(1);
    vi.unstubAllEnvs();
  });
});
