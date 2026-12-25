import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { approve, editNarration, EpisodeRepo, revokeApproval, setVoice } from "../src/actions.ts";
import { acquireLock } from "../src/lock.ts";
import { resolveShotTimes } from "../src/timing.ts";
import { dispatchEpisodeAction } from "../src/service.ts";
import {
  listVersions,
  pruneVersions,
  readVersions,
  readyVoices,
  restoreVersion,
  setVersionPinned,
  useVoice,
  versionIndexKey,
  versionKey,
  VERSIONS,
  type EpisodeState,
} from "../src/index.ts";
import { agentCalls, media, onAgent, resetFakes } from "./pipeline-fakes.ts";
import { CAST, CHARACTER_SVG, harness, makeState, ROOM_SVG, SCRIPT, STYLE, voiceOf, vshot, type Harness } from "./pipeline-harness.ts";

vi.mock("@ys/agents", async (orig) => (await import("./pipeline-fakes.ts")).mockAgents(await orig()));
vi.mock("@ys/video/render", async () => (await import("./pipeline-fakes.ts")).renderModule());
vi.mock("../src/media.ts", async (orig) => {
  const f = await import("./pipeline-fakes.ts");
  return {
    ...(await orig<object>()),
    probeDurationMs: (...a: any[]) => f.media.probe(...a),
    normalizeClip: (...a: any[]) => f.media.normalize(...a),
    detectSilences: (...a: any[]) => f.media.silences(...a),
  };
});

/**
 * Hazır sesler (adım 3): bir videoda üretilmiş her tam ses sürümlerden okunur; ona geçmek TTS ve ajan çağırmadan,
 * eldeki çizimlerle taslağı yeniden kurar. Bütün çağrılar sahtedir.
 */

const BEFORE = { style: "x", story: "x", script: "x", cast: "x", concept: "x" };
const shot = (description: string, startWord: number) => ({ startWord, characterIds: [], locationId: "", kind: "still_motion", description, imagePrompt: description, motionPrompt: "push", camera: "push_in", ambience: "none" });

beforeEach(() => {
  resetFakes();
  onAgent("director", () => ({ scenes: SCRIPT.scenes.map((s) => ({ sceneId: s.id, shots: [shot("first", 0), shot("second", 3)] })) }));
});

const repoOf = (h: Harness) => new EpisodeRepo(h.store);
const deps = (h: Harness) => ({ store: h.store });
const produce = (h: Harness, id: string) => h.pipeline.run(id, { until: "timeline" });

/** İlk taslak (A: otomatik ses) pipeline'ın kurduğu gibi. */
async function draftA(h: Harness) {
  const id = await h.seed(makeState({}, { script: structuredClone(SCRIPT), style: STYLE, approvals: { script: "t", concept: "t" }, done: { ...BEFORE } }));
  await produce(h, id);
  return { id, a: await h.load(id) };
}

/** Sesi B'ye çevirip üretimi sürdürür: B'nin sahne sesleri daha uzundur. */
async function revoice(h: Harness, id: string, voiceId: string, durationMs = 3000) {
  media.probe.mockImplementation(async () => durationMs);
  await repoOf(h).update(id, (s) => { setVoice(s, { providerId: "tts:fake", voiceId }); });
  await produce(h, id);
  return h.load(id);
}

const spent = (h: Harness) => [h.gateway.generate.mock.calls.length, agentCalls.length];

async function voicesOf(h: Harness, id: string) {
  return readyVoices(h.store, await h.load(id));
}

const versionOf = async (h: Harness, id: string, voiceId: string | undefined) => (await voicesOf(h, id)).find((v) => v.voiceId === voiceId)!.version;

const stateText = (h: Harness, id: string) => h.store.text(`episodes/${id}/state.json`);

describe("hazır sesler", () => {
  it("üretilen her tam ses listelenir; güncel olan işaretlidir", async () => {
    const h = harness();
    const { id } = await draftA(h);
    expect(await voicesOf(h, id)).toMatchObject([{ version: 1, providerId: "tts:fake", current: true }]);
    await revoice(h, id, "bob");
    expect(await voicesOf(h, id)).toMatchObject([
      { version: 2, providerId: "tts:fake", voiceId: "bob", current: true },
      { version: 1, providerId: "tts:fake", current: false },
    ]);
    expect((await voicesOf(h, id)).every((v) => !v.stale)).toBe(true);
  });

  it("hazır sese geçiş TTS ve ajan çağırmaz; A→B→A ilk taslağı aynen getirir", async () => {
    const h = harness();
    const { id, a } = await draftA(h);
    const b = await revoice(h, id, "bob");
    expect(b.timeline).not.toEqual(a.timeline);
    await repoOf(h).update(id, (s) => { approve(s, "preview"); });
    const before = spent(h);

    const back = await useVoice(deps(h), id, 1);
    expect(spent(h)).toEqual(before);
    expect(back.timeline).toEqual(a.timeline);
    expect(back.shots).toEqual(a.shots);
    expect(back.voice).toEqual(a.voice);
    expect(back.input.voiceChoice).toBeUndefined();
    // Render onayla başlar: yeni taslak onay bekler.
    expect([back.approvals?.preview, back.waitingFor, back.done.render]).toEqual([undefined, "preview", undefined]);
    expect(back.done.timeline).not.toBe(b.done.timeline);
    expect(back.keyframes).toEqual(b.keyframes);
    // Geçiş yeni sürüm yazar, önceki hâl kalır.
    expect((await readVersions(h.store, id))!.versions.map((e) => e.n)).toEqual([1, 2, 3]);
    expect((await h.load(id)).timeline).toEqual(a.timeline);

    const again = await useVoice(deps(h), id, await versionOf(h, id, "bob"));
    expect(again.timeline).toEqual(b.timeline);
    expect(again.input.voiceChoice).toEqual({ providerId: "tts:fake", voiceId: "bob" });
    expect(spent(h)).toEqual(before);
  });

  it("güncel sese, olmayan ya da sessiz sürüme geçilmez", async () => {
    const h = harness();
    const { id } = await draftA(h);
    await expect(useVoice(deps(h), id, 1)).rejects.toThrow("zaten");
    await expect(useVoice(deps(h), id, 9)).rejects.toThrow("sürüm yok");
    await expect(useVoice(deps(h), "yok", 1)).rejects.toThrow("bulunamadı");
  });

  it.each([
    ["metin değiştiyse", "text", (s: EpisodeState) => { s.script!.scenes[0]!.narration = "Bambaşka bir cümle burada."; }],
    ["okunuş değiştiyse", "pronunciation", (s: EpisodeState) => { s.pronunciations = { iki: "ikki" }; }],
    ["plan yeni sese yerleşmiyorsa", "plan", (s: EpisodeState) => { s.shots!.pop(); }],
  ])("%s ses eskidi sayılır ve geçilmez", async (_name, reason, change) => {
    const h = harness();
    const { id } = await draftA(h);
    await revoice(h, id, "bob");
    await repoOf(h).update(id, change);
    expect((await voicesOf(h, id)).find((v) => !v.voiceId)).toMatchObject({ stale: reason });
    const text = stateText(h, id);
    await expect(useVoice(deps(h), id, 1)).rejects.toThrow("eskidi");
    expect(stateText(h, id)).toBe(text);
  });

  it("geçiş yarıda düşerse eski hâl kalır", async () => {
    for (const broken of [(key: string) => key.startsWith("assets/music/"), (key: string) => key.endsWith("/state.json")]) {
      const h = harness();
      const { id } = await draftA(h);
      await revoice(h, id, "bob");
      const text = stateText(h, id);
      h.store.failPut = broken;
      await expect(useVoice(deps(h), id, 1)).rejects.toThrow("yazılamadı");
      h.store.failPut = undefined;
      expect(stateText(h, id)).toBe(text);
      // Yeniden deneyince olur.
      expect((await useVoice(deps(h), id, 1)).input.voiceChoice).toBeUndefined();
    }
  });

  it("çalışan iş varken reddedilir", async () => {
    const h = harness();
    const { id } = await draftA(h);
    await revoice(h, id, "bob");
    const release = await acquireLock(h.store, id);
    const text = stateText(h, id);
    await expect(useVoice(deps(h), id, 1)).rejects.toThrow("çalışıyor");
    await expect(restoreVersion(deps(h), id, 1)).rejects.toThrow("çalışıyor");
    await expect(setVersionPinned(deps(h), id, 1, true)).rejects.toThrow("çalışıyor");
    expect(stateText(h, id)).toBe(text);
    await release();
  });

  it("eksik ses dosyasıyla geçilmez", async () => {
    const h = harness();
    const { id, a } = await draftA(h);
    await revoice(h, id, "bob");
    h.store.map.delete(a.voice!.s1!.key);
    const text = stateText(h, id);
    await expect(useVoice(deps(h), id, 1)).rejects.toThrow("dosya");
    expect(stateText(h, id)).toBe(text);
  });

  it("budama her sesin son sürümünü ve dosyalarını tutar", async () => {
    const h = harness();
    const { id, a } = await draftA(h);
    await revoice(h, id, "bob");
    for (let i = 0; i < VERSIONS.auto + 3; i++) {
      await repoOf(h).update(id, (s) => { s.input.captions = i % 2 === 0 ? false : true; s.timeline!.captions = s.timeline!.captions.slice(0, -1); });
    }
    const index = (await readVersions(h.store, id))!;
    expect(index.versions.map((e) => e.n)).toContain(1);
    expect(index.versions).toHaveLength(VERSIONS.auto + 1);
    for (const track of a.timeline!.audio) expect(h.store.map.has(track.assetUrl)).toBe(true);
    const back = await useVoice(deps(h), id, 1);
    expect(back.voice).toEqual(a.voice);
  });

  it("eski kayıtta sesi yazılmamış sürümler budamada anlık görüntüden tanınır", async () => {
    const h = harness();
    const { id } = await draftA(h);
    await revoice(h, id, "bob");
    await revoice(h, id, "cem");
    const index = h.store.json(versionIndexKey(id));
    for (const entry of index.versions) delete entry.voice;
    h.store.putJsonSync(versionIndexKey(id), index);
    // Sesi olmayan (sessiz) anlık görüntü hazır ses sayılmaz.
    const silent = versionKey(id, index.versions[1].file);
    h.store.putJsonSync(silent, { ...h.store.json<Record<string, unknown>>(silent), voice: undefined });
    for (let i = 0; i < VERSIONS.auto + 2; i++) {
      await repoOf(h).update(id, (s) => { s.timeline!.captions = s.timeline!.captions.slice(0, -1); });
    }
    const numbers = (await readVersions(h.store, id))!.versions.map((e) => e.n);
    expect(numbers).toContain(1);
    expect(numbers).not.toContain(2);
    // Anlık görüntü okunamıyorsa hiçbir şey budanmaz.
    const all = (await readVersions(h.store, id))!;
    const broken = all.versions[1]!;
    delete broken.voice;
    h.store.putJsonSync(versionIndexKey(id), all);
    h.store.putText(versionKey(id, broken.file), "{");
    await pruneVersions(h.store, await h.load(id));
    expect((await readVersions(h.store, id))!.versions).toEqual(all.versions);
  });
});

describe("bitmiş videoda ses", () => {
  /** Üretilen videoyu gerçek dosya olarak yazar (dönüş onu arar). */
  async function rendered(h: Harness, id: string, exportId: string) {
    const path = `${h.workDir}/${id}/renders/${exportId}/${id}.mp4`;
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, "mp4");
    await repoOf(h).update(id, (s) => {
      approve(s, "preview");
      s.render = { path, at: "2026-12-25T10:00:00Z", exportId };
      s.done.render = "x";
      s.done.package = "x";
    });
    return path;
  }

  it("aynı videoda değişir; eski MP4 kalır ve o sese dönünce videosuyla gelir", async () => {
    const h = harness();
    const { id } = await draftA(h);
    const path = await rendered(h, id, "bir");
    const b = await revoice(h, id, "bob");
    expect([b.done.render, b.approvals?.preview, b.keptDraft?.rendered]).toEqual([undefined, undefined, true]);
    expect((await readVersions(h.store, id))!.renders).toMatchObject([{ kind: "main", path, exportId: "bir" }]);

    const back = await useVoice(deps(h), id, 1);
    expect(back.render!.path).toBe(path);
    expect([back.done.render, back.done.package, back.keptDraft, back.waitingFor]).toEqual(["x", "x", undefined, undefined]);
  });

  it("videosu silinmişse ses yine gelir, video yeniden alınır", async () => {
    const h = harness();
    const { id } = await draftA(h);
    const path = await rendered(h, id, "bir");
    await revoice(h, id, "bob");
    const { rm } = await import("node:fs/promises");
    await rm(path);
    const back = await useVoice(deps(h), id, 1);
    expect([back.done.render, back.done.package, back.waitingFor]).toEqual([undefined, undefined, "preview"]);
  });
});

describe("sürüme dönmek", () => {
  it("sürümün tamamını getirir ve yeni sürüm yazar; harcama onayı ve günlük bugünkü kalır, düşen onay dönmez", async () => {
    const h = harness();
    const { id, a } = await draftA(h);
    await repoOf(h).update(id, (s) => { approve(s, "preview"); });
    // Anlatım ancak onay geri alınınca (taslak geçersizken) değişir.
    await repoOf(h).update(id, (s) => { revokeApproval(s, "script"); delete s.timeline; });
    await repoOf(h).update(id, (s) => { editNarration(s, "s1", "Bambaşka bir cümle burada."); approve(s, "script"); approve(s, "concept"); Object.assign(s.done, BEFORE); });
    await revoice(h, id, "bob");
    await repoOf(h).update(id, (s) => { s.costApproval = { usd: 7 } as never; });

    const back = await restoreVersion(deps(h), id, 1);
    expect([back.script, back.voice, back.timeline]).toEqual([a.script, a.voice, a.timeline]);
    expect(back.costApproval).toEqual({ usd: 7 });
    expect([back.approvals?.preview, back.waitingFor]).toEqual([undefined, "preview"]);
    expect((await readVersions(h.store, id))!.versions.map((e) => e.n)).toEqual([1, 2, 3]);
    await expect(restoreVersion(deps(h), id, 3)).rejects.toThrow("zaten güncel");
    await expect(restoreVersion(deps(h), id, 9)).rejects.toThrow("sürüm yok");
  });

  it("dosyası eksikse ya da kaydı okunamıyorsa hiçbir şeyi değiştirmez", async () => {
    const h = harness();
    const { id, a } = await draftA(h);
    await revoice(h, id, "bob");
    const text = stateText(h, id);
    h.store.map.delete(a.voice!.s2!.key);
    await expect(restoreVersion(deps(h), id, 1)).rejects.toThrow("dosyası eksik");
    expect(stateText(h, id)).toBe(text);
    const index = (await readVersions(h.store, id))!;
    h.store.putText(versionKey(id, index.versions[0]!.file), "{");
    await expect(restoreVersion(deps(h), id, 1)).rejects.toThrow("okunamıyor");
    // Okunamayan sürüm hazır ses de değildir.
    expect((await voicesOf(h, id)).map((v) => v.version)).toEqual([2]);
    expect(stateText(h, id)).toBe(text);
  });

  it("depo sürüm etiketi veriyorsa dosya varlığını onunla sorar", async () => {
    const h = harness();
    const { id, a } = await draftA(h);
    await revoice(h, id, "bob");
    const asked: string[] = [];
    const store = Object.assign(h.store, { version: async (key: string) => { asked.push(key); return h.store.map.has(key) ? "v" : null; } });
    await restoreVersion({ store }, id, 1);
    expect(asked).toContain(a.voice!.s1!.key);
  });

  it("videolu sürüme videosuyla döner; MP4 ya da Short yoksa onay yeniden istenir", async () => {
    const h = harness();
    const { id } = await draftA(h);
    const path = `${h.workDir}/${id}/renders/bir/${id}.mp4`;
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, "mp4");
    await repoOf(h).update(id, (s) => {
      approve(s, "preview");
      s.render = { path, at: "2026-12-25T10:00:00Z", exportId: "bir" };
      s.short = { path: `${path}.short.mp4`, at: "2026-12-25T10:00:00Z", exportId: "kisa" } as never;
      Object.assign(s.done, { render: "x", short: "x" });
    });
    await revoice(h, id, "bob");
    expect((await readVersions(h.store, id))!.renders.map((r) => r.kind)).toEqual(["main", "short"]);

    let back = await restoreVersion(deps(h), id, 1);
    expect([back.done.render, back.done.short, back.short, back.waitingFor]).toEqual(["x", undefined, undefined, undefined]);
    await revoice(h, id, "cem");
    const { rm } = await import("node:fs/promises");
    await rm(path);
    back = await restoreVersion(deps(h), id, 1);
    expect([back.done.render, back.waitingFor]).toEqual([undefined, "preview"]);
  });
});

describe("sabitleme ve okuma", () => {
  it("en çok üç sürüm sabitlenir; sabitleme kalkabilir", async () => {
    const h = harness();
    const { id } = await draftA(h);
    for (const voice of ["bob", "cem", "eda"]) await revoice(h, id, voice);
    for (const n of [1, 2, 3]) await setVersionPinned(deps(h), id, n, true);
    await setVersionPinned(deps(h), id, 1, true);
    await expect(setVersionPinned(deps(h), id, 4, true)).rejects.toThrow("En çok 3");
    await setVersionPinned(deps(h), id, 2, false);
    await setVersionPinned(deps(h), id, 2, false);
    await setVersionPinned(deps(h), id, 4, true);
    await expect(setVersionPinned(deps(h), id, 9, true)).rejects.toThrow("sürüm yok");
    const view = await listVersions(h.store, await h.load(id));
    expect(view.versions.map((v) => [v.n, v.pinned, v.current])).toEqual([[4, true, true], [3, true, false], [2, false, false], [1, true, false]]);
    expect(view.versions[0]!.voice).toEqual({ providerId: "tts:fake", voiceId: "eda" });
    expect(view.voices).toHaveLength(4);
    expect(view.renders).toEqual([]);
  });

  it("değişiklik sürerken güncel sürüm yoktur; bozuk dizin boş okunur; sessiz videoda hazır ses olmaz", async () => {
    const h = harness();
    const { id } = await draftA(h);
    await repoOf(h).update(id, (s) => { delete s.done.timeline; });
    const view = await listVersions(h.store, await h.load(id));
    expect(view.versions.map((v) => [v.n, v.current])).toEqual([[1, false]]);
    expect(view.voices).toMatchObject([{ version: 1, current: false }]);
    const silent = { ...(await h.load(id)), input: { ...(await h.load(id)).input, youtube: {} } } as never;
    expect(await readyVoices(h.store, silent)).toEqual([]);
    h.store.putText(versionIndexKey(id), "{");
    expect(await listVersions(h.store, await h.load(id))).toEqual({ versions: [], voices: [], renders: [] });
    expect(await readyVoices(h.store, await h.load(id))).toEqual([]);
  });

  it("eylemler tek yerden yürür; sürüm numarası denetlenir", async () => {
    const h = harness();
    const { id, a } = await draftA(h);
    await revoice(h, id, "bob");
    const startJob = vi.fn();
    const run = (action: object) =>
      dispatchEpisodeAction({ store: h.store, repo: repoOf(h), isBusy: async () => false, startJob, cancelJob: vi.fn() }, id, action as never);
    // Stüdyo taslağı kendi sürecinde kuramaz (çizim kodu): geçiş denetlenir ve CLI işi olarak başlar.
    const before = stateText(h, id);
    await run({ type: "use-voice", version: 1 });
    expect(startJob).toHaveBeenCalledExactlyOnceWith(id, "job.useVoice", ["episode", "use-voice", id, "1"]);
    expect(stateText(h, id)).toBe(before);
    // Geçilemeyecek sürümde iş hiç başlamaz; neden hemen söylenir.
    await expect(run({ type: "use-voice", version: 2 })).rejects.toThrow("zaten");
    expect(startJob).toHaveBeenCalledTimes(1);
    await useVoice(deps(h), id, 1);
    expect((await h.load(id)).voice).toEqual(a.voice);
    await run({ type: "pin-version", version: "2" });
    expect((await readVersions(h.store, id))!.versions[1]!.pinned).toBe(true);
    await run({ type: "unpin-version", version: 2 });
    expect((await readVersions(h.store, id))!.versions[1]!.pinned).toBeUndefined();
    await run({ type: "restore-version", version: 2 });
    expect((await h.load(id)).input.voiceChoice).toEqual({ providerId: "tts:fake", voiceId: "bob" });
    for (const version of [undefined, 0, 1.5, "a"]) await expect(run({ type: "use-voice", version })).rejects.toThrow("sürüm yok");
  });
});

describe("kurgu ve filmde hazır ses", () => {
  /** Zamanları kurgudan gelen video: taslak anlık görüntüden alınır. */
  async function footageLike(h: Harness) {
    const state = makeState({ footage: { sources: [] } as never }, {
      script: structuredClone(SCRIPT), style: STYLE, approvals: { script: "t" }, footagePlan: { beats: [] } as never,
      voice: { s1: voiceOf("s1"), s2: voiceOf("s2") }, voiceProviderId: "tts:fake",
      shots: [], timeline: { marker: "a", visuals: [], audio: [], captions: [] } as never, done: { ...BEFORE, voice: "x", shots: "x", timeline: "a" },
    });
    for (const scene of ["s1", "s2"]) h.store.putText(`assets/voice/${scene}.mp3`, "mp3");
    const id = await h.seed(state);
    await repoOf(h).update(id, (s) => {
      s.voice = { s1: voiceOf("s1", 3000), s2: voiceOf("s2", 3000) };
      s.voiceSalt = "b";
      s.timeline = { marker: "b", visuals: [], audio: [], captions: [] } as never;
      s.done.timeline = "b";
    });
    return id;
  }

  it("yazı tipi seçimi ses değişiminde kalır", async () => {
    const h = harness();
    const id = await footageLike(h);
    const fonts = { reason: { heading: "h", body: "b" }, captionLook: "bold" as const };
    await repoOf(h).update(id, (s) => { s.fonts = fonts; });
    expect((await useVoice(deps(h), id, 1)).timeline!.fonts).toEqual(fonts);
  });

  it("aynı kurguda o sesin taslağı aynen döner; kurgu değiştiyse eskidi sayılır", async () => {
    const h = harness();
    const id = await footageLike(h);
    const back = await useVoice(deps(h), id, 1);
    expect([(back.timeline as never as { marker: string }).marker, back.voiceSalt, back.waitingFor]).toEqual(["a", undefined, "preview"]);
    expect(spent(h)).toEqual([0, 0]);
    await repoOf(h).update(id, (s) => { s.footagePlan = { beats: [1] } as never; });
    expect((await voicesOf(h, id)).find((v) => !v.current)).toMatchObject({ stale: "plan" });
  });
});

describe("çizgi videoda hazır ses", () => {
  /** Eldeki çizimlerle: karakter, oda ve ters açı; bir çekimde Manim tahtası. */
  async function vectorDraft(h: Harness) {
    const shotPlan = { scenes: SCRIPT.scenes.map((s) => ({ sceneId: s.id, shots: [shot("first", 0), shot("second", 2)] })) } as never;
    const voice = { s1: voiceOf("s1"), s2: voiceOf("s2") };
    for (const v of Object.values(voice)) h.store.putText(v.key, "mp3");
    const shots = resolveShotTimes(shotPlan, ["s1", "s2"], voice).map((s, i) => ({
      ...s,
      kind: "motion_graphic" as const,
      vector: vshot({ background: "l1", layers: [{ asset: "c1", x: 900, depth: 0.3 }], ...(i === 0 ? { math: { steps: ["a^2"] } } : {}) }),
    }));
    for (const [key, svg] of [["library/c.svg", CHARACTER_SVG], ["library/r.svg", ROOM_SVG], ["library/r.reverse.svg", ROOM_SVG]] as const) h.store.putText(key, svg);
    const id = await h.seed(makeState({ motionMode: "vector" }, {
      script: structuredClone(SCRIPT), style: STYLE, cast: CAST, shotPlan, shots, voice, voiceProviderId: "tts:fake",
      keyframes: Object.fromEntries(shots.map((s) => [s.id, { key: `assets/kf/${s.id}.png`, mimeType: "image/png" }])),
      concept: { candidates: {}, selected: { c1: { key: "library/c.svg", mimeType: "image/svg+xml" }, l1: { key: "library/r.svg", mimeType: "image/svg+xml" } } },
      backgroundViews: { l1: { key: "library/r.reverse.svg", ok: true } },
      approvals: { script: "t", concept: "t" }, done: { ...BEFORE, voice: "x", shots: "x", keyframes: "x", clips: "x" },
    }));
    await h.pipeline.run(id, { only: "timeline" });
    return { id, a: await h.load(id) };
  }

  it("ters açı, gömülü çizimler, tahta, efekt ve müzik yerelde yeniden kurulur; A aynen gelir", async () => {
    vi.stubEnv("YS_MANIM", "/yok/manim");
    const h = harness();
    const { id, a } = await vectorDraft(h);
    await revoice(h, id, "bob");
    const before = spent(h);
    const back = await useVoice(deps(h), id, 1);
    expect(back.timeline).toEqual(a.timeline);
    expect(Object.keys(back.timeline!.vectorAssets)).toContain("l1~rev");
    expect(spent(h)).toEqual(before);
    vi.unstubAllEnvs();
  });

  it("gömülecek çizim yoksa hiçbir şey değişmez", async () => {
    const h = harness();
    const { id } = await vectorDraft(h);
    await revoice(h, id, "bob");
    h.store.map.delete("library/c.svg");
    const text = stateText(h, id);
    await expect(useVoice(deps(h), id, 1)).rejects.toThrow("library/c.svg");
    expect(stateText(h, id)).toBe(text);
  });
});

describe("kenar durumlar", () => {
  it("sessiz sahne atlanır; senaryosu kalkmış bölümde de okunur; eski dizinde sesi anlık görüntüden tanır", async () => {
    const h = harness();
    const { id } = await draftA(h);
    await repoOf(h).update(id, (s) => { s.timeline!.captions = []; });
    await revoice(h, id, "bob");
    const index = h.store.json(versionIndexKey(id));
    for (const entry of index.versions) delete entry.voice;
    h.store.putJsonSync(versionIndexKey(id), index);
    expect((await voicesOf(h, id)).map((v) => [v.version, v.current])).toEqual([[3, true], [2, false]]);
    expect((await listVersions(h.store, await h.load(id))).versions.map((v) => v.voice)).toEqual([{ providerId: "tts:fake", voiceId: "bob" }, undefined, undefined]);
    // Eskiyen sesin daha eski sürümü de eskiyse en yenisi gösterilir.
    await repoOf(h).update(id, (s) => { s.script!.scenes[0]!.narration = "Başka."; });
    expect((await voicesOf(h, id)).filter((v) => !v.current)).toMatchObject([{ version: 2, stale: "text" }]);
    await repoOf(h).update(id, (s) => { s.script!.scenes[0]!.narration = " "; });
    expect((await voicesOf(h, id)).filter((v) => !v.current)).toMatchObject([{ version: 2 }]);
    await repoOf(h).update(id, (s) => { delete s.script; delete s.shots; });
    expect((await voicesOf(h, id)).filter((v) => !v.current)).toMatchObject([{ stale: "plan" }]);
  });

  it("yazılmamış sürüm okunamaz; sessiz videoda, sesi olmayan sürümde ve çizimler hazır değilken geçilmez", async () => {
    const h = harness();
    const { id } = await draftA(h);
    await revoice(h, id, "bob");
    await repoOf(h).update(id, (s) => { delete s.done.keyframes; });
    await expect(useVoice(deps(h), id, 1)).rejects.toThrow("Çizimler");
    await repoOf(h).update(id, (s) => { s.done.keyframes = "x"; s.input.youtube = {} as never; });
    await expect(useVoice(deps(h), id, 1)).rejects.toThrow("seslendirme yok");
    await repoOf(h).update(id, (s) => { delete s.input.youtube; });
    const index = h.store.json(versionIndexKey(id));
    const file = versionKey(id, index.versions[0].file);
    const snapshot = h.store.json(file);
    delete snapshot.voice;
    h.store.putJsonSync(file, snapshot);
    await expect(useVoice(deps(h), id, 1)).rejects.toThrow("hazır ses yok");
    expect(await voicesOf(h, id)).toHaveLength(1);
    delete index.versions[0].saved;
    h.store.putJsonSync(versionIndexKey(id), index);
    await expect(restoreVersion(deps(h), id, 1)).rejects.toThrow("okunamıyor");
  });

  it("servisi bilinmeyen ses adıyla anılır; Short dosyası yoksa video onsuz döner", async () => {
    const h = harness();
    const { id } = await draftA(h);
    await repoOf(h).update(id, (s) => { delete s.voiceProviderId; s.input.voiceId = "eski"; });
    const path = `${h.workDir}/${id}/renders/bir/${id}.mp4`;
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, "mp4");
    await repoOf(h).update(id, (s) => {
      s.render = { path, at: "2026-12-25T10:00:00Z", exportId: "bir" };
      s.short = { path: `${path}.yok.mp4`, at: "2026-12-25T10:00:00Z", exportId: "kisa" } as never;
      Object.assign(s.done, { render: "x", short: "x" });
    });
    await revoice(h, id, "bob");
    expect((await voicesOf(h, id)).find((v) => !v.current)).toEqual({ version: 1, at: expect.any(String), voiceId: "eski", current: false });
    const back = await useVoice(deps(h), id, 1);
    expect([back.done.render, back.done.short, back.short]).toEqual(["x", undefined, undefined]);
    // Videosu işaretli ama kaydı olmayan eski durum listeye yazılmaz.
    await repoOf(h).update(id, (s) => { delete s.render; delete s.short; s.done.render = "x"; });
    await repoOf(h).update(id, (s) => { delete s.done.render; });
    expect((await readVersions(h.store, id))!.renders).toHaveLength(2);
  });

  it("eski 'ses adı' seçimi ve Short'u olan sürüm geri gelir", async () => {
    const h = harness();
    const { id } = await draftA(h);
    await repoOf(h).update(id, (s) => { s.input.voiceId = "eski"; });
    const path = `${h.workDir}/${id}/renders/bir/${id}.mp4`;
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, "mp4");
    await writeFile(`${path}.short.mp4`, "mp4");
    await repoOf(h).update(id, (s) => {
      s.render = { path, at: "2026-12-25T10:00:00Z", exportId: "bir" };
      s.short = { path: `${path}.short.mp4`, at: "2026-12-25T10:00:00Z", exportId: "kisa" } as never;
      Object.assign(s.done, { render: "x", short: "x" });
    });
    await revoice(h, id, "bob");
    const back = await useVoice(deps(h), id, 1);
    expect(back.input.voiceId).toBe("eski");
    expect([back.done.render, back.done.short, back.short?.path]).toEqual(["x", "x", `${path}.short.mp4`]);
  });
});
