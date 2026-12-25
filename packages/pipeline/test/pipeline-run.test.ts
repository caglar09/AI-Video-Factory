import { existsSync, readFileSync, rmSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AgentError } from "@ys/agents";
import { loadResearch, mutateResearch, researchView } from "../src/research.ts";
import { episodeFingerprint, saveNarrationEdit } from "../src/editing.ts";
import { approve, EpisodeRepo, narrationKey, revoiceScene } from "../src/actions.ts";
import { addCast, redrawCast } from "../src/cast.ts";
import { applyPronunciationImpact, loadPronunciationBook, mutateSharedPronunciations, previewPronunciationImpact } from "../src/pronunciation-settings.ts";
import { AGY_BACKEND, formatText, msg, STYLE_PACKS } from "@ys/core";
import { BudgetExceededError, CostApprovalRequiredError } from "@ys/media-gateway";
import { FRAME_RULES, levelOf, QuotaError, type EpisodeState } from "../src/index.ts";
import { STAGES } from "../src/state.ts";
import { callsOf, checked, onAgent, render, media, resetFakes, scored, told } from "./pipeline-fakes.ts";
import { CAST, harness, makeState, scene, SCRIPT, STYLE, voiceOf } from "./pipeline-harness.ts";
import { acquireLock } from "../src/lock.ts";
import { approveCost } from "../src/actions.ts";

vi.mock("@ys/agents", async (orig) => (await import("./pipeline-fakes.ts")).mockAgents(await orig()));
vi.mock("@ys/video/render", async () => {
  const f = await import("./pipeline-fakes.ts");
  return f.renderModule();
});
vi.mock("../src/media.ts", async (orig) => {
  const f = await import("./pipeline-fakes.ts");
  return {
    ...(await orig<object>()),
    probeDurationMs: (...a: any[]) => f.media.probe(...a),
    normalizeClip: (...a: any[]) => f.media.normalize(...a),
    detectSilences: (...a: any[]) => f.media.silences(...a),
  };
});
vi.mock("../src/reference.ts", async (orig) => {
  const f = await import("./pipeline-fakes.ts");
  return {
    ...(await orig<object>()),
    findReferences: (...a: any[]) => f.refs.find(...a),
    findVectorSources: (...a: any[]) => f.refs.vectors(...a),
    rasterizeSvg: (...a: any[]) => f.refs.rasterize(...a),
  };
});

/**
 * EpisodePipeline'ın çalıştırma düzeni (kilit, onay kapısı, from/until/only, hata kaydı) ve vektör dışı aşamalar.
 * Tüm ajanlar, medya geçidi, Remotion ve ffprobe sahtedir: para harcanmaz, ağa çıkılmaz.
 */

const story = { title: "Atlı Posta", logline: "l", premise: "p", hook: "h", beats: [1, 2, 3].map((i) => ({ id: `b${i}`, purpose: "x", summary: "s", retentionHook: "r", approxSec: 10 })) };

beforeEach(() => {
  resetFakes();
});

describe("yardımcılar", () => {
  it("revalidates saved per-role models against the catalog and allowed ACP backends", () => {
    const h = harness();
    const state = makeState();
    state.input.agentModels = { director: "acp:agy:model-1" } as never;
    const pipeline = h.pipeline as unknown as { acp: unknown[]; agentDepsFor: (state: EpisodeState) => { models?: Record<string, string> } };
    pipeline.acp = [{ ...AGY_BACKEND, models: [{ id: "model-1", name: "Model 1" }] }];
    expect(pipeline.agentDepsFor(state).models?.director).toBe("acp:agy:model-1");

    state.input.agentModels = { director: "acp:agy:model-1", "unknown-role": "Bearer secret-key" } as never;
    pipeline.acp = [{ ...AGY_BACKEND, args: ["--yolo"], models: [{ id: "model-1", name: "Model 1" }] }];
    expect(pipeline.agentDepsFor(state).models?.director).toBeUndefined();
    expect(h.logs.some((line) => line.includes("kayıtlı ajan modeli geçersiz olduğu için atlandı") && !line.includes("secret-key"))).toBe(true);

    state.input.agentModels = "malformed" as never;
    expect(pipeline.agentDepsFor(state).models?.director).toBeUndefined();
    expect(h.logs.at(-1)).toContain("geçersiz olduğu için atlandı");

    // OpenAI seçimleri etkin/chat yetenekli/listelenen model ise kalır; bilinmeyen/devre dışı/yanlış model uyarıyla atılır.
    const oaPipeline = h.pipeline as unknown as {
      openaiProviders: unknown[];
      agentDepsFor: (state: EpisodeState) => { models?: Record<string, string> };
    };
    oaPipeline.openaiProviders = [
      {
        id: "ollama",
        label: "Ollama",
        baseUrl: "http://localhost:11434",
        enabled: true,
        capabilities: { chat: true },
        models: { chat: ["qwen:7b"] },
        billing: { kind: "free" },
        qualityPrior: 0.8,
      },
    ];
    state.input.agentModels = {
      director: "openai:ollama:qwen:7b",
      screenwriter: "openai:ollama:other",
      packager: "openai:unknown:m1",
    } as never;
    const depsWithOa = oaPipeline.agentDepsFor(state);
    expect(depsWithOa.models).toEqual({ director: "openai:ollama:qwen:7b" });
    expect(h.logs.some((line) => line.includes("openai:ollama:other"))).toBe(true);
    expect(h.logs.some((line) => line.includes("openai:unknown:m1"))).toBe(true);
  });

  it("levelOf günlük satırının önemini ayırır", () => {
    expect(levelOf("▶ style")).toBe("stage");
    expect(levelOf("  kare atlandı")).toBe("warn");
    expect(levelOf("  her şey yolunda")).toBe("info");
  });

  it("create kaydeder, load olmayan bölümde hata verir", async () => {
    const h = harness();
    const state = await h.pipeline.create({ topic: "Konu", lang: "tr", targetSec: 60, tier: "economy", aiClipRatio: 0, budgetUsd: 1, width: 1920, height: 1080, fps: 30 });
    expect((await h.load(state.id)).input.topic).toBe("Konu");
    expect(state.heartbeatAt).toBeDefined();
    await expect(h.pipeline.load("yok")).rejects.toThrow("Bölüm bulunamadı: yok");
  });

  it("başarısız kayıt sonraki kayıtları kilitlemez", async () => {
    const h = harness();
    const state = makeState();
    h.store.failPut = () => true;
    await expect(h.pipeline.save(state)).rejects.toThrow("yazılamadı");
    h.store.failPut = undefined;
    await h.pipeline.save(state);
    expect(h.store.json(`episodes/${state.id}/state.json`).id).toBe(state.id);
  });
});

describe("run düzeni", () => {
  it("tüm aşamalar tamamlanmış eski bir bölümde aşama yedeği olarak clips kullanır", async () => {
    const h = harness();
    const state = makeState();
    state.done = Object.fromEntries(STAGES.map((stage) => [stage, "2026-12-01T00:00:00.000Z"])) as EpisodeState["done"];
    const id = await h.seed(state);
    await h.pipeline.run(id);
    expect(h.gateway.requests).toHaveLength(0);
  });

  it("feeds sources into writing and persists final exact-quote annotations as unreviewed candidates", async () => {
    const h = harness(), id = await h.seed(makeState({}, { style: STYLE, done: { style: "t" } }));
    await mutateResearch({ id, store: h.store, load: () => h.load(id), expectedRevision: 0, mutation: { type: "put-source", source: { title: "Fixture note", url: "https://example.org/note", excerpt: "Synthetic evidence." } } });
    const source = (await loadResearch(h.store, id)).sources[0]!;
    const sourced = { ...SCRIPT, scenes: SCRIPT.scenes.map((s) => ({ ...s, claims: [{ quote: s.narration, kind: "fact", sourceIds: [source.id] }] })) };
    onAgent("storyArchitect", () => story); onAgent("screenwriter", () => sourced); onAgent("scriptDoctor", () => ({ script: sourced, notes: [] }));
    const result = await h.pipeline.run(id, { until: "script" });
    expect((callsOf("screenwriter")[0]!.args[0] as { research: { sources: { id: string }[] } }).research.sources[0]!.id).toBe(source.id);
    expect((callsOf("storyArchitect")[0]!.args[0] as { research: { sources: { id: string }[] } }).research.sources[0]!.id).toBe(source.id);
    const reviewed = researchView(await loadResearch(h.store, id), result);
    expect(reviewed.claims).toHaveLength(SCRIPT.scenes.length);
    expect(reviewed.claims.every((c) => c.status === "unreviewed" && c.origin === "writer")).toBe(true);
  });
  it("explicit grounded rewrite reopens approvals and stops after script without generating media", async () => {
    const h = harness(), id = await h.seed(makeState({}, { story, script: SCRIPT, approvals: { script: "approved", concept: "approved", preview: "approved" }, done: { style: "t", story: "t", script: "t", cast: "t", render: "t" } }));
    onAgent("screenwriter", () => SCRIPT); onAgent("scriptDoctor", () => ({ script: SCRIPT, notes: [] }));
    const result = await h.pipeline.rewriteScript(id);
    expect(result.approvals).toEqual({}); expect(result.done.script).toBeDefined();
    expect(result.done.cast).toBeUndefined(); expect(result.done.render).toBeUndefined();
    expect(h.gateway.requests).toHaveLength(0);
    expect(callsOf("storyArchitect")).toHaveLength(0);
  });
  it("çizim videosunda senarist ve doktor motorun sınırlarını alır", async () => {
    const h = harness(), id = await h.seed(makeState({ motionMode: "vector" }, { story, style: STYLE, done: { style: "t", story: "t" } }));
    onAgent("screenwriter", () => SCRIPT); onAgent("scriptDoctor", () => ({ script: SCRIPT, notes: [] }));
    await h.pipeline.run(id, { until: "script" });
    for (const name of ["screenwriter", "scriptDoctor"] as const) expect((callsOf(name)[0]!.args[0] as { stagingLimits?: boolean }).stagingLimits).toBe(true);
  });
  it("notla yeniden yazma: not ve mevcut senaryo senariste ve doktora gider, onaylar kalkar, not ve eski düzeltme kaydı silinir", async () => {
    const h = harness(), id = await h.seed(makeState({}, { story, script: SCRIPT, approvals: { script: "approved" }, narrationEdit: { id: "e", at: "t", count: 2 }, done: { style: "t", story: "t", script: "t" } }));
    onAgent("screenwriter", () => SCRIPT); onAgent("scriptDoctor", () => ({ script: SCRIPT, notes: [] }));
    const result = await h.pipeline.rewriteScript(id, undefined, "  Daha merak uyandıran bir giriş olsun.  ");
    const brief = callsOf("screenwriter")[0]!.args[0] as { revision?: { note: string; script: unknown }; lessons?: unknown; stagingLimits?: boolean };
    // Çizim olmayan bölümde yazara motor sınırı verilmez.
    expect(brief.stagingLimits).toBeUndefined();
    expect(brief.revision).toEqual({ note: "Daha merak uyandıran bir giriş olsun.", script: SCRIPT });
    expect(brief.lessons).toBeDefined();
    expect((callsOf("scriptDoctor")[0]!.args[0] as { revision?: { note: string } }).revision?.note).toBe("Daha merak uyandıran bir giriş olsun.");
    expect(result.approvals).toEqual({}); expect(result.scriptNote).toBeUndefined(); expect(result.narrationEdit).toBeUndefined();
    // Not verilmeyen yeniden yazma eski davranıştır: senarist sıfırdan yazar.
    await h.pipeline.rewriteScript(id);
    expect((callsOf("screenwriter")[1]!.args[0] as { revision?: unknown }).revision).toBeUndefined();
  });
  it("dil değişimi: hikâye kalır, senaryo yeni dilde yazılır ve orada durulur; aynı dil hiçbir şey yapmaz", async () => {
    const h = harness(), id = await h.seed(makeState({ autoApprove: false }, { story, script: SCRIPT, voice: { s1: voiceOf("s1") }, pronunciations: { GitHub: "githab" }, pronunciationOverrides: { NASA: "nasa" }, done: { style: "t", story: "t", script: "t" } }));
    onAgent("screenwriter", () => SCRIPT); onAgent("scriptDoctor", () => ({ script: SCRIPT, notes: [] }));
    const result = await h.pipeline.setLang(id, "de");
    expect(result.input.lang).toBe("de"); expect(result.story).toEqual(story);
    expect((callsOf("screenwriter")[0]!.args[0] as { lang: string }).lang).toBe("de");
    expect(callsOf("storyArchitect")).toHaveLength(0);
    expect(result.done.script).toBeDefined(); expect(result.approvals).toEqual({});
    expect(result.voice).toBeUndefined(); expect(result.pronunciations).toBeUndefined(); expect(result.pronunciationOverrides).toEqual({ NASA: "nasa" });
    expect(result.done.cast).toBeUndefined(); expect(h.gateway.requests).toHaveLength(0);
    const same = await h.pipeline.setLang(id, "de");
    expect(same.input.lang).toBe("de"); expect(callsOf("screenwriter")).toHaveLength(1);
  });
  it("dil değişimi yarıda kalırsa eski senaryo onaylanmaz; sürdürünce yeni senaryo yazılır ve kadrodan önce onay bekler", async () => {
    const h = harness(), id = await h.seed(makeState({ autoApprove: false }, { story, style: STYLE, script: SCRIPT, done: { style: "t", story: "t", script: "t" } }));
    onAgent("screenwriter", () => { throw new Error("kesildi"); });
    await expect(h.pipeline.setLang(id, "de")).rejects.toThrow("kesildi");
    const half = await h.pipeline.load(id);
    expect(half.script).toEqual(SCRIPT); expect(half.done.script).toBeUndefined();
    expect(() => approve(half, "script")).toThrow("henüz bitmedi");
    onAgent("screenwriter", () => SCRIPT); onAgent("scriptDoctor", () => ({ script: SCRIPT, notes: [] }));
    const result = await h.pipeline.run(id);
    expect(result.done.script).toBeDefined(); expect(result.waitingFor).toBe("script");
    expect(result.done.cast).toBeUndefined(); expect(h.gateway.requests).toHaveLength(0);
    approve(result, "script"); expect(result.approvals!.script).toBeDefined();
  });
  it("bitmiş videoda dil değişmez: onaylar ve aşamalar durur, hiçbir ajan ya da ücretli çağrı çalışmaz", async () => {
    const done = { style: "t", story: "t", script: "t", cast: "t", concept: "t", voice: "t", render: "t" };
    const approvals = { script: "approved", concept: "approved", preview: "approved" };
    const h = harness(), id = await h.seed(makeState({ autoApprove: false }, { story, script: SCRIPT, approvals, voice: { s1: voiceOf("s1") }, done }));
    const before = await h.pipeline.load(id);
    await expect(h.pipeline.setLang(id, "de")).rejects.toThrow("dil değişmez");
    expect(await h.pipeline.load(id)).toEqual(before);
    expect(callsOf("screenwriter")).toHaveLength(0); expect(h.gateway.requests).toHaveLength(0);
  });
  it("a reviewed narration edit resynthesizes only its scene and retains unrelated audio and concept drawings", async () => {
    const h = harness(), original = makeState({}, { script: structuredClone(SCRIPT), style: STYLE, approvals: { concept: "approved" }, voice: { s1: voiceOf("s1"), s2: voiceOf("s2") }, done: { style: "t", story: "t", script: "t", cast: "t", concept: "t", voice: "t", render: "t" }, render: { path: "old.mp4", at: "old", exportId: "old-export" } });
    const id = await h.seed(original);
    await saveNarrationEdit({ id, store: h.store, repo: new EpisodeRepo(h.store), sceneId: "s1", narration: "Yeni anlatım.", fingerprint: episodeFingerprint(original) });
    const result = await h.pipeline.run(id, { until: "voice" });
    expect(h.gateway.requests).toHaveLength(1); expect(h.gateway.requests[0]!.run.refId).toBe("s1");
    expect(result.voice!.s2).toEqual(original.voice!.s2); expect(result.voice!.s1!.text).toBe("Yeni anlatım.");
    expect(result.render).toEqual(original.render); expect(callsOf("castingDirector")).toHaveLength(0); expect(render.episode).not.toHaveBeenCalled();
  });
  it("render'dan önce önizleme onayı beklenir (Stüdyo bölümü); onaydan sonra devam eder", async () => {
    const h = harness();
    const before = ["style", "story", "script", "cast", "concept", "voice", "shots", "keyframes", "clips", "timeline"];
    const done = Object.fromEntries(before.map((s) => [s, "t"]));
    const id = await h.seed(makeState({ autoApprove: false }, { done, approvals: { script: "t", concept: "t" } }));
    const state = await h.pipeline.run(id);
    expect(state.waitingFor).toBe("preview");
    expect(state.done.render).toBeUndefined();
    expect(h.logs).toContain("⏸ onay bekleniyor: preview");
  });

  it("paket stili, hikâye ve senaryo; onaysız bölüm senaryo kapısında bekler, model seçimi ve maliyetler kaydedilir", async () => {
    const h = harness();
    h.store.putJsonSync("settings/models.json", { screenwriter: "claude-haiku-5-5" });
    onAgent("storyArchitect", () => story);
    onAgent("screenwriter", () => SCRIPT);
    onAgent("scriptDoctor", () => ({ notes: ["Open with the danger"], script: { ...SCRIPT, scenes: SCRIPT.scenes.map((s) => ({ ...s, narration: `${s.narration} yedi` })) } }));
    const id = await h.seed(makeState({ stylePack: "flat-explainer" }));

    const state = await h.pipeline.run(id);
    expect(state.style?.pack).toBe("flat-explainer");
    expect(state.story?.title).toBe("Atlı Posta");
    expect(state.script?.scenes[0]!.narration).toMatch(/yedi$/);
    expect(state.scriptNotes).toEqual(["Open with the danger"]);
    expect(state.waitingFor).toBe("script");
    expect(state.done.cast).toBeUndefined();
    expect(state.agentCostUsd).toBeCloseTo(0.03);
    expect(state.stats?.story?.durationMs).toBeGreaterThanOrEqual(0);
    // Kullanıcının model seçimi ajana iletilir ve günlüğe yazılır.
    expect((callsOf("screenwriter")[0]!.args[2] as { models: object }).models).toEqual({ screenwriter: "claude-haiku-5-5" });
    expect(h.logs).toContain("  model seçimi: screenwriter → claude-haiku-5-5");
    expect(h.logs).toContain("⏸ onay bekleniyor: script");
    expect(h.logs.some((l) => l.includes("stil: "))).toBe(true);
    expect(h.ledger.entries.map((e) => e.providerId)).toEqual(["claude:claude-test", "claude:claude-test", "claude:claude-test"]);
    expect(h.ledger.entries[0]).toMatchObject({ capability: "llm", stage: "story", durationMs: 1500, cacheHit: false });
    const saved = await h.load(id);
    expect(saved.activity?.some((a) => a.level === "stage" && a.msg.startsWith("✓ story"))).toBe(true);
    // Günlük satırı çevrilebilir: Stüdyo seçili dilde gösterir.
    const models = saved.activity?.find((a) => a.text?.key === "log.run.models");
    expect(models?.msg).toBe("model seçimi: screenwriter → claude-haiku-5-5");
    expect(formatText("en", models?.text).trim()).toBe("model choice: screenwriter → claude-haiku-5-5");
    expect(h.store.json("library/lessons.json").lessons[0]).toMatchObject({ target: "script", rule: "Open with the danger" });
    // Kilit bırakıldı.
    expect(h.store.json(`episodes/${id}/run.lock.json`)).toBeNull();
  });

  it("from ve only yeniden üretilen içeriğin onaylarını kaldırır; yalnız render tekrarında önizleme onayı kalır", async () => {
    const h = harness();
    const at = "2026-12-01T00:00:00.000Z";
    const approved = { script: at, concept: at, preview: at };
    const done = Object.fromEntries(STAGES.map((stage) => [stage, at]));
    onAgent("screenwriter", () => SCRIPT);
    onAgent("scriptDoctor", () => ({ script: SCRIPT, notes: [] }));
    onAgent("castingDirector", () => CAST);
    const seed = async () => h.seed(makeState({ autoApprove: false }, { story, script: SCRIPT, style: STYLE, cast: CAST, done: { ...done }, approvals: { ...approved } }));

    const rewritten = await h.pipeline.run(await seed(), { from: "script" });
    expect(rewritten.waitingFor).toBe("script");
    expect(rewritten.approvals).toEqual({});
    expect(rewritten.done.cast).toBeUndefined();

    // Kadrodan yeniden üretim senaryo onayını korur, sonrakileri ister.
    const recast = await h.pipeline.run(await seed(), { from: "cast", until: "cast" });
    expect(recast.approvals).toEqual({ script: at });

    // Yalnız senaryo aşaması: sonraki kapılar yeni metin için yeniden sorulur.
    const only = await h.pipeline.run(await seed(), { only: "script" });
    expect(only.approvals).toEqual({});

    const id = await seed();
    const state = await h.load(id);
    state.waitingFor = "cost";
    state.costRequest = { usd: 1, unknownProviders: [], providerId: "x" } as never;
    await h.pipeline.save(state);
    const rerender = await h.pipeline.run(id, { from: "package", until: "package" }).catch(() => h.load(id));
    expect(rerender.approvals).toEqual(approved);
    expect(rerender.costRequest).toBeUndefined();
  });

  it("until ile durur, from sonrasını siler ve yeniden çalıştırır, only yalnız o aşamayı çalıştırır", async () => {
    const h = harness();
    onAgent("storyArchitect", () => story);
    const id = await h.seed(makeState({ stylePack: "warm-documentary" }));
    let state = await h.pipeline.run(id, { until: "story" });
    expect(Object.keys(state.done)).toEqual(["style", "story"]);
    expect(callsOf("storyArchitect")).toHaveLength(1);

    state = await h.pipeline.run(id, { from: "story", until: "story" });
    expect(callsOf("storyArchitect")).toHaveLength(2);
    expect(state.done.style).toBeDefined();

    onAgent("storyArchitect", () => ({ ...story, title: "Yeni" }));
    state = await h.pipeline.run(id, { only: "story" });
    expect(state.story?.title).toBe("Yeni");
    expect(h.logs).toContain("▶ story (sadece)");
  });

  it("iptal sinyali aşamaya başlamadan durdurur", async () => {
    const h = harness();
    const id = await h.seed(makeState({ stylePack: "flat-explainer" }));
    const ac = new AbortController();
    ac.abort(new Error("iptal"));
    await expect(h.pipeline.run(id, { signal: ac.signal })).rejects.toThrow("iptal");
    expect(await h.load(id)).toMatchObject({ stoppedAt: expect.any(String), done: {} });
  });

  it("aşama sırasında iptal edilen bölüm hata değil 'durdu' kaydı alır, deneme kaydı düşer; devam edince işaret silinir", async () => {
    const h = harness();
    const ac = new AbortController();
    onAgent("storyArchitect", () => { ac.abort(new Error("iptal")); return story; });
    const id = await h.seed(makeState({ stylePack: "flat-explainer" }));
    // Deneme dosyası yazılamasa da durdurma kaydedilir.
    h.store.failPut = (key) => key.endsWith("attempts.json");
    await expect(h.pipeline.run(id, { until: "story", signal: ac.signal })).rejects.toThrow("iptal");
    let saved = await h.load(id);
    expect(saved).toMatchObject({ stoppedAt: expect.any(String), stats: { story: { endedAt: expect.any(String) } } });
    expect(saved.lastError).toBeUndefined();
    expect(saved.done.story).toBeUndefined();

    h.store.failPut = undefined;
    const again = new AbortController();
    onAgent("storyArchitect", () => { again.abort(new Error("iptal")); return story; });
    await expect(h.pipeline.run(id, { until: "story", signal: again.signal })).rejects.toThrow("iptal");
    expect(h.store.json(`episodes/${id}/attempts.json`).at(-1)).toMatchObject({ stage: "story", outcome: "stopped" });

    onAgent("storyArchitect", () => story);
    saved = await h.pipeline.run(id, { until: "story" });
    expect(saved.stoppedAt).toBeUndefined();
    expect(saved.done.story).toBeDefined();
  });

  it("aşama hatası durumda kalır (Error ve düz değer), kilit bırakılır", async () => {
    const h = harness();
    onAgent("storyArchitect", () => {
      throw new Error("model çöktü");
    });
    const id = await h.seed(makeState({ stylePack: "flat-explainer" }));
    await expect(h.pipeline.run(id)).rejects.toThrow("model çöktü");
    let saved = await h.load(id);
    expect(saved.lastError).toMatchObject({ stage: "story", message: "model çöktü" });
    expect(saved.stats?.story?.endedAt).toBeDefined();
    expect(saved.activity?.at(-1)).toMatchObject({ level: "error", stage: "story", msg: "model çöktü" });

    // Hata metnindeki anahtar bölüm kaydına (API'nin döndürdüğü alan) girmez.
    onAgent("storyArchitect", () => { throw new Error("reddedildi https://x/v1?key=fake-key Bearer fake-token"); });
    await expect(h.pipeline.run(id)).rejects.toThrow();
    expect((await h.load(id)).lastError?.message).toBe("reddedildi https://x/v1 Bearer [gizli]");

    onAgent("storyArchitect", () => {
      throw "düz hata";
    });
    await expect(h.pipeline.run(id)).rejects.toBe("düz hata");
    saved = await h.load(id);
    expect(saved.lastError?.message).toBe("düz hata");
  });

  it("kilit bırakılamazsa çalıştırma yine de sonuç döndürür", async () => {
    const h = harness();
    onAgent("storyArchitect", () => {
      // Aşama sürerken kilit dosyasına yazma bozulur: bırakma hatası yutulur.
      h.store.failPut = (k) => k.endsWith("run.lock.json");
      return story;
    });
    const id = await h.seed(makeState({ stylePack: "flat-explainer" }));
    const state = await h.pipeline.run(id, { until: "story" });
    expect(state.done.story).toBeDefined();
  });

  it("başarısız ama ödenmiş ajan çağrısı maliyete ve deftere yazılır", async () => {
    const h = harness();
    onAgent("storyArchitect", () => {
      throw new AgentError("tur sınırı", 0.05, "claude-opus", "story-architect");
    });
    const id = await h.seed(makeState({ stylePack: "flat-explainer" }));
    await expect(h.pipeline.run(id)).rejects.toThrow("tur sınırı");
    const saved = await h.load(id);
    expect(saved.agentCostUsd).toBeCloseTo(0.05);
    expect(h.logs).toContain("  ajan story-architect başarısız · $0.050");
    expect(h.ledger.entries[0]).toMatchObject({ providerId: "claude:claude-opus", error: "tur sınırı", stage: "story" });

    // Ajan/model bilinmiyorsa "?"; maliyetsiz hata deftere yazılmaz.
    onAgent("storyArchitect", () => {
      throw new AgentError("şema", 0.01);
    });
    await expect(h.pipeline.run(id)).rejects.toThrow("şema");
    expect(h.logs).toContain("  ajan ? başarısız · $0.010");
    expect(h.ledger.entries[1]!.providerId).toBe("claude:?");
    onAgent("storyArchitect", () => {
      throw new AgentError("bedava", 0);
    });
    await expect(h.pipeline.run(id)).rejects.toThrow("bedava");
    expect(h.ledger.entries).toHaveLength(2);
  });

  it("yedek zincirinin gideri model başına bir kez deftere ve bölüm toplamına yazılır", async () => {
    const h = harness();
    const spent = [
      { agent: "story-architect", model: "claude-opus", costUsd: 0.11 },
      { agent: "story-architect", model: "claude-haiku", costUsd: 0.07 },
    ];
    // Hepsi düşer.
    onAgent("storyArchitect", () => {
      throw new AgentError("zincir", 0.18, "claude-haiku", "story-architect", false, undefined, spent);
    });
    const id = await h.seed(makeState({ stylePack: "flat-explainer" }));
    await expect(h.pipeline.run(id)).rejects.toThrow("zincir");
    expect((await h.load(id)).agentCostUsd).toBeCloseTo(0.18);
    expect(h.ledger.entries).toMatchObject([
      { providerId: "claude:claude-opus", refId: "story-architect", estimateMicros: 110_000, error: "zincir" },
      { providerId: "claude:claude-haiku", refId: "story-architect", estimateMicros: 70_000, error: "zincir" },
    ]);

    // Yedek başarılı olur.
    const agents = await import("@ys/agents");
    vi.mocked(agents.storyArchitect).mockResolvedValueOnce({ data: story, name: "story-architect", model: "claude-haiku", costUsd: 0.18, durationMs: 9, spent } as never);
    const before = h.ledger.entries.length;
    await h.pipeline.run(id, { until: "story" });
    const rows = h.ledger.entries.slice(before);
    expect(rows).toMatchObject([
      { providerId: "claude:claude-opus", estimateMicros: 110_000, capability: "llm" },
      { providerId: "claude:claude-haiku", estimateMicros: 70_000, durationMs: 9 },
    ]);
    expect(rows[0]!.error).toBeUndefined();
    expect((await h.load(id)).agentCostUsd).toBeCloseTo(0.36);
  });
});

describe("stil aşaması", () => {
  it("font adayları indirilemezse stili sürdürür ve yerel varsayılana döner", async () => {
    const fontFetch = vi.fn(async () => new Response(null, { status: 503 }));
    const h = harness({ fontFetch: fontFetch as typeof fetch });
    onAgent("stylePicker", () => ({ packId: "chibi", reason: "uygun", fonts: {
      heading: { primary: "unknown", alternative: "ibm-plex-sans", reason: "Belirgin." },
      body: { primary: "ibm-plex-sans", alternative: "unknown", reason: "Okunaklı." },
    } }));
    const id = await h.seed(makeState({ lang: "tr" }));
    const state = await h.pipeline.run(id, { until: "style" });
    expect(state.style?.pack).toBe("chibi");
    expect(state.fonts).toMatchObject({ captionLook: "plain", reason: { heading: "Stilin varsayılan yazı tipi kullanılıyor.", body: "Stilin varsayılan yazı tipi kullanılıyor." } });
    expect(h.logs.some((line) => line.includes("yazı tipleri") && line.includes("stilin varsayılanı"))).toBe(true);
    expect(fontFetch).toHaveBeenCalled();
  });
  it("stili elle seçilen videoda yazı tipini hikâye planı seçer; seri ve tam kullanıcı seçimi listeyi kaldırır", async () => {
    const fontFetch = vi.fn(async () => new Response(null, { status: 503 }));
    const h = harness({ fontFetch: fontFetch as typeof fetch });
    const seen: string[][] = [];
    onAgent("storyArchitect", (_brief, _deps, list: { id: string }[]) => {
      seen.push(list.map((f) => f.id));
      return { ...story, fonts: { heading: { primary: "inter", alternative: "lato", reason: "Net." }, body: { primary: "lato", alternative: "inter", reason: "Okunur." } } };
    });
    const first = await h.seed(makeState({ lang: "tr", stylePack: "chibi", series: "Yazı" }));
    const state = await h.pipeline.run(first, { until: "story" });
    expect(seen[0]).toContain("inter");
    expect(state.story).not.toHaveProperty("fonts");
    expect(state.fonts?.captionLook).toBe("plain");
    expect(fontFetch).toHaveBeenCalled();

    const next = await h.seed(makeState({ lang: "tr", stylePack: "chibi", series: "yazı" }));
    await h.pipeline.run(next, { until: "story" });
    expect(seen[1]).toEqual([]);

    const chosen = await h.seed(makeState({ lang: "tr", stylePack: "chibi", fontChoice: { heading: "inter", body: "lato" } }));
    await h.pipeline.run(chosen, { until: "story" });
    expect(seen[2]).toEqual([]);

    const broken = await h.seed(makeState({ lang: "tr", stylePack: "chibi", series: "Yazı" }));
    const list = vi.spyOn(h.store, "list").mockRejectedValue(new Error("depo"));
    const failed = await h.pipeline.run(broken, { until: "story" });
    expect(seen[3]).toContain("inter");
    expect(failed.done.story).toBeDefined();
    list.mockRestore();

    // Serinin birden çok bölümü yazı tipi taşıyorsa en yenisi alınır; kendi yazı tipi olan bölümünki durur.
    const third = await h.seed(makeState({ lang: "tr", stylePack: "chibi", series: "Yazı" }));
    expect((await h.pipeline.run(third, { until: "story" })).fonts).toBeDefined();
    expect(seen[4]).toEqual([]);
    const own = { reason: { heading: "h", body: "b" }, captionLook: "bold" as const };
    const held = await h.seed(makeState({ lang: "tr", stylePack: "chibi" }, { fonts: own }));
    expect((await h.pipeline.run(held, { until: "story" })).fonts).toEqual(own);
  });

  it("özel stil sanat yönetmeninden gelir", async () => {
    const h = harness();
    onAgent("artDirector", () => ({ ...STYLE, artStyle: "Özel çizim" }));
    const id = await h.seed(makeState({ stylePack: "custom" }));
    const state = await h.pipeline.run(id, { until: "style" });
    expect(state.style?.artStyle).toBe("Özel çizim");
    expect(h.logs).toContain("  özel stil: Özel çizim");
  });

  it("otomatik çizgi video seçimi fotoğraf stillerini dışarıda tutar", async () => {
    const h = harness();
    onAgent("stylePicker", () => ({ packId: "chibi", reason: "uygun" }));
    const id = await h.seed(makeState({ motionMode: "vector" }));
    await h.pipeline.run(id, { until: "style" });
    const packs = callsOf("stylePicker").at(-1)!.args[1] as typeof STYLE_PACKS;
    const ids = packs.map((pack) => pack.id);
    for (const id of ["semi-real-portrait", "animated-film-3d", "game-hero-3d", "fantasy-hero"]) expect(ids).not.toContain(id);
    for (const id of ["chibi", "sticker", "caricature", "webtoon", "ligne-claire", "rubber-hose", "karagoz-shadow"]) expect(ids).toContain(id);
    expect(ids).toContain("photoreal-cinematic");
  });

  it("otomatik seçim: seri önceki paketi devralır; seri yoksa ajan seçer, bilinmeyen paket ilk pakete düşer", async () => {
    const h = harness();
    const old = makeState({ series: "Posta Tarihi" }, { style: { ...STYLE, pack: "ottoman-miniature" } });
    await h.seed(old);
    const id = await h.seed(makeState({ series: " posta  tarihi " }));
    let state = await h.pipeline.run(id, { until: "style" });
    expect(state.style?.pack).toBe("ottoman-miniature");
    expect(h.logs.some((l) => l.includes('stil (seri "posta  tarihi")'))).toBe(true);
    expect(callsOf("stylePicker")).toHaveLength(0);

    onAgent("stylePicker", () => ({ packId: "yok-boyle-paket", reason: "konuya uygun" }));
    const solo = await h.seed(makeState());
    state = await h.pipeline.run(solo, { until: "style" });
    expect(state.style?.pack).toBe(STYLE_PACKS[0]!.id);
    expect(h.logs.some((l) => l.includes("stil (otomatik)") && l.endsWith(": konuya uygun"))).toBe(true);

    onAgent("stylePicker", () => ({ packId: "vintage-engraving", reason: "eski" }));
    const fresh = await h.seed(makeState({ series: "Yeni Seri" }));
    state = await h.pipeline.run(fresh, { until: "style" });
    expect(state.style?.pack).toBe("vintage-engraving");
  });
});

describe("senaryo aşaması", () => {
  const ready = (extra: Partial<EpisodeState> = {}) => makeState({ stylePack: "flat-explainer" }, { story, style: STYLE, done: { style: "x", story: "x" }, ...extra });

  it("hikâye yoksa hata", async () => {
    const h = harness();
    const id = await h.seed(makeState({}, { style: STYLE, done: { style: "x" } }));
    await expect(h.pipeline.run(id, { only: "script" })).rejects.toThrow("story yok");
  });

  it("doktor sahne yapısını değiştirirse taslak kullanılır; şişen defter küratörden geçer", async () => {
    const h = harness();
    // Eşiği (10) aşan senaryo dersleri: küratör çağrılır.
    h.store.putJsonSync("library/lessons.json", {
      lessons: Array.from({ length: 11 }, (_, i) => ({ target: "script", rule: `rule number ${i} aaa${i}`, count: 1, firstSeen: "2026-10-01", lastSeen: "2026-10-01", episodes: ["e"] })),
    });
    onAgent("screenwriter", () => SCRIPT);
    onAgent("scriptDoctor", () => ({ notes: [], script: { scenes: [scene("x1")] } }));
    onAgent("lessonCurator", (_target: string, rules: string[]) => ({ rules: [{ rule: "merged rule", sources: rules.map((_, i) => i) }] }));
    const id = await h.seed(ready());
    const state = await h.pipeline.run(id, { until: "script" });
    expect(state.script).toEqual(SCRIPT);
    expect(h.logs.some((l) => l.includes("(sahne yapısı değişti, taslak kullanıldı)"))).toBe(true);
    expect(h.logs).toContain("  dersler (script): 11 → 1 kural");
    expect(h.store.json("library/lessons.json").lessons).toHaveLength(1);
    expect(h.ledger.entries.filter((e) => e.stage === "review")).toHaveLength(1);
  });

  it("doktor düşerse senarist taslağı kaydedilir; devamda senarist yeniden çağrılmaz, aşama bitince taslak silinir", async () => {
    const h = harness();
    onAgent("screenwriter", () => SCRIPT);
    onAgent("scriptDoctor", () => {
      throw new Error("doktor düştü");
    });
    const id = await h.seed(ready());
    await h.pipeline.run(id, { until: "script" }).catch(() => {});
    expect((await h.load(id)).scriptDraft?.script).toEqual(SCRIPT);
    expect(callsOf("screenwriter")).toHaveLength(1);

    onAgent("scriptDoctor", () => ({ notes: ["n"], script: SCRIPT }));
    const state = await h.pipeline.run(id, { until: "script" });
    expect(callsOf("screenwriter")).toHaveLength(1);
    expect(h.logs).toContain("  taslak: önceki çalıştırmanın taslağı kullanıldı");
    expect(state.script).toEqual(SCRIPT);
    expect(state.scriptDraft).toBeUndefined();
  });

  it("küratör başarısız olursa defter olduğu gibi kalır (Error ve düz değer)", async () => {
    const h = harness();
    h.store.putJsonSync("library/lessons.json", {
      lessons: Array.from({ length: 11 }, (_, i) => ({ target: "script", rule: `kural ${i} bbb${i}`, count: 1, firstSeen: "x", lastSeen: "x", episodes: ["e"] })),
    });
    onAgent("screenwriter", () => SCRIPT);
    onAgent("scriptDoctor", () => ({ notes: [], script: SCRIPT }));
    onAgent("lessonCurator", () => {
      throw new Error("küratör düştü");
    });
    const id = await h.seed(ready());
    await h.pipeline.run(id, { until: "script" });
    expect(h.logs).toContain("  ders küratörü atlandı: küratör düştü");
    expect(h.store.json("library/lessons.json").lessons).toHaveLength(11);

    onAgent("lessonCurator", () => {
      throw "düz";
    });
    await h.pipeline.run(id, { only: "script" });
    expect(h.logs).toContain("  ders küratörü atlandı: düz");
  });
});

describe("kadro aşaması", () => {
  it("senaryo ya da stil yoksa hata", async () => {
    const h = harness();
    const id = await h.seed(makeState({}, { style: STYLE }));
    await expect(h.pipeline.run(id, { only: "cast" })).rejects.toThrow("script/style yok");
  });

  it("vektör dışı modda kütüphaneye bakılmaz; değişen varlığın konsepti atılır, onay yoksa dokunulmaz", async () => {
    const h = harness();
    onAgent("castingDirector", (_s: unknown, _st: unknown, _d: unknown, library: unknown[]) => {
      expect(library).toEqual([]);
      return { ...CAST, characters: [{ ...CAST.characters[0]!, name: "Başka" }] };
    });
    const id = await h.seed(
      makeState({}, { style: STYLE, script: SCRIPT, cast: CAST, concept: { candidates: { c1: [{ key: "k", mimeType: "image/png" }] }, selected: {} } }),
    );
    const state = await h.pipeline.run(id, { only: "cast" });
    expect(state.concept?.candidates.c1).toBeUndefined();
    expect(state.approvals).toBeUndefined();
    expect(h.logs).toContain("  1 karakter, 1 mekân");
  });

  it("vektör modu: kütüphane karakteri tekrar kullanılır, insan olmayanlar nesneye döner, eski kadronun bayat çizimleri atılır", async () => {
    const h = harness();
    // Kütüphanede aynı stil ve çizgi stilinde onaylı bir karakter.
    const libKey = `library/vector/character/${"a".repeat(32)}.svg`;
    h.store.putJsonSync(`${libKey}.json`, {
      check: { kind: "character", name: "Rider", recognizable: 9, passed: true },
      identity: { name: "Rider", description: "young rider", artStyle: STYLE.artStyle, lineStyle: "outline", episodes: [] },
    });
    const newCast = {
      characters: [
        { id: "c1", name: "Rider", kind: "person", role: "r", visualDescription: "young rider", scenes: ["s1"], reuse: "a".repeat(32) },
        { id: "c3", name: "Horse", kind: "animal", role: "h", visualDescription: "brown horse v2", scenes: ["s1"], reference: "Mustang horse" },
        { id: "c4", name: "Bag", kind: "object", role: "b", visualDescription: "mail bag", scenes: ["s1"] },
      ],
      locations: [{ id: "l1", name: "Station", visualDescription: "relay station", scenes: ["s1"] }],
    };
    onAgent("castingDirector", (_s: unknown, _st: unknown, _d: unknown, library: { id: string }[]) => {
      expect(library.map((l) => l.id)).toEqual(["a".repeat(32)]);
      return newCast;
    });
    const id = await h.seed(
      makeState(
        { motionMode: "vector", lineStyle: "outline" },
        {
          style: STYLE,
          script: SCRIPT,
          cast: {
            characters: [
              CAST.characters[0]!,
              { id: "c2", name: "Old", kind: "person", role: "o", visualDescription: "old", scenes: [] },
            ],
            locations: CAST.locations,
          } as never,
          concept: {
            candidates: { c1: [{ key: "k1", mimeType: "image/svg+xml" }], c2: [{ key: "k2", mimeType: "image/svg+xml" }] },
            selected: { l1: { key: "k3", mimeType: "image/svg+xml" } },
          },
          approvals: { script: "x", concept: "x" },
          vectorProps: {
            "p-desk": { description: "desk" },
            c1: { description: "young rider" },
            c3: { description: "brown horse" },
            c4: { description: "mail bag", key: "drawn" },
            c5: { description: "gone" },
          },
        },
      ),
    );
    const state = await h.pipeline.run(id, { only: "cast" });
    expect(state.concept?.candidates).toEqual({ c1: [{ key: "k1", mimeType: "image/svg+xml" }] });
    expect(state.concept?.selected.l1).toBeDefined();
    expect(state.approvals).toEqual({ script: "x" });
    // c1 insan (nesne değil), c3 tarifi değişti, c5 kadroda yok: atılır; c4 aynı (çizimi korunur); p-desk kadro dışı.
    expect(Object.keys(state.vectorProps!).sort()).toEqual(["c3", "c4", "p-desk"]);
    expect(state.vectorProps!.c4!.key).toBe("drawn");
    expect(state.vectorProps!.c3).toMatchObject({ description: "brown horse v2", kind: "prop", reference: "Mustang horse" });
    expect(state.cast!.characters.map((c) => c.id)).toEqual(["c1"]);
    expect(h.logs).toContain("  ♻ kütüphaneden tekrar kullanılacak: Rider");
    expect(h.logs).toContain("  insan olmayan 2 oyuncu nesne olarak çizilecek: Horse, Bag");
  });

  it("vektör modu: kişi diye işaretlenmiş cihaz nesneye döner; insan ve maskot kişi kalır", async () => {
    const h = harness();
    onAgent("castingDirector", () => ({
      characters: [
        { id: "c1", name: "Gosling", kind: "person", role: "Java's creator, engineer at Sun", visualDescription: "Man with glasses", scenes: ["s1"] },
        { id: "c2", name: "Duke", kind: "person", role: "Java mascot waving on screens", visualDescription: "Cartoon mascot: a wedge-shaped figure", scenes: ["s1"] },
        { id: "c3", name: "Star7", kind: "person", role: "Early handheld prototype device", visualDescription: "Handheld PDA prototype: boxy plastic body, small touchscreen", scenes: ["s1"] },
        // Anlatıcı robot "object" gelmiş (7 Kas, LLM bölümü): gövdeli figür kişiye döner; rolündeki cihaz adı onu geri çevirmez.
        { id: "c4", name: "Narrator Bot", kind: "object", role: "Friendly computer assistant who narrates", visualDescription: "Small friendly robot with a square head, thin stick arms and legs", scenes: ["s1"] },
        { id: "c5", name: "Helper", kind: "person", role: "Chat robot on the computer", visualDescription: "Friendly robot standing beside the desk", scenes: ["s1"] },
      ],
      locations: CAST.locations,
    }));
    const id = await h.seed(makeState({ motionMode: "vector" }, { style: STYLE, script: SCRIPT }));
    const state = await h.pipeline.run(id, { only: "cast" });
    expect(state.cast!.characters.map((c) => c.id)).toEqual(["c1", "c2", "c4", "c5"]);
    expect(state.vectorProps!.c4).toBeUndefined();
    expect(h.logs).toContain("  Narrator Bot nesne diye işaretlenmişti ama tarifi gövdeli bir figür (robot, maskot): kişi olarak çizilecek");
    expect(state.vectorProps!.c3).toMatchObject({ kind: "prop", description: "Handheld PDA prototype: boxy plastic body, small touchscreen" });
    expect(h.logs).toContain("  Star7 kişi diye işaretlenmişti ama tarifi bir cihaz/eşya: nesne olarak çizilecek");
  });

  it("değişiklik yoksa konsept onayı korunur", async () => {
    const h = harness();
    onAgent("castingDirector", () => CAST);
    const id = await h.seed(
      makeState({}, { style: STYLE, script: SCRIPT, cast: CAST, approvals: { concept: "x" }, concept: { candidates: {}, selected: { c1: { key: "k", mimeType: "image/png" } } } }),
    );
    const state = await h.pipeline.run(id, { only: "cast" });
    expect(state.approvals?.concept).toBe("x");
    expect(state.concept?.selected.c1).toBeDefined();
  });
});

describe("konsept aşaması (görsel model)", () => {
  it("kadro yoksa hata", async () => {
    const h = harness();
    const id = await h.seed(makeState());
    await expect(h.pipeline.run(id, { only: "concept" })).rejects.toThrow("cast yok");
  });

  it("ilk tur: karakter başına 3, mekân başına 2 aday; onaysız bölümde seçim yapılmaz", async () => {
    const h = harness({ concurrency: 2 });
    const id = await h.seed(makeState({ tier: "premium" }, { style: STYLE, cast: CAST, done: { style: "x", story: "x", script: "x", cast: "x" } }));
    h.gateway.generate.mockImplementationOnce(async (req, run) => {
      await h.store.put("assets/c.png", new Uint8Array([1]));
      return { files: [{ key: "assets/c.png", mimeType: "image/png" }], providerId: "img:fake", cacheHit: true, req, run };
    });
    const state = await h.pipeline.run(id, { until: "concept" });
    expect(state.concept!.candidates.c1).toHaveLength(3);
    expect(state.concept!.candidates.l1).toHaveLength(2);
    expect(state.concept!.selected).toEqual({});
    expect(state.concept!.round).toBe(0);
    const reqs = h.gateway.generate.mock.calls.map((c) => c[0]);
    expect(reqs.every((r) => r.quality === "hero" && r.prompt!.includes(FRAME_RULES))).toBe(true);
    expect(reqs.map((r) => r.seed).sort()).toEqual([1, 1, 2, 2, 3]);
    expect(h.logs.some((l) => l.includes(", önbellek)"))).toBe(true);
  });

  it("yeni adaylar: tur artar, önceki seçim ilk aday ve seçili kalır", async () => {
    const h = harness();
    const sel = { key: "assets/old.png", mimeType: "image/png" };
    const id = await h.seed(makeState({}, { style: STYLE, cast: CAST, concept: { candidates: { c1: [sel] }, selected: { c1: sel }, round: 1 } }));
    const state = await h.pipeline.run(id, { only: "concept" });
    expect(state.concept!.round).toBe(2);
    expect(state.concept!.candidates.c1![0]).toEqual(sel);
    expect(state.concept!.candidates.c1).toHaveLength(4);
    expect(state.concept!.selected).toEqual({ c1: sel });
    expect(h.gateway.requests.map((r) => r.req.seed)).toContain(21);
  });

  it("ilk konsept 'yeni adaylar' ile başlatılırsa tur 1 olur, korunacak seçim yoktur", async () => {
    const h = harness();
    const id = await h.seed(makeState({}, { style: STYLE, cast: { characters: [], locations: CAST.locations } }));
    const state = await h.pipeline.run(id, { only: "concept" });
    expect(state.concept!.round).toBe(0);
    expect(state.concept!.candidates.l1).toHaveLength(2);
    expect(h.gateway.generate.mock.calls.map((c) => c[0].seed)).toEqual([1, 2]);
  });

  it("hata sonrası devam: aynı tur, aynı görsel ikinci kez eklenmez; otomatik onayda ilk aday seçilir", async () => {
    const h = harness();
    h.gateway.generate.mockImplementation(async (_req, run) => {
      const key = `assets/${run.refId}.png`;
      await h.store.put(key, new Uint8Array([1]));
      return { files: [{ key, mimeType: "image/png" }], providerId: "img:fake", cacheHit: false };
    });
    const prev = { key: "assets/c1.png", mimeType: "image/png" };
    const id = await h.seed(
      makeState({ autoApprove: true }, { style: STYLE, cast: CAST, concept: { candidates: { c1: [prev] }, selected: {} }, done: { style: "x", story: "x", script: "x", cast: "x" } }),
    );
    const state = await h.pipeline.run(id, { until: "concept" });
    expect(state.concept!.round).toBe(0);
    expect(state.concept!.candidates.c1).toEqual([prev]);
    expect(state.concept!.selected).toEqual({ c1: prev, l1: { key: "assets/l1.png", mimeType: "image/png" } });
  });
});

describe("kadro durağında tek üye (görsel model)", () => {
  const images = (h: ReturnType<typeof harness>) =>
    h.gateway.generate.mockImplementation(async (req, run) => {
      const key = `assets/${run.refId}-${req.seed}.png`;
      await h.store.put(key, new Uint8Array([1]));
      return { files: [{ key, mimeType: "image/png" }], providerId: "img:fake", cacheHit: false };
    });
  const chosen = (id: string) => ({ key: `assets/${id}-old.png`, mimeType: "image/png" });
  const seeded = () => {
    const concept = { candidates: { c1: [chosen("c1")], l1: [chosen("l1")] }, selected: { c1: chosen("c1"), l1: chosen("l1") } };
    // Ekleme kadroyu değiştirir: paylaşılan sabit kopyalanır.
    return makeState({}, { style: STYLE, script: SCRIPT, cast: structuredClone(CAST), concept, done: { style: "x", story: "x", script: "x", cast: "x", concept: "x" } });
  };

  it("yeniden çizim yalnız o üyenin adaylarını üretir, notu ekler ve ilk yenisini seçer", async () => {
    const h = harness();
    images(h);
    const state = seeded();
    await redrawCast(h.store, state, "c1", "daha genç");
    const id = await h.seed(state);
    const after = await h.pipeline.run(id, { until: "concept" });
    const reqs = h.gateway.generate.mock.calls.map((c) => c[0]);
    expect(reqs.map((r) => r.seed)).toEqual([1011, 1012, 1013]);
    expect(reqs.every((r) => r.prompt!.includes("Producer note: daha genç"))).toBe(true);
    expect(after.concept!.selected).toEqual({ c1: { key: "assets/c1-1011.png", mimeType: "image/png" }, l1: chosen("l1") });
    expect(after.castDraw).toBeUndefined();
  });

  it("ücret onayı yeniden çizimi durdurunca öbür seçimler kaybolmaz; onaydan sonra yalnız o üye çizilir", async () => {
    const h = harness();
    images(h);
    const state = seeded();
    await redrawCast(h.store, state, "c1");
    const id = await h.seed(state);
    h.gateway.generate.mockRejectedValueOnce(new CostApprovalRequiredError("img:paid", "t2i", 200_000, 0));
    h.gateway.generate.mockRejectedValueOnce(new CostApprovalRequiredError("img:paid", "t2i", 200_000, 0));
    h.gateway.generate.mockRejectedValueOnce(new CostApprovalRequiredError("img:paid", "t2i", 200_000, 0));
    const waiting = await h.pipeline.run(id, { until: "concept" });
    expect(waiting.waitingFor).toBe("cost");
    expect(waiting.concept!.selected).toEqual({ l1: chosen("l1") });
    const after = await h.pipeline.run(id, { until: "concept" });
    expect(after.concept!.selected.l1).toEqual(chosen("l1"));
    expect(after.concept!.selected.c1).toEqual({ key: "assets/c1-1011.png", mimeType: "image/png" });
  });

  it.each(["concept", "cast"] as const)("yarım kalan tek üye isteği %s yeniden çalışınca konsepti daraltmaz", async (only) => {
    const h = harness();
    images(h);
    onAgent("castingDirector", () => structuredClone(CAST));
    const state = seeded();
    await redrawCast(h.store, state, "c1");
    const id = await h.seed(state);
    const after = await h.pipeline.run(id, { only });
    expect(after.castDraw).toBeUndefined();
    if (only === "concept") {
      // Yeni tur herkesi çizer; yeniden çizdirilen üye de yeni seed alır.
      expect(h.gateway.generate.mock.calls.map((c) => c[0].seed).sort((a, b) => a! - b!)).toEqual([11, 12, 11011, 11012, 11013]);
    }
  });

  it("eklenen yer iki adayla çizilir", async () => {
    const h = harness();
    images(h);
    const state = seeded();
    await addCast(h.store, state, { kind: "place", name: "Kule", description: "taş kule" });
    const id = await h.seed(state);
    const after = await h.pipeline.run(id, { until: "concept" });
    expect(h.gateway.generate).toHaveBeenCalledTimes(2);
    expect(after.concept!.candidates.u1).toHaveLength(2);
    expect(after.concept!.selected.u1).toBeUndefined();
    expect(after.concept!.selected.c1).toEqual(chosen("c1"));
  });
});

describe("seslendirme aşaması", () => {
  const voiced = (extra: Partial<EpisodeState> = {}) => makeState({ voiceId: "v1" }, { script: SCRIPT, ...extra });

  it("senaryo yoksa hata; seslendirilecek sahne yoksa hiçbir şey yapılmaz", async () => {
    const h = harness();
    const id = await h.seed(makeState());
    await expect(h.pipeline.run(id, { only: "voice" })).rejects.toThrow("script yok");
    const done = await h.seed(voiced({ voice: { s1: voiceOf("s1"), s2: { ...voiceOf("s2"), text: undefined } } }));
    await h.pipeline.run(done, { only: "voice" });
    expect(h.gateway.generate).not.toHaveBeenCalled();
  });

  it("sesi yenile: yalnız o sahne, önbellekten dönmesin diye yeni bir seed ile okunur", async () => {
    const h = harness();
    const id = await h.seed(voiced({ voice: { s1: voiceOf("s1"), s2: { ...voiceOf("s2"), text: undefined } } }));
    for (const count of [1, 2]) {
      const state = await h.load(id);
      revoiceScene(state, "s1");
      await h.pipeline.save(state);
      await h.pipeline.run(id, { only: "voice" });
      expect(h.gateway.requests.at(-1)).toMatchObject({ req: { seed: count }, run: { refId: "s1" } });
    }
    expect(h.gateway.requests).toHaveLength(2);
  });

  it("seçilen ses: yalnız o servise, adıyla istenir; yeniden seslendirmede telaffuz ajanı yeniden sorulmaz", async () => {
    const h = harness();
    const id = await h.seed(voiced({ voice: { s1: voiceOf("s1"), s2: voiceOf("s2") }, voiceProviderId: "eski:tts" }));
    const state = await h.load(id);
    state.input.voiceChoice = { providerId: "a:tts", voiceId: "nova" };
    delete state.voice;
    delete state.voiceProviderId;
    state.retime = narrationKey(state);
    await h.pipeline.save(state);
    const asked = callsOf("pronouncer").length;
    await h.pipeline.run(id, { only: "voice" });
    expect(callsOf("pronouncer")).toHaveLength(asked);
    expect(h.gateway.requests).toHaveLength(2);
    for (const { req, run } of h.gateway.requests) {
      expect(req).toMatchObject({ providerId: "a:tts", voiceId: "nova", voicePinned: true });
      expect(run.policy).toMatchObject({ order: ["a:tts"], allow: ["a:tts"] });
    }
  });

  it("seçilen servis bağlı değilse ya da düşerse başka servise geçilmez", async () => {
    const h = harness();
    const chosen = () => makeState({ voiceChoice: { providerId: "a:tts" } }, { script: SCRIPT });
    h.gateway.plan.mockImplementation(() => []);
    await expect(h.pipeline.run(await h.seed(chosen()), { only: "voice" })).rejects.toThrow("Başka servise geçilmedi");
    expect(h.gateway.generate).not.toHaveBeenCalled();
    h.gateway.plan.mockImplementation(() => [{ adapter: { id: "a:tts" } }]);
    h.gateway.generate.mockRejectedValueOnce(new Error("404 ses yok"));
    const id = await h.seed(chosen());
    await expect(h.pipeline.run(id, { only: "voice" })).rejects.toThrow(/a:tts.*404 ses yok/s);
    expect((await h.load(id)).voice).toEqual({});
    // Harcama sorusu ve bütçe olduğu gibi gider; seçim yoksa hata da eskisi gibidir.
    h.gateway.generate.mockRejectedValueOnce(new BudgetExceededError(msg("gw.budget", { episode: "e" })));
    await expect(h.pipeline.run(await h.seed(chosen()), { only: "voice" })).rejects.toThrow(BudgetExceededError);
    h.gateway.generate.mockRejectedValueOnce(new Error("ham hata"));
    await expect(h.pipeline.run(await h.seed(voiced()), { only: "voice" })).rejects.toThrow(/^ham hata$/);
  });

  it("zamanlamalı TTS yoksa düz TTS + tahmini zamanlama; metni değişen sahne yeniden seslendirilir", async () => {
    const h = harness();
    h.gateway.plan.mockImplementation((req: { capability: string }) => (req.capability === "tts" ? [{ adapter: { id: "tts:plain" } }] : []));
    h.gateway.generate.mockImplementation(async (req, run) => {
      const key = `assets/voice/${run.refId}.wav`;
      await h.store.put(key, new Uint8Array([1]));
      return { files: [{ key, mimeType: "audio/x-unknown" }], providerId: "tts:plain", cacheHit: false, capability: req.capability };
    });
    const id = await h.seed(voiced({ voice: { s1: { ...voiceOf("s1"), text: "eski metin" } } }));
    // Sesin baştaki ve sondaki sessizliğinde kelime yok (align.ts).
    media.silences.mockResolvedValueOnce([
      { start: 0, end: 100 },
      { start: 1900, end: 2000 },
    ]);
    const state = await h.pipeline.run(id, { only: "voice" });
    expect(media.silences.mock.calls[0]).toEqual([expect.any(Uint8Array), "bin", 2000]);
    expect([state.voice!.s1!.words[0]!.startMs, state.voice!.s1!.words.at(-1)!.endMs]).toEqual([100, 1900]);
    expect(h.gateway.generate.mock.calls.map((c) => [c[0].capability, c[1].policy.allow])).toEqual([
      ["tts", ["tts:plain"]],
      ["tts", ["tts:plain"]],
    ]);
    expect(media.probe.mock.calls[0]).toEqual([expect.any(Uint8Array), "bin"]);
    expect(state.voice!.s1).toMatchObject({ durationMs: 2000, estimatedTiming: true, text: SCRIPT.scenes[0]!.narration });
    expect(state.voice!.s1!.words.length).toBe(6);
    expect(state.voiceProviderId).toBe("tts:plain");
    expect(h.logs).toContain("  s1: 2.0 sn (tts:plain)");
  });

  it("yarıda kalan bölümde karttaki ses değişirse uyarır ve yeni sesi saklar", async () => {
    const h = harness();
    let salt = "alloy";
    h.gateway.plan.mockImplementation(() => [{ adapter: { id: "tts:pinned", cacheSalt: salt } }]);
    pinned(h);
    const script = { ...SCRIPT, scenes: [SCRIPT.scenes[0]!, SCRIPT.scenes[1]!] };
    const id = await h.seed(voiced({ script, voiceProviderId: "tts:pinned", voiceSalt: "alloy", voice: { s1: { key: "k", mimeType: "audio/mpeg", durationMs: 1, words: [], estimatedTiming: true, text: script.scenes[0]!.narration } } }));
    salt = "nova";
    const state = await h.pipeline.run(id, { only: "voice" });
    expect(h.logs.some((l) => l.includes("ses ayarı bu bölüm seslendirilirken değişti"))).toBe(true);
    expect(state.voiceSalt).toBe("nova");
  });

  it("sağlayıcı zamanlaması kullanılır; sabitlenmiş sağlayıcı tercih edilir", async () => {
    const h = harness();
    h.gateway.generate.mockImplementation(async (_req, run) => {
      const key = `assets/voice/${run.refId}.mp3`;
      await h.store.put(key, new Uint8Array([1]));
      return { files: [{ key, mimeType: "audio/mpeg" }], providerId: "tts:pinned", cacheHit: false, words: [{ text: "x", startMs: 0, endMs: 10 }] };
    });
    const id = await h.seed(voiced({ voiceProviderId: "tts:pinned" }));
    const state = await h.pipeline.run(id, { only: "voice" });
    expect(h.gateway.generate.mock.calls[0]![1].policy.allow).toEqual(["tts:pinned"]);
    expect(h.gateway.generate.mock.calls[0]![0].capability).toBe("tts_timestamps");
    // Zamanlar sağlayıcıdan; kelimeler anlatımın kendi kelimeleri (okunuş metninden geri çevrilir).
    expect(state.voice!.s1!.estimatedTiming).toBe(false);
    expect(state.voice!.s1!.words.map((w) => w.text)).toEqual(SCRIPT.scenes[0]!.narration.split(" "));
    expect(state.voice!.s1!.words.every((w) => w.startMs >= 0 && w.endMs <= 10)).toBe(true);
    expect(media.probe.mock.calls[0]![1]).toBe("mp3");
  });

  const pinned = (h: ReturnType<typeof harness>) =>
    h.gateway.generate.mockImplementation(async (_req, run) => {
      const key = `assets/voice/${run.refId}.mp3`;
      await h.store.put(key, new Uint8Array([1]));
      return { files: [{ key, mimeType: "audio/mpeg" }], providerId: "tts:pinned", cacheHit: false };
    });

  it("yabancı terimler TTS'e okunuşlarıyla gider; altyazı yazılışı gösterir, ağız okunuşu izler; ajanın buldukları saklanır", async () => {
    const h = harness();
    pinned(h);
    onAgent("pronouncer", (input: { language: string; known: string[]; text: string }) => {
      expect(input.language).toBe("tr");
      expect(input.known).toContain("C++");
      expect(input.known).toContain("Wozniak");
      expect(input.text).toBe("C++ ile Steve Jobs geldi.\n\nWozniak da geldi.");
      return { terms: [{ written: "Steve Jobs", spoken: "Stiv Cobs" }, { written: "C++", spoken: "yanlış" }, { written: " ", spoken: "x" }, { written: "Apple", spoken: "Apple" }] };
    });
    const script = { ...SCRIPT, scenes: [scene("s1", "C++ ile Steve Jobs geldi."), scene("s2", "Wozniak da geldi.")] };
    const id = await h.seed(voiced({ script, voiceProviderId: "tts:pinned", pronunciations: { Wozniak: "Vozniyak" } }));
    const state = await h.pipeline.run(id, { only: "voice" });
    expect(h.gateway.generate.mock.calls.map((c) => c[0].text)).toEqual(["si pılas pılas ile Stiv Cobs geldi.", "Vozniyak da geldi."]);
    expect(state.pronunciations).toEqual({ Wozniak: "Vozniyak", "Steve Jobs": "Stiv Cobs" });
    const s1 = state.voice!.s1!;
    expect(s1.text).toBe("C++ ile Steve Jobs geldi.");
    expect(s1.spoken).toBe("si pılas pılas ile Stiv Cobs geldi.");
    expect(s1.words.map((w) => [w.text, w.say])).toEqual([
      ["C++", "si pılas pılas"],
      ["ile", undefined],
      ["Steve", "Stiv"],
      ["Jobs", "Cobs"],
      ["geldi.", undefined],
    ]);
    expect(h.logs).toContain("  okunuş: C++ → si pılas pılas, Steve Jobs → Stiv Cobs, Wozniak → Vozniyak");
    expect(callsOf("pronouncer")).toHaveLength(1);
  });

  it("applies a reviewed dictionary only to the changed scene, preserves written captions and prevents agent overrides", async () => {
    const h = harness(); pinned(h);
    const script = { scenes: [scene("s1", "C++ projesi."), scene("s2", "Merhaba.")] };
    const original = voiced({ script, voice: { s1: { ...voiceOf("s1"), text: script.scenes[0]!.narration, spoken: "si pılas pılas projesi." }, s2: { ...voiceOf("s2"), text: script.scenes[1]!.narration } }, done: { voice: "done" }, pronunciationOverrides: { "c++": "bölüm okunuşu" } });
    const id = await h.seed(original); await mutateSharedPronunciations(h.store, 0, { type: "put", entry: { lang: "tr", written: "C++", spoken: "shared" } });
    const preview = previewPronunciationImpact(original, await loadPronunciationBook(h.store));
    await applyPronunciationImpact({ id, store: h.store, repo: new EpisodeRepo(h.store), ...preview });
    onAgent("pronouncer", () => ({ terms: [{ written: "C++", spoken: "wrong" }, { written: "c++", spoken: "also wrong" }] }));
    const result = await h.pipeline.run(id, { only: "voice" });
    expect(h.gateway.generate).toHaveBeenCalledTimes(1); expect(h.gateway.generate.mock.calls[0]![0].text).toBe("bölüm okunuşu projesi.");
    expect(result.voice!.s2).toEqual(original.voice!.s2); expect(result.voice!.s1!.words.map((w) => w.text).join(" ")).toBe(script.scenes[0]!.narration);
    expect(result.voice!.s1!.pronunciation?.revision).toBe(1); expect(result.pronunciationPlan).toBeUndefined();
  });
  it("rejects changed dictionary rules before a reviewed voice batch makes any paid call", async () => {
    const h = harness(), original = voiced({ script: { scenes: [scene("s1", "C++")] }, voice: {} }); const id = await h.seed(original);
    const preview = previewPronunciationImpact(original, await loadPronunciationBook(h.store)); await applyPronunciationImpact({ id, store: h.store, repo: new EpisodeRepo(h.store), ...preview });
    await mutateSharedPronunciations(h.store, 0, { type: "put", entry: { lang: "tr", written: "C++", spoken: "new rules" } });
    await expect(h.pipeline.run(id, { only: "voice" })).rejects.toThrow("sözlüğü değişti");
    expect(h.gateway.generate).not.toHaveBeenCalled(); expect(callsOf("pronouncer")).toHaveLength(0);
  });
  it("resumes partial voice generation after learned terms were saved without repeating the completed scene", async () => {
    const h = harness(); pinned(h); const original = voiced({ script: { scenes: [scene("s1", "Zeta ilk."), scene("s2", "Zeta son.")] }, voice: {} }), id = await h.seed(original);
    const preview = previewPronunciationImpact(original, await loadPronunciationBook(h.store)); await applyPronunciationImpact({ id, store: h.store, repo: new EpisodeRepo(h.store), ...preview });
    onAgent("pronouncer", () => ({ terms: [{ written: "Zeta", spoken: "zeyta" }] }));
    h.gateway.generate.mockImplementationOnce(async () => { const key = "assets/voice/first.mp3"; await h.store.put(key, new Uint8Array([1])); return { files: [{ key, mimeType: "audio/mpeg" }], providerId: "tts:pinned", cacheHit: false }; }).mockRejectedValueOnce(new Error("Temporary provider failure"));
    await expect(h.pipeline.run(id, { only: "voice" })).rejects.toThrow("Temporary provider failure");
    const partial = await h.load(id); expect(partial.pronunciations?.Zeta).toBe("zeyta"); expect(partial.pronunciationPlan).toBeDefined();
    const resumed = await h.pipeline.run(id, { only: "voice" });
    expect(resumed.voice!.s1).toEqual(partial.voice!.s1); expect(resumed.pronunciationPlan).toBeUndefined();
    expect(h.gateway.generate.mock.calls.map((c) => c[1].refId)).toEqual(["s1", "s2", "s2"]);
  });

  it("okunuş ajanı çalışamazsa yalnız yerleşik sözlükle seslendirilir; değişmeyen metinde okunuş alanı yok", async () => {
    const h = harness();
    pinned(h);
    onAgent("pronouncer", () => {
      throw new Error("ajan düştü");
    });
    const script = { ...SCRIPT, scenes: [scene("s1", "Python dili."), scene("s2", "bir iki üç")] };
    const base = voiced({ script, voiceProviderId: "tts:pinned" });
    const id = await h.seed({ ...base, input: { ...base.input, lang: "xx" } });
    const state = await h.pipeline.run(id, { only: "voice" });
    // Bilinmeyen dilde yerleşik sözlük yok: metin olduğu gibi gider.
    expect(h.gateway.generate.mock.calls.map((c) => c[0].text)).toEqual(["Python dili.", "bir iki üç"]);
    expect(h.logs.some((l) => l.startsWith("⚠ yabancı terimlerin okunuşu çıkarılamadı") && l.includes("ajan düştü"))).toBe(true);
    expect(state.voice!.s1!.spoken).toBeUndefined();
    expect(h.logs.some((l) => l.startsWith("  okunuş:"))).toBe(false);
  });

  it("uygun sağlayıcı yoksa hata", async () => {
    const h = harness();
    h.gateway.plan.mockReturnValue([]);
    const id = await h.seed(voiced());
    await expect(h.pipeline.run(id, { only: "voice" })).rejects.toThrow("Seslendirme için uygun sağlayıcı yok");
  });

  it("kota yetmiyorsa para harcamadan QuotaError; başka birimli kota denetlenmez", async () => {
    const h = harness();
    h.gateway.quota.mockResolvedValueOnce({ unit: "chars", used: 990, limit: 1000, plan: "starter", resetsAt: "2026-11-15T00:00:00Z" });
    const id = await h.seed(voiced());
    const err = await h.pipeline.run(id, { only: "voice" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(QuotaError);
    expect((err as Error).message).toMatch(/tts:fake kotası yetmiyor: .* karakter gerekli, 10 kaldı \(starter, yenilenme /);
    expect(h.gateway.generate).not.toHaveBeenCalled();
    expect(formatText("en", (await h.load(id)).lastError?.text)).toMatch(/^tts:fake quota is not enough: .* characters needed, 10 left \(starter, resets /);

    h.gateway.quota.mockResolvedValueOnce({ unit: "chars", used: 999, limit: 1000 });
    await expect(h.pipeline.run(id, { only: "voice" })).rejects.toThrow(/1 kaldı \(plan\)\./);

    h.gateway.quota.mockResolvedValueOnce({ unit: "credits", used: 999, limit: 1000 });
    await h.pipeline.run(id, { only: "voice" });
    expect(h.gateway.generate).toHaveBeenCalledTimes(2);
  });
});

describe("çekim aşaması (görsel model)", () => {
  const plan = {
    scenes: SCRIPT.scenes.map((s) => ({
      sceneId: s.id,
      shots: [
        { startWord: 0, characterIds: ["c1"], locationId: "l1", kind: "ai_clip", description: "d", imagePrompt: "ip", motionPrompt: "mp", camera: "static", ambience: "none" },
        { startWord: 2, characterIds: [], locationId: "", kind: "still_motion", description: "d2", imagePrompt: "ip2", motionPrompt: "mp2", camera: "push_in", ambience: "dust" },
      ],
    })),
  };
  const ready = (input: object) => makeState(input, { script: SCRIPT, style: STYLE, voice: { s1: voiceOf("s1"), s2: voiceOf("s2") } });

  it("sesi olmayan sahnenin süresi 0 verilir, çekimleri düşer", async () => {
    const h = harness();
    onAgent("director", (_s: unknown, _st: unknown, durations: Record<string, number>) => {
      expect(durations).toEqual({ s1: 2, s2: 0 });
      return plan;
    });
    const id = await h.seed(makeState({}, { script: SCRIPT, style: STYLE, voice: { s1: voiceOf("s1") } }));
    const state = await h.pipeline.run(id, { only: "shots" });
    expect(state.shots!.map((s) => s.sceneId)).toEqual(["s1", "s1"]);
  });

  it("anlatımı elle değiştirilen sahnenin eski görsel tarifi casting'e ve yönetmene gitmez", async () => {
    const h = harness();
    onAgent("director", () => plan);
    onAgent("castingDirector", () => structuredClone(CAST));
    const script = { ...SCRIPT, scenes: [{ ...SCRIPT.scenes[0]!, narration: "Bambaşka bir olay anlatılıyor artık." }, SCRIPT.scenes[1]!] };
    const intentSources = { s1: { narration: SCRIPT.scenes[0]!.narration, intent: SCRIPT.scenes[0]!.visualIntent } };
    const id = await h.seed(makeState({}, { script, style: STYLE, intentSources, voice: { s1: voiceOf("s1"), s2: voiceOf("s2") } }));
    await h.pipeline.run(id, { only: "cast" });
    await h.pipeline.run(id, { only: "shots" });
    for (const name of ["castingDirector", "director"] as const) {
      const sent = callsOf(name).at(-1)!.args[0] as typeof script;
      expect(sent.scenes.map((s) => s.visualIntent)).toEqual(["", SCRIPT.scenes[1]!.visualIntent]);
    }
    expect((await h.load(id)).script!.scenes[0]!.visualIntent).toBe(SCRIPT.scenes[0]!.visualIntent);
  });

  it("sesi yenilenen videoda yeniden planlamaz: yalnız süreler yeni sese kurulur, resimler ve klipler kalır", async () => {
    const h = harness();
    onAgent("director", () => plan);
    const id = await h.seed(ready({}));
    const first = await h.pipeline.run(id, { only: "shots" });
    Object.assign(first, { keyframes: { "s1-sh1": { key: "k", mimeType: "image/png" } }, clips: { "s1-sh1": { key: "c" } }, acceptedWeak: ["s2-sh1"] });
    first.voice!.s1 = { ...voiceOf("s1"), durationMs: 5000 };
    first.retime = narrationKey(first);
    delete first.done.shots;
    await h.pipeline.save(first);
    const planned = callsOf("director").length;
    const after = await h.pipeline.run(id, { only: "shots" });
    expect(callsOf("director")).toHaveLength(planned);
    expect(after.shots![2]!.startMs).toBeGreaterThan(first.shots![2]!.startMs);
    expect([Object.keys(after.keyframes!), Object.keys(after.clips!), after.acceptedWeak, after.retime]).toEqual([["s1-sh1"], ["s1-sh1"], ["s2-sh1"], undefined]);
  });

  it.each([
    ["anlatım değiştiyse", (s: EpisodeState) => { s.retime = "eski"; }],
    ["plan çekimlerle uyuşmuyorsa", (s: EpisodeState) => { s.retime = narrationKey(s); s.shots!.pop(); }],
  ])("%s yeniden planlar ve kare aşamasını yeniden açar", async (_name, change) => {
    const h = harness();
    onAgent("director", () => plan);
    const id = await h.seed(ready({}));
    const first = await h.pipeline.run(id, { only: "shots" });
    change(first);
    first.acceptedWeak = ["s1-sh1"];
    first.done.keyframes = "t";
    delete first.done.shots;
    await h.pipeline.save(first);
    const after = await h.pipeline.run(id, { only: "shots" });
    expect([after.shots!.length, after.acceptedWeak, after.done.keyframes]).toEqual([4, undefined, undefined]);
  });

  it("eksik girdi hatası", async () => {
    const h = harness();
    const id = await h.seed(makeState({}, { script: SCRIPT }));
    await expect(h.pipeline.run(id, { only: "shots" })).rejects.toThrow("script/voice/style yok");
  });

  it.each([
    [{ aiClipRatio: 0.5 }, ["ai_clip", "still_motion"]],
    [{ motionMode: "animated" }, ["ai_clip", "ai_clip"]],
    [{ motionMode: "still" }, ["still_motion", "still_motion"]],
  ])("hareket modu kesin uygulanır (%o)", async (input, kinds) => {
    const h = harness();
    onAgent("director", (_s: unknown, _st: unknown, durations: Record<string, number>) => {
      expect(durations).toEqual({ s1: 2, s2: 2 });
      return plan;
    });
    const id = await h.seed(ready(input));
    const state = await h.pipeline.run(id, { only: "shots" });
    expect(state.shots!.slice(0, 2).map((s) => s.kind)).toEqual(kinds);
    expect(state.keyframes).toEqual({});
    expect(h.logs.some((l) => /  4 çekim \(\d AI klip\)/.test(l))).toBe(true);
  });
});

describe("kare aşaması (görsel model)", () => {
  const shot = (id: string, extra: object = {}) => ({
    id,
    sceneId: "s1",
    kind: "still_motion" as const,
    startMs: 0,
    endMs: 3000,
    description: `desc ${id}`,
    imagePrompt: `prompt ${id}`,
    motionPrompt: "m",
    camera: "static" as const,
    ...extra,
  });
  const selected = { c1: { key: "assets/c1.png", mimeType: "image/png" }, l1: { key: "assets/l1.png", mimeType: "image/png" } };
  const ready = (h: ReturnType<typeof harness>, input: object, extra: Partial<EpisodeState> = {}) => {
    h.store.putText("assets/c1.png", "c1");
    h.store.putText("assets/l1.png", "l1");
    return h.seed(makeState(input, { style: STYLE, cast: CAST, concept: { candidates: {}, selected }, ...extra }));
  };

  it("çekim/stil yoksa hata", async () => {
    const h = harness();
    const id = await h.seed(makeState());
    await expect(h.pipeline.run(id, { only: "keyframes" })).rejects.toThrow("shots/style yok");
  });

  it("denetim kapalı: referanslı ve referanssız kareler, elle yeniden çizimde seed", async () => {
    const h = harness();
    const id = await ready(h, { qa: false, tier: "premium" }, {
      shots: [shot("a", { characterIds: ["c1", "cX"], locationId: "l1" }), shot("b", { locationId: "lX" }), shot("c")],
      keyframes: { c: { key: "assets/done.png", mimeType: "image/png" } },
      redraws: { a: 7 },
    });
    const state = await h.pipeline.run(id, { only: "keyframes" });
    expect(Object.keys(state.keyframes!).sort()).toEqual(["a", "b", "c"]);
    const byRef = (r: string) => h.gateway.requests.find((x) => x.run.refId === r);
    const [a, b] = [byRef("a"), byRef("b")];
    expect(a!.req).toMatchObject({ capability: "i2i_multiref", quality: "hero", seed: 7, aspectRatio: "16:9" });
    expect(a!.req.prompt).toContain("Reference images in order: [1] Character A");
    expect(a!.req.prompt).toContain("[2] Station (location");
    expect(a!.req.refs).toHaveLength(2);
    expect(b!.req).toMatchObject({ capability: "t2i", quality: "hero", refs: [] });
    expect(b!.req.seed).toBeUndefined();
    expect(state.qa).toEqual({});
    expect(h.logs).toContain("  a ✓ (img:fake)");
  });

  it("denetim açık: kötü kare düzeltmeyle yeniden çizilir, daha iyisi tutulur", async () => {
    const h = harness();
    let n = 0;
    onAgent("frameInspector", (input: { characters: string[]; refs: unknown[] }) => {
      expect(input.characters).toEqual(["Rider"]);
      expect(input.refs).toHaveLength(1);
      return n++ === 0 ? { score: 3, issues: [{ type: "text", detail: "letters on wall" }], fix: "remove letters" } : { score: 8, issues: [], fix: "" };
    });
    const id = await ready(h, {}, { shots: [shot("a", { characterIds: ["c1"] })] });
    const state = await h.pipeline.run(id, { only: "keyframes" });
    expect(h.gateway.requests[1]!.req.prompt).toContain("prompt a. remove letters. Avoid: letters on wall");
    expect(state.qa!.a).toMatchObject({ passed: true, score: 8, attempts: 2 });
    expect(state.keyframes!.a!.key).toMatch(/a-1.png$/);
    expect(h.logs).toContain("  a ✗ (img:fake, kontrol 3/10: text)");
    expect(h.logs).toContain("  a ✓ (img:fake, kontrol 8/10)");
  });

  it("büyük kare denetlenmeden geçer; denetim hatası kareyi durdurmaz; yeniden çizim hatasında ilk kare kalır", async () => {
    const h = harness({ qaRedraws: 2 });
    const draws = new Map<string, number>();
    h.gateway.generate.mockImplementation(async (_req, run) => {
      const n = (draws.get(run.refId!) ?? 0) + 1;
      draws.set(run.refId!, n);
      if (run.refId === "c" && n > 1) throw "kota bitti";
      const key = `assets/kf-${run.refId}-${n}.png`;
      await h.store.put(key, run.refId === "a" ? new Uint8Array(3_600_000) : new Uint8Array([1]));
      return { files: [{ key, mimeType: "image/png" }], providerId: "img:fake", cacheHit: run.refId === "b" };
    });
    onAgent("frameInspector", (input: { description: string }) => {
      if (input.description === "desc b") throw new Error("görsel model yok");
      if (input.description === "desc c") return { score: 2, issues: [], fix: "" };
      return { score: 9, issues: [], fix: "" };
    });
    const id = await ready(h, {}, { shots: [shot("a"), shot("b"), shot("c")] });
    const state = await h.pipeline.run(id, { only: "keyframes" });
    expect(state.qa!.a).toMatchObject({ skipped: "görsel çok büyük", passed: false });
    expect(state.qa!.b).toMatchObject({ skipped: "denetim hatası", passed: false });
    expect(state.qa!.c).toMatchObject({ passed: false, score: 2, attempts: 1 });
    expect(h.logs).toContain("  b: kare kontrolü yapılamadı (görsel model yok)");
    expect(h.logs).toContain("  c yeniden çizilemedi, ilk kare kullanılıyor: kota bitti");
    expect(h.logs.some((l) => l.startsWith("  b ? (img:fake, önbellek)"))).toBe(true);
  });

  it("keeps an inspected frame when the redraw cannot be checked, without buying another redraw", async () => {
    const h = harness({ qaRedraws: 2 });
    let draws = 0;
    h.gateway.generate.mockImplementation(async () => {
      const key = 'assets/candidate-' + ++draws + '.png';
      await h.store.put(key, new Uint8Array(draws === 2 ? 3_600_000 : 1));
      return { files: [{ key, mimeType: "image/png" }], providerId: "img:fake", cacheHit: false };
    });
    onAgent("frameInspector", () => ({ score: 6, issues: [], fix: "Improve framing" }));
    const id = await ready(h, {}, { shots: [shot("a")] });
    const state = await h.pipeline.run(id, { only: "keyframes" });
    expect(state.keyframes!.a!.key).toBe("assets/candidate-1.png");
    expect(state.qa!.a).toMatchObject({ score: 6, passed: false, attempts: 2 });
    expect(state.qa!.a!.skipped).toBeUndefined();
    expect(draws).toBe(2);
  });

  it("kadro ve konsept yokken kare referanssız çizilir ve denetlenir", async () => {
    const h = harness({ qaRedraws: 0 });
    onAgent("frameInspector", (input: { characters: string[]; refs: unknown[] }) => {
      expect(input).toMatchObject({ characters: [], refs: [] });
      return { score: 9, issues: [], fix: "" };
    });
    const id = await h.seed(makeState({}, { style: STYLE, shots: [shot("a", { characterIds: ["c1"], locationId: "l1" })] }));
    const state = await h.pipeline.run(id, { only: "keyframes" });
    expect(h.gateway.requests[0]!.req).toMatchObject({ capability: "t2i", refs: [] });
    expect(h.gateway.requests[0]!.req.prompt).toContain("prompt a");
    expect(state.qa!.a).toMatchObject({ passed: true, score: 9 });
  });

  it("denetçinin düz hata değeri de günlüğe yazılır", async () => {
    const h = harness({ qaRedraws: 0 });
    onAgent("frameInspector", () => {
      throw "düz";
    });
    const id = await ready(h, {}, { shots: [shot("a")] });
    const state = await h.pipeline.run(id, { only: "keyframes" });
    expect(h.logs).toContain("  a: kare kontrolü yapılamadı (düz)");
    expect(state.qa!.a!.attempts).toBe(1);
  });

  it("ilk çizimi başarısız olan çekimler sonunda tek hatada toplanır; diğerleri kaydedilir", async () => {
    const h = harness({ concurrency: 1 });
    h.gateway.generate.mockImplementation(async (_req, run) => {
      if (run.refId === "b") throw new Error("sağlayıcı düştü");
      const key = `assets/kf-${run.refId}.png`;
      await h.store.put(key, new Uint8Array([1]));
      return { files: [{ key, mimeType: "image/png" }], providerId: "img:fake", cacheHit: false };
    });
    const id = await ready(h, { qa: false }, { shots: [shot("a"), shot("b")] });
    await expect(h.pipeline.run(id, { only: "keyframes" })).rejects.toThrow("1 kare çizilemedi (diğerleri kaydedildi, devam edince yalnız bunlar denenir):\nb: sağlayıcı düştü");
    expect(Object.keys((await h.load(id)).keyframes!)).toEqual(["a"]);
    expect(h.logs).toContain("  b çizilemedi: sağlayıcı düştü");
  });

  it("iptal edilen çizim hatası olduğu gibi fırlatılır", async () => {
    const h = harness();
    const ac = new AbortController();
    h.gateway.generate.mockImplementation(async () => {
      ac.abort();
      throw new Error("aborted");
    });
    const id = await ready(h, {}, { shots: [shot("a")] });
    await expect(h.pipeline.run(id, { only: "keyframes", signal: ac.signal })).rejects.toThrow("aborted");
  });
});

describe("klip aşaması", () => {
  const shot = (id: string, endMs: number, kind: "ai_clip" | "still_motion" = "ai_clip") => ({
    id,
    sceneId: "s1",
    kind,
    startMs: 0,
    endMs,
    description: "d",
    imagePrompt: "i",
    motionPrompt: "gallop",
    camera: "static" as const,
  });

  it("eksik girdi hatası; yapılacak klip yoksa çıkar", async () => {
    const h = harness();
    const none = await h.seed(makeState());
    await expect(h.pipeline.run(none, { only: "clips" })).rejects.toThrow("shots/keyframes yok");
    const id = await h.seed(makeState({}, { shots: [shot("a", 3000, "still_motion")], keyframes: {} }));
    await h.pipeline.run(id, { only: "clips" });
    expect(h.gateway.generate).not.toHaveBeenCalled();
  });

  it("çekim süresini kapsayan tam saniye klip (3–15 sn); başarısız klip atlanır", async () => {
    const h = harness();
    for (const k of ["a", "b", "c", "d"]) h.store.putText(`assets/kf-${k}.png`, k);
    const kf = (k: string) => ({ key: `assets/kf-${k}.png`, mimeType: "image/png" });
    h.gateway.generate.mockImplementation(async (req, run) => {
      if (run.refId === "c") throw new Error("i2v düştü");
      if (run.refId === "d") throw "düz";
      const key = `assets/clip-${run.refId}.mp4`;
      await h.store.put(key, new Uint8Array([1]));
      return { files: [{ key, mimeType: "video/mp4" }], providerId: "vid:fake", cacheHit: false, req };
    });
    const id = await h.seed(
      makeState({}, { shots: [shot("a", 5000), shot("b", 8000), shot("c", 3000), shot("d", 3000), shot("e", 3000)], keyframes: { a: kf("a"), b: kf("b"), c: kf("c"), d: kf("d"), e: kf("kayip") } }),
    );
    const state = await h.pipeline.run(id, { only: "clips" });
    expect(state.clips).toMatchObject({ a: { durationSec: 5 }, b: { durationSec: 8 } });
    expect(state.clips?.a?.providerId).toBe("vid:fake");
    expect(h.gateway.generate.mock.calls[0]![0]).toMatchObject({ capability: "i2v", refs: [{ role: "first_frame" }] });
    expect(h.logs).toContain("  c klip atlandı: i2v düştü");
    expect(h.logs).toContain("  d klip atlandı: düz");
    expect(h.logs).toContain("  e klip atlandı: Depoda yok: assets/kf-kayip.png");
    expect(h.logs).toContain("  a klip ✓ (vid:fake)");
  });

  it("onaysız ücretli klip 'atlandı' diye yutulmaz: iş bekler; yazılan yedek servisler isteğe eklenir", async () => {
    const h = harness();
    await h.store.put("assets/kf-a.png", new Uint8Array([1]));
    const input = makeState({ budgetUsd: undefined }, { shots: [shot("a", 5000)], keyframes: { a: { key: "assets/kf-a.png", mimeType: "image/png" } } });
    input.input.fallbackProviderIds = ["vid:yedek"];
    const id = await h.seed(input);
    h.gateway.generate.mockRejectedValue(new CostApprovalRequiredError("vid:paid", "i2v", 500_000, 0));
    const state = await h.pipeline.run(id, { only: "clips" });
    expect(state.waitingFor).toBe("cost");
    expect(state.costRequest).toMatchObject({ providerId: "vid:paid" });
    expect(h.gateway.generate.mock.calls[0]![1]).toMatchObject({ fallbackProviderIds: ["vid:yedek"] });
    expect(h.logs.some((line) => line.includes("klip atlandı"))).toBe(false);
  });

  it("sabitlenmiş i2v sağlayıcısını isteğe ekler ve hata alınca istemi düşürmez", async () => {
    const h = harness();
    await h.store.put("assets/kf-pinned.png", new Uint8Array([1]));
    const input = makeState({}, { shots: [shot("pinned", 5000)], keyframes: { pinned: { key: "assets/kf-pinned.png", mimeType: "image/png" } } });
    input.input.providerId = "vid:only";
    input.input.agentModels = { director: "claude-haiku-5-5" };
    const id = await h.seed(input);
    h.gateway.generate.mockImplementation(async (_req, run) => {
      run.onEvent?.({ type: "failure", providerId: "vid:only", capability: "i2v", durationMs: 1, error: "pinned provider failed", billed: false, fallback: false, stage: "clips", refId: "pinned" });
      throw new Error("pinned provider failed");
    });
    await expect(h.pipeline.run(id, { only: "clips" })).rejects.toThrow("pinned provider failed");
    expect(h.gateway.generate.mock.calls[0]?.[0]).toMatchObject({ providerId: "vid:only" });
    expect(h.gateway.generate).toHaveBeenCalledTimes(1);
    expect(h.logs.some((line) => line.includes("sabitlenmiş sağlayıcı başarısız oldu; otomatik yedek kullanılmadı") && line.includes("vid:only"))).toBe(true);
    expect(h.logs.some((line) => line.includes("sabitlenmiş sağlayıcı: vid:only"))).toBe(true);
    expect(h.logs.some((line) => line.includes("ajan modeli seçildi: director (claude-haiku-5-5)"))).toBe(true);
  });
});

describe("pinned provider error without events", () => {
  it("olay göndermeden gelen sağlayıcı hatasını günlüğe yazar, bütçe engelini sağlayıcı hatası saymaz", async () => {
    const h = harness();
    await h.store.put("assets/kf-no-provider.png", new Uint8Array([1]));
    const input = makeState({}, { shots: [{ id: "pinned", sceneId: "s1", kind: "ai_clip", startMs: 0, endMs: 5000, description: "d", imagePrompt: "i", motionPrompt: "gallop", camera: "static" }], keyframes: { pinned: { key: "assets/kf-no-provider.png", mimeType: "image/png" } } });
    input.input.providerId = "vid:missing";
    const id = await h.seed(input);
    h.gateway.generate.mockRejectedValueOnce(new Error("provider failed"));
    await expect(h.pipeline.run(id, { only: "clips" })).rejects.toThrow();
    expect(h.logs.some((line) => line.includes("sabitlenmiş sağlayıcı başarısız oldu; otomatik yedek kullanılmadı") && line.includes("vid:missing"))).toBe(true);

    const budgetId = await h.seed(input);
    h.gateway.generate.mockRejectedValueOnce(new BudgetExceededError(msg("gw.budget", { episode: budgetId })));
    await expect(h.pipeline.run(budgetId, { only: "clips" })).rejects.toThrow();
    expect(h.logs.some((line) => line.includes("sabitlenmiş sağlayıcı başarısız oldu") && line.includes(budgetId))).toBe(false);
  });
});

describe("timeline, render ve inceleme", () => {
  const shots = Array.from({ length: 7 }, (_, i) => ({
    id: `s1-sh${i + 1}`,
    sceneId: "s1",
    kind: (i === 0 ? "ai_clip" : "still_motion") as "ai_clip" | "still_motion",
    startMs: i * 200,
    endMs: (i + 1) * 200,
    description: `shot ${i}`,
    imagePrompt: "",
    motionPrompt: "",
    camera: "static" as const,
  }));
  const keyframes = Object.fromEntries(shots.map((s) => [s.id, { key: `assets/kf/${s.id}.png`, mimeType: "image/png" }]));
  const ready = async (h: ReturnType<typeof harness>, extra: Partial<EpisodeState> = {}) => {
    for (const k of Object.values(keyframes)) h.store.putText(k.key, "png");
    h.store.putText("assets/clip.mp4", "mp4");
    h.store.putText("assets/voice/s1.mp3", "mp3");
    return h.seed(
      makeState({}, {
        script: { scenes: [scene("s1")] } as never,
        style: STYLE,
        voice: { s1: voiceOf("s1") },
        shots,
        keyframes,
        clips: { "s1-sh1": { key: "assets/clip.mp4", mimeType: "video/mp4", durationSec: 5 } },
        ...extra,
      }),
    );
  };

  it("timeline çekimlerden kurulur", async () => {
    const h = harness();
    const id = await ready(h);
    const state = await h.pipeline.run(id, { only: "timeline" });
    expect(state.timeline!.visuals).toHaveLength(7);
    expect(state.timeline!.vectorAssets).toEqual({});
  });

  it("sabit fontları timeline ve render klasörüne taşır", async () => {
    const h = harness();
    const id = await ready(h);
    const state = await h.load(id);
    const face = { id: "test", family: "Test", version: "5.3.1", weight: 700, generic: "sans-serif" as const, em: 0.5, files: { latin: "library/fonts/test/5.3.1/700/latin.woff", "latin-ext": "library/fonts/test/5.3.1/700/latin-ext.woff" } };
    state.fonts = { heading: face, body: face, reason: { heading: "H", body: "B" }, captionLook: "bold" };
    await h.store.put(face.files.latin, new TextEncoder().encode("latin"));
    await h.store.put(face.files["latin-ext"], new TextEncoder().encode("extended"));
    await h.pipeline.save(state);
    expect((await h.pipeline.run(id, { only: "timeline" })).timeline?.fonts).toEqual(state.fonts);
    await h.pipeline.run(id, { only: "render" });
    const opts = render.episode.mock.calls.at(-1)![0];
    expect(readFileSync(`${opts.publicDir}/${face.files.latin}`, "utf8")).toBe("latin");
    expect(opts.timeline.fonts).toEqual(state.fonts);
  });

  it("render: varlıklar indirilir, klipler normalize edilir; ilerleme, bekleme ve yeniden deneme günlüğe yazılır", async () => {
    const h = harness();
    const none = await h.seed(makeState());
    await expect(h.pipeline.run(none, { only: "render" })).rejects.toThrow("timeline yok");

    const id = await ready(h);
    await h.pipeline.run(id, { only: "timeline" });
    render.episode.mockImplementationOnce(async (opts: any) => {
      opts.onProgress(0.05);
      opts.onProgress(0.07);
      opts.onWait(99);
      // Kayıt hatası render'ı durdurmaz.
      h.store.failPut = (k) => k.endsWith("state.json");
      opts.onProgress(0.55);
      await new Promise((r) => setTimeout(r, 5));
      h.store.failPut = undefined;
      opts.onRetry("ENOENT");
      opts.onProgress(0.05);
      return opts.outputPath;
    });
    const state = await h.pipeline.run(id, { only: "render" });
    expect(media.normalize).toHaveBeenCalledTimes(1);
    expect(media.normalize.mock.calls[0]![0]).toMatch(/clip\.mp4\.src$/);
    expect(state.render!.path).toMatch(new RegExp(`${id}\\.mp4$`));
    expect(h.logs.filter((l) => l.startsWith("  render %"))).toEqual(["  render %0", "  render %50", "  render %0"]);
    expect(h.logs).toContain("  başka bir render sürüyor (süreç 99); sıra bekleniyor");
    expect(h.logs).toContain("⚠ render geçici bir hatayla düştü (ENOENT); baştan bir kez daha deneniyor");
    // Altyazı her zaman .srt olarak videonun yanında; varsayılan (eski bölüm) gömülü.
    const srtPath = state.render!.path.replace(/\.mp4$/, ".srt");
    expect(readFileSync(srtPath, "utf8")).toMatch(/^1\n00:00:00,000 --> /);
    expect(h.logs).toContain(`  altyazı dosyası: ${srtPath}`);
    expect(render.episode.mock.calls.at(-1)![0].timeline.captions.length).toBeGreaterThan(0);
  });

  const PKG = {
    title: "Microsoft'un İlk Yazılımı",
    thumbnailText: "Elinde Olmayan Program",
    description: "Kanca satırı.\n\nAyrıntı paragrafı.",
    chapters: [{ scene: "s1", title: "Başlangıç" }],
    tags: ["microsoft", "bill gates"],
    hashtags: ["tarih", "#teknoloji"],
    short: { from: "s1", to: "s1", title: " Gates'in Hamlesi " },
  };

  it("package: yayın paketi ve küçük resim videonun yanına yazılır; hikâye yoksa konu başlık sayılır", async () => {
    const h = harness();
    const none = await h.seed(makeState());
    await expect(h.pipeline.run(none, { only: "package" })).rejects.toThrow("timeline/render/script/voice yok");

    const id = await ready(h);
    await h.pipeline.run(id, { only: "timeline" });
    await h.pipeline.run(id, { only: "render" });
    expect(render.thumbnail).not.toHaveBeenCalled();
    onAgent("packager", () => PKG);
    const state = await h.pipeline.run(id, { only: "package" });
    // Tek sahnede bölüm listesi yok (en az 3 gerekir); hashtag'ler # ile, boşluksuz.
    expect(state.package).toMatchObject({
      title: PKG.title,
      thumbnailText: PKG.thumbnailText,
      description: "Kanca satırı.\n\nAyrıntı paragrafı.\n\n#tarih #teknoloji",
      tags: PKG.tags,
      short: { from: "s1", to: "s1", title: "Gates'in Hamlesi" },
    });
    const input = callsOf("packager")[0]!.args[0];
    expect(input).toMatchObject({ lang: "tr", story: { title: state.input.topic } });
    // Ajan Short aralığını seçebilsin diye sahne süreleri (son sahne videonun sonuna kadar).
    const sceneSec = (input as { sceneSec: Record<string, number> }).sceneSec;
    expect(Object.keys(sceneSec)).toEqual(state.script!.scenes.map((s) => s.id));
    expect(Object.values(sceneSec).reduce((a, b) => a + b, 0)).toBeCloseTo(state.timeline!.durationInFrames / state.timeline!.fps, 5);
    const txt = state.render!.path.replace(/\.mp4$/, ".youtube.txt");
    expect(readFileSync(txt, "utf8")).toBe(`${PKG.title}\n\n${state.package!.description}\n\nmicrosoft, bill gates`);
    expect(h.logs).toContain(`  yayın paketi (başlık, açıklama, bölümler, etiketler): ${txt}`);
    // Küçük resim ajanın kısa metniyle; durağan karelerde başlık solda.
    const jpg = state.render!.path.replace(/\.mp4$/, ".jpg");
    expect(state.render!.thumbnail).toBe(jpg);
    expect(readFileSync(jpg, "utf8")).toBe("jpeg:thumb");
    expect(render.thumbnail.mock.calls.at(-1)![0]).toMatchObject({ title: PKG.thumbnailText, side: "left", output: jpg });
    expect(h.logs).toContain(`  küçük resim: ${jpg}`);
    expect(h.logs).toContain("  başka bir render sürüyor (süreç 4242); sıra bekleniyor");
    // Altyazı/ses anahtarı yalnız render'ı yeniden açar: küçük resim kaydı kalır.
    const again = await h.pipeline.run(id, { only: "render" });
    expect(again.render!.thumbnail).toBe(jpg);
  });

  it("package: ajan düşerse küçük resim başlığın kısa parçasıyla yine çıkar; küçük resim düşerse video hazır; yalnız klipte küçük resim yok", async () => {
    const h = harness();
    const id = await ready(h, { story: { title: "Uzun Bir Açılış Cümlesi Burada: Kısa Başlık", logline: "l", premise: "", hook: "h", beats: [] } });
    await h.pipeline.run(id, { only: "timeline" });
    await h.pipeline.run(id, { only: "render" });
    onAgent("packager", () => {
      throw new Error("model yok");
    });
    const failed = await h.pipeline.run(id, { only: "package" });
    expect(failed.package).toBeUndefined();
    expect(h.logs.some((l) => l.startsWith("⚠ yayın paketi yazılamadı (küçük resim yine çıkarılır):"))).toBe(true);
    expect(render.thumbnail.mock.calls.at(-1)![0].title).toBe("Kısa Başlık");
    expect(failed.render!.thumbnail).toBeDefined();

    // Ajanın küçük resim metni boşsa başlığın kısa parçası.
    onAgent("packager", () => ({ ...PKG, thumbnailText: "  " }));
    render.thumbnail.mockRejectedValueOnce(new Error("chrome yok"));
    const s = await h.pipeline.load(id);
    delete s.render!.thumbnail;
    await h.pipeline.save(s);
    const noThumb = await h.pipeline.run(id, { only: "package" });
    expect(noThumb.package!.thumbnailText).toBe("Kısa Başlık");
    expect(noThumb.render!.thumbnail).toBeUndefined();
    expect(h.logs).toContain("⚠ küçük resim çıkarılamadı (video hazır): chrome yok");

    const clips = await h.pipeline.load(id);
    clips.timeline!.visuals = clips.timeline!.visuals.filter((v) => v.kind === "ai_clip");
    await h.pipeline.save(clips);
    render.thumbnail.mockClear();
    await h.pipeline.run(id, { only: "package" });
    expect(render.thumbnail).not.toHaveBeenCalled();
  });

  it("render: altyazı kapalıysa videoya gömülmez ama .srt yine yazılır; kelime yoksa .srt yok", async () => {
    const h = harness();
    const id = await ready(h);
    await h.pipeline.run(id, { only: "timeline" });
    const s = await h.pipeline.load(id);
    s.input.captions = false;
    await h.pipeline.save(s);
    const state = await h.pipeline.run(id, { only: "render" });
    expect(render.episode.mock.calls.at(-1)![0].timeline.captions).toEqual([]);
    expect(state.timeline!.captions.length).toBeGreaterThan(0);
    expect(existsSync(state.render!.path.replace(/\.mp4$/, ".srt"))).toBe(true);

    const quiet = await h.pipeline.load(id);
    quiet.timeline!.captions = [];
    await h.pipeline.save(quiet);
    rmSync(state.render!.path.replace(/\.mp4$/, ".srt"));
    await h.pipeline.run(id, { only: "render" });
    expect(existsSync(state.render!.path.replace(/\.mp4$/, ".srt"))).toBe(false);
  });

  it("inceleme: kareler 4'lük gruplarla kontrol listesine göre denetlenir, puanı kod hesaplar, dersler deftere yazılır", async () => {
    const h = harness();
    const none = await h.seed(makeState());
    await expect(h.pipeline.run(none, { only: "review" })).rejects.toThrow("timeline/shots yok");

    h.store.putJsonSync("library/lessons.json", { lessons: [{ target: "director", rule: "No floating people", count: 2, firstSeen: "x", lastSeen: "x", episodes: [] }] });
    const id = await ready(h);
    await h.pipeline.run(id, { only: "timeline" });
    onAgent("sceneCritic", (items: { shotId: string; intent: string }[]) => ({
      // s1-sh1: bir ağır (−3) ve bir hafif (−1) kusur → 6; ötekiler temiz → 10.
      shots: items.map((i) => (i.shotId === "s1-sh1" ? checked(i.shotId, { empty: "only a bare wall is visible", cluttered: "six signs compete with the desk" }) : checked(i.shotId))),
      lessons: items.length === 4 ? [{ target: "director", rule: "Keep one focus per shot" }] : [],
    }));
    const state = await h.pipeline.run(id, { only: "review" });
    const batches = callsOf("sceneCritic").map((c) => c.args[0] as { shotId: string; intent: string }[]);
    expect(batches.map((b) => b.length).sort()).toEqual([3, 4]);
    expect(batches.flat().find((i) => i.shotId === "s1-sh1")!.intent).toBe('shot 0 | narration: "bir"');
    expect(Object.keys(state.stills!)).toHaveLength(7);
    expect(state.stills!["s1-sh1"]!.key).toMatch(new RegExp(`^assets/stills/${id}/s1-sh1-[0-9a-f]{12}\\.jpg$`));
    expect(state.review!.rubric).toBe(1);
    expect(state.review!.shots["s1-sh1"]).toMatchObject({
      score: 6,
      issues: [{ type: "empty", detail: "only a bare wall is visible" }, { type: "cluttered", detail: "six signs compete with the desk" }],
    });
    expect(state.review!.shots["s1-sh1"]!.checks!.off_story).toEqual({ evidence: "looked at off_story in the frame", verdict: "pass" });
    expect(h.logs).toContain("  7 kare, ortalama 9.4/10; sorunlar: empty×1, cluttered×1");
    expect(h.logs).toContain("  ders (director): Keep one focus per shot");
    expect(callsOf("sceneCritic")[0]!.args[1]).toEqual(["No floating people"]);
    expect(h.store.json("library/lessons.json").lessons.map((l: { rule: string }) => l.rule)).toEqual(["No floating people", "Keep one focus per shot"]);
    expect(h.logs).toContain("  başka bir render sürüyor (süreç 4242); kareler için sıra bekleniyor");
  });

  it("inceleme: bir kare iki yanıtı da ister; anlatım denetçisinin atladığı kare denetlenmemiş kalır ve yeniden istenir", async () => {
    const h = harness();
    const id = await ready(h);
    await h.pipeline.run(id, { only: "timeline" });
    onAgent("sceneCritic", (items: { shotId: string }[]) => ({ shots: items.map((i) => checked(i.shotId)), lessons: [] }));
    const answers = (skip?: string) => (frames: { shotId: string }[]) => ({
      shots: frames.filter((f) => f.shotId !== skip).map((f) => told(f.shotId, f.shotId === "s1-sh1" ? { left_behind: "the dream mosque is still behind" } : {})),
    });
    onAgent("storyCritic", answers("s1-sh2"));
    await expect(h.pipeline.run(id, { only: "review" })).rejects.toThrow("6/7");
    // Eksik kare bir kez daha, iki soruyla birlikte istenir.
    for (const name of ["sceneCritic", "storyCritic"] as const) expect((callsOf(name).at(-1)!.args[0] as { shotId: string }[]).map((f) => f.shotId)).toEqual(["s1-sh2"]);
    onAgent("storyCritic", answers());
    const state = await h.pipeline.run(id, { only: "review" });
    expect(state.review!.shots["s1-sh1"]).toMatchObject({ score: 7, issues: [{ type: "left_behind", detail: "the dream mosque is still behind" }] });
    expect(state.review!.shots["s1-sh2"]).toMatchObject({ score: 10 });
  });

  it("inceleme: altyazı kapalıysa kareler altyazısız çıkar, denetçiye söylenir, altyazı alanı kusuru atılır", async () => {
    const h = harness();
    const id = await ready(h);
    await h.pipeline.run(id, { only: "timeline" });
    onAgent("sceneCritic", (items: { shotId: string }[]) => ({
      shots: items.map((i) => checked(i.shotId, { text_on_subtitles: "the label sits in the bottom quarter", empty: "only a bare wall is visible" })),
      lessons: [],
    }));
    const on = await h.pipeline.run(id, { only: "review" });
    expect(render.stills.mock.calls.at(-1)![0].timeline.captions.length).toBeGreaterThan(0);
    expect(callsOf("sceneCritic")[0]!.args[3]).toBe(true);
    // Bölümün stili ve paleti denetçiye gider: paketin bilerek seçtiği palet kusur sayılmasın.
    const styled = await h.pipeline.load(id);
    expect(callsOf("sceneCritic")[0]!.args[4]).toEqual({ artStyle: styled.style!.artStyle, palette: styled.style!.palette, pack: styled.style!.pack });
    // Bulgular kontrol listesinin sırasıyla.
    expect(on.review!.shots["s1-sh1"]!.issues.map((i) => i.type)).toEqual(["empty", "text_on_subtitles"]);

    const s = await h.pipeline.load(id);
    s.input.captions = false;
    await h.pipeline.save(s);
    const off = await h.pipeline.run(id, { only: "review" });
    expect(render.stills.mock.calls.at(-1)![0].timeline.captions).toEqual([]);
    // Dudak senkronunun kelime zamanları altyazı kapalıyken de kalır.
    expect(render.stills.mock.calls.at(-1)![0].timeline.speech.length).toBeGreaterThan(0);
    expect(callsOf("sceneCritic").at(-1)!.args[3]).toBe(false);
    expect(off.review!.shots["s1-sh1"]!.issues.map((i) => i.type)).toEqual(["empty"]);
    // Altyazısız videoda madde uygulanmaz sayılır ve puanı düşürmez (iki ağır kusur 4, biri düşünce 7).
    expect(on.review!.shots["s1-sh1"]!.score).toBe(4);
    expect(off.review!.shots["s1-sh1"]!.score).toBe(7);
    expect(off.review!.shots["s1-sh1"]!.checks!.text_on_subtitles!.verdict).toBe("na");
    // Anlatım yine denetçiye gider (altyazı yalnız kareden çıkar).
    const items = callsOf("sceneCritic").slice(-2).flatMap((c) => c.args[0] as { shotId: string; intent: string }[]);
    expect(items.find((i) => i.shotId === "s1-sh1")!.intent).toBe('shot 0 | narration: "bir"');
  });

  it("keeps final review pending if frames are missing or a batch fails, preserving the previous review", async () => {
    const h = harness();
    const id = await ready(h);
    await h.pipeline.run(id, { only: "timeline" });
    onAgent("sceneCritic", (items: { shotId: string }[]) => ({ shots: items.map((i) => scored(i.shotId, 7)), lessons: [] }));
    const complete = await h.pipeline.run(id, { only: "review" });
    expect(Object.keys(complete.review!.shots)).toHaveLength(7);
    expect(complete.done.review).toBeDefined();

    render.stills.mockImplementationOnce(async () => ({}));
    await expect(h.pipeline.run(id, { only: "review" })).rejects.toThrow("İnceleme eksik: 0/7 kare incelendi");
    expect(callsOf("sceneCritic")).toHaveLength(2);

    onAgent("sceneCritic", (items: { shotId: string }[]) => {
      if (items.length === 4) throw new Error("critic yok");
      return { shots: items.map((i) => scored(i.shotId, 7)), lessons: [] };
    });
    await expect(h.pipeline.run(id, { only: "review" })).rejects.toThrow("İnceleme eksik: 3/7 kare incelendi");
    expect(h.logs).toContain("  inceleme grubu atlandı: critic yok");
    const pending = await h.load(id);
    expect(pending.done.review).toBeUndefined();
    expect(pending.review).toEqual(complete.review);

    onAgent("sceneCritic", () => { throw new Error("API hatası 429: limit"); });
    await expect(h.pipeline.run(id, { only: "review" })).rejects.toThrow("Hiçbir kare incelenemedi: API hatası 429: limit");
    expect((await h.load(id)).review).toEqual(complete.review);
    onAgent("sceneCritic", () => { throw "düz"; });
    await expect(h.pipeline.run(id, { only: "review" })).rejects.toThrow("Hiçbir kare incelenemedi: düz");
    expect(h.logs).toContain("  inceleme grubu atlandı: düz");
  });

  it("completes an empty shot list without calling the critic", async () => {
    const h = harness();
    const id = await ready(h);
    await h.pipeline.run(id, { only: "timeline" });
    const state = await h.load(id);
    state.shots = [];
    await h.pipeline.save(state);
    const result = await h.pipeline.run(id, { only: "review" });
    expect(result.review!.shots).toEqual({});
    expect(result.done.review).toBeDefined();
    expect(callsOf("sceneCritic")).toHaveLength(0);
    expect(h.logs).toContain("  0 kare, ortalama 0.0/10; sorunlar: yok");
  });

  it("rejects empty, omitted and foreign critic results and completes after a full retry", async () => {
    const h = harness();
    const id = await ready(h);
    await h.pipeline.run(id, { only: "timeline" });
    for (const mode of ["empty", "omitted", "foreign"]) {
      onAgent("sceneCritic", (items: { shotId: string }[]) => ({
        shots: mode === "empty" ? [] : mode === "foreign" ? [checked("unknown")] : items.slice(1).map((i) => scored(i.shotId, 7)),
        lessons: [],
      }));
      await expect(h.pipeline.run(id, { only: "review" })).rejects.toThrow("İnceleme eksik:");
      expect((await h.load(id)).done.review).toBeUndefined();
    }
    onAgent("sceneCritic", (items: { shotId: string }[]) => ({ shots: items.map((i) => scored(i.shotId, 7)), lessons: [] }));
    const complete = await h.pipeline.run(id, { only: "review" });
    expect(Object.keys(complete.review!.shots)).toHaveLength(7);
    expect(complete.done.review).toBeDefined();
    expect(complete.lastError).toBeUndefined();
  });

  it("reviews frames the critic left out once more and completes (7 Nov, LLM episode: 48/49)", async () => {
    const h = harness();
    const id = await ready(h);
    await h.pipeline.run(id, { only: "timeline" });
    let first = true;
    onAgent("sceneCritic", (items: { shotId: string }[]) => {
      // İlk turda ilk grubun ilk karesi yanıtta yok; ikinci turda hepsi var.
      const drop = first && items.length === 4;
      if (drop) first = false;
      return { shots: (drop ? items.slice(1) : items).map((i) => scored(i.shotId, 7)), lessons: [] };
    });
    const done = await h.pipeline.run(id, { only: "review" });
    expect(Object.keys(done.review!.shots)).toHaveLength(7);
    expect(done.done.review).toBeDefined();
    expect(h.logs).toContain("  incelenmeyen 1 kare yeniden inceleniyor");
    // Yeniden deneme yalnız eksik kareyi gönderir.
    expect((callsOf("sceneCritic").at(-1)!.args[0] as unknown[]).length).toBe(1);
  });

  it("gerçekten bakılmamış kontrol listesi (eksik madde, kanıtsız karar, her karede bakılacak maddeye 'uygulanmaz') kabul edilmez, kare bir kez daha istenir", async () => {
    const h = harness();
    const id = await ready(h);
    await h.pipeline.run(id, { only: "timeline" });
    const lazy = (shotId: string, n: number) => {
      const a = checked(shotId) as { shotId: string; checks: Record<string, { evidence: string; verdict: string } | undefined> };
      if (n === 0) delete a.checks.wrong_scale;
      if (n === 1) a.checks.cluttered = { evidence: "ok", verdict: "pass" };
      if (n === 2) a.checks.other = { evidence: "  Looks fine.  ", verdict: "pass" };
      if (n === 3) a.checks.off_story = { evidence: "the frame shows the desk and Ada", verdict: "na" };
      return a;
    };
    const seen = new Set<string>();
    onAgent("sceneCritic", (items: { shotId: string }[]) => {
      // İlk grubun (s1-sh1 ile başlayan) dört karesi ilk istendiklerinde dört ayrı biçimde geçersiz; yeniden istenince
      // düzgün. Gruplar eşzamanlı istenir: hangisinin önce geldiği değil, karenin kimliği belirler (CI'da sıra değişti).
      const firstGroup = items[0]?.shotId === "s1-sh1";
      return {
        shots: items.map((i, n) => {
          const fresh = !seen.has(i.shotId);
          seen.add(i.shotId);
          return firstGroup && fresh ? lazy(i.shotId, n) : checked(i.shotId);
        }),
        lessons: [],
      };
    });
    const done = await h.pipeline.run(id, { only: "review" });
    expect(Object.keys(done.review!.shots)).toHaveLength(7);
    for (const line of [
      "  ⚠ s1-sh1 karesinin kontrol listesi geçersiz (wrong_scale: missing); denetlenmemiş sayıldı",
      '  ⚠ s1-sh2 karesinin kontrol listesi geçersiz (cluttered: no evidence ("ok")); denetlenmemiş sayıldı',
      '  ⚠ s1-sh3 karesinin kontrol listesi geçersiz (other: no evidence ("Looks fine.")); denetlenmemiş sayıldı',
      "  incelenmeyen 4 kare yeniden inceleniyor",
    ]) expect(h.logs).toContain(line);
    expect(h.logs.some((l) => l.includes("off_story: na is not allowed"))).toBe(true);
  });

});

describe("previewConcept", () => {
  const selected = { c1: { key: "assets/c1.png", mimeType: "image/png" }, l1: { key: "assets/l1.png", mimeType: "image/png" } };

  it("ön koşullar", async () => {
    const h = harness();
    await expect(h.pipeline.previewConcept(await h.seed(makeState()))).rejects.toThrow("Önce casting ve konsept aşamaları çalışmalı");
    const vec = await h.seed(makeState({ motionMode: "vector" }, { script: SCRIPT, cast: CAST, concept: { candidates: {}, selected: {} } }));
    await expect(h.pipeline.previewConcept(vec)).rejects.toThrow("Vektör modunda deneme karesi yok");
    const missing = await h.seed(makeState({}, { script: SCRIPT, cast: CAST, concept: { candidates: {}, selected: { c1: selected.c1 } } }));
    await expect(h.pipeline.previewConcept(missing)).rejects.toThrow("Seçim yapılmamış: l1");
    const noStyle = await h.seed(makeState({}, { script: SCRIPT, cast: CAST, concept: { candidates: {}, selected } }));
    await expect(h.pipeline.previewConcept(noStyle)).rejects.toThrow("style yok");
  });

  it("ilk sahnelerden deneme kareleri üretir", async () => {
    const h = harness();
    h.store.putText("assets/c1.png", "c1");
    h.store.putText("assets/l1.png", "l1");
    const longScript = { scenes: [scene("s1", "x".repeat(200)), scene("s2"), scene("s3"), scene("s4")] } as never;
    const id = await h.seed(makeState({ width: 1080, height: 1920 }, { script: longScript, cast: CAST, style: STYLE, concept: { candidates: {}, selected } }));
    const state = await h.pipeline.previewConcept(id);
    expect(state.concept!.previews).toHaveLength(3);
    expect(state.concept!.previews![0]!.caption).toHaveLength(120);
    const byRef = (r: string) => h.gateway.requests.find((x) => x.run.refId === r)!.req;
    expect(byRef("s1")).toMatchObject({ capability: "i2i_multiref", aspectRatio: "9:16" });
    expect(byRef("s2")).toMatchObject({ capability: "t2i" });
    expect(h.logs).toContain("  deneme s1 ✓ (img:fake)");
    const one = await h.pipeline.previewConcept(id, 1);
    expect(one.concept!.previews).toHaveLength(1);
  });

  it("anlatımı değişmiş sahnede deneme karesi eski tarifi değil anlatımı gösterir", async () => {
    const h = harness();
    const intentSources = { s1: { narration: "Başka bir metin vardı burada.", intent: SCRIPT.scenes[0]!.visualIntent } };
    const id = await h.seed(makeState({}, { script: SCRIPT, style: STYLE, intentSources, cast: { characters: [], locations: [] }, concept: { candidates: {}, selected: {} } }));
    await h.pipeline.previewConcept(id, 1);
    expect(h.gateway.requests[0]!.req.prompt).toContain(SCRIPT.scenes[0]!.narration);
    expect(h.gateway.requests[0]!.req.prompt).not.toContain(SCRIPT.scenes[0]!.visualIntent);
  });

  it("onaysız ücretli deneme karesi yapılmaz: iş bekler; yeni denemede eski soru silinir", async () => {
    const h = harness();
    const id = await h.seed(makeState({ budgetUsd: undefined }, { script: SCRIPT, cast: { characters: [], locations: [] }, style: STYLE, concept: { candidates: {}, selected: {} } }));
    h.gateway.generate.mockRejectedValueOnce(new CostApprovalRequiredError("img:paid", "t2i", 200_000, 0));
    const waiting = await h.pipeline.previewConcept(id, 1);
    expect(waiting.waitingFor).toBe("cost");
    expect(waiting.costRequest).toMatchObject({ providerId: "img:paid", retry: ["episode", "preview", id] });
    const next = await h.pipeline.previewConcept(id, 1);
    expect(next.waitingFor).toBeUndefined();
    expect(next.costRequest).toBeUndefined();
  });

  it("kare oranı kare videoda 1:1", async () => {
    const h = harness();
    const id = await h.seed(makeState({ width: 1080, height: 1080 }, { script: SCRIPT, cast: { characters: [], locations: [] }, style: STYLE, concept: { candidates: {}, selected: {} } }));
    await h.pipeline.previewConcept(id, 1);
    expect(h.gateway.requests[0]!.req.aspectRatio).toBe("1:1");
  });
});

describe("motionTrial (hareketi dene)", () => {
  const selected = { c1: { key: "assets/c1.png", mimeType: "image/png" }, l1: { key: "assets/l1.png", mimeType: "image/png" } };
  const ready = (extra: Record<string, unknown> = {}) => makeState({ motionMode: "mixed", ...extra }, { script: SCRIPT, cast: CAST, style: STYLE, concept: { candidates: {}, selected } });

  it("başka bir bölüm işlemi sürerken çalışmaz", async () => {
    const h = harness(), id = await h.seed(ready());
    const release = await acquireLock(h.store, id);
    try { await expect(h.pipeline.motionTrial(id)).rejects.toThrow("zaten çalışıyor"); }
    finally { await release(); }
  });

  it("ön koşullar", async () => {
    const h = harness();
    await expect(h.pipeline.motionTrial(await h.seed(makeState()))).rejects.toThrow("Önce casting ve konsept aşamaları çalışmalı");
    const vec = await h.seed(makeState({ motionMode: "vector" }, { script: SCRIPT, cast: CAST, concept: { candidates: {}, selected: {} } }));
    await expect(h.pipeline.motionTrial(vec)).rejects.toThrow("Vektör modunda deneme karesi yok");
    const missing = await h.seed(makeState({}, { script: SCRIPT, cast: CAST, concept: { candidates: {}, selected: { c1: selected.c1 } } }));
    await expect(h.pipeline.motionTrial(missing)).rejects.toThrow("Seçim yapılmamış: l1");
  });

  it("ilk sahnenin karesinden tek kısa klip üretir; hareket notu istemde geçer", async () => {
    const h = harness();
    h.store.putText("assets/c1.png", "c1");
    h.store.putText("assets/l1.png", "l1");
    const state = ready({ motionBrief: "kamera yavaş yaklaşsın", providerId: "video:x" });
    state.waitingFor = "cost";
    const id = await h.seed(state);
    const after = await h.pipeline.motionTrial(id);
    expect(after.concept!.trial).toMatchObject({ mimeType: "video/mp4" });
    expect(after.waitingFor).toBeUndefined();
    const clip = h.gateway.requests.find((r) => r.req.capability === "i2v")!.req;
    expect(clip).toMatchObject({ providerId: "video:x", aspectRatio: "16:9" });
    expect(clip.prompt).toContain("kamera yavaş yaklaşsın");
    expect(h.gateway.requests.filter((r) => r.req.capability === "i2v")).toHaveLength(1);
  });

  it("anlatımı değişmiş sahnede denemenin karesi anlatımdan çizilir", async () => {
    const h = harness();
    const intentSources = { s1: { narration: "Başka bir metin vardı burada.", intent: SCRIPT.scenes[0]!.visualIntent } };
    const id = await h.seed(makeState({ motionMode: "mixed" }, { script: SCRIPT, style: STYLE, intentSources, cast: { characters: [], locations: [] }, concept: { candidates: {}, selected: {} } }));
    await h.pipeline.motionTrial(id);
    const still = h.gateway.requests[0]!.req.prompt!;
    expect(still).toContain(SCRIPT.scenes[0]!.narration);
    expect(still).not.toContain(SCRIPT.scenes[0]!.visualIntent);
  });

  it("hareket notunda resim onayını klibe aktarmaz ve klibi ayrıca sorar", async () => {
    const h = harness();
    const state = makeState({ motionMode: "mixed", motionBrief: "yaklaş", budgetUsd: undefined }, { script: SCRIPT, cast: { characters: [], locations: [] }, style: STYLE, concept: { candidates: {}, selected: {} }, costApproval: { usd: 10, at: "t" } });
    const id = await h.seed(state);
    const generate = h.gateway.generate.getMockImplementation()!;
    h.gateway.generate.mockImplementationOnce(generate).mockRejectedValueOnce(new CostApprovalRequiredError("video:paid", "i2v", 200_000, 0));
    const waiting = await h.pipeline.motionTrial(id);
    const clipRun = h.gateway.generate.mock.calls[1]![1];
    expect(clipRun.approvalCapMicros).toBeUndefined();
    expect(clipRun.approvedUnpriced).toBeUndefined();
    expect(waiting.costRequest).toMatchObject({ usd: 0.2, trial: true, retry: ["episode", "preview", id, "--trial"] });
    expect(waiting.costRequest!.clips).toBeUndefined();

    // Deneme onayı yalnız denemeyedir: resim onayı ve çekim listesinin klip onayı değişmez.
    approveCost(waiting);
    expect(waiting.costApproval).toEqual({ usd: 10, at: "t" });
    expect(waiting.trialApproval).toMatchObject({ usd: 0.2 });
    await h.pipeline.save(waiting);
    const done = await h.pipeline.motionTrial(id);
    const approved = h.gateway.generate.mock.calls.at(-1)![1];
    expect(approved).toMatchObject({ approvalCapMicros: 250_000 });
    expect(done.concept!.trial).toBeDefined();
    expect(done.trialApproval).toBeUndefined();
  });

  it("fiyat bildirmeyen klip servisinde bekleme kaydı $0 yazmaz", async () => {
    const h = harness();
    const state = makeState({ motionMode: "mixed", motionBrief: "yaklaş", budgetUsd: undefined }, { script: SCRIPT, cast: { characters: [], locations: [] }, style: STYLE, concept: { candidates: {}, selected: {} } });
    const id = await h.seed(state);
    const generate = h.gateway.generate.getMockImplementation()!;
    h.gateway.generate.mockImplementationOnce(generate).mockRejectedValueOnce(new CostApprovalRequiredError("video:unknown", "i2v", 0, 0, undefined, ["video:unknown"]));
    const waiting = await h.pipeline.motionTrial(id);
    expect(waiting.costRequest).toMatchObject({ trial: true, unknownProviders: ["video:unknown"] });
    const line = waiting.activity!.find((entry) => entry.msg.includes("harcama onayı"))!.msg;
    expect(line).toContain("fiyat bildirmiyor");
    expect(line).not.toContain("$0");
  });

  it("notsuz denemede yavaş hareket istenir; ücret onayı bekler, başka hata yükselir", async () => {
    const h = harness();
    const state = makeState({ motionMode: "mixed", budgetUsd: undefined }, { script: SCRIPT, cast: { characters: [], locations: [] }, style: STYLE, concept: { candidates: {}, selected: {} } });
    const id = await h.seed(state);
    await h.pipeline.motionTrial(id);
    expect(h.gateway.requests.find((r) => r.req.capability === "i2v")!.req.prompt).toContain("Slow, natural movement");
    h.gateway.generate.mockRejectedValueOnce(new CostApprovalRequiredError("video:paid", "i2v", 200_000, 0));
    const waiting = await h.pipeline.motionTrial(id);
    expect(waiting.waitingFor).toBe("cost");
    expect(waiting.costRequest).toMatchObject({ retry: ["episode", "preview", id, "--trial"] });
    h.gateway.generate.mockRejectedValueOnce(new Error("kapalı"));
    await expect(h.pipeline.motionTrial(id)).rejects.toThrow("kapalı");
  });
});

describe("kadroya eklenenler (F18)", () => {
  const added = [{ id: "u1", kind: "person" as const, name: "Nadia", description: "d", sceneId: "s1" }];

  it("yönetmene sahnesinde göstermesi zorunlu üyeler verilir", async () => {
    const h = harness();
    onAgent("director", () => ({ scenes: [] }));
    const id = await h.seed(makeState({}, { script: SCRIPT, style: STYLE, cast: { ...CAST, characters: [...CAST.characters, { ...CAST.characters[0]!, id: "u1", name: "Nadia" }] }, added, voice: { s1: voiceOf("s1"), s2: voiceOf("s2") } }));
    await h.pipeline.run(id, { only: "shots" }).catch(() => undefined);
    expect(callsOf("director").at(-1)!.args[3]).toMatchObject({ required: [{ id: "u1", name: "Nadia", sceneId: "s1" }] });
  });

  it("casting yeniden çalışınca eklenenin seçimi korunur", async () => {
    const h = harness();
    onAgent("castingDirector", () => structuredClone(CAST));
    const image = { key: "assets/u1.png", mimeType: "image/png" };
    const cast = { characters: [...CAST.characters, { id: "u1", name: "Nadia", kind: "person" as const, role: "", visualDescription: "d", scenes: ["s1"] }], locations: CAST.locations };
    const id = await h.seed(makeState({}, { script: SCRIPT, style: STYLE, cast, added, concept: { candidates: { u1: [image], eski: [image] }, selected: { u1: image, eski: image } } }));
    const after = await h.pipeline.run(id, { only: "cast" });
    expect(after.concept!.selected.u1).toEqual(image);
    expect(after.concept!.selected.eski).toBeUndefined();
  });

  it("türü yazılmamış eşya prop sayılır; kapı dışı hata konsepti durdurur", async () => {
    const h = harness();
    const design = vi.spyOn(h.pipeline as unknown as { designAsset: (...args: unknown[]) => Promise<unknown> }, "designAsset");
    design.mockRejectedValue(new Error("çizici kapalı"));
    const id = await h.seed(makeState({ motionMode: "vector" }, { script: SCRIPT, style: STYLE, cast: { characters: [], locations: [] }, vectorProps: { c9: { description: "kamış kalem" } } }));
    await expect(h.pipeline.run(id, { only: "concept" })).rejects.toThrow("çizici kapalı");
    expect(design.mock.calls[0]![2]).toMatchObject({ kind: "prop", id: "c9" });
  });
});

it.each(["still", "animated", "mixed"] as const)("keeps a saved custom style through %s planning, generation and keyframe review", async (motionMode) => {
 const { RECIPE } = await import("../../core/test/style-recipe-fixture.ts");
 const { saveCustomStyle } = await import("../src/custom-styles.ts");
 const h = harness(); const saved = await saveCustomStyle(h.store, RECIPE);
 const input = makeState({ customStyleId: saved.id, motionMode }, { script: SCRIPT, voice: { s1: voiceOf("s1"), s2: voiceOf("s2") } });
 input.input.agentModels = { director: "claude-haiku-5-5", "unknown-role": "Bearer secret-model", "story-architect": "not-in-catalog", pronouncer: "acp:missing:model" } as never;
 const id = await h.seed(input);
 onAgent("director", () => ({ scenes: SCRIPT.scenes.map((s) => ({ sceneId: s.id, shots: [{ startWord: 0, characterIds: [], locationId: "", kind: motionMode === "still" ? "still_motion" : "ai_clip", description: "one parcel", imagePrompt: "one parcel", motionPrompt: "gentle push", camera: "static", ambience: "none" }] })) }));
 onAgent("frameInspector", () => ({ score: 9, issues: [], fix: "" }));
 await h.pipeline.run(id, { only: "style" });
 await h.pipeline.run(id, { only: "shots" });
 const state = await h.pipeline.run(id, { only: "keyframes" });
 expect(callsOf("director")[0]!.args[1]).toMatchObject({ motionRules: RECIPE.motionRules, typographyRules: RECIPE.typographyRules });
 expect(callsOf("director")[0]!.args[4]).toMatchObject({ models: { director: "claude-haiku-5-5" } });
 expect(h.logs.some((line) => line.includes("kayıtlı ajan modeli geçersiz olduğu için atlandı") && !line.includes("secret-model"))).toBe(true);
 expect(h.gateway.requests[0]!.req.prompt).toContain(RECIPE.promptPrefix);
 expect(callsOf("frameInspector")[0]!.args[0]).toMatchObject({ style: { artStyle: RECIPE.artStyle, palette: RECIPE.palette, reviewRules: RECIPE.reviewRules } });
 expect(Object.values(state.qa!).every((q) => q.passed)).toBe(true);
 expect(callsOf("artDirector")).toHaveLength(0);
 if (motionMode !== "still") {
  await h.pipeline.run(id, { only: "clips" });
  expect(h.gateway.requests.filter((r) => r.req.capability === "i2v")).toHaveLength(2);
  expect(h.gateway.requests.at(-1)!.req.prompt).toContain("gentle push");
 }
});
