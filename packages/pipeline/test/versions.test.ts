import { describe, expect, it } from "vitest";
import {
  discardChange,
  EpisodeRepo,
  keptDraftKey,
  loadKeptDraft,
  pruneVersions,
  readVersions,
  recordRender,
  setCaptions,
  versionIndexKey,
  versionKey,
  VERSIONS,
  type EpisodeState,
} from "../src/index.ts";
import { makeState, MemStore, SCRIPT, STYLE, voiceOf } from "./pipeline-harness.ts";

/** Sesi ve efekt izi `marker`'a göre adlanan zaman çizelgesi. */
const timeline = (id: string, marker: string) => ({
  marker, durationInFrames: 90, fps: 30, width: 1920, height: 1080, visuals: [], captions: [],
  audio: [{ role: "sfx", assetUrl: `assets/sfx/${id}/${marker}.wav` }, { role: "music", assetUrl: `assets/music/${id}/ortak.wav` }],
}) as never;
const DONE = { style: "x", story: "x", script: "x", cast: "x", concept: "x" };
const BUILT = { ...DONE, voice: "x", shots: "x", keyframes: "x", clips: "x", timeline: "x" };

function drafted(extra: Partial<EpisodeState> = {}): EpisodeState {
  const state = makeState({ voiceId: "eski" }, {
    script: structuredClone(SCRIPT), style: STYLE, voice: { s1: voiceOf("s1"), s2: voiceOf("s2") },
    approvals: { script: "t", concept: "t" }, waitingFor: "preview", done: { ...BUILT }, ...extra,
  });
  state.timeline ??= timeline(state.id, "v1");
  return state;
}

async function stored(state = drafted()) {
  const store = new MemStore(), repo = new EpisodeRepo(store);
  await repo.save(state);
  return { store, repo, id: state.id };
}
type Ctx = Awaited<ReturnType<typeof stored>>;

/** Yeni içerik: efekt dosyasıyla birlikte yeni bir çizelge. */
async function draft({ store, repo, id }: Ctx, marker: string, more: (s: EpisodeState) => void = () => {}) {
  store.putText(`assets/sfx/${id}/${marker}.wav`, marker);
  await repo.update(id, (s) => { s.timeline = timeline(id, marker); s.done.timeline = marker; more(s); });
}
/** Değişiklik: taslak geçersiz olur (ses yeniden okunacak). */
const drop = ({ repo, id }: Ctx) => repo.update(id, (s) => { delete s.timeline; delete s.done.timeline; delete s.done.render; });
const index = async ({ store, id }: Ctx) => (await readVersions(store, id))!;
const snapshot = async (ctx: Ctx, n: number) => {
  const entry = (await index(ctx)).versions.find((e) => e.n === n)!;
  return ctx.store.json<EpisodeState>(versionKey(ctx.id, entry.file))!;
};
const render = (exportId: string) => ({ path: `/videolar/${exportId}.mp4`, at: `2026-12-25T00:00:0${exportId.length}Z`, exportId });

describe("video sürümleri", () => {
  it("henüz taslağı olmayan bölüme dizin açılmaz", async () => {
    const state = makeState({}, { done: { ...DONE } });
    const ctx = await stored(state);
    await ctx.repo.update(ctx.id, (s) => { s.done.voice = "x"; });
    expect(ctx.store.map.has(versionIndexKey(ctx.id))).toBe(false);
  });

  it("güncel sürüm bölümün kendisidir; yerini bırakınca son hâli yazılır, aynı içerik çoğalmaz", async () => {
    const ctx = await stored();
    expect((await index(ctx)).versions).toMatchObject([{ n: 1 }]);
    expect((await index(ctx)).versions[0]!.saved).toBeUndefined();
    await ctx.repo.update(ctx.id, (s) => { s.agentCostUsd = 2; });
    await drop(ctx);
    expect(await snapshot(ctx, 1)).toMatchObject({ agentCostUsd: 2, done: BUILT });
    // Üretim sürerken gelen kayıtlar dizini değiştirmez.
    const before = ctx.store.text(versionIndexKey(ctx.id));
    await ctx.repo.update(ctx.id, (s) => { s.agentCostUsd = 3; });
    expect(ctx.store.text(versionIndexKey(ctx.id))).toBe(before);
    await draft(ctx, "v2");
    expect((await index(ctx)).versions.map((e) => [e.n, e.saved])).toEqual([[1, true], [2, undefined]]);
    await drop(ctx);
    await draft(ctx, "v2");
    expect((await index(ctx)).versions.map((e) => e.n)).toEqual([1, 2]);
    expect((await snapshot(ctx, 1)).timeline).toEqual(timeline(ctx.id, "v1"));
  });

  it("altyazı anahtarı yeni sürümdür; videolu görüntünün üstüne videosuzu yazılmaz", async () => {
    const ctx = await stored(drafted({ done: { ...BUILT, render: "x" }, render: { ...render("a"), thumbnail: "a.jpg" } }));
    await ctx.repo.update(ctx.id, (s) => setCaptions(s, false));
    expect((await index(ctx)).versions.map((e) => e.n)).toEqual([1, 2]);
    expect(await snapshot(ctx, 1)).toMatchObject({ render: { exportId: "a" }, done: { render: "x" } });
    const state = await ctx.repo.load(ctx.id);
    expect(state.keptDraft).toMatchObject({ rendered: true, file: (await index(ctx)).versions[0]!.file });
    expect(ctx.store.map.has(keptDraftKey(ctx.id))).toBe(false);
    // v1'in içeriğine dönülüp video alınmadan ayrılınca v1'in videolu görüntüsü durur.
    await ctx.repo.update(ctx.id, (s) => setCaptions(s, true));
    await drop(ctx);
    expect((await index(ctx)).versions.map((e) => e.n)).toEqual([1, 2, 3]);
    await ctx.repo.update(ctx.id, (s) => { s.done.timeline = "t"; s.timeline = timeline(ctx.id, "v1"); s.input.captions = false; });
    await drop(ctx);
    await ctx.repo.update(ctx.id, (s) => { s.done.timeline = "t"; s.timeline = timeline(ctx.id, "v1"); s.input.captions = true; });
    await drop(ctx);
    expect((await loadKeptDraft(ctx.store, await ctx.repo.load(ctx.id)))!.done.render).toBe("x");
  });

  it("aynı içerik yalnız videosunu yitirirse (yeniden render) videolu hâli saklanır; videosuz geçişte taslak işareti yok", async () => {
    const ctx = await stored(drafted({ done: { ...BUILT, render: "x" }, render: render("a") }));
    for (const exportId of ["a", "bb"]) {
      await ctx.repo.update(ctx.id, (s) => { delete s.done.render; });
      expect((await snapshot(ctx, 1)).done.render).toBe("x");
      await ctx.repo.update(ctx.id, (s) => { s.done.render = "x"; s.render = render(exportId); });
      expect((await ctx.repo.load(ctx.id)).keptDraft).toBeUndefined();
    }
    await ctx.repo.update(ctx.id, (s) => { delete s.done.render; });
    expect((await snapshot(ctx, 1)).render!.exportId).toBe("bb");
    // Videosuz hâlden de geçersiz olunca videolu görüntü durur.
    await drop(ctx);
    expect((await snapshot(ctx, 1)).done.render).toBe("x");

    const unrendered = await stored();
    await draft(unrendered, "v2");
    expect((await unrendered.repo.load(unrendered.id)).keptDraft).toBeUndefined();
    expect((await snapshot(unrendered, 1)).timeline).toEqual(timeline(unrendered.id, "v1"));
  });

  it("vazgeçmek aynı içeriğe döndüğünde sürüm eklemez; güncelden farklıysa yeni sürüm olur ve vazgeçilen de kalır", async () => {
    const same = await stored(drafted({ done: { ...BUILT, render: "x" }, render: render("a") }));
    await drop(same);
    await discardChange(same.store, same.id);
    expect((await index(same)).versions.map((e) => e.n)).toEqual([1]);

    const ctx = await stored(drafted({ done: { ...BUILT, render: "x" }, render: render("a") }));
    await drop(ctx);
    await draft(ctx, "v2");
    const back = await discardChange(ctx.store, ctx.id);
    expect(back.timeline).toEqual(timeline(ctx.id, "v1"));
    expect((await index(ctx)).versions.map((e) => e.n)).toEqual([1, 2, 3]);
    expect((await snapshot(ctx, 2)).timeline).toEqual(timeline(ctx.id, "v2"));
    expect((await snapshot(ctx, 2)).keptDraft).toBeUndefined();
  });

  it("sürümlerden önceki kayıt: saklanan eski dosya okunur, vazgeçilir ve yeni taslakta silinir", async () => {
    for (const discard of [false, true]) {
      const state = drafted();
      const kept = structuredClone(state);
      delete state.timeline;
      delete state.done.timeline;
      state.keptDraft = { at: "t" };
      const store = new MemStore(), repo = new EpisodeRepo(store), ctx = { store, repo, id: state.id };
      store.putJsonSync(`episodes/${state.id}/state.json`, state);
      store.putJsonSync(keptDraftKey(state.id), kept);
      expect((await loadKeptDraft(store, await repo.load(state.id)))!.timeline).toEqual(timeline(state.id, "v1"));
      if (discard) await discardChange(store, state.id);
      else await draft(ctx, "v2");
      expect(store.map.has(keptDraftKey(state.id))).toBe(false);
      expect((await repo.load(state.id)).keptDraft).toBeUndefined();
      expect((await index(ctx)).versions).toHaveLength(1);
    }
  });

  it("sürümsüz eski bölümün ilk değişikliğinde çalışan hâli sürüm olur", async () => {
    const state = drafted();
    const store = new MemStore(), repo = new EpisodeRepo(store), ctx = { store, repo, id: state.id };
    store.putJsonSync(`episodes/${state.id}/state.json`, state);
    await drop(ctx);
    expect((await index(ctx)).versions).toMatchObject([{ n: 1, saved: true }]);
    expect((await loadKeptDraft(store, await repo.load(ctx.id)))!.timeline).toEqual(state.timeline);
  });

  it("dizin okunamıyorsa üstüne yazılmaz; taslak yine saklanır ve hiçbir şey budanmaz", async () => {
    for (const broken of ["{", JSON.stringify({ schema: 2 })]) {
      const ctx = await stored();
      ctx.store.putText(versionIndexKey(ctx.id), broken);
      await drop(ctx);
      expect(ctx.store.text(versionIndexKey(ctx.id))).toBe(broken);
      expect(ctx.store.map.has(keptDraftKey(ctx.id))).toBe(true);
      expect((await loadKeptDraft(ctx.store, await ctx.repo.load(ctx.id)))!.timeline).toEqual(timeline(ctx.id, "v1"));
      await pruneVersions(ctx.store, await ctx.repo.load(ctx.id));
      await recordRender(ctx.store, await ctx.repo.load(ctx.id), "main", render("a"));
      expect(ctx.store.text(versionIndexKey(ctx.id))).toBe(broken);
    }
  });

  it("önceki durum okunamıyorsa görüntüsü olmayan sürüm listede kalmaz", async () => {
    const ctx = await stored();
    ctx.store.putText(`episodes/${ctx.id}/state.json`, "{");
    const state = drafted({ id: ctx.id });
    state.timeline = timeline(ctx.id, "v2");
    await ctx.repo.save(state);
    expect((await index(ctx)).versions.map((e) => e.n)).toEqual([2]);
  });

  it("sürüm dosyası yazılamazsa (disk dolu) değişiklik kaydedilmez, eski sonuç durur", async () => {
    const ctx = await stored();
    const before = ctx.store.text(`episodes/${ctx.id}/state.json`);
    ctx.store.failPut = (key) => key.startsWith(`episodes/${ctx.id}/versions/`);
    await expect(drop(ctx)).rejects.toThrow("yazılamadı");
    expect(ctx.store.text(`episodes/${ctx.id}/state.json`)).toBe(before);
  });

  it("durum dosyası yazılamayıp yeniden denendiğinde çalışan taslak yine işaretlenir", async () => {
    const ctx = await stored();
    ctx.store.failPut = (key) => key === `episodes/${ctx.id}/state.json`;
    await expect(drop(ctx)).rejects.toThrow("yazılamadı");
    ctx.store.failPut = undefined;
    await drop(ctx);
    const state = await ctx.repo.load(ctx.id);
    expect((await loadKeptDraft(ctx.store, state))!.timeline).toEqual(timeline(ctx.id, "v1"));
    expect((await index(ctx)).versions).toMatchObject([{ n: 1, saved: true }]);
  });

  it("araya giren yazarda dizin yeniden okunur; sürekli değişiyorsa hata verir; koşullu yazması olmayan depo da çalışır", async () => {
    const ctx = await stored();
    const cas = ctx.store.compareAndSwap.bind(ctx.store);
    let collide = 1;
    ctx.store.compareAndSwap = async (key, expected, bytes) => (key === versionIndexKey(ctx.id) && collide-- > 0 ? false : cas(key, expected, bytes));
    await drop(ctx);
    expect((await index(ctx)).versions).toMatchObject([{ n: 1, saved: true }]);
    collide = 99;
    await expect(draft(ctx, "v2")).rejects.toThrow("Sürüm kaydı aynı anda değiştirildi");
    Object.assign(ctx.store, { compareAndSwap: undefined });
    // Koşullu yazması olmayan depoda bölüm kilidi de yok: kayıt doğrudan yapılır.
    await ctx.repo.save({ ...(await ctx.repo.load(ctx.id)), timeline: timeline(ctx.id, "v2"), done: { ...BUILT } });
    expect((await index(ctx)).versions.map((e) => e.n)).toEqual([1, 2]);
  });
});

describe("sürüm sınırı ve dosya koruması", () => {
  /** v1…v`count` içerikli bölüm; her geçişte taslak önce geçersiz olur. */
  async function history(count: number, prepare: (ctx: Ctx) => Promise<void> = async () => {}) {
    const ctx = await stored();
    ctx.store.putText(`assets/sfx/${ctx.id}/v1.wav`, "v1");
    ctx.store.putText(`assets/music/${ctx.id}/ortak.wav`, "ortak");
    await prepare(ctx);
    for (let n = 2; n <= count; n++) {
      await drop(ctx);
      await draft(ctx, `v${n}`);
    }
    return ctx;
  }
  const has = (ctx: Ctx, marker: string) => ctx.store.map.has(`assets/sfx/${ctx.id}/${marker}.wav`);

  it("son on sürüm kalır; yalnız düşen sürüme ait dosya silinir, paylaşılan, kütüphane ve önbellek durur", async () => {
    const ctx = await history(VERSIONS.auto + 2, async (c) => {
      c.store.putText("library/vector/x.svg", "x");
      c.store.putText("assets/abc/p/0.wav", "ses");
      await c.repo.update(c.id, (s) => { s.voice!.s1!.key = "assets/abc/p/0.wav"; });
    });
    expect((await index(ctx)).versions.map((e) => e.n)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect([has(ctx, "v1"), has(ctx, "v2"), has(ctx, "v3"), has(ctx, "v12")]).toEqual([false, false, true, true]);
    expect(ctx.store.map.has(`assets/music/${ctx.id}/ortak.wav`)).toBe(true);
    expect(ctx.store.map.has("library/vector/x.svg")).toBe(true);
    expect(ctx.store.map.has("assets/abc/p/0.wav")).toBe(true);
    expect((await ctx.store.list(`episodes/${ctx.id}/versions/`)).length).toBe(VERSIONS.auto);
  });

  it("sabitlenen sürüm sayıya girmez; güncel durum, saklanan taslak ve düzeltme kaydının gösterdiği dosya silinmez", async () => {
    const ctx = await history(VERSIONS.auto);
    const list = await index(ctx);
    list.versions[0]!.pinned = true;
    ctx.store.putJsonSync(versionIndexKey(ctx.id), list);
    // v2'nin efektini bir düzeltme geri alma kaydı, v3'ünkünü güncel durum gösterir.
    ctx.store.putJsonSync(`episodes/${ctx.id}/edits/e.json`, { before: { timeline: timeline(ctx.id, "v2") } });
    for (const n of [11, 12, 13]) {
      await drop(ctx);
      await draft(ctx, `v${n}`, (s) => { s.stills = { a: { key: `assets/sfx/${ctx.id}/v3.wav`, mimeType: "audio/wav" } }; });
    }
    expect((await index(ctx)).versions.map((e) => e.n)).toEqual([1, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    expect([has(ctx, "v1"), has(ctx, "v2"), has(ctx, "v3")]).toEqual([true, true, true]);

    // Saklanan taslağın gösterdiği sürüm de düşmez.
    const state = await ctx.repo.load(ctx.id);
    state.keptDraft = { at: "t", file: (await index(ctx)).versions[1]!.file };
    const extra = await index(ctx);
    extra.versions.push({ n: 14, file: "yeni", at: "t", fp: "f" });
    ctx.store.putJsonSync(versionIndexKey(ctx.id), extra);
    await pruneVersions(ctx.store, state);
    expect((await index(ctx)).versions.map((e) => e.n)).toContain(4);
  });

  it("bir kayıt okunamıyorsa ya da sürüm dosyası eksikse hiçbir şey silinmez", async () => {
    const spoil: ((ctx: Ctx) => Promise<void>)[] = [
      async (c) => c.store.putText(`episodes/${c.id}/edits/bozuk.json`, "{"),
      // Kalacak bir sürümün dosyası yok.
      async (c) => { await c.store.delete(versionKey(c.id, (await index(c)).versions[5]!.file)); },
      // Düşecek sürümün dosyası yok.
      async (c) => { await c.store.delete(versionKey(c.id, (await index(c)).versions[0]!.file)); },
    ];
    for (const break_ of spoil) {
      const ctx = await history(VERSIONS.auto);
      await break_(ctx);
      await drop(ctx);
      await draft(ctx, "v11");
      expect((await index(ctx)).versions).toHaveLength(VERSIONS.auto + 1);
      expect(has(ctx, "v1")).toBe(true);
    }
  });
});

describe("üretilen videolar listesi", () => {
  it("her video bir kez yazılır; yeni üretilenin sürümü, sesi ve süresi bellidir", async () => {
    const ctx = await stored(drafted({ voiceProviderId: "say" }));
    const state = await ctx.repo.load(ctx.id);
    const old = { path: "/eski/x.mp4", at: "2026-12-01T00:00:00Z" };
    await recordRender(ctx.store, state, "main", old);
    await recordRender(ctx.store, state, "main", old);
    await recordRender(ctx.store, state, "main", render("a"), { sec: 33 });
    await recordRender(ctx.store, state, "main", render("a"), { sec: 33 });
    state.input.voiceChoice = { providerId: "say", voiceId: "Yelda" };
    delete state.voiceProviderId;
    state.done = { ...DONE };
    await recordRender(ctx.store, state, "short", render("bb"), {});
    delete state.input.voiceChoice;
    delete state.input.voiceId;
    await recordRender(ctx.store, state, "short", render("ccc"), {});
    expect((await index(ctx)).renders).toEqual([
      { kind: "main", ...old },
      { kind: "main", ...render("a"), version: 1, voice: { providerId: "say", voiceId: "eski" }, sec: 33 },
      { kind: "short", ...render("bb"), voice: { voiceId: "Yelda" } },
      { kind: "short", ...render("ccc"), voice: {} },
    ]);
  });
});
