import { createHash } from "node:crypto";
import { accessSync, constants, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, delimiter, dirname, join } from "node:path";
import type { ExecPathKey } from "@ys/core";

export interface ExecCandidate {
  id: string;
  label: string;
  path: string;
}

export interface DetectCandidatesOptions {
  rootDir: string;
  env?: Readonly<Record<string, string | undefined>>;
  platform?: NodeJS.Platform;
  homeDir?: string;
  isFile?: (path: string) => boolean;
  isExec?: (path: string) => boolean;
  isDir?: (path: string) => boolean;
  listDir?: (dir: string) => string[];
}

const defaultIsFile = (p: string): boolean => {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
};

const defaultIsDir = (p: string): boolean => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

const defaultIsExec = (p: string, platform: NodeJS.Platform): boolean => {
  if (!defaultIsFile(p)) return false;
  if (platform === "win32") return true;
  try {
    accessSync(p, constants.X_OK);
    return true;
  } catch {
    return false;
  }
};

const defaultListDir = (dir: string): string[] => {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
};

/** Bir aday yolu için deterministik ve güvenli kimlik üretir. */
export function execCandidateId(key: ExecPathKey, filePath: string): string {
  return createHash("sha256").update(`${key}:${filePath}`).digest("hex").slice(0, 12);
}

/** Sunucu tarafında PATH ve bilinen kurulum dizinlerini tarayarak izinli çalıştırılabilir adayları toplar. */
export function detectExecCandidates({
  rootDir,
  env = process.env,
  platform = process.platform,
  homeDir = homedir(),
  isFile = defaultIsFile,
  isExec = (p) => defaultIsExec(p, platform),
  isDir = defaultIsDir,
  listDir = defaultListDir,
}: DetectCandidatesOptions): Record<ExecPathKey, ExecCandidate[]> {
  const pathDirs = (env.PATH ?? "")
    .split(delimiter)
    .map((d) => d.trim())
    .filter(Boolean);
  const exe = (name: string) => (platform === "win32" && !name.endsWith(".exe") ? `${name}.exe` : name);

  const collect = (key: ExecPathKey, paths: string[], check: (p: string) => boolean, labelOf = (p: string) => `${basename(p)} (${p})`): ExecCandidate[] => {
    const seen = new Set<string>();
    const out: ExecCandidate[] = [];
    for (const p of paths) {
      if (seen.has(p) || !check(p)) continue;
      seen.add(p);
      out.push({ id: execCandidateId(key, p), label: labelOf(p), path: p });
    }
    return out;
  };

  const fromPath = (...names: string[]) => pathDirs.flatMap((dir) => names.map((name) => join(dir, exe(name))));

  const whisperModels: string[] = [];
  for (const dir of [
    join(rootDir, ".data", "models", "whisper"),
    join(homeDir, ".cache", "whisper"),
    join(homeDir, ".local", "share", "whisper"),
    "/opt/homebrew/share/whisper-cpp",
  ]) {
    for (const entry of listDir(dir)) {
      if (entry.toLowerCase().endsWith(".bin")) whisperModels.push(join(dir, entry));
    }
  }

  const browserPaths =
    platform === "darwin"
      ? [
          "/Applications/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
          "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
          "/Applications/Chromium.app/Contents/MacOS/Chromium",
          "/opt/homebrew/bin/chromium",
        ]
      : platform === "win32"
        ? ["C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"]
        : ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"];

  const manimDefault = join(rootDir, ".data", "tools", "manim-venv", platform === "win32" ? "Scripts" : "bin", exe("manim"));

  const latexDirs = [
    ...(env.LOCALAPPDATA ? [join(env.LOCALAPPDATA, "Programs", "MiKTeX", "miktex", "bin", "x64")] : []),
    "/Library/TeX/texbin",
    "/usr/texbin",
    ...fromPath("latex", "pdflatex").filter(isExec).map((p) => dirname(p)),
  ];

  return {
    YS_WHISPER: collect("YS_WHISPER", [...fromPath("whisper-cli", "whisper-cpp"), "/opt/homebrew/bin/whisper-cli", "/usr/local/bin/whisper-cli"], isExec),
    YS_WHISPER_MODEL: collect("YS_WHISPER_MODEL", whisperModels, isFile),
    YS_BROWSER_EXECUTABLE: collect("YS_BROWSER_EXECUTABLE", [...browserPaths, ...fromPath("google-chrome", "chromium")], isExec),
    YS_MANIM: collect("YS_MANIM", [manimDefault, ...fromPath("manim")], isExec),
    YS_LATEX_BIN: collect("YS_LATEX_BIN", latexDirs, isDir, (p) => p),
    YS_YTDLP: collect("YS_YTDLP", [...fromPath("yt-dlp"), "/opt/homebrew/bin/yt-dlp", "/usr/local/bin/yt-dlp"], isExec),
  };
}

/** `cleanConfigSettings` ve `validateConfigEntry` için izinli aday yol haritasını üretir. */
export function allowedExecPathMap(candidates: Record<ExecPathKey, ExecCandidate[]>): Partial<Record<ExecPathKey, ReadonlySet<string>>> {
  const out: Partial<Record<ExecPathKey, ReadonlySet<string>>> = {};
  for (const [key, list] of Object.entries(candidates) as [ExecPathKey, ExecCandidate[]][]) {
    out[key] = new Set(list.map((c) => c.path));
  }
  return out;
}
