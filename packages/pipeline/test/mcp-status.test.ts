import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  avfSkillsInstallCommand, cleanClientName, codexRecord, mcpClientStates, mcpCodexToml, mcpEnv, mcpHttpCommand, mcpHttpPort, mcpSetup, mcpStatus, probeMcpHttp,
  readMcpLastTest, readMcpLastUse, readSkillStatus, recordMcpUse, runMcpTest, shellQuote, testMcpServer,
} from "../src/mcp-status.ts";

let base: string;
let root: string;
let home: string;

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), "ys-mcp-status-")));
  root = join(base, "AI Video Factory");
  home = join(base, "home");
  mkdirSync(join(root, "apps", "mcp", "src"), { recursive: true });
  mkdirSync(home, { recursive: true });
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(base, { recursive: true, force: true });
});

const write = (path: string, text: string) => {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, text);
};
const claudeConfig = (value: unknown) => write(join(home, ".claude.json"), typeof value === "string" ? value : JSON.stringify(value));
const codexConfig = (text: string) => write(join(home, ".codex", "config.toml"), text);
const states = async (env: Record<string, string> = {}) => Object.fromEntries((await mcpClientStates(root, home, env)).map((c) => [c.id, c.state]));

describe("programlara eklenmiş mi", () => {
  it("dosya yoksa ya da okunamıyorsa bilinmiyor, kayıt yoksa ekli değil", async () => {
    expect(await states()).toEqual({ claude: "unknown", codex: "unknown" });
    claudeConfig("{bozuk");
    expect((await states()).claude).toBe("unknown");
    claudeConfig("[1]");
    expect((await states()).claude).toBe("unknown");
    claudeConfig({ mcpServers: { baska: { command: "x", env: { GIZLI: "sk-abc" } } }, projects: { "/x": null } });
    codexConfig('[mcp_servers.baska]\ncommand = "x"\n');
    expect(await states()).toEqual({ claude: "missing", codex: "missing" });
  });

  it("kayıt bu klasörü gösteriyorsa ekli: --dir, betik yolu, YS_ROOT, cwd ve klasöre özel kapsam", async () => {
    const records = [
      { command: "pnpm", args: ["--silent", "--dir", root, "mcp"] },
      { command: "pnpm", args: [`--dir=${root}/`, "mcp", 5] },
      { command: "npx", args: ["tsx", join(root, "apps", "mcp", "src", "index.ts")] },
      { command: "pnpm", args: ["mcp"], cwd: root },
      { command: "pnpm", env: { YS_ROOT: root } },
    ];
    for (const record of records) {
      claudeConfig({ mcpServers: { "ai-video-factory": record } });
      expect((await states()).claude, JSON.stringify(record)).toBe("added");
    }
    claudeConfig({ projects: { [root]: { mcpServers: { ai_video_factory: records[0] } } } });
    expect((await states()).claude).toBe("added");
    // Bağ üzerinden verilen yol da aynı klasördür.
    const link = join(base, "bag");
    symlinkSync(root, link);
    claudeConfig({ mcpServers: { "ai-video-factory": { command: "pnpm", args: ["--dir", link, "mcp"] } } });
    expect((await states()).claude).toBe("added");
  });

  it("başka klasörü gösteren kayıt ayrı durumdur; bizim adımız olmayan kayıt sayılmaz", async () => {
    claudeConfig({ mcpServers: { "ai-video-factory": { command: "pnpm", args: ["--dir", join(base, "yok"), "mcp"] }, "ai_video_factory": "bozuk" }, projects: { "/x": { mcpServers: { "ai-video-factory": { args: ["C:\\Baska\\AI"] } } } } });
    codexConfig(`[mcp_servers.ai_video_factory]\ncommand = "pnpm"\nargs = ["--dir", "${root}-eski", "mcp"]\n`);
    expect(await states()).toEqual({ claude: "other-folder", codex: "other-folder" });
  });

  it("Codex: çok satırlı args, tırnaklı ad, alt tablo, yorum; CODEX_HOME ve CLAUDE_CONFIG_DIR", async () => {
    codexConfig(`# ayar\n[mcp_servers."ai-video-factory"] # bizimki\ncommand = 'pnpm'\nargs = [\n  "--dir", # klasör\n  "${root.replaceAll("\\", "\\\\")}",\n  "mcp",\n]\n[profiles.x]\nmodel = "a#b"\n`);
    expect((await states()).codex).toBe("added");
    codexConfig(`[mcp_servers.ai_video_factory]\ncommand = "pnpm"\n[mcp_servers.ai_video_factory.env]\nYS_ROOT = '${root}'\n`);
    expect((await states()).codex).toBe("added");
    expect(codexRecord("[a]\n")).toBeUndefined();
    expect(codexRecord('[mcp_servers]\n[mcp_servers.ai_video_factory]\nx = "\\q"\n')).toEqual(["\\q"]);
    const other = join(base, "baska-ev");
    write(join(other, "config.toml"), `[mcp_servers.ai_video_factory]\nargs = ["--dir", "${root}"]\n`);
    write(join(other, ".claude.json"), JSON.stringify({ mcpServers: { "ai-video-factory": { cwd: root } } }));
    expect(await states({ CODEX_HOME: other, CLAUDE_CONFIG_DIR: other })).toEqual({ claude: "added", codex: "added" });
  });

  it("varsayılan ev ve ortam", async () => {
    vi.stubEnv("HOME", home);
    vi.stubEnv("CODEX_HOME", "");
    vi.stubEnv("CLAUDE_CONFIG_DIR", "");
    expect(homedir()).toBe(home);
    expect((await mcpClientStates(root)).map((c) => c.state)).toEqual(["unknown", "unknown"]);
    vi.unstubAllEnvs();
  });
});

describe("skill durumu", () => {
  it("kurulu, eski ve hiç kurulu olmayanları sayar; satır sonu farkı eski değildir", async () => {
    for (const name of ["bir", "iki", "uc"]) write(join(root, "skills", name, "SKILL.md"), `${name}\nmetin\n`);
    write(join(root, "skills", "README.md"), "liste");
    expect(await readSkillStatus(root, home)).toEqual({ total: 3, installed: 0, stale: 0, agents: [] });
    write(join(home, ".claude", "skills", "bir", "SKILL.md"), "bir\r\nmetin\r\n");
    write(join(root, ".agents", "skills", "iki", "SKILL.md"), "eski");
    expect(await readSkillStatus(root, home)).toEqual({ total: 3, installed: 2, stale: 1, agents: ["claude", "codex", "antigravity"] });
    expect((await readSkillStatus(join(base, "yok"))).total).toBe(0);
  });
});

describe("son kullanım", () => {
  const use = (tool: string, at: string) => ({ client: "claude-code", tool, ok: true, at });
  const dir = () => join(root, ".data", "mcp", "activity");

  it("oturum başına bir dosya yazar, en yeniyi döner, bozuk dosyayı atlar", async () => {
    expect(await readMcpLastUse(root)).toBeNull();
    await recordMcpUse(root, "a", use("episode_list", "2026-12-23T10:00:00.000Z"));
    await recordMcpUse(root, "b", use("work_list", "2026-12-23T11:00:00.000Z"));
    await recordMcpUse(root, "a", use("episode_show", "2026-12-23T12:00:00.000Z"));
    write(join(dir(), "bozuk.json"), "{");
    write(join(dir(), "eksik.json"), JSON.stringify({ client: "x" }));
    write(join(dir(), "dizi.json"), "[]");
    mkdirSync(join(dir(), "klasor.json"));
    // Listelendikten sonra okunamayan dosya (kopuk bağ) budamayı bozmaz.
    symlinkSync(join(base, "yok"), join(dir(), "kopuk.json"));
    await recordMcpUse(root, "a", use("episode_show", "2026-12-23T12:00:00.000Z"));
    expect(readdirSync(dir()).filter((f) => f.startsWith("a."))).toEqual(["a.json"]);
    expect(await readMcpLastUse(root)).toEqual(use("episode_show", "2026-12-23T12:00:00.000Z"));
  });

  it("yalnız son 20 oturum kalır", async () => {
    for (let i = 0; i < 22; i++) {
      await recordMcpUse(root, `s${i}`, use("episode_list", new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString()));
      const at = new Date(Date.UTC(2026, 0, 1, 0, i));
      utimesSync(join(dir(), `s${i}.json`), at, at);
    }
    await recordMcpUse(root, "son", use("work_run", "2026-12-23T00:00:00.000Z"));
    const files = readdirSync(dir());
    expect(files).toHaveLength(20);
    expect(files).toContain("son.json");
    expect(files).not.toContain("s0.json");
  });

  it("taşıma başarısızsa yarım dosya bırakmaz; kesilen ada anahtar parçası sızmaz", async () => {
    mkdirSync(join(root, ".data", "mcp", "activity", "a.json"), { recursive: true });
    await recordMcpUse(root, "a", use("episode_list", "2026-12-23T10:00:00.000Z"));
    expect(readdirSync(join(root, ".data", "mcp", "activity"))).toEqual(["a.json"]);
    expect(cleanClientName(`${"x".repeat(52)} AKIAABCDEFGHIJKLMNOP`)).not.toContain("AKIA");
  });

  it("yazılamazsa sessizce geçer; program adı temizlenir", async () => {
    write(join(root, ".data"), "klasör değil");
    await expect(recordMcpUse(root, "a", use("x", "y"))).resolves.toBeUndefined();
    expect(cleanClientName(`a\u0000b ${"c".repeat(80)}`)).toHaveLength(60);
    expect(cleanClientName("sk-abcdef12345")).toBe("[gizli]");
    expect(cleanClientName(undefined)).toBe("");
  });
});

describe("adresle bağlantı", () => {
  it("kapı ortamdan okunur, geçersizse varsayılan", () => {
    expect(mcpHttpPort({ YS_MCP_HTTP_PORT: " 9000 " })).toBe(9000);
    for (const bad of [undefined, "", "0", "70000", "x"]) expect(mcpHttpPort({ YS_MCP_HTTP_PORT: bad })).toBe(8765);
    expect(mcpHttpPort()).toBeGreaterThan(0);
  });

  it("yalnız 401 açık sayılır, anahtar gönderilmez", async () => {
    const calls: [string, RequestInit][] = [];
    const answer = (status: number) => (async (url: string, init: RequestInit) => {
      calls.push([url, init]);
      return new Response(null, { status });
    }) as unknown as typeof fetch;
    expect(await probeMcpHttp(9000, answer(401))).toBe(true);
    expect(await probeMcpHttp(9000, answer(200))).toBe(false);
    expect(await probeMcpHttp(9000, (async () => { throw new Error("kapalı"); }) as unknown as typeof fetch)).toBe(false);
    expect(calls[0]![0]).toBe("http://127.0.0.1:9000/mcp");
    expect(calls[0]![1].headers).toBeUndefined();
  });
});

/** Sahte sunucu süreci: gelen her JSON-RPC satırına `reply` cevabını yazar. */
function fakeChild(reply: (message: { id?: number; method: string; params?: { cursor?: string } }, child: FakeChild) => void, pid: number | undefined = 4242) {
  const child = new EventEmitter() as FakeChild;
  child.pid = pid;
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.stdin = new PassThrough();
  child.sent = [];
  let buffer = "";
  child.stdin.on("data", (chunk: Buffer) => {
    buffer += chunk.toString();
    const lines = buffer.split("\n");
    buffer = lines.pop()!;
    for (const line of lines) {
      const message = JSON.parse(line);
      child.sent.push(message.method);
      reply(message, child);
    }
  });
  return child;
}
type FakeChild = EventEmitter & { pid: number | undefined; stdout: PassThrough; stderr: PassThrough; stdin: PassThrough; sent: string[] };
const say = (child: FakeChild, value: unknown) => child.stdout.write(`${typeof value === "string" ? value : JSON.stringify(value)}\n`);
const server = (child: FakeChild, message: { id?: number; method: string; params?: { cursor?: string } }) => {
  if (message.method === "initialize") {
    say(child, "günlük satırı");
    say(child, { jsonrpc: "2.0", method: "notifications/message" });
    say(child, "");
    say(child, { jsonrpc: "2.0", id: message.id, result: {} });
  }
  if (message.method === "tools/list") {
    say(child, { jsonrpc: "2.0", id: message.id, result: message.params?.cursor ? { tools: [{ name: "b" }, 5, {}] } : { tools: [{ name: "a" }], nextCursor: "2" } });
  }
};
const spawnOf = (child: FakeChild, calls: unknown[][] = []) => ((...args: unknown[]) => {
  calls.push(args);
  return child;
}) as unknown as typeof spawn;
const closing = (child: FakeChild) => vi.fn(() => { child.emit("close", null); });

describe("sunucuyu dene", () => {
  it("initialize ve sayfalı tools/list yapar, süreç grubunu kapatır, hiçbir araç çağırmaz", async () => {
    const child = fakeChild((m, c) => server(c, m));
    const calls: unknown[][] = [];
    const killGroup = closing(child);
    const result = await testMcpServer(root, { spawnImpl: spawnOf(child, calls), killGroup, platform: "darwin", env: { YS_MCP_HTTP: "1", FROM_DOTENV: "x", PATH: "/bin" }, dotenvLoadedKeys: new Set(["FROM_DOTENV"]) });
    expect(result).toMatchObject({ ok: true, tools: ["a", "b"] });
    expect(result.error).toBeUndefined();
    expect(child.sent).toEqual(["initialize", "notifications/initialized", "tools/list", "tools/list"]);
    expect(killGroup).toHaveBeenCalledWith(4242);
    const [command, args, options] = calls[0] as [string, string[], { env: Record<string, string>; cwd: string; detached: boolean }];
    expect(command).toBe("pnpm");
    expect(args).toEqual(["--silent", "--dir", root, "mcp"]);
    expect(options.env).toEqual({ PATH: "/bin", YS_ROOT: root });
    expect(options.cwd).toBe(root);
    expect(options.detached).toBe(true);
  });

  it("Windows'ta ağacı taskkill ile kapatır", async () => {
    const child = fakeChild((m, c) => server(c, m));
    const calls: unknown[][] = [];
    const run = ((command: string, ...rest: unknown[]) => {
      calls.push([command, ...rest]);
      if (command === "taskkill") child.emit("close", 0);
      return child;
    }) as unknown as typeof spawn;
    expect((await testMcpServer(root, { spawnImpl: run, platform: "win32" })).ok).toBe(true);
    expect(calls[0]!.slice(0, 2)).toEqual(["cmd", ["/c", "pnpm", "--silent", "--dir", root, "mcp"]]);
    expect(calls[1]!.slice(0, 2)).toEqual(["taskkill", ["/pid", "4242", "/T", "/F"]]);
  });

  it("sunucunun hata cevabı, erken çıkış, süreç hatası ve başlatılamama anlaşılır döner; anahtar redakte edilir", async () => {
    const rpc = fakeChild((m, c) => { if (m.method === "initialize") say(c, { id: m.id, error: { message: "Bearer abc123456" } }); });
    expect(await testMcpServer(root, { spawnImpl: spawnOf(rpc), killGroup: closing(rpc) })).toMatchObject({ ok: false, tools: [], error: "Bearer [gizli]" });
    const bare = fakeChild((m, c) => { if (m.method === "initialize") say(c, { id: m.id, error: {} }); });
    expect((await testMcpServer(root, { spawnImpl: spawnOf(bare), killGroup: closing(bare) })).error).toBe("MCP error");
    const dies = fakeChild((_m, c) => {
      c.stderr.write("Cannot find module\n");
      setImmediate(() => c.emit("close", 1));
    });
    expect((await testMcpServer(root, { spawnImpl: spawnOf(dies), killGroup: () => { throw new Error("yok"); } })).error).toBe("Cannot find module");
    const silent = fakeChild((_m, c) => setImmediate(() => c.emit("close", 3)));
    expect((await testMcpServer(root, { spawnImpl: spawnOf(silent), killGroup: () => {} })).error).toBe("exit 3");
    const broken = fakeChild((_m, c) => {
      c.stdin.emit("error", new Error("EPIPE"));
      setImmediate(() => c.emit("error", new Error("spawn ENOENT")));
    }, undefined);
    expect((await testMcpServer(root, { spawnImpl: spawnOf(broken), timeoutMs: 50 })).error).toBe("spawn ENOENT");
    const throws = (() => { throw new Error("EMFILE"); }) as unknown as typeof spawn;
    expect(await testMcpServer(root, { spawnImpl: throws })).toMatchObject({ ok: false, error: "EMFILE" });
  });

  it("araç listesi olmayan cevap boş listedir", async () => {
    for (const result of [null, {}]) {
      const child = fakeChild((m, c) => { if (m.id !== undefined) say(c, { id: m.id, result }); });
      expect(await testMcpServer(root, { spawnImpl: spawnOf(child), killGroup: closing(child) })).toMatchObject({ ok: true, tools: [] });
    }
  });

  it("cevap gelmezse zaman aşımı ve süreç yine kapatılır", async () => {
    const child = fakeChild(() => {});
    const killGroup = closing(child);
    expect(await testMcpServer(root, { spawnImpl: spawnOf(child), killGroup, timeoutMs: 20 })).toMatchObject({ ok: false, timedOut: true });
    expect(killGroup).toHaveBeenCalled();
  });

  it("aynı anda tek deneme; sonuç saklanır, saklanamasa da döner", async () => {
    expect(await readMcpLastTest(root)).toBeNull();
    const first = fakeChild(() => {});
    const running = runMcpTest(root, { spawnImpl: spawnOf(first), killGroup: closing(first), timeoutMs: 30 });
    expect(await runMcpTest(root)).toBeUndefined();
    const result = await running;
    expect(await readMcpLastTest(root)).toEqual(result);
    for (const bad of ["{", "[]", "{}"]) {
      write(join(root, ".data", "mcp", "last-test.json"), bad);
      expect(await readMcpLastTest(root)).toBeNull();
    }
    rmSync(join(root, ".data"), { recursive: true });
    write(join(root, ".data"), "klasör değil");
    const second = fakeChild((m, c) => server(c, m));
    expect((await runMcpTest(root, { spawnImpl: spawnOf(second), killGroup: closing(second) }))?.ok).toBe(true);
  });

  it("gerçek süreç grubu: varsayılan kapatma süreci bırakmaz", async () => {
    write(join(root, "apps", "mcp", "src", "index.ts"), "setInterval(() => {}, 1000);\n");
    let pid = 0;
    const run = ((_command: string, _args: string[], options: object) => {
      const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], options);
      pid = child.pid!;
      return child;
    }) as unknown as typeof spawn;
    expect((await testMcpServer(root, { spawnImpl: run, timeoutMs: 100 })).timedOut).toBe(true);
    expect(() => process.kill(pid, 0)).toThrow();
  });
});

describe("sunucu hata çıktısı", () => {
  it("kısaltma anahtarı ortadan kesse de parçası dönmez", async () => {
    const child = fakeChild((_message, c) => {
      c.stderr.write(`Bearer ${"k".repeat(100)} ${"z".repeat(1950)}\n`);
      setImmediate(() => c.emit("close", 1));
    });
    const result = await testMcpServer(root, { spawnImpl: spawnOf(child), killGroup: () => {} });
    expect(result.ok).toBe(false);
    expect(result.error).not.toContain("kkkk");
    expect(result.error!.length).toBeLessThanOrEqual(2000);
  });
});

describe("durum cevabı", () => {
  it("süreç başlatmadan tek nesne döner; öteki sunucuların adı ve anahtarı yoktur", async () => {
    claudeConfig({ oauthAccount: { token: "sk-gizli-oturum" }, mcpServers: { "baska-sunucu": { command: "y", env: { KEY: "sk-baska" } }, "ai-video-factory": { args: ["--dir", root], env: { YS_MCP_HTTP_TOKEN: "cok-gizli" } } } });
    codexConfig('[mcp_servers.gizli_sunucu]\ncommand = "z"\n');
    const status = await mcpStatus(root, { home, env: {}, platform: "linux", fetchImpl: (async () => new Response(null, { status: 401 })) as unknown as typeof fetch });
    expect(status).toMatchObject({ lastTest: null, lastUse: null, http: { port: 8765, listening: true }, install: { root, windows: false }, clients: [{ id: "claude", state: "added" }, { id: "codex", state: "missing" }] });
    expect(JSON.stringify(status)).not.toMatch(/baska|gizli/);
    vi.stubEnv("HOME", home);
    vi.stubGlobal("fetch", async () => { throw new Error("yok"); });
    expect((await mcpStatus(root)).http.listening).toBe(false);
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
});

const R = "/abs/path/to/AI-Video-Factory";
const posix = { root: R, windows: false };

describe("kurulum komutları", () => {
  it("macOS'ta boşluklu ve kesme işaretli yol tek tırnaklanır", () => {
    expect(shellQuote("/Users/a/AI Video's", false)).toBe(`'/Users/a/AI Video'\\''s'`);
    expect(shellQuote("a\\b", false)).toBe("'a\\b'");
    expect(mcpSetup("claude", { root: "/Users/a/AI Video", windows: false })).toBe("claude mcp add --scope user ai-video-factory -- pnpm --silent --dir '/Users/a/AI Video' mcp");
  });

  it("Windows'ta cmd /c ve çift tırnak; PowerShell'in açacağı yolda tek tırnak", () => {
    const install = { root: "C:\\Users\\A B\\repo", windows: true };
    expect(mcpSetup("codex", install)).toBe('codex mcp add ai_video_factory -- cmd /c pnpm --silent --dir "C:\\Users\\A B\\repo" mcp');
    expect(shellQuote("C:\\repo", true)).toBe("C:\\repo");
    expect(shellQuote("C:\\x y\\", true)).toBe('"C:\\x y\\\\"');
    expect(shellQuote("C:\\$x's", true)).toBe("'C:\\$x''s'");
    expect(shellQuote("a,b", true)).toBe('"a,b"');
    expect(mcpHttpCommand(install, "<k>", { YS_MCP_ALLOWED_DIRS: "C:\\a's;C:\\b" })).toBe(`$env:YS_MCP_ALLOWED_DIRS='C:\\a''s;C:\\b'\n$env:YS_MCP_HTTP_TOKEN="<k>"\npnpm --silent --dir "C:\\Users\\A B\\repo" mcp --http`);
  });

  it("izinler yalnız doluysa komuta yazılır", () => {
    expect(mcpEnv({}, false)).toEqual({});
    expect(mcpEnv({ budgetUsd: "-1", dirs: " \n", locale: "en" }, false)).toEqual({});
    const env = mcpEnv({ budgetUsd: "2,5", dirs: "/a b\n /c ", locale: "tr" }, false);
    expect(env).toEqual({ YS_MCP_MAX_BUDGET_USD: "2.5", YS_MCP_ALLOWED_DIRS: "/a b:/c", YS_MCP_LOCALE: "tr" });
    expect(mcpEnv({ dirs: "C:\\a\nD:\\b" }, true).YS_MCP_ALLOWED_DIRS).toBe("C:\\a;D:\\b");
    expect(mcpSetup("claude", posix, env)).toBe(`claude mcp add --scope user ai-video-factory -e YS_MCP_MAX_BUDGET_USD=2.5 -e 'YS_MCP_ALLOWED_DIRS=/a b:/c' -e YS_MCP_LOCALE=tr -- pnpm --silent --dir ${R} mcp`);
    expect(mcpSetup("codex", posix, { YS_MCP_LOCALE: "tr" })).toContain("--env YS_MCP_LOCALE=tr --");
    expect(JSON.parse(mcpSetup("other", posix, { YS_MCP_LOCALE: "tr" }))).toEqual({ command: "pnpm", args: ["--silent", "--dir", R, "mcp"], env: { YS_MCP_LOCALE: "tr" } });
    expect(JSON.parse(mcpSetup("cursor", posix)).mcpServers["ai-video-factory"]).not.toHaveProperty("env");
    expect(mcpHttpCommand(posix, "<k>", { YS_MCP_LOCALE: "tr" })).toBe(`YS_MCP_LOCALE=tr YS_MCP_HTTP_TOKEN="<k>" pnpm --silent --dir ${R} mcp --http`);
    expect(avfSkillsInstallCommand(posix, ["claude", "codex"])).toBe(`pnpm --dir ${R} ys skills avf install --agent claude,codex`);
  });

  it("README, README-TR ve skill metni bu modülle aynı komutları yazar", () => {
    const read = (path: string) => readFileSync(join(import.meta.dirname, "../../..", path), "utf8");
    for (const file of ["README.md", "README-TR.md"]) {
      const text = read(file);
      for (const part of [mcpSetup("claude", posix), mcpSetup("codex", posix), mcpCodexToml(posix), mcpSetup("cursor", posix)]) expect(text, file).toContain(part);
      expect(text, file).toContain(`" pnpm --silent --dir ${R} mcp --http`);
    }
    const skill = read("skills/avf-cli-and-mcp/SKILL.md");
    for (const part of [mcpSetup("claude", posix), mcpSetup("codex", posix)]) expect(skill).toContain(part);
  });
});
