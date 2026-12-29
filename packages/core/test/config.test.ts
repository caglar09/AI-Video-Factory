import { afterEach, describe, expect, it } from "vitest";
import {
  cleanConfigSettings,
  cleanConfigSettingsWithWarnings,
  getRuntimeEnv,
  getRuntimeEnvMeta,
  isLocalizedError,
  isManagedSecretKey,
  isSafeExecPath,
  mergeEffectiveEnv,
  readRuntimeEnv,
  resetRuntimeEnv,
  setRuntimeEnv,
  validateConfigEntry,
  validateServiceUrl,
} from "@ys/core";

afterEach(() => {
  resetRuntimeEnv();
});

describe("runtime-env overlay", () => {
  it("falls back to process.env when unset and uses overlay when active", () => {
    const prev = process.env.YS_TEST_RUNTIME_KEY;
    process.env.YS_TEST_RUNTIME_KEY = "from-proc";
    try {
      expect(readRuntimeEnv("YS_TEST_RUNTIME_KEY")).toBe("from-proc");
      expect(getRuntimeEnv().YS_TEST_RUNTIME_KEY).toBe("from-proc");

      setRuntimeEnv(undefined);
      expect(readRuntimeEnv("YS_TEST_RUNTIME_KEY")).toBe("from-proc");

      setRuntimeEnv({ YS_TEST_RUNTIME_KEY: "from-overlay", UNSET_KEY: undefined });
      expect(readRuntimeEnv("YS_TEST_RUNTIME_KEY")).toBe("from-overlay");
      expect(readRuntimeEnv("UNSET_KEY")).toBeUndefined();
      expect(getRuntimeEnv().YS_TEST_RUNTIME_KEY).toBe("from-overlay");
      expect(getRuntimeEnv()).not.toHaveProperty("UNSET_KEY");

      // Sonradan process.env üzerinde yapılan doğrudan değişiklik en yüksek önceliği korur.
      process.env.YS_TEST_RUNTIME_KEY = "mutated-proc";
      expect(readRuntimeEnv("YS_TEST_RUNTIME_KEY")).toBe("mutated-proc");
      expect(getRuntimeEnv().YS_TEST_RUNTIME_KEY).toBe("mutated-proc");

      delete process.env.YS_TEST_RUNTIME_KEY;
      expect(readRuntimeEnv("YS_TEST_RUNTIME_KEY")).toBeUndefined();
      expect(getRuntimeEnv()).not.toHaveProperty("YS_TEST_RUNTIME_KEY");

      resetRuntimeEnv();
      expect(getRuntimeEnvMeta()).toBeUndefined();
      const loadedKeys = new Set(["DOTENV_K"]);
      setRuntimeEnv({ DOTENV_K: "v" }, undefined, { rootDir: "/tmp/r", dotenv: { DOTENV_K: "v" }, dotenvLoadedKeys: loadedKeys });
      expect(getRuntimeEnvMeta()).toEqual({ rootDir: "/tmp/r", dotenv: { DOTENV_K: "v" }, dotenvLoadedKeys: loadedKeys });
      resetRuntimeEnv();
      process.env.YS_TEST_RUNTIME_KEY = "from-proc";
      expect(readRuntimeEnv("YS_TEST_RUNTIME_KEY")).toBe("from-proc");
    } finally {
      if (prev === undefined) delete process.env.YS_TEST_RUNTIME_KEY;
      else process.env.YS_TEST_RUNTIME_KEY = prev;
    }
  });
});

describe("config validation and precedence", () => {
  it("validates loopback and remote service URLs", () => {
    expect(validateServiceUrl("not-a-url")).toEqual({ ok: false, reason: "invalidUrl" });
    expect(validateServiceUrl("ftp://localhost:8188")).toEqual({ ok: false, reason: "invalidUrl" });
    expect(validateServiceUrl("http://user:pass@localhost:8188")).toEqual({ ok: false, reason: "invalidUrl" });
    expect(validateServiceUrl("http://192.168.1.10:8188")).toEqual({ ok: false, reason: "remoteUrlDisabled" });
    expect(validateServiceUrl("http://192.168.1.10:8188/", true)).toEqual({ ok: true, value: "http://192.168.1.10:8188" });
    expect(validateServiceUrl("http://localhost:8188/")).toEqual({ ok: true, value: "http://localhost:8188" });
    expect(validateServiceUrl("https://127.0.0.1:8188")).toEqual({ ok: true, value: "https://127.0.0.1:8188" });
    expect(validateServiceUrl("http://[::1]:20128")).toEqual({ ok: true, value: "http://[::1]:20128" });
  });

  it("checks executable path safety", () => {
    expect(isSafeExecPath("/usr/local/bin/whisper-cli")).toBe(true);
    expect(isSafeExecPath("C:\\tools\\yt-dlp.exe")).toBe(true);
    expect(isSafeExecPath("")).toBe(false);
    expect(isSafeExecPath("/bin/sh;rm -rf /")).toBe(false);
    expect(isSafeExecPath("whisper | cat")).toBe(false);
  });

  it("enforces field rules, secret isolation, bootstrap keys, and execPath lock", () => {
    const catchErr = (fn: () => unknown) => {
      try {
        fn();
        throw new Error("expected error");
      } catch (e) {
        expect(isLocalizedError(e)).toBe(true);
        return (e as { text: { key: string } }).text.key;
      }
    };

    expect(catchErr(() => validateConfigEntry("FAL_KEY", "sk-123"))).toBe("api.config.secretInConfig");
    expect(catchErr(() => validateConfigEntry("YS_ACP_COMMANDS", "sh"))).toBe("api.config.forbiddenKey");
    expect(catchErr(() => validateConfigEntry("UNKNOWN_VAR", "1"))).toBe("api.config.unknownKey");

    expect(validateConfigEntry("YS_IMAGE_CLI", "codex")).toBe("codex");
    expect(validateConfigEntry("YS_IMAGE_CLI", "")).toBe("");
    expect(catchErr(() => validateConfigEntry("YS_IMAGE_CLI", "invalid"))).toBe("api.config.invalidValue");

    expect(validateConfigEntry("YS_RENDER_GL", "swangle")).toBe("swangle");
    expect(catchErr(() => validateConfigEntry("YS_RENDER_GL", "opengl"))).toBe("api.config.invalidValue");

    expect(validateConfigEntry("YS_SAY_RATE", "180")).toBe("180");
    // Ondalık alan: virgül de kabul edilir, 0 ve sayı olmayan değer reddedilir.
    expect(["0.05", " 0,07 ", ""].map((raw) => validateConfigEntry("VOYSLITY_USD_PER_1K_CHARS", raw))).toEqual(["0.05", "0.07", ""]);
    for (const bad of ["0", "-1", "11", "abc"]) expect(catchErr(() => validateConfigEntry("VOYSLITY_USD_PER_1K_CHARS", bad))).toBe("api.config.invalidValue");
    expect(catchErr(() => validateConfigEntry("YS_SAY_RATE", "50"))).toBe("api.config.invalidValue");
    expect(catchErr(() => validateConfigEntry("YS_SAY_RATE", "12.5"))).toBe("api.config.invalidValue");

    expect(validateConfigEntry("COMFYUI_URL", "")).toBe("");
    expect(validateConfigEntry("COMFYUI_URL", "http://127.0.0.1:8188/")).toBe("http://127.0.0.1:8188");
    expect(catchErr(() => validateConfigEntry("COMFYUI_URL", "http://10.0.0.5:8188"))).toBe("api.config.remoteUrlDisabled");
    expect(validateConfigEntry("COMFYUI_URL", "http://10.0.0.5:8188/", { allowRemoteUrls: true })).toBe("http://10.0.0.5:8188");

    expect(validateConfigEntry("YS_WHISPER", "")).toBe("");
    expect(catchErr(() => validateConfigEntry("YS_WHISPER", "/bin/whisper;id"))).toBe("api.config.invalidExecPath");
    expect(catchErr(() => validateConfigEntry("YS_WHISPER", "/opt/homebrew/bin/whisper-cli"))).toBe("api.config.execPathLocked");
    expect(
      validateConfigEntry("YS_WHISPER", "/opt/homebrew/bin/whisper-cli", {
        allowedExecPaths: { YS_WHISPER: new Set(["/opt/homebrew/bin/whisper-cli"]) },
      }),
    ).toBe("/opt/homebrew/bin/whisper-cli");
    expect(validateConfigEntry("YS_WHISPER", "/custom/whisper", { allowExecPaths: true })).toBe("/custom/whisper");

    expect(validateConfigEntry("GEMINI_IMAGE_MODEL", "")).toBe("");
    expect(validateConfigEntry("GEMINI_IMAGE_MODEL", "gemini-3-pro-image")).toBe("gemini-3-pro-image");
    expect(catchErr(() => validateConfigEntry("GEMINI_IMAGE_MODEL", "bad model!"))).toBe("api.config.invalidValue");
  });

  it("cleans malformed config objects and drops invalid entries silently", () => {
    expect(cleanConfigSettings(null)).toEqual({ values: {} });
    expect(
      cleanConfigSettings({
        values: {
          YS_IMAGE_CLI: "",
          GEMINI_IMAGE_MODEL: "",
          COMFYUI_URL: "",
          FAL_KEY: "must-drop",
          YS_ACP_COMMANDS: "must-drop",
          YS_WHISPER: "/unapproved/path",
          YS_SAY_RATE: "999",
          YS_RENDER_GL: "angle",
        },
      }),
    ).toEqual({
      values: {
        YS_IMAGE_CLI: "",
        YS_RENDER_GL: "angle",
      },
    });
  });

  it("merges layers with strict precedence: shell > panel > dotenv > default", () => {
    const result = mergeEffectiveEnv({
      baseEnv: {
        YS_IMAGE_CLI: "codex-from-shell",
        COMFYUI_URL: "http://127.0.0.1:8188",
        GEMINI_IMAGE_MODEL: "from-dotenv",
      },
      dotenv: {
        COMFYUI_URL: "http://127.0.0.1:8188",
        GEMINI_IMAGE_MODEL: "from-dotenv",
        YS_TTS_LOCAL: "say",
      },
      dotenvLoadedKeys: new Set(["COMFYUI_URL", "GEMINI_IMAGE_MODEL"]),
      configValues: {
        YS_IMAGE_CLI: "",
        COMFYUI_URL: "http://localhost:9999",
        GEMINI_IMAGE_MODEL: "",
        YS_CLAUDE_CONCURRENCY: "2",
      },
      secrets: {
        FAL_KEY: "fal-panel-key",
      },
    });

    expect(result.env.YS_IMAGE_CLI).toBe("codex-from-shell");
    expect(result.sources.YS_IMAGE_CLI).toBe("shell");

    expect(result.env.COMFYUI_URL).toBe("http://localhost:9999");
    expect(result.sources.COMFYUI_URL).toBe("panel");

    expect(result.env.FAL_KEY).toBe("fal-panel-key");
    expect(result.sources.FAL_KEY).toBe("panel");

    expect(result.env.GEMINI_IMAGE_MODEL).toBe("from-dotenv");
    expect(result.sources.GEMINI_IMAGE_MODEL).toBe("dotenv");

    // dotenv'de tanımlı ama baseEnv'ye yüklenmemiş olsa bile dotenv katmanından uygulanır
    expect(result.env.YS_TTS_LOCAL).toBe("say");
    expect(result.sources.YS_TTS_LOCAL).toBe("dotenv");

    expect(result.env.YS_CLAUDE_CONCURRENCY).toBe("2");
    expect(result.sources.YS_CLAUDE_CONCURRENCY).toBe("panel");

    expect(result.sources.YS_RENDER_GL).toBe("default");
    expect(result.sources.GEMINI_API_KEY).toBe("none");
  });

  it("handles openaiProviders, dynamic secrets, and shell-only YS_ALLOWED_REMOTE_HOSTS", () => {
    expect(isManagedSecretKey("FAL_KEY")).toBe(true);
    expect(isManagedSecretKey("OPENAI_COMPAT_KEY__OPENROUTER")).toBe(true);
    expect(isManagedSecretKey("OTHER")).toBe(false);

    const withWarnings = cleanConfigSettingsWithWarnings({
      values: { YS_RENDER_GL: "angle" },
      openaiProviders: [
        { id: "local", label: "Local", baseUrl: "http://localhost:11434/" },
        { id: "remote-bad", label: "Bad", baseUrl: "https://evil.example.com" },
      ],
    });
    expect(withWarnings.config.openaiProviders).toHaveLength(1);
    expect(withWarnings.openaiProviderWarnings[0]?.id).toBe("remote-bad");

    const cleaned = cleanConfigSettings({
      values: { YS_RENDER_GL: "angle" },
      openaiProviders: [
        { id: "local", label: "Local", baseUrl: "http://localhost:11434/" },
        { id: "remote-bad", label: "Bad", baseUrl: "https://evil.example.com" },
      ],
    });
    expect(cleaned.openaiProviders).toHaveLength(1);
    expect(cleaned.openaiProviders![0]?.id).toBe("local");

    const merged = mergeEffectiveEnv({
      baseEnv: {
        YS_ALLOWED_REMOTE_HOSTS: "from-dotenv.evil",
        OPENAI_COMPAT_KEY__SHELL: "sk-shell",
      },
      dotenv: {
        YS_ALLOWED_REMOTE_HOSTS: "from-dotenv.evil",
        OPENAI_COMPAT_KEY__PANEL: "from-dotenv",
        YS_OPENAI_PROVIDERS: "[]",
      },
      dotenvLoadedKeys: new Set(["YS_ALLOWED_REMOTE_HOSTS", "OPENAI_COMPAT_KEY__PANEL", "YS_OPENAI_PROVIDERS"]),
      configValues: {},
      secrets: {
        OPENAI_COMPAT_KEY__PANEL: "panel-secret",
      },
      openaiProviders: cleaned.openaiProviders,
    });
    expect(merged.env.YS_ALLOWED_REMOTE_HOSTS).toBeUndefined();
    expect(merged.sources.YS_ALLOWED_REMOTE_HOSTS).toBe("none");
    expect(merged.env.OPENAI_COMPAT_KEY__SHELL).toBe("sk-shell");
    expect(merged.sources.OPENAI_COMPAT_KEY__SHELL).toBe("shell");
    expect(merged.env.OPENAI_COMPAT_KEY__PANEL).toBe("panel-secret");
    expect(merged.sources.OPENAI_COMPAT_KEY__PANEL).toBe("panel");
    expect(merged.sources.YS_OPENAI_PROVIDERS).toBe("panel");
    expect(JSON.parse(merged.env.YS_OPENAI_PROVIDERS!)).toHaveLength(1);
    expect(merged.openaiProviders).toHaveLength(1);

    // Boş panel dizisi [] bile .env katmanını geçersiz kılar; shell ise ikisini de yener.
    const emptyPanelOverridesDotenv = mergeEffectiveEnv({
      baseEnv: {},
      dotenv: { YS_OPENAI_PROVIDERS: JSON.stringify([{ id: "d1", label: "D1", baseUrl: "http://localhost:11434" }]) },
      dotenvLoadedKeys: new Set(),
      configValues: {},
      openaiProviders: [],
    });
    expect(emptyPanelOverridesDotenv.sources.YS_OPENAI_PROVIDERS).toBe("panel");
    expect(emptyPanelOverridesDotenv.openaiProviders).toEqual([]);

    const shellWinsWithWarnings = mergeEffectiveEnv({
      baseEnv: {
        YS_OPENAI_PROVIDERS: JSON.stringify([
          { id: "s1", label: "S1", baseUrl: "http://localhost:11434" },
          { id: "s2", label: "S2", baseUrl: "https://evil.example.com" },
        ]),
      },
      dotenv: {},
      dotenvLoadedKeys: new Set(),
      configValues: {},
      openaiProviders: [],
    });
    expect(shellWinsWithWarnings.sources.YS_OPENAI_PROVIDERS).toBe("shell");
    expect(shellWinsWithWarnings.openaiProviders.map((p) => p.id)).toEqual(["s1"]);
    expect(shellWinsWithWarnings.openaiProviderWarnings[0]?.id).toBe("s2");
  });
});
