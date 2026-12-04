import { copyFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

export function runSetup({
  nodeVersion = process.version,
  platform = process.platform,
  cwd = process.cwd(),
  exists = existsSync,
  copy = copyFileSync,
  run = (command, args, options) => spawnSync(command, args, options),
  print = console.log,
} = {}) {
  let failed = false;
  const nodeMajor = Number(nodeVersion.replace(/^v/, "").split(".")[0]);
  if (!Number.isInteger(nodeMajor) || nodeMajor < 24) {
    print(`✗ Node.js 24 or newer is required (found ${nodeVersion}).`);
    failed = true;
  } else print(`✓ Node.js ${nodeVersion}`);

  const invoke = (name, args = ["--version"], required = false) => {
    const result = run(name, args, { cwd, encoding: "utf8", stdio: "ignore", shell: platform === "win32" });
    if (result.error || result.status !== 0) {
      print(`${required ? "✗" : "·"} ${name} ${required ? "is required" : "not found (optional)"}.`);
      failed ||= required;
    } else print(`✓ ${name}`);
  };

  invoke("pnpm", ["--version"], true);
  for (const tool of ["ffmpeg", "codex", "agy"]) invoke(tool);

  const envPath = join(cwd, ".env");
  if (exists(envPath)) print("✓ .env already exists (left unchanged).");
  else {
    copy(join(cwd, ".env.example"), envPath);
    print("✓ Created .env from .env.example; no values were read or printed.");
  }
  return failed ? 1 : 0;
}
