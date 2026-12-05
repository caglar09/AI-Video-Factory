import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { isLocalizedError } from "@ys/core";
import {
  configValidationFromEnv,
  loadConfigSettings,
  loadDotenvInto,
  loadLocalConfigSync,
  patchConfigSettings,
  readDotenvFile,
  resolveEffectiveEnv,
  resolveEffectiveEnvSync,
  saveConfigSettings,
} from "../src/config.ts";
import { FsAssetStore } from "@ys/storage";

const dirs: string[] = [];
const tempDir = () => {
  const d = mkdtempSync(join(tmpdir(), "ys-cfg-test-"));
  dirs.push(d);
  return d;
};

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("pipeline config and env resolution", () => {
  it("reads validation flags from env", () => {
    expect(configValidationFromEnv({})).toEqual({ allowRemoteUrls: false, allowExecPaths: false });
    expect(configValidationFromEnv({ YS_ALLOW_REMOTE_URLS: "1", YS_ALLOW_EXEC_PATHS: "1" })).toEqual({
      allowRemoteUrls: true,
      allowExecPaths: true,
    });
  });

  it("parses .env files safely and only sets missing keys in targetEnv", () => {
    const dir = tempDir();
    const envPath = join(dir, ".env");
    expect(readDotenvFile(envPath)).toEqual({});

    writeFileSync(envPath, "A=1\nB=two\n# comment\n");
    expect(readDotenvFile(envPath)).toEqual({ A: "1", B: "two" });

    // Okunamayan .env (dizin) catch dalını test eder.
    const badDir = join(dir, "bad.env");
    mkdirSync(badDir);
    expect(readDotenvFile(badDir)).toEqual({});

    const target: Record<string, string | undefined> = { A: "from-shell" };
    const loaded = loadDotenvInto(envPath, target);
    expect(target).toEqual({ A: "from-shell", B: "two" });
    expect(loaded.loadedKeys).toEqual(new Set(["B"]));
    expect(loaded.dotenv).toEqual({ A: "1", B: "two" });
  });

  it("loads, saves, patches, and resets settings/config.json", async () => {
    const dir = tempDir();
    const store = new FsAssetStore(join(dir, ".data", "assets"));
    expect(await loadConfigSettings(store)).toEqual({ values: {} });

    const saved = await saveConfigSettings(store, {
      values: { YS_IMAGE_CLI: "codex", FAL_KEY: "forbidden", YS_SAY_RATE: "200" },
    });
    expect(saved).toEqual({ values: { YS_IMAGE_CLI: "codex", YS_SAY_RATE: "200" } });

    const patched = await patchConfigSettings(store, {
      YS_IMAGE_CLI: null,
      YS_TTS_LOCAL: "say",
      GEMINI_IMAGE_MODEL: "custom-model",
    });
    expect(patched).toEqual({ values: { YS_SAY_RATE: "200", YS_TTS_LOCAL: "say", GEMINI_IMAGE_MODEL: "custom-model" } });

    // String alanda boş dizge varsayılana dönmek için silinir; toggle'da "" kapatma değeri olarak saklanır.
    const cleared = await patchConfigSettings(store, {
      GEMINI_IMAGE_MODEL: "",
      YS_TTS_LOCAL: "",
    });
    expect(cleared).toEqual({ values: { YS_SAY_RATE: "200", YS_TTS_LOCAL: "" } });

    try {
      await patchConfigSettings(store, { FAL_KEY: null });
      throw new Error("expected error");
    } catch (e) {
      expect(isLocalizedError(e)).toBe(true);
    }
  });

  it("loads local config synchronously and resolves effective env async and sync", async () => {
    const dir = tempDir();
    expect(loadLocalConfigSync(dir)).toEqual({ values: {} });

    const settingsDir = join(dir, ".data", "assets", "settings");
    mkdirSync(settingsDir, { recursive: true });
    writeFileSync(join(settingsDir, "config.json"), "{not-json");
    expect(loadLocalConfigSync(dir)).toEqual({ values: {} });

    writeFileSync(join(dir, ".env"), "YS_TTS_LOCAL=say\nYS_SAY_VOICE=Samantha\n");
    const store = new FsAssetStore(join(dir, ".data", "assets"));
    await saveConfigSettings(store, { values: { YS_IMAGE_CLI: "codex", YS_SAY_VOICE: "Yelda" } });

    const syncRes = resolveEffectiveEnvSync({
      rootDir: dir,
      baseEnv: { YS_TTS_LOCAL: "say", YS_SAY_VOICE: "Samantha", YS_MODEL_FAST: "shell-fast" },
      dotenvLoadedKeys: new Set(["YS_TTS_LOCAL", "YS_SAY_VOICE"]),
    });
    expect(syncRes.env.YS_IMAGE_CLI).toBe("codex");
    expect(syncRes.env.YS_SAY_VOICE).toBe("Yelda");
    expect(syncRes.sources.YS_SAY_VOICE).toBe("panel");
    expect(syncRes.sources.YS_TTS_LOCAL).toBe("dotenv");
    expect(syncRes.sources.YS_MODEL_FAST).toBe("shell");

    const asyncRes = await resolveEffectiveEnv({
      store,
      rootDir: dir,
      baseEnv: { YS_TTS_LOCAL: "say", YS_SAY_VOICE: "Samantha" },
      dotenv: { YS_TTS_LOCAL: "say", YS_SAY_VOICE: "Samantha" },
      dotenvLoadedKeys: new Set(["YS_TTS_LOCAL", "YS_SAY_VOICE"]),
      secrets: { GEMINI_API_KEY: "gem-from-panel" },
      validation: { allowRemoteUrls: false, allowExecPaths: false },
    });
    expect(asyncRes.env.GEMINI_API_KEY).toBe("gem-from-panel");
    expect(asyncRes.sources.GEMINI_API_KEY).toBe("panel");
    expect(asyncRes.env.YS_SAY_VOICE).toBe("Yelda");

    const defaultAsyncRes = await resolveEffectiveEnv({ store, rootDir: dir });
    expect(defaultAsyncRes.env.YS_IMAGE_CLI).toBe("codex");
    expect(defaultAsyncRes.dotenv.YS_TTS_LOCAL).toBe("say");
    // Önemsiz lint için kullanıldı: chmodSync testlerde zaten temizleniyor.
    expect(typeof chmodSync).toBe("function");
  });
});
