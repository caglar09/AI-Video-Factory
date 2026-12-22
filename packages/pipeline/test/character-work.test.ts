import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { CharacterWorkInput, msg, withCardSlots } from "@ys/core";
import { InMemoryLedger, MediaGateway, NoProviderError, type ProviderAdapter } from "@ys/media-gateway";
import { FsAssetStore } from "@ys/storage";
import { CharacterWorkModule } from "../src/character-work.ts";
import { CharacterRepository } from "../src/characters.ts";
import { updateLinks } from "../src/members.ts";
import { addGalleryItem, listGallery, ProjectRepo, runWork } from "../src/works.ts";
import { putSlotCard } from "./card-fixtures.ts";

const guessAgent = vi.hoisted(() => vi.fn(async () => ({ data: { guess: "Mina portrait", confidence: 9 }, name: "asset-guess", model: "fake", costUsd: 0.01, durationMs: 1 })));
const gateAgent = vi.hoisted(() => vi.fn(async (input?: { references?: unknown[] }) => ({ data: { recognizable: 8, fidelity: input?.references?.length ? 8 : null, limbs: null as number | null, defects: [] as string[] }, name: "asset-gate", model: "fake", costUsd: 0.01, durationMs: 1 })));
const FakeAgentError = vi.hoisted(() => class FakeAgentError extends Error { costUsd = 0.02; model = "fake"; agent = "asset-guess"; });
vi.mock("@ys/agents", () => ({ AgentError: FakeAgentError, assetGuess: guessAgent, assetGate: gateAgent }));

const store = () => new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-character-work-")));

describe("character identity work", () => {
  it("generates the approved 3+4+4 card with gateway refs and keeps it draft pending approval", async () => {
    const s = store();
    const projectRepo = new ProjectRepo(s);
    const project = await projectRepo.create("Identity");
    const character = await new CharacterRepository(s).create({ name: "Mina", description: "Short dark hair, blue jacket", distinctive: ["silver earrings"] });
    let sequence = 0;
    const generate = vi.fn(async (request: { capability: string; refs?: unknown[] }, run: { budgetCapMicros?: number; policy: { allow?: string[] } }) => {
      void request; void run;
      const key = `assets/identity/${sequence++}.png`;
      await s.put(key, new Uint8Array([sequence]));
      return { providerId: "fake:image", costMicros: 0, priceKnown: false as const, cacheHit: false, files: [{ key, uri: key, mimeType: "image/png" }] };
    });
    const work = await projectRepo.createWork(project.id, "character", CharacterWorkInput.parse({ characterId: character.id, budgetUsd: 2, providerId: "fake:image" }));
    const onAgentResult = vi.fn();
    const module = CharacterWorkModule({ store: s, gateway: { generate } as unknown as Pick<MediaGateway, "generate">, onAgentResult });
    await runWork(s, work, module);
    const card = await new CharacterRepository(s).getIdentityCard(character.id);
    expect(card).toMatchObject({ status: "draft", views: { front: expect.any(String), side: expect.any(String), back: expect.any(String) } });
    expect(card?.expressions).toHaveLength(4);
    expect(card?.poses).toHaveLength(4);
    expect((await listGallery(s, { kind: "character", projectId: project.id }))[0]!.priceKnown).toBe(false);
    expect(generate).toHaveBeenCalledTimes(11);
    expect(generate.mock.calls[0]![0].capability).toBe("t2i");
    expect(generate.mock.calls[0]![1].budgetCapMicros).toBe(2_000_000);
    expect(generate.mock.calls[0]![1].policy.allow).toEqual(["fake:image"]);
    expect(generate.mock.calls[1]![0]).toMatchObject({ capability: "i2i_multiref", refs: [expect.any(Object)] });
    expect(await listGallery(s, { kind: "character", projectId: project.id, characterId: character.id })).toHaveLength(11);
    await module.stages.generate!(work, { signal: undefined });
    await module.stages.identity!(work, { signal: undefined });
    expect(onAgentResult).toHaveBeenCalledTimes(22);
    expect(generate).toHaveBeenCalledTimes(11);
  });

  it.each([
    ["a single-reference provider", async () => 1, 1],
    ["an unlimited provider", async () => undefined, 3],
    ["an unknown limit", async () => { throw new Error("routing failed"); }, 3],
  ])("trims identity refs to the first provider's reference limit (%s)", async (_name, refLimit, expectedMax) => {
    const s = store();
    const projectRepo = new ProjectRepo(s);
    const project = await projectRepo.create("Identity limit");
    const character = await new CharacterRepository(s).create({ name: "Mina", description: "Short dark hair", distinctive: ["silver earrings"] });
    let sequence = 0;
    const sent: number[] = [];
    const generate = vi.fn(async (request: { refs?: unknown[] }) => {
      sent.push(request.refs?.length ?? 0);
      const key = `assets/identity/${sequence++}.png`;
      await s.put(key, new Uint8Array([sequence]));
      return { providerId: "fake:image", costMicros: 10, cacheHit: false, files: [{ key, uri: key, mimeType: "image/png" }] };
    });
    const work = await projectRepo.createWork(project.id, "character", CharacterWorkInput.parse({ characterId: character.id, budgetUsd: 2 }));
    await runWork(s, work, CharacterWorkModule({ store: s, gateway: { generate, refLimit } as unknown as Pick<MediaGateway, "generate">, onAgentResult: vi.fn() }));
    expect(Math.max(...sent)).toBeLessThanOrEqual(expectedMax);
    if (expectedMax === 1) expect(sent.slice(1).every((count) => count === 1)).toBe(true);
    else expect(Math.max(...sent)).toBe(3);
  });

  it("retries a low identity score only up to QUALITY_GATE.maxDraws", async () => {
    const s = store();
    const project = await new ProjectRepo(s).create("Retry");
    const character = await new CharacterRepository(s).create({ name: "Mina", description: "Blue jacket" });
    const scores = [4, 8];
    gateAgent.mockImplementation(async (input) => ({ data: { recognizable: scores.shift() ?? 8, fidelity: input?.references?.length ? 8 : null, limbs: null, defects: [] }, name: "asset-gate", model: "fake", costUsd: 0, durationMs: 1 }));
    let sequence = 0;
    const generate = vi.fn(async () => {
      const key = `assets/retry/${sequence++}.png`;
      await s.put(key, new Uint8Array([sequence]));
      return { providerId: "fake:image", costMicros: 10, cacheHit: false, files: [{ key, uri: key, mimeType: "image/png" }] };
    });
    const work = await new ProjectRepo(s).createWork(project.id, "character", CharacterWorkInput.parse({ characterId: character.id, budgetUsd: 2 }));
    const module = CharacterWorkModule({ store: s, gateway: { generate } as unknown as Pick<MediaGateway, "generate"> });
    await runWork(s, work, module, { until: "references" });
    await runWork(s, work, module, { only: "generate" });
    expect(generate).toHaveBeenCalledTimes(12);
    expect((await new CharacterRepository(s).getIdentityCard(character.id))?.views.front).toBeTruthy();
  });

  it("reddedilen resim önbellekten geri gelmez: yeniden çekimde gerçek MediaGateway sağlayıcıyı yeniden çağırır", async () => {
    const s = store();
    const project = await new ProjectRepo(s).create("NoCache");
    const character = await new CharacterRepository(s).create({ name: "Mina", description: "Blue jacket" });
    const scores = [4, 8];
    gateAgent.mockImplementation(async (input) => ({ data: { recognizable: scores.shift() ?? 8, fidelity: input?.references?.length ? 8 : null, limbs: null, defects: [] }, name: "asset-gate", model: "fake", costUsd: 0, durationMs: 1 }));
    let calls = 0;
    const provider: ProviderAdapter = {
      id: "fake:t2i",
      local: true,
      capabilities: ["t2i", "i2i_multiref"],
      limits: {},
      qualityPrior: 0.9,
      price: { unit: "free" },
      async generate() { calls++; return { files: [{ bytes: new Uint8Array([1, 2, 3]), mimeType: "image/png" }] }; },
    };
    const gateway = new MediaGateway({ providers: [provider], store: s, ledger: new InMemoryLedger() });
    const work = await new ProjectRepo(s).createWork(project.id, "character", CharacterWorkInput.parse({ characterId: character.id, budgetUsd: 2 }));
    const module = CharacterWorkModule({ store: s, gateway });
    await runWork(s, work, module, { until: "references" });
    await runWork(s, work, module, { only: "generate" });
    // 11 yuva + 1 reddedilen çekimin yeniden çizilmesi: önbellek kullanılsaydı 11 olurdu.
    expect(calls).toBe(12);
  });

  it("PR 64 incelemesi: yalnız t2i yapan sağlayıcı seçilince referanslı yuvalar gerçek MediaGateway ile otomatik seçime düşer ve 11 görsel tamamlanır", async () => {
    const s = store();
    const project = await new ProjectRepo(s).create("Fallback");
    const character = await new CharacterRepository(s).create({ name: "Mina", description: "Blue jacket" });
    gateAgent.mockImplementation(async (input) => ({ data: { recognizable: 8, fidelity: input?.references?.length ? 8 : null, limbs: null, defects: [] }, name: "asset-gate", model: "fake", costUsd: 0, durationMs: 1 }));
    const used: Record<string, number> = { "fake:t2i-only": 0, "fake:i2i-only": 0 };
    const make = (id: string, capabilities: ProviderAdapter["capabilities"]): ProviderAdapter => ({
      id, local: true, capabilities, limits: {}, qualityPrior: 0.9, price: { unit: "free" },
      async generate() { used[id]!++; return { files: [{ bytes: new Uint8Array([1, 2, 3, used[id]!]), mimeType: "image/png" }] }; },
    });
    const gateway = new MediaGateway({ providers: [make("fake:t2i-only", ["t2i"]), make("fake:i2i-only", ["i2i_multiref"])], store: s, ledger: new InMemoryLedger() });
    const work = await new ProjectRepo(s).createWork(project.id, "character", CharacterWorkInput.parse({ characterId: character.id, budgetUsd: 2, providerId: "fake:t2i-only" }));
    const module = CharacterWorkModule({ store: s, gateway });
    await runWork(s, work, module, { until: "references" });
    await runWork(s, work, module, { only: "generate" });
    expect(used["fake:t2i-only"]! + used["fake:i2i-only"]!).toBe(11);
    expect(used["fake:i2i-only"]).toBeGreaterThan(0);
  });

  it("PR 65 incelemesi: yedek sağlayıcının referans sınırı 1 ise tek referanslı tekrar da sabitlenmiş sağlayıcıya dönmez", async () => {
    const s = store();
    const project = await new ProjectRepo(s).create("Sınır 1");
    const character = await new CharacterRepository(s).create({ name: "Mina", description: "Blue jacket" });
    gateAgent.mockImplementation(async (input) => ({ data: { recognizable: 8, fidelity: input?.references?.length ? 8 : null, limbs: null, defects: [] }, name: "asset-gate", model: "fake", costUsd: 0, durationMs: 1 }));
    const used: Record<string, number> = { "fake:t2i-only": 0, "fake:i2i-one": 0 };
    const make = (id: string, capabilities: ProviderAdapter["capabilities"], limits: ProviderAdapter["limits"] = {}): ProviderAdapter => ({
      id, local: true, capabilities, limits, qualityPrior: 0.9, price: { unit: "free" },
      async generate() { used[id]!++; return { files: [{ bytes: new Uint8Array([1, 2, 3, used[id]!]), mimeType: "image/png" }] }; },
    });
    const gateway = new MediaGateway({ providers: [make("fake:t2i-only", ["t2i"]), make("fake:i2i-one", ["i2i_multiref"], { maxRefs: 1 })], store: s, ledger: new InMemoryLedger() });
    const work = await new ProjectRepo(s).createWork(project.id, "character", CharacterWorkInput.parse({ characterId: character.id, budgetUsd: 2, providerId: "fake:t2i-only" }));
    const module = CharacterWorkModule({ store: s, gateway });
    await runWork(s, work, module, { until: "references" });
    await runWork(s, work, module, { only: "generate" });
    expect(used["fake:t2i-only"]! + used["fake:i2i-one"]!).toBe(11);
    expect(used["fake:i2i-one"]).toBeGreaterThan(0);
  });

  it("records a billed agent failure and keeps the incomplete identity card in draft", async () => {
    const s = store();
    const project = await new ProjectRepo(s).create("Agent failure");
    const character = await new CharacterRepository(s).create({ name: "Mina", description: "Blue jacket" });
    const work = await new ProjectRepo(s).createWork(project.id, "character", CharacterWorkInput.parse({ characterId: character.id, budgetUsd: 1 }));
    const failure = vi.fn();
    const generate = vi.fn(async () => {
      await s.put("assets/failure.png", new Uint8Array([1]));
      return { providerId: "fake:image", costMicros: 10, cacheHit: false, files: [{ key: "assets/failure.png", uri: "assets/failure.png", mimeType: "image/png" }] };
    });
    const module = CharacterWorkModule({ store: s, gateway: { generate } as unknown as Pick<MediaGateway, "generate">, onAgentFailure: failure });
    await runWork(s, work, module, { until: "references" });
    guessAgent.mockRejectedValueOnce(new FakeAgentError("billed"));
    await expect(runWork(s, work, module, { only: "generate" })).rejects.toThrow("billed");
    expect(failure).toHaveBeenCalledWith(expect.objectContaining({ costUsd: 0.02, agent: "asset-guess" }));
    expect((await new CharacterRepository(s).getIdentityCard(character.id))?.status).toBe("draft");
  });

  it("refuses to mark an incomplete card reviewed and rejects missing source references", async () => {
    const s = store();
    const project = await new ProjectRepo(s).create("Incomplete card");
    const characters = new CharacterRepository(s);
    const character = await characters.create({ name: "Mina", description: "Blue jacket" });
    const work = await new ProjectRepo(s).createWork(project.id, "character", CharacterWorkInput.parse({ characterId: character.id, budgetUsd: 1 }));
    const module = CharacterWorkModule({ store: s, gateway: { generate: vi.fn() } as unknown as Pick<MediaGateway, "generate"> });
    // Kart hiç yazılmamışken inceleme aynı hatayı verir.
    await expect(module.stages.review!(work, {})).rejects.toThrow("Gerçekçi görünüm eksik");
    await runWork(s, work, module, { until: "references" });
    await expect(runWork(s, work, module, { only: "review" })).rejects.toThrow("Gerçekçi görünüm eksik");
    await characters.update(character.id, { referenceItemIds: ["missing-item"] });
    const retry = await new ProjectRepo(s).createWork(project.id, "character", CharacterWorkInput.parse({ characterId: character.id, budgetUsd: 1 }));
    await expect(runWork(s, retry, module, { until: "references" })).rejects.toThrow("Karakter referansı galeride bulunamadı");
  });

  it("kusurlu görünüm işi durdurmaz: hakkı dolan en iyi deneme işaretli olarak karta girer, kalanlar çizilir; iptal sinyaline uyar", async () => {
    const s = store();
    const project = await new ProjectRepo(s).create("Rejected card");
    const character = await new CharacterRepository(s).create({ name: "Mina", description: "Blue jacket" });
    const generate = vi.fn(async () => {
      const key = `assets/reject-${generate.mock.calls.length}.png`;
      await s.put(key, new Uint8Array([1]));
      return { providerId: "fake:image", costMicros: 10, cacheHit: false, files: [{ key, uri: key, mimeType: "image/png" }] };
    });
    // Ön görünüm hep düşük puan alır, öbürleri geçer.
    const frontScores = [1, 2, 3];
    gateAgent.mockImplementation(async (input?: { references?: unknown[]; view?: string }) => ({ data: { recognizable: input?.view?.startsWith("front") ? frontScores.shift() ?? 3 : 8, fidelity: input?.references?.length ? 8 : null, limbs: null, defects: ["wrong identity"] }, name: "asset-gate", model: "fake", costUsd: 0, durationMs: 1 }));
    const work = await new ProjectRepo(s).createWork(project.id, "character", CharacterWorkInput.parse({ characterId: character.id, budgetUsd: 2 }));
    const module = CharacterWorkModule({ store: s, gateway: { generate } as unknown as Pick<MediaGateway, "generate"> });
    await runWork(s, work, module);
    expect(generate).toHaveBeenCalledTimes(13);
    const card = (await new CharacterRepository(s).getIdentityCard(character.id))!;
    expect(card.slots!.find((slot) => slot.slotId === "front")).toMatchObject({ issues: [{ code: "wrong_person", text: msg("character.issue.wrong_person") }] });
    expect(card.views.front).toBeUndefined();
    expect(card.slots).toHaveLength(11);
    expect(work.done.review).toBeTruthy();
    gateAgent.mockImplementation(async (input) => ({ data: { recognizable: 8, fidelity: input?.references?.length ? 8 : null, limbs: null, defects: [] }, name: "asset-gate", model: "fake", costUsd: 0.01, durationMs: 1 }));
    const abortController = new AbortController(); abortController.abort();
    await expect(module.stages.generate!(work, { signal: abortController.signal })).resolves.toBeUndefined();
    await expect(module.stages.brief!(work, {})).resolves.toBeUndefined();
  });

  it("records an in-flight slot attempt before an aborting gateway response", async () => {
    const s = store();
    const project = await new ProjectRepo(s).create("Abort in-flight slot");
    const character = await new CharacterRepository(s).create({ name: "Ari", description: "Green hat" });
    const signal = { aborted: false, reason: undefined } as AbortSignal;
    const generate = vi.fn(async () => {
      const key = "assets/abort-in-flight.png";
      await s.put(key, new Uint8Array([1]));
      (signal as { aborted: boolean }).aborted = true;
      return { providerId: "fake:image", costMicros: 10, cacheHit: false, files: [{ key, uri: key, mimeType: "image/png" }] };
    });
    gateAgent.mockImplementation(async () => ({ data: { recognizable: 1, fidelity: null, limbs: null, defects: [] }, name: "asset-gate", model: "fake", costUsd: 0, durationMs: 1 }));
    const work = await new ProjectRepo(s).createWork(project.id, "character", CharacterWorkInput.parse({ characterId: character.id, budgetUsd: 1 }));
    const module = CharacterWorkModule({ store: s, gateway: { generate } as unknown as Pick<MediaGateway, "generate"> });
    await runWork(s, work, module, { until: "references" });

    await expect(module.stages.generate!(work, { signal })).rejects.toThrow("iptal");
    expect(generate).toHaveBeenCalledTimes(1);
    expect(work.input.identityProgress).toMatchObject({ front: { attempts: 1 } });
    gateAgent.mockReset();
    gateAgent.mockImplementation(async (input) => ({ data: { recognizable: 8, fidelity: input?.references?.length ? 8 : null, limbs: null, defects: [] }, name: "asset-gate", model: "fake", costUsd: 0.01, durationMs: 1 }));
  });

  it("persists failed slot draws, retains only the best rejected item, and never redraws after maxDraws", async () => {
    const s = store();
    const project = await new ProjectRepo(s).create("Slot draw ceiling");
    const character = await new CharacterRepository(s).create({ name: "Mina", description: "Blue jacket" });
    const scores = [1, 2, 3];
    gateAgent.mockImplementation(async () => ({ data: { recognizable: scores.shift() ?? 3, fidelity: null, limbs: null, defects: ["wrong identity"], issues: ["cut_off"] }, name: "asset-gate", model: "fake", costUsd: 0, durationMs: 1 }));
    const generate = vi.fn(async () => {
      const key = `assets/slot-ceiling/${generate.mock.calls.length}.png`;
      await s.put(key, new Uint8Array([generate.mock.calls.length]));
      return { providerId: "fake:image", costMicros: 10, cacheHit: false, files: [{ key, uri: key, mimeType: "image/png" }] };
    });
    const work = await new ProjectRepo(s).createWork(project.id, "character", CharacterWorkInput.parse({ characterId: character.id, budgetUsd: 1 }));
    const module = CharacterWorkModule({ store: s, gateway: { generate } as unknown as Pick<MediaGateway, "generate"> });
    await runWork(s, work, module, { until: "references" });
    // Ön görünüm çizilir ve puanlanır, karta yazma kesilir: ilerleme kaydı hakkın dolduğunu tutar.
    const saveCard = vi.spyOn(CharacterRepository.prototype, "updateIdentityCard").mockRejectedValueOnce(new Error("simulated crash"));
    await expect(runWork(s, work, module, { only: "generate" })).rejects.toThrow("simulated crash");
    saveCard.mockRestore();
    expect(generate).toHaveBeenCalledTimes(3);
    const rejected = await listGallery(s, { kind: "character", projectId: project.id, characterId: character.id });
    expect(rejected.filter((item) => item.tags.includes("quality:rejected"))).toHaveLength(1);
    expect(work.input.identityProgress).toMatchObject({ front: { attempts: 3, bestItemId: expect.any(String), scores: expect.any(Object), issues: ["cut_off"] } });
    gateAgent.mockReset();
    gateAgent.mockImplementation(async (input) => ({ data: { recognizable: 8, fidelity: input?.references?.length ? 8 : null, limbs: null, defects: [] }, name: "asset-gate", model: "fake", costUsd: 0.01, durationMs: 1 }));

    await runWork(s, work, module, { only: "generate" });
    // Ön için yeni istek yok; kalan on görünüm birer kez.
    expect(generate).toHaveBeenCalledTimes(13);
    const card = (await new CharacterRepository(s).getIdentityCard(character.id))!;
    expect(card.slots!.find((slot) => slot.slotId === "front")?.issues?.map((issue) => issue.code)).toEqual(["cut_off"]);
    // Hakkı dolmuş ama en iyi denemesi olmayan eski kayıt eskisi gibi açık hata verir.
    work.input.identityProgress = { "expression-1": { attempts: 3 } };
    await new CharacterRepository(s).updateIdentityCard(character.id, (current) => withCardSlots(current, current.slots!.filter((slot) => slot.slotId !== "expression-1"), new Date().toISOString()));
    await expect(module.stages.generate!(work, {})).rejects.toThrow("yeni bir iş başlatın");
  });

  it("resumes a scored slot after addGalleryItem succeeds but identity-card save fails", async () => {
    const s = store();
    const project = await new ProjectRepo(s).create("Identity save interruption");
    const character = await new CharacterRepository(s).create({ name: "Mina", description: "Blue jacket" });
    const generate = vi.fn(async () => {
      const key = `assets/identity-interrupted/${generate.mock.calls.length}.png`;
      await s.put(key, new Uint8Array([generate.mock.calls.length]));
      return { providerId: "fake:image", costMicros: 10, cacheHit: false, files: [{ key, uri: key, mimeType: "image/png" }] };
    });
    const work = await new ProjectRepo(s).createWork(project.id, "character", CharacterWorkInput.parse({ characterId: character.id, budgetUsd: 1 }));
    const module = CharacterWorkModule({ store: s, gateway: { generate } as unknown as Pick<MediaGateway, "generate"> });
    await runWork(s, work, module, { until: "references" });
    const saveCard = vi.spyOn(CharacterRepository.prototype, "updateIdentityCard").mockRejectedValueOnce(new Error("simulated crash"));

    await expect(runWork(s, work, module, { only: "generate" })).rejects.toThrow("simulated crash");
    expect(generate).toHaveBeenCalledTimes(1);
    expect(work.input.identityProgress).toMatchObject({ front: { attempts: 1, bestItemId: expect.any(String), scores: expect.any(Object) } });
    saveCard.mockRestore();

    await runWork(s, work, module, { only: "generate" });
    expect(generate).toHaveBeenCalledTimes(11);
    const card = await new CharacterRepository(s).getIdentityCard(character.id);
    expect(card?.views.front).toBeTruthy();
    expect(await listGallery(s, { kind: "character", projectId: project.id, characterId: character.id })).toHaveLength(11);
    work.input.identityProgress = { front: { attempts: 1, bestItemId: card!.views.front, scores: { recognizable: 8 }, passed: true } };
    await new ProjectRepo(s).saveWork(work);
    await module.stages.generate!(work, { signal: undefined });
    expect(generate).toHaveBeenCalledTimes(11);
    expect(work.input.identityProgress).not.toHaveProperty("front");
  });

  it("reuses a gallery image recorded in pending slot state instead of writing a duplicate", async () => {
    const s = store();
    const project = await new ProjectRepo(s).create("Pending gallery item");
    const character = await new CharacterRepository(s).create({ name: "Mina", description: "Blue jacket" });
    const generate = vi.fn(async () => {
      const key = `assets/pending-slot/${generate.mock.calls.length}.png`;
      await s.put(key, new Uint8Array([generate.mock.calls.length]));
      return { providerId: "fake:image", costMicros: 10, cacheHit: false, files: [{ key, uri: key, mimeType: "image/png" }] };
    });
    const repo = new ProjectRepo(s);
    const work = await repo.createWork(project.id, "character", CharacterWorkInput.parse({ characterId: character.id, budgetUsd: 1 }));
    const module = CharacterWorkModule({ store: s, gateway: { generate } as unknown as Pick<MediaGateway, "generate"> });
    await runWork(s, work, module, { until: "references" });
    const fileKey = "assets/pending-slot/front.png";
    const bytes = new Uint8Array([44]);
    await s.put(fileKey, bytes);
    const item = await addGalleryItem(s, bytes, {
      media: "image", mimeType: "image/png", source: { kind: "character", projectId: project.id, workId: work.id, stage: "generate" },
      title: "Mina · front", prompt: "front", characterIds: [character.id],
      tags: ["identity-card", "identity:front", "quality:passed", "attempt:1"], providerId: "fake:image", costMicros: 10,
    });
    work.input.identityProgress = { front: { attempts: 1, pending: { attempt: 1, fileKey, mimeType: "image/png", prompt: "front", providerId: "fake:image", costMicros: 10, scores: { recognizable: 8 } } } };
    await repo.saveWork(work);

    await runWork(s, work, module, { only: "generate" });

    expect(generate).toHaveBeenCalledTimes(10);
    expect((await new CharacterRepository(s).getIdentityCard(character.id))?.views.front).toBe(item.id);
    expect((await listGallery(s, { kind: "character", projectId: project.id, characterId: character.id })).filter((galleryItem) => galleryItem.tags.includes("identity:front"))).toHaveLength(1);
  });

  it("fails closed for a missing character, missing media bytes, empty gateway output and unscored references", async () => {
    const s = store();
    const project = await new ProjectRepo(s).create("Invalid character");
    const missing = await new ProjectRepo(s).createWork(project.id, "character", CharacterWorkInput.parse({ characterId: "missing", budgetUsd: 1 }));
    const module = CharacterWorkModule({ store: s, gateway: { generate: vi.fn() } as unknown as Pick<MediaGateway, "generate"> });
    await expect(runWork(s, missing, module)).rejects.toThrow("Karakter bulunamadı");

    const character = await new CharacterRepository(s).create({ name: "Mina", description: "Blue jacket" });
    const noOutputWork = await new ProjectRepo(s).createWork(project.id, "character", CharacterWorkInput.parse({ characterId: character.id, budgetUsd: 1 }));
    const noOutputModule = CharacterWorkModule({ store: s, gateway: { generate: vi.fn(async () => ({ providerId: "fake", costMicros: 0, cacheHit: false, files: [] })) } as unknown as Pick<MediaGateway, "generate"> });
    await runWork(s, noOutputWork, noOutputModule, { until: "references" });
    await expect(runWork(s, noOutputWork, noOutputModule, { only: "generate" })).rejects.toThrow("çıktı döndürmedi");

    const unscored = await new CharacterRepository(s).create({ name: "Ari", description: "Green hat" });
    gateAgent.mockImplementation(async (input) => ({ data: { recognizable: 8, fidelity: input?.references?.length ? null : null, limbs: null, defects: [] }, name: "asset-gate", model: "fake", costUsd: 0, durationMs: 1 }));
    let index = 0;
    const generate = vi.fn(async () => {
      const key = `assets/unscored/${index++}.png`;
      await s.put(key, new Uint8Array([index]));
      return { providerId: "fake:image", costMicros: 1, cacheHit: false, files: [{ key, uri: key, mimeType: "image/png" }] };
    });
    const unscoredWork = await new ProjectRepo(s).createWork(project.id, "character", CharacterWorkInput.parse({ characterId: unscored.id, budgetUsd: 1 }));
    const unscoredModule = CharacterWorkModule({ store: s, gateway: { generate } as unknown as Pick<MediaGateway, "generate"> });
    await runWork(s, unscoredWork, unscoredModule, { until: "references" });
    await expect(runWork(s, unscoredWork, unscoredModule, { only: "generate" })).rejects.toThrow("sadakat puanı");
  });

  it("records gate-agent failures after a billed score call", async () => {
    const s = store();
    const project = await new ProjectRepo(s).create("Gate error");
    const character = await new CharacterRepository(s).create({ name: "Mina", description: "Blue jacket" });
    const failure = vi.fn();
    const generate = vi.fn(async () => {
      await s.put("assets/gate-error.png", new Uint8Array([1]));
      return { providerId: "fake:image", costMicros: 10, cacheHit: false, files: [{ key: "assets/gate-error.png", uri: "assets/gate-error.png", mimeType: "image/png" }] };
    });
    const module = CharacterWorkModule({ store: s, gateway: { generate } as unknown as Pick<MediaGateway, "generate">, onAgentFailure: failure });
    const work = await new ProjectRepo(s).createWork(project.id, "character", CharacterWorkInput.parse({ characterId: character.id, budgetUsd: 1 }));
    await runWork(s, work, module, { until: "references" });
    gateAgent.mockRejectedValueOnce(new FakeAgentError("gate billed"));
    await expect(runWork(s, work, module, { only: "generate" })).rejects.toThrow("gate billed");
    expect(failure).toHaveBeenCalledWith(expect.objectContaining({ agent: "asset-guess" }));

    const unbilled = await new CharacterRepository(s).create({ name: "Ari", description: "Green hat" });
    const unbilledWork = await new ProjectRepo(s).createWork(project.id, "character", CharacterWorkInput.parse({ characterId: unbilled.id, budgetUsd: 1 }));
    await runWork(s, unbilledWork, module, { until: "references" });
    gateAgent.mockRejectedValueOnce(new Error("local gate failure"));
    await expect(runWork(s, unbilledWork, module, { only: "generate" })).rejects.toThrow("local gate failure");
    expect(failure).toHaveBeenCalledTimes(1);
  });

  it("keeps non-agent errors unbilled and rejects missing generated image bytes", async () => {
    const s = store();
    const project = await new ProjectRepo(s).create("Gate unbilled");
    const characters = new CharacterRepository(s);
    const character = await characters.create({ name: "Mina", description: "Blue jacket" });
    const failure = vi.fn();
    const generate = vi.fn(async () => {
      await s.put("assets/stored-before-agent.png", new Uint8Array([1]));
      return { providerId: "fake:image", costMicros: 1, cacheHit: false, files: [{ key: "assets/stored-before-agent.png", uri: "assets/stored-before-agent.png", mimeType: "image/png" }] };
    });
    const work = await new ProjectRepo(s).createWork(project.id, "character", CharacterWorkInput.parse({ characterId: character.id, budgetUsd: 1 }));
    const module = CharacterWorkModule({ store: s, gateway: { generate } as unknown as Pick<MediaGateway, "generate">, onAgentFailure: failure });
    await runWork(s, work, module, { until: "references" });
    guessAgent.mockRejectedValueOnce(new Error("offline"));
    await expect(runWork(s, work, module, { only: "generate" })).rejects.toThrow("offline");
    expect(failure).not.toHaveBeenCalled();

    const gateCharacter = await characters.create({ name: "Rana", description: "Red scarf" });
    const gateWork = await new ProjectRepo(s).createWork(project.id, "character", CharacterWorkInput.parse({ characterId: gateCharacter.id, budgetUsd: 1 }));
    gateAgent.mockRejectedValueOnce(new Error("gate offline"));
    await runWork(s, gateWork, module, { until: "references" });
    await expect(runWork(s, gateWork, module, { only: "generate" })).rejects.toThrow("gate offline");
    expect(failure).not.toHaveBeenCalled();

    const missingCharacterForImage = await characters.create({ name: "Rana", description: "Red scarf" });
    const missingImageWork = await new ProjectRepo(s).createWork(project.id, "character", CharacterWorkInput.parse({ characterId: missingCharacterForImage.id, budgetUsd: 1 }));
    const missingBytesModule = CharacterWorkModule({ store: s, gateway: { generate: vi.fn(async () => ({ providerId: "fake", costMicros: 1, cacheHit: false, files: [{ key: "assets/not-stored.png", uri: "assets/not-stored.png", mimeType: "image/png" }] })) } as unknown as Pick<MediaGateway, "generate"> });
    await runWork(s, missingImageWork, missingBytesModule, { until: "references" });
    await expect(runWork(s, missingImageWork, missingBytesModule, { only: "generate" })).rejects.toThrow("depoda bulunamadı");

    const missingCharacter = await characters.create({ name: "Ari", description: "Green hat" });
    const missingWork = await new ProjectRepo(s).createWork(project.id, "character", CharacterWorkInput.parse({ characterId: missingCharacter.id, budgetUsd: 1 }));
    await characters.delete(missingCharacter.id);
    await expect(module.stages.identity!(missingWork, { signal: undefined })).rejects.toThrow("Karakter bulunamadı");
    await expect(module.stages.references!(missingWork, { signal: undefined })).rejects.toThrow("Karakter bulunamadı");
    await expect(module.stages.generate!(missingWork, { signal: undefined })).rejects.toThrow("Karakter bulunamadı");
  });

  it("requires fidelity when a source reference was provided", async () => {
    const s = store();
    const project = await new ProjectRepo(s).create("Unscored ref");
    const repo = new CharacterRepository(s);
    const seed = await new ProjectRepo(s).createWork(project.id, "character", {});
    const ref = await addGalleryItem(s, new Uint8Array([12]), { media: "image", mimeType: "image/png", source: { kind: "character", projectId: project.id, workId: seed.id, stage: "generate" }, characterIds: [], tags: [] });
    const character = await repo.create({ name: "Mina", description: "Blue jacket", referenceItemIds: [ref.id] });
    gateAgent.mockImplementation(async () => ({ data: { recognizable: 8, fidelity: null, limbs: null, defects: [] }, name: "asset-gate", model: "fake", costUsd: 0, durationMs: 1 }));
    let sequence = 0;
    const generate = vi.fn(async () => {
      const key = `assets/unscored-ref/${sequence++}.png`;
      await s.put(key, new Uint8Array([sequence]));
      return { providerId: "fake:image", costMicros: 1, cacheHit: false, files: [{ key, uri: key, mimeType: "image/png" }] };
    });
    const work = await new ProjectRepo(s).createWork(project.id, "character", CharacterWorkInput.parse({ characterId: character.id, budgetUsd: 1 }));
    const module = CharacterWorkModule({ store: s, gateway: { generate } as unknown as Pick<MediaGateway, "generate"> });
    await runWork(s, work, module, { until: "references" });
    await expect(runWork(s, work, module, { only: "generate" })).rejects.toThrow("sadakat puanı");
  });

  it("puts identity-card images before the user's photos when only three references fit, and logs a trimmed reference list", async () => {
    const s = store();
    const project = await new ProjectRepo(s).create("Card first");
    const seed = await new ProjectRepo(s).createWork(project.id, "character", {});
    const refs = [];
    for (const byte of [101, 102, 103, 104]) refs.push((await addGalleryItem(s, new Uint8Array([byte]), { media: "image", mimeType: "image/png", source: { kind: "character", projectId: project.id, workId: seed.id, stage: "generate" }, characterIds: [], tags: [] })).id);
    const character = await new CharacterRepository(s).create({ name: "Mina", description: "Blue jacket", referenceItemIds: refs });
    gateAgent.mockImplementation(async (input) => ({ data: { recognizable: 8, fidelity: input?.references?.length ? 8 : null, limbs: null, defects: [] }, name: "asset-gate", model: "fake", costUsd: 0, durationMs: 1 }));
    let sequence = 0;
    const sent: number[][] = [];
    const generate = vi.fn(async (request: { refs?: { bytes: Uint8Array }[] }) => {
      sent.push((request.refs ?? []).map((ref) => ref.bytes[0]!));
      const key = `assets/card-first/${sequence++}.png`;
      await s.put(key, new Uint8Array([sequence]));
      return { providerId: "fake:image", costMicros: 1, cacheHit: false, files: [{ key, uri: key, mimeType: "image/png" }] };
    });
    const work = await new ProjectRepo(s).createWork(project.id, "character", CharacterWorkInput.parse({ characterId: character.id, budgetUsd: 2 }));
    const log = vi.fn();
    const module = CharacterWorkModule({ store: s, gateway: { generate, refLimit: async () => 2 } as unknown as Pick<MediaGateway, "generate">, onAgentResult: vi.fn() });
    await runWork(s, work, module, { until: "references" });
    await module.stages.generate!(work, { signal: undefined, log });
    // İlk kare yalnızca kullanıcı fotoğraflarıyla; sonrakilerde önce kart görseli gelir.
    expect(sent[0]).toEqual([101, 102]);
    expect(sent[1]![0]).toBe(1);
    expect(sent.every((bytes) => bytes.length <= 2)).toBe(true);
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ text: expect.objectContaining({ key: "log.character.refsTrimmed" }) }));
  });

  it.each([
    ["three references", 3],
    ["one reference", 1],
  ])("orders references front, first photo, rest and applies the limit in that order (%s)", async (_name, limit) => {
    const s = store();
    const project = await new ProjectRepo(s).create("Order");
    const seed = await new ProjectRepo(s).createWork(project.id, "character", {});
    const refs = [];
    for (const byte of [101, 102, 103, 104]) refs.push((await addGalleryItem(s, new Uint8Array([byte]), { media: "image", mimeType: "image/png", source: { kind: "character", projectId: project.id, workId: seed.id, stage: "generate" }, characterIds: [], tags: [] })).id);
    const character = await new CharacterRepository(s).create({ name: "Mina", description: "Blue jacket", referenceItemIds: refs });
    gateAgent.mockImplementation(async (input) => ({ data: { recognizable: 8, fidelity: input?.references?.length ? 8 : null, limbs: 8, defects: [] }, name: "asset-gate", model: "fake", costUsd: 0, durationMs: 1 }));
    let sequence = 0;
    const sent: number[][] = [];
    const generate = vi.fn(async (request: { refs?: { bytes: Uint8Array }[] }) => {
      sent.push((request.refs ?? []).map((ref) => ref.bytes[0]!));
      const key = `assets/order/${sequence++}.png`;
      await s.put(key, new Uint8Array([sequence]));
      return { providerId: "fake:image", costMicros: 1, cacheHit: false, files: [{ key, uri: key, mimeType: "image/png" }] };
    });
    const work = await new ProjectRepo(s).createWork(project.id, "character", CharacterWorkInput.parse({ characterId: character.id, budgetUsd: 2, providerId: "fake:image" }));
    const module = CharacterWorkModule({ store: s, gateway: { generate, refLimit: async () => limit } as unknown as Pick<MediaGateway, "generate">, onAgentResult: vi.fn() });
    await runWork(s, work, module);
    // 4. görsel: ön yüz yüklü, fotoğraf düşmemeli (sınır 3); sınır 1 ise yalnızca ön yüz gider.
    expect(sent[3]).toEqual(limit === 3 ? [1, 101, 2] : [1]);
    expect(Math.max(...sent.map((bytes) => bytes.length))).toBeLessThanOrEqual(limit);
  });

  it("elle seçilen sağlayıcı yuvanın yeteneğini taşımıyorsa o yuva otomatik seçimle üretilir ve uyarı yazılır", async () => {
    const s = store();
    const project = await new ProjectRepo(s).create("Pinned");
    const character = await new CharacterRepository(s).create({ name: "Pin", description: "Red coat", referenceItemIds: [] });
    gateAgent.mockImplementation(async (input) => ({ data: { recognizable: 8, fidelity: input?.references?.length ? 8 : null, limbs: null, defects: [] }, name: "asset-gate", model: "fake", costUsd: 0, durationMs: 1 }));
    let n = 0;
    const generate = vi.fn(async (_request: unknown, run: { policy: { allow?: string[] } }) => {
      if (run.policy.allow) throw new NoProviderError(msg("gw.noProvider", { capability: "t2i", detail: "x" }) as never);
      n += 1;
      const key = `assets/pinned/${n}.png`;
      await s.put(key, new Uint8Array([n]));
      return { providerId: "fake:auto", costMicros: 1, cacheHit: false, files: [{ key, uri: key, mimeType: "image/png" }] };
    });
    const work = await new ProjectRepo(s).createWork(project.id, "character", CharacterWorkInput.parse({ characterId: character.id, budgetUsd: 2, providerId: "oa:only-i2i" }));
    const log = vi.fn();
    const module = CharacterWorkModule({ store: s, gateway: { generate } as unknown as Pick<MediaGateway, "generate">, onAgentResult: vi.fn() });
    await runWork(s, work, module, { until: "references" });
    await module.stages.generate!(work, { signal: undefined, log });
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ level: "warn", text: expect.objectContaining({ key: "log.character.providerFallback" }) }));
    expect(n).toBeGreaterThan(0);
  });

  it("retries once with a single reference when the multi-reference request fails, and logs why", async () => {
    const s = store();
    const project = await new ProjectRepo(s).create("Retry refs");
    const seed = await new ProjectRepo(s).createWork(project.id, "character", {});
    const refs = [];
    for (const byte of [101, 102]) refs.push((await addGalleryItem(s, new Uint8Array([byte]), { media: "image", mimeType: "image/png", source: { kind: "character", projectId: project.id, workId: seed.id, stage: "generate" }, characterIds: [], tags: [] })).id);
    const character = await new CharacterRepository(s).create({ name: "Mina", description: "Blue jacket", referenceItemIds: refs });
    gateAgent.mockImplementation(async (input) => ({ data: { recognizable: 8, fidelity: input?.references?.length ? 8 : null, limbs: null, defects: [] }, name: "asset-gate", model: "fake", costUsd: 0, durationMs: 1 }));
    let calls = 0;
    const generate = vi.fn(async (request: { refs?: unknown[] }) => {
      calls += 1;
      if ((request.refs?.length ?? 0) > 1) throw new Error("no provider supports 2 refs");
      const key = `assets/retry-refs/${calls}.png`;
      await s.put(key, new Uint8Array([calls]));
      return { providerId: "fake:image", costMicros: 1, cacheHit: false, files: [{ key, uri: key, mimeType: "image/png" }] };
    });
    const work = await new ProjectRepo(s).createWork(project.id, "character", CharacterWorkInput.parse({ characterId: character.id, budgetUsd: 2 }));
    const log = vi.fn();
    const module = CharacterWorkModule({ store: s, gateway: { generate } as unknown as Pick<MediaGateway, "generate">, onAgentResult: vi.fn() });
    await runWork(s, work, module, { until: "references" });
    await module.stages.generate!(work, { signal: undefined, log });
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ text: expect.objectContaining({ key: "log.character.refsRetry" }) }));
    // İptal edilmiş işte yeniden denenmez.
    const aborted = new AbortController();
    const failing = CharacterWorkModule({ store: s, gateway: { generate: vi.fn(async () => { aborted.abort(); throw new Error("boom"); }) } as unknown as Pick<MediaGateway, "generate"> });
    const other = await new ProjectRepo(s).createWork(project.id, "character", CharacterWorkInput.parse({ characterId: (await new CharacterRepository(s).create({ name: "Zed", description: "x", referenceItemIds: refs })).id, budgetUsd: 2 }));
    await runWork(s, other, failing, { until: "references" });
    await expect(failing.stages.generate!(other, { signal: aborted.signal })).rejects.toThrow();
  });
});

describe("karakter işi ve slots[] kartı", () => {
  const fakeGenerate = (s: FsAssetStore, during?: () => Promise<void>) => {
    let n = 0;
    return vi.fn(async (_request: unknown) => {
      await during?.();
      const key = `assets/identity/${n++}.png`;
      await s.put(key, new Uint8Array([150 + n]));
      return { providerId: "fake:image", costMicros: 0, cacheHit: false, files: [{ key, uri: key, mimeType: "image/png" }] };
    });
  };

  // Proje üyeliğinden çıkarılan görsel kayıp sayılmaz: sayılsaydı yeniden üretilir ya da ikinci kez eklenirdi.
  it("projeden çıkarılan kendi görselini yeniden üretmez ve çoğaltmaz", async () => {
    const s = store();
    const repo = new ProjectRepo(s);
    const project = await repo.create("Unlinked outputs");
    const characters = new CharacterRepository(s);
    const character = await characters.create({ name: "Mina", description: "Blue jacket" });
    const generate = fakeGenerate(s);
    const work = await repo.createWork(project.id, "character", CharacterWorkInput.parse({ characterId: character.id, budgetUsd: 1 }));
    const module = CharacterWorkModule({ store: s, gateway: { generate } as unknown as Pick<MediaGateway, "generate"> });
    await runWork(s, work, module);
    const card = await characters.getIdentityCard(character.id);
    const all = await listGallery(s, { kind: "character", sourceProjectId: project.id });
    await updateLinks(s, { targets: all.map((item) => ({ type: "item" as const, id: item.id })), remove: [project.id] });
    expect(await listGallery(s, { kind: "character", projectId: project.id })).toHaveLength(0);

    await module.stages.generate!(work, { signal: undefined });
    expect(generate).toHaveBeenCalledTimes(11);
    expect(await characters.getIdentityCard(character.id)).toEqual(card);

    // Çizim galeriye eklendi ama karta yazılamadan durdu: görsel yine kendi kaynağından bulunur.
    const front = card!.views.front!;
    const { views: { front: _front, ...views }, slots, ...rest } = card!;
    await characters.saveIdentityCard(character.id, { ...rest, views, slots: slots!.filter((slot) => slot.slotId !== "front") });
    const fileKey = (all.find((item) => item.id === front))!.key;
    work.input.identityProgress = { front: { attempts: 1, pending: { attempt: 1, fileKey, mimeType: "image/png", prompt: "front", providerId: "fake:image", costMicros: 0, scores: { recognizable: 8 } } } };
    await module.stages.generate!(work, { signal: undefined });
    expect(generate).toHaveBeenCalledTimes(11);
    expect((await characters.getIdentityCard(character.id))!.views.front).toBe(front);
    expect(await listGallery(s, { kind: "character", sourceProjectId: project.id })).toHaveLength(11);
  });

  it("kusurlu görünüm referans olmaz, yeni yan görsel Sağdan kutusuna yazılır ve Soldan eksikken inceleme geçer", async () => {
    const s = store();
    const project = await new ProjectRepo(s).create("Slots");
    const moods = ["happy", "sad", "angry", "surprised"];
    const poses = ["standing", "walking", "sitting", "gesturing"];
    const { id, ids } = await putSlotCard(s, "Mina", [
      { id: "front", color: "#c33" }, { id: "back", color: "#33c", flawed: true },
      ...moods.map((label, i) => ({ id: `expression-${i + 1}`, color: "#cc3", group: "expression" as const, label })),
      ...poses.map((label, i) => ({ id: `pose-${i + 1}`, color: "#3cc", group: "pose" as const, label })),
    ]);
    let n = 0;
    const generate = vi.fn(async (_request: { refs: { bytes: Uint8Array }[] }) => {
      const key = `assets/identity/${n++}.png`;
      await s.put(key, new Uint8Array([200 + n]));
      return { providerId: "fake:image", costMicros: 0, cacheHit: false, files: [{ key, uri: key, mimeType: "image/png" }] };
    });
    const work = await new ProjectRepo(s).createWork(project.id, "character", CharacterWorkInput.parse({ characterId: id, budgetUsd: 1 }));
    await runWork(s, work, CharacterWorkModule({ store: s, gateway: { generate } as unknown as Pick<MediaGateway, "generate"> }));
    expect(generate).toHaveBeenCalledTimes(1);
    const gallery = new Map((await listGallery(s)).map((item) => [item.id, item]));
    const back = [...(await s.get(gallery.get(ids.back!)!.key))!];
    expect(generate.mock.calls[0]![0].refs.map((r) => [...r.bytes])).not.toContainEqual(back);
    const card = (await new CharacterRepository(s).getIdentityCard(id))!;
    expect(card.slots!.find((slot) => slot.slotId === "right")).toMatchObject({ group: "direction", label: "right" });
    expect(card.views).toMatchObject({ front: ids.front, side: expect.any(String) });
    expect(card.views.back).toBeUndefined();
    expect(work.input.generatedCount).toBe(11);
  });

  it("okunamayan kartın üstüne boş kart yazmaz, hiçbir şey çizdirmez", async () => {
    const s = store();
    const project = await new ProjectRepo(s).create("Broken card");
    const character = await new CharacterRepository(s).create({ name: "Mina", description: "Blue jacket" });
    const key = `library/characters/${character.id}/identity-card.json`;
    const broken = JSON.stringify({ id: "x", characterId: character.id, views: { front: "a" }, slots: [{ slotId: "front", group: "direction", label: "front", itemId: "a", issues: [{ code: "future_code", text: "?" }] }] });
    await s.put(key, new TextEncoder().encode(broken));
    const generate = fakeGenerate(s);
    const work = await new ProjectRepo(s).createWork(project.id, "character", CharacterWorkInput.parse({ characterId: character.id, budgetUsd: 1 }));
    const module = CharacterWorkModule({ store: s, gateway: { generate } as unknown as Pick<MediaGateway, "generate"> });
    await expect(runWork(s, work, module)).rejects.toThrow("okunamadı");
    await expect(runWork(s, work, module, { only: "generate" })).rejects.toThrow("okunamadı");
    expect(generate).not.toHaveBeenCalled();
    expect(new TextDecoder().decode((await s.get(key))!)).toBe(broken);
  });

  it("çizim sürerken karta yazılanı eski kopyayla ezmez; yazma çakışırsa yeniden dener", async () => {
    const s = store();
    const project = await new ProjectRepo(s).create("Concurrent");
    const repo = new CharacterRepository(s);
    const character = await repo.create({ name: "Mina", description: "Blue jacket" });
    let added = false;
    const generate = fakeGenerate(s, async () => {
      if (added) return;
      added = true;
      const hat = await addGalleryItem(s, new Uint8Array([99]), { media: "image", mimeType: "image/png", source: { kind: "character", projectId: project.id, workId: "elle", stage: "generate" }, characterIds: [character.id], tags: [] });
      const card = (await repo.getIdentityCard(character.id))!;
      await repo.saveIdentityCard(character.id, withCardSlots(card, [{ slotId: "custom-1", group: "custom", label: "red hat", itemId: hat.id }], new Date().toISOString()));
    });
    const swap = s.compareAndSwap.bind(s);
    let refused = false;
    vi.spyOn(s, "compareAndSwap").mockImplementation(async (key, expected, bytes, ...rest) => {
      if (key.endsWith("identity-card.json") && !refused) { refused = true; return false; }
      return (swap as (...args: unknown[]) => Promise<boolean>)(key, expected, bytes, ...rest);
    });
    const work = await new ProjectRepo(s).createWork(project.id, "character", CharacterWorkInput.parse({ characterId: character.id, budgetUsd: 1 }));
    await runWork(s, work, CharacterWorkModule({ store: s, gateway: { generate } as unknown as Pick<MediaGateway, "generate"> }));
    expect(refused).toBe(true);
    const card = (await repo.getIdentityCard(character.id))!;
    expect(card.slots!.map((slot) => slot.slotId)).toContain("custom-1");
    expect(card.views.front).toEqual(expect.any(String));
  });

  it("kart hep çakışıyorsa sonsuz denemez", async () => {
    const s = store();
    const project = await new ProjectRepo(s).create("Contended");
    const character = await new CharacterRepository(s).create({ name: "Mina", description: "Blue jacket" });
    const swap = s.compareAndSwap.bind(s);
    vi.spyOn(s, "compareAndSwap").mockImplementation(async (key, expected, bytes, ...rest) => (
      key.endsWith("identity-card.json") ? false : (swap as (...args: unknown[]) => Promise<boolean>)(key, expected, bytes, ...rest)
    ));
    const work = await new ProjectRepo(s).createWork(project.id, "character", CharacterWorkInput.parse({ characterId: character.id, budgetUsd: 1 }));
    await expect(runWork(s, work, CharacterWorkModule({ store: s, gateway: { generate: fakeGenerate(s) } as unknown as Pick<MediaGateway, "generate"> }))).rejects.toThrow("aynı anda değişti");
  });
});
