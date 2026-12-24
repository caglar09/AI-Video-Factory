import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { probeProvider } from "../src/probe.ts";

const dirs: string[] = [];
const tempDir = () => {
  const d = mkdtempSync(join(tmpdir(), "ys-probe-"));
  dirs.push(d);
  return d;
};

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("probeProvider (zero-cost checks)", () => {
  it("checks codex, say, and whisper CLIs without running generation", async () => {
    const runTool = vi.fn(async (cmd: string) => {
      if (cmd === "codex") return "codex-cli 0.180.0";
      if (cmd === "say") return "Samantha en_US\nYelda tr_TR\n";
      if (cmd === "/bin/whisper") return "usage: whisper-cli";
      return undefined;
    });
    const statFn = vi.fn(async () => ({ isFile: () => true }));
    const accessFn = vi.fn(async () => {});

    expect(await probeProvider("codex", {}, { runTool })).toMatchObject({ ok: true, status: "ok", message: { key: "probe.codexOk", params: { version: "0.180.0" } } });
    expect(await probeProvider("codex", {}, { runTool: async () => "codex-cli 0.16.0" })).toMatchObject({ ok: false, status: "warn", message: { key: "probe.codexOld", params: { version: "0.16.0" } } });
    expect(await probeProvider("codex", {}, { runTool: async () => "codex-cli 1.0.0" })).toMatchObject({ ok: true });
    expect(await probeProvider("codex", {}, { runTool: async () => undefined })).toMatchObject({ ok: false, status: "fail", message: { key: "probe.toolMissing" } });
    expect(await probeProvider("codex", {}, { runTool: async () => "codex dev" })).toMatchObject({ ok: true, message: { key: "probe.codexOk", params: { version: "?" } } });

    expect(await probeProvider("say", {}, { platform: "linux", runTool })).toMatchObject({ ok: false, message: { key: "gw.skip.sayDarwin" } });
    expect(await probeProvider("say", {}, { platform: "darwin", runTool })).toMatchObject({ ok: true, message: { key: "probe.sayVoices", params: { count: 2 } } });
    expect(await probeProvider("say", {}, { platform: "darwin", runTool: async () => undefined })).toMatchObject({ ok: false, message: { key: "probe.toolMissing" } });

    expect(await probeProvider("whisper", {}, { runTool })).toMatchObject({ ok: false, message: { key: "gw.skip.whisper" } });
    expect(await probeProvider("whisper", { YS_WHISPER: "/bin/whisper", YS_WHISPER_MODEL: "/m.bin" }, { runTool, statFn, accessFn })).toMatchObject({
      ok: true,
      message: { key: "probe.whisperReady" },
    });
    expect(
      await probeProvider(
        "whisper",
        { YS_WHISPER: "/bin/whisper", YS_WHISPER_MODEL: "/m.bin" },
        { runTool: async () => undefined, statFn, accessFn },
      ),
    ).toMatchObject({ ok: false, message: { key: "probe.toolMissing" } });
    expect(
      await probeProvider(
        "whisper",
        { YS_WHISPER: "/bin/whisper", YS_WHISPER_MODEL: "/m.bin" },
        { runTool, statFn: async () => ({ isFile: () => false }), accessFn },
      ),
    ).toMatchObject({ ok: false, message: { key: "probe.whisperBadPath" } });
    expect(
      await probeProvider(
        "whisper",
        { YS_WHISPER: "/bin/whisper", YS_WHISPER_MODEL: "/m.bin" },
        { runTool, statFn, accessFn: async () => { throw new Error("EACCES"); } },
      ),
    ).toMatchObject({ ok: false, message: { key: "probe.whisperBadPath" } });
  });

  it("checks HTTP endpoints (comfyui, omniroute, elevenlabs, gemini) and local key providers", async () => {
    const okJson = (data: unknown) =>
      new Response(JSON.stringify(data), { status: 200, headers: { "content-type": "application/json" } });

    expect(await probeProvider("comfyui", {}, {})).toMatchObject({ ok: false, message: { key: "gw.skip.comfy" } });
    expect(await probeProvider("comfyui", { COMFYUI_URL: "http://10.0.0.2:8188" }, {})).toMatchObject({
      ok: false,
      message: { key: "api.config.remoteUrlDisabled" },
    });
    expect(
      await probeProvider(
        "comfyui",
        { COMFYUI_URL: "http://127.0.0.1:8188" },
        { fetchFn: vi.fn(async () => okJson({ system: {} })) as unknown as typeof fetch },
      ),
    ).toMatchObject({ ok: true, message: { key: "probe.httpOk", params: { status: 200 } } });
    expect(
      await probeProvider(
        "comfyui",
        { COMFYUI_URL: "http://127.0.0.1:8188" },
        { fetchFn: vi.fn(async () => new Response("err", { status: 503 })) as unknown as typeof fetch },
      ),
    ).toMatchObject({ ok: false, message: { key: "probe.httpFail", params: { detail: "HTTP 503" } } });

    expect(await probeProvider("omniroute", { OMNIROUTE_URL: "bad-url" }, {})).toMatchObject({
      ok: false,
      message: { key: "api.config.invalidUrl" },
    });
    const omniFetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
      expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer or-key");
      return new Response("not-json", { status: 200 });
    });
    expect(
      await probeProvider("omniroute", { OMNIROUTE_KEY: "or-key" }, { fetchFn: omniFetch as unknown as typeof fetch }),
    ).toMatchObject({ ok: true, message: { key: "probe.httpOk" } });
    expect(
      await probeProvider(
        "omniroute",
        {},
        { fetchFn: vi.fn(async () => { throw new Error("ECONNREFUSED sk-leak"); }) as unknown as typeof fetch },
      ),
    ).toMatchObject({ ok: false, message: { key: "probe.httpFail", params: { detail: "ECONNREFUSED [gizli]" } } });

    expect(await probeProvider("elevenlabs", {}, {})).toMatchObject({ ok: false, message: { key: "gw.skip.noKey" } });
    expect(
      await probeProvider(
        "elevenlabs",
        { ELEVENLABS_API_KEY: "el-1" },
        { fetchFn: vi.fn(async () => okJson({ tier: "pro", character_count: 250, character_limit: 1000 })) as unknown as typeof fetch },
      ),
    ).toMatchObject({ ok: true, message: { key: "probe.elevenlabsOk", params: { plan: "pro", remaining: 750 } } });
    expect(
      await probeProvider(
        "elevenlabs",
        { ELEVENLABS_API_KEY: "el-1" },
        { fetchFn: vi.fn(async () => okJson({})) as unknown as typeof fetch },
      ),
    ).toMatchObject({ ok: true, message: { key: "probe.elevenlabsOk", params: { plan: "?", remaining: 0 } } });

    expect(await probeProvider("gemini", {}, {})).toMatchObject({ ok: false, message: { key: "gw.skip.noKey" } });
    expect(
      await probeProvider(
        "gemini",
        { GEMINI_API_KEY: "gem-1" },
        { fetchFn: vi.fn(async () => okJson({ models: [{}, {}] })) as unknown as typeof fetch },
      ),
    ).toMatchObject({ ok: true, message: { key: "probe.geminiOk", params: { count: 2 } } });
    expect(
      await probeProvider(
        "gemini",
        { GEMINI_API_KEY: "gem-1" },
        { fetchFn: vi.fn(async () => okJson({})) as unknown as typeof fetch },
      ),
    ).toMatchObject({ ok: true, message: { key: "probe.geminiOk", params: { count: 0 } } });

    expect(await probeProvider("fal", {}, {})).toMatchObject({ ok: false, message: { key: "gw.skip.noKey" } });
    expect(await probeProvider("fal", { FAL_KEY: "k" }, {})).toMatchObject({ ok: true, status: "warn", message: { key: "probe.falLocal" } });

    expect(await probeProvider("anthropic", { ANTHROPIC_API_KEY: "sk-ant" }, {})).toMatchObject({ ok: true, message: { key: "probe.anthropicKey" } });
    expect(await probeProvider("anthropic", {}, { runTool: async () => "2.1.0" })).toMatchObject({ ok: true, message: { key: "probe.versionOk" } });
    expect(await probeProvider("anthropic", {}, { runTool: async () => undefined })).toMatchObject({ ok: false, message: { key: "probe.toolMissing" } });
  });

  it("checks browser, manim, latex, and ytdlp tools including default filesystem/exec paths", async () => {
    const dir = tempDir();
    const fakeBin = join(dir, "tool");
    writeFileSync(fakeBin, "x");

    expect(await probeProvider("browser", {}, {})).toMatchObject({ ok: true, status: "warn", message: { key: "probe.browserDefault" } });
    expect(
      await probeProvider("browser", { YS_BROWSER_EXECUTABLE: fakeBin }, { statFn: async () => ({ isFile: () => false }), accessFn: async () => {} }),
    ).toMatchObject({ ok: false, message: { key: "probe.toolMissing" } });
    expect(
      await probeProvider("browser", { YS_BROWSER_EXECUTABLE: fakeBin }, { statFn: async () => ({ isFile: () => true }), accessFn: async () => {} }),
    ).toMatchObject({ ok: true, message: { key: "probe.browserOk" } });
    // Varsayılan stat/access fonksiyonlarını çalıştırır (var olan ama çalıştırılamayan veya eksik dosya).
    expect(await probeProvider("browser", { YS_BROWSER_EXECUTABLE: join(dir, "missing") }, {})).toMatchObject({ ok: false });
    expect(await probeProvider("browser", { YS_BROWSER_EXECUTABLE: fakeBin }, {})).toMatchObject({ ok: false });

    const runTool = vi.fn(async () => "1.2.3");
    expect(await probeProvider("manim", {}, { platform: "win32", rootDir: dir, runTool })).toMatchObject({ ok: true });
    expect(await probeProvider("manim", {}, { platform: "linux", rootDir: dir, runTool: async () => undefined })).toMatchObject({ ok: false });
    expect(await probeProvider("latex", { LOCALAPPDATA: dir }, { platform: "win32", runTool })).toMatchObject({ ok: true });
    expect(await probeProvider("latex", { YS_LATEX_BIN: dir }, { platform: "win32", runTool })).toMatchObject({ ok: true });
    expect(await probeProvider("latex", { YS_LATEX_BIN: dir }, { platform: "darwin", runTool })).toMatchObject({ ok: true });
    expect(await probeProvider("latex", {}, { platform: "win32", runTool })).toMatchObject({ ok: true });
    expect(await probeProvider("latex", {}, { platform: "darwin", runTool: async () => undefined })).toMatchObject({ ok: false });
    expect(await probeProvider("ytdlp", { YS_YTDLP: "yt-dlp" }, { runTool })).toMatchObject({ ok: true });
    expect(await probeProvider("ytdlp", {}, { runTool: async () => undefined })).toMatchObject({ ok: false });

    // Varsayılan defaultRunTool'un hem başarılı (node --version) hem başarısız dalını sınar.
    expect(await probeProvider("ytdlp", { YS_YTDLP: process.execPath }, {})).toMatchObject({ ok: true });
    expect(await probeProvider("ytdlp", { YS_YTDLP: join(dir, "no-such-binary") }, {})).toMatchObject({ ok: false });
  });
});
