import { createSeries } from "@ys/pipeline/light";
import { acquireLock } from "@ys/pipeline/light";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CharacterIdentityCard, msg, STYLE_AUTO, STYLE_CUSTOM, STYLE_PACK_IDS, trText } from "@ys/core";
import { addGalleryItem, approvalDigest, CharacterRepository, EpisodeRepo, type EpisodeInput, type EpisodeState } from "@ys/pipeline/light";
import { FsAssetStore, putJson } from "@ys/storage";
import { putReadyCard } from "../../../packages/pipeline/test/card-fixtures.ts";

/** FFmpeg çalıştırılmaz: sahte execFile istenen çıktı dosyasını yazar. */
const ffmpeg = vi.hoisted(() => ({ calls: [] as string[][] }));
vi.mock("node:child_process", async (orig) => ({
  ...(await orig<object>()),
  execFile: (cmd: string, args: string[], cb: (e: Error | null, out: { stdout: string; stderr: string }) => void) => {
    ffmpeg.calls.push([cmd, ...args]);
    writeFileSync(args.at(-1)!, `sahte ${cmd}`);
    cb(null, { stdout: "", stderr: "" });
  },
}));
// @ys/pipeline'ın ağır kısmı (Remotion, Agent SDK) yüklenmez; CLI'ın kullandığı saf yardımcılar gerçektir.
vi.mock("@ys/pipeline", async () => {
  // Hazır sese geçiş gerçeğiyle sınanır (ajan ve TTS çağırmaz); `vi.fn` yalnız bir testte günlüğünü taklit etmek için.
  const actions = await import("../../../packages/pipeline/src/version-actions.ts");
  return {
    ...(await import("@ys/pipeline/light")),
    ...(await import("../../../packages/pipeline/src/timing.ts")),
    useVoice: vi.fn(actions.useVoice),
  };
});

const { episodeCommand, positive, renderDemo } = await import("../src/episode.ts");

type Pipeline = Parameters<typeof episodeCommand>[0];

const base = (over: Partial<EpisodeState> = {}): EpisodeState =>
  ({
    id: "e1",
    createdAt: "t",
    input: { topic: "Fatih", lang: "tr", targetSec: 180, tier: "economy", aiClipRatio: 0, budgetUsd: 10, width: 1920, height: 1080, fps: 30 },
    done: {},
    agentCostUsd: 0.12345,
    ...over,
  }) as EpisodeState;

/** Sahte pipeline: durumları bellekte tutar, çağrıları kaydeder. */
function fakePipeline(initial: EpisodeState[] = []) {
  const states = new Map(initial.map((s) => [s.id, structuredClone(s)]));
  const calls = { footage: [] as { input: EpisodeInput; files: { name: string; path: string }[] }[], create: [] as EpisodeInput[], run: [] as [string, unknown][], saved: [] as EpisodeState[], previewed: [] as string[], audited: [] as string[], youtube: [] as EpisodeInput[], shorts: [] as [string, string[], unknown][], motion: [] as { input: EpisodeInput; files: { name: string; path: string }[] }[] };
  const pipeline = {
    create: async (input: EpisodeInput) => {
      calls.create.push(input);
      const s = base({ id: `yeni-${calls.create.length}`, input });
      states.set(s.id, s);
      return s;
    },
    createYoutube: async (input: EpisodeInput) => {
      calls.youtube.push(input);
      return base({ id: "analiz-1", input });
    },
    createYoutubeShorts: async (id: string, picks: string[], opts: unknown) => {
      calls.shorts.push([id, picks, opts]);
      return picks.map((p) => {
        const s = base({ id: `short-${p}` });
        states.set(s.id, s);
        return s;
      });
    },
    createMotion: async (input: EpisodeInput, files: { name: string; path: string }[]) => {
      calls.motion.push({ input, files });
      return base({ id: "film-1", input });
    },
    createFootage: async (input: EpisodeInput, files: { name: string; path: string }[]) => {
      calls.footage.push({ input, files });
      return base({ id: "footage-1", input });
    },
    load: async (id: string) => {
      const s = states.get(id);
      if (!s) throw new Error(`Bölüm bulunamadı: ${id}`);
      return s;
    },
    save: async (s: EpisodeState) => {
      calls.saved.push(structuredClone(s));
      states.set(s.id, s);
    },
    run: async (id: string, opts: unknown) => {
      calls.run.push([id, opts]);
      return states.get(id)!;
    },
    previewConcept: async (id: string) => {
      calls.previewed.push(id);
      return states.get(id)!;
    },
    motionTrial: async (id: string) => {
      calls.previewed.push(`trial:${id}`);
      return states.get(id)!;
    },
    auditRender: async (id: string) => {
      calls.audited.push(id);
      return states.get(id)!;
    },
  };
  return { pipeline: pipeline as unknown as Pipeline, calls, states };
}

let out: string[] = [];
beforeEach(() => {
  out = [];
  ffmpeg.calls = [];
  vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => void out.push(a.map(String).join(" ")));
});
afterEach(() => vi.restoreAllMocks());

it("audits an existing episode separately and reports incomplete measurements as an error", async () => {
  const state = base({ render: { path: "main.mp4", at: "t", audit: { status: "complete", at: "now", findingsCount: 1, findings: [], checks: [] } } });
  const h = fakePipeline([state]);
  await episodeCommand(h.pipeline, "audit", state.id, {});
  expect(h.calls.audited).toEqual([state.id]);
  expect(h.calls.run).toEqual([]);
  h.states.get(state.id)!.render!.audit!.status = "incomplete";
  await expect(episodeCommand(h.pipeline, "audit", state.id, {})).rejects.toThrow("Video denetimi tamamlanamadı");
  await expect(episodeCommand(h.pipeline, "audit", undefined, {})).rejects.toThrow("bölüm kimliği");
});

it("starts a script-only rewrite only on the explicit subcommand", async () => {
  const rewriteScript = vi.fn(async () => base());
  const pipeline = { rewriteScript } as unknown as Pipeline;
  await episodeCommand(pipeline, "rewrite-script", "e1", {});
  expect(rewriteScript).toHaveBeenCalledWith("e1", expect.any(AbortSignal), undefined);
  await episodeCommand(pipeline, "rewrite-script", "e1", { note: "Daha merak uyandıran bir giriş" });
  expect(rewriteScript).toHaveBeenLastCalledWith("e1", expect.any(AbortSignal), "Daha merak uyandıran bir giriş");
  await expect(episodeCommand(pipeline, "rewrite-script", undefined, {})).rejects.toThrow("bölüm kimliği");
});

it("changes the language and writes the script again", async () => {
  const setLang = vi.fn(async () => base());
  const pipeline = { setLang } as unknown as Pipeline;
  await episodeCommand(pipeline, "set-lang", "e1", { value: "de" });
  expect(setLang).toHaveBeenCalledWith("e1", "de", expect.any(AbortSignal));
  await expect(episodeCommand(pipeline, "set-lang", "e1", {})).rejects.toThrow("Kullanım: episode set-lang");
  await expect(episodeCommand(pipeline, "set-lang", undefined, { value: "de" })).rejects.toThrow("Kullanım: episode set-lang");
});

it("runs voice-only analysis and fails incomplete measurement without starting generation", async () => {
  const state = base({ voiceAudit: { status: "complete", at: "now", fingerprint: "f", scenes: 1, findingsCount: 1, findings: [] } });
  const auditVoice = vi.fn(async () => state), pipeline = { auditVoice } as unknown as Pipeline;
  await episodeCommand(pipeline, "audit-voice", state.id, {}); expect(auditVoice).toHaveBeenCalledWith(state.id);
  state.voiceAudit!.status = "incomplete";
  await expect(episodeCommand(pipeline, "audit-voice", state.id, {})).rejects.toThrow("Konuşma denetimi tamamlanamadı");
  await expect(episodeCommand(pipeline, "audit-voice", undefined, {})).rejects.toThrow("bölüm kimliği");
});

it("routes --short to the Short audit and checks its status instead of the main video", async () => {
  const state = base({ short: { path: "short.mp4", at: "t", title: "Short", scenes: [], sec: 6, audit: { status: "complete", at: "now", findingsCount: 1, findings: [], checks: [] } } });
  const auditRender = vi.fn(async (_id: string, _target?: string) => state);
  const pipeline = { auditRender } as unknown as Pipeline;
  await episodeCommand(pipeline, "audit", state.id, { short: true });
  expect(auditRender).toHaveBeenCalledWith(state.id, "short");
  state.short!.audit!.status = "incomplete";
  await expect(episodeCommand(pipeline, "audit", state.id, { short: true })).rejects.toThrow("Video denetimi tamamlanamadı");
});

it("compares an existing render without starting generation and fails visibly for incomplete results", async () => {
  const state = base({ render: { path: "main.mp4", at: "t", styleComparison: { status: "complete", at: "now", compared: 1, eligible: 1, excludedArchive: 0, findings: [] } } });
  const compareStyle = vi.fn(async () => state);
  const pipeline = { compareStyle } as unknown as Pipeline;
  await episodeCommand(pipeline, "compare-style", state.id, {});
  expect(compareStyle).toHaveBeenCalledWith(state.id);
  state.render!.styleComparison!.status = "incomplete";
  await expect(episodeCommand(pipeline, "compare-style", state.id, {})).rejects.toThrow("Stil karşılaştırması tamamlanamadı");
  await expect(episodeCommand(pipeline, "compare-style", undefined, {})).rejects.toThrow("bölüm kimliği");
});

describe("positive", () => {
  it("virgüllü ondalığı kabul eder, sıfır/negatif/sayı olmayanı reddeder", () => {
    expect(positive("--budget", "2,5")).toBe(2.5);
    expect(positive("--budget", 3)).toBe(3);
    for (const v of ["0", "-1", "$5", "abc", ""]) expect(() => positive("--budget", v)).toThrow("--budget pozitif bir sayı olmalı (ör. 2.5)");
  });
});

describe("YouTube analizi ve Short'ları", () => {
  it("yazı tipi seçimini katalog kimliğiyle bölüme yazar; yanlış ad ve YouTube reddedilir", async () => {
    const { pipeline, calls } = fakePipeline();
    await episodeCommand(pipeline, "new", undefined, { topic: "Kahve", headingFont: "Lora", captionFont: " inter ", captionLook: "bold" });
    expect(calls.create[0]!.fontChoice).toEqual({ heading: "lora", body: "inter", captionLook: "bold" });
    await episodeCommand(pipeline, "new", undefined, { topic: "Kahve" });
    expect("fontChoice" in calls.create[1]!).toBe(false);
    await episodeCommand(pipeline, "new", undefined, { film: true, topic: "Derleme", captionLook: "plain" });
    expect(calls.motion[0]!.input.fontChoice).toEqual({ captionLook: "plain" });
    await episodeCommand(pipeline, "new", undefined, { footage: ["a.mp4"], headingFont: "oswald" });
    expect(calls.footage[0]!.input.fontChoice).toEqual({ heading: "oswald" });
    await expect(episodeCommand(pipeline, "new", undefined, { topic: "Kahve", headingFont: "yok-boyle-yuz" })).rejects.toThrow("Katalogda böyle bir yazı tipi yok");
    await expect(episodeCommand(pipeline, "new", undefined, { youtube: "dQw4w9WgXcQ", captionLook: "bold" })).rejects.toThrow("--youtube ile yazı tipi seçilemez");
    expect(calls.create).toHaveLength(2);
  });

  it("new --youtube: adres doğrulanır, varsayılanlar ve bayraklar", async () => {
    const { pipeline, calls } = fakePipeline();
    await episodeCommand(pipeline, "new", undefined, { youtube: "https://youtu.be/dQw4w9WgXcQ" });
    expect(calls.youtube[0]).toEqual({
      topic: "YouTube",
      lang: "tr",
      targetSec: 60,
      tier: "economy",
      aiClipRatio: 0,
      autoApprove: true,
      captions: true,
      qa: true,
      youtube: { videoId: "dQw4w9WgXcQ", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", count: 6, minSec: 20, maxSec: 60 },
      width: 1080,
      height: 1920,
      fps: 30,
    });
    expect(out).toEqual(["analiz-1"]);
    await episodeCommand(pipeline, "new", undefined, { youtube: "dQw4w9WgXcQ", topic: " Sohbet ", count: "3", min: "30", max: "90", noTranscribe: true, manual: true, noQa: true, noCaptions: true, lang: "en", tier: "premium", budget: "1" });
    expect(calls.youtube[1]).toMatchObject({ topic: "Sohbet", lang: "en", tier: "premium", budgetUsd: 1, autoApprove: false, qa: false, captions: false, youtube: { count: 3, minSec: 30, maxSec: 90, transcribe: false } });
    await expect(episodeCommand(pipeline, "new", undefined, { youtube: "dQw4w9WgXcQ", count: "0" })).rejects.toThrow("--count pozitif");
    await expect(episodeCommand(pipeline, "new", undefined, { youtube: "vimeo.com/1" })).rejects.toThrow("Geçerli bir YouTube video adresi değil");
  });

  it("shorts: adaylardan bölümler; incelemesizse hemen çalışır; kullanım hatası", async () => {
    const { pipeline, calls } = fakePipeline();
    await episodeCommand(pipeline, "shorts", "analiz-1", { candidates: " c1, ,c3 ", noMusic: true });
    expect(calls.shorts[0]).toEqual(["analiz-1", ["c1", "c3"], { review: false, music: false }]);
    expect(calls.run.map((r) => r[0])).toEqual(["short-c1", "short-c3"]);
    expect(out.slice(0, 2)).toEqual(["short-c1", "short-c3"]);
    await episodeCommand(pipeline, "shorts", "analiz-1", { candidates: "c2", review: true });
    expect(calls.shorts[1]).toEqual(["analiz-1", ["c2"], { review: true }]);
    expect(calls.run).toHaveLength(2);
    await expect(episodeCommand(pipeline, "shorts", "analiz-1", {})).rejects.toThrow("Kullanım: episode shorts");
    await expect(episodeCommand(pipeline, "shorts", undefined, { candidates: "c1" })).rejects.toThrow("Kullanım: episode shorts");
  });

  it("show analiz raporunu, adayların yerini ve üretilen Short'ları yazar", async () => {
    const report = {
      scenes: [{}],
      cuts: [],
      moments: [],
      candidates: [
        { id: "c1", title: "Soru", hook: "", why: "", score: 9, mood: "warm", durationMs: 25_000, segments: [{ fromMs: 30_000, toMs: 55_000, focusX: 0.5, fit: "cover" }] },
        { id: "c2", title: "Final", hook: "", why: "", score: 6, mood: "warm", durationMs: 40_000, segments: [{ fromMs: 3_800_000, toMs: 3_840_000, focusX: 0.5, fit: "cover" }] },
      ],
    };
    const state = base({ id: "analiz-1", youtube: { report, shorts: [{ candidate: "c2", episodeId: "short-x" }] } as never });
    const { pipeline } = fakePipeline([state, base({ id: "bos", youtube: { report: { ...report, candidates: [] } } as never })]);
    await episodeCommand(pipeline, "show", "analiz-1", {});
    expect(out).toContain("Analiz:  1 sahne, 0 kesim önerisi, 2 Short adayı");
    expect(out).toContain("  c1 [9/10] Soru (25 sn: 0:30–0:55)");
    expect(out).toContain("  c2 [6/10] Final (40 sn: 1:03:20–1:04:00) → short-x");
    expect(out).toContain("  Short üret: pnpm ys episode shorts analiz-1 --candidates c1");
    // Silinmiş Short'un adayı "üretildi" görünmez, yeniden üretilmesi önerilir.
    out = [];
    await episodeCommand(pipeline, "show", "analiz-1", {}, { get: async () => undefined } as never);
    expect(out.some((l) => l.includes("→ short-x"))).toBe(false);
    expect(out).toContain("  c2 [6/10] Final (40 sn: 1:03:20–1:04:00)");
    out = [];
    await episodeCommand(pipeline, "show", "bos", {});
    expect(out.some((l) => l.startsWith("  Short üret"))).toBe(false);
  });
});

describe("episode new --film", () => {
  it("yatay film: varsayılan 30 sn, anlatım kapalı; renkler kırpılır, görseller dosya olarak gider", async () => {
    const { pipeline, calls } = fakePipeline();
    await episodeCommand(pipeline, "new", undefined, { film: true, topic: "  Hızlı derleme ", color: [" #2563eb ", "  "], asset: ["logo.png", "ekran.jpg"] });
    expect(calls.motion[0]).toEqual({
      input: {
        topic: "Hızlı derleme",
        lang: "tr",
        targetSec: 30,
        tier: "economy",
        aiClipRatio: 0,
        voiceId: undefined,
        autoApprove: true,
        captions: true,
        qa: true,
        motion: { colors: ["#2563eb"], images: [], narration: false },
        width: 1920,
        height: 1080,
        fps: 30,
      },
      files: [
        { name: "logo.png", path: "logo.png" },
        { name: "ekran.jpg", path: "ekran.jpg" },
      ],
    });
    expect(out).toEqual(["film-1"]);
  });

  it("dikey, anlatımlı, bütün bayraklar; görselsiz ve renksiz; brif zorunlu", async () => {
    const { pipeline, calls } = fakePipeline();
    await episodeCommand(pipeline, "new", undefined, { film: true, topic: "Brif", vertical: true, narration: true, sec: "45.4", lang: "en", tier: "premium", budget: "2", voice: "v", manual: true, noCaptions: true, noQa: true });
    expect(calls.motion[0]).toEqual({
      input: expect.objectContaining({ targetSec: 45, lang: "en", tier: "premium", budgetUsd: 2, voiceId: "v", autoApprove: false, captions: false, qa: false, width: 1080, height: 1920, motion: { colors: [], images: [], narration: true } }),
      files: [],
    });
    await expect(episodeCommand(pipeline, "new", undefined, { film: true })).rejects.toThrow("--topic gerekli");
    await expect(episodeCommand(pipeline, "new", undefined, { film: true, topic: "   " })).rejects.toThrow("--topic gerekli");
    await expect(episodeCommand(pipeline, "new", undefined, { film: true, topic: "x", sec: "0" })).rejects.toThrow("--sec pozitif");
  });

  it("show film özetini, temsili veri işaretini ve denetim bulgularını yazar; zamanlanmış film önce gelir", async () => {
    const scene = (id: string, over: object = {}) => ({ id, language: "kinetic", beats: 4, pace: "beat", transition: "cut", camera: "still", ground: "ground", hit: "none", narration: "", kinetic: { lines: ["Hızlı"], mode: "slam" }, ...over });
    const film = { title: "F", bpm: 120, route: "hybrid", type: "clear", palette: { ground: "#ffffff", ink: "#000000", accent: "#2563eb", alt: "#dbeafe" }, sections: [{ name: "hook", bars: 1, energy: 7 }, { name: "resolve", bars: 1, energy: 3 }], scenes: [scene("m1")] };
    const timed = { ...film, scenes: [scene("m1", { beats: 8, transition: "whip", camera: "punch" }), scene("m2", { language: "data", illustrative: true, kinetic: undefined, data: { chart: "count", title: "Hız", points: [], count: { to: 9, from: 0, decimals: 0, prefix: "", suffix: "×" } } })] };
    const lint = [
      { kind: "gap", sceneId: "m1", atSec: 1.5, detail: "boş" },
      { kind: "hook", atSec: 0, detail: "kanca yok" },
    ];
    const { pipeline } = fakePipeline([base({ id: "film", motionFilm: film, motionTimed: timed, motionLint: lint } as never), base({ id: "taslak", motionFilm: film } as never)]);
    await episodeCommand(pipeline, "show", "film", {});
    expect(out).toContain("Film:    2 sahne, 120 BPM, 6.0 sn; ritim: hook 1 · resolve 1");
    expect(out).toContain("  m1 8 vuruş whip/punch: kinetic: Hızlı");
    expect(out).toContain("  m2 4 vuruş cut/still [temsili veri]: data: Hız");
    expect(out).toContain("  ⚠ gap m1 @1.5s: boş");
    expect(out).toContain("  ⚠ hook @0s: kanca yok");
    out = [];
    await episodeCommand(pipeline, "show", "taslak", {});
    expect(out).toContain("Film:    1 sahne, 120 BPM, 2.0 sn; ritim: hook 1 · resolve 1");
    expect(out.some((l) => l.includes("⚠"))).toBe(false);
  });
});

describe("episode new --footage", () => {
  it("dikey footage bölümü: varsayılan 30 sn, anlatım ve döküm açık, yazılar kırpılır", async () => {
    const { pipeline, calls } = fakePipeline();
    await episodeCommand(pipeline, "new", undefined, { footage: ["a.mp4", "b.jpg"], overlay: [" Bir ", "  "] });
    expect(calls.footage[0]).toEqual({
      input: {
        topic: "Short",
        lang: "tr",
        targetSec: 30,
        tier: "economy",
        aiClipRatio: 0,
        voiceId: undefined,
        autoApprove: true,
        captions: true,
        qa: true,
        footage: { sources: [], narration: true, transcribe: true, texts: ["Bir"] },
        width: 1080,
        height: 1920,
        fps: 30,
      },
      files: [
        { name: "a.mp4", path: "a.mp4" },
        { name: "b.jpg", path: "b.jpg" },
      ],
    });
    expect(out).toEqual(["footage-1"]);
  });

  it("bütün footage bayrakları", async () => {
    const { pipeline, calls } = fakePipeline();
    await episodeCommand(pipeline, "new", undefined, { footage: ["a.mp4"], sec: "45.4", topic: " Tatil ", lang: "en", tier: "premium", budget: "2", voice: "v", manual: true, noCaptions: true, noNarration: true, noTranscribe: true, noQa: true });
    expect(calls.footage[0]!.input).toMatchObject({ qa: false, topic: "Tatil", lang: "en", targetSec: 45, tier: "premium", budgetUsd: 2, voiceId: "v", autoApprove: false, captions: false, footage: { narration: false, transcribe: false, texts: [] } });
    await expect(episodeCommand(pipeline, "new", undefined, { footage: ["a.mp4"], sec: "0" })).rejects.toThrow("--sec pozitif");
  });
});

describe("episode new", () => {
  it("varsayılanlarla oluşturur ve kimliği basar", async () => {
    const { pipeline, calls } = fakePipeline();
    await episodeCommand(pipeline, "new", undefined, { topic: "Kuşatma", series: "   " });
    expect(calls.create[0]).toEqual({
      topic: "Kuşatma",
      lang: "tr",
      targetSec: 180,
      tier: "economy",
      aiClipRatio: 0,
      motionMode: undefined,
      styleHint: undefined,
      voiceId: undefined,
      autoApprove: true,
      qa: true,
      realism: true,
      sideViews: false,
      reverseViews: true,
      setDressing: true,
      captions: true,
      lineStyle: undefined,
      stylePack: STYLE_AUTO,
      series: undefined,
      width: 1920,
      height: 1080,
      fps: 30,
    });
    expect(out).toEqual(["yeni-1"]);
  });

  it("tüm bayraklar", async () => {
    const { pipeline, calls } = fakePipeline();
    await episodeCommand(pipeline, "new", undefined, {
      topic: "T",
      lang: "en",
      minutes: "1,5",
      budget: "4",
      tier: "premium",
      clips: "0.5",
      motion: "vector",
      style: "noir",
      voice: "v1",
      manual: true,
      noQa: true,
      noRealism: true,
      sideViews: true,
      world: true,
      noCaptions: true,
      presenter: " abcdef ",
      with: "x1, ,x2",
      card: " k1,, k2 ",
      line: "ink",
      stylePack: STYLE_PACK_IDS[0],
      series: " Seri ",
      vertical: true,
    });
    expect(calls.create[0]).toMatchObject({ lang: "en", targetSec: 90, budgetUsd: 4, tier: "premium", aiClipRatio: 0.5, motionMode: "vector", styleHint: "noir", voiceId: "v1", autoApprove: false, qa: false, realism: false, sideViews: true, world: true, captions: false, presenter: "abcdef", bankCast: ["x1", "x2"], cardCharacters: ["k1", "k2"], lineStyle: "ink", stylePack: STYLE_PACK_IDS[0], series: "Seri", width: 1080, height: 1920 });
    await episodeCommand(pipeline, "new", undefined, { topic: "T", stylePack: STYLE_CUSTOM, motion: "still", world: true });
    expect(calls.create[1]).toMatchObject({ stylePack: STYLE_CUSTOM, motionMode: "still" });
    // 3D sahne yalnız vektör modunda.
    expect(calls.create[1]).not.toHaveProperty("world");
    await episodeCommand(pipeline, "new", undefined, { topic: "T", stylePack: STYLE_AUTO, motion: "animated" });
    await episodeCommand(pipeline, "new", undefined, { topic: "T", motion: "mixed" });
    expect(calls.create.map((c) => c.motionMode)).toEqual(["vector", "still", "animated", "mixed"]);
  });

  it("--scene-image galeri resmini ve isteğe bağlı notunu girdiye yazar; özet yerleştiği çekimleri gösterir", async () => {
    const { pipeline, calls } = fakePipeline([base({ id: "e1", input: { ...base().input, sceneImages: [{ itemId: "x" }] }, shotImages: { "s1-sh2": {} as never } }), base({ id: "e2", input: { ...base().input, sceneImages: [{ itemId: "x" }] } })]);
    const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-scene-")));
    const add = () => addGalleryItem(store, new Uint8Array([1]), { media: "image", mimeType: "image/png", source: { kind: "photo", projectId: "p", workId: "w", stage: "generate" }, characterIds: [], tags: [] });
    const [a, b] = [await add(), await add()];
    await episodeCommand(pipeline, "new", undefined, { topic: "T", sceneImage: [a.id, `${b.id}=sonda, 2=son`] }, store);
    expect(calls.create[0]!.sceneImages).toEqual([{ itemId: a.id }, { itemId: b.id, note: "sonda, 2=son" }]);
    await expect(episodeCommand(pipeline, "new", undefined, { topic: "T", sceneImage: ["yok"] }, store)).rejects.toThrow();
    const lines: string[] = [];
    const log = vi.spyOn(console, "log").mockImplementation((line: string) => { lines.push(line); });
    await episodeCommand(pipeline, "show", "e1", {});
    await episodeCommand(pipeline, "show", "e2", {});
    log.mockRestore();
    expect(lines.filter((l) => l.startsWith("Hazır resim"))).toEqual(["Hazır resim: 1  →  s1-sh2", "Hazır resim: 1"]);
  });

  it("--look hareketi, stili ve denetimi seçer; --motion ve --clips verilirse onlar kazanır", async () => {
    const { pipeline, calls } = fakePipeline();
    const create = async (args: Record<string, unknown>) => {
      await episodeCommand(pipeline, "new", undefined, { topic: "T", ...args });
      return calls.create.at(-1)!;
    };
    expect(await create({ look: "realistic", noQa: true })).toMatchObject({ look: "realistic", motionMode: "animated", stylePack: "photoreal-cinematic", qa: true, aiClipRatio: 0.2 });
    expect(await create({ look: "animation", noQa: true, stylePack: STYLE_PACK_IDS[0] })).toMatchObject({ look: "animation", motionMode: "mixed", stylePack: STYLE_PACK_IDS[0], qa: false });
    expect(await create({ look: "animation", clips: "0.5", motion: "still", motionBrief: " yavaş " })).toMatchObject({ motionMode: "still", aiClipRatio: 0.5, motionBrief: "yavaş" });
    expect(await create({ look: "drawing", world: true })).toMatchObject({ motionMode: "vector", world: true });
    await expect(create({ look: "sulu boya" })).rejects.toThrow("--look animation|drawing|realistic");
    await expect(create({ look: "realistic", stylePack: "flat-explainer" })).rejects.toThrow(/gerçekçi/i);
    await expect(create({ look: "drawing", motionBrief: "yolculuk" })).rejects.toThrow();
    for (const kind of [{ film: true }, { footage: ["a.mp4"] }, { youtube: "https://youtu.be/x" }]) await expect(create({ ...kind, motionBrief: "yolculuk" })).rejects.toThrow();
    for (const kind of [{ film: true }, { footage: ["a.mp4"] }, { youtube: "https://youtu.be/x" }]) await expect(create({ ...kind, sceneImage: ["x"] })).rejects.toThrow(/konudan/);
    expect(calls.create).toHaveLength(4);
  });

  it("geçersiz girdiler bölüm oluşturmadan reddedilir", async () => {
    const { pipeline, calls } = fakePipeline();
    const bad: [Record<string, unknown>, string | RegExp][] = [
      [{}, "--topic gerekli"],
      [{ topic: "T", minutes: "0" }, "--minutes pozitif"],
      [{ topic: "T", budget: "abc" }, "--budget pozitif"],
      [{ topic: "T", clips: "1.5" }, "--clips 0 ile 1 arasında olmalı"],
      [{ topic: "T", clips: "-0.1" }, "--clips 0 ile 1 arasında olmalı"],
      [{ topic: "T", clips: "x" }, "--clips 0 ile 1 arasında olmalı"],
      [{ topic: "T", motion: "uçan" }, "--motion animated|mixed|still|vector"],
      [{ topic: "T", stylePack: "yok" }, /^--style-pack auto\|custom\|/],
      [{ topic: "T", line: "kalın" }, /./],
      [{ topic: "T", tier: "bedava" }, /./],
    ];
    for (const [args, error] of bad) await expect(episodeCommand(pipeline, "new", undefined, args)).rejects.toThrow(error);
    expect(calls.create).toHaveLength(0);
  });
});

describe("episode run, show, preview", () => {
  it("run aşama bayraklarını doğrular ve iletir", async () => {
    const { pipeline, calls } = fakePipeline([base()]);
    await episodeCommand(pipeline, "run", "e1", { until: "script", from: "style", only: undefined });
    expect(calls.run[0]).toEqual(["e1", { until: "script", from: "style", only: undefined, signal: expect.any(AbortSignal) }]);
    await episodeCommand(pipeline, "run", "e1", { only: "concept" });
    expect(calls.run[1]).toEqual(["e1", { until: undefined, from: undefined, only: "concept", signal: expect.any(AbortSignal) }]);
    await expect(episodeCommand(pipeline, "run", "e1", { until: "bitiş" })).rejects.toThrow(/^Geçersiz aşama: bitiş \(style, story/);
    await expect(episodeCommand(pipeline, "run", undefined, {})).rejects.toThrow("bölüm kimliği gerekli");
  });

  it("show özet basar: başlık, bekleme, kadro adayları, çekimler, video", async () => {
    const full = base({
      story: { title: "Kuşatma" } as EpisodeState["story"],
      done: { style: "t", story: "t" },
      waitingFor: "concept",
      cast: { characters: [{ id: "c1", name: "Fatih" }], locations: [{ id: "l1", name: "Sur" }, { id: "l2", name: "Saray" }] } as unknown as EpisodeState["cast"],
      concept: { candidates: { c1: [{ key: "a", mimeType: "x" }, { key: "b", mimeType: "x" }], l1: [{ key: "c", mimeType: "x" }] }, selected: { c1: { key: "b", mimeType: "x" }, l1: { key: "yabancı", mimeType: "x" } } },
      shots: [{ id: "sh1" }, { id: "sh2" }] as EpisodeState["shots"],
      keyframes: { sh1: { key: "k", mimeType: "x" } },
      render: { path: "out/video.mp4" } as EpisodeState["render"],
    });
    full.input.motionMode = "vector";
    const { pipeline } = fakePipeline([full]);
    await episodeCommand(pipeline, "show", "e1", {});
    expect(out).toEqual([
      "Bölüm:   e1",
      "Konu:    Fatih (tr, 180 sn, economy, vector)",
      "Başlık:  Kuşatma",
      expect.stringMatching(/^Aşamalar: ✓style ✓story ·script/),
      "⏸ Onay bekleniyor: concept  →  pnpm ys episode approve e1 concept",
      `  Yalnız bu içeriği onaylamak için: --seen ${approvalDigest(full, "concept")}`,
      "  c1 Fatih: 2 aday, seçili #1",
      "  l1 Sur: 1 aday",
      "  l2 Saray: 0 aday",
      "Çekim:   2 (1 keyframe, 0 klip)",
      "Ajan maliyeti: $0.1235",
      "Video:   out/video.mp4",
    ]);
  });

  it("show: içerik kapısı olmayan beklemede --seen satırı yazmaz", async () => {
    const { pipeline } = fakePipeline([base({ waitingFor: "cost" })]);
    await episodeCommand(pipeline, "show", "e1", {});
    expect(out).toContain("⏸ Onay bekleniyor: cost  →  pnpm ys episode approve e1 cost");
    expect(out.join("\n")).not.toContain("--seen");
  });

  it("show en kısa özet: hareket modu yoksa karışık; konsepti olmayan kadro", async () => {
    const { pipeline } = fakePipeline([base({ cast: { characters: [{ id: "c1", name: "A" }], locations: [] } as unknown as EpisodeState["cast"], shots: [] })]);
    await episodeCommand(pipeline, "show", "e1", {});
    expect(out).toEqual(["Bölüm:   e1", "Konu:    Fatih (tr, 180 sn, economy, mixed)", expect.stringMatching(/^Aşamalar: ·style/), "  c1 A: 0 aday", "Çekim:   0 (0 keyframe, 0 klip)", "Ajan maliyeti: $0.1235"]);
    await expect(episodeCommand(pipeline, "show", undefined, {})).rejects.toThrow("bölüm kimliği gerekli");
  });

  it("preview seçilen referanslarla deneme karesi ister", async () => {
    const { pipeline, calls } = fakePipeline([base()]);
    await episodeCommand(pipeline, "preview", "e1", {});
    expect(calls.previewed).toEqual(["e1"]);
    expect(out[0]).toBe("Bölüm:   e1");
    await expect(episodeCommand(pipeline, "preview", undefined, {})).rejects.toThrow("bölüm kimliği gerekli");
    await episodeCommand(pipeline, "preview", "e1", { trial: true });
    expect(calls.previewed).toEqual(["e1", "trial:e1"]);
  });

  it("render barajda bekliyorsa hangi sahnelerin tuttuğunu yazar (12 Kas: 8 barajı otomatik onayı da durdurur)", async () => {
    const checks = { off_story: { evidence: "Ada at her desk, as narrated", verdict: "pass" as const } };
    const waiting = base({
      waitingFor: "preview",
      shots: [{ id: "a1", sceneId: "s1" }, { id: "a2", sceneId: "s1" }, { id: "b1", sceneId: "s2" }, { id: "c1", sceneId: "s3" }, { id: "d1", sceneId: "s4" }] as EpisodeState["shots"],
      draftReview: { at: "t", rubric: 1, lessons: [], avg: 7, revisedScenes: [], shots: { a1: { score: 6, issues: [], checks }, b1: { score: 10, issues: [], checks }, d1: { score: 5, issues: [], checks } } },
    });
    const { pipeline } = fakePipeline([waiting]);
    await episodeCommand(pipeline, "show", "e1", {});
    expect(out).toContain("⏸ Onay bekleniyor: preview  →  pnpm ys episode approve e1 preview");
    expect(out).toContain("  8 barajını geçemeyen sahneler: s1 (en kötü 6/10, 1 kare denetlenemedi), s3 (denetlenemedi), s4 (en kötü 5/10)");
    // Başka bir kapıda beklerken baraj satırı yazılmaz.
    out.length = 0;
    const { pipeline: other } = fakePipeline([{ ...waiting, waitingFor: "concept" }]);
    await episodeCommand(other, "show", "e1", {});
    expect(out.some((l) => l.includes("barajını"))).toBe(false);
    // Barajı geçen bölümde de yazılmaz.
    out.length = 0;
    const { pipeline: clean } = fakePipeline([{ ...waiting, draftReview: { ...waiting.draftReview!, shots: { a1: { score: 9, issues: [], checks }, a2: { score: 8, issues: [], checks }, b1: { score: 10, issues: [], checks }, c1: { score: 10, issues: [], checks }, d1: { score: 8, issues: [], checks } } } }]);
    await episodeCommand(clean, "show", "e1", {});
    expect(out.some((l) => l.includes("barajını"))).toBe(false);
  });

  it("harcama onayı bekleyen bölüm: show söyler, approve-cost onayı yazar ve sürdürme komutunu basar", async () => {
    const waiting = base({
      id: "e1",
      waitingFor: "cost",
      costRequest: { usd: 0.4, at: "x", spentUsd: 0, providerId: "fal:x", ceilingUsd: 0.5, unknownProviders: [], retry: ["episode", "run", "e1", "--only", "voice"] },
    });
    const { pipeline } = fakePipeline([waiting]);
    const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-cli-")));
    const repo = new EpisodeRepo(store);
    await repo.save(waiting);
    await episodeCommand(pipeline, "show", "e1", {});
    expect(out).toContain("⏸ Harcama onayı bekleniyor: yaklaşık $0.4000  →  pnpm ys episode approve-cost e1");
    out = [];
    await episodeCommand(pipeline, "approve-cost", "e1", {}, store);
    expect(out).toEqual(["Harcama onaylandı: $0.4000  →  pnpm ys episode run e1 --only voice"]);
    expect((await repo.load("e1")).costApproval).toMatchObject({ usd: 0.4 });
    await expect(episodeCommand(pipeline, "approve-cost", undefined, {})).rejects.toThrow("Kullanım: episode approve-cost <id>");
  });

  it("tutarı bildirilmeyen deneme klibi sorusunda $0 yazmaz; onay yalnız denemeye geçer", async () => {
    const waiting = base({
      id: "e1",
      waitingFor: "cost",
      costRequest: { usd: 0, at: "x", spentUsd: 0, providerId: "video:unknown", ceilingUsd: 0, unknownProviders: ["video:unknown"], trial: true },
    });
    const { pipeline } = fakePipeline([waiting]);
    const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-cli-")));
    const repo = new EpisodeRepo(store);
    await repo.save(waiting);
    await episodeCommand(pipeline, "show", "e1", {});
    expect(out).toContain("⏸ Harcama onayı bekleniyor: yaklaşık video:unknown: fiyat bildirmiyor  →  pnpm ys episode approve-cost e1");
    out = [];
    await episodeCommand(pipeline, "approve-cost", "e1", {}, store);
    expect(out).toEqual(["Harcama onaylandı: video:unknown: fiyat bildirmiyor  →  pnpm ys episode run e1"]);
    expect((await repo.load("e1")).costApproval).toBeUndefined();
    expect((await repo.load("e1")).trialApproval).toMatchObject({ usd: 0 });
  });

  it("hareket notlu bölüm: show notu ve anlaşılanı yazar; klip sorusu çekim sayısını, ilk soru kliplerin en çok tutarını söyler", async () => {
    const costRequest = { usd: 1, at: "x", spentUsd: 0, providerId: "p", ceilingUsd: 1.25, unknownProviders: [] };
    const input = { ...base().input, motionBrief: "yalnız yolculuk" };
    const { pipeline } = fakePipeline([
      base({ id: "e1", input, waitingFor: "cost", costRequest: { ...costRequest, clipUpperUsd: 3 } }),
      base({ id: "e2", input, shotPlan: { scenes: [], motionReason: "Yolculuk sahneleri." } as never, waitingFor: "cost", costRequest: { ...costRequest, clips: { shots: 30, moving: 8 } } }),
    ]);
    await episodeCommand(pipeline, "show", "e1", {});
    expect(out).toContain("Hareket notu: yalnız yolculuk");
    expect(out).toContain("  Hareketli çekimler bu tutarda yok, çekimler belli olunca ayrıca sorulur: en çok $3.00");
    out = [];
    await episodeCommand(pipeline, "show", "e2", {});
    expect(out).toContain("Hareket notu: yalnız yolculuk  →  Yolculuk sahneleri.");
    expect(out).toContain("⏸ Harcama onayı bekleniyor: 30 çekim, 8 hareketli, yaklaşık $1.00  →  pnpm ys episode approve-cost e2");
    expect(out.join("\n")).not.toContain("en çok");
  });

  it("bilinmeyen alt komut kullanımı gösterir", async () => {
    const { pipeline } = fakePipeline();
    await expect(episodeCommand(pipeline, undefined, undefined, {})).rejects.toThrow("Kullanım: episode new|run|show|preview|redraw|approve|approve-cost|discard-change|select|voice");
  });
});

it("CLI decisions refuse a running episode and retain the latest saved progress", async () => {
  const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-cli-lock-")));
  const repo = new EpisodeRepo(store);
  const state = base({ concept: { candidates: { c1: [{ key: "a", mimeType: "x" }] }, selected: {} } });
  await repo.save(state);
  const h = fakePipeline([state]);
  await expect(episodeCommand(h.pipeline, "select", state.id, { pick: "c1=0" })).rejects.toThrow("depo gerekli");
  await expect(episodeCommand(h.pipeline, "approve", state.id, { gate: "script" })).rejects.toThrow("depo gerekli");
  await expect(episodeCommand(h.pipeline, "approve-cost", state.id, {})).rejects.toThrow("depo gerekli");
  const release = await acquireLock(store, state.id);
  await expect(episodeCommand(h.pipeline, "approve", state.id, { gate: "script" }, store)).rejects.toThrow();
  await expect(episodeCommand(h.pipeline, "approve-cost", state.id, {}, store)).rejects.toThrow();
  await expect(episodeCommand(h.pipeline, "select", state.id, { pick: "c1=0" }, store)).rejects.toThrow();
  state.done.voice = "new";
  await repo.save(state);
  await release();
  await episodeCommand(h.pipeline, "select", state.id, { pick: "c1=0" }, store);
  expect((await repo.load(state.id)).done.voice).toBe("new");
  expect((await repo.load(state.id)).concept?.selected.c1?.key).toBe("a");
});

describe("episode approve ve select", () => {
  it("approve kapıyı onaylar ve kaydeder; kullanım hatası", async () => {
    const initial = base({ script: { scenes: [] } as unknown as EpisodeState["script"], waitingFor: "script", done: { style: "t", story: "t", script: "t" } });
    const { pipeline } = fakePipeline([initial]);
    const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-cli-")));
    const repo = new EpisodeRepo(store);
    await repo.save(initial);
    // Eskimiş özetle onay yazılmaz; güncel özetle yazılır.
    await expect(episodeCommand(pipeline, "approve", "e1", { gate: "script", seen: "eski" }, store)).rejects.toMatchObject({ ysHttpStatus: 409 });
    expect((await repo.load("e1")).approvals?.script).toBeUndefined();
    await episodeCommand(pipeline, "approve", "e1", { gate: "script", seen: approvalDigest(await repo.load("e1"), "script") }, store);
    expect((await repo.load("e1")).approvals?.script).toBeDefined();
    expect((await repo.load("e1")).waitingFor).toBeUndefined();
    for (const [id, gate] of [[undefined, "script"], ["e1", "render"], ["e1", undefined]] as const) {
      await expect(episodeCommand(pipeline, "approve", id, { gate })).rejects.toThrow("Kullanım: episode approve <id> script|concept");
    }
    await expect(episodeCommand(pipeline, "approve", "e1", { gate: "concept" }, store)).resolves.toBeUndefined();
    await expect(episodeCommand(pipeline, "approve", "e1", { gate: "preview" }, store)).resolves.toBeUndefined();
  });

  it("select adayı seçer; biçim hatası", async () => {
    const cands = [{ key: "a", mimeType: "x" }, { key: "b", mimeType: "x" }];
    const initial = base({ concept: { candidates: { c1: cands }, selected: {} } });
    const { pipeline } = fakePipeline([initial]);
    const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-cli-")));
    const repo = new EpisodeRepo(store);
    await repo.save(initial);
    await episodeCommand(pipeline, "select", "e1", { pick: "c1=1" }, store);
    expect((await repo.load("e1")).concept!.selected.c1?.key).toBe("b");
    for (const [id, pick] of [[undefined, "c1=1"], ["e1", "c1"], ["e1", "=1"], ["e1", undefined]] as const) {
      await expect(episodeCommand(pipeline, "select", id, { pick })).rejects.toThrow("Kullanım: episode select <id> <varlık>=<sıra>");
    }
  });
});

describe("renderDemo", () => {
  it("FFmpeg test görselleri ve sesiyle sahte bölüm kurar, render'a kadar çalıştırır ve geçici klasörü siler", async () => {
    const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-demo-store-")));
    const { pipeline, calls } = fakePipeline();
    await renderDemo(pipeline, store);

    expect(ffmpeg.calls).toHaveLength(5);
    expect(ffmpeg.calls.every((c) => c[0] === "ffmpeg")).toBe(true);
    const tmp = dirname(ffmpeg.calls[0]!.at(-1)!);
    expect(existsSync(tmp)).toBe(false);
    for (const key of ["demo/kf0.png", "demo/kf1.png", "demo/kf2.png", "demo/voice-s1.mp3", "demo/voice-s2.mp3"]) {
      expect(new TextDecoder().decode((await store.get(key))!)).toBe("sahte ffmpeg");
    }

    expect(calls.create[0]).toMatchObject({ topic: "render demo", tier: "ultra", budgetUsd: 0 });
    const saved = calls.saved[0]!;
    expect(saved.approvals).toEqual({ script: "demo", concept: "demo" });
    expect(Object.keys(saved.done)).toEqual(["style", "story", "script", "cast", "concept", "voice", "shots", "keyframes", "clips"]);
    expect(saved.shots!.map((s) => [s.id, s.startMs, s.endMs])).toEqual([
      ["shot0", 0, 2200],
      ["shot1", 2200, 4400],
      ["shot2", 4400, 9800],
    ]);
    expect(saved.voice!.s2).toMatchObject({ durationMs: 5000, estimatedTiming: true });
    expect(saved.voice!.s1!.words!.length).toBeGreaterThan(5);
    expect(calls.run).toEqual([["yeni-1", { until: "render" }]]);
    expect(out[0]).toBe("Bölüm:   yeni-1");
  });

  it("hata olsa da geçici klasör silinir", async () => {
    const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-demo-store-")));
    const { pipeline } = fakePipeline();
    (pipeline as unknown as { create: () => Promise<never> }).create = async () => {
      throw new Error("oluşturulamadı");
    };
    await expect(renderDemo(pipeline, store)).rejects.toThrow("oluşturulamadı");
    expect(existsSync(dirname(ffmpeg.calls[0]!.at(-1)!))).toBe(false);
  });
});

describe("episode new --card: kart uyarısı", () => {
  it("onaysız ya da eksik kartlı karakteri stderr'de söyler; bölüm yine oluşur", async () => {
    const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-card-")));
    const characters = new CharacterRepository(store);
    const now = "2026-12-22T00:00:00.000Z";
    const mira = await characters.create({ name: "Mira", description: "x" });
    await characters.saveIdentityCard(mira.id, CharacterIdentityCard.parse({ id: "mira-card", characterId: mira.id, views: { front: "a" }, expressions: [], poses: [], status: "draft", createdAt: now, updatedAt: now }));
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
    const h = fakePipeline();
    await episodeCommand(h.pipeline, "new", undefined, { topic: "Kale", motion: "still", card: mira.id }, store);
    expect(h.calls.create).toHaveLength(1);
    expect(errors.mock.calls.join(" ")).toContain("Mira: karakter kartı onaysız ya da eksik");
    errors.mockClear();
    await episodeCommand(h.pipeline, "new", undefined, { topic: "Kale" }, store);
    expect(errors).not.toHaveBeenCalled();
  });

  it("çizgi olmayan videoda serinin çizim maskotunun kadroya girmeyeceğini stderr'de söyler", async () => {
    const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-mascot-")));
    const key = `library/vector/character/${"a".repeat(32)}.svg`;
    await store.put(key, new TextEncoder().encode("<svg viewBox='0 0 1 1'></svg>"));
    await putJson(store, `${key}.json`, { check: { kind: "character", name: "Kedi", recognizable: 8, passed: true }, identity: { name: "Kedi", description: "d", pack: "flat-explainer", artStyle: "flat", lineStyle: "outline", episodes: [], mascotOf: ["Kuleler"] } });
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
    const h = fakePipeline();
    await episodeCommand(h.pipeline, "new", undefined, { topic: "Kale", motion: "still", series: "Kuleler" }, store);
    expect(errors.mock.calls.join(" ")).toContain("Serinin çizim karakteri bu videoda yer almayacak: Kedi");
  });
});

describe("episode redraw", () => {
  const drawn = () => base({
    input: { ...base().input, motionMode: "mixed" },
    shots: [{ id: "s1-sh1", sceneId: "s1", kind: "still_motion", imagePrompt: "kare", motionPrompt: "yavaş", durationMs: 3000 }],
    keyframes: { "s1-sh1": "assets/k.png" },
    done: { keyframes: "t" },
  } as unknown as Partial<EpisodeState>);

  const setup = async () => {
    const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-redraw-")));
    const state = drawn();
    await new EpisodeRepo(store).save(state);
    const h = fakePipeline([state]);
    const load = () => new EpisodeRepo(store).load(state.id);
    return { store, h, load };
  };

  it("notla yeniden çizer ve üretimi sürdürür", async () => {
    const { store, h, load } = await setup();
    await episodeCommand(h.pipeline, "redraw", "e1", { shots: " s1-sh1 ", note: "gökyüzü daha koyu" }, store);
    const after = await load();
    expect(after.redraws).toEqual({ "s1-sh1": 1 });
    expect(after.keyframes).toEqual({});
    expect(after.shots![0]!.imagePrompt).toContain("gökyüzü daha koyu");
    expect(h.calls.run.map(([id]) => id)).toEqual(["e1"]);
  });

  it("--moving on|off çekimi çizmeden hareketli ya da sabit yapar", async () => {
    const { store, h, load } = await setup();
    await episodeCommand(h.pipeline, "redraw", "e1", { shots: "s1-sh1", moving: "on" }, store);
    expect((await load()).shots![0]!.kind).toBe("ai_clip");
    expect((await load()).keyframes).toEqual({ "s1-sh1": "assets/k.png" });
    await episodeCommand(h.pipeline, "redraw", "e1", { shots: "s1-sh1", moving: "off" }, store);
    expect((await load()).shots![0]!.kind).toBe("still_motion");
    expect(h.calls.run).toHaveLength(2);
  });

  it("çalışan bir iş varken kaydı değiştirmeden reddeder", async () => {
    const { store, h, load } = await setup();
    const release = await acquireLock(store, "e1");
    await expect(episodeCommand(h.pipeline, "redraw", "e1", { shots: "s1-sh1" }, store)).rejects.toThrow();
    await release();
    expect((await load()).redraws).toBeUndefined();
    expect(h.calls.run).toEqual([]);
  });

  it("eksik ya da çelişen bayraklarda kullanım metni verir ve hiçbir şeyi değiştirmez", async () => {
    const { store, h, load } = await setup();
    for (const [id, args] of [
      [undefined, { shots: "s1-sh1" }],
      ["e1", {}],
      ["e1", { shots: " , " }],
      ["e1", { shots: "s1-sh1", moving: "maybe" }],
      ["e1", { shots: "s1-sh1", moving: "on", note: "x" }],
    ] as const) {
      await expect(episodeCommand(h.pipeline, "redraw", id, args, store)).rejects.toThrow("Kullanım: episode redraw");
    }
    await expect(episodeCommand(h.pipeline, "redraw", "e1", { shots: "s1-sh1" })).rejects.toThrow("depo gerekli");
    expect((await load()).keyframes).toEqual({ "s1-sh1": "assets/k.png" });
    expect(h.calls.run).toEqual([]);
  });
});

describe("episode run --provider / --models", () => {
  it("depo olmadan ve bozuk JSON ile çalıştırmaz", async () => {
    const { pipeline, calls } = fakePipeline();
    const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-cli-run-")));
    await expect(episodeCommand(pipeline, "run", "e1", { provider: "klip" })).rejects.toThrow("depo gerekli");
    await expect(episodeCommand(pipeline, "run", "e1", { models: "{bozuk" }, store)).rejects.toMatchObject({ text: { key: "api.badJson" } });
    expect(calls.run).toEqual([]);
  });

  it("seçimi sürdürmeden önce bölüme yazar", async () => {
    const { pipeline, calls } = fakePipeline([base()]);
    const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-cli-run-")));
    const repo = new EpisodeRepo(store);
    await repo.save(base());
    const providers = [{ id: "klip", capabilities: ["i2v"] }] as never;
    await episodeCommand(pipeline, "run", "e1", { provider: "klip", providers }, store);
    await episodeCommand(pipeline, "run", "e1", { models: '{"director":"claude-haiku-5-5"}', providers }, store);
    expect((await repo.load("e1")).input).toMatchObject({ providerId: "klip", agentModels: { director: "claude-haiku-5-5" } });
    expect(calls.run).toHaveLength(2);
  });
});

describe("episode redraw-cast / add-cast", () => {
  const casted = () => base({
    input: { ...base().input, motionMode: "still" },
    script: { title: "t", scenes: [{ id: "s1", narration: "Kervan yola çıktı." }] },
    cast: { characters: [{ id: "c1", name: "Kervancı", description: "yaşlı", scenes: ["s1"] }], locations: [] },
    concept: { candidates: { c1: [{ key: "assets/c1.png", mimeType: "image/png" }] }, selected: { c1: { key: "assets/c1.png", mimeType: "image/png" } } },
    done: { style: "x", story: "x", script: "x", cast: "x", concept: "x" },
  } as unknown as Partial<EpisodeState>);

  const setup = async () => {
    const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-cast-")));
    const state = casted();
    await new EpisodeRepo(store).save(state);
    const h = fakePipeline([state]);
    return { store, h, load: () => new EpisodeRepo(store).load(state.id) };
  };

  it("yalnız istenen üyeyi notla yeniden çizdirir ve işi konseptte durdurur", async () => {
    const { store, h, load } = await setup();
    await episodeCommand(h.pipeline, "redraw-cast", "e1", { value: "c1", note: "daha genç" }, store);
    expect((await load()).castDraw).toMatchObject({ id: "c1", note: "daha genç" });
    expect(h.calls.run).toEqual([["e1", expect.objectContaining({ until: "concept" })]]);
  });

  it("kişi ekler; kayıtlı kimlik kartlı karakter çizilmeden eklenir", async () => {
    const { store, h, load } = await setup();
    await episodeCommand(h.pipeline, "add-cast", "e1", { value: "person", name: "Nadia", desc: "hancının kızı" }, store);
    expect((await load()).added).toMatchObject([{ id: "u1", name: "Nadia" }]);
    expect(h.calls.run).toHaveLength(1);
    const card = await putReadyCard(store, "Elif");
    await episodeCommand(h.pipeline, "add-cast", "e1", { value: "character", character: card.id }, store);
    expect((await load()).cardCast).toEqual({ u2: card.id });
    expect(h.calls.run).toHaveLength(1);
    await expect(episodeCommand(h.pipeline, "add-cast", "e1", { value: "character", character: "library/vector/character/yok.svg" }, store)).rejects.toThrow();
  });

  it("kullanım hatası, depo eksikliği ve çalışan iş reddedilir", async () => {
    const { store, h } = await setup();
    await expect(episodeCommand(h.pipeline, "redraw-cast", "e1", {}, store)).rejects.toThrow("Kullanım");
    await expect(episodeCommand(h.pipeline, "add-cast", undefined, { value: "person" }, store)).rejects.toThrow("Kullanım");
    await expect(episodeCommand(h.pipeline, "redraw-cast", "e1", { value: "c1" })).rejects.toThrow("depo gerekli");
    const release = await acquireLock(store, "e1");
    await expect(episodeCommand(h.pipeline, "redraw-cast", "e1", { value: "c1" }, store)).rejects.toThrow();
    await release();
  });
});

it("invalid retry stage does not clear an unknown paid request", async () => {
  const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-unknown-invalid-")));
  const h = fakePipeline([base()]);
  await putJson(store, "unknown/e1/clips~x.json", {});
  await expect(episodeCommand(h.pipeline, "run", "e1", { retryUnknown: true, only: "invalid" }, store)).rejects.toThrow("Geçersiz aşama");
  expect(await store.list("unknown/e1/")).toEqual(["unknown/e1/clips~x.json"]);
});

it("--retry-unknown does not clear markers when a fake pipeline sends no requests", async () => {
  const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-unknown-")));
  const h = fakePipeline([base()]);
  const id = base().id;
  const mark = (stage: string) => putJson(store, `unknown/${id}/${stage}~x.json`, {});
  await mark("concept");
  await mark("clips");
  await episodeCommand(h.pipeline, "preview", id, { retryUnknown: true }, store);
  expect((await store.list(`unknown/${id}/`)).sort()).toEqual([`unknown/${id}/clips~x.json`, `unknown/${id}/concept~x.json`]);
  await episodeCommand(h.pipeline, "run", id, { retryUnknown: true }, store);
  expect((await store.list(`unknown/${id}/`)).sort()).toEqual([`unknown/${id}/clips~x.json`, `unknown/${id}/concept~x.json`]);
});

describe("episode voice", () => {
  const spoken = (done: EpisodeState["done"] = { style: "x", story: "x", script: "x", cast: "x", concept: "x" }) => base({
    input: { ...base().input, voiceId: "eski" },
    script: { title: "t", scenes: [{ id: "s1", narration: "Kervan yola çıktı." }] },
    done,
  } as unknown as Partial<EpisodeState>);
  const providers = [{ id: "local:say", capabilities: ["tts"], limits: {} }] as never;
  const setup = async (state: EpisodeState) => {
    const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-voice-")));
    await new EpisodeRepo(store).save(state);
    const h = fakePipeline([state]);
    return { store, h, load: (id = state.id) => new EpisodeRepo(store).load(id) };
  };

  it("seslendirilmemiş videoda yalnız seçimi kaydeder; auto seçimi ve eski kimliği siler", async () => {
    const { store, h, load } = await setup(spoken());
    await episodeCommand(h.pipeline, "voice", "e1", { value: "local:say", voice: "Yelda", providers }, store);
    expect((await load()).input).toMatchObject({ voiceChoice: { providerId: "local:say", voiceId: "Yelda" } });
    expect((await load()).input.voiceId).toBeUndefined();
    await episodeCommand(h.pipeline, "voice", "e1", { value: "auto", providers }, store);
    expect((await load()).input.voiceChoice).toBeUndefined();
    expect(h.calls.run).toEqual([]);
  });

  it("seslendirilmiş videoda üretimi sürdürür; kopyayı yalnız istendiğinde açar", async () => {
    const voiced = { ...spoken(), voice: {} } as EpisodeState;
    const planned = await setup(voiced);
    await episodeCommand(planned.h.pipeline, "voice", "e1", { value: "local:say", providers }, planned.store);
    expect(planned.h.calls.run).toEqual([["e1", expect.anything()]]);

    const done = await setup(spoken({ style: "x", story: "x", script: "x", cast: "x", concept: "x", render: "x" }));
    await episodeCommand(done.h.pipeline, "voice", "e1", { value: "local:say", providers }, done.store);
    expect((await done.load()).input.voiceChoice).toEqual({ providerId: "local:say" });
    const original = await setup(spoken({ style: "x", story: "x", script: "x", cast: "x", concept: "x", render: "x" }));
    const lines: string[] = [];
    const log = vi.spyOn(console, "log").mockImplementation((line) => void lines.push(String(line)));
    // Kopya sahte üretim hattında yoktur: koşması istendiğini görmek yeter.
    original.h.pipeline.run = (async (id: string) => original.load(id)) as never;
    await episodeCommand(original.h.pipeline, "voice", "e1", { value: "local:say", providers, copy: true }, original.store);
    log.mockRestore();
    const copy = lines.at(-1)!;
    expect(copy).not.toBe("e1");
    expect((await original.load(copy)).input.voiceChoice).toEqual({ providerId: "local:say" });
    expect((await original.load()).input.voiceChoice).toBeUndefined();
  });

  it("servis verilmezse, depo yoksa ve bağlı olmayan serviste durur", async () => {
    const { store, h } = await setup(spoken());
    await expect(episodeCommand(h.pipeline, "voice", "e1", {}, store)).rejects.toThrow("episode voice <id>");
    await expect(episodeCommand(h.pipeline, "voice", "e1", { value: "auto" })).rejects.toThrow("depo gerekli");
    await expect(episodeCommand(h.pipeline, "voice", "e1", { value: "yok:tts", providers }, store)).rejects.toThrow("yok:tts");
  });
});

describe("episode new --dialogue", () => {
  const providers = [{ id: "local:say", capabilities: ["tts"], limits: {} }] as never;
  const fileWith = (dialogue: object) => {
    const path = join(mkdtempSync(join(tmpdir(), "ys-diyalog-")), "diyalog.json");
    writeFileSync(path, JSON.stringify(dialogue));
    return path;
  };
  const one = {
    topic: "Sohbet",
    lang: "tr",
    speakers: [{ name: "Anlatıcı", voice: { providerId: "local:say", voiceId: "Yelda" } }],
    lines: [{ text: "Merhaba." }],
    elements: [{ text: " Başlık ", kind: "strip", line: "l1" }],
  };

  it("dosyadaki replikleri aynen alıp bölüm açar; --speaker ile yalnız o konuşanın sesi değişir", async () => {
    const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-cli-diyalog-")));
    const h = fakePipeline();
    const lines: string[] = [];
    vi.mocked(console.log).mockImplementation((line) => void lines.push(String(line)));
    const dialogue = fileWith(one);
    await episodeCommand(h.pipeline, "new", undefined, { dialogue, providers, manual: true }, store);
    const id = lines.at(-1)!;
    const made = await new EpisodeRepo(store).load(id);
    expect(made.input).toMatchObject({ topic: "Sohbet", lang: "tr", autoApprove: false, captions: true });
    expect(made.input.dialogue!.scenes[0]!.lines).toEqual([{ speaker: "sp1", text: "Merhaba." }]);
    expect(made.input.dialogue!.elements).toEqual([{ id: "e1", text: " Başlık ", kind: "strip", line: "l1" }]);

    await episodeCommand(h.pipeline, "voice", id, { value: "local:say", voice: "Cem", speaker: "sp1", providers }, store);
    expect((await new EpisodeRepo(store).load(id)).input.dialogue!.speakers[0]!.voice).toEqual({ providerId: "local:say", voiceId: "Cem" });

    // Komut satırındaki konu ve dil dosyadakinin önüne geçer; vertical ve captions seçilebilir.
    await episodeCommand(h.pipeline, "new", undefined, { dialogue, providers, topic: "Başka", lang: "tr", vertical: true, noCaptions: true, noQa: true, budget: "3", tier: "premium" }, store);
    expect((await new EpisodeRepo(store).load(lines.at(-1)!)).input).toMatchObject({ topic: "Başka", captions: false, qa: false, width: 1080, budgetUsd: 3, tier: "premium", autoApprove: true });
    expect(h.calls.create).toEqual([]);
  });

  it("--series kayıtlı serinin kurulumunu kopyalar; kayıtsız ad yalnız ad olarak kalır", async () => {
    const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-cli-seri-")));
    const h = fakePipeline();
    const lines: string[] = [];
    vi.mocked(console.log).mockImplementation((line) => void lines.push(String(line)));
    const id = "ef".repeat(16);
    await store.put(`library/vector/character/${id}.svg.json`, new TextEncoder().encode(JSON.stringify({
      check: { kind: "character", name: "Walt", passed: true, recognizable: 9, defects: [] },
      identity: { name: "Walt", description: "host", artStyle: "flat", lineStyle: "outline", pack: "office-comedy", episodes: [], bank: true, mascotOf: [] },
    })));
    await createSeries({ name: "Desk", lang: "en", captions: false, cast: [{ characterId: id, voices: { en: { providerId: "local:say", voiceId: "Alex" } } }] }, { store, providers });
    const dialogue = fileWith({ lines: [{ text: "Hello." }] });
    await episodeCommand(h.pipeline, "new", undefined, { dialogue, providers, series: "desk", topic: "One", manual: true }, store);
    const made = await new EpisodeRepo(store).load(lines.at(-1)!);
    expect(made.input).toMatchObject({ series: "Desk", lang: "en", captions: false, height: 1920, seriesSetup: { version: 1 } });
    expect(made.input.dialogue!.speakers).toMatchObject([{ name: "Walt", voice: { voiceId: "Alex" } }]);
    await episodeCommand(h.pipeline, "new", undefined, { dialogue: fileWith(one), providers, series: "Other", manual: true }, store);
    expect((await new EpisodeRepo(store).load(lines.at(-1)!)).input).toMatchObject({ series: "Other", captions: true });
  });

  it("başka kaynakla ya da depo olmadan açılmaz", async () => {
    const h = fakePipeline();
    const dialogue = fileWith(one);
    for (const other of [{ youtube: "u" }, { film: true }, { footage: ["a.mp4"] }])
      await expect(episodeCommand(h.pipeline, "new", undefined, { dialogue, ...other })).rejects.toThrow("--dialogue");
    await expect(episodeCommand(h.pipeline, "new", undefined, { dialogue })).rejects.toThrow("depo gerekli");
  });
});

describe("episode discard-change", () => {
  const rendered = () => base({ done: { timeline: "x", render: "x" }, timeline: {}, render: { outputPath: "v.mp4" } } as unknown as Partial<EpisodeState>);

  it("saklı taslağı özetle söyler ve ona döner", async () => {
    const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-discard-")));
    const repo = new EpisodeRepo(store);
    await repo.save(rendered());
    const changed = { ...rendered(), done: {} } as EpisodeState;
    delete changed.timeline;
    await repo.save(changed);
    const lines: string[] = [];
    const log = vi.spyOn(console, "log").mockImplementation((line) => void lines.push(String(line)));
    await episodeCommand(fakePipeline([await repo.load("e1")]).pipeline, "show", "e1", {}, store);
    expect(lines.join("\n")).toContain("Son çalışan taslak ve videosu saklı");
    await episodeCommand(fakePipeline().pipeline, "discard-change", "e1", {}, store);
    log.mockRestore();
    expect((await repo.load("e1")).done).toEqual({ timeline: "x", render: "x" });
  });

  it("videosu olmayan taslakta videodan söz etmez", async () => {
    const lines: string[] = [];
    const log = vi.spyOn(console, "log").mockImplementation((line) => void lines.push(String(line)));
    await episodeCommand(fakePipeline([base({ keptDraft: { at: "x" } })]).pipeline, "show", "e1", {});
    log.mockRestore();
    expect(lines.join("\n")).toContain("Son çalışan taslak saklı");
  });

  it("kimlik ya da depo yoksa durur", async () => {
    const { pipeline } = fakePipeline();
    await expect(episodeCommand(pipeline, "discard-change", undefined, {})).rejects.toThrow("episode discard-change <id>");
    await expect(episodeCommand(pipeline, "discard-change", "e1", {})).rejects.toThrow("depo gerekli");
  });
});

describe("episode versions", () => {
  it("listeler ve olmayan sürümde değişikliği reddeder", async () => {
    const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-versions-")));
    await new EpisodeRepo(store).save(base());
    const { pipeline } = fakePipeline();
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      await episodeCommand(pipeline, "versions", "e1", {}, store);
      expect(JSON.parse(String(log.mock.calls[0]![0]))).toMatchObject({ versions: [], voices: [], renders: [] });
      for (const sub of ["restore-version", "pin-version", "unpin-version"]) {
        await expect(episodeCommand(pipeline, sub, "e1", { value: "1" }, store)).rejects.toThrow();
        await expect(episodeCommand(pipeline, sub, "e1", {}, store)).rejects.toThrow("Kullanım");
        await expect(episodeCommand(pipeline, sub, "e1", { value: "1" })).rejects.toThrow("depo gerekli");
      }
      await expect(episodeCommand(pipeline, "versions", undefined, {}, store)).rejects.toThrow("Kullanım");
      await expect(episodeCommand(pipeline, "versions", "e1", {})).rejects.toThrow("depo gerekli");
      await putJson(store, "episodes/e1/versions/index.json", { schema: 1, next: 2, versions: [{ n: 1, file: "one", at: "t", fp: "a", saved: true }], renders: [] });
      await episodeCommand(pipeline, "pin-version", "e1", { value: "1" }, store);
      await episodeCommand(pipeline, "unpin-version", "e1", { value: "1" }, store);
    } finally {
      log.mockRestore();
    }
  });
});

describe("episode use-voice", () => {
  const voiced = (key: string, providerId: string) =>
    base({ input: { ...base().input, motionMode: "motion", motion: { } }, done: { voice: "x", timeline: "x" }, voice: { s1: { key, durationMs: 1000, words: [], text: "merhaba" } }, voiceProviderId: providerId, script: { title: "t", scenes: [{ id: "s1", narration: "merhaba" }] }, motionFilm: { bpm: 120, scenes: [], sections: [] }, shots: [], timeline: { fps: 30, visuals: [], audio: [], captions: [] } } as unknown as Partial<EpisodeState>);

  it("sürümün sesine geçer ve özetini yazar", async () => {
    const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-voice-")));
    const repo = new EpisodeRepo(store);
    await store.put("assets/a.wav", new Uint8Array([1]));
    await store.put("assets/b.wav", new Uint8Array([2]));
    await repo.save(voiced("assets/a.wav", "tts:a"));
    const second = voiced("assets/b.wav", "tts:b");
    second.timeline = { ...second.timeline!, captions: [{ startMs: 0, endMs: 1, text: "b" }] } as never;
    await repo.save(second);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await episodeCommand(fakePipeline().pipeline, "use-voice", "e1", { value: "1" }, store);
    log.mockRestore();
    expect((await repo.load("e1")).voiceProviderId).toBe("tts:a");
  });

  it("geçiş sırasındaki uyarılar iş günlüğüne yazılır", async () => {
    const { useVoice } = await import("@ys/pipeline");
    vi.mocked(useVoice).mockImplementationOnce(async ({ log }) => {
      log!(msg("err.action.voiceNone"));
      return base();
    });
    const lines: string[] = [];
    const log = vi.spyOn(console, "log").mockImplementation((line) => void lines.push(String(line)));
    await episodeCommand(fakePipeline().pipeline, "use-voice", "e1", { value: "1" }, new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-voice-"))));
    log.mockRestore();
    expect(lines[0]).toBe(trText(msg("err.action.voiceNone")));
  });

  it("kimlik, sürüm numarası ya da depo yoksa durur", async () => {
    const { pipeline } = fakePipeline();
    const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-voice-")));
    await expect(episodeCommand(pipeline, "use-voice", undefined, {})).rejects.toThrow("episode use-voice <id> <sürüm>");
    await expect(episodeCommand(pipeline, "use-voice", "e1", {}, store)).rejects.toThrow("sürüm yok");
    await expect(episodeCommand(pipeline, "use-voice", "e1", { value: "1" })).rejects.toThrow("depo gerekli");
  });
});
