import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AgentError, type AgentDeps, type QueryFn } from "@ys/agents";
import { LocalizedError, msg } from "@ys/core";
import { AllProvidersFailedError, BudgetExceededError, InMemoryLedger, MediaGateway, NoProviderError, type GatewayEvent, type ProviderAdapter } from "@ys/media-gateway";
import { FsAssetStore } from "@ys/storage";
import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ACTIVITY_LIMIT, STALL_AFTER_MS } from "../src/index.ts";
import { CharacterRepository } from "../src/characters.ts";
import { CharacterWorkModule } from "../src/character-work.ts";
import { GameAssetWorkModule } from "../src/game-asset-work.ts";
import { Model3dWorkModule } from "../src/model3d.ts";
import { PhotoWorkModule } from "../src/photo.ts";
import {
  appendWorkActivity,
  gateMsg,
  logWorkModelChoices,
  stageMsg,
  workAgentDepsWithActivity,
  workGatewayWithActivity,
} from "../src/work-activity.ts";
import { ProjectRepo, queryGallery, runWork, workStatus, type WorkModule, type WorkState } from "../src/works.ts";

const tempDirs: string[] = [];
const createStore = () => {
  const dir = mkdtempSync(join(tmpdir(), "ys-work-activity-"));
  tempDirs.push(dir);
  return new FsAssetStore(dir);
};

afterEach(() => {
  while (tempDirs.length) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

async function makePng(width = 64, height = 64, bg = { r: 255, g: 0, b: 255, alpha: 1 }): Promise<Uint8Array> {
  return new Uint8Array(await sharp({ create: { width, height, channels: 4, background: bg } }).png().toBuffer());
}

function fakeQuery(output: unknown): QueryFn {
  return (() => (async function* () {
    yield {
      type: "result",
      subtype: "success",
      is_error: false,
      total_cost_usd: 0.012,
      duration_ms: 420,
      structured_output: output,
    };
  })()) as unknown as QueryFn;
}

describe("WorkState activity log, redaction, and stall detection", () => {
  it("persists the first running stage and its log before awaiting stage work", async () => {
    const store = createStore();
    const repo = new ProjectRepo(store);
    const project = await repo.create("Early work state");
    const work = await repo.createWork(project.id, "photo", { prompt: "Hat" });
    let release!: () => void;
    let markStarted!: () => void;
    const wait = new Promise<void>((resolve) => { release = resolve; });
    const started = new Promise<void>((resolve) => { markStarted = resolve; });
    const pending = runWork(store, work, { kind: "photo", stages: { brief: async () => { markStarted(); await wait; } } }, { only: "brief" });
    await started;
    const saved = await repo.getWork(project.id, work.id);
    expect(saved).toMatchObject({ activeStage: "brief", heartbeatAt: expect.any(String) });
    expect(saved?.activity?.[0]?.text?.key).toBe("log.work.stageStart");
    release();
    await pending;
  });

  it("records pinned provider and per-role overrides as redacted message events", () => {
    const state: WorkState = { id: "w-models", projectId: "p1", kind: "photo", createdAt: new Date().toISOString(), input: {}, done: {}, approved: {}, stats: {} };
    logWorkModelChoices((entry) => appendWorkActivity(state, { ...entry, level: entry.level ?? "info", stage: entry.stage ?? "generate" }), "generate", "fal:image", { "art-director": "claude-haiku-5-5", invalid: "Bearer secret_model" });
    expect(state.activity).toEqual(expect.arrayContaining([
      expect.objectContaining({ provider: "fal:image", text: msg("log.work.providerPinned", { provider: "fal:image" }) }),
      expect.objectContaining({ model: "claude-haiku-5-5", text: msg("log.work.agentOverride", { agent: "art-director", model: "claude-haiku-5-5" }) }),
    ]));
    expect(state.activity?.at(-1)).toMatchObject({ model: "Bearer [gizli]", msg: expect.not.stringContaining("secret_model") });
  });

  it("logs pinned provider failures raised before gateway events, but not budget stops", async () => {
    const errors = [
      new NoProviderError(msg("gw.noProvider", { capability: "t2i", quality: "balanced", tier: "economy" })),
      new AllProvidersFailedError([]),
      new BudgetExceededError(msg("gw.budget", { episode: "e1" })),
    ];
    const logged: Array<{ text: unknown }> = [];
    for (const error of errors) {
      const gateway = workGatewayWithActivity({ generate: async () => { throw error; } } as never, (entry) => logged.push(entry), "generate");
      await expect(gateway.generate({ providerId: "fal:pinned", capability: "t2i" } as never, { policy: { tier: "economy" } } as never)).rejects.toBe(error);
    }
    expect(logged.map((entry) => (entry.text as { key?: string }).key)).toEqual([
      "log.work.pinnedProviderFailed",
      "log.work.pinnedProviderFailed",
    ]);
    const silent = workGatewayWithActivity({ generate: async () => { throw errors[0]; } } as never, (entry) => logged.push(entry), "generate", false);
    await expect(silent.generate({ providerId: "fal:pinned", capability: "t2i" } as never, { policy: { tier: "economy" } } as never)).rejects.toBe(errors[0]);
    expect(logged).toHaveLength(2);
  });

  it("PhotoWorkModule writes pinned provider and role selections at generation start", async () => {
    const store = createStore();
    const repo = new ProjectRepo(store);
    const project = await repo.create("Pinned selections");
    const work = await repo.createWork(project.id, "photo", {
      mode: "single", prompt: "A red bicycle", budgetUsd: 1, providerId: "fal:pinned", agentModels: { "art-director": "claude-haiku-5-5" },
    });
    const gateway = new MediaGateway({
      providers: [{ id: "fal:pinned", capabilities: ["t2i"], price: { unit: "per_output", usd: 0.02 }, limits: {}, qualityPrior: 0.9, local: false, generate: async () => ({ files: [{ bytes: await makePng(), mimeType: "image/png" }] }) }],
      store, ledger: new InMemoryLedger(),
    });
    const result = await runWork(store, work, PhotoWorkModule({ store, gateway }));
    expect(result.activity).toEqual(expect.arrayContaining([
      expect.objectContaining({ provider: "fal:pinned", text: msg("log.work.providerPinned", { provider: "fal:pinned" }) }),
      expect.objectContaining({ model: "claude-haiku-5-5", text: msg("log.work.agentOverride", { agent: "art-director", model: "claude-haiku-5-5" }) }),
      expect.objectContaining({ provider: "fal:pinned", text: expect.objectContaining({ key: "log.work.gwAttempt" }) }),
    ]));
  });

  it("treats legacy WorkState records without activity or heartbeat as empty and caps entries at 400", () => {
    const legacy: WorkState = {
      id: "w-legacy",
      projectId: "p1",
      kind: "photo",
      createdAt: "2026-12-01T00:00:00.000Z",
      input: {},
      done: {},
      approved: {},
      stats: {},
    };
    expect(legacy.activity ?? []).toEqual([]);
    expect(workStatus(legacy)).toEqual({ status: "draft", stage: "brief" });

    for (let i = 1; i <= 450; i++) {
      appendWorkActivity(legacy, { stage: "generate", level: "info", text: `line ${i} Bearer secret_${i}` });
    }
    expect(legacy.activity).toHaveLength(ACTIVITY_LIMIT);
    expect(legacy.activity![0]!.msg).toContain("line 51");
    expect(legacy.activity!.at(-1)!.msg).toContain("line 450 Bearer [gizli]");
    expect(legacy.activity!.some((entry) => entry.msg.includes("secret_"))).toBe(false);
    expect(legacy.heartbeatAt).toBeDefined();
  });

  it("logs stage lifecycle, agent calls, provider fallback, and QC results for PhotoWorkModule", async () => {
    const store = createStore();
    const repo = new ProjectRepo(store);
    const project = await repo.create("Photo Logs");
    const png = await makePng();
    const characters = new CharacterRepository(store);
    const char = await characters.create({ name: "Mira", description: "Blue coat", distinctive: ["scarf"] });
    const refPhoto = await (await import("../src/works.ts")).addGalleryItem(store, png, {
      media: "image",
      mimeType: "image/png",
      source: { kind: "character", projectId: project.id, workId: "w-card", stage: "generate" },
      characterIds: [char.id],
      tags: ["identity-card"],
    });
    const now = new Date().toISOString();
    const views = { front: refPhoto.id, side: refPhoto.id, back: refPhoto.id };
    const shots = ["happy", "sad", "angry", "surprised"].map((label) => ({ id: label, label, itemId: refPhoto.id }));
    await characters.saveIdentityCard(char.id, {
      id: "mira-card",
      characterId: char.id,
      views,
      expressions: shots,
      poses: shots,
      status: "ready",
      createdAt: now,
      updatedAt: now,
    });

    const failingProvider: ProviderAdapter = {
      id: "fal:primary",
      capabilities: ["i2i_multiref", "t2i"],
      price: { unit: "per_output", usd: 0.02 },
      limits: { maxRefs: 4 },
      qualityPrior: 0.9,
      local: false,
      generate: async () => {
        throw new Error("HTTP 429 Bearer sk_live_secret_token");
      },
    };
    const okProvider: ProviderAdapter = {
      id: "fal:backup",
      capabilities: ["i2i_multiref", "t2i"],
      price: { unit: "per_output", usd: 0.03 },
      limits: { maxRefs: 4 },
      qualityPrior: 0.8,
      local: false,
      generate: async () => ({ files: [{ bytes: png, mimeType: "image/png" }] }),
    };

    const gateway = new MediaGateway({ providers: [failingProvider, okProvider], store, ledger: new InMemoryLedger(), routing: () => ({ autoPaidFallback: true }) });
    let agentIndex = 0;
    const agentDeps: AgentDeps = {
      queryFn: ((() => (async function* () {
        agentIndex++;
        const output = agentIndex === 1
          ? { prompt: "Improved portrait prompt" }
          : agentIndex === 2
            ? { guess: "Mira", confidence: 9 }
            : { recognizable: 9, fidelity: 8, limbs: 8, floorReads: null, defects: [] };
        yield {
          type: "result",
          subtype: "success",
          is_error: false,
          total_cost_usd: 0.005,
          duration_ms: 150,
          structured_output: output,
        };
      })()) as unknown as QueryFn),
    };

    const work = await repo.createWork(project.id, "photo", {
      mode: "single",
      prompt: "Mira smiling",
      improvePrompt: true,
      characterIds: [char.id],
      budgetUsd: 1,
    });

    await runWork(store, work, PhotoWorkModule({ store, gateway, agentDeps }));
    const activity = work.activity ?? [];
    expect(activity.some((e) => e.level === "stage" && e.text?.key === "log.work.stageStart")).toBe(true);
    expect(activity.some((e) => e.level === "stage" && e.text?.key === "log.work.stageDone")).toBe(true);
    expect(activity.some((e) => e.text?.key === "log.work.agentStart" && e.model)).toBe(true);
    expect(activity.some((e) => e.text?.key === "log.work.agentDone" && e.costMicros === 5000)).toBe(true);
    expect(activity.some((e) => e.level === "warn" && e.text?.key === "log.work.gwFallback" && e.provider === "fal:primary")).toBe(true);
    expect(activity.some((e) => e.text?.key === "log.work.gwSuccess" && e.provider === "fal:backup" && e.costMicros === 30_000)).toBe(true);
    expect(activity.some((e) => e.text?.key === "log.work.qcPass")).toBe(true);
    expect(JSON.stringify(activity)).not.toContain("sk_live_secret_token");
  });

  it("logs provider failures without fallback, agent failures, and redacts lastError", async () => {
    const store = createStore();
    const repo = new ProjectRepo(store);
    const project = await repo.create("Error Logs");
    const work = await repo.createWork(project.id, "photo", { mode: "single", prompt: "Cat", budgetUsd: 1 });

    const badProvider: ProviderAdapter = {
      id: "fal:only",
      capabilities: ["t2i"],
      price: { unit: "per_output", usd: 0.01 },
      limits: {},
      qualityPrior: 0.8,
      local: false,
      generate: async () => {
        throw new LocalizedError(
          msg("gw.http", {
            status: 401,
            url: "https://api.x/v1?key=secret_123",
            body: JSON.stringify({
              error: { message: "Unauthorized Bearer my_tok" },
              prompt: "ECHO_SECRET_PROMPT",
              negativePrompt: "ECHO_NEGATIVE_PROMPT",
            }),
          }),
        );
      },
    };
    const gateway = new MediaGateway({ providers: [badProvider], store, ledger: new InMemoryLedger() });
    await expect(runWork(store, work, PhotoWorkModule({ store, gateway }))).rejects.toThrow();

    expect(work.lastError?.stage).toBe("generate");
    expect(work.lastError?.message).toContain("401");
    expect(work.lastError?.message).toContain("[gizli]");
    expect(work.lastError?.message).not.toContain("secret_123");
    expect(work.lastError?.message).not.toContain("my_tok");
    expect(work.lastError?.message).not.toContain("ECHO_SECRET_PROMPT");
    expect(work.lastError?.message).not.toContain("ECHO_NEGATIVE_PROMPT");
    expect(JSON.stringify(work.activity)).not.toContain("ECHO_SECRET_PROMPT");
    expect(JSON.stringify(work.activity)).not.toContain("ECHO_NEGATIVE_PROMPT");
    expect(JSON.stringify(work.activity)).not.toContain("secret_123");
    expect(JSON.stringify(work.activity)).not.toContain("my_tok");
    expect(work.lastError?.text?.key).toBe("gw.allFailed");
    expect(work.activeStage).toBeUndefined();
    expect(work.activity?.some((e) => e.level === "error" && e.provider === "fal:only")).toBe(true);

    // Ham düz gövde (JSON güvenli alanları içermeyen prompt yankısı + belirteç) tamamen elenir.
    const rawBodyWork = await repo.createWork(project.id, "photo", { mode: "single", prompt: "Dog", budgetUsd: 1 });
    const rawBodyProvider: ProviderAdapter = {
      ...badProvider,
      id: "fal:raw",
      generate: async () => {
        throw new LocalizedError(msg("gw.http", {
          status: 422,
          url: "https://api.x/v1/gen?token=raw_q",
          body: "prompt=RAW_ECHO_PROMPT negativePrompt=RAW_NEG_ECHO Bearer raw_secret_tok",
        }));
      },
    };
    const rawGw = new MediaGateway({ providers: [rawBodyProvider], store, ledger: new InMemoryLedger() });
    await expect(runWork(store, rawBodyWork, PhotoWorkModule({ store, gateway: rawGw }))).rejects.toThrow();
    const rawSerialized = JSON.stringify({ lastError: rawBodyWork.lastError, activity: rawBodyWork.activity });
    expect(rawSerialized).toContain("422");
    expect(rawSerialized).not.toContain("RAW_ECHO_PROMPT");
    expect(rawSerialized).not.toContain("RAW_NEG_ECHO");
    expect(rawSerialized).not.toContain("raw_q");
    expect(rawSerialized).not.toContain("raw_secret_tok");

    const agentFailWork = await repo.createWork(project.id, "model3d", { prompt: "Box" });
    const failingAgent: AgentDeps = {
      queryFn: (() => (async function* () {
        throw new AgentError(msg("agent.apiError", { agent: "model3d-designer", status: " 500", result: "sk-proj-secret" }), 0.01, "claude-sonnet-5-5", "model3d-designer", false);
      })()) as unknown as QueryFn,
    };
    await expect(runWork(store, agentFailWork, Model3dWorkModule({ store, agentDeps: failingAgent }))).rejects.toThrow();
    expect(agentFailWork.lastError?.model).toBe("claude-sonnet-5-5");
    expect(JSON.stringify(agentFailWork.lastError)).not.toContain("sk-proj-secret");
    expect(agentFailWork.activity?.some((e) => e.level === "error" && e.text?.key === "log.work.agentFailed" && e.model === "claude-sonnet-5-5")).toBe(true);

    const codexFailWork = await repo.createWork(project.id, "model3d", { prompt: "Box" });
    const codexAgent: AgentDeps = {
      queryFn: (() => (async function* () {
        throw new AgentError("Codex ACP backend exited with code 1\nstderr: private detail", 0, "acp:codex:gpt-6-luna", "model3d-designer");
      })()) as unknown as QueryFn,
    };
    await expect(runWork(store, codexFailWork, Model3dWorkModule({ store, agentDeps: codexAgent }))).rejects.toThrow();
    expect(codexFailWork.lastError?.message).toContain("exited with code 1");
    expect(codexFailWork.lastError?.model).toBe("acp:codex:gpt-6-luna");
    expect(JSON.stringify(codexFailWork.lastError)).not.toContain("private detail");

    const promptFailWork = await repo.createWork(project.id, "photo", { mode: "single", prompt: "Cat", improvePrompt: true, budgetUsd: 1 });
    await expect(runWork(store, promptFailWork, PhotoWorkModule({
      store,
      gateway: {} as never,
      agentDeps: { queryFn: (() => (async function* () {
        throw new AgentError(msg("agent.apiError", { agent: "art-director", status: " 503", result: "opaque provider response" }), 0, "claude-haiku-5-5", "art-director");
      })()) as unknown as QueryFn },
    }), { only: "prompt" })).rejects.toThrow();
    expect(promptFailWork.lastError).toMatchObject({ stage: "prompt", model: "claude-haiku-5-5", text: { key: "agent.apiError" } });
    expect(promptFailWork.lastError?.message).toContain("503");
    expect(promptFailWork.lastError?.message).toContain("ayrıntı gizlendi");
    expect(JSON.stringify(promptFailWork.lastError)).not.toContain("opaque provider response");
    expect(promptFailWork.activity?.some((entry) => entry.level === "error" && entry.text?.key === "log.work.agentFailed")).toBe(true);
  });

  it("treats throwing agent log hooks as observers", () => {
    const deps = workAgentDepsWithActivity({ onEvent: () => { throw new Error("observer failed"); } }, () => { throw new Error("log failed"); }, "prompt");
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(() => deps?.onEvent?.({ type: "start", agent: "art-director", model: "claude-haiku-5-5", attempt: 1 })).not.toThrow();
    expect(warning).toHaveBeenCalledWith("[work-activity] Agent observer failed");
    expect(warning).toHaveBeenCalledWith("[work-activity] Agent activity logger failed");
    warning.mockRestore();
  });

  it("warns when a gateway observer fails without replacing the provider error", async () => {
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    const failure = new NoProviderError(msg("gw.noProvider", { capability: "t2i", quality: "standard", tier: "economy" }));
    const gateway = workGatewayWithActivity({ generate: async () => { throw failure; } } as never, () => { throw new Error("log observer failed"); }, "generate");
    await expect(gateway.generate({ providerId: "fal:pinned", capability: "t2i" } as never, { policy: { tier: "economy" } } as never)).rejects.toBe(failure);
    expect(warning).toHaveBeenCalledWith("[work-activity] Gateway activity logger failed");

    const eventGateway = workGatewayWithActivity({ generate: async (_req: unknown, run: { onEvent?: (event: GatewayEvent) => void }) => {
      run.onEvent?.({ type: "attempt", providerId: "fal:only", capability: "t2i", estimateMicros: 0, attempt: 1, total: 1 });
      throw failure;
    } } as never, () => {}, "generate");
    await expect(eventGateway.generate({ capability: "t2i" } as never, { policy: { tier: "economy" }, onEvent: () => { throw new Error("observer failed"); } } as never)).rejects.toBe(failure);
    expect(warning).toHaveBeenCalledWith("[work-activity] Gateway observer failed");

    const activityGateway = workGatewayWithActivity({ generate: async (_req: unknown, run: { onEvent?: (event: GatewayEvent) => void }) => {
      run.onEvent?.({ type: "attempt", providerId: "fal:only", capability: "t2i", estimateMicros: 0, attempt: 1, total: 1 });
      throw failure;
    } } as never, () => { throw new Error("activity logger failed"); }, "generate");
    await expect(activityGateway.generate({ capability: "t2i" } as never, { policy: { tier: "economy" } } as never)).rejects.toBe(failure);
    expect(warning).toHaveBeenCalledWith("[work-activity] Gateway activity logger failed");
    warning.mockRestore();
  });

  it("fiyatı bilinmeyen çağrıda günlüğe tutar yazmaz", async () => {
    const entries: { costMicros?: number; text?: { key: string } }[] = [];
    const gateway = workGatewayWithActivity({ generate: async (_req: unknown, run: { onEvent?: (event: GatewayEvent) => void }) => {
      run.onEvent?.({ type: "attempt", providerId: "omni:x", capability: "t2i", estimateMicros: 0, priceKnown: false, attempt: 1, total: 1 });
      run.onEvent?.({ type: "success", providerId: "omni:x", capability: "t2i", costMicros: 0, priceKnown: false, durationMs: 5 } as GatewayEvent);
      return {};
    } } as never, (entry) => void entries.push(entry as never), "generate");
    await gateway.generate({ capability: "t2i" } as never, { policy: { tier: "economy" } } as never);
    expect(entries.map((e) => e.text?.key)).toContain("log.work.gwSuccessUnpriced");
    expect(entries.every((e) => e.costMicros === undefined)).toBe(true);
  });

  it("logs gate waits, transparency QC, and approval for GameAssetWorkModule and Model3dWorkModule", async () => {
    const store = createStore();
    const repo = new ProjectRepo(store);
    const project = await repo.create("Gate Logs");
    const png = await makePng(64, 64, { r: 10, g: 20, b: 30, alpha: 1 });

    const provider: ProviderAdapter = {
      id: "fal:sprite",
      capabilities: ["t2i"],
      price: { unit: "per_output", usd: 0.01 },
      limits: {},
      qualityPrior: 0.8,
      local: false,
      generate: async () => ({ files: [{ bytes: png, mimeType: "image/png" }] }),
    };
    const gateway = new MediaGateway({ providers: [provider], store, ledger: new InMemoryLedger() });
    const gameWork = await repo.createWork(project.id, "game-asset", {
      projectId: project.id,
      assetType: "icon",
      names: ["Sword"],
      count: 1,
      styleDescription: "pixel art",
      maxCostMicroUsd: 100_000,
    });

    const waiting = await runWork(store, gameWork, GameAssetWorkModule({ store, gateway }));
    expect(waiting.waitingFor).toBe("review");
    expect(waiting.activity?.some((e) => e.text?.key === "log.work.waitingGate")).toBe(true);
    expect(waiting.activity?.some((e) => e.text?.key === "log.work.transparencyIssues" || e.text?.key === "log.work.transparencyOk")).toBe(true);

    // Tekrar çalıştırma aynı gate satırını çoğaltmaz.
    const countBefore = waiting.activity!.length;
    await runWork(store, waiting, GameAssetWorkModule({ store, gateway }));
    expect(waiting.activity!.length).toBe(countBefore);

    const modelWork = await repo.createWork(project.id, "model3d", { prompt: "Simple cube" });
    const recipe = {
      title: "Cube",
      summary: "One box",
      parts: [{ name: "box1", kind: "box", position: { x: 0, y: 0.5, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, color: "#ff0000", roughness: 0.5, metalness: 0.1 }],
    };
    const modelWaiting = await runWork(store, modelWork, Model3dWorkModule({ store, agentDeps: { queryFn: fakeQuery(recipe) } }));
    expect(modelWaiting.waitingFor).toBe("preview");
    expect(modelWaiting.activity?.some((e) => e.text?.key === "log.model3d.planned")).toBe(true);
    expect(modelWaiting.activity?.some((e) => e.text?.key === "log.model3d.built")).toBe(true);
    expect(modelWaiting.activity?.some((e) => e.text?.key === "log.work.waitingGate")).toBe(true);
  });

  it("logs QC rejections and retries for CharacterWorkModule", async () => {
    const store = createStore();
    const repo = new ProjectRepo(store);
    const project = await repo.create("Char Logs");
    const png = await makePng();
    const characters = new CharacterRepository(store);
    const char = await characters.create({ name: "Ali", description: "Red hat", distinctive: ["hat"] });

    const provider: ProviderAdapter = {
      id: "fal:char",
      capabilities: ["t2i", "i2i_multiref"],
      price: { unit: "per_output", usd: 0.01 },
      limits: { maxRefs: 4 },
      qualityPrior: 0.8,
      local: false,
      generate: async () => ({ files: [{ bytes: png, mimeType: "image/png" }] }),
    };
    const gateway = new MediaGateway({ providers: [provider], store, ledger: new InMemoryLedger() });
    let call = 0;
    const agentDeps: AgentDeps = {
      queryFn: (() => (async function* () {
        call++;
        const output = call % 2 === 1
          ? { guess: "Ali", confidence: 8 }
          : { recognizable: 4, fidelity: 4, limbs: 4, floorReads: null, defects: ["bad"] };
        yield { type: "result", subtype: "success", is_error: false, total_cost_usd: 0.002, duration_ms: 80, structured_output: output };
      })()) as unknown as QueryFn,
    };

    const work = await repo.createWork(project.id, "character", { characterId: char.id, budgetUsd: 1 });
    // Kutusuz işte ön görünüm geçmezse iş eskisi gibi durur: üç denemeden sonra kimliksiz resim çizilmez.
    const generate = vi.spyOn(gateway, "generate");
    await expect(runWork(store, work, CharacterWorkModule({ store, gateway, agentDeps }))).rejects.toThrow();
    expect(generate).toHaveBeenCalledTimes(3);
    expect(work.activity?.some((e) => e.level === "warn" && e.text?.key === "log.work.qcFail")).toBe(true);
    expect(work.lastError?.text?.key).toBe("err.character.qualityGate");
  });

  it("detects stalled works once heartbeat threshold passes without auto-restarting", () => {
    const baseTime = Date.parse("2026-12-04T12:00:00.000Z");
    const fresh: WorkState = {
      id: "w-run",
      projectId: "p1",
      kind: "photo",
      createdAt: "2026-12-04T11:50:00.000Z",
      activeStage: "generate",
      heartbeatAt: new Date(baseTime - 60_000).toISOString(),
      input: {},
      done: { brief: "t", prompt: "t" },
      approved: {},
      stats: {},
    };
    expect(workStatus(fresh, { locked: true, now: baseTime })).toEqual({ status: "running", stage: "generate" });

    const staleLocked: WorkState = {
      ...fresh,
      heartbeatAt: new Date(baseTime - STALL_AFTER_MS - 1000).toISOString(),
    };
    expect(workStatus(staleLocked, { locked: true, now: baseTime })).toEqual({ status: "stalled", stage: "generate" });
    expect(workStatus(staleLocked, { now: baseTime })).toEqual({ status: "stalled", stage: "generate" });
    expect(workStatus({ ...staleLocked, heartbeatAt: undefined, createdAt: new Date(baseTime - STALL_AFTER_MS - 1000).toISOString() }, { now: baseTime })).toEqual({ status: "stalled", stage: "generate" });
    // Etkin aşama var ama iş de kilit de yoksa süreç ölmüştür: zaman aşımı beklenmeden "durdu".
    expect(workStatus({ ...fresh, heartbeatAt: undefined, createdAt: new Date(baseTime - 60_000).toISOString() }, { now: baseTime })).toEqual({ status: "stalled", stage: "generate" });
    expect(workStatus({ ...fresh, activeStage: undefined }, { now: baseTime })).toEqual({ status: "draft", stage: "generate" });
  });

  it("handles unknown stage/gate names, undefined wrapper logs, budget skips, agent retries, touch(), and invalid gallery index entries", async () => {
    expect(stageMsg("custom_stage")).toBe("custom_stage");
    expect(gateMsg("custom_gate")).toBe("custom_gate");

    const store = createStore();
    const repo = new ProjectRepo(store);
    const project = await repo.create("Misc Activity");
    const png = await makePng();
    const item = await (await import("../src/works.ts")).addGalleryItem(store, png, {
      media: "image",
      mimeType: "image/png",
      source: { kind: "photo", projectId: project.id, workId: "w-idx", stage: "generate" },
      characterIds: [],
      tags: [],
    });
    await store.put(
      "gallery/index.json",
      new TextEncoder().encode(JSON.stringify({ version: 1, items: [{ id: item.id, kind: "photo", projectId: project.id, characterIds: [], style: 123, status: "completed", createdAt: item.createdAt, searchText: "" }] })),
    );
    expect((await queryGallery(store)).total).toBe(1);

    const ledger = new InMemoryLedger();
    await ledger.record({ at: new Date().toISOString(), episodeId: "ep-b", providerId: "x", capability: "t2i", estimateMicros: 500_000, cacheHit: false, requestHash: "h" });
    const baseGw = new MediaGateway({
      providers: [{ id: "fal:cap", capabilities: ["t2i"], price: { unit: "per_output", usd: 1 }, limits: {}, qualityPrior: 0.9, local: false, generate: async () => ({ files: [{ bytes: png, mimeType: "image/png" }] }) }],
      store,
      ledger,
    });
    expect(workGatewayWithActivity(baseGw, undefined, "generate")).toBe(baseGw);
    const baseDeps: AgentDeps = { queryFn: fakeQuery({ ok: true }) };
    expect(workAgentDepsWithActivity(baseDeps, undefined, "brief")).toBe(baseDeps);

    const entries: string[] = [];
    const wrappedGw = workGatewayWithActivity(baseGw, (e) => entries.push(typeof e.text === "string" ? e.text : e.text.key), "generate");
    await expect(wrappedGw.generate({ prompt: "hi", quality: "standard", capability: "t2i" }, { policy: { tier: "standard" }, episodeId: "ep-b", budgetCapMicros: 800_000, stage: "custom_gw" })).rejects.toThrow();
    await wrappedGw.generate({ prompt: "ok", quality: "standard", capability: "t2i" }, { policy: { tier: "premium" }, budgetCapMicros: 100_000_000 });
    expect(entries).toContain("log.work.gwBudgetSkip");
    expect(entries).toContain("log.work.gwSuccess");

    const pinnedEntries: { provider?: string; text: string }[] = [];
    const pinGateway = new MediaGateway({
      providers: [
        { id: "fal:pinned", capabilities: ["t2i"], price: { unit: "per_output", usd: 0.02 }, limits: {}, qualityPrior: 0.9, local: false, generate: async () => { throw new Error("429 Bearer provider_secret"); } },
        { id: "fal:backup", capabilities: ["t2i"], price: { unit: "per_output", usd: 0.03 }, limits: {}, qualityPrior: 0.8, local: false, generate: async () => ({ files: [{ bytes: png, mimeType: "image/png" }] }) },
      ], store, ledger: new InMemoryLedger(),
    });
    const pinned = workGatewayWithActivity(pinGateway, (entry) => pinnedEntries.push({ provider: entry.provider, text: typeof entry.text === "string" ? entry.text : entry.text.key }), "generate");
    await expect(pinned.generate({ prompt: "pinned", quality: "standard", capability: "t2i", providerId: "fal:pinned" }, { policy: { tier: "standard" }, noFallback: true, budgetCapMicros: 1_000_000 })).rejects.toThrow();
    expect(pinnedEntries.length).toBeGreaterThanOrEqual(2);
    expect(pinnedEntries.every((entry) => !entry.provider || entry.provider === "fal:pinned")).toBe(true);
    expect(pinnedEntries).toEqual(expect.arrayContaining([expect.objectContaining({ provider: "fal:pinned", text: "log.work.gwAttempt" })]));
    expect(pinnedEntries.some((entry) => entry.text === "log.work.pinnedProviderFailed")).toBe(true);

    let tries = 0;
    const retryDeps = workAgentDepsWithActivity({
      queryFn: (() => (async function* () {
        tries++;
        if (tries === 1) throw new Error("Claude Code process exited with code 3221226505");
        yield { type: "result", subtype: "success", is_error: false, total_cost_usd: 0.001, duration_ms: 10, structured_output: { prompt: "Improved" } };
      })()) as unknown as QueryFn,
    }, (e) => entries.push(typeof e.text === "string" ? e.text : e.text.key), "brief");
    vi.useFakeTimers();
    const { improvePhotoPrompt } = await import("@ys/agents");
    const pending = improvePhotoPrompt("Cat", retryDeps);
    await vi.advanceTimersByTimeAsync(2000);
    await pending;
    vi.useRealTimers();
    expect(entries).toContain("log.work.agentRetry");

    const work = await repo.createWork(project.id, "photo", { mode: "single", prompt: "x", budgetUsd: 1 });
    const mod: WorkModule = {
      kind: "photo",
      stages: {
        brief: async (s, ctx) => {
          await ctx.touch?.();
          ctx.log?.({ text: "plain log line" });
          ctx.log?.({ stage: "prompt", level: "warn", text: "explicit log line" });
          s.done.prompt = new Date().toISOString();
          s.done.generate = new Date().toISOString();
          s.done.review = new Date().toISOString();
        },
        prompt: async () => {},
        generate: async () => {},
        review: async () => {},
      },
    };
    const res = await runWork(store, work, mod);
    expect(res.activity?.some((e) => e.msg === "plain log line" && e.level === "info")).toBe(true);
    expect(res.activity?.some((e) => e.msg === "explicit log line" && e.stage === "prompt" && e.level === "warn")).toBe(true);
  });

  it("records a cache hit with its provider and capability", async () => {
    const logged: { level?: string; provider?: string; text: unknown }[] = [];
    const gateway = workGatewayWithActivity({ generate: async (_req: unknown, run: { onEvent?: (event: GatewayEvent) => void }) => {
      run.onEvent?.({ type: "cache_hit", providerId: "fal:x", capability: "t2i" } as GatewayEvent);
      return {} as never;
    } } as never, (entry) => logged.push(entry), "generate");
    await gateway.generate({ prompt: "p" } as never, { policy: { tier: "standard" } } as never);
    expect(logged).toEqual([expect.objectContaining({ level: "info", provider: "fal:x", text: msg("log.work.gwCache", { provider: "fal:x", capability: "t2i" }) })]);
  });

  it("persists emitted activity with 2s throttling, immediate error/gate flush, fresh heartbeatAt, and serialized locking", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-12-04T12:00:00.000Z"));
      const store = createStore();
      const repo = new ProjectRepo(store);
      const project = await repo.create("Live Persist");
      const work = await repo.createWork(project.id, "photo", { mode: "single", prompt: "Live", budgetUsd: 1 });

      const origPut = store.put.bind(store);
      let statePutCount = 0;
      let failOnce = true;
      let pendingPut: Promise<unknown> = Promise.resolve();
      store.put = (key: string, bytes: Uint8Array) => {
        const op = (async () => {
          if (key.endsWith(`/works/${work.id}/state.json`)) {
            statePutCount++;
            // İlk ara yazmada geçici hata simülasyonu; zincirin kırılmadığını doğrular.
            if (statePutCount === 2 && failOnce) {
              failOnce = false;
              throw new Error("transient write failure");
            }
          }
          return origPut(key, bytes);
        })();
        pendingPut = op.catch(() => undefined);
        return op as Promise<string>;
      };

      const mod: WorkModule = {
        kind: "photo",
        stages: {
          brief: async (_s, ctx) => {
            const putsBefore = statePutCount;
            // Hızlı ardışık 5 emit: throttle yüzünden her biri ayrı put yapmaz.
            for (let i = 1; i <= 5; i++) ctx.log?.({ text: `step ${i}` });
            expect(statePutCount).toBe(putsBefore);

            // 2 saniye dolunca ara kayıtlar + heartbeat diske yazılır (ilk put hatasından sonraki flush dahil).
            await vi.advanceTimersByTimeAsync(2_000);
            await pendingPut;
            ctx.log?.({ text: "step 6" });
            await vi.advanceTimersByTimeAsync(2_000);
            await pendingPut;
            const mid = await repo.getWork(project.id, work.id);
            expect(mid?.activity?.some((e) => e.msg === "step 6")).toBe(true);
            expect(mid?.heartbeatAt).toBe("2026-12-04T12:00:02.000Z");

            // 16 dakikalık uzun aşamada aralıklarla emit geldiği için takılmış görünmez.
            for (let m = 0; m < 4; m++) {
              await vi.advanceTimersByTimeAsync(4 * 60_000);
              ctx.log?.({ text: `long running ${m}` });
              await vi.advanceTimersByTimeAsync(2_000);
              await pendingPut;
            }
            const longSaved = await repo.getWork(project.id, work.id);
            expect(workStatus(longSaved!, { locked: true, now: Date.now() })).toEqual({ status: "running", stage: "brief" });

            // Hata ve kapı olayları timer beklemeden anında diske yazılır.
            const flushAsync = async () => {
              for (let k = 0; k < 6; k++) await Promise.resolve();
              await pendingPut;
            };
            const putsBeforeErr = statePutCount;
            ctx.log?.({ level: "error", text: "immediate error event" });
            await flushAsync();
            expect(statePutCount).toBeGreaterThan(putsBeforeErr);
            const putsBeforeGate = statePutCount;
            ctx.log?.({ text: msg("log.work.waitingGate", { gate: "review" }) });
            await flushAsync();
            expect(statePutCount).toBeGreaterThan(putsBeforeGate);
          },
          prompt: async (s) => { s.done.generate = new Date().toISOString(); s.done.review = new Date().toISOString(); },
          generate: async () => {},
          review: async () => {},
        },
      };

      const finished = await runWork(store, work, mod);
      expect(finished.activity?.some((e) => e.msg === "immediate error event")).toBe(true);
      const disk = await repo.getWork(project.id, work.id);
      expect(disk?.activity?.length).toBe(finished.activity?.length);
    } finally {
      vi.useRealTimers();
    }
  });
});
