import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { STAGES } from "../packages/pipeline/src/state.ts";
import { WORK_KINDS_REGISTRY } from "../packages/core/src/work-kinds.ts";

const root = join(import.meta.dirname, "..");
const skills = join(root, "skills");
const read = (p: string) => readFileSync(join(root, p), "utf8");
const dirs = readdirSync(skills, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
const all = dirs.map((d) => read(`skills/${d}/SKILL.md`)).join("\n");

describe("skills/ güncel kalır", () => {
  it("her skill adı klasörüyle ve bir açıklamayla başlar", () => {
    for (const d of dirs) expect(read(`skills/${d}/SKILL.md`)).toMatch(new RegExp(`^---\\nname: ${d}\\ndescription: .{40,}\\n---\\n`));
  });

  it("MCP araçlarının hepsi avf-cli-and-mcp içinde geçer", () => {
    const names = ["server.ts", "tools-phase3.ts", "tools-phase4.ts"].flatMap((f) => [...read(`apps/mcp/src/${f}`).matchAll(/registerTool\(\s*"([a-z_]+)"/g)].map((m) => m[1]!));
    expect(names.length).toBeGreaterThan(30);
    const doc = read("skills/avf-cli-and-mcp/SKILL.md");
    for (const n of names) expect(doc, n).toContain(n);
  });

  it("video aşamaları ve iş türleri anlatılır", () => {
    const doc = read("skills/avf-video-from-topic/SKILL.md");
    for (const s of STAGES) expect(doc, s).toContain(`**${s}**`.replace(/^\*\*/, "").replace(/\*\*$/, ""));
    for (const k of WORK_KINDS_REGISTRY) expect(all, k.id).toContain(k.id === "video" ? "Video" : k.id);
  });

  it("CLI komutları yardım metninde de skillde de bulunur", () => {
    const help = read("apps/cli/src/index.ts");
    const doc = read("skills/avf-cli-and-mcp/SKILL.md");
    for (const c of ["providers", "doctor", "plan", "photo", "character", "model3d", "game-asset", "bank", "library", "lessons", "render-demo"]) {
      expect(help, c).toContain(`  ${c}`);
      expect(doc, c).toContain(`pnpm ys ${c}`);
    }
  });

  it("ALL-IN-ONE.md güncel: skills:build çalıştırılınca değişmez", () => {
    const before = read("skills/ALL-IN-ONE.md");
    execFileSync(process.execPath, [join(root, "scripts", "build-skills-bundle.mjs")]);
    expect(read("skills/ALL-IN-ONE.md")).toBe(before);
  });
});
