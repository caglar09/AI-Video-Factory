import { query, type ModelInfo } from "@anthropic-ai/claude-agent-sdk";
import { isClaudeModel } from "@ys/core";

export interface ClaudeModelEntry {
  id: string;
  name: string;
}

type SupportedModelsQuery = (params: { prompt: AsyncIterable<never>; options: Record<string, unknown> }) => {
  supportedModels(): Promise<ModelInfo[]>;
  close(): void;
};

/**
 * Claude Code'un (abonelik oturumuyla) sunduğu modelleri sorar. İstem gönderilmez, kota harcanmaz: akış girdisi hiç
 * mesaj vermez, yalnız `supportedModels()` okunur. Takma adlar ("sonnet", "opus"…) gerçek kimliğe (`resolvedModel`)
 * çevrilir, `default` satırı ve claude-… biçiminde olmayanlar atlanır.
 */
export async function discoverClaudeModels(queryFn: SupportedModelsQuery = query as unknown as SupportedModelsQuery, timeoutMs = 45_000): Promise<ClaudeModelEntry[]> {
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
    options: { settingSources: [], strictMcpConfig: true, skills: [], persistSession: false, abortController: abort, env: { ...process.env, CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1", ENABLE_CLAUDEAI_MCP_SERVERS: "false" } },
  });
  try {
    const list = await Promise.race([
      q.supportedModels(),
      new Promise<never>((_, reject) => abort.signal.addEventListener("abort", () => reject(new Error(`timeout after ${timeoutMs / 1000} s`)), { once: true })),
    ]);
    const out = new Map<string, ClaudeModelEntry>();
    for (const m of list) {
      const id = m.resolvedModel ?? m.value;
      if (isClaudeModel(id) && !out.has(id)) out.set(id, { id, name: m.displayName && m.displayName !== id ? `${id} (${m.displayName})` : id });
    }
    return [...out.values()];
  } finally {
    clearTimeout(timer);
    abort.abort();
    try { q.close(); } catch { /* süreç zaten kapandı */ }
  }
}
