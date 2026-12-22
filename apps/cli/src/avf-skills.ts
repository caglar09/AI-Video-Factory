import { cpSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { msg, trText } from "@ys/core";

/** Ajanların skill dizinleri (kullanıcı düzeyi ve proje düzeyi); yollar her ajanın güncel belgesinden. */
export const SKILL_AGENTS = {
  claude: { user: [".claude", "skills"], project: [".claude", "skills"] },
  codex: { user: [".agents", "skills"], project: [".agents", "skills"] },
  opencode: { user: [".config", "opencode", "skills"], project: [".opencode", "skills"] },
  antigravity: { user: [".gemini", "config", "skills"], project: [".agents", "skills"] },
} as const;
export type SkillAgent = keyof typeof SKILL_AGENTS;
const AGENT_IDS = Object.keys(SKILL_AGENTS) as SkillAgent[];

export interface AvfSkillsOptions {
  agent?: string;
  project?: boolean;
  dir?: string;
}
export interface AvfSkillsDeps {
  /** Skill kaynak klasörü (varsayılan: çalışma dizinindeki skills/). */
  source?: string;
  home?: string;
  cwd?: string;
  print?: (line: string) => void;
}

/** `--agent claude,codex` ya da `all` → ajan listesi; bilinmeyen ad varsa onu döndürür. */
function parseAgents(raw: string | undefined): { agents: SkillAgent[] } | { unknown: string } {
  if (!raw) return { agents: [] };
  const names = raw.split(",").map((a) => a.trim().toLowerCase()).filter(Boolean);
  if (names.includes("all")) return { agents: AGENT_IDS };
  const unknown = names.find((n) => !AGENT_IDS.includes(n as SkillAgent));
  return unknown ? { unknown } : { agents: AGENT_IDS.filter((a) => names.includes(a)) };
}

/** `skills avf [list]`: hedefleri ve kurulu durumu yazar; `skills avf install --agent …`: skills/ klasörünü kopyalar. */
export async function avfSkillsCommand(sub: string | undefined, opts: AvfSkillsOptions, deps: AvfSkillsDeps = {}): Promise<number> {
  const print = deps.print ?? ((line: string) => console.log(line));
  const source = deps.source ?? join(deps.cwd ?? process.cwd(), "skills");
  const home = deps.home ?? homedir();
  const base = opts.project ? (deps.cwd ?? process.cwd()) : home;
  if (sub !== undefined && sub !== "list" && sub !== "install") {
    print(trText(msg("devtools.unknown", { id: sub, ids: "list, install" })));
    return 1;
  }
  const names = existsSync(source) ? readdirSync(source, { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(join(source, d.name, "SKILL.md"))).map((d) => d.name) : [];
  if (names.length === 0) {
    print(trText(msg("avfSkills.noSource", { path: source })));
    return 1;
  }
  const parsed = parseAgents(opts.agent);
  if ("unknown" in parsed) {
    print(trText(msg("avfSkills.unknownAgent", { id: parsed.unknown, ids: `${AGENT_IDS.join(", ")}, all` })));
    return 1;
  }
  // Hedef: --dir tek klasör; yoksa seçilen (ya da listede tüm) ajanların dizini. Aynı klasörü paylaşan ajanlar bir kez kurulur.
  const targets = opts.dir
    ? [{ label: "dir", path: resolve(opts.dir) }]
    : (parsed.agents.length ? parsed.agents : AGENT_IDS).map((a) => ({ label: a, path: join(base, ...SKILL_AGENTS[a][opts.project ? "project" : "user"]) }));
  print(trText(msg("avfSkills.heading")));
  if (sub !== "install") {
    for (const t of targets) {
      const have = names.filter((n) => existsSync(join(t.path, n, "SKILL.md"))).length;
      print(trText(msg("avfSkills.status", { agent: t.label, target: t.path, state: have === 0 ? trText(msg("devtools.missing")) : have === names.length ? trText(msg("devtools.ready")) : trText(msg("devtools.partial", { installed: have, total: names.length })) })));
    }
    return 0;
  }
  if (!opts.dir && parsed.agents.length === 0) {
    print(trText(msg("avfSkills.noAgent")));
    return 1;
  }
  const done = new Set<string>();
  for (const t of targets) {
    if (!done.has(t.path)) {
      mkdirSync(t.path, { recursive: true });
      for (const n of names) cpSync(join(source, n), join(t.path, n), { recursive: true });
      done.add(t.path);
    }
    print(trText(msg("avfSkills.installed", { agent: t.label, count: names.length, target: t.path })));
  }
  print(trText(msg("avfSkills.restart")));
  return 0;
}
