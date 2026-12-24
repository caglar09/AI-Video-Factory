import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { StringDecoder } from "node:string_decoder";
import { readRuntimeEnv } from "@ys/core";
import { AcpToolError, type AcpBlock, type AcpChild, type AcpSpawn } from "./acp.ts";

/** Yalnız oturum açmaya gereken ortam aktarılır; proje veya kullanıcının diğer anahtarları aktarılmaz. */
const ENV_KEYS = ["PATH", "HOME", "CODEX_HOME", "SystemRoot", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "TEMP", "TMP", "TMPDIR", "LANG", "LC_ALL", "LC_CTYPE"];

export const spawnCodex: AcpSpawn = (_command, _args, cwd) => {
  const env: Record<string, string> = {};
  for (const key of ENV_KEYS) {
    const value = readRuntimeEnv(key);
    if (value !== undefined) env[key] = value;
  }
  return spawn("codex", ["app-server", "--listen", "stdio://", "--disable", "hooks", "--disable", "plugins", "--disable", "apps"], { cwd, env: env as NodeJS.ProcessEnv, stdio: "pipe", windowsHide: true });
};

const DISABLED_FEATURES = ["apps", "code_mode", "code_mode_only", "context_management", "deferred_executor", "enable_fanout", "goals", "hooks", "image_generation", "memories", "multi_agent", "multi_agent_v2", "plugins", "request_permissions_tool", "shell_snapshot", "shell_tool", "standalone_web_search", "token_budget", "tool_suggest", "unified_exec", "view_image"];

/** Araç içermeyen item türleri. Listede olmayan (yeni ya da bilinmeyen) her tür araç sayılır. */
const TEXT_ITEMS = new Set(["userMessage", "agentMessage", "reasoning", "plan", "contextCompaction"]);

export type CodexReason = "unsupported" | "quota" | "rateLimit" | "login" | "unavailable" | "tooLong" | "refused" | "rejected" | "config" | "exited" | "failed";

/** Codex'in hatası: yalnız bilinen neden, hata kodu adı ve HTTP durumu taşınır; sağlayıcının metni taşınmaz. */
export class CodexError extends Error {
  constructor(
    readonly reason: CodexReason,
    readonly code?: string,
    readonly httpStatus?: number,
  ) {
    super(`codex ${reason}${code ? ` (${code})` : ""}`);
  }

  get transient() {
    return this.reason === "rateLimit" || this.reason === "unavailable" || this.reason === "exited";
  }
}

/** Uygulama sunucusunun `CodexErrorInfo` adları (şema: `codex app-server generate-json-schema`). */
const INFO: Record<string, CodexReason> = {
  usageLimitExceeded: "quota",
  apiKeySpendLimitExceeded: "quota",
  projectSpendLimitExceeded: "quota",
  organizationSpendLimitExceeded: "quota",
  gatewaySpendLimitExceeded: "quota",
  sessionBudgetExceeded: "quota",
  rateLimitExceeded: "rateLimit",
  unauthorized: "login",
  modelNotFound: "unsupported",
  contextWindowExceeded: "tooLong",
  cyberPolicy: "refused",
  bioPolicy: "refused",
  misalignmentPolicyViolation: "refused",
  tooManyDenials: "refused",
  inferenceHookDenied: "refused",
  serverOverloaded: "unavailable",
  flexUnavailable: "unavailable",
  policyCapacityUnavailable: "unavailable",
  internalServerError: "unavailable",
  httpConnectionFailed: "unavailable",
  responseStreamConnectionFailed: "unavailable",
  responseStreamDisconnected: "unavailable",
  responseTooManyFailedAttempts: "unavailable",
};

const PATTERNS: [RegExp, CodexReason][] = [
  [/model_not_found|model_not_in_accessible_catalog|not supported when using/i, "unsupported"],
  [/usage limit|quota/i, "quota"],
  [/rate.?limit|\b429\b/i, "rateLimit"],
  [/not logged in|unauthorized|\b401\b|refresh token|sign in again/i, "login"],
  [/overload|unavailable|timed? ?out|network|ECONN|\b5\d\d\b/i, "unavailable"],
];

export function codexError(error?: { message?: string; codexErrorInfo?: unknown }): CodexError {
  const info = error?.codexErrorInfo;
  // Adlı kod dize, HTTP ayrıntılı kod tek anahtarlı nesnedir.
  const name = typeof info === "string" ? info : info && typeof info === "object" ? Object.keys(info)[0] : undefined;
  const status = name && typeof info === "object" ? (info as Record<string, { httpStatusCode?: unknown }>)[name]?.httpStatusCode : undefined;
  const http = typeof status === "number" ? status : undefined;
  // Ad yalnız bilinen listedense taşınır: serbest metin günlüğe girmez.
  const code = name && (Object.hasOwn(INFO, name) || ["badRequest", "sandboxError", "other"].includes(name)) ? name : undefined;
  const message = error?.message ?? "";
  const reason: CodexReason = PATTERNS[0]![0].test(message) ? "unsupported"
    : http === 401 || http === 403 ? "login"
    : http === 429 ? "rateLimit"
    : (code && INFO[code]) || PATTERNS.find(([pattern]) => pattern.test(message))?.[1] || (code === "badRequest" ? "rejected" : "failed");
  return new CodexError(reason, code, http);
}

interface Message {
  id?: number | string;
  method?: string;
  params?: { item?: { type?: unknown; text?: string; phase?: string }; turn?: { status?: string; error?: { message?: string; codexErrorInfo?: unknown } } };
  result?: unknown;
  error?: { code?: number; message?: string };
}

type Turn = { text: string; stopReason: string };

/** Codex'in ortam ve araç içermeyen geçici uygulama sunucusu oturumu. */
export class CodexSession {
  private next = 0;
  private buffer = "";
  private readonly decoder = new StringDecoder("utf8");
  private closed?: Error;
  private closing?: Promise<void>;
  private readonly pending = new Map<number, { resolve: (x: unknown) => void; reject: (e: Error) => void }>();
  private turn?: { resolve: (x: Turn) => void; reject: (e: Error) => void };
  private text = "";
  private thread = "";

  private constructor(private readonly child: AcpChild, private readonly dir: string, private readonly effort?: string) {
    // Parça sınırında bölünen UTF-8 harfleri (ş, ğ, İ) çözücüde birleşir.
    child.stdout.on("data", (data) => this.feed(typeof data === "string" ? data : this.decoder.write(data)));
    child.stderr.on("data", () => {});
    // Dinlenmeyen akış hatası (EPIPE) Node sürecini düşürür.
    child.stdin.on?.("error", () => this.fail(new CodexError("exited", "stdin")));
    child.on("exit", (status) => this.fail(new CodexError("exited", `exit ${status}`)));
    child.on("error", (error) => this.fail((error as NodeJS.ErrnoException).code === "ENOENT" ? error : new CodexError("exited")));
  }

  static async open(model: string, effort?: string, spawnFn: AcpSpawn = spawnCodex, signal?: AbortSignal): Promise<CodexSession> {
    if (signal?.aborted) throw new Error("aborted");
    const dir = await mkdtemp(join(tmpdir(), "ys-codex-agent-"));
    let session: CodexSession | undefined;
    try {
      const opened = new CodexSession(spawnFn("codex", ["app-server"], dir), dir, effort);
      session = opened;
      const abort = () => void opened.close(new Error("aborted"));
      signal?.addEventListener("abort", abort, { once: true });
      if (signal?.aborted) abort();
      await opened.call("initialize", { clientInfo: { name: "ai-video-factory", version: "1" }, capabilities: { experimentalApi: true } });
      opened.write({ method: "initialized" });
      const read = await opened.call("config/read", { includeLayers: false }) as { config?: { mcp_servers?: unknown } } | null;
      // Hiç MCP sunucusu yoksa alan bulunmaz ya da null gelir; okunamayan yapılandırma ise oturumu durdurur.
      const servers = read?.config?.mcp_servers ?? {};
      if (!read?.config || typeof read.config !== "object" || typeof servers !== "object" || Array.isArray(servers)) throw new CodexError("config");
      const config: Record<string, unknown> = Object.fromEntries(DISABLED_FEATURES.map((key) => [`features.${key}`, false]));
      Object.assign(config, { mcp_servers: Object.fromEntries(Object.keys(servers).map((name) => [name, { enabled: false }])), "cloud.skills.enabled": false, "skills.include_instructions": false, "tools.experimental_request_user_input.enabled": false, "tools.history": false, "tools.notes.enabled": false, "tools.notes.recent": "none", "tools.update_plan.enabled": false, web_search: "disabled", project_doc_max_bytes: 0 });
      const started = await opened.call("thread/start", { model, cwd: dir, approvalPolicy: "never", sandbox: "read-only", ephemeral: true, environments: [], dynamicTools: [], selectedCapabilityRoots: [], baseInstructions: "Respond only to the supplied task without using tools.", config }) as { thread?: { id?: string } } | null;
      if (!started?.thread?.id) throw new CodexError("failed");
      opened.thread = started.thread.id;
      return opened;
    } catch (error) {
      if (session) await session.close();
      else await rm(dir, { recursive: true, force: true });
      throw error;
    }
  }

  async prompt(blocks: AcpBlock[]): Promise<Turn> {
    this.text = "";
    const done = new Promise<Turn>((resolve, reject) => { this.turn = { resolve, reject }; });
    // Tur, `turn/start` cevabından önce de düşebilir: red sahipsiz kalmasın.
    done.catch(() => {});
    const input = blocks.map((block) => block.type === "text" ? { type: "text", text: block.text } : { type: "image", url: `data:${block.mimeType};base64,${block.data}` });
    await this.call("turn/start", { threadId: this.thread, input, ...(this.effort ? { effort: this.effort } : {}) });
    return done;
  }

  private write(value: object) {
    try {
      this.child.stdin.write(`${JSON.stringify(value)}\n`);
    } catch {
      this.fail(new CodexError("exited", "stdin"));
    }
  }

  private call(method: string, params: object): Promise<unknown> {
    if (this.closed) return Promise.reject(this.closed);
    const id = ++this.next;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.write({ id, method, params });
    });
  }

  private feed(chunk: string) {
    this.buffer += chunk;
    let pos: number;
    while (!this.closed && (pos = this.buffer.indexOf("\n")) >= 0) {
      const line = this.buffer.slice(0, pos);
      this.buffer = this.buffer.slice(pos + 1);
      let message: Message | null;
      try {
        message = JSON.parse(line);
      } catch {
        continue; // stdout'a düşen günlük satırı: protokol değil
      }
      if (message) this.handle(message);
    }
  }

  private handle(m: Message) {
    // Sunucudan gelen her istek araç ya da onay içindir: geri çevrilir ve oturum kesilir.
    if (m.method && m.id !== undefined) {
      this.write({ id: m.id, error: { code: -32601, message: "not supported" } });
      return this.stop(m.method);
    }
    if (!m.method) {
      const pending = this.pending.get(m.id as number);
      if (!pending) return;
      this.pending.delete(m.id as number);
      if (m.error) pending.reject(codexError({ message: m.error.message }));
      else pending.resolve(m.result);
      return;
    }
    const item = m.params?.item;
    if (item) {
      if (!TEXT_ITEMS.has(String(item.type))) return this.stop(String(item.type));
      // Ara anlatım (commentary) cevaba katılmaz; JSON ayrıştırmasını bozardı.
      if (m.method === "item/completed" && item.type === "agentMessage" && item.phase !== "commentary") this.text += item.text ?? "";
    }
    if (m.method === "turn/completed" && this.turn) {
      const turn = this.turn;
      this.turn = undefined;
      if (m.params?.turn?.status === "completed") turn.resolve({ text: this.text, stopReason: "end_turn" });
      else turn.reject(codexError(m.params?.turn?.error));
    }
  }

  /** Araç girişimi: tür adı sınırlı karakterlerle taşınır, süreç hemen kesilir. */
  private stop(title: string) {
    this.fail(new AcpToolError(title.replace(/[^\w/.-]/g, "").slice(0, 80)));
    void this.close();
  }

  private fail(error: Error) {
    if (this.closed) return;
    this.closed = error;
    for (const p of this.pending.values()) p.reject(error);
    this.pending.clear();
    this.turn?.reject(error);
    this.turn = undefined;
  }

  /** Süreci sonlandırır, geçici klasörü siler (iki kez çağrılırsa ilkini bekler). */
  close(reason = new Error("closed")): Promise<void> {
    this.closing ??= (async () => {
      this.fail(reason);
      try {
        this.child.stdin.end?.();
        this.child.kill();
      } catch {
        // süreç zaten bitmiş
      }
      await rm(this.dir, { recursive: true, force: true }).catch(() => undefined);
    })();
    return this.closing;
  }
}
