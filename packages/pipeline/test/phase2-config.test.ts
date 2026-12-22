import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { isLocalizedError, msg, redactSecrets, setRedactedSecrets } from "@ys/core";
import {
  allowedExecPathMap,
  appendWorkActivity,
  deleteComfyWorkflowSlot,
  detectExecCandidates,
  execCandidateId,
  listComfyWorkflowSlots,
  loadLocalSecretsSync,
  MAX_COMFY_WORKFLOW_BYTES,
  parseComfyWorkflowGraph,
  patchLocalSecrets,
  ProjectRepo,
  resolveEffectiveEnvSync,
  runWork,
  saveComfyWorkflowSlot,
  secretsFilePath,
} from "@ys/pipeline/light";
import { EpisodePipeline } from "../src/pipeline.ts";
import { FsAssetStore } from "@ys/storage";
import { InMemoryLedger, MediaGateway } from "@ys/media-gateway";

const dirs: string[] = [];
const tempDir = () => {
  const d = mkdtempSync(join(tmpdir(), "ys-p2-test-"));
  dirs.push(d);
  return d;
};

afterEach(() => {
  setRedactedSecrets([]);
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("local secrets store (0o600, never AssetStore)", () => {
  it("reads missing or malformed files safely and enforces 0o600 writes", () => {
    const dir = tempDir();
    expect(loadLocalSecretsSync(dir)).toEqual({});

    mkdirSync(join(dir, ".data"), { recursive: true });
    writeFileSync(secretsFilePath(dir), "{bad");
    expect(loadLocalSecretsSync(dir)).toEqual({});

    writeFileSync(secretsFilePath(dir), JSON.stringify({ values: "bad" }));
    expect(loadLocalSecretsSync(dir)).toEqual({});

    const updated = patchLocalSecrets(dir, { FAL_KEY: "  fal_secret_custom_xyz  ", GEMINI_API_KEY: "gem-1" });
    expect(updated).toEqual({ FAL_KEY: "fal_secret_custom_xyz", GEMINI_API_KEY: "gem-1" });
    expect(loadLocalSecretsSync(dir)).toEqual({ FAL_KEY: "fal_secret_custom_xyz", GEMINI_API_KEY: "gem-1" });
    // Redaksiyon listesi resolveEffectiveEnvSync üzerinden tek noktada senkronize edilir.
    resolveEffectiveEnvSync({ rootDir: dir, baseEnv: {} });
    expect(redactSecrets("Error using fal_secret_custom_xyz!")).toBe("Error using [gizli]!");

    if (process.platform !== "win32") {
      expect(statSync(secretsFilePath(dir)).mode & 0o777).toBe(0o600);
    }

    const cleared = patchLocalSecrets(dir, { FAL_KEY: null, GEMINI_API_KEY: "   " });
    expect(cleared).toEqual({});
  });

  it("rejects panel secret writes when disabled, unknown key, or newline control chars", () => {
    const dir = tempDir();
    const errKey = (fn: () => unknown) => {
      try {
        fn();
        throw new Error("expected error");
      } catch (e) {
        expect(isLocalizedError(e)).toBe(true);
        return (e as { text: { key: string } }).text.key;
      }
    };

    expect(errKey(() => patchLocalSecrets(dir, { FAL_KEY: "x" }, false))).toBe("api.config.secretsDisabled");
    expect(errKey(() => patchLocalSecrets(dir, { UNKNOWN_SECRET: "x" }))).toBe("api.config.unknownKey");
    expect(errKey(() => patchLocalSecrets(dir, { FAL_KEY: "abc\ndef" }))).toBe("api.config.invalidValue");
  });
});

describe("server-side executable candidate detection", () => {
  it("discovers real binaries and models on disk and supports darwin/linux/win32", () => {
    const dir = tempDir();
    const binDir = join(dir, "bin");
    const modelDir = join(dir, ".data", "models", "whisper");
    const manimBinDir = join(dir, ".data", "tools", "manim-venv", "bin");
    const texDir = join(dir, "texbin");
    mkdirSync(binDir, { recursive: true });
    mkdirSync(modelDir, { recursive: true });
    mkdirSync(manimBinDir, { recursive: true });
    mkdirSync(texDir, { recursive: true });

    const whisperExe = join(binDir, "whisper-cli");
    const ytDlpExe = join(binDir, "yt-dlp");
    const manimExe = join(manimBinDir, "manim");
    const latexExe = join(texDir, "latex");
    const modelFile = join(modelDir, "ggml-base.bin");
    const nonModelFile = join(modelDir, "readme.txt");
    for (const f of [whisperExe, ytDlpExe, manimExe, latexExe]) {
      writeFileSync(f, "#!/bin/sh\n");
      if (process.platform !== "win32") chmodSync(f, 0o755);
    }
    const nonExec = join(binDir, "whisper-cpp");
    writeFileSync(nonExec, "not executable");
    if (process.platform !== "win32") chmodSync(nonExec, 0o644);
    writeFileSync(modelFile, "bin");
    writeFileSync(nonModelFile, "txt");

    const found = detectExecCandidates({
      rootDir: dir,
      homeDir: dir,
      platform: process.platform === "win32" ? "linux" : process.platform,
      env: { PATH: `${binDir}${delimiter}${texDir}${delimiter}${binDir}` },
    });

    expect(found.YS_WHISPER.map((c) => c.path)).toContain(whisperExe);
    if (process.platform !== "win32") {
      expect(found.YS_WHISPER.map((c) => c.path)).not.toContain(nonExec);
    }
    expect(found.YS_WHISPER_MODEL.map((c) => c.path)).toEqual([modelFile]);
    expect(found.YS_MANIM.map((c) => c.path)).toContain(manimExe);
    expect(found.YS_LATEX_BIN.map((c) => c.path)).toContain(texDir);
    expect(found.YS_YTDLP.map((c) => c.path)).toContain(ytDlpExe);
    expect(found.YS_WHISPER[0]!.id).toBe(execCandidateId("YS_WHISPER", found.YS_WHISPER[0]!.path));

    const map = allowedExecPathMap(found);
    expect(map.YS_WHISPER_MODEL?.has(modelFile)).toBe(true);

    // Farklı platform dalları (darwin, linux, win32) enjekte edilen FS ve gerçek diskle test edilir.
    const winBin = join(dir, "winbin");
    mkdirSync(winBin, { recursive: true });
    writeFileSync(join(winBin, "yt-dlp.exe"), "exe");
    const winDefaultExec = detectExecCandidates({ rootDir: dir, homeDir: dir, platform: "win32", env: { PATH: winBin } });
    expect(winDefaultExec.YS_YTDLP.map((c) => c.path)).toContain(join(winBin, "yt-dlp.exe"));

    const winFound = detectExecCandidates({
      rootDir: dir,
      homeDir: dir,
      platform: "win32",
      env: { LOCALAPPDATA: dir, PATH: binDir },
      isFile: (p) => p.endsWith(".exe") || p.endsWith(".bin"),
      isExec: (p) => p.endsWith(".exe"),
      isDir: (p) => p.includes("miktex"),
      listDir: () => [],
    });
    expect(winFound.YS_LATEX_BIN.some((c) => c.path.includes("miktex"))).toBe(true);
    expect(winFound.YS_BROWSER_EXECUTABLE.some((c) => c.path.includes("chrome.exe"))).toBe(true);

    const linuxFound = detectExecCandidates({
      rootDir: dir,
      homeDir: dir,
      platform: "linux",
      env: {},
      isFile: () => false,
      isExec: (p) => p === "/usr/bin/chromium",
      isDir: () => false,
      listDir: () => [],
    });
    expect(linuxFound.YS_BROWSER_EXECUTABLE.map((c) => c.path)).toEqual(["/usr/bin/chromium"]);

    const macChrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
    const macFound = detectExecCandidates({
      rootDir: dir,
      homeDir: dir,
      platform: "darwin",
      env: {},
      isFile: () => false,
      isExec: (p) => p === macChrome,
      isDir: () => false,
      listDir: () => [],
    });
    expect(macFound.YS_BROWSER_EXECUTABLE.map((c) => c.path)).toEqual([macChrome]);
  });
});

describe("ComfyUI workflow manager", () => {
  it("validates graph structure, manages slots, and warns on missing placeholders", () => {
    const root = tempDir();
    const manifestDir = join(root, "manifest");
    const userDir = join(root, "user-comfy");
    mkdirSync(manifestDir, { recursive: true });
    writeFileSync(
      join(manifestDir, "manifest.json"),
      JSON.stringify([
        { id: "flux2-dev-t2i", file: "flux2-dev-t2i.json", capabilities: ["t2i"], qualityPrior: 0.65 },
        { id: "ltx23-i2v", file: "ltx23-i2v.json", capabilities: ["i2v"], limits: { maxRefs: 1 }, qualityPrior: 0.55, fps: 24 },
      ]),
    );
    writeFileSync(join(manifestDir, "flux2-dev-t2i.json"), JSON.stringify({ "1": { class_type: "CLIP", inputs: { text: "{{prompt}}" } } }));

    const initial = listComfyWorkflowSlots(root, userDir, manifestDir);
    expect(initial[0]).toMatchObject({ id: "flux2-dev-t2i", installed: true, source: "bundled", missingPlaceholders: [] });
    expect(initial[1]).toMatchObject({
      id: "ltx23-i2v",
      installed: false,
      source: "missing",
      expectedPlaceholders: ["prompt", "image_1", "frames"],
    });

    const saved = saveComfyWorkflowSlot(
      root,
      "ltx23-i2v",
      JSON.stringify({ "1": { class_type: "SaveVideo", inputs: { prompt: "{{prompt}}" } } }),
      userDir,
      manifestDir,
    );
    expect(saved).toMatchObject({ id: "ltx23-i2v", installed: true, source: "user", missingPlaceholders: ["image_1", "frames"] });
    expect(existsSync(join(userDir, "ltx23-i2v.json"))).toBe(true);

    const deleted = deleteComfyWorkflowSlot(root, "ltx23-i2v", userDir, manifestDir);
    expect(deleted).toMatchObject({ id: "ltx23-i2v", installed: false, source: "missing" });

    const badErr = (fn: () => unknown) => {
      try {
        fn();
        throw new Error("expected");
      } catch (e) {
        expect(isLocalizedError(e)).toBe(true);
        return (e as { text: { key: string } }).text.key;
      }
    };

    expect(badErr(() => parseComfyWorkflowGraph("x".repeat(MAX_COMFY_WORKFLOW_BYTES + 1)))).toBe("api.config.comfyTooLarge");
    expect(badErr(() => parseComfyWorkflowGraph("{bad"))).toBe("api.config.comfyBadJson");
    expect(badErr(() => parseComfyWorkflowGraph("[]"))).toBe("api.config.comfyBadJson");
    expect(badErr(() => parseComfyWorkflowGraph("{}"))).toBe("api.config.comfyBadJson");
    expect(badErr(() => parseComfyWorkflowGraph('{"1":"not-node"}'))).toBe("api.config.comfyBadJson");
    expect(badErr(() => parseComfyWorkflowGraph('{"1":{"class_type":"","inputs":{}}}'))).toBe("api.config.comfyBadJson");
    expect(badErr(() => saveComfyWorkflowSlot(root, "unknown-slot", '{"1":{"class_type":"A","inputs":{}}}', userDir, manifestDir))).toBe(
      "api.config.comfyUnknownSlot",
    );
    expect(badErr(() => deleteComfyWorkflowSlot(root, "unknown-slot", userDir, manifestDir))).toBe("api.config.comfyUnknownSlot");

    // Bozuk manifest dosyası güvenli boş liste döner; varsayılan userDir/manifestDir de çağrılabilir.
    expect(Array.isArray(listComfyWorkflowSlots(root))).toBe(true);
    writeFileSync(join(manifestDir, "manifest.json"), "{bad");
    expect(listComfyWorkflowSlots(root, userDir, manifestDir)).toEqual([]);
    expect(listComfyWorkflowSlots(root, userDir, join(root, "no-manifest"))).toEqual([]);
  });
});

describe("exact-value secret redaction across pipeline, work activity, and lastError", () => {
  it("redacts non-sk API keys from pipeline logs, work activity, and lastError", async () => {
    const dir = tempDir();
    const gemKey = "AIzaNonSkGeminiSecret9988";
    const elKey = "el_custom_secret_7766";
    setRedactedSecrets([gemKey, elKey]);

    const store = new FsAssetStore(join(dir, ".data", "assets"));
    const ledger = new InMemoryLedger();
    const gateway = new MediaGateway({ providers: [], store, ledger });

    // 1. EpisodePipeline this.log (hem string hem Msg)
    const logged: string[] = [];
    const pipeline = new EpisodePipeline({ workDir: dir, gateway, store, ledger, log: (m) => logged.push(m) });
    const ep = await pipeline.create({ topic: "Test", lang: "tr", targetSec: 60, tier: "economy", aiClipRatio: 0, budgetUsd: 1, width: 1920, height: 1080, fps: 30 });
    (pipeline as unknown as { log: (t: unknown) => void }).log(`Hata: ${gemKey}`);
    (pipeline as unknown as { log: (t: unknown) => void }).log(msg("gw.text", { text: `ElevenLabs ${elKey}` }));
    expect(logged.some((m) => m.includes(gemKey))).toBe(false);
    expect(logged.some((m) => m.includes("[gizli]"))).toBe(true);
    await (pipeline as unknown as { save: (s: unknown) => Promise<void> }).save(ep);
    const savedEp = await pipeline.load(ep.id);
    expect(JSON.stringify(savedEp.activity)).not.toContain(gemKey);
    expect(JSON.stringify(savedEp.activity)).not.toContain(elKey);

    // 2. Work activity + runWork lastError
    const repo = new ProjectRepo(store);
    const project = await repo.create("P");
    const work = await repo.createWork(project.id, "photo", { prompt: "x" });
    appendWorkActivity(work, { stage: "generate", level: "error", text: `Gemini fail ${gemKey}` });
    await repo.saveWork(work);
    const noop = async () => {};
    await expect(
      runWork(store, work, {
        kind: "photo",
        stages: {
          brief: async () => {
            throw new Error(`Provider failed with ${elKey}`);
          },
          prompt: noop,
          generate: noop,
          review: noop,
        },
      }),
    ).rejects.toThrow();
    const failedWork = (await repo.getWork(project.id, work.id))!;
    expect(failedWork.lastError?.message).not.toContain(elKey);
    expect(failedWork.lastError?.message).toContain("[gizli]");
    expect(JSON.stringify(failedWork.activity)).not.toContain(gemKey);
    expect(JSON.stringify(failedWork.activity)).not.toContain(elKey);
    setRedactedSecrets([]);
  });
});
