import { UPLOAD_KEY } from "../src/footage.ts";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addGalleryItem, listGallery, projectDefaults } from "../src/works.ts";
import { checkEpisodeBusy } from "../src/cli-jobs.ts";
import { acquireLockForKey, deleteEpisode, EpisodeRepo, ProjectRepo, type EpisodeState } from "@ys/pipeline/light";
import {
  approveEpisodeGate,
  createEpisode,
  createMotionEpisode,
  createNormalEpisode,
  applyModelChoice,
  dispatchEpisodeAction,
  createYoutubeEpisode,
  deleteEpisodeById,
  deleteWorkById,
  estimateProduction,
  getEpisodeImage,
  getEpisodeOutputs,
  importLocalFootageFiles,
  makeYoutubeShorts,
  resolveAllowedDirs,
  resolveAllowedFilePath,
  storeFootageUpload,
} from "@ys/pipeline/service";
import { FsAssetStore } from "@ys/storage";
import { putReadyCard } from "./card-fixtures.ts";

// İzin hatası dosya iznine bağlı kalmasın: root kullanıcı 0o000 dosyayı da açabilir.
vi.mock("node:fs/promises", async (original) => {
  const real = await original<typeof import("node:fs/promises")>();
  const open: typeof real.open = async (path, ...rest) => {
    if (String(path).endsWith("unreadable.png")) throw Object.assign(new Error("EACCES: permission denied"), { code: "EACCES" });
    return await real.open(path, ...rest);
  };
  return { ...real, open };
});

function makeState(id: string, over: Partial<EpisodeState> = {}, inputOver: Partial<EpisodeState["input"]> = {}): EpisodeState {
  return {
    id,
    createdAt: "2026-11-10T10:00:00.000Z",
    input: {
      topic: "Test",
      lang: "en",
      targetSec: 120,
      tier: "standard",
      motionMode: "vector",
      aiClipRatio: 0.2,
      budgetUsd: 10,
      width: 1920,
      height: 1080,
      fps: 30,
      ...inputOver,
    },
    done: {},
    agentCostUsd: 0,
    ...over,
  };
}

describe("@ys/pipeline/service edge cases", () => {
  let rootDir: string;
  let store: FsAssetStore;
  let repo: EpisodeRepo;

  beforeEach(() => {
    rootDir = mkdtempSync(join(tmpdir(), "ys-service-test-"));
    store = new FsAssetStore(join(rootDir, ".data", "assets"));
    repo = new EpisodeRepo(store);
  });

  afterEach(() => {
    rmSync(rootDir, { recursive: true, force: true });
  });

  it("preserves the complete legacy video input when look is omitted", async () => {
    const created = await createNormalEpisode({ store, repo, providers: [], startJob: vi.fn() },
      { topic: " Legacy ", lang: "en", qa: false, vertical: true, budgetUsd: 3 }, { startRun: false });
    expect(JSON.parse(JSON.stringify((await repo.load(created.id)).input))).toStrictEqual({
      topic: "Legacy", lang: "en", targetSec: 180, tier: "standard", motionMode: "animated",
      aiClipRatio: 0.2, budgetUsd: 3, autoApprove: false, qa: false, realism: true, sideViews: false,
      reverseViews: true, setDressing: true, captions: true, sfx: true, music: true, short: true,
      stylePack: "auto", width: 1080, height: 1920, fps: 30,
    });
  });

  it("copies project video defaults and lets explicit fields win", async () => {
    const projects = new ProjectRepo(store);
    const project = await projects.create("F7");
    const deps = { store, repo, providers: [], startJob: vi.fn() };
    await projects.update(project.id, { defaults: { lang: "en", voiceId: "voice", look: "realistic", aspect: "1:1" } });
    const fallback = await createNormalEpisode(deps, { topic: "Default", projectId: project.id, qa: false }, { startRun: false });
    const override = await createNormalEpisode(deps, { topic: "Override", projectId: project.id, look: "animation", lang: "tr", voiceId: "", aspect: "9:16", qa: false }, { startRun: false });
    const explicit = await createNormalEpisode(deps, { topic: "Explicit", projectId: project.id, look: "realistic", motionMode: "still" }, { startRun: false });
    await projects.update(project.id, { defaults: { lang: "de" } });
    expect((await repo.load(fallback.id)).input).toMatchObject({ lang: "en", voiceId: "voice", look: "realistic", qa: true, motionMode: "animated", width: 1080, height: 1080, stylePack: "photoreal-cinematic" });
    expect((await repo.load(override.id)).input).toMatchObject({ lang: "tr", look: "animation", qa: false, motionMode: "mixed", width: 1080, height: 1920 });
    expect((await repo.load(override.id)).input.voiceId).toBeUndefined();
    expect((await repo.load(explicit.id)).input.motionMode).toBe("still");
    await expect(createNormalEpisode(deps, { topic: "Invalid", look: "unknown" })).rejects.toThrow(/görünüm|look/i);
    await expect(createNormalEpisode(deps, { topic: "Invalid", aspect: "4:3" })).rejects.toThrow(/biçim|ratio/i);
  });

  it("a broken saved project default is skipped on its own; the sound ones still apply", async () => {
    const projects = new ProjectRepo(store);
    const project = await projects.create("Bozuk");
    const deps = { store, repo, providers: [], startJob: vi.fn() };
    const make = async (record: object) => {
      await store.put(`projects/${project.id}/project.json`, new TextEncoder().encode(JSON.stringify({ ...project, ...record })));
      return (await repo.load((await createNormalEpisode(deps, { topic: "B", projectId: project.id }, { startRun: false })).id)).input;
    };
    const plain = await make({});
    expect(await make({ defaults: { lang: "klingon!", voiceId: 42, aspect: "4:3", look: "foto" }, defaultStylePackId: 7, defaultCharacterIds: "x" })).toEqual(plain);
    expect(await make({ defaults: null })).toEqual(plain);
    expect(await make({ defaults: { lang: "en", voiceId: 42, aspect: "9:16", look: "foto" } })).toMatchObject({ lang: "en", width: 1080, height: 1920, motionMode: "animated" });
    expect(projectDefaults({ ...project, defaults: { voiceId: "ses" }, defaultStylePackId: "manga-screentone", defaultCharacterIds: ["ada", "../x", 3] as never }))
      .toEqual({ voiceId: "ses", stylePack: "manga-screentone", characterIds: ["ada"] });
  });

  it("inherits a saved custom project style and respects an explicit built-in style", async () => {
    const { paperPosterRecipe } = await import("@ys/core");
    const { saveCustomStyle } = await import("../src/custom-styles.ts");
    const saved = await saveCustomStyle(store, paperPosterRecipe());
    const projects = new ProjectRepo(store);
    const project = await projects.create("Own style");
    await projects.update(project.id, { defaultStylePackId: `custom:${saved.id}` });
    const deps = { store, repo, providers: [], startJob: vi.fn() };
    const make = async (body: object) => (await repo.load((await createNormalEpisode(deps, { topic: "Test", projectId: project.id, ...body }, { startRun: false })).id)).input;
    expect(await make({})).toMatchObject({ stylePack: "custom", customStyleId: saved.id });
    // Serinin kendi stili sonraki bölüme geçer.
    await make({ series: "Dizi" });
    expect(await make({ series: "Dizi" })).toMatchObject({ stylePack: "custom", customStyleId: saved.id });
    // Kütüphane karakteri istendiyse kendi stili devralınmaz (ikisi bir arada reddedilir).
    await expect(make({ bankCast: ["yok"] })).rejects.not.toMatchObject({ text: { key: "api.style.bank" } });
    const explicit = await make({ stylePack: "flat-explainer" });
    expect(explicit).toMatchObject({ stylePack: "flat-explainer" });
    expect(explicit).not.toHaveProperty("customStyleId");
  });

  it("asking for Animation with a photoreal style makes a realistic video", async () => {
    const deps = { store, repo, providers: [], startJob: vi.fn() };
    const { id } = await createNormalEpisode(deps, { topic: "G", look: "animation", stylePack: "photoreal-cinematic", qa: false }, { startRun: false });
    expect((await repo.load(id)).input).toMatchObject({ look: "realistic", motionMode: "animated", stylePack: "photoreal-cinematic", qa: true });
  });

  it("a series wins over its project, but only in fields the project sets", async () => {
    const projects = new ProjectRepo(store);
    const project = await projects.create("Seri");
    const deps = { store, repo, providers: [], startJob: vi.fn() };
    const make = async (body: object) => (await repo.load((await createNormalEpisode(deps, { topic: "S", projectId: project.id, ...body } as never, { startRun: false })).id)).input;
    await make({ series: "Yolculuk", lang: "de", voiceId: "seri-sesi", look: "drawing", stylePack: "flat-explainer", aspect: "9:16" });
    // Proje bir şey söylemiyorsa seri de girdiyi değiştirmez: eski davranış.
    expect(await make({ series: "Yolculuk" })).toMatchObject({ lang: "tr", motionMode: "animated", stylePack: "auto", width: 1920 });
    await make({ series: "Yolculuk", lang: "de", voiceId: "seri-sesi", look: "drawing", stylePack: "flat-explainer", aspect: "9:16" });
    await projects.update(project.id, { defaultStylePackId: "manga-screentone", defaults: { lang: "en", voiceId: "proje-sesi", look: "animation", aspect: "1:1" } });
    expect(await make({})).toMatchObject({ lang: "en", voiceId: "proje-sesi", look: "animation", motionMode: "mixed", stylePack: "manga-screentone", width: 1080, height: 1080 });
    expect(await make({ series: "yolculuk" })).toMatchObject({ lang: "de", voiceId: "seri-sesi", look: "drawing", motionMode: "vector", stylePack: "flat-explainer", width: 1080, height: 1920 });
    // Serinin son videosunda ses ve hazır stil yoksa projeninki kalır.
    await make({ series: "Sessiz", voiceId: "", look: "animation", stylePack: "auto", motionMode: "still" });
    expect(await make({ series: "Sessiz" })).toMatchObject({ voiceId: "proje-sesi", stylePack: "manga-screentone", look: "animation", motionMode: "still" });
    // İstekteki görünüm serinin hareketini de geride bırakır.
    expect(await make({ series: "Sessiz", look: "animation" })).toMatchObject({ motionMode: "mixed" });
  });

  it("a flat style clashes with realistic only when both were asked for; a note needs a mode that can move", async () => {
    const projects = new ProjectRepo(store);
    const project = await projects.create("Gerçekçi");
    await projects.update(project.id, { defaults: { look: "realistic" } });
    const deps = { store, repo, providers: [], startJob: vi.fn() };
    const make = (body: object) => createNormalEpisode(deps, { topic: "G", ...body } as never, { startRun: false });
    await expect(make({ look: "realistic", stylePack: "flat-explainer" })).rejects.toThrow(/Gerçekçi|realistic/i);
    const flat = (await repo.load((await make({ projectId: project.id, stylePack: "flat-explainer" })).id)).input;
    expect(flat).toMatchObject({ look: "animation", motionMode: "mixed", stylePack: "flat-explainer" });
    const noted = (await repo.load((await make({ look: "realistic", motionBrief: "  yalnız yolculuk  " })).id)).input;
    expect(noted).toMatchObject({ motionBrief: "yalnız yolculuk", motionMode: "animated", stylePack: "photoreal-cinematic" });
    await expect(make({ look: "drawing", motionBrief: "yolculuk" })).rejects.toThrow();
    await expect(make({ motionBrief: "x".repeat(301) })).rejects.toThrow();
  });

  it("the estimate reads the look, the note and the frame format", () => {
    const providers = [{ id: "clip", local: false, capabilities: ["i2v"], limits: {}, qualityPrior: 0.8, price: { unit: "per_second", usd: 0.05, stepSec: 5, minSec: 5 }, generate: async () => ({ files: [] }) }] as never;
    const all = (body: object) => estimateProduction({ minutes: 1, ...body } as never, { providers, latency: {} }) as Record<string, { clipUpperUsd?: number; rows: { stage: string; costUsd: number }[] }>;
    expect(all({}).mixed).not.toHaveProperty("clipUpperUsd");
    const noted = all({ motionBrief: "yalnız yolculuk", aspect: "1:1" });
    expect(noted.mixed!.clipUpperUsd).toBeCloseTo(13 * 0.25);
    expect(noted.vector).not.toHaveProperty("clipUpperUsd");
    const shotsCost = (e: ReturnType<typeof all>) => e.still!.rows.find((r) => r.stage === "keyframes")!.costUsd;
    // Gerçekçi'de kare denetimi kapatılamaz.
    expect(shotsCost(all({ look: "realistic", qa: false }))).toBe(shotsCost(all({})));
    expect(shotsCost(all({ look: "animation", qa: false }))).toBeLessThan(shotsCost(all({})));
    expect(() => all({ look: "çizgi film" })).toThrow();
    expect(() => all({ aspect: "4:3" })).toThrow();
    expect(() => all({ motionBrief: "x".repeat(301) })).toThrow();
  });

  it("changing the motion answers a pending cost question by asking again; single shots restart the job", async () => {
    const startJob = vi.fn(async () => undefined);
    const deps = { store, repo, isBusy: async () => false, startJob, providers: [], workDirOf: (id: string) => join(rootDir, id) } as never;
    const created = await createNormalEpisode({ store, repo, providers: [], startJob: vi.fn() }, { topic: "Hareket" }, { startRun: false });
    await dispatchEpisodeAction(deps, created.id, { type: "set-motion", motionMode: "mixed", motionBrief: "yavaş" });
    expect(startJob).not.toHaveBeenCalled();
    expect((await repo.load(created.id)).input).toMatchObject({ motionMode: "mixed", motionBrief: "yavaş" });
    await repo.update(created.id, (s) => Object.assign(s, { waitingFor: "cost", costRequest: { usd: 1, at: "t", spentUsd: 0, providerId: "p", ceilingUsd: 2, unknownProviders: [] } }));
    await dispatchEpisodeAction(deps, created.id, { type: "set-motion", motionMode: "still" });
    expect(startJob).toHaveBeenCalledExactlyOnceWith(created.id, "job.produce", ["episode", "run", created.id]);
    expect(await repo.load(created.id)).not.toHaveProperty("costRequest");
    startJob.mockClear();
    await repo.update(created.id, (s) => Object.assign(s, { shots: [{ id: "a", kind: "still_motion" }], keyframes: { a: { key: "k", mimeType: "image/png" } } }));
    await dispatchEpisodeAction(deps, created.id, { type: "set-shot-motion", shotIds: ["a"], moving: true });
    expect((await repo.load(created.id)).shots![0]!.kind).toBe("ai_clip");
    expect(startJob).toHaveBeenCalledOnce();
    await expect(dispatchEpisodeAction(deps, created.id, { type: "set-shot-motion", shotIds: ["yok"], moving: true })).rejects.toThrow();
  });

  it("set-voice reads the providers from a function and works without any", async () => {
    const created = await createNormalEpisode({ store, repo, providers: [], startJob: vi.fn() }, { topic: "Ses" }, { startRun: false });
    const base = { store, repo, isBusy: async () => false, startJob: vi.fn(async () => undefined), workDirOf: (id: string) => join(rootDir, id) };
    const say = { id: "local:say", capabilities: ["tts"], limits: {} };
    await dispatchEpisodeAction({ ...base, providers: () => [say] } as never, created.id, { type: "set-voice", providerId: "local:say" });
    expect((await repo.load(created.id)).input.voiceChoice).toEqual({ providerId: "local:say" });
    await dispatchEpisodeAction(base as never, created.id, { type: "set-voice", providerId: "" });
    expect((await repo.load(created.id)).input.voiceChoice).toBeUndefined();
    // Boş istek seçim değildir; kayıt değişmez.
    await expect(dispatchEpisodeAction(base as never, created.id, { type: "set-voice" })).rejects.toThrow();
  });

  it("copy-voice gives a planned copy its own shot previews, which outlive the source", async () => {
    const say = { id: "local:say", capabilities: ["tts"], limits: {} };
    const deps = { store, repo, isBusy: async () => false, startJob: vi.fn(async () => undefined), providers: [say], workDirOf: (id: string) => join(rootDir, id) } as never;
    const created = await createNormalEpisode({ store, repo, providers: [], startJob: vi.fn() }, { topic: "Kare" }, { startRun: false });
    const still = (name: string) => ({ key: `assets/stills/${created.id}/${name}.jpg`, mimeType: "image/jpeg" });
    await store.put(still("s1-sh1-aa").key, new Uint8Array([1, 2]));
    // Vektör videoda önizleme yalnız `stills`'tedir; `keyframes` boştur ve aşaması kopyaya tamamlanmış geçer.
    await repo.update(created.id, (s) => Object.assign(s, {
      done: { concept: "t", keyframes: "t", voice: "t", shots: "t", timeline: "t", render: "t" },
      script: { title: "t", scenes: [{ id: "s1", narration: "Bir." }] },
      shots: [{ id: "s1-sh1", sceneId: "s1" }], shotPlan: { scenes: [] }, keyframes: {},
      stills: { "s1-sh1": still("s1-sh1-aa"), "s1-sh2": still("yok") },
    }));
    const copyOnce = async () => repo.load((await dispatchEpisodeAction(deps, created.id, { type: "copy-voice", providerId: "local:say" })).ids![0]!);
    const copy = await copyOnce();
    expect(copy.retime).toBeDefined();
    expect(copy.stills).toEqual({ "s1-sh1": { key: `assets/stills/${copy.id}/s1-sh1-aa.jpg`, mimeType: "image/jpeg" } });
    await repo.update(created.id, (s) => { delete s.stills; });
    expect((await copyOnce()).stills).toBeUndefined();
    await deleteEpisode(store, created.id);
    expect([...(await store.get(copy.stills!["s1-sh1"]!.key))!]).toEqual([1, 2]);
  });

  it("accept-weak only shortens the list; revoice restarts the job", async () => {
    const startJob = vi.fn(async () => undefined);
    const deps = { store, repo, isBusy: async () => false, startJob, providers: [], workDirOf: (id: string) => join(rootDir, id) } as never;
    const created = await createNormalEpisode({ store, repo, providers: [], startJob: vi.fn() }, { topic: "Liste" }, { startRun: false });
    await repo.update(created.id, (s) => Object.assign(s, { shots: [{ id: "s1-sh1", sceneId: "s1" }], voice: { s1: {} } }));
    await dispatchEpisodeAction(deps, created.id, { type: "accept-weak", id: "s1-sh1" });
    expect((await repo.load(created.id)).acceptedWeak).toEqual(["s1-sh1"]);
    expect(startJob).not.toHaveBeenCalled();
    await dispatchEpisodeAction(deps, created.id, { type: "revoice", sceneId: "s1" });
    expect((await repo.load(created.id)).voiceRedraws).toEqual({ s1: 1 });
    expect(startJob).toHaveBeenCalledExactlyOnceWith(created.id, "job.produce", ["episode", "run", created.id]);
  });

  it("the share of moving shots is checked and kept; without it the key-moments share is used", async () => {
    const create = { store, repo, providers: [], startJob: vi.fn(async () => undefined) };
    const made = async (body: object) => (await repo.load((await createNormalEpisode(create, { topic: "Liman", ...body }, { startRun: false })).id)).input.aiClipRatio;
    expect(await made({ aiClipRatio: 0.5 })).toBe(0.5);
    expect(await made({})).toBe(0.2);
    for (const aiClipRatio of ["0.5", 0, 1.1, Number.NaN]) {
      await expect(createNormalEpisode(create, { topic: "Liman", aiClipRatio }, { startRun: false })).rejects.toThrow();
      expect(() => estimateProduction({ minutes: 1, aiClipRatio }, { providers: [], latency: {} })).toThrow();
    }
  });

  it("ready pictures go into the topic video; use-image and remove-image change one shot without starting a job", async () => {
    const startJob = vi.fn(async () => undefined);
    const create = { store, repo, providers: [], startJob };
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const item = await addGalleryItem(store, png, { media: "image", mimeType: "image/png", width: 1600, height: 900, source: { kind: "photo", projectId: "p", workId: "w", stage: "generate" }, characterIds: [], tags: [] });
    const { id } = await createNormalEpisode(create, { topic: "Liman", sceneImages: [{ itemId: item.id, note: "sonda" }] }, { startRun: false });
    expect((await repo.load(id)).input.sceneImages).toEqual([{ itemId: item.id, note: "sonda" }]);
    await expect(createNormalEpisode(create, { topic: "Liman", sceneImages: [{ itemId: "yok" }] })).rejects.toThrow();
    const { id: other } = await createEpisode(create, { topic: "Liman", sceneImages: [{ itemId: item.id }] }, { startRun: false });
    expect((await repo.load(other)).input.sceneImages).toEqual([{ itemId: item.id }]);
    for (const kind of [{ footage: { uploads: [] } }, { youtube: { url: "https://youtu.be/x" } }, { motion: {} }]) {
      await expect(createEpisode(create, { topic: "x", ...kind, sceneImages: [{ itemId: item.id }] })).rejects.toThrow(/konudan|topic/i);
    }
    await repo.update(id, (s) => Object.assign(s, { shots: [{ id: "a", kind: "still_motion" }], keyframes: { a: { key: "k", mimeType: "image/png" } } }));
    const deps = { store, repo, isBusy: async () => false, startJob, cancelJob: vi.fn() };
    await dispatchEpisodeAction(deps, id, { type: "use-image", shotId: "a", itemId: item.id });
    expect((await repo.load(id)).shotImages).toEqual({ a: { itemId: item.id, key: item.key, mimeType: "image/png", fit: "cover" } });
    expect((await getEpisodeImage({ store, repo, rootDir, workDirOf: (x: string) => join(rootDir, x) }, { episodeId: id, kind: "keyframe", shotId: "a" })).key).toBe(item.key);
    await expect(dispatchEpisodeAction(deps, id, { type: "use-image", shotId: "a", itemId: "yok" })).rejects.toThrow();
    await dispatchEpisodeAction(deps, id, { type: "remove-image", shotId: "a" });
    expect((await repo.load(id)).shotImages).toEqual({});
    expect(startJob).not.toHaveBeenCalled();
  });

  it("notla yeniden yazma notu durumda saklar; dil değişimi yalnız dil değişince senaryo işini açar", async () => {
    const startJob = vi.fn(async () => undefined);
    const deps = { store, repo, isBusy: async () => false, startJob, providers: [], workDirOf: (id: string) => join(rootDir, id) } as never;
    const created = await createNormalEpisode({ store, repo, providers: [], startJob: vi.fn() }, { topic: "Dil" }, { startRun: false });
    await repo.update(created.id, (s) => Object.assign(s, { script: { scenes: [{ id: "s1", narration: "Bir." }] }, done: { style: "t", story: "t", script: "t" } }));
    await dispatchEpisodeAction(deps, created.id, { type: "rewrite-script", note: "Daha kısa" });
    expect((await repo.load(created.id)).scriptNote).toBe("Daha kısa");
    expect(startJob).toHaveBeenLastCalledWith(created.id, "job.rewriteScript", ["episode", "rewrite-script", created.id]);
    await dispatchEpisodeAction(deps, created.id, { type: "rewrite-script" });
    expect((await repo.load(created.id)).scriptNote).toBe("Daha kısa");
    startJob.mockClear();
    await dispatchEpisodeAction(deps, created.id, { type: "set-lang", lang: "tr" });
    expect(startJob).not.toHaveBeenCalled();
    await dispatchEpisodeAction(deps, created.id, { type: "set-lang", lang: "en" });
    expect((await repo.load(created.id)).input.lang).toBe("en");
    expect(startJob).toHaveBeenCalledExactlyOnceWith(created.id, "job.script", ["episode", "run", created.id, "--until", "script"]);
    // Onaydan sonra dil kilitli: onay durur, iş başlamaz.
    startJob.mockClear();
    await repo.update(created.id, (s) => { s.approvals = { script: "t", concept: "t" }; });
    await expect(dispatchEpisodeAction(deps, created.id, { type: "set-lang", lang: "de" })).rejects.toThrow("dil değişmez");
    const kept = await repo.load(created.id);
    expect(kept.input.lang).toBe("en");
    expect(kept.approvals).toEqual({ script: "t", concept: "t" });
    expect(startJob).not.toHaveBeenCalled();
  });

  it("applyModelChoice: servis listesi verilmediyse servis reddedilir; bozuk model alanı ad yerine ? söyler", async () => {
    const update = vi.fn(async () => undefined);
    const deps = { repo: { update } } as never;
    await expect(applyModelChoice(deps, "e", { providerId: "klip" })).rejects.toMatchObject({ text: { key: "api.provider.unavailable" } });
    await expect(applyModelChoice(deps, "e", { agentModels: "hepsi" })).rejects.toMatchObject({ text: { params: { agent: "?" } } });
    await applyModelChoice(deps, "e", {});
    expect(update).not.toHaveBeenCalled();
    await applyModelChoice({ repo: { update }, providers: [{ id: "klip", capabilities: ["i2v"] }] } as never, "e", { providerId: "klip" });
    expect(update).toHaveBeenCalledOnce();
  });

  it("başka modelle dene: sürdürmeden önce rol modelini ve klip servisini bölüme yazar", async () => {
    const startJob = vi.fn(async () => undefined);
    const providers = [{ id: "klip", capabilities: ["i2v"] }, { id: "resim", capabilities: ["t2i"] }];
    const deps = { store, repo, isBusy: async () => false, startJob, providers: () => providers, workDirOf: (id: string) => join(rootDir, id) } as never;
    const created = await createNormalEpisode({ store, repo, providers: [], startJob: vi.fn() }, { topic: "Model", agentModels: { director: "claude-haiku-5-5" } }, { startRun: false });
    await dispatchEpisodeAction(deps, created.id, { type: "resume", agentModels: { screenwriter: "claude-sonnet-5-5" }, providerId: "klip" });
    expect((await repo.load(created.id)).input).toMatchObject({ providerId: "klip", agentModels: { director: "claude-haiku-5-5", screenwriter: "claude-sonnet-5-5" } });
    expect(startJob).toHaveBeenLastCalledWith(created.id, "job.resume", ["episode", "run", created.id]);
    startJob.mockClear();
    await expect(dispatchEpisodeAction(deps, created.id, { type: "resume", providerId: "resim" })).rejects.toThrow();
    await expect(dispatchEpisodeAction(deps, created.id, { type: "resume", agentModels: { yok: "x" } })).rejects.toThrow();
    expect(startJob).not.toHaveBeenCalled();
  });

  it("handles non-Error failures during create rollback and delete load", async () => {
    await expect(
      createNormalEpisode(
        {
          store,
          repo,
          providers: [],
          startJob: async () => {
            throw "non-error start failure";
          },
        },
        { topic: "Rollback string" },
      ),
    ).rejects.toThrow("non-error start failure");

    vi.spyOn(repo, "load").mockRejectedValueOnce("non-error load failure");
    await expect(
      deleteEpisodeById(
        {
          store,
          repo,
          workDirOf: (id) => join(rootDir, id),
          forgetJob: () => undefined,
          isBusy: async () => false,
        },
        "ep-nonerr",
      ),
    ).rejects.toBe("non-error load failure");
  });

  it("delete checks fresh records under the lock and releases it when refused", async () => {
    const checkDeleteStatus = vi.fn();
    const deps = { store, repo, workDirOf: (id: string) => join(rootDir, id), forgetJob: vi.fn(), isBusy: async () => false, getJob: () => undefined as { status: string } | undefined, checkDeleteStatus };
    await repo.save(makeState("ep-stopped", { stoppedAt: "t" }));
    await deleteEpisodeById(deps, "ep-stopped");
    expect(checkDeleteStatus).toHaveBeenCalledWith("draft");
    await repo.save(makeState("ep-refused"));
    await expect(deleteEpisodeById({ ...deps, checkDeleteStatus: () => { throw new Error("refused"); } }, "ep-refused")).rejects.toThrow("refused");
    await deleteEpisodeById(deps, "ep-refused");

    const projects = new ProjectRepo(store);
    const project = await projects.create("Checks");
    const stopped = await projects.createWork(project.id, "photo", { prompt: "a" });
    stopped.stoppedAt = "t";
    await projects.saveWork(stopped);
    checkDeleteStatus.mockClear();
    await deleteWorkById(deps, project.id, stopped.id);
    expect(checkDeleteStatus).toHaveBeenCalledWith("draft");
    const missing = await projects.createWork(project.id, "photo", { prompt: "b" });
    const getWork = vi.spyOn(ProjectRepo.prototype, "getWork");
    getWork.mockResolvedValueOnce(missing).mockResolvedValueOnce(null);
    await expect(deleteWorkById(deps, project.id, missing.id)).rejects.toMatchObject({ ysHttpStatus: 404 });
    getWork.mockRestore();
    const getJob = vi.fn().mockReturnValueOnce(undefined).mockReturnValue({ status: "running" });
    await expect(deleteWorkById({ ...deps, getJob }, project.id, missing.id)).rejects.toMatchObject({ text: { key: "api.busy" } });
    expect(await projects.getWork(project.id, missing.id)).not.toBeNull();
  });

  it("deleteWorkById: iş kaydını siler; video işinde bölümü de, çalışan işi reddeder", async () => {
    const projects = new ProjectRepo(store);
    const project = await projects.create("Sil");
    const deps = { store, repo, workDirOf: (id: string) => join(rootDir, id), forgetJob: vi.fn(), isBusy: async () => false, getJob: () => undefined as { status: string } | undefined };
    await expect(deleteWorkById(deps, project.id, "yok-kayit")).rejects.toMatchObject({ ysHttpStatus: 404 });

    const photo = await projects.createWork(project.id, "photo", { prompt: "x", budgetUsd: 1 });
    await store.put(`projects/${project.id}/works/${photo.id}/extra.json`, Buffer.from("{}"));
    await deleteWorkById(deps, project.id, photo.id);
    expect(await projects.getWork(project.id, photo.id)).toBeNull();
    expect(await store.list(`projects/${project.id}/works/${photo.id}/`)).toEqual([]);
    expect(deps.forgetJob).toHaveBeenCalledWith(photo.id);

    await repo.save(makeState("ep-w1"));
    const video = await projects.createWork(project.id, "video", { episodeId: "ep-w1", preset: "youtube", characterIds: [] });
    await deleteWorkById(deps, project.id, video.id);
    expect(await projects.getWork(project.id, video.id)).toBeNull();
    await expect(repo.load("ep-w1")).rejects.toThrow();

    const orphan = await projects.createWork(project.id, "video", { episodeId: "ep-yok", preset: "youtube", characterIds: [] });
    await deleteWorkById(deps, project.id, orphan.id);
    expect(await projects.getWork(project.id, orphan.id)).toBeNull();

    const brokenEpisode = await projects.createWork(project.id, "video", { episodeId: "ep-kotu", preset: "youtube", characterIds: [] });
    brokenEpisode.input.episodeId = "../kotu";
    await projects.saveWork(brokenEpisode);
    await expect(deleteWorkById(deps, project.id, brokenEpisode.id)).rejects.toThrow();
    expect(await projects.getWork(project.id, brokenEpisode.id)).not.toBeNull();

    const busy = await projects.createWork(project.id, "photo", { prompt: "y", budgetUsd: 1 });
    await expect(deleteWorkById({ ...deps, getJob: () => ({ status: "running" }) }, project.id, busy.id)).rejects.toThrow();
    const release = await acquireLockForKey(store, `${project.id}/${busy.id}`, `projects/${project.id}/works/${busy.id}/lock`);
    await expect(deleteWorkById(deps, project.id, busy.id)).rejects.toThrow();
    await release();
    expect(await projects.getWork(project.id, busy.id)).not.toBeNull();
  });

  it("PR 64 incelemesi: gerçek checkEpisodeBusy ile bozuk kilitte karar 15 dakika kuralına kalır; başka kilit hatası yükselir", async () => {
    const deps = { store, repo, workDirOf: (id: string) => join(rootDir, id), forgetJob: vi.fn(), isBusy: (id: string, state: { heartbeatAt?: string }, fileStatus: string) => checkEpisodeBusy({ store, episodeId: id, state, fileStatus }) };
    const started = (minutesAgo: number) => {
      const at = new Date(Date.now() - minutesAgo * 60_000).toISOString();
      return { stats: { style: { startedAt: at } } as EpisodeState["stats"], heartbeatAt: at };
    };
    await repo.save(makeState("ep-old", started(20)));
    await store.put("episodes/ep-old/run.lock.json", Buffer.from("{"));
    await deleteEpisodeById(deps, "ep-old");
    expect(await store.list("episodes/ep-old/")).toEqual([]);
    await repo.save(makeState("ep-new", started(1)));
    await store.put("episodes/ep-new/run.lock.json", Buffer.from("{"));
    await expect(deleteEpisodeById(deps, "ep-new")).rejects.toMatchObject({ text: { key: "api.busy" } });
    await repo.save(makeState("ep-io"));
    const get = vi.spyOn(store, "get").mockRejectedValueOnce(new Error("lock io"));
    await expect(deleteEpisodeById(deps, "ep-io")).rejects.toThrow("lock io");
    get.mockRestore();
  });

  it("PR 58 incelemesi: bölüm silinirken kilit tutulur; canlı kilit api.busy; bozuk kilit çalışıyorsa busy, boştaysa silinir; okuma hatası işe dokunmaz", async () => {
    const deps = { store, repo, workDirOf: (id: string) => join(rootDir, id), forgetJob: vi.fn(), isBusy: async () => false };
    // Canlı kilit.
    await repo.save(makeState("ep-lock"));
    const release = await acquireLockForKey(store, "ep-lock", "episodes/ep-lock/run.lock.json");
    await expect(deleteEpisodeById(deps, "ep-lock")).rejects.toMatchObject({ text: { key: "api.busy" } });
    await release();
    await store.put("episodes/ep-lock/ek.json", Buffer.from("{}"));
    await deleteEpisodeById(deps, "ep-lock");
    expect(await store.list("episodes/ep-lock/")).toEqual([]);
    // Bozuk kilit + yakın zamanda canlı bölüm: reddedilir; boştaysa silinir.
    const live = makeState("ep-bad");
    live.stats = { style: { startedAt: new Date().toISOString() } } as EpisodeState["stats"];
    live.heartbeatAt = new Date().toISOString();
    await repo.save(live);
    await store.put("episodes/ep-bad/run.lock.json", Buffer.from("{"));
    await expect(deleteEpisodeById(deps, "ep-bad")).rejects.toMatchObject({ text: { key: "api.busy" } });
    await repo.save(makeState("ep-bad2"));
    await store.put("episodes/ep-bad2/run.lock.json", Buffer.from("{"));
    await deleteEpisodeById(deps, "ep-bad2");
    expect(await store.list("episodes/ep-bad2/")).toEqual([]);
    // Kilit alınamıyorsa (herkes yarışıyor) busy; başka bir hata olduğu gibi yükselir.
    await repo.save(makeState("ep-cas"));
    const cas = vi.spyOn(store, "compareAndSwap").mockResolvedValue(false);
    await expect(deleteEpisodeById(deps, "ep-cas")).rejects.toMatchObject({ text: { key: "api.busy" } });
    cas.mockRejectedValueOnce(new Error("cas io"));
    await expect(deleteEpisodeById(deps, "ep-cas")).rejects.toThrow("cas io");
    cas.mockRestore();
    // Silme sırasında hata olursa kilit bırakılır ve hata yükselir.
    await expect(deleteEpisodeById({ ...deps, workDirOf: () => { throw new Error("dir io"); } }, "ep-cas")).rejects.toThrow("dir io");
    expect((await repo.load("ep-cas")).id).toBe("ep-cas");
    // Kilit bırakılamasa da asıl hata yükselir.
    const cas2 = vi.spyOn(store, "compareAndSwap").mockResolvedValueOnce(true).mockRejectedValue(new Error("release io"));
    await expect(deleteEpisodeById({ ...deps, workDirOf: () => { throw new Error("dir io 2"); } }, "ep-cas")).rejects.toThrow("dir io 2");
    cas2.mockRestore();
    // Başka okuma hatası: 404 değil, iş kaydı ve proje korunur.
    const projects = new ProjectRepo(store);
    const project = await projects.create("Okuma hatası");
    const work = await projects.createWork(project.id, "video", { episodeId: "ep-read", preset: "youtube", characterIds: [] });
    vi.spyOn(repo, "load").mockRejectedValueOnce(new Error("io"));
    await expect(deleteEpisodeById(deps, "ep-read")).rejects.toThrow("io");
    expect(await projects.getWork(project.id, work.id)).not.toBeNull();
  });

  it("deleteWorkById: otomatik proje yalnız hâlâ otomatikse, boşsa ve galeride çıktısı yoksa silinir", async () => {
    const projects = new ProjectRepo(store);
    const deps = { store, repo, workDirOf: (id: string) => join(rootDir, id), forgetJob: () => undefined, isBusy: async () => false, getJob: () => undefined };
    const output = (projectId: string) => addGalleryItem(store, new Uint8Array([1, 2, 3]), { media: "image", mimeType: "image/png", source: { kind: "photo", projectId, workId: "w", stage: "generate" }, characterIds: [], tags: [] });
    const videoIn = async (projectId: string, episodeId: string) => {
      await repo.save(makeState(episodeId));
      return projects.createWork(projectId, "video", { episodeId, preset: "youtube", characterIds: [], projectCreatedForEpisode: true });
    };

    // Normal projeye çevrilmiş otomatik proje: foto işi + galeri çıktısı varken önce foto, sonra video silinir; proje ve çıktı kalır.
    const promoted = await projects.create("Tasindi");
    await projects.update(promoted.id, { kind: "standard" });
    const photo = await projects.createWork(promoted.id, "photo", { prompt: "x", budgetUsd: 1 });
    const kept = await output(promoted.id);
    const video = await videoIn(promoted.id, "ep-auto1");
    await deleteWorkById(deps, promoted.id, photo.id);
    await deleteWorkById(deps, promoted.id, video.id);
    expect(await projects.get(promoted.id)).not.toBeNull();
    expect((await listGallery(store, { projectId: promoted.id })).map((i) => i.id)).toEqual([kept.id]);

    // Hâlâ otomatik olsa bile galeride çıktısı varsa proje kalır.
    const auto = await projects.create("Oto");
    await projects.update(auto.id, { kind: "auto-video" });
    await output(auto.id);
    await deleteWorkById(deps, auto.id, (await videoIn(auto.id, "ep-auto2")).id);
    expect(await projects.get(auto.id)).not.toBeNull();

    // Boş otomatik proje video silinince gider.
    const empty = await projects.create("Bos");
    await projects.update(empty.id, { kind: "auto-video" });
    await deleteWorkById(deps, empty.id, (await videoIn(empty.id, "ep-auto3")).id);
    expect(await projects.get(empty.id)).toBeNull();

    // Bölüm üzerinden silme (tekli/toplu yolu) aynı kuralı izler.
    const viaEpisode = await projects.create("Bolum");
    await projects.update(viaEpisode.id, { kind: "standard" });
    await videoIn(viaEpisode.id, "ep-auto4");
    await deleteEpisodeById(deps, "ep-auto4");
    expect(await projects.get(viaEpisode.id)).not.toBeNull();
  });

  it("deleteWorkById: state.json ve kilit en son gider; bozuk kilit silmeyi engellemez; yarım kalırsa iş listede kalır", async () => {
    const projects = new ProjectRepo(store);
    const project = await projects.create("Sira");
    const deps = { store, repo, workDirOf: (id: string) => join(rootDir, id), forgetJob: () => undefined, isBusy: async () => false, getJob: () => undefined };
    const base = (id: string) => `projects/${project.id}/works/${id}/`;

    const partial = await projects.createWork(project.id, "photo", { prompt: "x", budgetUsd: 1 });
    await store.put(`${base(partial.id)}a.bin`, Buffer.from("1"));
    await store.put(`${base(partial.id)}b.bin`, Buffer.from("2"));
    const realDelete = store.delete.bind(store);
    vi.spyOn(store, "delete").mockImplementation(async (key: string) => { if (key.endsWith("b.bin")) throw new Error("disk"); return realDelete(key); });
    await expect(deleteWorkById(deps, project.id, partial.id)).rejects.toThrow("disk");
    expect(await projects.getWork(project.id, partial.id)).not.toBeNull();
    vi.restoreAllMocks();
    await deleteWorkById(deps, project.id, partial.id);
    expect(await store.list(base(partial.id))).toEqual([]);

    const broken = await projects.createWork(project.id, "photo", { prompt: "y", budgetUsd: 1 });
    await store.put(`${base(broken.id)}lock`, Buffer.from("{bozuk"));
    await deleteWorkById(deps, project.id, broken.id);
    expect(await projects.getWork(project.id, broken.id)).toBeNull();
    expect(await store.list(base(broken.id))).toEqual([]);

    // Bozuk kilit + yakın zamanda canlı iş: reddedilir; kalp atışı eskiyse silinir.
    const alive = await projects.createWork(project.id, "photo", { prompt: "canli", budgetUsd: 1 });
    await store.put(`${base(alive.id)}lock`, Buffer.from("{bozuk"));
    alive.activeStage = "generate";
    await projects.saveWork(alive);
    await expect(deleteWorkById(deps, project.id, alive.id)).rejects.toThrow();
    expect(await projects.getWork(project.id, alive.id)).not.toBeNull();
    const stale = (await projects.getWork(project.id, alive.id))!;
    stale.heartbeatAt = "2020-01-01T00:00:00.000Z";
    await store.put(`projects/${project.id}/works/${alive.id}/state.json`, Buffer.from(JSON.stringify(stale)));
    await deleteWorkById(deps, project.id, alive.id);
    expect(await projects.getWork(project.id, alive.id)).toBeNull();

    const noCas = await projects.createWork(project.id, "photo", { prompt: "z", budgetUsd: 1 });
    const bare = Object.create(store, { compareAndSwap: { value: undefined } }) as typeof store;
    await expect(deleteWorkById({ ...deps, store: bare }, project.id, noCas.id)).rejects.toThrow();
  });

  it("deleteWorkById: kilit okuma hatası silmeyi durdurur; kilit bırakma hatası silmeyi bozmaz", async () => {
    const projects = new ProjectRepo(store);
    const project = await projects.create("Kilit");
    const deps = { store, repo, workDirOf: (id: string) => join(rootDir, id), forgetJob: () => undefined, isBusy: async () => false, getJob: () => undefined };

    const unreadable = await projects.createWork(project.id, "photo", { prompt: "x", budgetUsd: 1 });
    const realGet = store.get.bind(store);
    vi.spyOn(store, "get").mockImplementation(async (key: string) => { if (key.endsWith("/lock")) throw new Error("disk okunamadı"); return realGet(key); });
    await expect(deleteWorkById(deps, project.id, unreadable.id)).rejects.toThrow("disk okunamadı");
    vi.restoreAllMocks();
    expect(await projects.getWork(project.id, unreadable.id)).not.toBeNull();

    const work = await projects.createWork(project.id, "photo", { prompt: "y", budgetUsd: 1 });
    const realCas = store.compareAndSwap!.bind(store);
    let calls = 0;
    vi.spyOn(store, "compareAndSwap").mockImplementation(async (...args: Parameters<NonNullable<typeof store.compareAndSwap>>) => { if (++calls > 1) throw new Error("bırakılamadı"); return realCas(...args); });
    await deleteWorkById(deps, project.id, work.id);
    vi.restoreAllMocks();
    expect(calls).toBeGreaterThan(1);
    expect(await projects.getWork(project.id, work.id)).toBeNull();
    expect(await store.list(`projects/${project.id}/works/${work.id}/`)).toEqual([]);
  });

  it("kimlik kartlı karakterler: yalnız gerçekçi modlarda, en çok 4, kart hazırken; girdiye yazılır", async () => {
    const deps = { store, repo, providers: [], startJob: async () => undefined };
    await expect(createNormalEpisode(deps, { topic: "K", motionMode: "vector", cardCharacters: ["x"] })).rejects.toThrow(/gerçekçi|realistic/);
    await expect(createNormalEpisode(deps, { topic: "K", motionMode: "still", cardCharacters: ["a", "b", "c", "d", "e"] })).rejects.toThrow(/4/);
    const bare = await new (await import("../src/characters.ts")).CharacterRepository(store).create({ name: "Boş", description: "kart yok" });
    await expect(createNormalEpisode(deps, { topic: "K", motionMode: "still", cardCharacters: [bare.id] })).rejects.toThrow(/gerçekçi görünümünde kullanılabilir bir ön görünüş yok/);
    const draft = await putReadyCard(store, "Taslak", { status: "draft" });
    await expect(createNormalEpisode(deps, { topic: "K", motionMode: "still", cardCharacters: [draft.id] })).resolves.toBeDefined();
    const ready = await putReadyCard(store, "Elif");
    const created = await createNormalEpisode(deps, { topic: "K", motionMode: "mixed", cardCharacters: [ready.id, ready.id, 5, ""] });
    expect((await repo.load(created.id)).input.cardCharacters).toEqual([ready.id]);
    const plain = await createNormalEpisode(deps, { topic: "K2", motionMode: "still", cardCharacters: "yok" });
    expect((await repo.load(plain.id)).input.cardCharacters).toBeUndefined();
  });

  it("validates providerId against static providers array and supports hero quality in photo estimate", async () => {
    await expect(
      createNormalEpisode(
        { store, repo, providers: [], startJob: async () => undefined },
        { topic: "P", videoPreset: "youtube", providerId: "missing:i2v" },
      ),
    ).rejects.toThrow(/missing:i2v/);

    const est = estimateProduction(
      { kind: "photo", quality: "hero", mode: "single" },
      { providers: [], latency: {}, models: {} },
    );
    expect(est).toMatchObject({ capability: "t2i", count: 1, providerId: null });
    // Karakter: kutusuz iş on bir görsel; seçmeli iş iki aday ve seçilen kutular, hazır ana resimde aday yok.
    const ctx = { providers: [], latency: {}, models: {} };
    expect(estimateProduction({ kind: "character" }, ctx)).toMatchObject({ count: 11 });
    expect(estimateProduction({ kind: "character", slots: ["right", "back", "left", "pose-1"] }, ctx)).toMatchObject({ count: 6 });
    expect(estimateProduction({ kind: "character", slots: ["right"], mainItemId: "main" }, ctx)).toMatchObject({ count: 1 });
  });

  it("karakter tahmini: onaylı çizim referansı hangi servisi çağıracaksa onu söyler", () => {
    const image = (id: string, capabilities: string[]) =>
      ({ id, local: false, capabilities, limits: {}, qualityPrior: id === "referansli" ? 0.9 : 0.5, price: { unit: "per_output", usd: id === "referansli" ? 0.3 : 0.1 }, generate: async () => ({ files: [] }) });
    const ctx = (...providers: ReturnType<typeof image>[]) => ({ providers: providers as never, latency: {}, models: {} });
    const both = ctx(image("yazidan", ["t2i"]), image("referansli", ["i2i_multiref"]));
    const base = { kind: "character", slots: [], drawingRef: true } as const;
    const estimate = (body: object, context: ReturnType<typeof ctx>) => estimateProduction({ ...base, ...body } as never, context);
    expect(estimate({}, both)).toMatchObject({ capability: "i2i_multiref", providerId: "referansli" });
    expect(estimate({}, both)).not.toHaveProperty("drawingUnused");
    // Elle seçilen model referans almıyorsa çizim otomatik seçimin modeline gider.
    expect(estimate({ providerId: "yazidan" }, both)).toMatchObject({ capability: "i2i_multiref", providerId: "referansli" });
    // Referans alan servis hiç yoksa çizimsiz üretilir.
    const textOnly = ctx(image("yazidan", ["t2i"]));
    expect(estimate({}, textOnly)).toMatchObject({ capability: "t2i", providerId: "yazidan", drawingUnused: true });
    expect(estimate({ providerId: "yazidan" }, textOnly)).toMatchObject({ providerId: "yazidan", drawingUnused: true });
    expect(estimate({ providerId: "video" }, ctx(image("video", ["i2v"]), image("yazidan", ["t2i"])))).toMatchObject({ providerId: "yazidan", drawingUnused: true });
    // Yüklenen fotoğraf varken çizimsiz yol yoktur; iş referans ister.
    expect(estimate({ referenceItemIds: ["r1"] }, textOnly)).toMatchObject({ capability: "i2i_multiref", providerId: null });
  });

  it("karakter tahmini: tarifle iki aday yazıdan resme sorulur; ücret türü ve yerel servis söylenir", () => {
    const image = (id: string, capabilities: string[], over: Record<string, unknown> = {}) =>
      ({ id, local: false, capabilities, limits: {}, qualityPrior: 0.8, price: { unit: "per_output", usd: 0.2 }, generate: async () => ({ files: [] }), ...over });
    const ctx = (providers: unknown[]) => ({ providers: providers as never, latency: {}, models: {} });
    const both = ctx([image("yazidan", ["t2i"]), image("referansli", ["i2i_multiref"])]);
    // Kutulu işte referans yoksa adaylar yalnız tariften çizilir; referans ya da ana resim varsa referanslı servis çizer.
    expect(estimateProduction({ kind: "character", slots: [] }, both)).toMatchObject({ capability: "t2i", providerId: "yazidan", count: 2, billing: "paid" });
    expect(estimateProduction({ kind: "character", slots: [], referenceItemIds: ["r1"] }, both)).toMatchObject({ providerId: "referansli" });
    expect(estimateProduction({ kind: "character", slots: ["right"], mainItemId: "m" }, both)).toMatchObject({ providerId: "referansli" });
    expect(estimateProduction({ kind: "character" }, both)).toMatchObject({ providerId: "referansli" });
    // Görünüm de istenen işte resimlerin çoğu referansla çizilir.
    expect(estimateProduction({ kind: "character", slots: ["right"] }, both)).toMatchObject({ providerId: "yazidan, referansli" });
    const local = estimateProduction({ kind: "character", slots: [] }, ctx([image("comfy", ["t2i"], { local: true, price: { unit: "per_output", usd: 0 } })]));
    expect(local).toMatchObject({ billing: "free", local: true });
    expect(estimateProduction({ kind: "character", slots: [] }, ctx([]))).not.toHaveProperty("billing");
    expect(estimateProduction({ kind: "photo" }, both)).not.toHaveProperty("billing");
  });

  it("approveEpisodeGate supports candidate-only selection, footage script approval, and concept startRun", async () => {
    await repo.save(
      makeState(
        "ep-footage",
        {
          script: { title: "F", logline: "L", scenes: [{ id: "s1", narration: "a" }] } as unknown as EpisodeState["script"],
          done: { style: "t", story: "t", script: "t" },
        },
        { footage: { sources: [], narration: true, transcribe: true, texts: [] } },
      ),
    );
    const startJob = vi.fn(async (_id: string, label: string, args: string[]) => ({ label, args }));
    const footRes = await approveEpisodeGate(
      { repo, isBusy: async () => false, startJob },
      { episodeId: "ep-footage", gate: "script", startRun: true },
    );
    expect(footRes.job).toEqual({ label: "job.produce", args: ["episode", "run", "ep-footage"] });

    await repo.save(
      makeState("ep-sel", {
        cast: { characters: [{ id: "c1", name: "Ada" }], locations: [] } as unknown as EpisodeState["cast"],
        concept: {
          candidates: { c1: [{ key: "k0", mimeType: "image/svg+xml" }] },
          selected: {},
        },
      }),
    );
    const selOnly = await approveEpisodeGate(
      { repo, isBusy: async () => false, startJob },
      { episodeId: "ep-sel", entityId: "c1", index: 0 },
    );
    expect(selOnly.approvals).toEqual({});
    expect(selOnly.selected).toEqual({ c1: { key: "k0", mimeType: "image/svg+xml" } });

    const conceptRun = await approveEpisodeGate(
      { repo, isBusy: async () => false, startJob },
      { episodeId: "ep-sel", gate: "concept", startRun: true },
    );
    expect(conceptRun.job).toEqual({ label: "job.produce", args: ["episode", "run", "ep-sel"] });

    await repo.save(makeState("ep-noconcept", { script: { title: "S", logline: "L", scenes: [] } as unknown as EpisodeState["script"], done: { style: "t", story: "t", script: "t" } }));
    const noConcept = await approveEpisodeGate(
      { repo, isBusy: async () => false, startJob },
      { episodeId: "ep-noconcept", gate: "script" },
    );
    expect(noConcept.selected).toBeUndefined();

    // Yarıda kalan yeniden yazma: eski metin onaylanmaz, kadro işi açılmaz.
    await repo.save(makeState("ep-half", { script: { title: "S", logline: "L", scenes: [] } as unknown as EpisodeState["script"], done: { style: "t", story: "t" } }));
    startJob.mockClear();
    await expect(approveEpisodeGate({ repo, isBusy: async () => false, startJob }, { episodeId: "ep-half", gate: "script", startRun: true })).rejects.toThrow("henüz bitmedi");
    expect((await repo.load("ep-half")).approvals).toBeUndefined();
    expect(startJob).not.toHaveBeenCalled();
  });

  it("getEpisodeOutputs handles missing disk files and synthesizes packageText from state.package without short", async () => {
    await repo.save(
      makeState("ep-pkg-only", {
        render: { path: ".data/episodes/ep-pkg-only/missing.mp4", at: "t" },
        package: {
          title: "Fallback Title",
          thumbnailText: "Thumb",
          description: "Fallback Desc",
          tags: ["t1", "t2"],
          at: "t",
        },
      }),
    );
    const out = await getEpisodeOutputs(
      { repo, rootDir, workDirOf: (id) => join(rootDir, ".data", "episodes", id) },
      "ep-pkg-only",
    );
    expect(out.mp4).toBeNull();
    expect(out.srt).toBeNull();
    expect(out.packageFile).toBeNull();
    expect(out.packageText).toBe("Fallback Title\n\nFallback Desc\n\nt1, t2");
    expect(out.package?.short).toBeUndefined();
  });

  it("getEpisodeOutputs reads youtube.txt from the folder of the current video", async () => {
    const dir = join(rootDir, "exports", "a1");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "ep-folder.mp4"), "mp4");
    writeFileSync(join(dir, "ep-folder.youtube.txt"), "metin");
    await repo.save(makeState("ep-folder", { render: { path: join(dir, "ep-folder.mp4"), at: "t" } }));
    const out = await getEpisodeOutputs({ repo, rootDir, workDirOf: (id) => join(rootDir, ".data", "episodes", id) }, "ep-folder");
    expect(out.packageFile).toBe(join(dir, "ep-folder.youtube.txt"));
    expect(out.packageText).toBe("metin");
  });

  it("handles allowedDirs, storeFootageUpload limits, importLocalFootageFiles maxCount, makeYoutubeShorts guards, and getEpisodeImage edge cases", async () => {
    const missingDir = join(rootDir, "nonexistent-dir");
    expect(resolveAllowedDirs(`${missingDir}${delimiter}relative${delimiter}`)).toEqual([missingDir]);
    expect(() => resolveAllowedFilePath("", [missingDir])).toThrow();
    expect(() => resolveAllowedFilePath("   ", [missingDir])).toThrow();

    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]);
    const dir = join(rootDir, "local");
    const outside = join(rootDir, "outside");
    mkdirSync(dir, { recursive: true });
    mkdirSync(outside, { recursive: true });
    const pngPath = join(dir, "ok.png");
    const dotdotPath = join(dir, "..foo.png");
    const outsideExisting = join(outside, "real.png");
    const outsideMissing = join(outside, "missing.png");
    const brokenSymlink = join(dir, "broken-link.png");
    writeFileSync(pngPath, png);
    writeFileSync(dotdotPath, png);
    writeFileSync(outsideExisting, png);
    symlinkSync(outsideMissing, brokenSymlink);

    // Bulgu 5: ..foo.png izinli dizin içinde kabul edilir
    expect(resolveAllowedFilePath(dotdotPath, [dir])).toContain("..foo.png");
    // Bulgu 3: dışarıdaki var olan ve olmayan yollar aynı outsideAllowedDirs hatasını verir (existence oracle yok)
    expect(() => resolveAllowedFilePath(outsideExisting, [dir])).toThrow(/outside allowed directories|izin verilen klasörlerin dışında/i);
    expect(() => resolveAllowedFilePath(outsideMissing, [dir])).toThrow(/outside allowed directories|izin verilen klasörlerin dışında/i);
    // Kırık symlink de outsideAllowedDirs verir; izinli dizin içindeki gerçek dosya eksikse notFound verir
    expect(() => resolveAllowedFilePath(brokenSymlink, [dir])).toThrow(/outside allowed directories|izin verilen klasörlerin dışında/i);
    expect(() => resolveAllowedFilePath(join(dir, "missing-inside.png"), [dir])).toThrow(/not found|bulunamadı/i);

    // İzinli klasörün üstündeki bağ (macOS'ta /var -> /private/var gibi) kabul edilir; klasöre dışarıdan giren bağ edilmez
    const realRoot = realpathSync(rootDir);
    const bridge = join(outside, "bridge");
    const sideDoor = join(outside, "side-door");
    symlinkSync(realRoot, bridge);
    symlinkSync(join(realRoot, "local"), sideDoor);
    mkdirSync(join(dir, "nested"));
    writeFileSync(join(dir, "nested", "deep.png"), png);
    expect(resolveAllowedFilePath(join(bridge, "local", "ok.png"), [dir])).toBe(join(realRoot, "local", "ok.png"));
    expect(() => resolveAllowedFilePath(join(sideDoor, "nested", "deep.png"), [dir])).toThrow(/outside allowed directories|izin verilen klasörlerin dışında/i);

    // storeFootageUpload default maxMb + size limit + empty name
    process.env.YS_FOOTAGE_MAX_MB = "0.000001";
    await expect(storeFootageUpload(store, { name: "ok.png", bytes: png })).rejects.toThrow(/ok\.png/);
    delete process.env.YS_FOOTAGE_MAX_MB;
    await expect(storeFootageUpload(store, { name: "", bytes: png })).rejects.toThrow(/\?/);
    await expect(storeFootageUpload(store, { name: "noext", bytes: png })).rejects.toThrow();
    // Aynı dosyanın iki yüklemesi ayrı anahtar alır ve ikisi de bölüm açarken kabul edilir.
    const [one, two] = [await storeFootageUpload(store, { name: "ok.png", bytes: png }), await storeFootageUpload(store, { name: "ok.png", bytes: png })];
    expect(one.key).not.toBe(two.key);
    expect([one.key, two.key].every((k) => UPLOAD_KEY.test(k))).toBe(true);

    // createYoutubeEpisode & createMotionEpisode missing sub-object defaults
    await expect(createYoutubeEpisode({ store, repo, providers: [], startJob: async () => undefined }, {})).rejects.toThrow();
    await expect(createMotionEpisode({ store, repo, providers: [], startJob: async () => undefined }, {})).rejects.toThrow();

    // importLocalFootageFiles maxCount (imagesOnly true & false)
    await expect(importLocalFootageFiles(store, [pngPath, pngPath], [dir], { maxCount: 1 })).rejects.toThrow();
    await expect(importLocalFootageFiles(store, [pngPath, pngPath], [dir], { imagesOnly: true, maxCount: 1 })).rejects.toThrow();

    // open(O_RDONLY | O_NOFOLLOW) başarısız olduğunda (ör. izin yok) mcp.files.notFound döner
    const unreadable = join(dir, "unreadable.png");
    writeFileSync(unreadable, png);
    await expect(importLocalFootageFiles(store, [unreadable], [dir])).rejects.toThrow(/not found|bulunamadı/i);

    // makeYoutubeShorts busy & maxBudgetUsd guards
    await repo.save(makeState("ep-yt-busy", {}, { budgetUsd: 15 }));
    await expect(
      makeYoutubeShorts(
        { store, repo, isBusy: async () => true, startJob: async () => undefined },
        { episodeId: "ep-yt-busy", candidates: ["c1"] },
      ),
    ).rejects.toThrow(/Finish|bitmeli/i);
    await expect(
      makeYoutubeShorts(
        { store, repo, isBusy: async () => false, startJob: async () => undefined },
        { episodeId: "ep-yt-busy", candidates: ["c1"], maxBudgetUsd: 10 },
      ),
    ).rejects.toThrow(/10/);

    // getEpisodeImage edge cases (figurePreviews, archives, shotId/index/entityId, thumbnail guards)
    const figKey = "library/vector/c1.figure.png";
    const archKey = "assets/archive/arch1.png";
    const candKey = "assets/hash/cand.png";
    await store.put(figKey, png);
    await store.put(archKey, png);
    await store.put(candKey, png);

    const epWork = join(rootDir, ".data", "episodes", "ep-img-edge");
    mkdirSync(epWork, { recursive: true });
    const relThumb = ".data/episodes/ep-img-edge/thumb.png";
    writeFileSync(join(rootDir, relThumb), png);

    await repo.save(
      makeState("ep-img-edge", {
        stills: { s1: { key: "assets/stills/ep-img-edge/missing.png", mimeType: "image/png" } },
        keyframes: { sh1: { key: figKey, mimeType: "image/png" } },
        concept: {
          candidates: { c1: [{ key: candKey, mimeType: "image/png" }] },
          selected: {},
          previews: [{ key: archKey, mimeType: "image/png", caption: "c" }],
        },
        figurePreviews: { "c1.svg": figKey },
        archives: { sh1: { key: archKey, mimeType: "image/png" } as never },
        render: { path: "out.mp4", at: "t", thumbnail: relThumb },
      }),
    );

    const imgDeps = { store, repo, rootDir, workDirOf: (id: string) => join(rootDir, ".data", "episodes", id) };
    // relative thumbnail path
    expect((await getEpisodeImage(imgDeps, { episodeId: "ep-img-edge", kind: "thumbnail" })).byteLength).toBe(png.length);
    // shotId / index / entityId / candidate fallback
    expect((await getEpisodeImage(imgDeps, { episodeId: "ep-img-edge", kind: "keyframe", shotId: "sh1" })).key).toBe(figKey);
    expect((await getEpisodeImage(imgDeps, { episodeId: "ep-img-edge", kind: "preview", index: 0 })).key).toBe(archKey);
    expect((await getEpisodeImage(imgDeps, { episodeId: "ep-img-edge", kind: "concept", entityId: "c1", index: 0 })).key).toBe(candKey);
    await expect(getEpisodeImage(imgDeps, { episodeId: "ep-img-edge", kind: "concept", entityId: "c1" })).rejects.toThrow();
    // selected boşken candidates[0][0]
    expect((await getEpisodeImage(imgDeps, { episodeId: "ep-img-edge", kind: "concept" })).key).toBe(candKey);
    // figurePreviews & archives via key
    expect((await getEpisodeImage(imgDeps, { episodeId: "ep-img-edge", key: figKey })).key).toBe(figKey);
    expect((await getEpisodeImage(imgDeps, { episodeId: "ep-img-edge", key: archKey })).key).toBe(archKey);

    // missing stored object & negative preview index & safe key checks & extensionless stored file
    await store.put("assets/stills/ep-img-edge/noext", png);
    const getSpy = vi.spyOn(store, "get");
    await expect(getEpisodeImage(imgDeps, { episodeId: "ep-img-edge", key: "assets/stills/ep-img-edge/noext" })).rejects.toThrow();
    // Bulgu 1: .mp4 veya video prefixi store.get çağrılmadan reddedilir
    await expect(getEpisodeImage(imgDeps, { episodeId: "ep-img-edge", key: "assets/stills/ep-img-edge/clip.mp4" })).rejects.toThrow();
    await expect(getEpisodeImage(imgDeps, { episodeId: "ep-img-edge", key: "assets/youtube/ep-img-edge/video.mp4" })).rejects.toThrow();
    await expect(getEpisodeImage(imgDeps, { episodeId: "ep-img-edge", key: "assets/footage/ep-img-edge/raw.mp4" })).rejects.toThrow();
    expect(getSpy.mock.calls.filter(([k]) => !k.endsWith("/state.json"))).toEqual([]);
    getSpy.mockRestore();

    // Uzantısız thumbnail okunmadan reddedilir
    const noExtThumb = join(epWork, "thumb-noext");
    writeFileSync(noExtThumb, png);
    await repo.update("ep-img-edge", (s) => {
      s.render = { path: "out.mp4", at: "t", thumbnail: noExtThumb };
    });
    await expect(getEpisodeImage(imgDeps, { episodeId: "ep-img-edge", kind: "thumbnail" })).rejects.toThrow();
    await repo.update("ep-img-edge", (s) => {
      s.render = { path: "out.mp4", at: "t", thumbnail: relThumb };
    });

    await expect(getEpisodeImage(imgDeps, { episodeId: "ep-img-edge", kind: "still", shotId: "s1" })).rejects.toThrow();
    await expect(getEpisodeImage(imgDeps, { episodeId: "ep-img-edge", kind: "preview", index: -1 })).rejects.toThrow();
    await expect(getEpisodeImage(imgDeps, { episodeId: "ep-img-edge", key: "/abs/path.png" })).rejects.toThrow();

    // boş state üzerinde key/kind fallback dalları
    await repo.save(makeState("ep-img-blank"));
    await expect(getEpisodeImage(imgDeps, { episodeId: "ep-img-blank", key: "assets/other/x.png" })).rejects.toThrow();
    await expect(getEpisodeImage(imgDeps, { episodeId: "ep-img-blank", kind: "still" })).rejects.toThrow();
    await expect(getEpisodeImage(imgDeps, { episodeId: "ep-img-blank", kind: "keyframe" })).rejects.toThrow();
    await expect(getEpisodeImage(imgDeps, { episodeId: "ep-img-blank", kind: "concept" })).rejects.toThrow();

    // thumbnail tooLarge, outside workDir, missing file, no thumbnail
    await expect(getEpisodeImage(imgDeps, { episodeId: "ep-img-edge", kind: "thumbnail", maxBytes: 4 })).rejects.toThrow();
    await repo.update("ep-img-edge", (s) => {
      s.render = { path: "out.mp4", at: "t", thumbnail: pngPath };
    });
    await expect(getEpisodeImage(imgDeps, { episodeId: "ep-img-edge", kind: "thumbnail" })).rejects.toThrow();
    await repo.update("ep-img-edge", (s) => {
      s.render = { path: "out.mp4", at: "t", thumbnail: join(epWork, "gone.png") };
    });
    await expect(getEpisodeImage(imgDeps, { episodeId: "ep-img-edge", kind: "thumbnail" })).rejects.toThrow();
    await repo.update("ep-img-edge", (s) => {
      delete s.render;
    });
    await expect(getEpisodeImage(imgDeps, { episodeId: "ep-img-edge", kind: "thumbnail" })).rejects.toThrow();
  });
});
