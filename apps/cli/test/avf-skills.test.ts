import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { avfSkillsCommand } from "../src/avf-skills.ts";

function setup() {
  const root = mkdtempSync(join(tmpdir(), "ys-avf-skills-"));
  const source = join(root, "skills");
  for (const n of ["a-skill", "b-skill"]) {
    mkdirSync(join(source, n), { recursive: true });
    writeFileSync(join(source, n, "SKILL.md"), `---\nname: ${n}\n---\n`);
  }
  writeFileSync(join(source, "README.md"), "x");
  mkdirSync(join(source, "empty"), { recursive: true });
  const lines: string[] = [];
  const home = join(root, "home");
  const cwd = join(root, "proj");
  return { root, source, home, cwd, lines, deps: { source, home, cwd, print: (l: string) => void lines.push(l) } };
}

describe("avfSkillsCommand", () => {
  it("list her hedefin durumunu yazar", async () => {
    const s = setup();
    expect(await avfSkillsCommand(undefined, {}, s.deps)).toBe(0);
    expect(s.lines.filter((l) => l.includes("kurulu değil")).length).toBe(4);
    mkdirSync(join(s.home, ".claude", "skills", "a-skill"), { recursive: true });
    writeFileSync(join(s.home, ".claude", "skills", "a-skill", "SKILL.md"), "x");
    s.lines.length = 0;
    await avfSkillsCommand("list", { agent: "claude" }, s.deps);
    expect(s.lines.join("\n")).toContain("eksik (1/2)");
  });

  it("seçilen ajanlara kurar, ortak klasörü bir kez kopyalar ve ready gösterir", async () => {
    const s = setup();
    expect(await avfSkillsCommand("install", { agent: "claude, opencode" }, s.deps)).toBe(0);
    expect(existsSync(join(s.home, ".claude", "skills", "b-skill", "SKILL.md"))).toBe(true);
    expect(existsSync(join(s.home, ".config", "opencode", "skills", "a-skill", "SKILL.md"))).toBe(true);
    expect(existsSync(join(s.home, ".agents"))).toBe(false);
    expect(await avfSkillsCommand("install", { agent: "all", project: true }, s.deps)).toBe(0);
    expect(existsSync(join(s.cwd, ".agents", "skills", "a-skill", "SKILL.md"))).toBe(true);
    expect(existsSync(join(s.cwd, ".opencode", "skills", "a-skill", "SKILL.md"))).toBe(true);
    expect(s.lines.filter((l) => l.includes("codex:") || l.includes("antigravity:")).length).toBe(2);
    s.lines.length = 0;
    await avfSkillsCommand("list", { agent: "claude" }, s.deps);
    expect(s.lines.join("\n")).toContain("kurulu]");
  });

  it("--dir tek klasöre kurar; ajan seçilmeden install hata verir", async () => {
    const s = setup();
    expect(await avfSkillsCommand("install", {}, s.deps)).toBe(1);
    expect(s.lines.join("\n")).toContain("--agent claude,codex");
    expect(await avfSkillsCommand("install", { dir: join(s.root, "custom") }, s.deps)).toBe(0);
    expect(existsSync(join(s.root, "custom", "a-skill", "SKILL.md"))).toBe(true);
  });

  it("bilinmeyen alt komut, ajan ve eksik kaynak 1 döndürür", async () => {
    const s = setup();
    expect(await avfSkillsCommand("sil", {}, s.deps)).toBe(1);
    expect(await avfSkillsCommand("install", { agent: "claude,vim" }, s.deps)).toBe(1);
    expect(s.lines.join("\n")).toContain("Bilinmeyen ajan: vim");
    expect(await avfSkillsCommand("list", {}, { ...s.deps, source: join(s.root, "yok") })).toBe(1);
    expect(await avfSkillsCommand("list", {}, { ...s.deps, source: s.deps.source, cwd: undefined })).toBe(0);
  });

  it("kaynak ve ev dizini verilmezse çalışma dizini ile gerçek ev dizinini kullanır", async () => {
    const lines: string[] = [];
    const code = await avfSkillsCommand("list", {}, { print: (l) => void lines.push(l) });
    expect([0, 1]).toContain(code);
    expect(await avfSkillsCommand("list", { project: true }, { source: setup().source, print: (l) => void lines.push(l) })).toBe(0);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    expect(await avfSkillsCommand("sil", {})).toBe(1);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});
