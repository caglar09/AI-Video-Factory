import { EventEmitter } from "node:events";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import { formatText } from "@ys/core";

const mocked = vi.hoisted(() => ({
  spawn: vi.fn(),
  execFile: vi.fn(),
}));

vi.mock("node:child_process", () => ({ spawn: mocked.spawn, execFile: mocked.execFile }));

import {
  SayTtsAdapter,
  createProvidersFromEnv,
  parseSayRate,
  rankProviders,
  selectSayVoice,
  validateSayVoice,
} from "../src/index.ts";

const ctx = { fetch: globalThis.fetch };
const WAV_STUB = new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0]);

function mockSaySuccess(onArgs?: (args: string[]) => void) {
  mocked.spawn.mockImplementation((_cmd: string, args: string[]) => {
    onArgs?.(args);
    const child = new EventEmitter() as EventEmitter & { stderr: PassThrough; kill: ReturnType<typeof vi.fn> };
    child.stderr = new PassThrough();
    child.kill = vi.fn();
    const outPath = args[args.indexOf("-o") + 1]!;
    writeFileSync(outPath, "AIFF_DATA");
    queueMicrotask(() => {
      child.stderr.end();
      child.emit("close", 0);
    });
    return child;
  });
  mocked.execFile.mockImplementation(
    (
      _cmd: string,
      args: string[],
      _opts: unknown,
      cb: (err: Error | null, res?: { stdout: string; stderr: string }) => void,
    ) => {
      const wavPath = args.at(-1)!;
      writeFileSync(wavPath, WAV_STUB);
      cb(null, { stdout: "", stderr: "" });
    },
  );
}

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("SayTtsAdapter yardımcıları", () => {
  it("ses adını doğrular ve dile göre seçer", () => {
    expect(validateSayVoice(" Samantha ")).toBe("Samantha");
    expect(validateSayVoice("Eddy (English (US))")).toBe("Eddy (English (US))");
    expect(() => validateSayVoice("-bad")).toThrow();
    expect(() => validateSayVoice("foo;rm")).toThrow();
    expect(selectSayVoice("en-US")).toBe("Samantha");
    expect(selectSayVoice("tr-TR")).toBe("Yelda");
    expect(selectSayVoice("de")).toBe("Samantha");
    expect(selectSayVoice(undefined)).toBe("Samantha");
    expect(selectSayVoice("tr", "Daniel")).toBe("Daniel");
  });

  it("konuşma hızını ayrıştırır ve sınırlar", () => {
    expect(parseSayRate(undefined)).toBeUndefined();
    expect(parseSayRate("   ")).toBeUndefined();
    expect(parseSayRate("180")).toBe(180);
    expect(parseSayRate("80")).toBe(80);
    expect(parseSayRate("400")).toBe(400);
    expect(() => parseSayRate("abc")).toThrow();
    expect(() => parseSayRate("79")).toThrow();
    expect(() => parseSayRate("401")).toThrow();
  });
});

describe("SayTtsAdapter önbellek ayarı", () => {
  it("ses veya hız verilince cacheSalt oluşur, yoksa tanımsız kalır", () => {
    expect(new SayTtsAdapter().cacheSalt).toBeUndefined();
    expect(new SayTtsAdapter({ voice: "Yelda" }).cacheSalt).toBe("v=Yelda;r=");
    expect(new SayTtsAdapter({ rate: "180" }).cacheSalt).toBe("v=;r=180");
  });
});

describe("SayTtsAdapter", () => {
  it("metni geçici dosyaya yazar, say + ffmpeg çalıştırır, WAV döndürür ve geçici klasörü siler", async () => {
    let capturedArgs: string[] = [];
    let capturedText = "";
    mockSaySuccess((args) => {
      capturedArgs = args;
      capturedText = readFileSync(args[args.indexOf("-f") + 1]!, "utf8");
    });

    const adapter = new SayTtsAdapter({ platform: "darwin", rate: "190" });
    expect(adapter).toMatchObject({
      id: "local:say",
      local: true,
      capabilities: ["tts"],
      qualityPrior: 0.6,
      verified: false,
      price: { unit: "free" },
    });
    expect(formatText("en", adapter.priceSource.note)).toContain("macOS built-in say");

    const res = await adapter.generate({ capability: "tts", quality: "standard", text: "-Merhaba dünya!", language: "tr-TR" }, ctx);
    expect(capturedText).toBe("-Merhaba dünya!");
    expect(capturedArgs).toEqual([
      "-f",
      expect.stringContaining("input.txt"),
      "-v",
      "Yelda",
      "-r",
      "190",
      "-o",
      expect.stringContaining("speech.aiff"),
    ]);
    expect(mocked.spawn).toHaveBeenCalledWith("say", capturedArgs, expect.objectContaining({ shell: false }));
    expect(mocked.execFile).toHaveBeenCalledWith(
      "ffmpeg",
      [
        "-y",
        "-v",
        "error",
        "-i",
        expect.stringContaining("speech.aiff"),
        "-ar",
        "44100",
        "-ac",
        "1",
        "-c:a",
        "pcm_s16le",
        expect.stringContaining("speech.wav"),
      ],
      expect.objectContaining({ windowsHide: true }),
      expect.any(Function),
    );
    expect(res.words).toBeUndefined();
    expect(res.files).toEqual([{ bytes: WAV_STUB, mimeType: "audio/wav" }]);
    expect(existsSync(capturedArgs[capturedArgs.indexOf("-f") + 1]!)).toBe(false);
  });

  it("hız verilmezse -r bayrağı eklemez ve varsayılan platformu kullanır", async () => {
    mockSaySuccess();
    const adapter = new SayTtsAdapter({ voice: "Daniel" });
    // Platform verilmediğinde process.platform okunur; test her işletim sisteminde macOS'taymış gibi koşar.
    const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
    Object.defineProperty(process, "platform", { ...platform, value: "darwin" });
    try {
      await adapter.generate({ capability: "tts", quality: "standard", text: "Hello", language: "en" }, ctx);
    } finally {
      Object.defineProperty(process, "platform", platform);
    }
    const args = mocked.spawn.mock.calls[0]![1] as string[];
    expect(args).not.toContain("-r");
    expect(args).toContain("Daniel");
  });

  it("videoda seçilen ses adı ortam ayarının önüne geçer", async () => {
    mockSaySuccess();
    const adapter = new SayTtsAdapter({ platform: "darwin", voice: "Daniel" });
    await adapter.generate({ capability: "tts", quality: "standard", text: "hi", voiceId: "Samantha", voicePinned: true }, ctx);
    await adapter.generate({ capability: "tts", quality: "standard", text: "hi", voiceId: "Samantha" }, ctx);
    await adapter.generate({ capability: "tts", quality: "standard", text: "hi", voicePinned: true }, ctx);
    expect(mocked.spawn.mock.calls.map((c) => (c[1] as string[])[3])).toEqual(["Samantha", "Daniel", "Daniel"]);
  });

  it("darwin dışı platform, eksik metin ve iptal durumlarında yerelleştirilmiş hata verir", async () => {
    const linux = new SayTtsAdapter({ platform: "linux" });
    await expect(linux.generate({ capability: "tts", quality: "standard", text: "hi" }, ctx)).rejects.toThrow("darwin");

    const mac = new SayTtsAdapter({ platform: "darwin" });
    await expect(mac.generate({ capability: "tts", quality: "standard", text: "   " }, ctx)).rejects.toThrow("metin gerekli");

    const ac = new AbortController();
    ac.abort();
    await expect(mac.generate({ capability: "tts", quality: "standard", text: "hi" }, { ...ctx, signal: ac.signal })).rejects.toThrow("iptal");
  });

  it("say komutu eksik, bilinmeyen ses, genel hata, zaman aşımı ve ffmpeg hatalarını yakalar", async () => {
    const mac = new SayTtsAdapter({ platform: "darwin" });

    // ENOENT (ardından close ve yinelenen error gelse bile yok sayılır)
    mocked.spawn.mockImplementationOnce(() => {
      const child = new EventEmitter() as EventEmitter & { stderr: PassThrough; kill: ReturnType<typeof vi.fn> };
      child.stderr = new PassThrough();
      child.kill = vi.fn();
      queueMicrotask(() => {
        child.emit("error", Object.assign(new Error("not found"), { code: "ENOENT" }));
        child.emit("close", 1);
      });
      return child;
    });
    await expect(mac.generate({ capability: "tts", quality: "standard", text: "hi" }, ctx)).rejects.toThrow("bulunamadı");

    // Diğer spawn hatası
    mocked.spawn.mockImplementationOnce(() => {
      const child = new EventEmitter() as EventEmitter & { stderr: PassThrough; kill: ReturnType<typeof vi.fn> };
      child.stderr = new PassThrough();
      child.kill = vi.fn();
      queueMicrotask(() => child.emit("error", Object.assign(new Error("perm"), { code: "EACCES" })));
      return child;
    });
    await expect(mac.generate({ capability: "tts", quality: "standard", text: "hi" }, ctx)).rejects.toThrow("perm");

    // Bilinmeyen ses
    mocked.spawn.mockImplementationOnce(() => {
      const child = new EventEmitter() as EventEmitter & { stderr: PassThrough; kill: ReturnType<typeof vi.fn> };
      child.stderr = new PassThrough();
      child.kill = vi.fn();
      queueMicrotask(() => {
        child.stderr.write('Voice "NoSuchVoice" not found.\n');
        child.stderr.end();
        child.emit("close", 1);
      });
      return child;
    });
    await expect(
      new SayTtsAdapter({ platform: "darwin", voice: "NoSuchVoice" }).generate({ capability: "tts", quality: "standard", text: "hi" }, ctx),
    ).rejects.toThrow("Bilinmeyen macOS say sesi");

    // Genel çıkış kodu + stderr sınırı aşımı
    mocked.spawn.mockImplementationOnce(() => {
      const child = new EventEmitter() as EventEmitter & { stderr: PassThrough; kill: ReturnType<typeof vi.fn> };
      child.stderr = new PassThrough();
      child.kill = vi.fn();
      queueMicrotask(() => {
        child.stderr.write("x".repeat(20_000));
        child.stderr.end();
        child.emit("close", 2);
      });
      return child;
    });
    await expect(mac.generate({ capability: "tts", quality: "standard", text: "hi" }, ctx)).rejects.toThrow("exit 2");

    // Genel çıkış kodu (stderr dolu)
    mocked.spawn.mockImplementationOnce(() => {
      const child = new EventEmitter() as EventEmitter & { stderr: PassThrough; kill: ReturnType<typeof vi.fn> };
      child.stderr = new PassThrough();
      child.kill = vi.fn();
      queueMicrotask(() => {
        child.stderr.write("audio device error");
        child.stderr.end();
        child.emit("close", 1);
      });
      return child;
    });
    await expect(mac.generate({ capability: "tts", quality: "standard", text: "hi" }, ctx)).rejects.toThrow("audio device error");

    // ffmpeg eksik (ENOENT) ve genel ffmpeg hatası
    mockSaySuccess();
    mocked.execFile.mockImplementationOnce((_c: string, _a: string[], _o: unknown, cb: (err: Error) => void) => {
      cb(Object.assign(new Error("spawn ffmpeg ENOENT"), { code: "ENOENT" }));
    });
    await expect(mac.generate({ capability: "tts", quality: "standard", text: "hi" }, ctx)).rejects.toThrow("FFmpeg'i kurun");

    mockSaySuccess();
    mocked.execFile.mockImplementationOnce((_c: string, _a: string[], _o: unknown, cb: (err: Error) => void) => {
      cb(new Error("ffmpeg boom"));
    });
    await expect(mac.generate({ capability: "tts", quality: "standard", text: "hi" }, ctx)).rejects.toThrow("ffmpeg boom");
  });

  it("çalışma sırasında abort ve zaman aşımını yönetir", async () => {
    const mac = new SayTtsAdapter({ platform: "darwin" });
    const ac = new AbortController();
    mocked.spawn.mockImplementationOnce(() => {
      const child = new EventEmitter() as EventEmitter & { stderr: PassThrough; kill: ReturnType<typeof vi.fn> };
      child.stderr = new PassThrough();
      child.kill = vi.fn(() => {
        child.emit("error", new Error("killed"));
        child.emit("close", null);
      });
      queueMicrotask(() => ac.abort());
      return child;
    });
    await expect(mac.generate({ capability: "tts", quality: "standard", text: "hi" }, { ...ctx, signal: ac.signal })).rejects.toThrow("iptal");

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let onSpawn!: () => void;
    const spawned = new Promise<void>((r) => { onSpawn = r; });
    mocked.spawn.mockImplementationOnce(() => {
      const child = new EventEmitter() as EventEmitter & { stderr: PassThrough; kill: ReturnType<typeof vi.fn> };
      child.stderr = new PassThrough();
      child.kill = vi.fn();
      onSpawn();
      return child;
    });
    const pending = mac.generate({ capability: "tts", quality: "standard", text: "hi" }, ctx);
    await spawned;
    const assertion = expect(pending).rejects.toThrow("zaman aşımına");
    await vi.advanceTimersByTimeAsync(120_000);
    await assertion;
  });

  it("router içinde $0 olarak sıralanır, premium seviyede ücretli sağlayıcılar seçilir", () => {
    const { providers } = createProvidersFromEnv(
      { YS_TTS_LOCAL: "say", GEMINI_API_KEY: "g", ELEVENLABS_API_KEY: "e" } as unknown as NodeJS.ProcessEnv,
      undefined,
      undefined,
      "darwin",
    );
    const standard = rankProviders(providers, { capability: "tts", quality: "standard", text: "hello" }, { tier: "standard" });
    expect(standard.find((r) => r.adapter.id === "local:say")?.estimateMicros).toBe(0);

    const premium = rankProviders(providers, { capability: "tts", quality: "standard", text: "hello", voiceId: "v" }, { tier: "premium" });
    expect(premium[0]?.adapter.id).toBe("elevenlabs:tts");
    expect(premium.some((r) => r.adapter.id === "local:say")).toBe(false);
  });
});
