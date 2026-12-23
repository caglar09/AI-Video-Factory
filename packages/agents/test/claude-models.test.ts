import { describe, expect, it, vi } from "vitest";
import { discoverClaudeModels } from "../src/claude-models.ts";

const fakeQuery = (list: unknown, opts: { hang?: boolean; closeThrows?: boolean } = {}) => {
  const close = vi.fn(() => { if (opts.closeThrows) throw new Error("gone"); });
  let seen: { prompt: AsyncIterable<never>; options: Record<string, unknown> } | undefined;
  const fn = ((p: { prompt: AsyncIterable<never>; options: Record<string, unknown> }) => {
    seen = p;
    return { supportedModels: () => (opts.hang ? new Promise(() => {}) : Promise.resolve(list)), close };
  }) as never;
  return { fn, close, seen: () => seen };
};

describe("Claude modellerini canlı çekme", () => {
  it("takma adları gerçek kimliğe çevirir, claude-… dışını ve yinelenenleri atar, istem göndermez", async () => {
    const q = fakeQuery([
      { value: "default", displayName: "Default", description: "" },
      { value: "opus", resolvedModel: "claude-opus-5-6", displayName: "Opus 5.6", description: "" },
      { value: "claude-sonnet-5-6", displayName: "claude-sonnet-5-6", description: "" },
      { value: "sonnet", resolvedModel: "claude-sonnet-5-6", displayName: "Sonnet", description: "" },
    ]);
    expect(await discoverClaudeModels(q.fn)).toEqual([
      { id: "claude-opus-5-6", name: "claude-opus-5-6 (Opus 5.6)" },
      { id: "claude-sonnet-5-6", name: "claude-sonnet-5-6" },
    ]);
    expect(q.close).toHaveBeenCalled();
    expect(q.seen()!.options).toMatchObject({ settingSources: [], persistSession: false });
    // Girdi akışı iptalle biter (hiç mesaj vermez).
    const it = q.seen()!.prompt[Symbol.asyncIterator]();
    expect(await it.next()).toEqual({ done: true, value: undefined });
  });

  it("girdi akışı iptal edilene dek bekler, iptalle biter", async () => {
    let pending: Promise<IteratorResult<never>> | undefined;
    let settled = false;
    const fn = ((p: { prompt: AsyncIterable<never> }) => ({
      supportedModels: async () => {
        pending = p.prompt[Symbol.asyncIterator]().next();
        void pending.then(() => { settled = true; });
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(settled).toBe(false);
        return [];
      },
      close: () => undefined,
    })) as never;
    expect(await discoverClaudeModels(fn)).toEqual([]);
    expect(await pending).toEqual({ done: true, value: undefined });
  });

  it("zaman aşımında hata verir; close hatası yutulur", async () => {
    const q = fakeQuery([], { hang: true, closeThrows: true });
    await expect(discoverClaudeModels(q.fn, 5)).rejects.toThrow("timeout");
    expect(q.close).toHaveBeenCalled();
  });
});
