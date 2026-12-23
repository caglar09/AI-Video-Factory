/**
 * MCP'nin durumu (plan §6.21, §7.19, F26M): programlara eklenmiş mi, en son kim kullandı, sunucu açılıyor mu, skill'ler
 * güncel mi. Başka programın ayar dosyası yalnız okunur; dönen tek şey bizim kaydın durumudur, dosyanın içeriği, yolları
 * ve ortam değişkenleri ne sonuca ne günlüğe girer. MCP aracı çalıştırılmaz, yani para harcanmaz.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { redactSecrets } from "@ys/core";
import { buildCleanChildEnv } from "./cli-jobs.ts";
import { MCP_CODEX_NAME, MCP_SERVER_NAME, mcpLaunch, type McpInstall } from "./mcp-commands.ts";

export * from "./mcp-commands.ts";

/** Ajanların skill dizinleri (kullanıcı düzeyi ve proje düzeyi); yollar her ajanın güncel belgesinden. `ys skills avf` de bunu kullanır. */
export const SKILL_AGENTS = {
  claude: { user: [".claude", "skills"], project: [".claude", "skills"] },
  codex: { user: [".agents", "skills"], project: [".agents", "skills"] },
  opencode: { user: [".config", "opencode", "skills"], project: [".opencode", "skills"] },
  antigravity: { user: [".gemini", "config", "skills"], project: [".agents", "skills"] },
} as const;
export type SkillAgent = keyof typeof SKILL_AGENTS;

type Env = Readonly<Record<string, string | undefined>>;

const textOf = (path: string) => readFile(path, "utf8").then((text) => text, () => undefined);
const namesIn = (path: string) => readdir(path).then((names) => names, () => [] as string[]);

// ---- Programlara eklenmiş mi

export type McpClientState = "added" | "other-folder" | "missing" | "unknown";
export interface McpClient {
  id: "claude" | "codex";
  state: McpClientState;
}

const OUR_NAMES = new Set([MCP_SERVER_NAME, MCP_CODEX_NAME]);

/** Karşılaştırma için yol: bağlar çözülür, ayraçlar tekleşir; Windows'ta büyük/küçük harf ayrılmaz. */
function comparable(path: string): string {
  let real = resolve(path);
  try {
    real = realpathSync.native(real);
  } catch {
    // Klasör yoksa yazıldığı gibi karşılaştırılır.
  }
  const plain = real.replaceAll("\\", "/").replace(/\/+$/, "");
  // Sürücü harfli yol Windows yoludur.
  return /^[a-z]:/i.test(path) ? plain.toLowerCase() : plain;
}

/** Kaydın komut, argüman, çalışma klasörü ya da `YS_ROOT` metinlerinden biri bu depoyu mu gösteriyor. */
function pointsAt(words: readonly string[], root: string): boolean {
  const wanted = comparable(root);
  return words.some((word) => {
    const value = word.replace(/^--(dir|prefix|cwd)=/, "");
    if (!/[\\/]/.test(value)) return false;
    const path = comparable(value);
    return path === wanted || path.startsWith(`${wanted}/apps/mcp/`);
  });
}

const stateOf = (records: readonly (readonly string[])[], root: string): McpClientState =>
  records.length === 0 ? "missing" : records.some((words) => pointsAt(words, root)) ? "added" : "other-folder";

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** `~/.claude.json`: kullanıcı kapsamındaki ve klasöre özel `mcpServers` kayıtlarından bizimkiler. */
function claudeRecords(config: Record<string, unknown>): string[][] {
  const scopes = [config, ...Object.values(isRecord(config.projects) ? config.projects : {})];
  return scopes.flatMap((scope) => {
    const servers = isRecord(scope) && isRecord(scope.mcpServers) ? scope.mcpServers : {};
    return Object.entries(servers).flatMap(([name, server]) => {
      if (!OUR_NAMES.has(name) || !isRecord(server)) return [];
      const env = isRecord(server.env) ? server.env : {};
      const words = [server.command, server.cwd, env.YS_ROOT, ...(Array.isArray(server.args) ? server.args : [])];
      return [words.filter((word): word is string => typeof word === "string")];
    });
  });
}

async function claudeState(root: string, home: string, env: Env): Promise<McpClientState> {
  const text = await textOf(join(env.CLAUDE_CONFIG_DIR || home, ".claude.json"));
  if (text === undefined) return "unknown";
  try {
    const config: unknown = JSON.parse(text);
    return isRecord(config) ? stateOf(claudeRecords(config), root) : "unknown";
  } catch {
    return "unknown";
  }
}

/** Yorum satırı ve tırnak dışındaki `#` sonrası atılır. */
const stripTomlComment = (line: string) => /^((?:"(?:\\.|[^"\\])*"|'[^']*'|[^"'#])*)/.exec(line)![1]!.trim();

function tomlStrings(line: string): string[] {
  return [...line.matchAll(/"((?:\\.|[^"\\])*)"|'([^']*)'/g)].map((match) => {
    if (match[2] !== undefined) return match[2];
    try {
      return JSON.parse(`"${match[1]}"`) as string;
    } catch {
      return match[1]!;
    }
  });
}

/**
 * Codex `config.toml`: bizim `[mcp_servers.<ad>]` bölümünün (alt tabloları dâhil) metin değerleri. Yeni bağımlılık
 * eklememek için yalnız bu kadarı okunur; kayıt yoksa undefined.
 */
export function codexRecord(toml: string): string[] | undefined {
  let inside = false;
  let found: string[] | undefined;
  for (const raw of toml.split(/\r?\n/)) {
    const line = stripTomlComment(raw);
    const header = /^\[\s*([^\]=]+?)\s*\]$/.exec(line);
    if (header) {
      const [table, name] = header[1]!.split(".").map((part) => part.trim().replace(/^(["'])(.*)\1$/, "$2"));
      inside = table === "mcp_servers" && OUR_NAMES.has(name ?? "");
      if (inside) found ??= [];
      continue;
    }
    if (inside) found!.push(...tomlStrings(line));
  }
  return found;
}

async function codexState(root: string, home: string, env: Env): Promise<McpClientState> {
  const text = await textOf(join(env.CODEX_HOME || join(home, ".codex"), "config.toml"));
  if (text === undefined) return "unknown";
  const record = codexRecord(text);
  return stateOf(record ? [record] : [], root);
}

export async function mcpClientStates(root: string, home: string = homedir(), env: Env = process.env): Promise<McpClient[]> {
  const [claude, codex] = await Promise.all([claudeState(root, home, env), codexState(root, home, env)]);
  return [{ id: "claude", state: claude }, { id: "codex", state: codex }];
}

// ---- Skill'ler

export interface McpSkillStatus {
  total: number;
  /** En az bir programa kurulu olanlar. */
  installed: number;
  /** Kurulu kopyası depodakinden farklı olanlar. */
  stale: number;
  /** Bu skill'lerden en az birinin kurulu olduğu programlar. */
  agents: SkillAgent[];
}

const normal = (text: string) => text.replaceAll("\r\n", "\n");

export async function readSkillStatus(root: string, home: string = homedir()): Promise<McpSkillStatus> {
  const source = join(root, "skills");
  const sources = (await Promise.all(
    (await namesIn(source)).map(async (name) => ({ name, text: await textOf(join(source, name, "SKILL.md")) })),
  )).flatMap(({ name, text }) => (text === undefined ? [] : [{ name, text: normal(text) }]));
  const agents = new Set<SkillAgent>();
  const rows = await Promise.all(sources.map(async ({ name, text }) => {
    let installed = false;
    let stale = false;
    for (const [agent, dirs] of Object.entries(SKILL_AGENTS) as [SkillAgent, (typeof SKILL_AGENTS)[SkillAgent]][]) {
      for (const dir of [join(home, ...dirs.user), join(root, ...dirs.project)]) {
        const copy = await textOf(join(dir, name, "SKILL.md"));
        if (copy === undefined) continue;
        agents.add(agent);
        installed = true;
        stale ||= normal(copy) !== text;
      }
    }
    return { installed, stale };
  }));
  return {
    total: sources.length,
    installed: rows.filter((row) => row.installed).length,
    stale: rows.filter((row) => row.stale).length,
    agents: (Object.keys(SKILL_AGENTS) as SkillAgent[]).filter((agent) => agents.has(agent)),
  };
}

// ---- Son kullanım

/** Tutulan en fazla oturum kaydı. */
export const MCP_SESSIONS_KEPT = 20;

export interface McpUse {
  client: string;
  tool: string;
  ok: boolean;
  at: string;
}

const activityDir = (root: string) => join(root, ".data", "mcp", "activity");
const lastTestFile = (root: string) => join(root, ".data", "mcp", "last-test.json");

/** Başka programın verdiği ad: denetim karakterleri atılır, kısaltılır, gizli değer redakte edilir. */
export const cleanClientName = (name: string | undefined) => redactSecrets((name ?? "").replace(/\p{Cc}/gu, "").trim()).slice(0, 60);

async function writeJson(path: string, value: unknown): Promise<void> {
  const part = `${path}.${randomUUID()}.part`;
  try {
    await writeFile(part, JSON.stringify(value));
    await rename(part, path);
  } catch (e) {
    // Yarım dosya birikmesin (Windows'ta açık dosyanın üstüne taşıma reddedilebilir); temizlik yalnız `.json` sayar.
    await rm(part, { force: true });
    throw e;
  }
}

async function sessionFiles(dir: string): Promise<{ path: string; at: number }[]> {
  const files = await Promise.all(
    (await namesIn(dir)).filter((name) => name.endsWith(".json")).map(async (name) => {
      const path = join(dir, name);
      return stat(path).then((info) => ({ path, at: info.mtimeMs }), () => undefined);
    }),
  );
  return files.filter((file) => file !== undefined).sort((a, b) => b.at - a.at);
}

/**
 * Bir araç çağrısını oturumun kendi dosyasına yazar: program, araç, zaman, sonuç. Girdi ve cevap yazılmaz. Yazılamazsa
 * sessizce geçilir: araç çağrısı etkilenmez.
 */
export async function recordMcpUse(root: string, sessionId: string, use: McpUse): Promise<void> {
  try {
    const dir = activityDir(root);
    await mkdir(dir, { recursive: true });
    await writeJson(join(dir, `${sessionId}.json`), { client: cleanClientName(use.client), tool: use.tool, ok: use.ok, at: use.at });
    for (const old of (await sessionFiles(dir)).slice(MCP_SESSIONS_KEPT)) await rm(old.path, { force: true });
  } catch {
    // Kayıt yalnız ekranda göstermek içindir.
  }
}

function useFrom(text: string | undefined): McpUse | undefined {
  try {
    const value: unknown = JSON.parse(text ?? "");
    if (!isRecord(value)) return undefined;
    const { client, tool, ok, at } = value;
    return typeof client === "string" && typeof tool === "string" && typeof ok === "boolean" && typeof at === "string" ? { client, tool, ok, at } : undefined;
  } catch {
    return undefined;
  }
}

/** En son araç çağrısı; bozuk dosya atlanır. */
export async function readMcpLastUse(root: string): Promise<McpUse | null> {
  const uses = await Promise.all((await sessionFiles(activityDir(root))).map(async (file) => useFrom(await textOf(file.path))));
  return uses.filter((use) => use !== undefined).sort((a, b) => b.at.localeCompare(a.at))[0] ?? null;
}

// ---- Adresle bağlantı (HTTP)

export const MCP_HTTP_PORT = 8765;

export function mcpHttpPort(env: Env = process.env): number {
  const port = Number(env.YS_MCP_HTTP_PORT?.trim());
  return Number.isInteger(port) && port >= 1 && port <= 65535 ? port : MCP_HTTP_PORT;
}

/** Ayarlı kapıya anahtarsız istek: 401 gelirse sunucu açık sayılır. Stüdyo anahtarı bilmez. */
export async function probeMcpHttp(port: number, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  try {
    const res = await fetchImpl(`http://127.0.0.1:${port}/mcp`, { signal: AbortSignal.timeout(1000), redirect: "manual" });
    return res.status === 401;
  } catch {
    return false;
  }
}

// ---- Sunucuyu dene

export const MCP_TEST_TIMEOUT_MS = 20_000;
/** Süreç kapanışı için en uzun bekleme. */
const CLOSE_WAIT_MS = 2000;

export interface McpTest {
  ok: boolean;
  /** Sunucunun bildirdiği araç adları. */
  tools: string[];
  ms: number;
  at: string;
  error?: string;
  timedOut?: boolean;
}

export interface McpTestOptions {
  spawnImpl?: typeof spawn;
  timeoutMs?: number;
  env?: Env;
  /** `.env` ile bu sürece girmiş anahtarlar: sunucu kendi yüklesin diye çocuğa verilmez. */
  dotenvLoadedKeys?: ReadonlySet<string>;
  platform?: string;
  /** Süreç grubunu kapatır (macOS/Linux). */
  killGroup?: (pid: number) => void;
}

/** Alt süreç ağacını kapatır ve kapandığını bekler. */
async function closeTree(child: ChildProcess, closed: Promise<void>, options: McpTestOptions, run: typeof spawn): Promise<void> {
  child.stdin?.end();
  if (child.pid) {
    if ((options.platform ?? process.platform) === "win32") run("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
    else {
      try {
        (options.killGroup ?? ((pid: number) => process.kill(-pid, "SIGKILL")))(child.pid);
      } catch {
        // Süreç kendiliğinden kapanmış.
      }
    }
  }
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([closed, new Promise<void>((done) => { timer = setTimeout(done, CLOSE_WAIT_MS); })]);
  clearTimeout(timer);
}

/**
 * Sunucuyu stdio ile bir kez açar, `initialize` ve `tools/list` yapar, kapatır. Komut sabittir (istekten komut ya da
 * argüman alınmaz), kabuk kullanılmaz; araç çağrılmaz.
 */
export async function testMcpServer(root: string, options: McpTestOptions = {}): Promise<McpTest> {
  const started = Date.now();
  const run = options.spawnImpl ?? spawn;
  const env: Record<string, string | undefined> = { ...buildCleanChildEnv(options.dotenvLoadedKeys, options.env), YS_ROOT: root };
  delete env.YS_MCP_HTTP;
  const done = (result: Pick<McpTest, "ok" | "tools" | "error" | "timedOut">): McpTest => ({
    ...result,
    ...(result.error === undefined ? {} : { error: redactSecrets(result.error) }),
    ms: Date.now() - started,
    at: new Date().toISOString(),
  });
  let child: ChildProcess;
  try {
    const [command, ...args] = mcpLaunch({ root, windows: (options.platform ?? process.platform) === "win32" });
    child = run(command!, args, {
      cwd: root,
      env: env as NodeJS.ProcessEnv,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      detached: (options.platform ?? process.platform) !== "win32",
    });
  } catch (e) {
    return done({ ok: false, tools: [], error: (e as Error).message });
  }
  const closed = new Promise<void>((resolveClosed) => child.once("close", () => resolveClosed()));
  const outcome = await new Promise<Pick<McpTest, "ok" | "tools" | "error" | "timedOut">>((finish) => {
    const tools: string[] = [];
    let buffer = "";
    let errors = "";
    let id = 1;
    const fail = (error: string) => finish({ ok: false, tools: [], error });
    const send = (message: object) => child.stdin?.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
    const timer = setTimeout(() => finish({ ok: false, tools: [], timedOut: true }), options.timeoutMs ?? MCP_TEST_TIMEOUT_MS);
    const answer = (line: string) => {
      let message: unknown;
      try {
        message = JSON.parse(line);
      } catch {
        return;
      }
      if (!isRecord(message) || message.id !== id) return;
      if (isRecord(message.error)) return fail(String(message.error.message ?? "MCP error"));
      const result = isRecord(message.result) ? message.result : {};
      if (id === 1) send({ method: "notifications/initialized" });
      else {
        for (const tool of Array.isArray(result.tools) ? result.tools : []) if (isRecord(tool) && typeof tool.name === "string") tools.push(tool.name);
        if (typeof result.nextCursor !== "string") {
          clearTimeout(timer);
          return finish({ ok: true, tools });
        }
      }
      send({ id: ++id, method: "tools/list", params: typeof result.nextCursor === "string" ? { cursor: result.nextCursor } : {} });
    };
    child.stdout?.on("data", (chunk: Buffer) => {
      buffer += chunk.toString("utf8");
      const lines = buffer.split("\n");
      buffer = lines.pop()!;
      for (const line of lines) if (line.trim()) answer(line);
    });
    child.stderr?.on("data", (chunk: Buffer) => { errors = (errors + chunk.toString("utf8")).slice(-8000); });
    child.stdin?.on("error", () => {});
    child.on("error", (e: Error) => fail(e.message));
    child.on("close", (code: number | null) => {
      clearTimeout(timer);
      // Önce redakte edilir, sonra kısaltılır: ortadan kesilen anahtar tanınmazdı.
      fail(redactSecrets(errors.trim()).slice(-2000) || `exit ${code}`);
    });
    send({ id, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "ai-video-factory-studio", version: "1" } } });
  });
  await closeTree(child, closed, options, run);
  return done(outcome);
}

const running = new Set<string>();

/** Aynı kökte tek deneme: biri sürerken ikincisi undefined döner. Sonuç kökün altına yazılır. */
export async function runMcpTest(root: string, options: McpTestOptions = {}): Promise<McpTest | undefined> {
  if (running.has(root)) return undefined;
  running.add(root);
  try {
    const result = await testMcpServer(root, options);
    try {
      await mkdir(join(root, ".data", "mcp"), { recursive: true });
      await writeJson(lastTestFile(root), result);
    } catch {
      // Sonuç yine de döner; yalnız sayfa yenilenince hatırlanmaz.
    }
    return result;
  } finally {
    running.delete(root);
  }
}

export async function readMcpLastTest(root: string): Promise<McpTest | null> {
  try {
    const value: unknown = JSON.parse((await textOf(lastTestFile(root))) ?? "");
    if (!isRecord(value) || typeof value.ok !== "boolean" || !Array.isArray(value.tools) || typeof value.at !== "string") return null;
    return value as unknown as McpTest;
  } catch {
    return null;
  }
}

// ---- Sayfanın tek cevabı

export interface McpStatus {
  lastTest: McpTest | null;
  clients: McpClient[];
  http: { port: number; listening: boolean };
  lastUse: McpUse | null;
  skills: McpSkillStatus;
  install: McpInstall;
}

export interface McpStatusOptions {
  home?: string;
  env?: Env;
  fetchImpl?: typeof fetch;
  platform?: string;
}

/** `GET /api/mcp`: hiçbir süreç başlatmaz. */
export async function mcpStatus(root: string, options: McpStatusOptions = {}): Promise<McpStatus> {
  const env = options.env ?? process.env;
  const home = options.home ?? homedir();
  const port = mcpHttpPort(env);
  const [lastTest, clients, listening, lastUse, skills] = await Promise.all([
    readMcpLastTest(root),
    mcpClientStates(root, home, env),
    probeMcpHttp(port, options.fetchImpl),
    readMcpLastUse(root),
    readSkillStatus(root, home),
  ]);
  return { lastTest, clients, http: { port, listening }, lastUse, skills, install: { root, windows: (options.platform ?? process.platform) === "win32" } };
}
