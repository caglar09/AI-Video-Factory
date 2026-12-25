import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FsAssetStore } from "@ys/storage";
import {
  approve,
  deleteEpisode,
  editNarration,
  EpisodeRepo,
  changeVoice,
  gateBefore,
  redrawShots,
  replanShots,
  acceptWeak,
  revoiceScene,
  setArchiveShot,
  setShotMotion,
  narrationKey,
  isApproved,
  missingSelections,
  revokeApproval,
  selectCandidate,
  setCaptions,
  setFonts,
  setMusic,
  setSfx,
  setWorld,
  type EpisodeInput,
  type EpisodeState,
} from "../src/light.ts";

const input: EpisodeInput = {
  topic: "t",
  lang: "tr",
  targetSec: 180,
  tier: "standard",
  aiClipRatio: 0.1,
  budgetUsd: 10,
  width: 1920,
  height: 1080,
  fps: 30,
};

const baseState = (): EpisodeState => ({
  id: "ep",
  createdAt: "2026-10-29T00:00:00Z",
  input: { ...input },
  done: { style: "x", story: "x", script: "x", cast: "x", concept: "x" },
  agentCostUsd: 0,
  script: { scenes: [{ id: "s1", beatId: "b1", narration: "eski", visualIntent: "", emotion: "", location: "" }] },
  cast: {
    characters: [{ id: "c1", name: "Murad", kind: "person", role: "", visualDescription: "", scenes: ["s1"] }],
    locations: [{ id: "l1", name: "Sokak", visualDescription: "", scenes: ["s1"] }],
  },
  concept: {
    candidates: {
      c1: [
        { key: "a", mimeType: "image/png" },
        { key: "b", mimeType: "image/png" },
      ],
      l1: [{ key: "c", mimeType: "image/png" }],
    },
    selected: {},
    previews: [{ key: "p", mimeType: "image/png", caption: "" }],
  },
});

describe("onay kapıları", () => {
  it("cast senaryo onayını, voice konsept onayını bekler", () => {
    expect(gateBefore("cast")).toBe("script");
    expect(gateBefore("voice")).toBe("concept");
    expect(gateBefore("keyframes")).toBeUndefined();
  });

  it("autoApprove tüm kapıları geçer (CLI)", () => {
    const s = baseState();
    expect(isApproved(s, "script")).toBe(false);
    s.input.autoApprove = true;
    expect(isApproved(s, "concept")).toBe(true);
  });

  it("konsept, her karakter ve mekân için seçim yapılmadan onaylanamaz", () => {
    const s = baseState();
    expect(() => approve(s, "concept")).toThrow(/c1, l1/);
    selectCandidate(s, "c1", 1);
    expect(missingSelections(s)).toEqual(["l1"]);
    selectCandidate(s, "l1", 0);
    s.waitingFor = "concept";
    approve(s, "concept");
    expect(s.approvals?.concept).toBeDefined();
    expect(s.waitingFor).toBeUndefined();
  });

  it("seçim değişince eski deneme kareleri silinir", () => {
    const s = baseState();
    selectCandidate(s, "c1", 1);
    expect(s.concept?.selected.c1?.key).toBe("b");
    expect(s.concept?.previews).toBeUndefined();
    expect(() => selectCandidate(s, "c1", 5)).toThrow();
  });

  it("onaylanmış senaryo düzenlenemez; onay geri alınınca sonraki aşamalar yeniden çalışır", () => {
    const s = baseState();
    editNarration(s, "s1", "  yeni metin ");
    expect(s.script?.scenes[0]?.narration).toBe("yeni metin");
    approve(s, "script");
    expect(() => editNarration(s, "s1", "x")).toThrow(/onay/);
    revokeApproval(s, "script");
    expect(s.done).toEqual({ style: "x", story: "x", script: "x" });
  });
});

describe("içerik değişince onaylar", () => {
  const all = { script: "t", concept: "t", preview: "t" };

  it("onay geri alınınca sonraki kapıların onayı da düşer", () => {
    const s = { ...baseState(), approvals: { ...all }, waitingFor: "preview" as const };
    revokeApproval(s, "script");
    expect(s.approvals).toEqual({});
    expect(s.waitingFor).toBeUndefined();
    const concept = { ...baseState(), approvals: { ...all } };
    revokeApproval(concept, "concept");
    expect(concept.approvals).toEqual({ script: "t" });
  });

  it("ses değişince önizleme yeniden sorulur, senaryo ve kadro onayı kalır", () => {
    const s = { ...baseState(), approvals: { ...all } };
    changeVoice(s, "yeni");
    expect(s.approvals).toEqual({ script: "t", concept: "t" });
  });
});

describe("changeVoice", () => {
  it("sesi ve zamanlamaya bağlı tüm aşamaları sıfırlar; render sonrası izin vermez", () => {
    const s = baseState();
    s.done = { ...s.done, voice: "x", shots: "x", keyframes: "x" };
    s.voice = { s1: { key: "v", mimeType: "audio/mpeg", durationMs: 1000, words: [], estimatedTiming: false } };
    s.voiceProviderId = "elevenlabs:tts";
    s.lastError = { stage: "voice", message: "kota", at: "" };
    changeVoice(s, "");
    expect(s.input.voiceId).toBeUndefined();
    expect(s.voice).toBeUndefined();
    expect(s.voiceProviderId).toBeUndefined();
    expect(s.lastError).toBeUndefined();
    expect(Object.keys(s.done)).toEqual(["style", "story", "script", "cast", "concept"]);
    s.done.render = "x";
    expect(() => changeVoice(s, "v2")).toThrow(/render/);
  });
});
describe("redrawShots", () => {
  it("footage çekimleri yeniden çizilmez", () => {
    const s = baseState();
    s.input.footage = { sources: [], narration: true, transcribe: true, texts: [] };
    expect(() => redrawShots(s, ["a"])).toThrow("Footage bölümünde çekim yeniden çizilmez");
  });

  it("kareyi ve klibi siler, seed sayacını artırır, kareden sonrasını geçersiz kılar", () => {
    const s = baseState();
    const shot = { id: "a", sceneId: "s1", kind: "still_motion" as const, startMs: 0, endMs: 1000, description: "", imagePrompt: "", motionPrompt: "", camera: "static" as const };
    s.shots = [shot, { ...shot, id: "b" }];
    s.keyframes = { a: { key: "a.png", mimeType: "image/png" }, b: { key: "b.png", mimeType: "image/png" } };
    s.qa = { a: { score: 4, issues: [], attempts: 2, passed: false } };
    s.done = { ...s.done, shots: "x", keyframes: "x", timeline: "x", render: "x" };

    redrawShots(s, ["a", "yok"]);
    redrawShots(s, ["a"]);
    expect(s.redraws).toEqual({ a: 2 });
    expect(Object.keys(s.keyframes)).toEqual(["b"]);
    expect(s.qa).toEqual({});
    expect(s.done).toMatchObject({ shots: "x" });
    expect(s.done.keyframes).toBeUndefined();
    expect(s.done.render).toBeUndefined();
    expect(() => redrawShots(s, ["yok"])).toThrow(/çekim yok/);
  });
});

describe("önizleme onayı (render öncesi kapı)", () => {
  const shot = (id: string, sceneId: string) => ({ id, sceneId, kind: "still_motion" as const, startMs: 0, endMs: 1000, description: "", imagePrompt: "", motionPrompt: "", camera: "static" as const });

  it("onay kaydedilir; yeniden çizim ve notla yeniden oluşturma onayı geri alır (yeni çekimler yine görülür)", () => {
    const s = baseState();
    s.input.motionMode = "vector";
    s.shots = [shot("a", "s1")];
    s.waitingFor = "preview";
    approve(s, "preview");
    expect(s.approvals?.preview).toBeDefined();
    expect(s.waitingFor).toBeUndefined();
    replanShots(s, ["a"], "not");
    expect(s.approvals?.preview).toBeUndefined();
    approve(s, "preview");
    redrawShots(s, ["a"]);
    expect(s.approvals?.preview).toBeUndefined();
    // Onay kaydı hiç yoksa da sorun çıkmaz.
    delete s.approvals;
    redrawShots(s, ["a"]);
    expect(s.approvals).toBeUndefined();
  });

  it("yalnız render ayarı değişince (altyazı, efekt, müzik) render edilmiş görüntü kabul sayılır; görüntü değiştiyse sayılmaz", () => {
    const rendered = (): EpisodeState => ({ ...baseState(), render: { path: "v.mp4", at: "t" }, done: { ...baseState().done, keyframes: "t", timeline: "t", render: "t" } });
    const a = rendered();
    setCaptions(a, false);
    expect(a.approvals?.preview).toBeDefined();
    const b = rendered();
    setSfx(b, false);
    expect(b.approvals?.preview).toBeDefined();
    const c = rendered();
    c.approvals = { script: "t", preview: "eski" };
    setMusic(c, false);
    expect(c.approvals.preview).toBe("eski");
    // Görüntü yeniden açılmış (kare aşaması bitmemiş) ya da hiç render yok: yapımcı yine görür.
    const d = rendered();
    delete d.done.keyframes;
    setCaptions(d, false);
    expect(d.approvals?.preview).toBeUndefined();
    const e = baseState();
    setCaptions(e, false);
    expect(e.approvals?.preview).toBeUndefined();
  });
});

describe("setFonts", () => {
  const fonts = { reason: { heading: "h", body: "b" }, captionLook: "bold" as const };

  it("seçimi ve yüzleri yazar; ses ve zaman damgaları durur, renderlı videoda yalnız render ve Short açılır", () => {
    const timeline = { fps: 30 } as unknown as NonNullable<EpisodeState["timeline"]>;
    const s: EpisodeState = { ...baseState(), timeline, render: { path: "v.mp4", at: "t" }, done: { ...baseState().done, voice: "t", keyframes: "t", timeline: "t", render: "t", short: "t" } };
    setFonts(s, { captionLook: "bold" }, fonts);
    expect(s.input.fontChoice).toEqual({ captionLook: "bold" });
    expect(s.fonts).toEqual(fonts);
    expect(s.timeline!.fonts).toEqual(fonts);
    expect(s.done).toMatchObject({ voice: "t", keyframes: "t", timeline: "t" });
    expect(s.done.render ?? s.done.short).toBeUndefined();
    expect(s.approvals?.preview).toBeDefined();
  });

  it("zaman çizelgesi yoksa yalnız kayıt; otomatik seçim isteği silinir, onay gelmez", () => {
    const s = baseState();
    s.input = { ...s.input, fontChoice: { heading: "lora" } };
    setFonts(s, undefined, fonts);
    expect("fontChoice" in s.input).toBe(false);
    expect(s.fonts).toEqual(fonts);
    expect(s.timeline).toBeUndefined();
    expect(s.approvals?.preview).toBeUndefined();
  });
});

describe("setWorld", () => {
  const rendered = (): EpisodeState => ({
    ...baseState(),
    input: { ...input, motionMode: "vector" },
    render: { path: "v.mp4", at: "t" },
    approvals: { script: "t", preview: "t" },
    done: { ...baseState().done, keyframes: "t", timeline: "t", render: "t", package: "t", short: "t", review: "t" },
  });

  it("vektör bölümde zaman çizelgesini, renderı, Short'u ve son incelemeyi açar, önizleme onayını kaldırır; paket ve kareler kalır", () => {
    const s = rendered();
    setWorld(s, true);
    expect(s.input.world).toBe(true);
    expect(s.done).toMatchObject({ keyframes: "t", package: "t" });
    expect(s.done.timeline ?? s.done.render ?? s.done.short ?? s.done.review).toBeUndefined();
    expect(s.approvals).toEqual({ script: "t" });
    // Geri almak alanı siler; onay kaydı hiç yoksa da sorun çıkmaz.
    const back = rendered();
    back.input.world = true;
    delete back.approvals;
    setWorld(back, false);
    expect("world" in back.input).toBe(false);
    expect(back.done.timeline).toBeUndefined();
  });

  it("3D'ye çevrildikten sonra altyazı, efekt ya da müzik değişse de önizleme onayı geri gelmez", () => {
    for (const toggle of [setCaptions, setSfx, setMusic]) {
      const s = rendered();
      setWorld(s, true);
      toggle(s, false);
      expect(s.approvals?.preview).toBeUndefined();
    }
  });

  it("aynı değerde ya da vektör olmayan bölümde hiçbir şey değişmez", () => {
    const same = rendered();
    setWorld(same, false);
    expect(same).toEqual(rendered());
    const flat = { ...rendered(), input: { ...input } };
    setWorld(flat, true);
    expect(flat.input.world).toBeUndefined();
    expect(flat.done.render).toBe("t");
  });

  it("3D anahtarı yeniden render edilmeden geri alınırsa mevcut 2D tamamlanma işaretleri ve önizleme onayı geri gelir", () => {
    const s: EpisodeState = {
      ...rendered(),
      timeline: { episodeId: "ep", lang: "tr", fps: 30, width: 1080, height: 1920, durationInFrames: 90, visuals: [], audio: [], captions: [], speech: [], vectorAssets: {}, palette: [], lineStyle: "outline", texture: "none" },
      review: { at: "2026-12-04T07:44:50.000Z", shots: {}, lessons: [] },
      stats: {
        timeline: { startedAt: "2026-12-04T07:40:00.000Z", endedAt: "2026-12-04T07:40:02.000Z", durationMs: 2000 },
        render: { startedAt: "2026-12-04T07:41:00.000Z", endedAt: "2026-12-04T07:44:00.000Z", durationMs: 180000 },
        short: { startedAt: "2026-12-04T07:44:10.000Z", endedAt: "2026-12-04T07:44:11.000Z", durationMs: 1000 },
        review: { startedAt: "2026-12-04T07:44:12.000Z", endedAt: "2026-12-04T07:44:50.000Z", durationMs: 38000 },
      },
    };
    setWorld(s, true);
    expect(s.done.timeline ?? s.done.render ?? s.done.short ?? s.done.review).toBeUndefined();
    expect(s.approvals?.preview).toBeUndefined();
    setWorld(s, false);
    expect(s.done.timeline).toBe("2026-12-04T07:40:02.000Z");
    expect(s.done.render).toBe("2026-12-04T07:44:00.000Z");
    expect(s.done.short).toBe("2026-12-04T07:44:11.000Z");
    expect(s.done.review).toBe("2026-12-04T07:44:50.000Z");
    expect(s.approvals?.preview).toBeDefined();
    // Gerçek 3D timeline üretildiyse kapatmak yine yeniden render ister.
    s.timeline!.world = true;
    setWorld(s, true);
    s.done.timeline = "2026-12-04T07:50:00.000Z";
    setWorld(s, false);
    expect(s.done.timeline).toBeUndefined();
    // Yalnız timeline varken (render/short/review yoksa) yalnızca timeline geri yüklenir.
    const onlyTimeline: EpisodeState = {
      ...rendered(),
      render: undefined,
      timeline: { episodeId: "ep", lang: "tr", fps: 30, width: 1080, height: 1920, durationInFrames: 90, visuals: [], audio: [], captions: [], speech: [], vectorAssets: {}, palette: [], lineStyle: "outline", texture: "none" },
      stats: { timeline: { startedAt: "2026-12-04T07:40:00.000Z", endedAt: "2026-12-04T07:40:02.000Z", durationMs: 2000 } },
    };
    setWorld(onlyTimeline, true);
    setWorld(onlyTimeline, false);
    expect(onlyTimeline.done.timeline).toBe("2026-12-04T07:40:02.000Z");
    expect(onlyTimeline.done.render).toBeUndefined();
    // Render var ama short ve review yoksa yalnız timeline ve render geri yüklenir.
    const noShortNoReview: EpisodeState = {
      ...rendered(),
      timeline: onlyTimeline.timeline,
      stats: {
        timeline: { startedAt: "2026-12-04T07:40:00.000Z", endedAt: "2026-12-04T07:40:02.000Z", durationMs: 2000 },
        render: { startedAt: "2026-12-04T07:41:00.000Z", endedAt: "2026-12-04T07:44:00.000Z", durationMs: 180000 },
      },
    };
    setWorld(noShortNoReview, true);
    setWorld(noShortNoReview, false);
    expect(noShortNoReview.done.render).toBe("2026-12-04T07:44:00.000Z");
    expect(noShortNoReview.done.short).toBeUndefined();
    expect(noShortNoReview.done.review).toBeUndefined();
  });
});

describe("replanShots", () => {
  const shot = (id: string, sceneId: string) => ({ id, sceneId, kind: "still_motion" as const, startMs: 0, endMs: 1000, description: "", imagePrompt: "", motionPrompt: "", camera: "static" as const });

  it("notu seçilen çekimlerin sahnelerine yazar, ikinci notu ekler; render sonrası da kareden sonrasını yeniden açar", () => {
    const s = baseState();
    s.input.motionMode = "vector";
    s.shots = [shot("a", "s1"), shot("b", "s1"), shot("c", "s2")];
    s.done = { ...s.done, shots: "x", keyframes: "x", render: "x", package: "x" };
    s.lastError = { stage: "render", message: "eski hata", at: "" };
    replanShots(s, ["a", "c", "yok"], "  Harita 1453 olsun  ");
    expect(s.replans).toEqual({
      s1: { note: "Harita 1453 olsun", shots: ["a"], findings: [], at: expect.any(String) },
      s2: { note: "Harita 1453 olsun", shots: ["c"], findings: [], at: expect.any(String) },
    });
    replanShots(s, ["b", "a"], "Mehmed haritanın önünde");
    expect(s.replans!.s1).toMatchObject({ note: "Harita 1453 olsun\nMehmed haritanın önünde", shots: ["a", "b"] });
    expect(s.done).toMatchObject({ shots: "x" });
    expect(s.done.keyframes).toBeUndefined();
    expect(s.done.render).toBeUndefined();
    expect(s.done.package).toBeUndefined();
    expect(s.lastError).toBeUndefined();
  });

  it("yalnız vektör bölümde, boş olmayan notla ve var olan çekimle", () => {
    const s = baseState();
    expect(() => replanShots(s, ["a"], "not")).toThrow(/yalnız vektör/);
    s.input.motionMode = "vector";
    expect(() => replanShots(s, ["a"], "not")).toThrow(/çekim yok/);
    s.shots = [shot("a", "s1")];
    expect(() => replanShots(s, ["a"], "   ")).toThrow(/not yazın/);
    expect(s.replans).toBeUndefined();
  });

  it("toplu düzeltme: not olmadan da, seçilenlerin inceleme bulgularıyla (yoksa taslak denetiminin); numara sahne içi sıra", () => {
    const s = baseState();
    s.input.motionMode = "vector";
    s.shots = [shot("a", "s1"), shot("b", "s1"), shot("c", "s2"), shot("d", "s2")];
    s.review = { at: "t", lessons: [], shots: { b: { score: 3, issues: [{ type: "empty", detail: "bare wall" }, { type: "off_story", detail: "no map" }] }, c: { score: 8, issues: [] } } };
    s.draftReview = { at: "t", lessons: [], avg: 5, revisedScenes: [], shots: { d: { score: 4, issues: [{ type: "character_cut_off", detail: "cut" }] } } };
    // Bulgusuz çekimler ve notsuz istek reddedilir.
    expect(() => replanShots(s, ["a", "c"], "")).toThrow(/not yazın/);
    replanShots(s, ["b", "c", "d"], "");
    expect(s.replans).toEqual({
      s1: { note: "", shots: ["b"], findings: ["- shot 2 (3/10): empty: bare wall", "- shot 2 (3/10): off_story: no map"], at: expect.any(String) },
      s2: { note: "", shots: ["c", "d"], findings: ["- shot 2 (4/10): character_cut_off: cut"], at: expect.any(String) },
    });
    // İkinci istek: not eklenir, aynı bulgu yinelenmez.
    replanShots(s, ["b"], "daha sade");
    expect(s.replans!.s1).toMatchObject({ note: "daha sade", findings: ["- shot 2 (3/10): empty: bare wall", "- shot 2 (3/10): off_story: no map"] });
  });
});

describe("EpisodeRepo", () => {
  it("bölümleri yeniden eskiye listeler", async () => {
    const repo = new EpisodeRepo(new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-repo-"))));
    await repo.save({ ...baseState(), id: "eski", createdAt: "2026-01-01T00:00:00Z" });
    await repo.save({ ...baseState(), id: "yeni", createdAt: "2026-10-01T00:00:00Z" });
    expect((await repo.list()).map((s) => s.id)).toEqual(["yeni", "eski"]);
    const updated = await repo.update("eski", (s) => selectCandidate(s, "c1", 0));
    expect(updated.concept?.selected.c1?.key).toBe("a");
  });

  it("bölüm silinince kendi dosyaları gider; adı benzeyen bölüm, kütüphane ve ortak önbellek kalır", async () => {
    const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-repo-")));
    const repo = new EpisodeRepo(store);
    await repo.save({ ...baseState(), id: "e1" });
    await repo.save({ ...baseState(), id: "e10" });
    const bytes = new Uint8Array([1]);
    for (const key of ["episodes/e1/run.lock.json", "assets/stills/e1/s1-ab.jpg", "assets/sfx/e1/x.wav", "assets/music/e1/y.wav", "assets/stills/e10/s1.jpg", "assets/abc123", "library/vector/ada.svg"]) {
      await store.put(key, bytes);
    }
    expect(await deleteEpisode(store, "e1")).toBe(6);
    expect((await repo.list()).map((s) => s.id)).toEqual(["e10"]);
    expect((await store.list("")).sort()).toEqual(["assets/abc123", "assets/stills/e10/s1.jpg", "episodes/e10/state.json", "episodes/e10/summary.json", "library/vector/ada.svg"]);
    await expect(repo.load("e1")).rejects.toThrow();
    expect(await deleteEpisode(store, "e1")).toBe(0);
  });

  it("kilit bırakılamazsa bölüm yine silinir (PR 58)", async () => {
    const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-repo-")));
    const repo = new EpisodeRepo(store);
    await repo.save({ ...baseState(), id: "e5" });
    await store.put("episodes/e5/run.lock.json", new Uint8Array([1]));
    await deleteEpisode(store, "e5", async () => { throw new Error("release io"); });
    expect(await store.list("episodes/e5/")).toEqual([]);
  });
});

describe("sesi yenile (plan §6.5)", () => {
  const voiced = () => ({
    id: "e", createdAt: "t", agentCostUsd: 0, input, done: { script: "t", voice: "t", shots: "t", timeline: "t" },
    voice: { s1: {}, s2: {} }, timeline: {}, lastError: "x", approvals: { preview: "t" }, acceptedWeak: ["s1", "s2"],
  }) as unknown as EpisodeState;

  it("yalnız o sahnenin sesini siler, sayacı artırır ve sesten sonrasını yeniden açar", () => {
    const s = voiced();
    revoiceScene(s, "s1");
    expect(Object.keys(s.voice!)).toEqual(["s2"]);
    expect(s.voiceRedraws).toEqual({ s1: 1 });
    expect(s.done).toEqual({ script: "t" });
    expect(s.acceptedWeak).toEqual(["s2"]);
    expect(s).not.toHaveProperty("timeline");
    expect(s.approvals?.preview).toBeUndefined();
  });

  it("çekim planı varsa kare ve klipler durur; yalnız süreler yeniden kurulacak diye işaretlenir", () => {
    const s = voiced();
    s.done.keyframes = s.done.clips = s.done.render = "t";
    delete s.done.render;
    s.script = { scenes: [{ id: "s1", narration: "a" }] } as never;
    s.shots = [{ id: "s1-sh1" }] as never;
    revoiceScene(s, "s1");
    expect(s.done).toEqual({ script: "t", keyframes: "t", clips: "t" });
    expect(s.retime).toBe(narrationKey(s));
    expect(narrationKey({})).toBe("[]");
  });

  it("görseli ya da hareketi değişen çekimin \"Böyle kalsın\" kararı düşer", () => {
    const s = { ...voiced(), input: { ...input, motionMode: "mixed" }, shots: [{ id: "s1", kind: "still_motion" }], keyframes: { s1: {} } } as unknown as EpisodeState;
    setShotMotion(s, ["s1"], true);
    expect(s.acceptedWeak).toEqual(["s2"]);
    s.acceptedWeak = ["s1", "s2"];
    setArchiveShot(s, "s1", {} as never);
    expect(s.acceptedWeak).toEqual(["s2"]);
  });

  it("sesi olmayan sahnede ve video çıktıktan sonra reddeder", () => {
    for (const scene of ["s3", 1]) expect(() => revoiceScene(voiced(), scene)).toThrow();
    expect(() => revoiceScene({ ...voiced(), voice: undefined }, "s1")).toThrow();
    expect(() => revoiceScene({ ...voiced(), done: { render: "t" } } as EpisodeState, "s1")).toThrow();
    expect(() => acceptWeak(voiced(), "s1")).toThrow();
  });
});
