import { EventEmitter } from "node:events";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SPENDING_TOOLS } from "../../src/lib/mcp-tools.ts";
import { translator } from "../../src/lib/i18n.ts";
import { resetStudio } from "./fakes.ts";

/** Sahte MCP sunucusu süreci: `mode` cevabı belirler. pid yoktur, gerçek süreç grubu kapatılmaz. */
const fake = vi.hoisted(() => ({ mode: "ok" as "ok" | "die" | "silent", spawn: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("node:child_process", async (orig) => ({ ...(await orig<object>()), spawn: fake.spawn }));
vi.mock("@ys/media-gateway", async (orig) => ({
  ...(await orig<object>()),
  createProvidersFromEnv: (await import("./fakes.ts")).createProvidersFromEnv,
}));

const root = await vi.hoisted(async () => {
  const { tempRoot } = await import("./fakes.ts");
  const dir = tempRoot("ys-mcp-api-");
  process.env.YS_ROOT = dir;
  delete process.env.STORE;
  delete process.env.LEDGER;
  return dir;
});

const route = await import("../../src/app/api/mcp/route.ts");
const testRoute = await import("../../src/app/api/mcp/test/route.ts");
const McpPage = (await import("../../src/app/settings/mcp/page.tsx")).default;

function fakeServer() {
  const child = Object.assign(new EventEmitter(), { pid: undefined, stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() });
  child.stdin.on("finish", () => child.emit("close", 0));
  child.stdin.on("data", (chunk: Buffer) => {
    for (const line of chunk.toString().split("\n").filter(Boolean)) {
      const { id, method } = JSON.parse(line) as { id?: number; method: string };
      if (fake.mode === "die") setImmediate(() => child.emit("close", 1));
      if (fake.mode !== "ok" || id === undefined) continue;
      child.stdout.write(`${JSON.stringify({ id, result: method === "tools/list" ? { tools: [{ name: "episode_list" }] } : {} })}\n`);
    }
  });
  return child;
}

const post = () => testRoute.POST(new Request("http://localhost:3100/api/mcp/test", { method: "POST", headers: { "accept-language": "tr", "content-type": "application/json" }, body: '{"command":"rm"}' }));

beforeEach(() => {
  resetStudio();
  fake.mode = "ok";
  fake.spawn.mockReset().mockImplementation(fakeServer);
  vi.stubEnv("HOME", root);
  vi.stubEnv("CLAUDE_CONFIG_DIR", "");
  vi.stubEnv("CODEX_HOME", "");
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("kapalı"); }));
  rmSync(join(root, ".data"), { recursive: true, force: true });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("GET /api/mcp", () => {
  it("süreç başlatmadan durum döner", async () => {
    const body = await (await route.GET()).json();
    expect(body).toMatchObject({ lastTest: null, lastUse: null, http: { port: 8765, listening: false }, install: { root }, skills: { total: 0 } });
    expect(body.clients.map((c: { state: string }) => c.state)).toEqual(["unknown", "unknown"]);
    expect(fake.spawn).not.toHaveBeenCalled();
  });

  it("sayfa aynı durumu görünüme verir", async () => {
    const element = (await McpPage()) as { props: { initial: { install: { root: string } } } };
    expect(element.props.initial.install.root).toBe(root);
  });
});

describe("POST /api/mcp/test", () => {
  it("sunucuyu sabit komutla bir kez açar; sonuç GET cevabında hatırlanır", async () => {
    const res = await post();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, tools: ["episode_list"] });
    const [command, args] = fake.spawn.mock.calls[0]!;
    expect(command).toBe(process.execPath);
    expect(args).toEqual(["--import", "tsx", join(root, "apps", "mcp", "src", "index.ts")]);
    expect(JSON.stringify(args)).not.toContain("rm");
    expect((await (await route.GET()).json()).lastTest.ok).toBe(true);
  });

  it("sunucu açılamazsa hata döner", async () => {
    fake.mode = "die";
    expect(await (await post()).json()).toMatchObject({ ok: false, error: "exit 1" });
  });

  it("20 saniyede cevap gelmezse zaman aşımı; sürerken ikinci deneme 409", async () => {
    fake.mode = "silent";
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const first = post();
    const second = await post();
    expect(second.status).toBe(409);
    expect((await second.json()).error).toContain("Bir deneme zaten sürüyor");
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await (await first).json()).toMatchObject({ ok: false, timedOut: true });
    expect(fake.spawn).toHaveBeenCalledTimes(1);
  });
});

describe("araç listesi ve sözlük", () => {
  const names = ["server.ts", "tools-phase3.ts", "tools-phase4.ts"].flatMap((file) =>
    [...readFileSync(join(import.meta.dirname, "../../../mcp/src", file), "utf8").matchAll(/registerTool\(\s*"([a-z_]+)"/g)].map((m) => m[1]!));

  it("her MCP aracının iki dilde düz adı vardır; para harcatanlar gerçek araçlardır", () => {
    expect(names).toHaveLength(42);
    for (const locale of ["tr", "en"] as const) {
      const t = translator(locale);
      for (const name of names) expect(t(`mcp.tool.${name}` as never), name).not.toBe(`mcp.tool.${name}`);
    }
    for (const name of SPENDING_TOOLS) expect(names).toContain(name);
  });
});
