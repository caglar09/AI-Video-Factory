/**
 * MCP sunucusunu yapay zekâ programlarına ekleme komutlarının tek kaynağı (plan §6.21, F26M). README, skill metni ve
 * Stüdyo → Ayarlar → MCP aynı metni gösterir (testler denetler). Node modülü içe aktarmaz: istemci bileşeni de kullanır.
 */

/** Claude Code, Cursor ve öteki programlardaki kayıt adı. */
export const MCP_SERVER_NAME = "ai-video-factory";
/** Codex'in TOML anahtarı. */
export const MCP_CODEX_NAME = "ai_video_factory";
export const MCP_CLIENTS = ["claude", "codex", "cursor", "other"] as const;
export type McpSetupClient = (typeof MCP_CLIENTS)[number];

/** Komutların kurulduğu bilgisayar: depo klasörü ve Windows olup olmadığı. */
export interface McpInstall {
  root: string;
  windows: boolean;
}

/** Kopyalanan komuta yazılan sınırlar. Stüdyo bunları saklamaz; sunucu yalnız kendini başlatan ortamdan okur. */
export interface McpPermissions {
  budgetUsd?: string;
  /** Her satır bir klasör. */
  dirs?: string;
  locale?: "en" | "tr";
}

export function mcpEnv(permissions: McpPermissions, windows: boolean): Record<string, string> {
  const env: Record<string, string> = {};
  const budget = Number(permissions.budgetUsd?.trim().replace(",", "."));
  if (Number.isFinite(budget) && budget > 0) env.YS_MCP_MAX_BUDGET_USD = String(budget);
  const dirs = (permissions.dirs ?? "").split(/\r?\n/).map((dir) => dir.trim()).filter(Boolean);
  if (dirs.length) env.YS_MCP_ALLOWED_DIRS = dirs.join(windows ? ";" : ":");
  if (permissions.locale === "tr") env.YS_MCP_LOCALE = "tr";
  return env;
}

/**
 * Tek bir komut satırı sözcüğü. macOS/Linux'ta tek tırnak; Windows'ta hem cmd hem PowerShell'in tanıdığı çift tırnak
 * (`$` ya da ters tırnak geçen yolda PowerShell açmasın diye tek tırnak).
 */
export function shellQuote(value: string, windows: boolean): string {
  // Virgül PowerShell'de dizi ayırıcısıdır, Windows kümesine alınmaz.
  if ((windows ? /^[\w@+=:.\\/-]+$/ : /^[\w@%+=:,./-]+$/).test(value)) return value;
  if (!windows) return `'${value.replaceAll("'", "'\\''")}'`;
  if (/[$`]/.test(value)) return `'${value.replaceAll("'", "''")}'`;
  // Kapanış tırnağından önceki ters eğik çizgi tırnağı kaçırmasın diye ikilenir.
  return `"${value.replaceAll('"', "").replace(/\\+$/, "$&$&")}"`;
}

/** Sunucuyu başlatan komut. Windows'ta pnpm `.cmd` olduğu için `cmd /c` ile açılır. */
export function mcpLaunch({ root, windows }: McpInstall): string[] {
  const pnpm = ["pnpm", "--silent", "--dir", root, "mcp"];
  return windows ? ["cmd", "/c", ...pnpm] : pnpm;
}

const quoted = (words: readonly string[], windows: boolean) => words.map((word) => shellQuote(word, windows)).join(" ");

/** Seçilen programa ekleme: Claude Code ve Codex için terminal komutu, ötekiler için ayar dosyasına yazılacak JSON. */
export function mcpSetup(client: McpSetupClient, install: McpInstall, env: Record<string, string> = {}): string {
  const { windows } = install;
  const pairs = Object.entries(env).map(([key, value]) => shellQuote(`${key}=${value}`, windows));
  const launch = mcpLaunch(install);
  // Claude'un `-e` seçeneği birden çok değer alır: addan sonra, `--`den önce durmalı. `--scope user` olmadan kayıt
  // yalnız komutun çalıştırıldığı klasörde geçerli olurdu.
  if (client === "claude") return ["claude mcp add --scope user", MCP_SERVER_NAME, ...pairs.map((pair) => `-e ${pair}`), "--", quoted(launch, windows)].join(" ");
  if (client === "codex") return ["codex mcp add", MCP_CODEX_NAME, ...pairs.map((pair) => `--env ${pair}`), "--", quoted(launch, windows)].join(" ");
  const [command, ...args] = launch;
  const server = { command: command!, args, ...(Object.keys(env).length ? { env } : {}) };
  return JSON.stringify(client === "cursor" ? { mcpServers: { [MCP_SERVER_NAME]: server } } : server, null, 2);
}

/** `codex mcp add` yerine `~/.codex/config.toml` dosyasına elle yazılacak bölüm (README). */
export function mcpCodexToml(install: McpInstall): string {
  const [command, ...args] = mcpLaunch(install);
  return [`[mcp_servers.${MCP_CODEX_NAME}]`, `command = ${JSON.stringify(command)}`, `args = [${args.map((arg) => JSON.stringify(arg)).join(", ")}]`].join("\n");
}

/** Adresle bağlanmak için sunucuyu HTTP ile açan komut. Anahtar yer tutucudur: Stüdyo anahtar üretmez, sormaz. */
export function mcpHttpCommand({ root, windows }: McpInstall, placeholder: string, env: Record<string, string> = {}): string {
  const start = `pnpm --silent --dir ${shellQuote(root, windows)} mcp --http`;
  // PowerShell: ortam değişkenleri ayrı satırlarda verilir; tek tırnak içi olduğu gibi kalır.
  if (windows) return [...Object.entries(env).map(([key, value]) => `$env:${key}='${value.replaceAll("'", "''")}'`), `$env:YS_MCP_HTTP_TOKEN="${placeholder}"`, start].join("\n");
  return [...Object.entries(env).map(([key, value]) => `${key}=${shellQuote(value, false)}`), `YS_MCP_HTTP_TOKEN="${placeholder}"`, start].join(" ");
}

/** Skill'leri kuran ya da yenileyen komut. */
export function avfSkillsInstallCommand({ root, windows }: McpInstall, agents: readonly string[]): string {
  return `pnpm --dir ${shellQuote(root, windows)} ys skills avf install --agent ${agents.join(",")}`;
}
