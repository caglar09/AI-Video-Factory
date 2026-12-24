import { EventEmitter } from "node:events";
import { existsSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CODEX_BACKEND, failureCode, formatText, safeErrorText, type Text } from "@ys/core";
import { z } from "zod";
import { CodexError, codexError, CodexSession, spawnCodex } from "../src/codex-server.ts";
import type { AcpChild, AcpSpawn } from "../src/acp.ts";
import { AgentError, runStructured } from "../src/index.ts";

const disk = vi.hoisted(() => ({ rmFails: false }));
vi.mock("node:fs/promises", async (original) => {
  const real = await original<typeof import("node:fs/promises")>();
  return { ...real, rm: async (...args: Parameters<typeof real.rm>) => {
    await real.rm(...args);
    if (disk.rmFails) throw new Error("EBUSY");
  } };
});
const spawned = vi.hoisted(() => [] as { command: string; args: string[]; options: { cwd: string; env: Record<string, string> } }[]);
vi.mock("node:child_process", async (original) => ({
  ...(await original<typeof import("node:child_process")>()),
  spawn: (command: string, args: string[], options: { cwd: string; env: Record<string, string> }) => {
    spawned.push({ command, args, options });
    return {};
  },
}));

type Sent = { id?: number; method?: string; params?: Record<string, unknown>; error?: { code: number } };
interface Child {
  send(value: unknown): void;
  raw(data: Buffer | string): void;
  emit(event: string, value: unknown): void;
  stdinError(): void;
  killed: number;
  cwd: string;
}
interface Options {
  /** Yönteme özel cevap; `undefined` varsayılanı kullanır, `null` cevap vermez. */
  reply?: (method: string, child: Child) => { result?: unknown; error?: unknown } | null | undefined;
  /** `turn/start` cevabından sonra çalışır. */
  turn?: (child: Child) => void;
}

const answer = (text: string, phase?: string) => ({ method: "item/completed", params: { item: { type: "agentMessage", text, ...(phase ? { phase } : {}) } } });
const completed = { method: "turn/completed", params: { turn: { status: "completed" } } };
const failed = (error?: object) => ({ method: "turn/completed", params: { turn: { status: "failed", error } } });

function fakeCodex(opts: Options = {}) {
  const received: Sent[] = [];
  const children: Child[] = [];
  const spawn: AcpSpawn = (_command, _args, cwd) => {
    const events = new EventEmitter();
    const stdout = new EventEmitter();
    const stderr = new EventEmitter();
    const stdinEvents = new EventEmitter();
    const child: Child = {
      send: (value) => stdout.emit("data", `${JSON.stringify(value)}\n`),
      raw: (data) => stdout.emit("data", data),
      emit: (event, value) => events.emit(event, value),
      stdinError: () => stdinEvents.emit("error", new Error("EPIPE")),
      killed: 0,
      cwd,
    };
    children.push(child);
    const write = (line: string) => {
      const m = JSON.parse(line) as Sent;
      received.push(m);
      if (!m.id || !m.method) return;
      setImmediate(() => {
        stderr.emit("data", "uyarı");
        const custom = opts.reply?.(m.method!, child);
        if (custom === null) return;
        const result = m.method === "config/read" ? { config: { mcp_servers: { example: {} } } } : m.method === "thread/start" ? { thread: { id: "thread" } } : {};
        child.send({ id: m.id, ...(custom ?? { result }) });
        if (m.method === "turn/start") (opts.turn ?? ((c) => { c.send(answer('{"ok":true}')); c.send(completed); }))(child);
      });
    };
    return Object.assign(events, { stdout, stderr, kill: () => void child.killed++, stdin: { write, on: stdinEvents.on.bind(stdinEvents), end: () => {} } }) as unknown as AcpChild;
  };
  return { spawn, received, children };
}

const open = (fake: ReturnType<typeof fakeCodex>, signal?: AbortSignal) => CodexSession.open("gpt-6.1-terra", "low", fake.spawn, signal);
const ask = [{ type: "text" as const, text: "soru" }];
const turnOf = async (opts: Options) => {
  const fake = fakeCodex(opts);
  const session = await open(fake);
  try {
    return await session.prompt(ask);
  } finally {
    await session.close();
  }
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  spawned.length = 0;
});

describe("Codex uygulama sunucusu", () => {
  it("yalnız izinli ortam anahtarlarıyla, kabuksuz başlar", () => {
    vi.stubEnv("HOME", "/ev");
    vi.stubEnv("OPENAI_API_KEY", "gizli");
    vi.stubEnv("LC_ALL", undefined);
    spawnCodex("codex", [], "/tmp/x");
    expect(spawned[0]).toMatchObject({ command: "codex", options: { cwd: "/tmp/x", env: { HOME: "/ev" } } });
    expect(spawned[0]!.args[0]).toBe("app-server");
    expect(spawned[0]!.options.env).not.toHaveProperty("OPENAI_API_KEY");
    expect(spawned[0]!.options.env).not.toHaveProperty("LC_ALL");
  });

  it("araçları ve sunucuları kapalı, geçici oturumda metin ve görsel gönderir; klasörü siler", async () => {
    const fake = fakeCodex();
    const session = await CodexSession.open("gpt-6.1-terra", undefined, fake.spawn);
    const result = await session.prompt([...ask, { type: "image", mimeType: "image/png", data: "eA==" }]);
    expect(result).toEqual({ text: '{"ok":true}', stopReason: "end_turn" });
    const start = fake.received.find((m) => m.method === "thread/start")!.params!;
    expect(start).toMatchObject({ model: "gpt-6.1-terra", ephemeral: true, environments: [], dynamicTools: [], approvalPolicy: "never", sandbox: "read-only", config: { "features.shell_tool": false, web_search: "disabled", mcp_servers: { example: { enabled: false } } } });
    const turn = fake.received.find((m) => m.method === "turn/start")!.params!;
    expect(turn).not.toHaveProperty("effort");
    expect(turn.input).toEqual([{ type: "text", text: "soru" }, { type: "image", url: "data:image/png;base64,eA==" }]);
    await Promise.all([session.close(), session.close()]);
    expect(existsSync(fake.children[0]!.cwd)).toBe(false);
    expect(fake.children[0]!.killed).toBe(1);
  });

  it("parça sınırında bölünen Türkçe harfleri bozmaz; ara anlatımı ve günlük satırlarını atar", async () => {
    const out = await turnOf({
      turn: (c) => {
        c.raw("günlük satırı\nnull\n");
        c.send({ id: 999, result: {} });
        c.send({ method: "thread/status/changed", params: {} });
        c.send(answer("düşünüyorum", "commentary"));
        const bytes = Buffer.from(`${JSON.stringify(answer("şğİ", "final_answer"))}\n`);
        for (const byte of bytes) c.raw(Buffer.from([byte]));
        c.send({ method: "item/completed", params: { item: { type: "agentMessage" } } });
        c.send({ method: "item/started", params: { item: { type: "reasoning" } } });
        c.send(completed);
        c.send(completed);
      },
    });
    expect(out.text).toBe("şğİ");
  });

  it.each([{}, { mcp_servers: null }])("MCP tanımı yokken (%o) çalışır", async (config) => {
    const fake = fakeCodex({ reply: (m) => (m === "config/read" ? { result: { config } } : undefined) });
    await (await open(fake)).close();
    expect(fake.received.find((m) => m.method === "thread/start")!.params).toMatchObject({ config: { mcp_servers: {} } });
  });

  it.each([null, {}, { config: "x" }, { config: { mcp_servers: "x" } }, { config: { mcp_servers: [] } }])("okunamayan yapılandırmada (%o) kapalı kalır", async (result) => {
    const fake = fakeCodex({ reply: (m) => (m === "config/read" ? { result } : undefined) });
    await expect(open(fake)).rejects.toThrow("codex config");
    expect(existsSync(fake.children[0]!.cwd)).toBe(false);
  });

  it("iş parçacığı açılamazsa ya da istek reddedilirse düşer", async () => {
    for (const result of [null, {}]) await expect(open(fakeCodex({ reply: (m) => (m === "thread/start" ? { result } : undefined) }))).rejects.toThrow("codex failed");
    await expect(open(fakeCodex({ reply: (m) => (m === "thread/start" ? { error: { message: "401 Unauthorized token=gizli" } } : undefined) }))).rejects.toThrow("codex login");
    await expect(open(fakeCodex({ reply: (m) => (m === "initialize" ? { error: {} } : undefined) }))).rejects.toThrow("codex failed");
    await expect(turnOf({ reply: (m) => (m === "turn/start" ? { error: { message: "usage limit" } } : undefined), turn: () => {} })).rejects.toThrow("codex quota");
  });

  it("tur, turn/start cevabından önce düşerse de hatayı taşır", async () => {
    await expect(turnOf({ reply: (m, c) => (m === "turn/start" ? void c.send(failed({ message: "x", codexErrorInfo: "serverOverloaded" })) : undefined), turn: () => {} })).rejects.toThrow("codex unavailable (serverOverloaded)");
    await expect(turnOf({ turn: (c) => c.send({ method: "turn/completed" }) })).rejects.toThrow("codex failed");
  });

  it.each(["commandExecution", "fileChange", "mcpToolCall", "dynamicToolCall", "webSearch", "imageView", "collabAgentToolCall", "yeniTür"])("%s item'ı oturumu keser", async (type) => {
    const fake = fakeCodex({ turn: (c) => { c.send({ method: "item/started", params: { item: { type } } }); c.send(completed); } });
    const session = await open(fake);
    await expect(session.prompt(ask)).rejects.toThrow("agent tried to use a tool");
    expect(fake.children[0]!.killed).toBe(1);
    await expect(session.prompt(ask)).rejects.toThrow("agent tried to use a tool");
    await session.close();
  });

  it("sunucudan gelen onay isteğini geri çevirip oturumu keser", async () => {
    const fake = fakeCodex({ turn: (c) => c.send({ id: 7, method: "item/commandExecution/requestApproval", params: {} }) });
    const session = await open(fake);
    await expect(session.prompt(ask)).rejects.toThrow("item/commandExecution/requestApproval");
    expect(fake.received.at(-1)).toMatchObject({ id: 7, error: { code: -32601 } });
    await session.close();
  });

  it("süreç erken ölür, akış koparsa ya da yazılamazsa bekleyen istek asılı kalmaz", async () => {
    await expect(turnOf({ turn: (c) => c.emit("exit", 1) })).rejects.toThrow("codex exited (exit 1)");
    await expect(turnOf({ turn: (c) => c.stdinError() })).rejects.toThrow("codex exited (stdin)");
    await expect(turnOf({ turn: (c) => c.emit("error", new Error("boom")) })).rejects.toThrow("codex exited");
    const enoent = Object.assign(new Error("spawn codex ENOENT"), { code: "ENOENT" });
    await expect(open(fakeCodex({ reply: (_m, c) => (c.emit("error", enoent), null) }))).rejects.toBe(enoent);
    const broken: AcpSpawn = (command, args, cwd) => Object.assign(fakeCodex().spawn(command, args, cwd), {
      stdin: { write: () => { throw new Error("EPIPE"); } },
      kill: () => { throw new Error("yok"); },
    });
    await expect(CodexSession.open("m", "low", broken)).rejects.toThrow("codex exited (stdin)");
  });

  it("geçici klasör silinemese de kapanır", async () => {
    const session = await open(fakeCodex());
    disk.rmFails = true;
    await expect(session.close()).resolves.toBeUndefined();
    disk.rmFails = false;
  });

  it("süreç açılamazsa geçici klasörü bırakmaz", async () => {
    let dir = "";
    await expect(CodexSession.open("m", "low", (_c, _a, cwd) => { dir = cwd; throw new Error("spawn"); })).rejects.toThrow("spawn");
    expect(existsSync(dir)).toBe(false);
  });

  it("iptal: başlamadan, açılırken ve beklerken süreci kapatır", async () => {
    const early = new AbortController();
    early.abort();
    const fake = fakeCodex();
    await expect(open(fake, early.signal)).rejects.toThrow("aborted");
    expect(fake.children).toHaveLength(0);

    const during = new AbortController();
    await expect(CodexSession.open("m", "low", (c, a, cwd) => (during.abort(), fake.spawn(c, a, cwd)), during.signal)).rejects.toThrow("aborted");

    const later = new AbortController();
    const slow = fakeCodex({ turn: () => later.abort() });
    const session = await open(slow, later.signal);
    await expect(session.prompt(ask)).rejects.toThrow("aborted");
    await session.close();
    expect(slow.children[0]!.killed).toBe(1);
  });
});

describe("Codex hata sınıfları", () => {
  it.each([
    [{ codexErrorInfo: "usageLimitExceeded" }, "quota", false],
    [{ codexErrorInfo: "rateLimitExceeded" }, "rateLimit", true],
    [{ codexErrorInfo: "unauthorized" }, "login", false],
    [{ codexErrorInfo: "modelNotFound" }, "unsupported", false],
    [{ codexErrorInfo: "badRequest", message: "The model is not supported when using Codex" }, "unsupported", false],
    [{ codexErrorInfo: "badRequest" }, "rejected", false],
    [{ codexErrorInfo: "contextWindowExceeded" }, "tooLong", false],
    [{ codexErrorInfo: "cyberPolicy" }, "refused", false],
    [{ codexErrorInfo: { httpConnectionFailed: { httpStatusCode: 401 } } }, "login", false],
    [{ codexErrorInfo: { responseTooManyFailedAttempts: { httpStatusCode: 429 } } }, "rateLimit", true],
    [{ codexErrorInfo: { responseStreamDisconnected: { httpStatusCode: null } } }, "unavailable", true],
    [{ codexErrorInfo: "other", message: "network error" }, "unavailable", true],
    [{ codexErrorInfo: "token=gizli", message: "?" }, "failed", false],
    [{ codexErrorInfo: {} }, "failed", false],
    [undefined, "failed", false],
  ])("%o → %s", (input, reason, transient) => {
    const error = codexError(input);
    expect([error.reason, error.transient]).toEqual([reason, transient]);
    expect(error.message).not.toContain("gizli");
  });
});

describe("kayıtlı acp:codex seçimi", () => {
  const call = { name: "asset-planner:character", model: "acp:codex:gpt-6.1-terra", system: "sistem", prompt: "istem-gizli", schema: z.object({ ok: z.boolean() }) };
  const acp = [{ ...CODEX_BACKEND, models: [{ id: "gpt-6.1-terra", name: "Terra" }] }];
  const run = (opts: Options, extra: object = {}) => {
    const fake = fakeCodex(opts);
    return { fake, result: runStructured({ ...call, ...extra }, { acp, codexSpawn: fake.spawn }) };
  };

  it("aynı modelle uygulama sunucusuna gider", async () => {
    const { fake, result } = run({});
    expect((await result).data).toEqual({ ok: true });
    expect(fake.received.some((m) => m.method === "thread/start")).toBe(true);
  });

  it("nedeni yerelleştirilmiş ve güvenli gösterir; kalıcı hata yeniden denenmez", async () => {
    const { fake, result } = run({ turn: (c) => c.send(failed({ message: "limit user@example.com token=gizli istem-gizli", codexErrorInfo: "usageLimitExceeded" })) });
    const error = (await result.catch((e: unknown) => e)) as AgentError;
    expect(error).toBeInstanceOf(AgentError);
    const shown = safeErrorText(error) as Text;
    expect(formatText("tr", shown)).toBe("asset-planner:character (Codex/gpt-6.1-terra): Codex kullanım kotası doldu; kota yenilenince sürdürün ya da başka bir model seçin [usageLimitExceeded]");
    expect(formatText("en", shown)).toContain("usage limit");
    expect(failureCode(shown)).toBe("quota");
    expect(JSON.stringify([error.text, error.diagnostic])).not.toMatch(/gizli|example/);
    expect(fake.children).toHaveLength(1);
  });

  it("geçici hata yeniden denenir", async () => {
    const real = globalThis.setTimeout;
    vi.spyOn(globalThis, "setTimeout").mockImplementation(((fn: () => void, ms?: number) => real(fn, ms === 2000 || ms === 5000 ? 0 : ms)) as typeof setTimeout);
    const { fake, result } = run({ turn: (c) => c.send(failed({ message: "x" , codexErrorInfo: "serverOverloaded" })) });
    await expect(result).rejects.toMatchObject({ text: { key: "agent.codex.unavailable" } });
    expect(fake.children).toHaveLength(3);
  });

  it("kod adı olmayan hatada neden kodu kaydedilir", async () => {
    await expect(run({ turn: (c) => c.send(failed()) }).result).rejects.toMatchObject({ diagnostic: { code: "failed" }, text: { key: "agent.codex.failed" } });
  });

  it("araç girişimi ve bulunamayan komut anlaşılır hata olur", async () => {
    await expect(run({ turn: (c) => c.send({ method: "item/started", params: { item: { type: "webSearch" } } }) }).result).rejects.toMatchObject({ text: { key: "agent.acpTool" } });
    const enoent = Object.assign(new Error("spawn codex ENOENT"), { code: "ENOENT" });
    await expect(run({ reply: (_m, c) => (c.emit("error", enoent), null) }).result).rejects.toMatchObject({ text: { key: "agent.acpSpawn", params: { command: "codex" } } });
  });

  it("iptal edilen çağrı iptal nedenini verir", async () => {
    const abort = new AbortController();
    const reason = new CodexError("failed");
    await expect(run({ turn: () => abort.abort(reason) }, { signal: abort.signal }).result).rejects.toBe(reason);
  });
});
