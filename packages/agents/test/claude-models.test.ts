import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { discoverClaudeModels, findClaudeCli } from "../src/claude-models.ts";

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
    expect(await discoverClaudeModels(q.fn, 45_000, "")).toEqual([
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
    expect(await discoverClaudeModels(fn, 45_000, "")).toEqual([]);
    expect(await pending).toEqual({ done: true, value: undefined });
  });

  it("zaman aşımında hata verir; close hatası yutulur", async () => {
    const q = fakeQuery([], { hang: true, closeThrows: true });
    await expect(discoverClaudeModels(q.fn, 5, "")).rejects.toThrow("timeout");
    expect(q.close).toHaveBeenCalled();
  });
});

const opus = { value: "opus", resolvedModel: "claude-opus-5-6", displayName: "Opus 5.6", description: "" };

describe("kurulu Claude Code'a sormak", () => {
  const byPath = (answers: { cli: () => Promise<unknown>; bundled?: () => Promise<unknown> }) => {
    const paths: (string | undefined)[] = [];
    const fn = ((p: { options: { pathToClaudeCodeExecutable?: string } }) => {
      const path = p.options.pathToClaudeCodeExecutable;
      paths.push(path);
      return { supportedModels: path ? answers.cli : (answers.bundled ?? answers.cli), close: () => undefined };
    }) as never;
    return { fn, paths };
  };

  it("listeyi kurulu claude verir; SDK'nın sürümüne sorulmaz", async () => {
    const q = byPath({ cli: async () => [opus] });
    expect(await discoverClaudeModels(q.fn, 45_000, "/bin/claude")).toEqual([{ id: "claude-opus-5-6", name: "claude-opus-5-6 (Opus 5.6)" }]);
    expect(q.paths).toEqual(["/bin/claude"]);
  });

  it.each([
    ["hata verirse", () => Promise.reject(new Error("not logged in"))],
    ["boş liste verirse", () => Promise.resolve([])],
    ["yanıt vermezse", () => new Promise(() => {})],
  ])("kurulu claude %s SDK'nın sürümüne geçer", async (_label, cli) => {
    const q = byPath({ cli: cli as () => Promise<unknown>, bundled: async () => [opus] });
    expect(await discoverClaudeModels(q.fn, 5, "/bin/claude")).toHaveLength(1);
    expect(q.paths).toEqual(["/bin/claude", undefined]);
  });

  it("default satırı öne geçmez ve adını vermez; tek başına gösterdiği modeli ekler", async () => {
    const def = { value: "default", resolvedModel: "claude-opus-5-6", displayName: "Default (recommended)", description: "" };
    expect(await discoverClaudeModels(byPath({ cli: async () => [def, opus] }).fn, 45_000, "")).toEqual([{ id: "claude-opus-5-6", name: "claude-opus-5-6 (Opus 5.6)" }]);
    expect(await discoverClaudeModels(byPath({ cli: async () => [def] }).fn, 45_000, "")).toEqual([{ id: "claude-opus-5-6", name: "claude-opus-5-6" }]);
  });
});

describe("kurulu claude'u bulmak", () => {
  const root = mkdtempSync(join(tmpdir(), "ys-claude-cli-"));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const file = (dir: string, name: string, mode = 0o755) => {
    mkdirSync(join(root, dir), { recursive: true });
    const path = join(root, dir, name);
    writeFileSync(path, "");
    chmodSync(path, mode);
    return path;
  };

  it("PATH sırasını izler, sonra ~/.local/bin'e bakar", () => {
    const first = file("a", "claude");
    const local = file("home/.local/bin", "claude");
    const home = join(root, "home");
    expect(findClaudeCli({ PATH: [join(root, "yok"), join(root, "a")].join(delimiter), HOME: home }, "linux")).toBe(first);
    expect(findClaudeCli({ HOME: home }, "linux")).toBe(local);
  });

  it("klasörü almaz; Windows'ta yalnız claude.exe arar", () => {
    mkdirSync(join(root, "dir", "claude"), { recursive: true });
    expect(findClaudeCli({ PATH: join(root, "dir"), HOME: root }, "linux")).toBeUndefined();
    const exe = file("win", "claude.exe");
    expect(findClaudeCli({ PATH: join(root, "win"), HOME: root }, "win32")).toBe(exe);
    expect(findClaudeCli({ PATH: join(root, "a"), HOME: root }, "win32")).toBeUndefined();
  });

  it("ortam verilmezse sürecin ortamını kullanır", () => {
    expect(() => findClaudeCli()).not.toThrow();
    expect(findClaudeCli({}, "linux", () => false)).toBeUndefined();
  });
});
