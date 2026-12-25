import { describe, expect, it } from "vitest";
import {
  approve,
  discardChange,
  EpisodeRepo,
  keptDraftKey,
  loadKeptDraft,
  restoreDraft,
  setCaptions,
  setSfx,
  setVoice,
  type EpisodeState,
} from "../src/index.ts";
import { episodeFingerprint, previewNarrationEdit, saveNarrationEdit, undoNarrationEdit } from "../src/editing.ts";
import { harness, makeState, MemStore, SCRIPT, STYLE, voiceOf } from "./pipeline-harness.ts";

const timeline = (marker: string) => ({ marker, durationInFrames: 90, fps: 30, width: 1920, height: 1080, visuals: [], audio: [], captions: [] }) as never;
const DONE = { style: "x", story: "x", script: "x", cast: "x", concept: "x" };
const BUILT = { ...DONE, voice: "x", shots: "x", keyframes: "x", clips: "x", timeline: "x" };

/** Önizlemede duran, seslendirilmiş bir bölüm. */
function drafted(extra: Partial<EpisodeState> = {}): EpisodeState {
  return makeState({ voiceId: "eski" }, {
    script: structuredClone(SCRIPT), style: STYLE, voice: { s1: voiceOf("s1"), s2: voiceOf("s2") },
    timeline: timeline("eski"), approvals: { script: "t", concept: "t" }, waitingFor: "preview", done: { ...BUILT }, ...extra,
  });
}

async function stored(state: EpisodeState) {
  const store = new MemStore(), repo = new EpisodeRepo(store);
  await repo.save(state);
  return { store, repo, id: state.id };
}

describe("son çalışan taslak", () => {
  it("ses değişikliğinde eski taslak durur ve oynatılabilir", async () => {
    const { store, repo, id } = await stored(drafted());
    await repo.update(id, (s) => { setVoice(s, { voiceId: "yeni" }); });
    const state = await repo.load(id);
    expect(state.timeline).toBeUndefined();
    expect(state.keptDraft).toMatchObject({ at: expect.any(String) });
    const kept = (await loadKeptDraft(store, state))!;
    expect(kept.timeline).toEqual(timeline("eski"));
    expect(kept.input.voiceId).toBe("eski");
    // İkinci bir değişiklik saklanan taslağı ezmez.
    await repo.update(id, (s) => { setVoice(s, { voiceId: "üçüncü" }); });
    expect((await loadKeptDraft(store, await repo.load(id)))!.input.voiceId).toBe("eski");
  });

  it("saklanan taslak onaylanamaz; yeni taslak çıkınca silinir", async () => {
    const { store, repo, id } = await stored(drafted());
    await repo.update(id, (s) => { setVoice(s, { voiceId: "yeni" }); });
    await expect(repo.update(id, (s) => approve(s, "preview"))).rejects.toThrow("Değişiklik henüz taslağa işlenmedi");
    await repo.update(id, (s) => { s.timeline = timeline("yeni"); s.done.timeline = "y"; });
    const state = await repo.load(id);
    expect(state.keptDraft).toBeUndefined();
    expect(await store.get(keptDraftKey(id))).toBeNull();
    expect(await loadKeptDraft(store, state)).toBeNull();
    approve(state, "preview");
    expect(state.approvals?.preview).toBeDefined();
  });

  it("vazgeçmek eski taslağı geri getirir; harcama onayı ve düşen onay geri gelmez", async () => {
    const { store, repo, id } = await stored(drafted({ approvals: { script: "t", concept: "t", preview: "t" }, waitingFor: undefined, costApproval: { usd: 1 } as never }));
    await repo.update(id, (s) => {
      setVoice(s, { voiceId: "yeni" });
      s.costApproval = { usd: 2 } as never;
      s.lastError = { stage: "voice", message: "düştü", at: "t" };
      s.input.budgetUsd = 3;
    });
    const back = await discardChange(store, id);
    expect(back).toEqual(await repo.load(id));
    expect([back.input.voiceId, back.input.budgetUsd, back.costApproval]).toEqual(["eski", 3, { usd: 2 }]);
    expect([back.keptDraft, back.lastError, back.approvals?.preview, back.waitingFor]).toEqual([undefined, undefined, undefined, "preview"]);
    expect(back.done).toEqual(BUILT);
    expect(back.timeline).toEqual(timeline("eski"));
    expect(await store.get(keptDraftKey(id))).toBeNull();
    await expect(discardChange(store, id)).rejects.toThrow("Dönülecek önceki taslak yok");
    await expect(discardChange(store, "yok")).rejects.toThrow("yok");
  });

  it("videosu olan taslak, yeni videonun render'ı çıkana dek saklanır", async () => {
    const rendered = drafted({ approvals: { preview: "t" }, waitingFor: undefined, done: { ...BUILT, render: "x" }, render: { path: "/v.mp4", at: "t" } });
    const { store, repo, id } = await stored(rendered);
    await repo.update(id, (s) => setSfx(s, false));
    expect((await repo.load(id)).keptDraft?.rendered).toBe(true);
    await repo.update(id, (s) => { s.timeline = timeline("yeni"); s.done.timeline = "y"; });
    expect((await repo.load(id)).keptDraft).toBeDefined();
    const back = await discardChange(store, id);
    expect([back.done.render, back.approvals?.preview, back.waitingFor]).toEqual(["x", "t", undefined]);

    // Yalnız videoyu geçersiz kılan değişiklik de saklar; render çıkınca bırakır.
    await repo.update(id, (s) => setCaptions(s, false));
    expect((await repo.load(id)).keptDraft?.rendered).toBe(true);
    await repo.update(id, (s) => { s.done.render = "y"; });
    expect((await repo.load(id)).keptDraft).toBeUndefined();
    expect(await store.get(keptDraftKey(id))).toBeNull();
  });

  it("hiç taslağı olmamış ve işaretsiz eski durumlar olduğu gibi açılır", async () => {
    const { store, repo, id } = await stored(drafted({ timeline: undefined, done: { ...DONE } }));
    await repo.update(id, (s) => { s.done.voice = "x"; });
    expect((await repo.load(id)).keptDraft).toBeUndefined();
    // Eski kod yarıda bırakmış: timeline yok, tamamlanma işareti de yok.
    store.putJsonSync(`episodes/${id}/state.json`, { id, createdAt: "t", input: { topic: "x" }, done: { script: "x" } });
    await repo.update(id, () => {});
    expect(await loadKeptDraft(store, await repo.load(id))).toBeNull();
    // Bozuk ya da `done`'suz önceki kayıt saklamayı durdurur, kaydı değil.
    for (const text of ["{", "{}"]) {
      store.putText(`episodes/${id}/state.json`, text);
      await repo.save(drafted({ id, done: {}, timeline: undefined }));
      expect((await repo.load(id)).keptDraft).toBeUndefined();
    }
  });

  it("senaryo düzeltmesinin geri alınması saklanan taslakla da çalışır", async () => {
    const { store, repo, id } = await stored(drafted({ approvals: {} }));
    const preview = previewNarrationEdit(await repo.load(id), "s1", "Bambaşka bir anlatım cümlesi");
    await saveNarrationEdit({ id, store, repo, sceneId: "s1", narration: "Bambaşka bir anlatım cümlesi", fingerprint: preview.fingerprint });
    const edited = await repo.load(id);
    expect(edited.keptDraft).toBeDefined();
    await undoNarrationEdit({ id, store, repo, editId: edited.narrationEdit!.id, fingerprint: episodeFingerprint(edited) });
    const undone = await repo.load(id);
    expect([undone.keptDraft, undone.timeline]).toEqual([undefined, timeline("eski")]);
  });

  it("geri dönerken bugün olmayan alanlar eskisinden taşınmaz", () => {
    const kept = drafted({ costApproval: { usd: 9 } as never, activity: [{}] as never, stats: {}, heartbeatAt: "eski" });
    kept.input.budgetUsd = 9;
    const current = makeState({}, { done: {} });
    delete current.input.budgetUsd;
    const next = restoreDraft(current, kept);
    expect([next.costApproval, next.activity, next.stats, next.heartbeatAt, next.input.budgetUsd]).toEqual([undefined, undefined, undefined, undefined, undefined]);
    expect(next.approvals).toEqual({});
  });
});

describe("yarıda kalan üretim son taslağı bozmaz", () => {
  it("ses değişti, TTS düştü: eski timeline duruyor ve oynatılabiliyor", async () => {
    const h = harness();
    const id = await h.seed(drafted());
    await new EpisodeRepo(h.store).update(id, (s) => { setVoice(s, { voiceId: "yeni" }); });
    h.gateway.generate.mockRejectedValue(new Error("TTS kapalı"));
    await expect(h.pipeline.run(id)).rejects.toThrow("TTS kapalı");
    const state = await h.load(id);
    expect([state.lastError?.stage, state.timeline, state.done.timeline]).toEqual(["voice", undefined, undefined]);
    expect((await loadKeptDraft(h.store, state))!.timeline).toEqual(timeline("eski"));
  });

  it("timeline'ı durumda kalan değişiklikte eski hâli videoya basılamaz", async () => {
    const h = harness();
    const id = await h.seed(drafted());
    await new EpisodeRepo(h.store).update(id, (s) => setSfx(s, false));
    await expect(h.pipeline.run(id, { only: "render" })).rejects.toThrow("Değişiklik henüz taslağa işlenmedi");
  });

  it("müzik yazılamazsa yarım timeline kaydedilmez", async () => {
    const h = harness();
    const state = drafted({ done: { ...BUILT, timeline: undefined as never }, shots: [], keyframes: {} });
    const id = await h.seed(state);
    h.store.failPut = (key) => key.startsWith("assets/music/");
    await expect(h.pipeline.run(id, { only: "timeline" })).rejects.toThrow("yazılamadı");
    expect((await h.load(id)).timeline).toEqual(timeline("eski"));
  });
});
