// skills/*/SKILL.md dosyalarını tek bir ALL-IN-ONE.md içinde toplar (tarayıcı ajanları için).
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..", "skills");
const order = ["ai-video-factory", "avf-browser-operator", "avf-video-from-topic", "avf-video-review-and-fix", "avf-footage-youtube-film", "avf-media-studio-tools", "avf-settings-and-models", "avf-cli-and-mcp", "avf-troubleshooting"];
const dirs = readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
const names = [...order.filter((n) => dirs.includes(n)), ...dirs.filter((n) => !order.includes(n)).sort()];
const parts = names.map((n) => readFileSync(join(root, n, "SKILL.md"), "utf8").replace(/^---\n[\s\S]*?\n---\n/, (fm) => `<!-- skill: ${n} · ${/description: (.*)/.exec(fm)?.[1] ?? ""} -->\n`));
writeFileSync(join(root, "ALL-IN-ONE.md"), `# AI Video Factory: all skills in one file\n\nRules for the agent: read \`ai-video-factory\` first; never approve a gate, delete anything or start paid work without the user's word; state the cost estimate first.\n\n${parts.join("\n\n---\n\n")}\n`);
console.log(`ALL-IN-ONE.md: ${names.length} skills`);
