// skills/*/SKILL.md klasörlerini bir ajanın skill dizinine kopyalar (varsayılan ~/.claude/skills).
// Kullanım: node scripts/install-skills.mjs [--dir <hedef>] [--project] [--dry-run]
import { cpSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: { dir: { type: "string" }, project: { type: "boolean" }, "dry-run": { type: "boolean" } } });
const source = join(import.meta.dirname, "..", "skills");
const target = resolve(values.dir ?? (values.project ? join(process.cwd(), ".claude", "skills") : join(homedir(), ".claude", "skills")));
const names = readdirSync(source, { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(join(source, d.name, "SKILL.md"))).map((d) => d.name);
for (const name of names) {
  if (!values["dry-run"]) {
    mkdirSync(target, { recursive: true });
    cpSync(join(source, name), join(target, name), { recursive: true });
  }
  console.log(`${values["dry-run"] ? "would install" : "installed"} ${name} -> ${join(target, name)}`);
}
