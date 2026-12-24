import { stylePackOf } from "@ys/core";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { approveCard, CharacterWorkInput, isCardApproved, isCardUsable, LocalizedError, msg, withCardSlots } from "@ys/core";
import { CostApprovalRequiredError, InMemoryLedger, MediaGateway, NoProviderError, SubmittedJobError, type ProviderAdapter } from "@ys/media-gateway";
import { FsAssetStore } from "@ys/storage";
import { applyCharacterWorkAction, CHARACTER_CARD_IMAGES, characterDrawCount, CharacterWorkModule, isCharacterWorkAction, MAIN_CANDIDATES, settleCharacterReviews, type CharacterWorkAction } from "../src/character-work.ts";
import { CharacterRepository } from "../src/characters.ts";
import { updateLinks } from "../src/members.ts";
import { addGalleryItem, listGallery, ProjectRepo, runWork, type WorkState } from "../src/works.ts";
import { putSlotCard } from "./card-fixtures.ts";
import { paperPosterRecipe } from "@ys/core";
import { saveCustomStyle } from "../src/custom-styles.ts";

const guessAgent = vi.hoisted(() => vi.fn(async () => ({ data: { guess: "Mina portrait", confidence: 9 }, name: "asset-guess", model: "fake", costUsd: 0.01, durationMs: 1 })));
const gateAgent = vi.hoisted(() => vi.fn(async (input?: { references?: unknown[] }) => ({ data: { recognizable: 8, fidelity: input?.references?.length ? 8 : null, limbs: null as number | null, defects: [] as string[] }, name: "asset-gate", model: "fake", costUsd: 0.01, durationMs: 1 })));
const FakeAgentError = vi.hoisted(() => class FakeAgentError extends Error { costUsd = 0.02; model = "fake"; agent = "asset-guess"; });
const describeAgent = vi.hoisted(() => vi.fn(async (_input: { references: unknown[]; subject?: string }, _deps?: unknown, onResult?: (r: unknown) => unknown) => {
  await onResult?.({ name: "likeness-analyst", model: "fake", costUsd: 0.01, durationMs: 1 });
  return { description: "Face: oval.", distinctive: ["round glasses"] };
}));
vi.mock("@ys/agents", () => ({ AgentError: FakeAgentError, assetGuess: guessAgent, assetGate: gateAgent, describeFromPhotos: describeAgent }));

const store = () => new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-character-work-")));

describe("character identity work", () => {
  it("uses a saved custom style and rejects a missing one before drawing", async () => {
    const s = store();
    const saved = await saveCustomStyle(s, paperPosterRecipe());
    const repo = new ProjectRepo(s);
    const project = await repo.create("Style");
    const character = await new CharacterRepository(s).create({ name: "Mina", description: "Blue coat", distinctive: [] });
    const generate = vi.fn(async (_request: { prompt?: string }) => {
      const key = "assets/own-style.png";
      await s.put(key, new Uint8Array([1]));
      return { providerId: "fake", costMicros: 0, cacheHit: false, files: [{ key, uri: key, mimeType: "image/png" }] };
    });
    const module = CharacterWorkModule({ store: s, gateway: { generate } as unknown as Pick<MediaGateway, "generate"> });
    const work = await repo.createWork(project.id, "character", { characterId: character.id, customStyleId: saved.id, budgetUsd: 1 });
    await runWork(s, work, module);
    expect(generate.mock.calls[0]![0].prompt).toContain(saved.recipe.promptPrefix);
    expect(generate.mock.calls[0]![0].prompt).toContain(`Line style: ${saved.recipe.lineStyle}.`);
    const own = await new CharacterRepository(s).create({ name: "Ada", description: "Red coat", distinctive: [], artStyle: "pencil sketch" });
    const ownWork = await repo.createWork(project.id, "character", { characterId: own.id, customStyleId: saved.id, budgetUsd: 1 });
    await runWork(s, ownWork, module);
    // İşte açıkça seçilen stil, karakterin kayıtlı stilinden önce gelir.
    expect(generate.mock.calls.at(-1)![0].prompt).toContain(saved.recipe.promptPrefix);
    expect(generate.mock.calls.at(-1)![0].prompt).not.toContain("pencil sketch");
    const plain = await new CharacterRepository(s).create({ name: "Eda", description: "Blue coat", distinctive: [], artStyle: "ink wash" });
    const plainWork = await repo.createWork(project.id, "character", { characterId: plain.id, budgetUsd: 1 });
    await runWork(s, plainWork, module);
    // İş stil adlandırmıyorsa karakterin kayıtlı stili gider.
    expect(generate.mock.calls.at(-1)![0].prompt).toContain("Eda: Blue coat");
    expect(generate.mock.calls.at(-1)![0].prompt).toContain("Art style: ink wash.");
    const missing = await repo.createWork(project.id, "character", { characterId: character.id, customStyleId: "0".repeat(32) });
    await expect(module.stages.brief!(missing, {})).rejects.toThrow();
    await expect(module.stages.generate!(missing, {})).rejects.toThrow();
  });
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

  it("kutusuz işte ön görünüm geçmezse iş eski hatayla durur: kimliksiz on resim çizilmez, devam ödemez, yeni iş yeniden dener", async () => {
    const s = store();
    const project = await new ProjectRepo(s).create("Rejected card");
    const character = await new CharacterRepository(s).create({ name: "Mina", description: "Blue jacket" });
    const generate = vi.fn(async () => {
      const key = `assets/reject-${generate.mock.calls.length}.png`;
      await s.put(key, new Uint8Array([generate.mock.calls.length]));
      return { providerId: "fake:image", costMicros: 10, cacheHit: false, files: [{ key, uri: key, mimeType: "image/png" }] };
    });
    // Ön görünüm hep düşük puan alır (kodsuz), öbürleri geçer.
    gateAgent.mockImplementation(async (input?: { references?: unknown[]; view?: string }) => ({ data: { recognizable: input?.view?.startsWith("front") ? 2 : 8, fidelity: input?.references?.length ? 8 : null, limbs: null, defects: ["wrong identity"] }, name: "asset-gate", model: "fake", costUsd: 0, durationMs: 1 }));
    const repo = new ProjectRepo(s);
    const work = await repo.createWork(project.id, "character", CharacterWorkInput.parse({ characterId: character.id, budgetUsd: 2 }));
    const module = CharacterWorkModule({ store: s, gateway: { generate } as unknown as Pick<MediaGateway, "generate"> });
    await expect(runWork(s, work, module)).rejects.toThrow("kapıyı geçemedi: front");
    expect(generate).toHaveBeenCalledTimes(3);
    const card = (await new CharacterRepository(s).getIdentityCard(character.id))!;
    expect(card.slots ?? []).toHaveLength(0);
    expect(work.done.review).toBeUndefined();
    // Aynı işi sürdürmek sağlayıcıyı çağırmaz, aynı hatayı verir.
    await expect(runWork(s, work, module, { only: "generate" })).rejects.toThrow("kapıyı geçemedi: front");
    expect(generate).toHaveBeenCalledTimes(3);

    // Yeni iş ön görünümü yeniden dener; bu kez geçer ve kalan on görünüm çizilir.
    gateAgent.mockImplementation(async (input) => ({ data: { recognizable: 8, fidelity: input?.references?.length ? 8 : null, limbs: null, defects: [] }, name: "asset-gate", model: "fake", costUsd: 0.01, durationMs: 1 }));
    const second = await repo.createWork(project.id, "character", CharacterWorkInput.parse({ characterId: character.id, budgetUsd: 2 }));
    await runWork(s, second, module);
    expect(generate).toHaveBeenCalledTimes(14);
    expect(isCardUsable((await new CharacterRepository(s).getIdentityCard(character.id))!)).toBe(true);
    const abortController = new AbortController(); abortController.abort();
    await expect(module.stages.generate!(second, { signal: abortController.signal })).resolves.toBeUndefined();
    await expect(module.stages.brief!(second, {})).resolves.toBeUndefined();
  });

  it("kutusuz işte kusurlu yan görünüm işi durdurmaz; aynı iş onu yeniden ödemez, yeni iş yalnız onu yeniden çizer", async () => {
    const s = store();
    const project = await new ProjectRepo(s).create("Flagged side");
    const character = await new CharacterRepository(s).create({ name: "Mina", description: "Blue jacket" });
    const generate = vi.fn(async () => {
      const key = `assets/flag-${generate.mock.calls.length}.png`;
      await s.put(key, new Uint8Array([generate.mock.calls.length]));
      return { providerId: "fake:image", costMicros: 10, cacheHit: false, files: [{ key, uri: key, mimeType: "image/png" }] };
    });
    gateAgent.mockImplementation(async (input?: { references?: unknown[]; view?: string }) => ({ data: { recognizable: input?.view?.startsWith("side profile, the face points toward the RIGHT") ? 2 : 8, fidelity: input?.references?.length ? 8 : null, limbs: null, defects: [] }, name: "asset-gate", model: "fake", costUsd: 0, durationMs: 1 }));
    const repo = new ProjectRepo(s);
    const work = await repo.createWork(project.id, "character", CharacterWorkInput.parse({ characterId: character.id, budgetUsd: 2 }));
    const module = CharacterWorkModule({ store: s, gateway: { generate } as unknown as Pick<MediaGateway, "generate"> });
    await runWork(s, work, module);
    expect(generate).toHaveBeenCalledTimes(13);
    let card = (await new CharacterRepository(s).getIdentityCard(character.id))!;
    // Kodsuz düşük puan genel "denetimi geçmedi" kodu alır.
    expect(card.slots!.find((slot) => slot.slotId === "right")).toMatchObject({ issues: [{ code: "low_score", text: msg("character.issue.low_score") }] });
    expect(card.slots).toHaveLength(11);
    expect(work.input.settledSlots).toEqual(["right"]);
    expect(work.done.review).toBeTruthy();
    // Aynı iş yeniden koşarsa işaretli yuva yeniden ödenmez.
    await module.stages.generate!(work, {});
    expect(generate).toHaveBeenCalledTimes(13);
    // Yeni iş işaretli yuvayı eksik sayar ve yalnız onu çizer.
    gateAgent.mockImplementation(async (input) => ({ data: { recognizable: 8, fidelity: input?.references?.length ? 8 : null, limbs: null, defects: [] }, name: "asset-gate", model: "fake", costUsd: 0.01, durationMs: 1 }));
    const second = await repo.createWork(project.id, "character", CharacterWorkInput.parse({ characterId: character.id, budgetUsd: 2 }));
    await runWork(s, second, module);
    expect(generate).toHaveBeenCalledTimes(14);
    card = (await new CharacterRepository(s).getIdentityCard(character.id))!;
    expect(card.slots!.find((slot) => slot.slotId === "right")?.issues).toBeUndefined();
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
    // Ön görünüm geçer; sağ görünüm hep "kesik" kodu alır.
    gateAgent.mockImplementation(async (input?: { references?: unknown[]; view?: string }) => (input?.view?.startsWith("side profile, the face points toward the RIGHT")
      ? { data: { recognizable: scores.shift() ?? 3, fidelity: input?.references?.length ? 3 : null, limbs: null, defects: ["wrong identity"], issues: ["cut_off"] }, name: "asset-gate", model: "fake", costUsd: 0, durationMs: 1 }
      : { data: { recognizable: 8, fidelity: input?.references?.length ? 8 : null, limbs: null, defects: [] }, name: "asset-gate", model: "fake", costUsd: 0, durationMs: 1 }));
    const generate = vi.fn(async () => {
      const key = `assets/slot-ceiling/${generate.mock.calls.length}.png`;
      await s.put(key, new Uint8Array([generate.mock.calls.length]));
      return { providerId: "fake:image", costMicros: 10, cacheHit: false, files: [{ key, uri: key, mimeType: "image/png" }] };
    });
    const work = await new ProjectRepo(s).createWork(project.id, "character", CharacterWorkInput.parse({ characterId: character.id, budgetUsd: 1 }));
    const module = CharacterWorkModule({ store: s, gateway: { generate } as unknown as Pick<MediaGateway, "generate"> });
    await runWork(s, work, module, { until: "references" });
    // Ön görünüm karta yazılır; sağ görünüm çizilir ve puanlanır, karta yazma kesilir: ilerleme kaydı hakkın dolduğunu tutar.
    const original = CharacterRepository.prototype.updateIdentityCard;
    let saves = 0;
    const saveCard = vi.spyOn(CharacterRepository.prototype, "updateIdentityCard").mockImplementation(function (this: CharacterRepository, ...args: Parameters<CharacterRepository["updateIdentityCard"]>) {
      return ++saves === 2 ? Promise.reject(new Error("simulated crash")) : original.apply(this, args);
    });
    await expect(runWork(s, work, module, { only: "generate" })).rejects.toThrow("simulated crash");
    saveCard.mockRestore();
    expect(generate).toHaveBeenCalledTimes(4);
    const rejected = await listGallery(s, { kind: "character", projectId: project.id, characterId: character.id });
    expect(rejected.filter((item) => item.tags.includes("quality:rejected"))).toHaveLength(1);
    expect(work.input.identityProgress).toMatchObject({ side: { attempts: 3, bestItemId: expect.any(String), scores: expect.any(Object), issues: ["cut_off"] } });
    gateAgent.mockReset();
    gateAgent.mockImplementation(async (input) => ({ data: { recognizable: 8, fidelity: input?.references?.length ? 8 : null, limbs: null, defects: [] }, name: "asset-gate", model: "fake", costUsd: 0.01, durationMs: 1 }));

    await runWork(s, work, module, { only: "generate" });
    // Sağ için yeni istek yok; kalan dokuz görünüm birer kez.
    expect(generate).toHaveBeenCalledTimes(13);
    const card = (await new CharacterRepository(s).getIdentityCard(character.id))!;
    expect(card.slots!.find((slot) => slot.slotId === "right")?.issues?.map((issue) => issue.code)).toEqual(["cut_off"]);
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
    // Eksik sağ görünüm ve önceki işin kusurlu (kabul edilmemiş) arka görünümü çizilir.
    expect(generate).toHaveBeenCalledTimes(2);
    const gallery = new Map((await listGallery(s)).map((item) => [item.id, item]));
    const back = [...(await s.get(gallery.get(ids.back!)!.key))!];
    for (const call of generate.mock.calls) expect(call[0].refs.map((r) => [...r.bytes])).not.toContainEqual(back);
    const card = (await new CharacterRepository(s).getIdentityCard(id))!;
    expect(card.slots!.find((slot) => slot.slotId === "right")).toMatchObject({ group: "direction", label: "right" });
    expect(card.views).toMatchObject({ front: ids.front, side: expect.any(String), back: expect.any(String) });
    expect(card.views.back).not.toBe(ids.back);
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

// ---------------- seçmeli akış (F6) ----------------

type Req = { capability: string; prompt: string; refs?: unknown[] };
type Run = { noCache?: boolean; refId?: string };

function counting(s: FsAssetStore) {
  let n = 0;
  return vi.fn(async (_request: Req, _run: Run) => {
    const key = `assets/steps/${n++}.png`;
    await s.put(key, new Uint8Array([10 + n]));
    return { providerId: "fake:image", costMicros: 0, cacheHit: false, files: [{ key, uri: key, mimeType: "image/png" }] };
  });
}

const okGate = () => gateAgent.mockImplementation(async (input?: { references?: unknown[] }) => ({ data: { recognizable: 8, fidelity: input?.references?.length ? 8 : null, limbs: null, defects: [] }, name: "asset-gate", model: "fake", costUsd: 0, durationMs: 1 }));

async function stepped(input: Record<string, unknown> = {}, description = "Short dark hair") {
  const s = store();
  const repo = new ProjectRepo(s);
  const project = await repo.create("Steps");
  const character = await new CharacterRepository(s).create({ name: "Mina", description });
  const generate = counting(s);
  const work = await repo.createWork(project.id, "character", CharacterWorkInput.parse({ characterId: character.id, slots: [], ...input }));
  const module = CharacterWorkModule({ store: s, gateway: { generate } as unknown as Pick<MediaGateway, "generate"> });
  const act = async (body: CharacterWorkAction) => {
    const applied = await applyCharacterWorkAction(s, (await repo.getWork(project.id, work.id))!, body);
    await repo.saveWork(applied.work);
    const next = applied.run ? await runWork(s, applied.work, module) : applied.work;
    for (const key of Object.keys(work)) delete (work as unknown as Record<string, unknown>)[key];
    Object.assign(work, next);
    return applied;
  };
  const card = async () => (await new CharacterRepository(s).getIdentityCard(character.id))!;
  return { s, repo, project, character, generate, work, module, act, card };
}

describe("karakter işi: seçmeli akış ve eylemler (F6)", () => {
  it("iki aday çizer ve main'de bekler; seçimden sonra views'ta bekler; dört kutu seçilince tam dört istek; onayla biter", async () => {
    okGate();
    const t = await stepped();
    await runWork(t.s, t.work, t.module);
    expect(t.work.waitingFor).toBe("main");
    expect(t.generate).toHaveBeenCalledTimes(MAIN_CANDIDATES);
    expect(t.generate.mock.calls.map(([, run]) => run.noCache)).toEqual([false, true]);
    expect(t.generate.mock.calls[0]![0].capability).toBe("t2i");
    const candidates = t.work.input.mainCandidates as string[];
    expect(candidates).toHaveLength(2);
    expect(t.module.paidCalls!(t.work)).toBe(0);
    expect(t.work.activity?.some((entry) => typeof entry.text !== "string" && entry.text?.key === "log.work.waitingGate")).toBe(true);

    await t.act({ action: "select-main", itemId: candidates[1] });
    expect(t.work.waitingFor).toBe("views");
    expect(t.generate).toHaveBeenCalledTimes(2);
    expect((await t.card()).slots).toEqual([expect.objectContaining({ slotId: "front", itemId: candidates[1] })]);

    await t.act({ action: "generate-slots", slots: ["back", "right", "left", "expression-1"] });
    expect(t.generate).toHaveBeenCalledTimes(6);
    const prompts = t.generate.mock.calls.slice(2).map(([request]) => request.prompt);
    expect(prompts[0]).toContain("RIGHT edge");
    expect(prompts[1]).toContain("LEFT edge");
    expect(prompts[2]).toContain("rear view");
    expect(prompts.join(" ")).not.toContain("own right");
    expect(gateAgent.mock.calls.at(-1)![0]).toMatchObject({ view: expect.stringContaining("happy") });
    expect(t.work.waitingFor).toBe("review");
    expect((await t.card()).slots!.map((slot) => slot.slotId)).toEqual(["front", "right", "left", "back", "expression-1"]);
    expect(t.work.input.pendingDraws).toBe(0);

    await t.act({ action: "approve" });
    expect(isCardApproved(await t.card())).toBe(true);
    expect(t.work.done.review).toBeTruthy();
    expect(t.work.waitingFor).toBeUndefined();
    expect(t.generate).toHaveBeenCalledTimes(6);
  });

  it("panelde seçilen stil iş açılırken yazılır; stil alanı olmayan eski iş eskisi gibi okur", async () => {
    okGate();
    const fromPack = await stepped({ stylePackId: "flat-explainer" });
    await runWork(fromPack.s, fromPack.work, fromPack.module);
    expect(fromPack.generate.mock.calls[0]![0].prompt).toContain(`Art style: ${stylePackOf("flat-explainer")!.promptPrefix}.`);
    const own = await stepped({ stylePackId: "flat-explainer" });
    await new CharacterRepository(own.s).update(own.character.id, { artStyle: "kalem eskizi" });
    await runWork(own.s, own.work, own.module);
    // Stil iş açılırken yazıldı: kayıttaki sonraki değişiklik işi değiştirmez.
    expect(own.generate.mock.calls[0]![0].prompt).toContain(`Art style: ${stylePackOf("flat-explainer")!.promptPrefix}.`);
    const legacy = await stepped({ stylePackId: "flat-explainer" });
    delete legacy.work.input.artStyle;
    await legacy.repo.saveWork(legacy.work);
    await new CharacterRepository(legacy.s).update(legacy.character.id, { artStyle: "kalem eskizi" });
    await runWork(legacy.s, legacy.work, legacy.module);
    expect(legacy.generate.mock.calls[0]![0].prompt).toContain("Art style: kalem eskizi.");
  });

  it("tek görünüm yeniden çizilince yalnız bir istek; öbürleri ve eski resim duruyor, not isteme gidiyor", async () => {
    okGate();
    const t = await stepped();
    await runWork(t.s, t.work, t.module);
    await t.act({ action: "select-main", itemId: (t.work.input.mainCandidates as string[])[0] });
    await t.act({ action: "generate-slots", slots: ["right", "left", "back"] });
    await t.act({ action: "approve" });
    const before = await t.card();
    const oldLeft = before.slots!.find((slot) => slot.slotId === "left")!.itemId;
    const calls = t.generate.mock.calls.length;

    await t.act({ action: "redraw-slots", slots: ["left"], note: "  hold the hat  " });
    expect(t.generate).toHaveBeenCalledTimes(calls + 1);
    const [request, run] = t.generate.mock.calls.at(-1)!;
    expect(request.prompt).toContain("Note from the user: hold the hat.");
    expect(run).toMatchObject({ noCache: true, refId: "identity-left-r1-1" });
    const after = await t.card();
    const newLeft = after.slots!.find((slot) => slot.slotId === "left")!.itemId;
    expect(newLeft).not.toBe(oldLeft);
    for (const id of ["front", "right", "back"]) expect(after.slots!.find((slot) => slot.slotId === id)!.itemId).toBe(before.slots!.find((slot) => slot.slotId === id)!.itemId);
    const gallery = await listGallery(t.s, { characterId: t.character.id });
    expect(gallery.map((item) => item.id)).toContain(oldLeft);
    expect(gallery.find((item) => item.id === newLeft)?.tags).toContain("attempt:1.1");
    // Kendi eski resmi örnek olarak gitmez.
    expect(request.refs).toHaveLength(3);
    expect(isCardApproved(after)).toBe(false);
    expect(t.work.waitingFor).toBe("review");
    expect(t.work.input.redraw).toEqual({});
  });

  it("başka aday iki yeni aday çizer, eskiler kalır; not isteme gider", async () => {
    okGate();
    const t = await stepped();
    await runWork(t.s, t.work, t.module);
    const first = [...(t.work.input.mainCandidates as string[])];
    await t.act({ action: "select-main", itemId: first[0] });
    await t.act({ action: "redraw-main", note: "older" });
    expect(t.generate).toHaveBeenCalledTimes(4);
    expect(t.generate.mock.calls.at(-1)![0].prompt).toContain("Note from the user: older.");
    expect(t.work.input.mainCandidates).toEqual([...first, expect.any(String), expect.any(String)]);
    expect(t.work.waitingFor).toBe("main");
    await t.act({ action: "redraw-main" });
    expect(t.work.input.mainNote).toBeUndefined();
    expect(t.generate).toHaveBeenCalledTimes(6);
  });

  it("özel görünüm eklenir, çizilir ve sınırları denetlenir", async () => {
    okGate();
    const t = await stepped();
    await runWork(t.s, t.work, t.module);
    await t.act({ action: "select-main", itemId: (t.work.input.mainCandidates as string[])[0] });
    const added = await t.act({ action: "add-slot", label: " on horseback ", description: "in profile" });
    expect(added).toMatchObject({ run: false, slotId: "custom-1" });
    expect(t.work.input.customSlots).toEqual([{ slotId: "custom-1", label: "on horseback", description: "in profile" }]);
    await t.act({ action: "generate-slots", slots: ["custom-1"] });
    expect(t.generate).toHaveBeenCalledTimes(3);
    expect(t.generate.mock.calls.at(-1)![0].prompt).toContain("on horseback: in profile");
    expect((await t.card()).slots!.find((slot) => slot.slotId === "custom-1")).toMatchObject({ group: "custom", label: "on horseback", description: "in profile" });
    for (let i = 0; i < 5; i++) await t.act({ action: "add-slot", label: `view ${i}` });
    await expect(t.act({ action: "add-slot", label: "seventh" })).rejects.toMatchObject({ text: msg("err.character.customLimit", { max: 6 }), ysHttpStatus: 400 });
    await expect(t.act({ action: "add-slot", label: "x".repeat(41) })).rejects.toMatchObject({ ysHttpStatus: 400 });
    await expect(t.act({ action: "add-slot", label: "ok", description: "y".repeat(201) })).rejects.toMatchObject({ ysHttpStatus: 400 });
    await expect(t.act({ action: "add-slot", label: "   " })).rejects.toMatchObject({ ysHttpStatus: 400 });
    await expect(t.act({ action: "generate-slots", slots: ["custom-9"] })).rejects.toMatchObject({ text: msg("err.character.badSlot", { slot: "custom-9" }) });
  });

  it("bir kusurlu poz kalan pozları engellemez; yanlış yön bir kez kendiliğinden yeniden çizilir; kusur kabul edilebilir", async () => {
    const t = await stepped();
    let rightTries = 0;
    gateAgent.mockImplementation(async (input?: { references?: unknown[]; view?: string }) => {
      const view = input?.view ?? "";
      const issues = view.includes("RIGHT") && rightTries++ === 0 ? ["wrong_view"] : view.includes("walking") ? ["cut_off"] : [];
      return { data: { recognizable: 8, fidelity: input?.references?.length ? 8 : null, limbs: null, defects: [], issues }, name: "asset-gate", model: "fake", costUsd: 0, durationMs: 1 };
    });
    await runWork(t.s, t.work, t.module);
    await t.act({ action: "select-main", itemId: (t.work.input.mainCandidates as string[])[0] });
    await t.act({ action: "generate-slots", slots: ["right", "pose-1", "pose-2", "pose-3", "pose-4"] });
    // 2 aday + sağ iki kez + pose-2 üç kez + öbür üç poz birer kez.
    expect(t.generate).toHaveBeenCalledTimes(2 + 2 + 3 + 3);
    const card = await t.card();
    expect(card.slots!.find((slot) => slot.slotId === "right")?.issues).toBeUndefined();
    expect(card.slots!.find((slot) => slot.slotId === "pose-2")?.issues).toEqual([{ code: "cut_off", text: msg("character.issue.cut_off") }]);
    expect(card.poses.map((pose) => pose.id)).toEqual(["pose-1", "pose-3", "pose-4"]);
    expect(t.work.activity?.some((entry) => typeof entry.text !== "string" && entry.text?.key === "log.character.slotFlagged")).toBe(true);
    await t.act({ action: "approve" });
    await t.act({ action: "accept-slot", slotId: "pose-2" });
    const accepted = await t.card();
    expect(accepted.slots!.find((slot) => slot.slotId === "pose-2")?.acceptedAt).toBeTruthy();
    expect(accepted.poses).toHaveLength(4);
    expect(isCardApproved(accepted)).toBe(true);
    await t.act({ action: "accept-slot", slotId: "pose-1" });
    okGate();
  });

  it("kapısız eski iş aynı sayıda istekle durmadan biter", async () => {
    okGate();
    const s = store();
    const project = await new ProjectRepo(s).create("Legacy");
    const character = await new CharacterRepository(s).create({ name: "Mina", description: "Blue jacket" });
    const generate = counting(s);
    const work = await new ProjectRepo(s).createWork(project.id, "character", CharacterWorkInput.parse({ characterId: character.id, budgetUsd: 1 }));
    await runWork(s, work, CharacterWorkModule({ store: s, gateway: { generate } as unknown as Pick<MediaGateway, "generate"> }));
    expect(generate).toHaveBeenCalledTimes(CHARACTER_CARD_IMAGES);
    expect(work.waitingFor).toBeUndefined();
    expect(work.done.review).toBeTruthy();
    expect(work.input.slots).toBeUndefined();
    expect(generate.mock.calls.map(([, run]) => run.refId)).toEqual(["identity-front-1", "identity-side-1", "identity-back-1", ...[1, 2, 3, 4].map((n) => `identity-expression-${n}-1`), ...[1, 2, 3, 4].map((n) => `identity-pose-${n}-1`)]);
  });

  it("açılışta verilen ana resim aday çizdirmez; kartta önden görünüm varsa da çizilmez", async () => {
    okGate();
    const t = await stepped();
    const main = await addGalleryItem(t.s, new Uint8Array([7]), { media: "image", mimeType: "image/png", source: { kind: "photo", projectId: t.project.id, workId: "p1", stage: "generate" }, characterIds: [], tags: [] });
    t.work.input.mainItemId = main.id;
    await t.repo.saveWork(t.work);
    await runWork(t.s, t.work, t.module);
    expect(t.generate).not.toHaveBeenCalled();
    expect(t.work.waitingFor).toBe("views");
    expect((await t.card()).slots![0]).toMatchObject({ slotId: "front", itemId: main.id });

    // Var olan kartla açılan seçmeli iş.
    const second = await t.repo.createWork(t.project.id, "character", CharacterWorkInput.parse({ characterId: t.character.id, slots: ["back"] }));
    await runWork(t.s, second, t.module);
    expect(second.input.mainItemId).toBe(main.id);
    expect(t.generate).toHaveBeenCalledTimes(1);
    expect(second.waitingFor).toBe("review");

    const missing = await t.repo.createWork(t.project.id, "character", CharacterWorkInput.parse({ characterId: t.character.id, slots: [], mainItemId: "nope" }));
    await expect(runWork(t.s, missing, t.module)).rejects.toThrow("nope");
  });

  it("eylem hataları açık: aday değil, ana resim yok, ön kutu, bilinmeyen kutu, kartta olmayan, onaylanamaz, başka tür", async () => {
    okGate();
    const t = await stepped();
    await expect(t.act({ action: "generate-slots", slots: ["right"] })).rejects.toMatchObject({ text: msg("err.character.mainFirst"), ysHttpStatus: 409 });
    await expect(t.act({ action: "approve" })).rejects.toMatchObject({ ysHttpStatus: 400 });
    await expect(t.act({ action: "accept-slot", slotId: "right" })).rejects.toMatchObject({ text: msg("err.character.slotMissing", { slot: "right" }) });
    await runWork(t.s, t.work, t.module);
    await expect(t.act({ action: "select-main", itemId: "other" })).rejects.toMatchObject({ text: msg("err.character.notCandidate", { id: "other" }), ysHttpStatus: 400 });
    await expect(t.act({ action: "select-main" })).rejects.toMatchObject({ text: msg("err.character.notCandidate", { id: "-" }) });
    await expect(t.act({ action: "accept-slot" })).rejects.toMatchObject({ text: msg("err.character.slotMissing", { slot: "-" }) });
    await t.act({ action: "select-main", itemId: (t.work.input.mainCandidates as string[])[0] });
    await expect(t.act({ action: "generate-slots", slots: ["front"] })).rejects.toMatchObject({ text: msg("err.character.frontRedraw") });
    await expect(t.act({ action: "generate-slots", slots: ["nose"] })).rejects.toMatchObject({ text: msg("err.character.badSlot", { slot: "nose" }) });
    await expect(t.act({ action: "generate-slots", slots: [] })).rejects.toMatchObject({ text: msg("api.badJson") });
    await expect(t.act({ action: "generate-slots", slots: "right" })).rejects.toMatchObject({ text: msg("api.badJson") });
    await expect(t.act({ action: "redraw-slots", slots: ["back"] })).rejects.toMatchObject({ text: msg("err.character.slotMissing", { slot: "back" }) });
    await expect(t.act({ action: "redraw-slots", slots: ["front"] })).rejects.toMatchObject({ text: msg("err.character.frontRedraw") });
    await expect(t.act({ action: "redraw-main", note: 5 })).rejects.toMatchObject({ text: msg("api.badJson") });
    t.work.waitingFor = "cost";
    await t.repo.saveWork(t.work);
    await expect(t.act({ action: "approve" })).rejects.toMatchObject({ text: msg("err.character.notApprovable"), ysHttpStatus: 409 });
    const photo = await t.repo.createWork(t.project.id, "photo", { prompt: "x" });
    await expect(applyCharacterWorkAction(t.s, photo, { action: "approve" })).rejects.toMatchObject({ ysHttpStatus: 400 });
    expect(isCharacterWorkAction("select-main")).toBe(true);
    expect(isCharacterWorkAction("rebuild")).toBe(false);
  });

  it("eski bitmiş işte eylem seçmeli akışa geçirir; onay bitmiş işi kapatır, yarım işi bırakır", async () => {
    okGate();
    const s = store();
    const repo = new ProjectRepo(s);
    const project = await repo.create("Old");
    const character = await new CharacterRepository(s).create({ name: "Mina", description: "Blue jacket" });
    const generate = counting(s);
    const module = CharacterWorkModule({ store: s, gateway: { generate } as unknown as Pick<MediaGateway, "generate"> });
    const work = await repo.createWork(project.id, "character", CharacterWorkInput.parse({ characterId: character.id, budgetUsd: 1 }));
    await runWork(s, work, module);
    const applied = await applyCharacterWorkAction(s, work, { action: "generate-slots", slots: ["left"] });
    expect(applied.work.input.slots).toEqual(["left"]);
    expect(applied.work.done.generate).toBeUndefined();
    await repo.saveWork(applied.work);
    await runWork(s, applied.work, module);
    expect(generate).toHaveBeenCalledTimes(CHARACTER_CARD_IMAGES + 1);
    expect(applied.work.waitingFor).toBe("review");
    // Yarım (hiç çalışmamış) işte onay kartı onaylar, işin aşamalarına dokunmaz.
    const fresh = await repo.createWork(project.id, "character", CharacterWorkInput.parse({ characterId: character.id, budgetUsd: 1 }));
    const approved = await applyCharacterWorkAction(s, fresh, { action: "approve" });
    expect(approved.work.done.review).toBeUndefined();
    // Onaylı kartta yeniden onay aynı kartı bırakır.
    await applyCharacterWorkAction(s, applied.work, { action: "approve" });
    const card = (await new CharacterRepository(s).getIdentityCard(character.id))!;
    expect((await applyCharacterWorkAction(s, applied.work, { action: "approve" })).work.done.review).toBeTruthy();
    expect((await new CharacterRepository(s).getIdentityCard(character.id))!.approvedAt).toBe(card.approvedAt);
  });

  it("onay ucundan onaylanan kartın views ya da review'da bekleyen işleri biter, öbürleri kalır", async () => {
    okGate();
    const t = await stepped({ slots: ["back"] });
    await runWork(t.s, t.work, t.module);
    await t.act({ action: "select-main", itemId: (t.work.input.mainCandidates as string[])[0] });
    expect(t.work.waitingFor).toBe("review");
    const other = await t.repo.createWork(t.project.id, "character", CharacterWorkInput.parse({ characterId: t.character.id, slots: [] }));
    other.waitingFor = "views";
    await t.repo.saveWork(other);
    const costWait = await t.repo.createWork(t.project.id, "character", CharacterWorkInput.parse({ characterId: t.character.id, slots: [] }));
    costWait.waitingFor = "cost";
    await t.repo.saveWork(costWait);
    await t.repo.createWork(t.project.id, "photo", { prompt: "x", characterId: t.character.id });
    expect(await settleCharacterReviews(t.s, t.character.id)).toBe(2);
    expect((await t.repo.getWork(t.project.id, t.work.id))!).toMatchObject({ done: { review: expect.any(String) }, approved: { review: expect.any(String) } });
    const settledViews = (await t.repo.getWork(t.project.id, other.id))!;
    expect(settledViews.waitingFor).toBeUndefined();
    expect(settledViews.done).toMatchObject({ generate: expect.any(String), review: expect.any(String) });
    expect((await t.repo.getWork(t.project.id, costWait.id))!.waitingFor).toBe("cost");
  });

  it("harcama sorusunda kalan istek sayısı adaylar ve kutularla hesaplanır; tahmin sayısı kutulara göre", async () => {
    okGate();
    const t = await stepped({ slots: ["right", "back"] });
    expect(t.module.paidCalls!(t.work)).toBe(4);
    t.generate.mockImplementationOnce(async () => { throw new CostApprovalRequiredError("fal:img", "t2i", 10_000 as never, 0 as never); });
    await runWork(t.s, t.work, t.module);
    expect(t.work.waitingFor).toBe("cost");
    expect(t.work.costRequest?.usd).toBeCloseTo(0.04);
    expect(characterDrawCount({})).toBe(11);
    expect(characterDrawCount({ slots: ["front", "right", "right"] })).toBe(3);
    expect(characterDrawCount({ slots: ["back"], mainItemId: "x" })).toBe(1);
    const legacy: WorkState = { ...t.work, input: { characterId: "x", generatedCount: 4 } };
    expect(t.module.paidCalls!(legacy)).toBe(7);
    expect(t.module.paidCalls!({ ...t.work, input: { slots: [], mainItemId: "m", pendingDraws: 2 } })).toBe(2);
  });

  it("eylemden sonra harcama sorusu yalnız çizilecek kutuları sayar; çizilmiş kutu sayılmaz", async () => {
    okGate();
    const t = await stepped();
    await runWork(t.s, t.work, t.module);
    await t.act({ action: "select-main", itemId: (t.work.input.mainCandidates as string[])[0] });
    expect(t.work.input.pendingDraws).toBe(0);
    await t.act({ action: "generate-slots", slots: ["right", "left"] });
    expect(t.generate).toHaveBeenCalledTimes(4);
    // Üçüncü kutu istenirken harcama sorusu gelir: tutar bir resimlik, çizilmiş iki kutu sayılmaz.
    t.generate.mockImplementationOnce(async () => { throw new CostApprovalRequiredError("fal:img", "i2i_multiref", 10_000 as never, 0 as never); });
    const applied = await applyCharacterWorkAction(t.s, (await t.repo.getWork(t.project.id, t.work.id))!, { action: "generate-slots", slots: ["back"] });
    expect(applied.work.input.pendingDraws).toBe(1);
    expect(t.module.paidCalls!(applied.work)).toBe(1);
    await t.repo.saveWork(applied.work);
    await runWork(t.s, applied.work, t.module);
    expect(applied.work.waitingFor).toBe("cost");
    expect(applied.work.costRequest?.usd).toBeCloseTo(0.01);
    // Yeniden çizim ve başka aday da kuyruğa göre sayar; kartsız işte kutular sayılır.
    expect((await applyCharacterWorkAction(t.s, structuredClone(applied.work), { action: "redraw-slots", slots: ["right"] })).work.input.pendingDraws).toBe(2);
    const redrawMain = await applyCharacterWorkAction(t.s, structuredClone(applied.work), { action: "redraw-main" });
    expect(redrawMain.work.input.pendingDraws).toBe(1);
    expect(t.module.paidCalls!(redrawMain.work)).toBe(MAIN_CANDIDATES + 1);
  });

  it("başka adaydan sonra karttaki eski ana resme dönülebilir; başka bir resim seçilemez", async () => {
    okGate();
    const t = await stepped();
    await runWork(t.s, t.work, t.module);
    const [first] = t.work.input.mainCandidates as string[];
    // Yeni iş ana resmi açılışta alır: aday listesinde yok, yalnız kartta duruyor.
    const next = await t.repo.createWork(t.project.id, "character", CharacterWorkInput.parse({ characterId: t.character.id, slots: [], mainItemId: first }));
    await runWork(t.s, next, t.module);
    expect(next.waitingFor).toBe("views");
    const redraw = await applyCharacterWorkAction(t.s, next, { action: "redraw-main" });
    await t.repo.saveWork(redraw.work);
    await runWork(t.s, redraw.work, t.module);
    expect(redraw.work.waitingFor).toBe("main");
    expect(redraw.work.input.mainCandidates).toHaveLength(MAIN_CANDIDATES);
    expect(redraw.work.input.mainCandidates).not.toContain(first);
    const back = await applyCharacterWorkAction(t.s, redraw.work, { action: "select-main", itemId: first });
    expect(back.work.input.mainItemId).toBe(first);
    expect((await t.card()).slots!.find((slot) => slot.slotId === "front")?.itemId).toBe(first);
    await expect(applyCharacterWorkAction(t.s, redraw.work, { action: "select-main", itemId: "elsewhere" })).rejects.toMatchObject({ text: msg("err.character.notCandidate", { id: "elsewhere" }) });
  });

  it("başka işte eklenen özel görünüm bu işte yeniden çizilir", async () => {
    okGate();
    const t = await stepped();
    await runWork(t.s, t.work, t.module);
    await t.act({ action: "select-main", itemId: (t.work.input.mainCandidates as string[])[0] });
    await t.act({ action: "add-slot", label: "on horseback", description: "in profile" });
    await t.act({ action: "add-slot", label: "kneeling" });
    await t.act({ action: "generate-slots", slots: ["custom-1", "custom-2"] });
    expect(t.generate).toHaveBeenCalledTimes(4);
    const old = (await t.card()).slots!.find((slot) => slot.slotId === "custom-1")!.itemId;
    // Yeni iş: özel kutu tarifi yalnız kartta.
    const next = await t.repo.createWork(t.project.id, "character", CharacterWorkInput.parse({ characterId: t.character.id, slots: [] }));
    await runWork(t.s, next, t.module);
    expect(next.waitingFor).toBe("views");
    const applied = await applyCharacterWorkAction(t.s, next, { action: "redraw-slots", slots: ["custom-1"] });
    expect(applied.work.input.pendingDraws).toBe(1);
    await t.repo.saveWork(applied.work);
    await runWork(t.s, applied.work, t.module);
    expect(t.generate).toHaveBeenCalledTimes(5);
    expect(t.generate.mock.calls.at(-1)![0].prompt).toContain("on horseback: in profile");
    // Tarifsiz özel kutu da karttan bulunur.
    expect((await applyCharacterWorkAction(t.s, structuredClone(applied.work), { action: "redraw-slots", slots: ["custom-2"] })).work.input.pendingDraws).toBe(1);
    const redrawn = (await t.card()).slots!.find((slot) => slot.slotId === "custom-1")!;
    expect(redrawn).toMatchObject({ label: "on horseback", description: "in profile" });
    expect(redrawn.itemId).not.toBe(old);
  });

  it("iptal edilen aday çizimi kaldığı yerden sürer: çizilmiş aday yeniden istenmez", async () => {
    okGate();
    const t = await stepped();
    const controller = new AbortController();
    t.generate.mockImplementationOnce(async () => {
      const key = "assets/steps/cancel.png";
      await t.s.put(key, new Uint8Array([1]));
      controller.abort();
      return { providerId: "fake:image", costMicros: 0, cacheHit: false, files: [{ key, uri: key, mimeType: "image/png" }] };
    });
    await expect(runWork(t.s, t.work, t.module, { signal: controller.signal })).rejects.toThrow();
    const stopped = (await t.repo.getWork(t.project.id, t.work.id))!;
    expect(stopped.stoppedAt).toBeTruthy();
    expect(stopped.input.mainCandidates).toHaveLength(1);
    await runWork(t.s, stopped, t.module);
    expect(t.generate).toHaveBeenCalledTimes(2);
    expect(stopped.input.mainCandidates).toHaveLength(2);
    expect(stopped.waitingFor).toBe("main");
    // Kayıtlı ama galeriye yazılmamış aday yeniden çizilmez.
    stopped.input.mainTarget = 3;
    stopped.input.mainPending = { attempt: 3, fileKey: "assets/steps/cancel.png", mimeType: "image/png", prompt: "p", providerId: "fake:image", costMicros: 0, priceKnown: false };
    await t.repo.saveWork(stopped);
    await runWork(t.s, stopped, t.module);
    expect(t.generate).toHaveBeenCalledTimes(2);
    expect(stopped.input.mainCandidates).toHaveLength(3);
    stopped.input.mainTarget = 4;
    stopped.input.mainPending = { attempt: 4, fileKey: "assets/steps/gone.png", mimeType: "image/png", prompt: "p", providerId: "fake:image", costMicros: 0 };
    await t.repo.saveWork(stopped);
    await expect(runWork(t.s, stopped, t.module)).rejects.toThrow(LocalizedError);
    t.generate.mockImplementationOnce(async () => ({ providerId: "fake:image", costMicros: 0, cacheHit: false, files: [] }));
    delete stopped.input.mainPending;
    await t.repo.saveWork(stopped);
    await expect(runWork(t.s, stopped, t.module)).rejects.toThrow();
  });

  it("benzerlik ajanı çalışırken yazılan tarif korunur", async () => {
    okGate();
    const t = await stepped({}, "");
    const photo = await addGalleryItem(t.s, new Uint8Array([9]), { media: "image", mimeType: "image/jpeg", source: { kind: "photo", projectId: t.project.id, workId: "u", stage: "generate" }, characterIds: [], tags: [] });
    const characters = new CharacterRepository(t.s);
    await characters.update(t.character.id, { referenceItemIds: [photo.id] });
    describeAgent.mockImplementationOnce(async () => {
      await characters.update(t.character.id, { description: "kullanıcının tarifi" });
      return { description: "Face: oval.", distinctive: ["round glasses"] };
    });
    await runWork(t.s, t.work, t.module, { until: "brief" });
    expect((await characters.get(t.character.id))!.description).toBe("kullanıcının tarifi");
  });

  it("fotoğraf verilip tarif boşsa görünüşü benzerlik ajanı yazar; birden çok kişide tarif seçme ipucu olur", async () => {
    okGate();
    const t = await stepped({}, "");
    const photo = await addGalleryItem(t.s, new Uint8Array([5]), { media: "image", mimeType: "image/jpeg", source: { kind: "photo", projectId: t.project.id, workId: "u", stage: "generate" }, characterIds: [], tags: [] });
    const characters = new CharacterRepository(t.s);
    await characters.update(t.character.id, { referenceItemIds: [photo.id] });
    const onAgentResult = vi.fn();
    const onAgentFailure = vi.fn();
    const module = CharacterWorkModule({ store: t.s, gateway: { generate: t.generate } as unknown as Pick<MediaGateway, "generate">, onAgentResult, onAgentFailure });
    describeAgent.mockImplementationOnce(async (_input, _deps, onResult) => {
      await onResult?.({ name: "likeness-analyst", model: "fake", costUsd: 0.01, durationMs: 1 });
      throw new LocalizedError(msg("err.character.photoMultiple"));
    });
    await expect(runWork(t.s, t.work, module)).rejects.toThrow("birden çok kişi");
    expect(onAgentResult).toHaveBeenCalledTimes(1);
    expect((await t.repo.getWork(t.project.id, t.work.id))!.input.describe).toBe("pending");
    await characters.update(t.character.id, { description: "the woman on the left" });
    await runWork(t.s, t.work, module, { until: "brief" });
    expect(describeAgent.mock.calls.at(-1)![0]).toMatchObject({ subject: "the woman on the left" });
    expect(await characters.get(t.character.id)).toMatchObject({ description: "Face: oval.", distinctive: ["round glasses"] });
    expect(t.work.input.describe).toBeUndefined();
    expect(t.work.activity?.some((entry) => typeof entry.text !== "string" && entry.text?.key === "log.character.described")).toBe(true);
    await runWork(t.s, t.work, module);
    expect(t.generate.mock.calls[0]![0].capability).toBe("i2i_multiref");

    // Ajan hatası faturalanır; reddedilen fotoğraf düz hata, iş girdisi değişmez.
    const t2 = await stepped({}, "");
    await new CharacterRepository(t2.s).update(t2.character.id, { referenceItemIds: [(await addGalleryItem(t2.s, new Uint8Array([6]), { media: "image", mimeType: "image/png", source: { kind: "photo", projectId: t2.project.id, workId: "u", stage: "generate" }, characterIds: [], tags: [] })).id], distinctive: ["scar"] });
    const failures = vi.fn();
    const module2 = CharacterWorkModule({ store: t2.s, gateway: { generate: t2.generate } as unknown as Pick<MediaGateway, "generate">, onAgentFailure: failures });
    describeAgent.mockImplementationOnce(async () => { throw new FakeAgentError("agent down"); });
    await expect(runWork(t2.s, t2.work, module2)).rejects.toThrow("agent down");
    expect(failures).toHaveBeenCalledTimes(1);
    describeAgent.mockImplementationOnce(async () => { throw new LocalizedError(msg("err.character.photoRejected")); });
    await expect(runWork(t2.s, t2.work, module2)).rejects.toThrow("Tarifini kendin");
    expect(t2.work.input.describe).toBeUndefined();
    await runWork(t2.s, t2.work, module2, { until: "brief" });
    expect((await new CharacterRepository(t2.s).get(t2.character.id))!.distinctive).toEqual(["scar"]);
    describeAgent.mockClear();
    // Tarif yazılıysa ajan çağrılmaz.
    const t3 = await stepped();
    await runWork(t3.s, t3.work, t3.module, { until: "brief" });
    expect(describeAgent).not.toHaveBeenCalled();
    void onAgentFailure;
    void approveCard;
  });

  it("kenar durumlar: kartsız ve adaysız eylemler, notsuz yeniden çizim, tarifsiz özel görünüm, eski işte ekleme, görünüm durağından onay", async () => {
    okGate();
    const t = await stepped({ agentModels: { "asset-gate": "claude-haiku-5-5" } });
    // Henüz kart ve aday yokken.
    await expect(t.act({ action: "select-main", itemId: "x" })).rejects.toMatchObject({ text: msg("err.character.notCandidate", { id: "x" }) });
    await expect(t.act({ action: "redraw-slots", slots: ["back"] })).rejects.toMatchObject({ text: msg("err.character.slotMissing", { slot: "back" }) });
    expect((await t.act({ action: "add-slot", label: "kneeling" })).slotId).toBe("custom-1");
    // Kartsız işte harcama sorusu istenen kutuları sayar (ön görünüm hariç).
    const cardless = await t.repo.createWork(t.project.id, "character", CharacterWorkInput.parse({ characterId: "nobody", slots: ["front", "right"] }));
    expect((await applyCharacterWorkAction(t.s, cardless, { action: "redraw-main" })).work.input.pendingDraws).toBe(1);
    t.generate.mockImplementationOnce(async () => {
      const key = "assets/steps/unpriced.png";
      await t.s.put(key, new Uint8Array([3]));
      return { providerId: "fake:image", costMicros: 0, priceKnown: false as const, cacheHit: false, files: [{ key, uri: key, mimeType: "image/png" }] } as never;
    });
    expect((await t.act({ action: "redraw-main" })).work.input.mainTarget).toBe(MAIN_CANDIDATES);
    // `redraw-main` işi çalıştırdı: iki aday çizildi, ilki fiyat bildirmeyen servisten.
    expect(t.work.waitingFor).toBe("main");
    const first = (await listGallery(t.s, { characterId: t.character.id })).find((item) => item.id === (t.work.input.mainCandidates as string[])[0]);
    expect(first?.priceKnown).toBe(false);
    await t.act({ action: "select-main", itemId: (t.work.input.mainCandidates as string[])[0] });
    expect(t.work.waitingFor).toBe("views");
    // Görünüm durağından onay: yalnız önden görünümle de olur.
    await t.act({ action: "approve" });
    expect(t.work.done).toMatchObject({ generate: expect.any(String), review: expect.any(String) });
    await t.act({ action: "generate-slots", slots: ["custom-1", "back"] });
    expect(t.generate.mock.calls.slice(-2).map(([request]) => request.prompt.includes("kneeling"))).toEqual([false, true]);
    await t.act({ action: "redraw-slots", slots: ["back"] });
    expect(t.work.input.redraw).toEqual({});
    expect(t.generate.mock.calls.at(-1)![0].prompt).not.toContain("Note from the user");

    // Eski bitmiş iş: ekleme ve yeniden çizim seçmeli akışa geçirir.
    const s = store();
    const repo = new ProjectRepo(s);
    const project = await repo.create("Legacy edits");
    const character = await new CharacterRepository(s).create({ name: "Mina", description: "Blue jacket" });
    const generate = counting(s);
    const module = CharacterWorkModule({ store: s, gateway: { generate } as unknown as Pick<MediaGateway, "generate"> });
    const legacy = await repo.createWork(project.id, "character", CharacterWorkInput.parse({ characterId: character.id, budgetUsd: 1 }));
    await runWork(s, legacy, module);
    const added = await applyCharacterWorkAction(s, structuredClone(legacy), { action: "add-slot", label: "waving", description: "both hands" });
    expect(added.work.input.slots).toEqual([]);
    const again = await applyCharacterWorkAction(s, legacy, { action: "redraw-slots", slots: ["pose-1"] });
    expect(again.work.input.slots).toEqual(["pose-1"]);
    await repo.saveWork(again.work);
    await runWork(s, again.work, module);
    expect(generate).toHaveBeenCalledTimes(CHARACTER_CARD_IMAGES + 1);
    expect(module.paidCalls!({ ...legacy, input: { characterId: character.id } })).toBe(CHARACTER_CARD_IMAGES);
  });

  it("seçmeli işte kart onaylıysa inceleme beklemez; önden görünümü kusurlu kart ana resim sayılmaz", async () => {
    okGate();
    const t = await stepped({ slots: ["back"] });
    await runWork(t.s, t.work, t.module);
    await t.act({ action: "select-main", itemId: (t.work.input.mainCandidates as string[])[0] });
    await new CharacterRepository(t.s).updateIdentityCard(t.character.id, (card) => approveCard(card, new Date().toISOString()));
    const next = await t.repo.createWork(t.project.id, "character", CharacterWorkInput.parse({ characterId: t.character.id, slots: ["back"] }));
    await runWork(t.s, next, t.module);
    expect(next.done.review).toBeTruthy();
    expect(next.waitingFor).toBeUndefined();
    // Önden görünümü kusurlu kart: ana resim sayılmaz, yan görünüm çizilmez; iki aday çizilip main'de beklenir.
    await new CharacterRepository(t.s).updateIdentityCard(t.character.id, (card) => withCardSlots(card, card.slots!.map((slot) => (slot.slotId === "front" ? { ...slot, issues: [{ code: "no_face" as const, text: msg("character.issue.no_face") }] } : slot)), new Date().toISOString()));
    const flawedFront = (await t.card()).slots!.find((slot) => slot.slotId === "front")!.itemId;
    const before = t.generate.mock.calls.length;
    const flawed = await t.repo.createWork(t.project.id, "character", CharacterWorkInput.parse({ characterId: t.character.id, slots: ["right"] }));
    await runWork(t.s, flawed, t.module);
    expect(flawed.waitingFor).toBe("main");
    expect(t.generate.mock.calls.length - before).toBe(MAIN_CANDIDATES);
    expect((await t.card()).slots!.some((slot) => slot.slotId === "right")).toBe(false);
    // İnceleme aşaması da kullanılamaz ön görünümle açık hata verir.
    await expect(t.module.stages.review!(flawed, {})).rejects.toThrow("ana resmi");
    // Kusurlu ön görünüm açılışta ana resim olarak verilirse kullanıcının seçimi sayılır: kusursuz yazılır, adaysız sürer.
    const chosen = await t.repo.createWork(t.project.id, "character", CharacterWorkInput.parse({ characterId: t.character.id, slots: ["right"], mainItemId: flawedFront }));
    await runWork(t.s, chosen, t.module);
    expect(t.generate.mock.calls.length - before).toBe(MAIN_CANDIDATES + 1);
    expect((await t.card()).slots!.find((slot) => slot.slotId === "front")).toMatchObject({ itemId: flawedFront });
    expect((await t.card()).slots!.find((slot) => slot.slotId === "front")?.issues).toBeUndefined();
  });
});

// ---------------- inceleme bulguları (4-karakter.md) ----------------

const unknownResult = () => new SubmittedJobError(msg("gw.submitted", { job: "job-7", error: "body: secret" }), "job-7");

describe("sonucu bilinmeyen ücretli çizim kendiliğinden tekrar gönderilmez", () => {
  const refsFor = async (s: FsAssetStore, projectId: string) => {
    const seed = await new ProjectRepo(s).createWork(projectId, "character", {});
    const refs: string[] = [];
    for (const byte of [103, 104]) refs.push((await addGalleryItem(s, new Uint8Array([byte]), { media: "image", mimeType: "image/png", source: { kind: "character", projectId, workId: seed.id, stage: "generate" }, characterIds: [], tags: [] })).id);
    return refs;
  };

  it("iki referanslı istek tek referansla yeniden gönderilmez; iş kimliği saklanır, başka eylem de göndermez", async () => {
    okGate();
    const s = store();
    const repo = new ProjectRepo(s);
    const project = await repo.create("Unknown");
    const referenceItemIds = await refsFor(s, project.id);
    const character = await new CharacterRepository(s).create({ name: "Mina", description: "Blue jacket", referenceItemIds });
    const ok = counting(s);
    let failing = false;
    const generate = vi.fn(async (request: Req, run: Run) => {
      if (failing && run.refId?.startsWith("identity-side")) throw unknownResult();
      return ok(request, run);
    });
    const work = await repo.createWork(project.id, "character", CharacterWorkInput.parse({ characterId: character.id, slots: [], budgetUsd: 2 }));
    const module = CharacterWorkModule({ store: s, gateway: { generate } as unknown as Pick<MediaGateway, "generate"> });
    const sides = () => generate.mock.calls.filter(([, run]) => run.refId?.startsWith("identity-side")).length;
    const act = async (body: CharacterWorkAction) => {
      const applied = await applyCharacterWorkAction(s, (await repo.getWork(project.id, work.id))!, body);
      await repo.saveWork(applied.work);
      return runWork(s, applied.work, module);
    };
    await runWork(s, work, module);
    await act({ action: "select-main", itemId: (work.input.mainCandidates as string[])[0] });
    failing = true;
    const before = generate.mock.calls.length;
    await expect(act({ action: "generate-slots", slots: ["right"] })).rejects.toMatchObject({ text: msg("err.character.drawUnknown", { slot: "right", job: "job-7" }) });
    expect(generate.mock.calls.length).toBe(before + 1);
    expect((await repo.getWork(project.id, work.id))!.input.unknownDraws).toMatchObject({ right: { jobId: "job-7" } });
    expect(JSON.stringify((await repo.getWork(project.id, work.id))!.lastError)).not.toContain("secret");
    // Başka bir kutu istemek belirsiz kutuyu yeniden göndermez: öbürü çizilir, iş yine aynı soruyla durur.
    failing = false;
    await expect(act({ action: "generate-slots", slots: ["back"] })).rejects.toMatchObject({ text: msg("err.character.drawUnknown", { slot: "right", job: "job-7" }) });
    expect(sides()).toBe(1);
    expect((await new CharacterRepository(s).getIdentityCard(character.id))!.views.back).toBeTruthy();
    // Kutuyu adıyla istemek kullanıcının kararıdır.
    await act({ action: "generate-slots", slots: ["right"] });
    expect(sides()).toBe(2);
    expect((await repo.getWork(project.id, work.id))!.input.unknownDraws).toEqual({});
  });

  it("servis iş kimliği vermese de durur; kimlik yerine soru işareti yazar", async () => {
    okGate();
    const s = store();
    const repo = new ProjectRepo(s);
    const project = await repo.create("Unknown no id");
    const character = await new CharacterRepository(s).create({ name: "Mina", description: "Blue jacket" });
    const generate = vi.fn(async (): Promise<never> => { throw new SubmittedJobError(msg("gw.submitted", { job: "?", error: "x" })); });
    const work = await repo.createWork(project.id, "character", CharacterWorkInput.parse({ characterId: character.id, slots: [], budgetUsd: 2 }));
    const module = CharacterWorkModule({ store: s, gateway: { generate } as unknown as Pick<MediaGateway, "generate"> });
    await expect(runWork(s, work, module)).rejects.toMatchObject({ text: msg("err.character.drawUnknown", { slot: "main", job: "?" }) });
    expect(work.input.unknownDraws).toMatchObject({ main: { at: expect.any(String) } });
    expect(Object.keys((work.input.unknownDraws as Record<string, object>).main!)).toEqual(["at"]);
  });

  it("ana resim adayında ve kutusuz işin ön görünümünde de durur; devam (işaret silinince) yeniden gönderir", async () => {
    okGate();
    for (const input of [{ slots: [] }, {}]) {
      const s = store();
      const repo = new ProjectRepo(s);
      const project = await repo.create("Unknown main");
      const character = await new CharacterRepository(s).create({ name: "Mina", description: "Blue jacket" });
      const ok = counting(s);
      let failing = true;
      const generate = vi.fn(async (request: Req, run: Run) => {
        if (failing) throw unknownResult();
        return ok(request, run);
      });
      const work = await repo.createWork(project.id, "character", CharacterWorkInput.parse({ characterId: character.id, ...input, budgetUsd: 2 }));
      const module = CharacterWorkModule({ store: s, gateway: { generate } as unknown as Pick<MediaGateway, "generate"> });
      await expect(runWork(s, work, module)).rejects.toMatchObject({ text: { key: "err.character.drawUnknown" } });
      failing = false;
      await expect(runWork(s, work, module)).rejects.toMatchObject({ text: { key: "err.character.drawUnknown" } });
      expect(generate).toHaveBeenCalledTimes(1);
      delete work.input.unknownDraws;
      await repo.saveWork(work);
      await runWork(s, work, module);
      expect(generate.mock.calls.length).toBeGreaterThan(1);
    }
  });

  it("başka aday istemek ya da eldeki adayı seçmek ana resmin işaretini kaldırır", async () => {
    okGate();
    for (const action of ["redraw-main", "select-main"] as const) {
      const t = await stepped({ budgetUsd: 2 });
      t.generate.mockImplementationOnce(t.generate.getMockImplementation()!);
      t.generate.mockImplementationOnce(async () => { throw unknownResult(); });
      await expect(runWork(t.s, t.work, t.module)).rejects.toMatchObject({ text: { key: "err.character.drawUnknown" } });
      const candidate = (t.work.input.mainCandidates as string[])[0]!;
      await t.act({ action, itemId: candidate });
      expect(t.work.input.unknownDraws).toEqual({});
      expect(t.work.lastError).toBeUndefined();
    }
  });
});

describe("eski işten yan görünüm güncel ana resmi geri almaz", () => {
  const two = async () => {
    okGate();
    const t = await stepped({ budgetUsd: 2 });
    await runWork(t.s, t.work, t.module);
    const [a] = t.work.input.mainCandidates as string[];
    await t.act({ action: "select-main", itemId: a });
    await t.act({ action: "generate-slots", slots: ["right"] });
    // Başka bir iş yeni ana resmi seçip onaylar.
    const b = (await addGalleryItem(t.s, new Uint8Array([200]), { media: "image", mimeType: "image/png", source: { kind: "character", projectId: t.project.id, workId: "b", stage: "generate" }, characterIds: [t.character.id], tags: [] })).id;
    const characters = new CharacterRepository(t.s);
    const card = await t.card();
    await characters.saveIdentityCard(t.character.id, approveCard(withCardSlots(card, card.slots!.map((slot) => (slot.slotId === "front" ? { ...slot, itemId: b } : slot)), new Date().toISOString()), new Date().toISOString()));
    return { ...t, a: a!, b };
  };

  it("yeniden çizim güncel kartı kullanır ve kartın ilerlediğini söyler", async () => {
    const t = await two();
    const applied = await t.act({ action: "redraw-slots", slots: ["right"] });
    expect(applied.mainMoved).toBe(true);
    expect((await t.card()).views.front).toBe(t.b);
    expect(t.work.input.mainItemId).toBe(t.b);
    expect(t.work.activity?.some((entry) => typeof entry.text !== "string" && entry.text?.key === "log.character.mainMoved")).toBe(true);
    const again = await t.act({ action: "generate-slots", slots: ["back"] });
    expect(again.mainMoved).toBeUndefined();
    expect((await t.card()).views.front).toBe(t.b);
  });

  it("eski işin devamı da (eylemsiz) eski ana resmi yazmaz; işaretsiz eski kayıtta da", async () => {
    const t = await two();
    for (const marked of [true, false]) {
      if (!marked) delete t.work.input.mainApplied;
      t.work.input.mainItemId = t.a;
      delete t.work.done.generate;
      delete t.work.done.review;
      await t.repo.saveWork(t.work);
      await runWork(t.s, t.work, t.module);
      expect((await t.card()).views.front).toBe(t.b);
      expect(isCardApproved(await t.card())).toBe(true);
      expect(t.work.input.mainItemId).toBe(t.b);
    }
  });
});

describe("“Bunu kullan” yalnız görülen resmi kabul eder", () => {
  const flaggedRight = async () => {
    const s = store();
    const project = await new ProjectRepo(s).create("Accept");
    const { id, ids } = await putSlotCard(s, "Mina", [{ id: "front", color: "#c33" }, { id: "right", color: "#3c3", flawed: true }]);
    const work = await new ProjectRepo(s).createWork(project.id, "character", CharacterWorkInput.parse({ characterId: id, slots: [] }));
    const card = async () => (await new CharacterRepository(s).getIdentityCard(id))!;
    return { s, work, ids, card };
  };

  it("kutuda başka resim varsa reddeder; kimlik verilmezse hangisini kabul ettiğini söyler", async () => {
    const t = await flaggedRight();
    await expect(applyCharacterWorkAction(t.s, t.work, { action: "accept-slot", slotId: "right", itemId: "eski-resim" })).rejects.toMatchObject({ text: msg("err.character.slotChanged", { slot: "right" }), ysHttpStatus: 409 });
    expect((await t.card()).slots!.find((slot) => slot.slotId === "right")!.acceptedAt).toBeUndefined();
    await expect(applyCharacterWorkAction(t.s, t.work, { action: "accept-slot", slotId: "right", itemId: t.ids.right })).resolves.toMatchObject({ accepted: { slotId: "right", itemId: t.ids.right } });
    await expect(applyCharacterWorkAction(t.s, t.work, { action: "accept-slot", slotId: "right" })).resolves.toMatchObject({ accepted: { slotId: "right", itemId: t.ids.right } });
  });

  it("onay eylemi hangi resimleri onayladığını söyler", async () => {
    const t = await flaggedRight();
    await expect(applyCharacterWorkAction(t.s, t.work, { action: "approve" })).resolves.toMatchObject({ approved: [t.ids.front, t.ids.right] });
  });
});
