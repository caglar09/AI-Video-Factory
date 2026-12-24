import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readRuntimeEnv } from "@ys/core";
import { AcpRpcError, AcpToolError, type AcpBlock, type AcpChild, type AcpSpawn } from "./acp.ts";

/** Yalnız oturum açmaya gereken ortam aktarılır; proje veya kullanıcının diğer anahtarları aktarılmaz. */
const spawnCodex: AcpSpawn = (_command, _args, cwd) => {
  const env: Record<string, string> = {};
  for (const key of ["PATH", "HOME", "CODEX_HOME", "SystemRoot", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "TEMP", "TMP", "TMPDIR", "LANG", "LC_ALL", "LC_CTYPE"]) {
    const value = readRuntimeEnv(key);
    if (value !== undefined) env[key] = value;
  }
  return spawn("codex", ["app-server", "--listen", "stdio://", "--disable", "hooks", "--disable", "plugins", "--disable", "apps"], { cwd, env: env as NodeJS.ProcessEnv, stdio: "pipe", windowsHide: true });
};

const disabled = ["apps", "code_mode", "code_mode_only", "context_management", "deferred_executor", "enable_fanout", "goals", "hooks", "image_generation", "memories", "multi_agent", "multi_agent_v2", "plugins", "request_permissions_tool", "shell_snapshot", "shell_tool", "standalone_web_search", "token_budget", "tool_suggest", "unified_exec", "view_image"];

/** Codex'in ortam ve araç içermeyen geçici uygulama sunucusu oturumu. */
export class CodexSession {
  private next = 0;
  private buffer = "";
  private closed?: Error;
  private pending = new Map<number, { resolve: (x: unknown) => void; reject: (e: Error) => void }>();
  private turn?: { resolve: (x: { text: string; stopReason: string }) => void; reject: (e: Error) => void };
  private text = "";
  private thread = "";
  private constructor(private child: AcpChild, private dir: string, private effort?: string) {
    child.stdout.on("data", (data) => this.feed(String(data)));
    child.stderr.on("data", () => {});
    child.on("exit", (code) => this.fail(new Error(`Codex exited with status ${code}`)));
    child.on("error", (error) => this.fail(error));
  }

  static async open(model: string, effort?: string, spawnFn: AcpSpawn = spawnCodex, signal?: AbortSignal): Promise<CodexSession> {
    const dir = await mkdtemp(join(tmpdir(), "ys-codex-agent-"));
    let session: CodexSession | undefined;
    try {
      session = new CodexSession(spawnFn("codex", ["app-server"], dir), dir, effort);
      const opened = session;
      signal?.addEventListener("abort", () => void opened.close(new Error("aborted")), { once: true });
      if (signal?.aborted) throw new Error("aborted");
      await session.call("initialize", { clientInfo: { name: "ai-video-factory", version: "1" }, capabilities: { experimentalApi: true } });
      session.write({ method: "initialized" });
      const read = await session.call("config/read", { includeLayers: false }) as { config?: { mcp_servers?: Record<string, unknown> } };
      if (!read.config || !read.config.mcp_servers || typeof read.config.mcp_servers !== "object" || Array.isArray(read.config.mcp_servers)) throw new Error("Codex configuration unavailable");
      const mcp = Object.fromEntries(Object.keys(read.config.mcp_servers ?? {}).map((name) => [name, { enabled: false }]));
      const config: Record<string, unknown> = Object.fromEntries(disabled.map((key) => [`features.${key}`, false]));
      Object.assign(config, { mcp_servers: mcp, "cloud.skills.enabled": false, "skills.include_instructions": false, "tools.experimental_request_user_input.enabled": false, "tools.history": false, "tools.notes.enabled": false, "tools.notes.recent": "none", "tools.update_plan.enabled": false, web_search: "disabled", project_doc_max_bytes: 0 });
      const started = await session.call("thread/start", { model, cwd: dir, approvalPolicy: "never", sandbox: "read-only", ephemeral: true, environments: [], dynamicTools: [], selectedCapabilityRoots: [], baseInstructions: "Respond only to the supplied task without using tools.", config }) as { thread?: { id?: string } };
      if (!started.thread?.id) throw new Error("Codex session missing thread");
      session.thread = started.thread.id;
      return session;
    } catch (error) {
      if (session) await session.close();
      else await rm(dir, { recursive: true, force: true });
      throw error;
    }
  }

  async prompt(blocks: AcpBlock[]): Promise<{ text: string; stopReason: string }> {
    this.text = "";
    const done = new Promise<{ text: string; stopReason: string }>((resolve, reject) => { this.turn = { resolve, reject }; });
    const input = blocks.map((block) => block.type === "text" ? { type: "text", text: block.text } : { type: "image", url: `data:${block.mimeType};base64,${block.data}` });
    try { await this.call("turn/start", { threadId: this.thread, input, ...(this.effort ? { effort: this.effort } : {}) }); }
    catch (error) { this.turn = undefined; void done.catch(() => {}); throw error; }
    return done;
  }

  private write(value: object) { this.child.stdin.write(`${JSON.stringify(value)}\n`); }
  private call(method: string, params: object): Promise<unknown> {
    if (this.closed) return Promise.reject(this.closed);
    const id = ++this.next;
    return new Promise((resolve, reject) => { this.pending.set(id, { resolve, reject }); this.write({ id, method, params }); });
  }
  private feed(chunk: string) {
    this.buffer += chunk;
    let pos: number;
    while ((pos = this.buffer.indexOf("\n")) >= 0) {
      const line = this.buffer.slice(0, pos); this.buffer = this.buffer.slice(pos + 1);
      let m: { id?: number | string; method?: string; params?: { item?: { type?: string; text?: string }; turn?: { status?: string; error?: { message?: string } } }; result?: unknown; error?: { code?: number; message?: string } };
      try { m = JSON.parse(line); } catch { continue; }
      if (m.method && m.id !== undefined) { this.write({ id: m.id, error: { code: -32601, message: "not supported" } }); continue; }
      if (typeof m.id === "number" && this.pending.has(m.id)) {
        const pending = this.pending.get(m.id)!; this.pending.delete(m.id);
        if (m.error) pending.reject(new AcpRpcError("codex", m.error.code ?? 0, m.error.message ?? "error")); else pending.resolve(m.result);
      }
      const type = m.params?.item?.type;
      if (m.method?.startsWith("item/") && type && ["commandExecution", "fileChange", "mcpToolCall", "dynamicToolCall", "webSearch"].includes(type)) { this.fail(new AcpToolError(type)); this.child.kill(); }
      if (m.method === "item/completed" && type === "agentMessage") this.text += m.params?.item?.text ?? "";
      if (m.method === "turn/completed" && this.turn) {
        const turn = this.turn; this.turn = undefined;
        if (m.params?.turn?.status === "completed") turn.resolve({ text: this.text, stopReason: "end_turn" });
        else {
          const message = m.params?.turn?.error?.message ?? "";
          turn.reject(new AcpRpcError("turn", -32603, /model_not_found|not supported when using/i.test(message) ? "model_not_found" : "Codex request failed"));
        }
      }
    }
  }
  private fail(error: Error) {
    if (this.closed) return;
    this.closed = error;
    for (const p of this.pending.values()) p.reject(error);
    this.pending.clear(); this.turn?.reject(error); this.turn = undefined;
  }
  async close(reason = new Error("closed")) {
    this.fail(reason);
    try { this.child.kill(); } catch { /* süreç zaten kapandı */ }
    await rm(this.dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
