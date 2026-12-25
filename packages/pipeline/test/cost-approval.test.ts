import { beforeEach, describe, expect, it, vi } from "vitest";
import { AGENT_ROLES, approvalCapUsd, costQuestion, msg, PhotoWorkInput, usd, type Capability, approveCard, CharacterWorkInput } from "@ys/core";
import { CostApprovalRequiredError, InMemoryLedger, MediaGateway, type PriceRule, type ProviderAdapter, type RouteChoice } from "@ys/media-gateway";
import { approveCost, EpisodeRepo } from "../src/actions.ts";
import { estimateEpisode, quoteRequest, remainingPaid } from "../src/estimate.ts";
import { characterWorkRunning } from "../src/character-jobs.ts";
import { CharacterRepository } from "../src/characters.ts";
import { CharacterWorkModule } from "../src/character-work.ts";
import { GameAssetWorkModule } from "../src/game-asset-work.ts";
import { enforceMaxBudget } from "../src/service-paths.ts";
import { approvalFor, costRequestOf, spendLimits } from "../src/cost-approval.ts";
import { dispatchEpisodeAction } from "../src/service.ts";
import { getInboxProject, ProjectRepo, runWork } from "../src/works.ts";
import { PhotoWorkModule } from "../src/photo.ts";
import { putSlotCard } from "./card-fixtures.ts";
import { approveWorkCost, handleProjectWorkAction, validateWorkCreateInput } from "../src/service-studio.ts";
import { onAgent, resetFakes } from "./pipeline-fakes.ts";
import { harness, makeState, MemStore, scene, SCRIPT, STYLE, type Harness } from "./pipeline-harness.ts";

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
 * Harcama onayı (plan §7.10): sınır ya da onay olmadan fiyatı bilinen ücretli bir sağlayıcı hiç çağrılmaz. Burada
 * ağ geçidi gerçektir, yalnız sağlayıcılar sahtedir; her çağrı sayılır. Para harcanmaz, ağa çıkılmaz.
 */

const calls: string[] = [];
beforeEach(() => {
  resetFakes();
  calls.length = 0;
});

function provider(id: string, price: PriceRule, o: { capabilities?: Capability[]; fail?: boolean; quality?: number; local?: boolean } = {}): ProviderAdapter {
  return {
    id,
    local: o.local ?? false,
    capabilities: o.capabilities ?? ["tts"],
    limits: { maxRefs: 4 },
    qualityPrior: o.quality ?? 0.8,
    price,
    async generate() {
      calls.push(id);
      if (o.fail) throw new Error(`${id} çöktü`);
      return { files: [{ bytes: new TextEncoder().encode(`${id}-${calls.length}`), mimeType: o.capabilities ? "image/png" : "audio/mpeg" }] };
    },
  };
}

const PAID: PriceRule = { unit: "per_output", usd: 0.2 };
// Seslendirme karakter başına fiyatlanır: iki sahne 10 + 13 karakter = 1,00 + 1,30 $.
const paid = () => provider("p:paid", { unit: "per_1k_chars", usd: 100 });
const free = () => provider("p:free", { unit: "free" });
const unknown = () => provider("p:unknown", { unit: "unknown" });

/** Seslendirme aşamasına hazır bölüm; gerçek ağ geçidiyle. Varsayılan: sınır yok, onay yok. */
function episode(providers: ProviderAdapter[], o: { budgetUsd?: number; routing?: (c: Capability) => RouteChoice | undefined } = {}) {
  const store = new MemStore();
  const ledger = new InMemoryLedger();
  const gateway = new MediaGateway({ providers, store, ledger, ...(o.routing ? { routing: o.routing } : {}) });
  const h = harness({ store, ledger, gateway });
  const state = makeState(
    { budgetUsd: o.budgetUsd },
    // Sahne metinleri farklı: aynı metin önbellekten gelir, ikinci çağrı sayılmazdı.
    { style: STYLE, script: { ...SCRIPT, scenes: [scene("s1", "bir iki üç"), scene("s2", "dört beş altı")] }, done: { style: "t", story: "t", script: "t", cast: "t", concept: "t" }, approvals: { script: "approved", concept: "approved", preview: "approved" } },
  );
  return { h, ledger, store, state, voice: async (id: string) => h.pipeline.run(id, { only: "voice" }) };
}

const actionDeps = (store: MemStore) => ({ store, repo: new EpisodeRepo(store), isBusy: async () => false, startJob: vi.fn(async () => ({})), cancelJob: () => {} });

const approve = async (h: Harness, id: string) => {
  const state = await h.load(id);
  approveCost(state, state.costRequest!.usd);
  await h.pipeline.save(state);
};

describe("harcama onayının hesabı", () => {
  it("sınır yazılmışsa o geçerlidir; yoksa onayın tavanı; ikisi de yoksa hiçbiri", () => {
    expect(spendLimits(3, { usd: 1, at: "x" })).toEqual({ budgetCapMicros: usd(3) });
    expect(spendLimits(undefined, { usd: 0.4, at: "x", spentUsd: 1 })).toEqual({ approvalCapMicros: usd(1.5) });
    expect(spendLimits(undefined, undefined)).toEqual({});
  });

  it("tavan 1,25 kat, sente yukarı; soru en az durdurulan çağrı kadar", () => {
    const request = costRequestOf(new CostApprovalRequiredError("p:paid", "tts", usd(0.333), usd(0.1), undefined, ["p:unknown"]), { usd: 0.01, unknownProviders: ["p:unknown", "q"] });
    expect(request).toMatchObject({ usd: 0.34, spentUsd: 0.1, ceilingUsd: 0.43, providerId: "p:paid", unknownProviders: ["p:unknown", "q"] });
    expect(approvalCapUsd({ usd: request.usd, at: "x", spentUsd: request.spentUsd })).toBeCloseTo(0.53);
  });

  it("bekleyen soru yoksa ya da tutar değiştiyse onay yazılmaz", () => {
    const request = { usd: 0.4, at: "x", spentUsd: 0, providerId: "p", ceilingUsd: 0.5, unknownProviders: [] };
    expect(() => approvalFor(undefined, request)).toThrow();
    expect(() => approvalFor("cost", undefined)).toThrow();
    expect(() => approvalFor("cost", request, 0.39)).toThrow();
    expect(approvalFor("cost", request, 0.4)).toMatchObject({ usd: 0.4, spentUsd: 0 });
    expect(approvalFor("cost", request)).toMatchObject({ usd: 0.4 });
  });
});

describe("eski kayıttaki harcama sorusu", () => {
  it("çekim listesi olmayan klip sorusu onaylanır: kayıttaki hareketli çekimler yazılır", () => {
    const state = makeState({ budgetUsd: undefined }, {
      waitingFor: "cost",
      shots: [{ id: "a", kind: "ai_clip" }, { id: "b", kind: "still_motion" }] as never,
      costRequest: { usd: 0.4, at: "t", spentUsd: 0, providerId: "p", ceilingUsd: 0.5, unknownProviders: [], clips: { shots: 2, moving: 1 } },
    });
    approveCost(state, { usd: 0.4 });
    expect(state.costApproval).toMatchObject({ clips: true, clipShots: ["a"] });
  });
});

describe("bölüm: sınır yazılmamış", () => {
  it("ücretli sağlayıcı onaysız hiç çağrılmaz; devam ettirmek ve baştan almak da çağırmaz; onaydan sonra bir kez sorulmuş olur", async () => {
    const { h, state, voice, ledger } = episode([paid()]);
    const id = await h.seed(state);

    await voice(id);
    let now = await h.load(id);
    expect(calls).toEqual([]);
    expect(ledger.entries.filter((e) => e.capability !== "llm")).toEqual([]);
    expect(now.waitingFor).toBe("cost");
    expect(now.costRequest).toMatchObject({ providerId: "p:paid", spentUsd: 0, retry: ["episode", "run", id, "--only", "voice"] });
    expect(now.costRequest!.usd).toBeCloseTo(2.3);

    // Aynı işi yeniden çalıştırmak (devam ettirme) ve aşamayı baştan almak onay yerine geçmez.
    await h.pipeline.run(id, { only: "voice" });
    await h.pipeline.run(id, { from: "voice", until: "voice" });
    expect(calls).toEqual([]);

    await approve(h, id);
    await voice(id);
    now = await h.load(id);
    expect(calls).toEqual(["p:paid", "p:paid"]); // sahne başına bir çağrı, yeni soru yok
    expect(now.waitingFor).toBeUndefined();
    expect(now.done.voice).toBeTruthy();
    expect(now.costApproval!.usd).toBeCloseTo(2.3);
  });

  it("onaylanan tavanı aşacak çağrı yapılmaz, yeniden sorulur", async () => {
    const { h, state, voice } = episode([paid()]);
    state.costApproval = { usd: 1, at: "x" };
    const id = await h.seed(state);
    await voice(id);
    const now = await h.load(id);
    expect(calls).toEqual(["p:paid"]); // ikinci sahne tavanı (1,25) aşardı
    expect(now.waitingFor).toBe("cost");
    expect(now.costRequest!.spentUsd).toBeCloseTo(1);
  });

  it("onay sorulurken bayat tutar onaylanamaz", async () => {
    const { h, state, voice } = episode([paid()]);
    const id = await h.seed(state);
    await voice(id);
    const now = await h.load(id);
    expect(() => approveCost(now, now.costRequest!.usd + 0.01)).toThrow();
    expect(now.costApproval).toBeUndefined();
  });

  it("tutarı aynı, servisi başka olan soru görülen sorunun onayıyla geçmez; hiçbir şey yazılmaz", async () => {
    const { h, store, state, voice } = episode([unknown()]);
    const id = await h.seed(state);
    await voice(id);
    const seen = costQuestion((await h.load(id)).costRequest!);
    // Ekrandaki soru A iken kayıttaki soru B oldu (ikisi de 0 $).
    await new EpisodeRepo(store).update(id, (s) => {
      s.costRequest = { ...s.costRequest!, providerId: "p:other", unknownProviders: ["p:other"] };
    });
    const before = await store.get(`episodes/${id}/state.json`);
    const deps = actionDeps(store);
    await expect(dispatchEpisodeAction(deps, id, { type: "approve-cost", usd: 0, question: seen })).rejects.toMatchObject({ text: msg("err.cost.changed"), ysHttpStatus: 409 });
    expect(await store.get(`episodes/${id}/state.json`)).toEqual(before);
    expect(deps.startJob).not.toHaveBeenCalled();
    // Güncel soru okununca onaylanır.
    await dispatchEpisodeAction(deps, id, { type: "approve-cost", usd: 0, question: costQuestion((await h.load(id)).costRequest!) });
    expect((await h.load(id)).costApproval!.unpriced).toEqual(["p:other"]);
  });

  it("kapsamı (aşama, çekimler) ya da harcanmışı değişen soru başka sorudur; sorulma anı kimliği değiştirmez", () => {
    const request = { usd: 1, at: "x", spentUsd: 0, providerId: "a", ceilingUsd: 1.25, unknownProviders: ["b", "c"], stage: "clips", clips: { shots: 2, moving: 1 }, shots: ["s1-sh1"] };
    const seen = costQuestion(request);
    for (const other of [{ stage: "voice" }, { shots: ["s1-sh2"] }, { spentUsd: 0.5 }, { clips: { shots: 3, moving: 1 } }, { trial: true }, { clipUpperUsd: 2 }, { providerId: "z" }, { unknownProviders: ["b"] }, { usd: 2 }]) {
      expect(costQuestion({ ...request, ...other })).not.toBe(seen);
    }
    expect(costQuestion({ ...request, at: "y", unknownProviders: ["c", "b"] })).toBe(seen);
    expect(() => approvalFor("cost", { ...request, usd: 1 }, { usd: 1, question: seen })).not.toThrow();
    expect(() => approvalFor("cost", request, { question: "eski" })).toThrow();
  });

  it("kimlik göndermeyen istemci ve aşaması yazılmamış eski soru onaylanabilir", async () => {
    const { h, store, state, voice } = episode([paid()]);
    const id = await h.seed(state);
    await voice(id);
    await new EpisodeRepo(store).update(id, (s) => { delete s.costRequest!.stage; });
    const request = (await h.load(id)).costRequest!;
    await dispatchEpisodeAction(actionDeps(store), id, { type: "approve-cost", question: costQuestion(request) });
    expect((await h.load(id)).costApproval).toMatchObject({ usd: request.usd });
  });

  it("ücretsiz iş hiç sormaz", async () => {
    const { h, state, voice } = episode([free()]);
    const id = await h.seed(state);
    await voice(id);
    expect(calls).toHaveLength(2);
    expect((await h.load(id)).waitingFor).toBeUndefined();
  });

  it("fiyat bildirmeyen servis ilk çağrıdan önce sorar, sınır yazılmış olsa da; onay işte bir kez yeter", async () => {
    for (const budgetUsd of [undefined, 5]) {
      calls.length = 0;
      const { h, state, voice } = episode([unknown()], { budgetUsd });
      const id = await h.seed(state);
      await voice(id);
      let now = await h.load(id);
      expect(calls).toEqual([]);
      expect(now.costRequest).toMatchObject({ providerId: "p:unknown", usd: 0, unknownProviders: ["p:unknown"] });
      await approve(h, id);
      await voice(id);
      now = await h.load(id);
      expect(calls).toEqual(["p:unknown", "p:unknown"]);
      expect(now.waitingFor).toBeUndefined();
      expect(now.costApproval!.unpriced).toEqual(["p:unknown"]);
    }
  });

  it("video içindeki resimler de sorar; onaydan sonra devam edince çizilir", async () => {
    const store = new MemStore();
    const gateway = new MediaGateway({ providers: [provider("p:unknown", { unit: "unknown" }, { capabilities: ["t2i", "i2i_multiref"] })], store, ledger: new InMemoryLedger() });
    const h = harness({ store, gateway });
    const cast = { characters: [], locations: [{ id: "l1", name: "Sokak", visualDescription: "dar sokak", scenes: ["s1"] }] };
    const id = await h.seed(makeState({ budgetUsd: undefined, motionMode: "still" }, { style: STYLE, script: SCRIPT, cast, done: { style: "t", story: "t", script: "t", cast: "t" }, approvals: { script: "approved" } }));
    await h.pipeline.run(id, { only: "concept" });
    expect(calls).toEqual([]);
    expect((await h.load(id)).costRequest).toMatchObject({ providerId: "p:unknown", usd: 0 });
    await approve(h, id);
    await h.pipeline.run(id, { only: "concept" });
    expect(calls).toEqual(["p:unknown", "p:unknown"]);
    expect((await h.load(id)).waitingFor).toBeUndefined();
  });

  it("eski işin yazılı sınırı onaydır: sorulmaz, sınırı aşan çağrı yapılmaz", async () => {
    const ok = episode([paid()], { budgetUsd: 5 });
    const id = await ok.h.seed(ok.state);
    await ok.voice(id);
    expect(calls).toHaveLength(2);
    expect((await ok.h.load(id)).waitingFor).toBeUndefined();

    calls.length = 0;
    const tight = episode([paid()], { budgetUsd: 0.5 });
    const second = await tight.h.seed(tight.state);
    await expect(tight.voice(second)).rejects.toThrow();
    expect(calls).toEqual([]);
  });

  it("yedeğe geçiş de onaysız ücretli çağrı yapmaz", async () => {
    const gateway = new MediaGateway({
      providers: [provider("p:free", { unit: "free" }, { fail: true }), paid()],
      store: new MemStore(),
      ledger: new InMemoryLedger(),
      routing: () => ({ order: ["p:free", "p:paid"] }),
    });
    await expect(
      gateway.generate({ capability: "tts", quality: "standard", text: "a" } as never, { policy: { tier: "economy" }, episodeId: "e" }),
    ).rejects.toBeInstanceOf(CostApprovalRequiredError);
    expect(calls).toEqual(["p:free"]);
  });

  it("seslendirme sağlayıcısı görev sırasından seçilir; sırada olmayan hiç denenmez", async () => {
    const { h, state, voice } = episode([provider("p:other", { unit: "free" }, { quality: 0.99 }), provider("p:listed", { unit: "free" }, { quality: 0.1 })], {
      routing: () => ({ order: ["p:listed"] }),
    });
    const id = await h.seed(state);
    await voice(id);
    expect(calls).toEqual(["p:listed", "p:listed"]);
  });

  it("'Olmazsa denenecek' listesindeki ücretli servis de onaysız çağrılmaz", async () => {
    const store = new MemStore();
    const gateway = new MediaGateway({
      providers: [provider("p:free", { unit: "free" }, { fail: true }), paid()],
      store,
      ledger: new InMemoryLedger(),
      routing: () => ({ autoPaidFallback: true }),
    });
    await expect(
      gateway.generate({ capability: "tts", quality: "standard", text: "a" } as never, { policy: { tier: "economy" }, fallbackProviderIds: ["p:paid"], episodeId: "e" }),
    ).rejects.toBeInstanceOf(CostApprovalRequiredError);
    expect(calls).not.toContain("p:paid");
  });
});

describe("medya işi (fotoğraf): sınır yazılmamış", () => {
  async function photo() {
    const store = new MemStore();
    const ledger = new InMemoryLedger();
    const gateway = new MediaGateway({ providers: [provider("p:paid", PAID, { capabilities: ["t2i"] })], store, ledger });
    const repo = new ProjectRepo(store);
    const project = await repo.create("Onaysız");
    const work = await repo.createWork(project.id, "photo", PhotoWorkInput.parse({ prompt: "Bir sandalye" }));
    const run = async () => runWork(store, (await repo.getWork(project.id, work.id))!, PhotoWorkModule({ store, gateway }));
    return { store, repo, project, work, run, load: async () => (await repo.getWork(project.id, work.id))! };
  }

  it("durur ve sorar; devam ettirmek ücretli çağrı yapmaz; onaydan sonra bir kez çağırır ve sormaz", async () => {
    const p = await photo();
    await p.run();
    let now = await p.load();
    expect(calls).toEqual([]);
    expect(now.waitingFor).toBe("cost");
    expect(now.costRequest).toMatchObject({ providerId: "p:paid", usd: 0.2, ceilingUsd: 0.25 });

    await p.run();
    expect(calls).toEqual([]);

    await expect(approveWorkCost(p.store, p.project.id, p.work.id, 0.19)).rejects.toThrow();
    await approveWorkCost(p.store, p.project.id, p.work.id, 0.2);
    await p.run();
    now = await p.load();
    expect(calls).toEqual(["p:paid"]);
    expect(now.waitingFor).not.toBe("cost");
    expect(now.input.costApproval).toMatchObject({ usd: 0.2 });
  });

  it("projesiz üretim de onaysız ve sınırsız ücretli sağlayıcıyı çağırmaz", async () => {
    const store = new MemStore();
    const gateway = new MediaGateway({ providers: [provider("p:paid", PAID, { capabilities: ["t2i"] })], store, ledger: new InMemoryLedger() });
    const repo = new ProjectRepo(store);
    const inbox = await getInboxProject(store);
    const work = await repo.createWork(inbox.id, "photo", PhotoWorkInput.parse({ prompt: "Bir sandalye" }));
    const run = async () => runWork(store, (await repo.getWork(inbox.id, work.id))!, PhotoWorkModule({ store, gateway }));
    await run();
    await run();
    expect(calls).toEqual([]);
    expect((await repo.getWork(inbox.id, work.id))!.waitingFor).toBe("cost");
    await approveWorkCost(store, inbox.id, work.id, 0.2);
    await run();
    expect(calls).toEqual(["p:paid"]);
  });

  it("işte de görülen soru değiştiyse onay yazılmaz", async () => {
    const p = await photo();
    await p.run();
    const seen = costQuestion((await p.load()).costRequest!);
    expect((await p.load()).costRequest!.stage).toBe("generate");
    const changed = await p.load();
    changed.costRequest = { ...changed.costRequest!, providerId: "p:other" };
    await p.repo.saveWork(changed);
    const before = await p.load();
    const deps = { store: p.store, getJob: () => undefined, startJob: vi.fn(async () => ({})) };
    await expect(handleProjectWorkAction(deps, p.project.id, p.work.id, { action: "approve-cost", usd: 0.2, question: seen })).rejects.toMatchObject({ text: msg("err.cost.changed"), ysHttpStatus: 409 });
    expect(await p.load()).toEqual(before);
    expect(deps.startJob).not.toHaveBeenCalled();
    await handleProjectWorkAction(deps, p.project.id, p.work.id, { action: "approve-cost", usd: 0.2, question: costQuestion(before.costRequest!) });
    expect((await p.load()).input.costApproval).toMatchObject({ usd: 0.2 });
  });

  it("bekleyen soru yokken onay reddedilir; olmayan iş bulunamaz", async () => {
    const p = await photo();
    await expect(approveWorkCost(p.store, p.project.id, p.work.id)).rejects.toThrow();
    await expect(approveWorkCost(p.store, p.project.id, "yok")).rejects.toMatchObject({ ysHttpStatus: 404 });
    expect(calls).toEqual([]);
  });

  it("onaydan sonra iş başlatılamazsa onay kalır ve hata olduğu gibi yükselir", async () => {
    const p = await photo();
    await p.run();
    const deps = { store: p.store, getJob: () => undefined, startJob: async () => { throw "başlatılamadı"; } };
    await expect(handleProjectWorkAction(deps, p.project.id, p.work.id, { action: "approve-cost" })).rejects.toBe("başlatılamadı");
    expect((await p.load()).input.costApproval).toMatchObject({ usd: 0.2 });
  });

  it("kalan çağrı sayısını bilmeyen iş türünde durdurulan çağrının tutarı sorulur", async () => {
    const p = await photo();
    const { paidCalls: _count, ...module } = PhotoWorkModule({ store: p.store, gateway: new MediaGateway({ providers: [provider("p:paid", PAID, { capabilities: ["t2i"] })], store: p.store, ledger: new InMemoryLedger() }) });
    await runWork(p.store, await p.load(), module);
    expect((await p.load()).costRequest).toMatchObject({ usd: 0.2 });
    expect(calls).toEqual([]);
  });
});

describe("medya işleri: fiyat bildirmeyen servis", () => {
  const images = (id: string) => provider(id, { unit: "unknown" }, { capabilities: ["t2i", "i2i_multiref"] });
  type Kind = "photo" | "character" | "character-stepped" | "game-asset";

  async function setup(kind: Kind) {
    const store = new MemStore();
    const repo = new ProjectRepo(store);
    const project = await repo.create("Fiyatsız");
    onAgent("assetGuess", () => ({ guess: "Mina", confidence: 9 }));
    onAgent("assetGate", () => ({ recognizable: 9, fidelity: 9, limbs: null, defects: [] }));
    let work;
    if (kind === "photo") work = await repo.createWork(project.id, "photo", PhotoWorkInput.parse({ prompt: "Bir sandalye" }));
    else if (kind === "game-asset") work = await repo.createWork(project.id, "game-asset", validateWorkCreateInput("game-asset", project.id, { projectId: project.id, assetType: "item", names: ["kılıç"], count: 1, styleDescription: "piksel", budgetUsd: 5 }, [images("p:unknown")]));
    else {
      const { id } = await putSlotCard(store, "Mina", [{ id: "front", color: "#c33" }]);
      work = await repo.createWork(project.id, "character", CharacterWorkInput.parse({ characterId: id, ...(kind === "character-stepped" ? { slots: ["right"] } : {}) }));
    }
    const load = async () => (await repo.getWork(project.id, work.id))!;
    const run = async (serviceId = "p:unknown") => {
      const gateway = new MediaGateway({ providers: [images(serviceId)], store, ledger: new InMemoryLedger() });
      const module = kind === "photo" ? PhotoWorkModule({ store, gateway }) : kind === "game-asset" ? GameAssetWorkModule({ store, gateway }) : CharacterWorkModule({ store, gateway });
      // Sahte baytlar resim işleme adımlarında düşebilir; burada yalnız ağ çağrısı sayılır.
      await runWork(store, await load(), module).catch(() => {});
    };
    return { store, project, work, load, run };
  }

  it.each(["photo", "character", "character-stepped", "game-asset"] as Kind[])("%s: ilk çağrıdan önce sorar; onaydan sonra çizer", async (kind) => {
    const w = await setup(kind);
    await w.run();
    await w.run();
    let now = await w.load();
    expect(calls).toEqual([]);
    expect(now.waitingFor).toBe("cost");
    expect(now.costRequest).toMatchObject({ providerId: "p:unknown", usd: 0, unknownProviders: ["p:unknown"] });
    await approveWorkCost(w.store, w.project.id, w.work.id, 0);
    await w.run();
    now = await w.load();
    expect(calls.length).toBeGreaterThan(0);
    expect(new Set(calls)).toEqual(new Set(["p:unknown"]));
    expect(now.waitingFor).not.toBe("cost");
    expect(now.input.costApproval).toMatchObject({ unpriced: ["p:unknown"] });
  });

  it("yeni bir fiyatsız servis yeniden sorar; onaylar birikir", async () => {
    const w = await setup("photo");
    await w.run();
    await approveWorkCost(w.store, w.project.id, w.work.id);
    await w.run("p:other");
    expect(calls).toEqual([]);
    expect((await w.load()).costRequest).toMatchObject({ providerId: "p:other" });
    await approveWorkCost(w.store, w.project.id, w.work.id);
    expect((await w.load()).input.costApproval).toMatchObject({ unpriced: ["p:unknown", "p:other"] });
  });

  it("yalnız fiyatsız servis soran onay önceki tavanı küçültmez", () => {
    const request = { usd: 0, at: "x", spentUsd: 0.2, providerId: "u", ceilingUsd: 0, unknownProviders: ["u"] };
    const previous = { usd: 2, at: "x", spentUsd: 0, unpriced: ["a"] };
    expect(approvalFor("cost", request, 0, previous)).toMatchObject({ usd: 2, spentUsd: 0, unpriced: ["a", "u"] });
    expect(approvalFor("cost", request, 0, { usd: 0, at: "x" })).toMatchObject({ usd: 0, spentUsd: 0.2, unpriced: ["u"] });
    expect(spendLimits(3, previous)).toEqual({ budgetCapMicros: usd(3), approvedUnpriced: ["a"] });
  });
});

describe("sınır zorunluluğu (MCP)", () => {
  const providers = [provider("p:paid", PAID, { capabilities: ["t2i", "i2i_multiref"] })];

  it("sınır yazılmamış işi reddeder; Stüdyo yolunda kabul eder", () => {
    const photo = { prompt: "Bir sandalye" };
    expect(() => validateWorkCreateInput("photo", "p1", photo, providers, 5, true)).toThrow();
    expect(validateWorkCreateInput("photo", "p1", photo, providers, 5)).toMatchObject(photo);
    const asset = { projectId: "p1", assetType: "item", names: ["kılıç"], count: 1, styleDescription: "piksel" };
    expect(() => validateWorkCreateInput("game-asset", "p1", asset, providers, 5, true)).toThrow(/sınır|limit/i);
    expect(validateWorkCreateInput("game-asset", "p1", { ...asset, costApproval: { usd: 9, at: "x" } }, providers)).not.toHaveProperty("costApproval");
  });
});

describe("kalan ücretli medya: döküm ve anlatım sesi", () => {
  const gateway = (...providers: ProviderAdapter[]) => ({ providers, routeOf: async () => undefined });
  const stt = () => provider("p:stt", { unit: "per_second", usd: 0.01 }, { capabilities: ["stt"] });
  const speech = (capability: "tts" | "tts_timestamps", price: PriceRule = { unit: "per_1k_chars", usd: 1 }) => provider(`p:${capability}`, price, { capabilities: [capability] });
  const stateOf = (input: object, extra: object = {}) => makeState(input as never, extra as never);

  it("YouTube: döküm istendiyse ve yapılmadıysa sorulur", async () => {
    const video = { youtube: { video: { audio: true, durationMs: 100_000 } } };
    expect((await remainingPaid(stateOf({ youtube: { url: "u" } }, video), gateway(stt()))).usd).toBeCloseTo(1);
    expect((await remainingPaid(stateOf({ youtube: { url: "u", transcribe: false } }, video), gateway(stt()))).usd).toBe(0);
    expect((await remainingPaid(stateOf({ youtube: { url: "u" } }, {}), gateway(stt()))).usd).toBe(0);
  });

  it("kendi görüntüsü: taranmamış sesli kaynağın dökümü ve anlatım; fiyat bildirmeyen servis adıyla döner", async () => {
    const footage = {
      transcribe: true,
      narration: true,
      sources: [
        { id: "f1", audio: true, durationMs: 10_000 },
        { id: "f2", audio: false, durationMs: 10_000 },
        { id: "f3", audio: true, durationMs: 10_000 },
      ],
    };
    const state = stateOf({ footage, lang: "xx-YY", targetSec: 60 }, { footageScan: { f3: {} } });
    // Zaman damgalı ses sağlayıcısı yoksa düz seslendirmeyle tahmin edilir: 60 sn x 140 kelime.
    const plain = await remainingPaid(state, gateway(stt(), speech("tts")));
    expect(plain.usd).toBeGreaterThan(0.1);
    const unpriced = await remainingPaid(state, gateway(stt(), speech("tts", { unit: "unknown" })));
    expect(unpriced).toEqual({ usd: expect.closeTo(0.1), unknownProviders: ["p:tts"] });
    expect(await remainingPaid(stateOf({ footage: { sources: [] } }), gateway(stt()))).toEqual({ usd: 0, unknownProviders: [] });
    // Seslendirme sağlayıcısı hiç yoksa tahmine bir şey eklenmez.
    expect((await remainingPaid(state, gateway(stt()))).usd).toBeCloseTo(0.1);
  });

  it("hareketli grafik: anlatım metninden hesaplanır; sesi biten sorulmaz", async () => {
    const input = { motion: { narration: true } };
    const script = { ...SCRIPT, scenes: [scene("s1", "x".repeat(1000))] };
    expect((await remainingPaid(stateOf(input, { script }), gateway(speech("tts_timestamps")))).usd).toBeCloseTo(1);
    expect((await remainingPaid(stateOf(input, { script, done: { voice: "t" } }), gateway(speech("tts_timestamps")))).usd).toBe(0);
  });
});

describe("tahmin: aday yoksa nedeni, bilinen tutar yoksa boş", () => {
  const request = { capability: "tts", quality: "standard", text: "a" } as never;

  it("sabit ana servis yokken ücretli iş yedeğini yalnız ayar açıksa tahmine katar", () => {
    const pinned = { capability: "tts", quality: "standard", text: "a", providerId: "missing" } as never;
    const context = { providers: [paid()], routing: () => ({ order: [] }) };
    expect(quoteRequest(context, pinned, { tier: "economy" }, ["p:paid"]).top).toBeUndefined();
    expect(quoteRequest({ ...context, routing: () => ({ allowPaidFallback: true }) }, pinned, { tier: "economy" }, ["p:paid"]).top?.adapter.id).toBe("p:paid");
  });

  it("sıradaki servisler bağlı değilse bunu söyler", () => {
    const quote = quoteRequest({ providers: [paid()], routing: () => ({ order: [] }) }, request, { tier: "economy" });
    expect(quote.top).toBeUndefined();
    expect(JSON.stringify(quote.reason)).toContain("gw.noSelected");
  });

  it("yalnız fiyat bildirmeyen servis varsa toplam $0 yazılmaz", () => {
    const models = Object.fromEntries(Object.keys(AGENT_ROLES).map((role) => [role, "acp:agy:x"]));
    const providers = [provider("p:unknown", { unit: "unknown" }, { capabilities: ["t2i", "i2i_multiref", "tts", "tts_timestamps", "i2v"] })];
    const estimate = estimateEpisode(makeState(), { providers, latency: {}, models });
    expect(estimate).toMatchObject({ usd: null, totalUsd: 0, priceKnown: false, unknownProviders: ["p:unknown"] });
  });
});

describe("iş türlerinin kalan ücretli çağrı sayısı", () => {
  const work = (input: object, extra: object = {}) => ({ input, ...extra }) as never;

  it("karakter: üretilmemiş görünüm kadar", () => {
    const module = CharacterWorkModule({} as never);
    const all = module.paidCalls!(work({}));
    expect(all).toBeGreaterThan(1);
    expect(module.paidCalls!(work({ generatedCount: 2 }))).toBe(all - 2);
  });

  it("oyun görseli: bitmemiş öğe kadar", () => {
    const module = GameAssetWorkModule({} as never);
    expect(module.paidCalls!(work({ count: 4 }))).toBe(4);
    expect(module.paidCalls!(work({ count: 4 }, { items: [{ status: "done" }, { status: "review" }, { status: "failed" }] }))).toBe(2);
  });

  it("fotoğraf: çözülen istem eksi geçen çıktı", () => {
    const module = PhotoWorkModule({} as never);
    expect(module.paidCalls!(work({}))).toBe(1);
    expect(module.paidCalls!(work({ resolvedPrompts: ["a", "b", "c"] }))).toBe(3);
    const output = { index: 0, prompt: "a", fileKey: "k", mimeType: "image/png", providerId: "p", costMicros: 0, cacheHit: false };
    expect(module.paidCalls!(work({ resolvedPrompts: ["a", "b", "c"], photoOutputs: [output, { ...output, index: 1, passed: false }] }))).toBe(2);
  });
});

describe("karakter işi: onay beklerken kart ve kilit", () => {
  it("beklerken kart ve onayı durur, kilit boştadır; onaydan sonra çizerken kilitli, yeni görsel kart onayını düşürür", async () => {
    const store = new MemStore();
    const characters = new CharacterRepository(store);
    const { id, ids } = await putSlotCard(store, "Mina", [{ id: "front", color: "#c33" }]);
    const approved = await characters.updateIdentityCard(id, (card) => approveCard(card, "2026-12-22T00:00:00.000Z"));
    onAgent("assetGuess", () => ({ guess: "Mina", confidence: 9 }));
    onAgent("assetGate", () => ({ recognizable: 9, fidelity: 9, limbs: null, defects: [] }));
    const running: boolean[] = [];
    const paidImage = provider("p:paid", PAID, { capabilities: ["t2i", "i2i_multiref"] });
    const gateway = new MediaGateway({
      providers: [{ ...paidImage, async generate(...args: Parameters<ProviderAdapter["generate"]>) {
        running.push(await characterWorkRunning(store, id));
        return paidImage.generate(...args);
      } }],
      store,
      ledger: new InMemoryLedger(),
    });
    const repo = new ProjectRepo(store);
    const project = await repo.create("Onaylı kart");
    const work = await repo.createWork(project.id, "character", CharacterWorkInput.parse({ characterId: id }));
    const load = async () => (await repo.getWork(project.id, work.id))!;
    const run = async () => runWork(store, await load(), CharacterWorkModule({ store, gateway }));

    await run();
    const waiting = await load();
    expect(calls).toEqual([]);
    expect(waiting.waitingFor).toBe("cost");
    expect(await characterWorkRunning(store, id)).toBe(false);
    expect(await characters.getIdentityCard(id)).toEqual(approved);

    await approveWorkCost(store, project.id, work.id, waiting.costRequest!.usd);
    await run();
    expect((await load()).waitingFor).not.toBe("cost");
    expect(running.length).toBeGreaterThan(0);
    expect(running.every(Boolean)).toBe(true);
    expect(await characterWorkRunning(store, id)).toBe(false);
    const card = (await characters.getIdentityCard(id))!;
    expect(card.views.front).toBe(ids.front);
    expect(card.slots!.length).toBeGreaterThan(1);
    expect(card.approvedAt).toBeUndefined();
    expect(card.status).toBe("draft");
  });
});

describe("azami sınır (MCP)", () => {
  it("azami tanımlıysa sınırsız iş reddedilir", () => {
    expect(() => enforceMaxBudget(undefined, 5)).toThrow();
    expect(() => enforceMaxBudget(6, 5)).toThrow();
    expect(() => enforceMaxBudget(5, 5)).not.toThrow();
    expect(() => enforceMaxBudget(undefined, undefined)).not.toThrow();
  });
});
