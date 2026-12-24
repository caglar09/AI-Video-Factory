import { query, type ModelInfo } from "@anthropic-ai/claude-agent-sdk";
import { accessSync, constants, statSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { isClaudeModel } from "@ys/core";

export interface ClaudeModelEntry {
  id: string;
  name: string;
}

type SupportedModelsQuery = (params: { prompt: AsyncIterable<never>; options: Record<string, unknown> }) => {
  supportedModels(): Promise<ModelInfo[]>;
  close(): void;
};

const isExecutable = (path: string): boolean => {
  try {
    accessSync(path, constants.X_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
};

/**
 * Kullanıcının kurduğu Claude Code (`claude`): PATH'te, yoksa yerel kurulumun `~/.local/bin` klasöründe. Windows'ta
 * yalnız `.exe` alınır (SDK `.cmd` sarmalayıcısını açamaz). Bulunamazsa SDK'nın kendi içindeki sürüm kullanılır.
 */
export function findClaudeCli(env: Record<string, string | undefined> = process.env, platform: NodeJS.Platform = process.platform, exists: (path: string) => boolean = isExecutable): string | undefined {
  const name = platform === "win32" ? "claude.exe" : "claude";
  const dirs = [...(env.PATH ?? "").split(delimiter).filter(Boolean), join(env.HOME || homedir(), ".local", "bin")];
  return dirs.map((dir) => join(dir, name)).find(exists);
}

/** Kurulu `claude` yanıt vermezse SDK'nın kendi sürümüne geçmeden önce beklenen süre. */
const CLI_TIMEOUT_MS = 20_000;

/**
 * Claude Code'un (abonelik oturumuyla) sunduğu modelleri sorar. İstem gönderilmez, kota harcanmaz: akış girdisi hiç
 * mesaj vermez, yalnız `supportedModels()` okunur. Önce kullanıcının kurulu Claude Code'una sorulur, yeni modeller kod
 * değişmeden görünsün; o yoksa ya da liste veremezse SDK'nın içindeki sürüme sorulur. Takma adlar ("sonnet", "opus"…)
 * gerçek kimliğe (`resolvedModel`) çevrilir, claude-… biçiminde olmayanlar ve yinelenenler atlanır; `default` satırı
 * yalnız başka satırda olmayan bir model gösteriyorsa kalır.
 */
export async function discoverClaudeModels(queryFn: SupportedModelsQuery = query as unknown as SupportedModelsQuery, timeoutMs = 45_000, cli: string | undefined = findClaudeCli()): Promise<ClaudeModelEntry[]> {
  if (cli) {
    try {
      const models = await ask(queryFn, Math.min(timeoutMs, CLI_TIMEOUT_MS), cli);
      if (models.length > 0) return models;
    } catch {
      /* eski ya da bozuk kurulum: SDK'nın sürümü denenir */
    }
  }
  return ask(queryFn, timeoutMs);
}

async function ask(queryFn: SupportedModelsQuery, timeoutMs: number, cli?: string): Promise<ClaudeModelEntry[]> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeoutMs);
  // Hiç mesaj vermeyen, iptalde biten girdi akışı.
  const idle: AsyncIterable<never> = {
    [Symbol.asyncIterator]: () => ({
      next: () => new Promise<IteratorResult<never>>((resolve) => (abort.signal.aborted ? resolve({ done: true, value: undefined }) : abort.signal.addEventListener("abort", () => resolve({ done: true, value: undefined }), { once: true }))),
    }),
  };
  const q = queryFn({
    prompt: idle,
    options: { ...(cli ? { pathToClaudeCodeExecutable: cli } : {}), settingSources: [], strictMcpConfig: true, skills: [], persistSession: false, abortController: abort, env: { ...process.env, CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1", ENABLE_CLAUDEAI_MCP_SERVERS: "false" } },
  });
  try {
    const list = await Promise.race([
      q.supportedModels(),
      new Promise<never>((_, reject) => abort.signal.addEventListener("abort", () => reject(new Error(`timeout after ${timeoutMs / 1000} s`)), { once: true })),
    ]);
    const out = new Map<string, ClaudeModelEntry>();
    const rank = (m: ModelInfo) => Number(m.value === "default");
    for (const m of [...list].sort((a, b) => rank(a) - rank(b))) {
      const id = m.resolvedModel ?? m.value;
      if (isClaudeModel(id) && !out.has(id)) out.set(id, { id, name: m.value !== "default" && m.displayName && m.displayName !== id ? `${id} (${m.displayName})` : id });
    }
    return [...out.values()];
  } finally {
    clearTimeout(timer);
    abort.abort();
    try { q.close(); } catch { /* süreç zaten kapandı */ }
  }
}
