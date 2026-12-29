import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { msg, redactSecrets, validateServiceUrl, type Msg } from "@ys/core";
import { omniRouteRoot } from "./providers/omniroute.ts";
import { voyslityVoicesUrl } from "./providers/voyslity.ts";

export const PROBE_TARGETS = [
  "codex",
  "say",
  "whisper",
  "comfyui",
  "omniroute",
  "elevenlabs",
  "voyslity",
  "gemini",
  "fal",
  "anthropic",
  "browser",
  "manim",
  "latex",
  "ytdlp",
] as const;
export type ProbeTarget = (typeof PROBE_TARGETS)[number];

export interface ProbeResult {
  target: ProbeTarget;
  ok: boolean;
  status: "ok" | "warn" | "fail";
  message: Msg;
}

export interface ProbeDeps {
  fetchFn?: typeof fetch;
  runTool?: (cmd: string, args: string[]) => Promise<string | undefined>;
  statFn?: (path: string) => Promise<{ isFile(): boolean }>;
  accessFn?: (path: string) => Promise<void>;
  platform?: NodeJS.Platform;
  rootDir?: string;
}

async function defaultRunTool(command: string, args: string[]): Promise<string | undefined> {
  try {
    const { stdout, stderr } = await promisify(execFile)(command, args, {
      timeout: 5_000,
      maxBuffer: 1024 * 1024,
      windowsHide: true,
      shell: false,
    });
    return stdout + stderr;
  } catch {
    return undefined;
  }
}

const defaultAccess = (path: string) => access(path, constants.R_OK | constants.X_OK);

function versionOf(output: string): string {
  return output.match(/\d+\.\d+(?:\.\d+)?/)?.[0] ?? "?";
}

function fail(target: ProbeTarget, message: Msg): ProbeResult {
  return { target, ok: false, status: "fail", message };
}

function ok(target: ProbeTarget, message: Msg): ProbeResult {
  return { target, ok: true, status: "ok", message };
}

async function probeHttp(
  target: ProbeTarget,
  url: string,
  headers: Record<string, string>,
  fetchFn: typeof fetch,
  onOk: (res: Response, body: unknown) => ProbeResult,
): Promise<ProbeResult> {
  try {
    const res = await fetchFn(url, { headers, signal: AbortSignal.timeout(4_000), redirect: "error" });
    if (!res.ok) {
      await res.body?.cancel();
      return fail(target, msg("probe.httpFail", { detail: `HTTP ${res.status}` }));
    }
    const body = await res.json().catch(() => ({}));
    return onOk(res, body);
  } catch (e) {
    const detail = redactSecrets((e as Error).message).slice(0, 100);
    return fail(target, msg("probe.httpFail", { detail }));
  }
}

/**
 * Sağlayıcı ve yerel araçları ÜCRETLİ ÇAĞRI YAPMADAN yoklar:
 * yalnızca sürüm, dosya erişimi veya ücretsiz metadata/sağlık uç noktaları sorgulanır.
 */
export async function probeProvider(
  target: ProbeTarget,
  env: Readonly<Record<string, string | undefined>>,
  deps: ProbeDeps = {},
): Promise<ProbeResult> {
  const fetchFn = deps.fetchFn ?? fetch;
  const runTool = deps.runTool ?? defaultRunTool;
  const statFn = deps.statFn ?? stat;
  const accessFn = deps.accessFn ?? defaultAccess;
  const platform = deps.platform ?? process.platform;
  const rootDir = deps.rootDir ?? process.cwd();
  const allowRemote = env.YS_ALLOW_REMOTE_URLS === "1";

  if (target === "codex") {
    const out = await runTool("codex", ["--version"]);
    if (out === undefined) return fail(target, msg("probe.toolMissing"));
    // Yazı görevleri uygulama sunucusunu kullanır (0.180.0+). Okunamayan sürüm eski sayılmaz.
    const version = versionOf(out);
    const [major, minor] = version.split(".").map(Number);
    return major === 0 && minor! < 180
      ? { target, ok: false, status: "warn", message: msg("probe.codexOld", { version }) }
      : ok(target, msg("probe.codexOk", { version }));
  }

  if (target === "say") {
    if (platform !== "darwin") return fail(target, msg("gw.skip.sayDarwin", { platform }));
    const out = await runTool("say", ["-v", "?"]);
    if (out === undefined) return fail(target, msg("probe.toolMissing"));
    const count = out.split(/\r?\n/).filter((l) => l.trim()).length;
    return ok(target, msg("probe.sayVoices", { count }));
  }

  if (target === "whisper") {
    const bin = env.YS_WHISPER?.trim();
    const model = env.YS_WHISPER_MODEL?.trim();
    if (!bin || !model) return fail(target, msg("gw.skip.whisper"));
    try {
      const [binStat, modelStat] = await Promise.all([statFn(bin), statFn(model)]);
      if (!binStat.isFile() || !modelStat.isFile()) return fail(target, msg("probe.whisperBadPath"));
      await accessFn(bin);
      const help = await runTool(bin, ["--help"]);
      return help === undefined ? fail(target, msg("probe.toolMissing")) : ok(target, msg("probe.whisperReady"));
    } catch {
      return fail(target, msg("probe.whisperBadPath"));
    }
  }

  if (target === "comfyui") {
    const raw = env.COMFYUI_URL?.trim();
    if (!raw) return fail(target, msg("gw.skip.comfy"));
    const checked = validateServiceUrl(raw, allowRemote);
    if (!checked.ok) return fail(target, msg(`api.config.${checked.reason}`, { key: "COMFYUI_URL" }));
    return probeHttp(target, `${checked.value}/system_stats`, {}, fetchFn, (res) => ok(target, msg("probe.httpOk", { status: res.status })));
  }

  if (target === "omniroute") {
    const raw = env.OMNIROUTE_URL?.trim() || "http://localhost:20128";
    const checked = validateServiceUrl(raw, allowRemote);
    if (!checked.ok) return fail(target, msg(`api.config.${checked.reason}`, { key: "OMNIROUTE_URL" }));
    const headers: Record<string, string> = {};
    if (env.OMNIROUTE_KEY?.trim()) headers.Authorization = `Bearer ${env.OMNIROUTE_KEY.trim()}`;
    return probeHttp(target, `${omniRouteRoot(checked.value)}/v1/models`, headers, fetchFn, (res) =>
      ok(target, msg("probe.httpOk", { status: res.status })),
    );
  }

  if (target === "elevenlabs") {
    const key = env.ELEVENLABS_API_KEY?.trim();
    if (!key) return fail(target, msg("gw.skip.noKey", { scope: "elevenlabs:*", key: "ELEVENLABS_API_KEY" }));
    return probeHttp(target, "https://api.elevenlabs.io/v1/user/subscription", { "xi-api-key": key }, fetchFn, (_res, body) => {
      const sub = body as { tier?: string; character_count?: number; character_limit?: number };
      const limit = Number(sub.character_limit ?? 0);
      const used = Number(sub.character_count ?? 0);
      return ok(target, msg("probe.elevenlabsOk", { plan: sub.tier ?? "?", remaining: Math.max(0, limit - used) }));
    });
  }

  if (target === "voyslity") {
    const key = env.VOYSLITY_API_KEY?.trim();
    if (!key) return fail(target, msg("gw.skip.noKey", { scope: "voyslity:*", key: "VOYSLITY_API_KEY" }));
    // Ses listesi kredi harcamaz (dakikalık 20 istek sınırına sayılır); gövdesi okunmaz, yalnız "status" alınır.
    return probeHttp(target, voyslityVoicesUrl, { Authorization: `Bearer ${key}` }, fetchFn, (res, body) =>
      (body as { status?: unknown }).status === "success"
        ? ok(target, msg("probe.voyslityOk"))
        : fail(target, msg("probe.httpFail", { detail: `HTTP ${res.status}, status != success` })),
    );
  }

  if (target === "gemini") {
    const key = env.GEMINI_API_KEY?.trim();
    if (!key) return fail(target, msg("gw.skip.noKey", { scope: "gemini:*", key: "GEMINI_API_KEY" }));
    return probeHttp(target, "https://generativelanguage.googleapis.com/v1beta/models", { "x-goog-api-key": key }, fetchFn, (_res, body) => {
      const list = Array.isArray((body as { models?: unknown[] }).models) ? (body as { models: unknown[] }).models.length : 0;
      return ok(target, msg("probe.geminiOk", { count: list }));
    });
  }

  if (target === "fal") {
    const key = env.FAL_KEY?.trim();
    if (!key) return fail(target, msg("gw.skip.noKey", { scope: "fal:*", key: "FAL_KEY" }));
    return { target, ok: true, status: "warn", message: msg("probe.falLocal") };
  }

  if (target === "anthropic") {
    if (env.ANTHROPIC_API_KEY?.trim()) return ok(target, msg("probe.anthropicKey"));
    const out = await runTool("claude", ["--version"]);
    return out === undefined ? fail(target, msg("probe.toolMissing")) : ok(target, msg("probe.versionOk", { version: versionOf(out) }));
  }

  if (target === "browser") {
    const exe = env.YS_BROWSER_EXECUTABLE?.trim();
    if (!exe) return { target, ok: true, status: "warn", message: msg("probe.browserDefault") };
    try {
      if (!(await statFn(exe)).isFile()) return fail(target, msg("probe.toolMissing"));
      await accessFn(exe);
      return ok(target, msg("probe.browserOk"));
    } catch {
      return fail(target, msg("probe.toolMissing"));
    }
  }

  if (target === "manim") {
    const exe = env.YS_MANIM?.trim() || join(rootDir, ".data", "tools", "manim-venv", platform === "win32" ? "Scripts/manim.exe" : "bin/manim");
    const out = await runTool(exe, ["--version"]);
    return out === undefined ? fail(target, msg("probe.toolMissing")) : ok(target, msg("probe.versionOk", { version: versionOf(out) }));
  }

  if (target === "latex") {
    const dir = env.YS_LATEX_BIN?.trim() || (env.LOCALAPPDATA ? join(env.LOCALAPPDATA, "Programs", "MiKTeX", "miktex", "bin", "x64") : undefined);
    const cmd = dir ? join(dir, platform === "win32" ? "latex.exe" : "latex") : "latex";
    const out = await runTool(cmd, ["--version"]);
    return out === undefined ? fail(target, msg("probe.toolMissing")) : ok(target, msg("probe.versionOk", { version: versionOf(out) }));
  }

  // target === "ytdlp"
  const cmd = env.YS_YTDLP?.trim() || "yt-dlp";
  const out = await runTool(cmd, ["--version"]);
  return out === undefined ? fail(target, msg("probe.toolMissing")) : ok(target, msg("probe.versionOk", { version: versionOf(out) }));
}
