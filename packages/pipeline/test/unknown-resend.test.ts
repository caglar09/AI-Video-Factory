import { beforeEach, describe, expect, it, vi } from "vitest";
import { PhotoWorkInput } from "@ys/core";
import { forgetUnknown, hasUnknown, InMemoryLedger, MediaGateway, SubmittedJobError, UnknownResultError, withUnknownRetry, type PriceRule, type ProviderAdapter } from "@ys/media-gateway";
import { retryUnknownArgs } from "../src/cli-jobs.ts";
import { dispatchEpisodeAction, EpisodeRepo } from "../src/service.ts";
import { createOrResumeProjectWork } from "../src/service-studio.ts";
import { PhotoWorkModule } from "../src/photo.ts";
import { ProjectRepo, runWork } from "../src/works.ts";
import { onAgent, resetFakes } from "./pipeline-fakes.ts";
import { CAST, harness, makeState, MemStore, scene, SCRIPT, STYLE, voiceOf } from "./pipeline-harness.ts";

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

/*
 * Sağlayıcının kabul edip sonucunu vermediği ücretli istek: "devam" onu kullanıcı açıkça istemeden yeniden göndermez.
 * Ağ geçidi gerçek, sağlayıcı sahte; çağrılar sayılır.
 */

const calls: string[] = [];
beforeEach(() => {
  resetFakes();
  calls.length = 0;
});

/** Kare denetimi hep kusur bulur: ikinci (yeniden) çizim istenir. */
const inspectFails = () => onAgent("frameInspector", () => ({ score: 2, issues: [{ type: "off_story", note: "x" }], fix: "daha yakın" }));

function lost(price: PriceRule): ProviderAdapter {
  return {
    id: "p:lost",
    local: false,
    capabilities: ["t2i", "i2i_multiref", "tts", "tts_timestamps", "i2v"],
    limits: { maxRefs: 4 },
    qualityPrior: 0.8,
    price,
    async generate(req) {
      calls.push(req.capability);
      throw new SubmittedJobError("sonuç yok: SECRET-BODY", "job-7");
    },
  };
}

const PAID: PriceRule = { unit: "per_output", usd: 0.2 };

function rig(price: PriceRule) {
  const store = new MemStore();
  const ledger = new InMemoryLedger();
  // Her "devam" yeni bir süreçtir: sağlık soğuması gibi bellekteki durum taşınmaz.
  const gateway = () => new MediaGateway({ providers: [lost(price)], store, ledger });
  const h = () => harness({ store, ledger, gateway: gateway() });
  return { store, gateway, h };
}

const shot = { id: "s1-sh1", sceneId: "s1", startMs: 0, endMs: 3000, kind: "ai_clip", imagePrompt: "a room", motionPrompt: "pan", characterIds: [] };

function episode() {
  return makeState(
    { budgetUsd: 50, motionMode: "mixed", qa: false },
    {
      style: STYLE,
      script: { ...SCRIPT, scenes: [scene("s1")] },
      cast: CAST,
      voice: { s1: voiceOf("s1") },
      concept: { candidates: {}, selected: {} },
      shots: [shot] as never,
      done: { style: "t", story: "t", script: "t", cast: "t" },
      approvals: { script: "approved", concept: "approved", preview: "approved" },
    },
  );
}

async function twice(run: () => Promise<unknown>) {
  await run().catch(() => {});
  const first = calls.length;
  await run().catch(() => {});
  return { first, again: calls.length - first };
}

describe("sonucu bilinmeyen ücretli istek", () => {
  for (const [name, stage, prepare] of [
    ["seslendirme", "voice", (s: ReturnType<typeof episode>) => { delete s.voice; }],
    ["konsept adayı", "concept", () => {}],
    ["anahtar kare", "keyframes", () => {}],
    ["klip", "clips", (s: ReturnType<typeof episode>) => { s.keyframes = { "s1-sh1": { key: "kf.png", mimeType: "image/png" } }; }],
  ] as const) {
    it(`${name}: devam edince yeniden gönderilmez`, async () => {
      const { h, store } = rig(PAID);
      store.putText("kf.png", "png");
      const state = episode();
      prepare(state);
      const id = await h().seed(state);
      const { first, again } = await twice(() => h().pipeline.run(id, { only: stage }));
      expect(first).toBeGreaterThan(0);
      expect(again).toBe(0);
    });
  }

  it("hareket denemesi yeniden gönderilmez", async () => {
    const { h, store } = rig(PAID);
    store.putText("kf.png", "png");
    const state = episode();
    const ref = { key: "kf.png", mimeType: "image/png" };
    state.concept = { candidates: {}, selected: { c1: ref, l1: ref } };
    const id = await h().seed(state);
    const { first, again } = await twice(() => h().pipeline.motionTrial(id));
    expect(first).toBe(1);
    expect(again).toBe(0);
  });

  it("fotoğraf işi yeniden gönderilmez", async () => {
      const { store, gateway } = rig(PAID);
      const repo = new ProjectRepo(store);
      const project = await repo.create("Foto");
      const work = await repo.createWork(project.id, "photo", PhotoWorkInput.parse({ prompt: "a cat", count: 1, budgetUsd: 5, characterIds: [] }));
      const module = () => PhotoWorkModule({ store, gateway: gateway() });
      const { first, again } = await twice(async () => runWork(store, (await repo.getWork(project.id, work.id))!, module(), {}));
      expect(first).toBe(1);
      expect(again).toBe(0);
    });
});

describe("açık yeniden deneme", () => {
  const request = { capability: "tts" as const, quality: "standard" as const, text: "selam" };
  const run = { policy: { tier: "standard" as const }, episodeId: "e1", stage: "voice", refId: "s1", budgetCapMicros: 5_000_000, approvedUnpriced: ["p:lost"], holdUnknown: true };

  it("a retry consumes only the item actually sent after budget approval", async () => {
    const { store, gateway } = rig(PAID);
    await expect(gateway().generate(request, run)).rejects.toBeInstanceOf(UnknownResultError);
    store.putJsonSync("unknown/e1/clips~other.json", { stage: "clips", refId: "other", at: "t" });
    await expect(withUnknownRetry(true, () => gateway().generate(request, { ...run, budgetCapMicros: 0 }))).rejects.toThrow();
    expect(await store.list("unknown/e1/")).toHaveLength(2);
    expect(calls).toHaveLength(1);
    await expect(withUnknownRetry(true, () => gateway().generate(request, run))).rejects.toBeInstanceOf(UnknownResultError);
    expect(calls).toHaveLength(2);
    expect(await store.list("unknown/e1/")).toContain("unknown/e1/clips~other.json");
    await expect(gateway().generate(request, run)).rejects.toBeInstanceOf(UnknownResultError);
    expect(calls).toHaveLength(2);
  });

  it("retrying another stage or failing to acquire the lock preserves an unknown item", async () => {
    const { h, store } = rig(PAID);
    const state = episode();
    const id = await h().seed(state);
    store.putJsonSync(`unknown/${id}/clips~s1-sh1.json`, { stage: "clips", refId: "s1-sh1", at: "t" });
    await withUnknownRetry(true, () => h().pipeline.run(id, { only: "voice" }));
    expect(await store.list(`unknown/${id}/`)).toContain(`unknown/${id}/clips~s1-sh1.json`);
    const { acquireLock } = await import("../src/lock.ts");
    const release = await acquireLock(store, id);
    await expect(withUnknownRetry(true, () => h().pipeline.run(id, { only: "clips" }))).rejects.toThrow();
    await release();
    expect(await store.list(`unknown/${id}/`)).toContain(`unknown/${id}/clips~s1-sh1.json`);
  });

  it("kayıt yanıt gövdesi taşımaz; silinince ücretli istek yeniden gider", async () => {
    const { store, gateway } = rig(PAID);
    await expect(gateway().generate(request, run)).rejects.toBeInstanceOf(UnknownResultError);
    const [key] = await store.list("unknown/e1/");
    expect(store.text(key!)).toContain("job-7");
    expect(store.text(key!)).not.toContain("SECRET-BODY");
    const blocked = await gateway().generate(request, run).catch((e: unknown) => e as UnknownResultError);
    expect(blocked).toBeInstanceOf(UnknownResultError);
    expect((blocked as Error).message).not.toContain("SECRET-BODY");
    expect(calls).toHaveLength(1);
    await forgetUnknown(store, "e1", { refIds: ["başka"] });
    await forgetUnknown(store, "e1", { stage: "clips" });
    expect(await hasUnknown(store, "e1")).toBe(true);
    await forgetUnknown(store, "e1", { stage: "voice", refIds: ["s1"] });
    expect(await retryUnknownArgs(store, "e1")).toEqual([]);
    await expect(gateway().generate(request, run)).rejects.toBeInstanceOf(UnknownResultError);
    expect(calls).toHaveLength(2);
  });

  it("fiyatı bilinmeyen ücretli sayılır; ücretsiz servis eskisi gibi yeniden dener", async () => {
    const unknown = rig({ unit: "unknown" });
    await unknown.gateway().generate(request, run).catch(() => {});
    await unknown.gateway().generate(request, run).catch(() => {});
    expect(calls).toHaveLength(1);
    calls.length = 0;
    const free = rig({ unit: "free" });
    for (let i = 0; i < 2; i++) await expect(free.gateway().generate(request, run)).rejects.toBeInstanceOf(SubmittedJobError);
    expect(calls).toHaveLength(2);
    expect(await hasUnknown(free.store, "e1")).toBe(false);
  });

  it("Stüdyo: 'Devam et' ve ilgili düğmeler CLI'ye bayrağı verir; yeniden çizim yalnız o çekimin kaydını siler", async () => {
    const { h, store } = rig(PAID);
    const state = episode();
    state.shots = [shot, { ...shot, id: "s1-sh2" }] as never;
    const id = await h().seed(state);
    const started: string[][] = [];
    const deps = { store, repo: new EpisodeRepo(store), isBusy: async () => false, startJob: async (_: string, __: string, args: string[]) => void started.push(args), cancelJob: () => {} };
    for (const stage of ["keyframes", "clips"]) for (const ref of ["s1-sh1", "s1-sh2"]) store.putJsonSync(`unknown/${id}/${stage}~${ref}.json`, {});
    await dispatchEpisodeAction(deps as never, id, { type: "resume" });
    await dispatchEpisodeAction(deps as never, id, { type: "motion-trial" });
    await dispatchEpisodeAction(deps as never, id, { type: "preview" });
    await dispatchEpisodeAction(deps as never, id, { type: "regenerate-concept" });
    for (const args of started) expect(args).toContain("--retry-unknown");
    await dispatchEpisodeAction(deps as never, id, { type: "redraw", shotIds: ["s1-sh1"] });
    expect((await store.list(`unknown/${id}/`)).sort()).toEqual([`unknown/${id}/clips~s1-sh2.json`, `unknown/${id}/keyframes~s1-sh2.json`]);
    expect(started.at(-1)).toEqual(["episode", "run", id]);
  });

  it("fotoğraf işinde 'Devam et' bayrağı verir", async () => {
    const { store } = rig(PAID);
    const repo = new ProjectRepo(store);
    const project = await repo.create("Foto");
    const work = await repo.createWork(project.id, "photo", PhotoWorkInput.parse({ prompt: "a cat", count: 1, budgetUsd: 5 }));
    store.putJsonSync(`unknown/${work.id}/generate~photo-1.json`, {});
    const started: string[][] = [];
    const deps = { store, providers: [], isBusy: async () => false, startJob: async (_: string, __: string, args: string[]) => void started.push(args) };
    await createOrResumeProjectWork(deps as never, project.id, { workId: work.id });
    expect(started).toEqual([["photo", "run", project.id, work.id, "--retry-unknown"]]);
  });
});

describe("elde kare varken", () => {
  it("yeniden çizimin sonucu gelmezse eldeki kare kalır, yeniden gönderilmez", async () => {
    const store = new MemStore();
    const ledger = new InMemoryLedger();
    const provider: ProviderAdapter = {
      ...lost(PAID),
      async generate(req) {
        calls.push(req.capability);
        if (calls.length > 1) throw new SubmittedJobError("sonuç yok", "job-8");
        return { files: [{ bytes: new TextEncoder().encode("kare"), mimeType: "image/png" }] };
      },
    };
    const h = harness({ store, ledger, gateway: new MediaGateway({ providers: [provider], store, ledger }) });
    inspectFails();
    const state = episode();
    state.input.qa = true;
    const id = await h.seed(state);
    await h.pipeline.run(id, { only: "keyframes" });
    expect((await h.load(id)).keyframes!["s1-sh1"]).toBeDefined();
    expect(calls).toHaveLength(2);
    await h.pipeline.run(id, { only: "keyframes" });
    expect(calls).toHaveLength(2);
  });
});
