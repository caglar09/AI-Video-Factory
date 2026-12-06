import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { msg, resetRuntimeEnv, setRedactedSecrets, type MessageLocale } from "@ys/core";
import { JsonlLedger, type CostEntry, type ProviderAdapter } from "@ys/media-gateway";
import type { EpisodeState } from "@ys/pipeline/light";
import {
  buildCleanChildEnv,
  EpisodeRepo,
  type SpawnFn,
} from "@ys/pipeline/service";
import { FsAssetStore, putJson } from "@ys/storage";

/** Sahte alt süreç: stdout/stderr yayıcıları ve kill mock'u. */
class FakeChild extends EventEmitter {
  readonly stdout = new EventEmitter();
  readonly stderr = new EventEmitter();
  readonly kill = vi.fn(() => true);
  constructor(
    readonly command: string,
    readonly args: string[],
    readonly options: Record<string, unknown>,
  ) {
    super();
  }
}

const dbCalls: string[] = [];
vi.mock("@ys/db", () => ({
  createDb: (url: string) => ({ url }),
  DbCostLedger: class FakeDbLedger {
    constructor(readonly db: { url: string }) {
      dbCalls.push(db.url);
    }
    async list() {
      return [];
    }
    async spent() {
      return 0;
    }
    async record() {}
  },
}));

const { createJobRunner } = await import("../src/jobs.ts");
const { createDefaultMcpDeps, createMcpServer, resolveMaxBudgetUsd, resolveMcpLocale } = await import("../src/server.ts");

function fakeProvider(over: Partial<ProviderAdapter> & { id: string }): ProviderAdapter {
  return {
    local: false,
    capabilities: ["tts_timestamps"],
    limits: {},
    qualityPrior: 0.8,
    price: { unit: "per_1k_chars", usd: 0.1 },
    generate: async () => {
      throw new Error("testte üretim yapılmaz");
    },
    ...over,
  };
}

function makeState(id: string, over: Partial<EpisodeState> = {}, inputOver: Partial<EpisodeState["input"]> = {}): EpisodeState {
  return {
    id,
    createdAt: "2026-11-10T10:00:00.000Z",
    input: {
      topic: "Osmanlı Matbaası",
      lang: "tr",
      targetSec: 180,
      tier: "standard",
      motionMode: "vector",
      aiClipRatio: 0.2,
      budgetUsd: 20,
      width: 1920,
      height: 1080,
      fps: 30,
      ...inputOver,
    },
    done: {},
    agentCostUsd: 0.12,
    ...over,
  };
}

async function connectTestClient(deps: Parameters<typeof createMcpServer>[0]) {
  const server = createMcpServer(deps);
  const client = new Client({ name: "mcp-test-client", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return {
    server,
    client,
    close: async () => {
      await Promise.all([client.close(), server.close()]);
    },
  };
}

describe("apps/mcp server and jobs", () => {
  let rootDir: string;
  let store: FsAssetStore;
  let repo: EpisodeRepo;
  let children: FakeChild[];
  let spawnMock: ReturnType<typeof vi.fn>;
  let entries: CostEntry[];
  let providers: ProviderAdapter[];

  const createDeps = (locale?: MessageLocale, over: Partial<Parameters<typeof createMcpServer>[0]> = {}) => {
    const jobs = createJobRunner({
      rootDir,
      store,
      dotenvLoadedKeys: new Set(["DOTENV_ONLY_KEY"]),
      spawnImpl: spawnMock as unknown as SpawnFn,
    });
    return {
      rootDir,
      store,
      repo,
      ledgerSnapshot: async () => ({ entries, revision: `rev-${entries.length}` }),
      estimateContext: async () => ({ providers, latency: {}, models: {} }),
      providers,
      jobs,
      workDirOf: (id: string) => join(rootDir, ".data", "episodes", id),
      locale,
      ...over,
    };
  };

  beforeEach(() => {
    rootDir = mkdtempSync(join(tmpdir(), "ys-mcp-test-"));
    mkdirSync(join(rootDir, ".data", "episodes"), { recursive: true });
    store = new FsAssetStore(join(rootDir, ".data", "assets"));
    repo = new EpisodeRepo(store);
    children = [];
    spawnMock = vi.fn((command: string, args: string[], options: Record<string, unknown>) => {
      const child = new FakeChild(command, args, options);
      children.push(child);
      return child;
    });
    entries = [];
    providers = [
      fakeProvider({ id: "fake:tts", capabilities: ["tts_timestamps"] }),
      fakeProvider({ id: "fake:i2v", capabilities: ["i2v"], price: { unit: "per_second", usd: 0.05 } }),
      fakeProvider({ id: "fake:t2i", capabilities: ["t2i"], price: { unit: "per_output", usd: 0.02 } }),
    ];
    dbCalls.length = 0;
  });

  afterEach(() => {
    vi.useRealTimers();
    resetRuntimeEnv();
    setRedactedSecrets([]);
    delete process.env.YS_MCP_LOCALE;
    delete process.env.LEDGER;
    delete process.env.DATABASE_URL;
    rmSync(rootDir, { recursive: true, force: true });
  });

  it("lists all 8 Phase 1 tools with required episodeId schemas and reads version from root package.json", async () => {
    writeFileSync(join(rootDir, "package.json"), JSON.stringify({ version: "9.8.7" }));
    const conn = await connectTestClient(createDeps("en"));
    try {
      expect(conn.client.getServerVersion()).toEqual({ name: "ai-video-factory", version: "9.8.7" });
      const { tools } = await conn.client.listTools();
      expect(tools.map((t) => t.name).sort()).toEqual([
        "episode_approve",
        "episode_create",
        "episode_estimate",
        "episode_list",
        "episode_outputs",
        "episode_run",
        "episode_show",
        "episode_status",
      ]);
      for (const name of ["episode_show", "episode_status", "episode_run", "episode_approve", "episode_outputs"]) {
        const tool = tools.find((t) => t.name === name)!;
        expect(tool.inputSchema.required).toContain("episodeId");
      }
      const createTool = tools.find((t) => t.name === "episode_create")!;
      expect(createTool.description).toContain("startRun defaults to false");
    } finally {
      await conn.close();
    }

    // package.json yoksa veya version eksikse "0.0.0" sürümüne düşer
    writeFileSync(join(rootDir, "package.json"), JSON.stringify({}));
    const fallbackConn = await connectTestClient(createDeps("en"));
    try {
      expect(fallbackConn.client.getServerVersion()).toEqual({ name: "ai-video-factory", version: "0.0.0" });
    } finally {
      await fallbackConn.close();
    }
    rmSync(join(rootDir, "package.json"), { force: true });
    const missingConn = await connectTestClient(createDeps("en"));
    try {
      expect(missingConn.client.getServerVersion()).toEqual({ name: "ai-video-factory", version: "0.0.0" });
    } finally {
      await missingConn.close();
    }
  });

  it("episode_list filters by status, series, and search query and paginates", async () => {
    await repo.save(makeState("ep-one", { story: { title: "Coffee Houses" } as EpisodeState["story"], done: { style: "t", story: "t", script: "t" }, waitingFor: "script" }, { topic: "Coffee", series: "Ottoman" }));
    await repo.save(makeState("ep-two", { done: { render: "2026-11-10T11:00:00.000Z" }, render: { path: "out.mp4", at: "2026-11-10T11:00:00.000Z" } }, { topic: "Printing Press", series: "Science" }));
    await repo.save(makeState("ep-three", { createdAt: "2026-11-09T10:00:00.000Z" }, { topic: "Astronomy", motionMode: undefined }));

    const conn = await connectTestClient(createDeps("en"));
    try {
      const all = await conn.client.callTool({ name: "episode_list", arguments: {} });
      expect(all.isError).toBeUndefined();
      expect((all.structuredContent as { total: number }).total).toBe(3);

      const byStatus = await conn.client.callTool({ name: "episode_list", arguments: { status: "waiting" } });
      expect((byStatus.structuredContent as { episodes: { id: string }[] }).episodes.map((e) => e.id)).toEqual(["ep-one"]);

      const bySeries = await conn.client.callTool({ name: "episode_list", arguments: { series: "Science" } });
      expect((bySeries.structuredContent as { episodes: { id: string }[] }).episodes.map((e) => e.id)).toEqual(["ep-two"]);

      const byQuery = await conn.client.callTool({ name: "episode_list", arguments: { q: "coffee" } });
      expect((byQuery.structuredContent as { episodes: { id: string }[] }).episodes.map((e) => e.id)).toEqual(["ep-one"]);

      const paged = await conn.client.callTool({ name: "episode_list", arguments: { offset: 1, limit: 1 } });
      expect((paged.structuredContent as { episodes: unknown[] }).episodes).toHaveLength(1);
    } finally {
      await conn.close();
    }
  });

  it("episode_show returns summary, waiting gates, draftBelow, package, costs, and omits timeline", async () => {
    setRedactedSecrets(["SecretToken1234"]);
    entries = [
      { at: "2026-11-10T10:01:00.000Z", episodeId: "ep-show", stage: "voice", providerId: "fake:tts", capability: "tts", estimateMicros: 1_500_000, cacheHit: false, requestHash: "h1" },
      { at: "2026-11-10T10:02:00.000Z", episodeId: "ep-show", providerId: "claude:sonnet", capability: "llm", estimateMicros: 400_000, cacheHit: false, requestHash: "h2" },
      { at: "2026-11-10T10:03:00.000Z", episodeId: "ep-show", providerId: "claude:sonnet", capability: "llm", estimateMicros: 900_000, cacheHit: true, requestHash: "h3" },
    ];
    await repo.save(
      makeState("ep-show", {
        waitingFor: "preview",
        approvals: { script: "t", concept: "t" },
        shots: [
          { id: "sh1", sceneId: "s1", kind: "still_motion", startMs: 0, endMs: 1000, description: "d", imagePrompt: "p", motionPrompt: "m", camera: "static" },
        ],
        draftReview: {
          at: "t",
          rubric: 1,
          avg: 6,
          revisedScenes: [],
          lessons: [],
          shots: { sh1: { score: 6, issues: [{ type: "blur", detail: "soft" }], checks: {} } as never },
        },
        package: {
          title: "Video SecretToken1234",
          thumbnailText: "Thumb",
          description: "Desc",
          tags: ["history"],
          at: "2026-11-10T10:05:00.000Z",
        },
        lastError: { stage: "render", message: "fallback", text: msg("api.noVideo"), at: "t" },
        timeline: { fps: 30, width: 1920, height: 1080, durationInFrames: 90 } as unknown as EpisodeState["timeline"],
      }),
    );

    const conn = await connectTestClient(createDeps("en"));
    try {
      const res = await conn.client.callTool({ name: "episode_show", arguments: { episodeId: "ep-show" } });
      expect(res.isError).toBeUndefined();
      const body = res.structuredContent as Record<string, unknown>;
      expect(body).not.toHaveProperty("timeline");
      expect(JSON.stringify(body)).not.toContain("SecretToken1234");
      expect(body.waitingFor).toBe("preview");
      expect(body.waitingGates).toEqual(["preview"]);
      expect((body.draftBelow as { sceneId: string }[]).map((b) => b.sceneId)).toEqual(["s1"]);
      expect(body.package).toMatchObject({ title: "Video [gizli]" });
      expect(body.lastError).toMatchObject({ stage: "render", message: "No video" });
      expect(body.costs).toMatchObject({ budgetUsd: 20, spentUsd: 1.5, claudeUsd: 0.4, agentCostUsd: 0.12 });

      // Düz metin lastError (text alanı olmadan) ve çalışan job ile episode_show
      await repo.save(makeState("ep-plain-err", { lastError: { stage: "style", message: "Raw failure", at: "t" } }));
      const plain = await conn.client.callTool({ name: "episode_show", arguments: { episodeId: "ep-plain-err" } });
      expect((plain.structuredContent as { lastError: { message: string } }).lastError.message).toBe("Raw failure");

      await conn.client.callTool({ name: "episode_run", arguments: { episodeId: "ep-plain-err", until: "script" } });
      const withJob = await conn.client.callTool({ name: "episode_show", arguments: { episodeId: "ep-plain-err" } });
      expect((withJob.structuredContent as { job: { label: string } }).job.label).toBe("job.script");
      children.at(-1)!.emit("exit", 0, null);

      await repo.save(makeState("ep-clean"));
      const cleanShow = await conn.client.callTool({ name: "episode_show", arguments: { episodeId: "ep-clean" } });
      expect((cleanShow.structuredContent as { lastError: unknown; job: unknown })).toMatchObject({ lastError: null, job: null });

      const cleanStatus = await conn.client.callTool({ name: "episode_status", arguments: { episodeId: "ep-clean" } });
      expect(cleanStatus.structuredContent).toMatchObject({ progress: null, job: null });
    } finally {
      await conn.close();
    }
  });

  it("episode_estimate returns localized episode and photo estimates and validates agentModels", async () => {
    const connEn = await connectTestClient(createDeps("en"));
    const connTr = await connectTestClient(createDeps("tr"));
    try {
      const epEn = await connEn.client.callTool({ name: "episode_estimate", arguments: { minutes: 2, budgetUsd: 0.01 } });
      expect(epEn, JSON.stringify(epEn)).not.toHaveProperty("isError", true);
      const estEn = (epEn.structuredContent as { estimates: Record<string, { warnings: string[]; rows: { label: string }[] }> }).estimates;
      expect(Object.keys(estEn)).toEqual(["animated", "mixed", "still", "vector"]);
      expect(estEn.vector!.rows[0]!.label).toBe("Style");
      expect(estEn.animated!.warnings.some((w) => w.includes("budget"))).toBe(true);

      const epTr = await connTr.client.callTool({ name: "episode_estimate", arguments: { minutes: 2 } });
      const estTr = (epTr.structuredContent as { estimates: Record<string, { rows: { label: string }[] }> }).estimates;
      expect(estTr.vector!.rows[0]!.label).toBe("Stil");

      const photo = await connEn.client.callTool({ name: "episode_estimate", arguments: { kind: "photo", mode: "single", aspectRatio: "16:9" } });
      expect(photo.structuredContent).toMatchObject({ capability: "t2i", count: 1, providerId: "fake:t2i" });

      const badModel = await connEn.client.callTool({
        name: "episode_estimate",
        arguments: { agentModels: { screenwriter: "invalid-model-xyz" } },
      });
      expect(badModel.isError).toBe(true);
      expect(badModel.structuredContent).toMatchObject({ code: "api.agentModel.invalid" });
    } finally {
      await connEn.close();
      await connTr.close();
    }
  });

  it("episode_create creates normal episode with Studio validation and optional startRun", async () => {
    process.env.DOTENV_ONLY_KEY = "from-dotenv-secret";
    const connEn = await connectTestClient(createDeps("en"));
    const connTr = await connectTestClient(createDeps("tr"));
    try {
      // Hatalı girişler: EN ve TR
      const missingTopicEn = await connEn.client.callTool({ name: "episode_create", arguments: {} });
      expect(missingTopicEn.isError).toBe(true);
      expect(missingTopicEn.structuredContent).toMatchObject({ code: "api.topic", error: "A topic is required" });

      const missingTopicTr = await connTr.client.callTool({ name: "episode_create", arguments: {} });
      expect(missingTopicTr.isError).toBe(true);
      expect(missingTopicTr.structuredContent).toMatchObject({ code: "api.topic", error: "Konu gerekli" });

      const badMinutes = await connEn.client.callTool({ name: "episode_create", arguments: { topic: "Test", minutes: 0.1 } });
      expect(badMinutes.isError).toBe(true);
      expect(badMinutes.structuredContent).toMatchObject({ code: "api.minutes" });

      const badBudget = await connEn.client.callTool({ name: "episode_create", arguments: { topic: "Test", budgetUsd: 0 } });
      expect(badBudget.isError).toBe(true);
      expect(badBudget.structuredContent).toMatchObject({ code: "api.budget" });

      // startRun olmadan oluşturma
      const created = await connEn.client.callTool({
        name: "episode_create",
        arguments: { topic: "History of Printing", lang: "en", minutes: 3, motionMode: "vector", budgetUsd: 5 },
      });
      expect(created.isError).toBeUndefined();
      expect(created.structuredContent).toMatchObject({ status: "idle" });
      expect(spawnMock).not.toHaveBeenCalled();

      // startRun: true ile oluşturma (run --until script başlatır ve .env anahtarını temizler)
      const started = await connEn.client.callTool({
        name: "episode_create",
        arguments: { topic: "Auto Run Topic", motionMode: "vector", startRun: true },
      });
      expect(started.isError).toBeUndefined();
      const createdId = (started.structuredContent as { episodeId: string }).episodeId;
      expect(started.structuredContent).toMatchObject({
        episodeId: createdId,
        job: { episodeId: createdId, status: "running" },
      });
      expect(spawnMock).toHaveBeenCalledTimes(1);
      expect(children[0]!.args.slice(2)).toEqual(["episode", "run", createdId, "--until", "script"]);
      expect((children[0]!.options.env as Record<string, unknown>).DOTENV_ONLY_KEY).toBeUndefined();
    } finally {
      delete process.env.DOTENV_ONLY_KEY;
      await connEn.close();
      await connTr.close();
    }
  });

  it("episode_create enforces optional maxBudgetUsd ceiling in EN and TR", async () => {
    const connEn = await connectTestClient(createDeps("en", { maxBudgetUsd: 10 }));
    const connTr = await connectTestClient(createDeps("tr", { maxBudgetUsd: 10 }));
    try {
      const overEn = await connEn.client.callTool({ name: "episode_create", arguments: { topic: "Expensive", budgetUsd: 15 } });
      expect(overEn.isError).toBe(true);
      expect(overEn.structuredContent).toEqual({
        code: "api.budget.exceedsMax",
        error: "Budget exceeds the allowed ceiling (max $10 USD)",
      });

      const defaultOverTr = await connTr.client.callTool({ name: "episode_create", arguments: { topic: "Varsayılan 20" } });
      expect(defaultOverTr.isError).toBe(true);
      expect(defaultOverTr.structuredContent).toEqual({
        code: "api.budget.exceedsMax",
        error: "Bütçe sınırı izin verilen tavanı aşıyor (en fazla $10 USD)",
      });

      const ok = await connEn.client.callTool({ name: "episode_create", arguments: { topic: "Within Cap", budgetUsd: 10 } });
      expect(ok.isError).toBeUndefined();
      expect(ok.structuredContent).toMatchObject({ status: "idle" });
    } finally {
      await connEn.close();
      await connTr.close();
    }
  });

  it("episode_run spawns detached CLI, enforces stage validation & busy refusal, and redacts logs in episode_status", async () => {
    setRedactedSecrets(["SuperSecretKey99"]);
    await repo.save(makeState("ep-run", {
      stats: { voice: { startedAt: "2026-11-10T10:00:00.000Z" } },
      voice: { s1: { key: "v1", mimeType: "audio/mpeg", durationMs: 1000, words: [], estimatedTiming: false } },
      script: { title: "T", logline: "L", scenes: [{ id: "s1", narration: "a" }, { id: "s2", narration: "b" }] } as unknown as EpisodeState["script"],
    }));

    const deps = createDeps("en");
    const conn = await connectTestClient(deps);
    try {
      // Geçersiz aşama
      const badStage = await conn.client.callTool({ name: "episode_run", arguments: { episodeId: "ep-run", until: "bogus" } });
      expect(badStage.isError).toBe(true);
      expect(badStage.structuredContent).toMatchObject({ code: "api.badStage" });

      // Başlatma (--until, --from, --only)
      const runRes = await conn.client.callTool({
        name: "episode_run",
        arguments: { episodeId: "ep-run", until: "render", from: "voice", only: "voice" },
      });
      expect(runRes.isError).toBeUndefined();
      expect(runRes.structuredContent).toMatchObject({
        jobId: expect.any(String),
        episodeId: "ep-run",
        status: "running",
      });
      expect(children[0]!.args.slice(2)).toEqual([
        "episode", "run", "ep-run", "--until", "render", "--from", "voice", "--only", "voice",
      ]);

      // Çalışan iş varken episode_run reddeder
      const busyRes = await conn.client.callTool({ name: "episode_run", arguments: { episodeId: "ep-run" } });
      expect(busyRes.isError).toBe(true);
      expect(busyRes.structuredContent).toMatchObject({ code: "api.busy", error: "Wait for the running job to finish first" });

      // Loglarda gizli veri redakte edilir ve episode_status bunu gösterir
      children[0]!.stdout.emit("data", Buffer.from("step 1\nauth SuperSecretKey99\n"));
      children[0]!.stderr.emit("data", Buffer.from("warn line\n"));
      const statusRes = await conn.client.callTool({ name: "episode_status", arguments: { episodeId: "ep-run", logLines: 2 } });
      expect(statusRes.isError).toBeUndefined();
      expect(statusRes.structuredContent).toMatchObject({
        episodeId: "ep-run",
        busy: true,
        status: { status: "running", stage: "voice" },
        progress: { stage: "voice", label: "Voice-over", done: 1, total: 2 },
        logs: ["auth [gizli]", "warn line"],
      });

      // Süreç bitince tekrar başlatılabilir
      children[0]!.emit("exit", 0, null);
      const statusAfter = await conn.client.callTool({ name: "episode_status", arguments: { episodeId: "ep-run" } });
      expect((statusAfter.structuredContent as { job: { status: string } }).job.status).toBe("done");

      // Canlı CLI kilidi (başka süreç) varken de busy reddeder
      await repo.save(makeState("ep-locked"));
      await putJson(store, "episodes/ep-locked/run.lock.json", { pid: process.ppid, host: hostname(), startedAt: "t" });
      const lockedRun = await conn.client.callTool({ name: "episode_run", arguments: { episodeId: "ep-locked" } });
      expect(lockedRun.isError).toBe(true);
      expect(lockedRun.structuredContent).toMatchObject({ code: "api.busy" });
    } finally {
      await conn.close();
    }
  });

  it("episode_approve handles candidate selection, gates, draftBelow force check, and startRun", async () => {
    await repo.save(
      makeState("ep-app", {
        script: { title: "T", logline: "L", scenes: [{ id: "s1", narration: "n" }] } as unknown as EpisodeState["script"],
        cast: { characters: [{ id: "c1", name: "Ali" }], locations: [] } as unknown as EpisodeState["cast"],
        concept: {
          candidates: { c1: [{ key: "k0", mimeType: "image/svg+xml" }, { key: "k1", mimeType: "image/svg+xml" }] },
          selected: {},
        },
        shots: [{ id: "sh1", sceneId: "s1", kind: "still_motion", startMs: 0, endMs: 1000, description: "d", imagePrompt: "p", motionPrompt: "m", camera: "static" }],
        draftReview: {
          at: "t",
          rubric: 1,
          avg: 5,
          revisedScenes: [],
          lessons: [],
          shots: { sh1: { score: 5, issues: [{ type: "blur", detail: "low" }], checks: {} } as never },
        },
        waitingFor: "script",
      }),
    );

    const conn = await connectTestClient(createDeps("en"));
    try {
      // Hedef eksik
      const noTarget = await conn.client.callTool({ name: "episode_approve", arguments: { episodeId: "ep-app" } });
      expect(noTarget.isError).toBe(true);
      expect(noTarget.structuredContent).toMatchObject({ code: "api.approve.missingTarget" });

      // Geçersiz gate
      const badGate = await conn.client.callTool({ name: "episode_approve", arguments: { episodeId: "ep-app", gate: "render" } });
      expect(badGate.isError).toBe(true);
      expect(badGate.structuredContent).toMatchObject({ code: "api.badGate" });

      // Geçersiz index
      const badIdx = await conn.client.callTool({ name: "episode_approve", arguments: { episodeId: "ep-app", entityId: "c1", index: -1 } });
      expect(badIdx.isError).toBe(true);
      expect(badIdx.structuredContent).toMatchObject({ code: "api.approve.missingIndex" });

      // Script onayı + startRun
      const appScript = await conn.client.callTool({ name: "episode_approve", arguments: { episodeId: "ep-app", gate: "script", startRun: true } });
      expect(appScript.isError).toBeUndefined();
      expect(children[0]!.args.slice(2)).toEqual(["episode", "run", "ep-app", "--until", "concept"]);
      children[0]!.emit("exit", 0, null);

      // Aday seçimi + concept onayı (startRun: false)
      const appConcept = await conn.client.callTool({
        name: "episode_approve",
        arguments: { episodeId: "ep-app", entityId: "c1", index: 1, gate: "concept" },
      });
      expect(appConcept.isError).toBeUndefined();
      expect(appConcept.structuredContent).toMatchObject({ selected: { c1: { key: "k1" } } });

      // Preview onayı: draftBelow varken force olmadan reddeder
      const rejectedPreview = await conn.client.callTool({ name: "episode_approve", arguments: { episodeId: "ep-app", gate: "preview" } });
      expect(rejectedPreview.isError).toBe(true);
      expect(rejectedPreview.structuredContent).toMatchObject({ code: "api.preview.draftBelow" });

      // force: true ile onaylar ve startRun: true ile render başlatır
      const forcedPreview = await conn.client.callTool({
        name: "episode_approve",
        arguments: { episodeId: "ep-app", gate: "preview", force: true, startRun: true },
      });
      expect(forcedPreview.isError).toBeUndefined();
      expect(children[1]!.args.slice(2)).toEqual(["episode", "run", "ep-app"]);
      children[1]!.emit("exit", 0, null);

      // Busy iken onay reddedilir
      await putJson(store, "episodes/ep-app/run.lock.json", { pid: process.ppid, host: hostname(), startedAt: "t" });
      const busyApp = await conn.client.callTool({ name: "episode_approve", arguments: { episodeId: "ep-app", gate: "script" } });
      expect(busyApp.isError).toBe(true);
      expect(busyApp.structuredContent).toMatchObject({ code: "api.busy" });
    } finally {
      await conn.close();
    }
  });

  it("episode_outputs returns absolute file paths and redacted package text without video bytes", async () => {
    setRedactedSecrets(["PkgSecret456"]);
    const epDir = join(rootDir, ".data", "episodes", "ep-out");
    mkdirSync(epDir, { recursive: true });
    const mp4Path = join(epDir, "ep-out.mp4");
    const shortPath = join(epDir, "ep-out.short.mp4");
    const thumbPath = join(epDir, "ep-out.jpg");
    const srtPath = join(epDir, "ep-out.srt");
    const pkgPath = join(epDir, "ep-out.youtube.txt");
    writeFileSync(mp4Path, "fake-mp4-binary");
    writeFileSync(shortPath, "fake-short-binary");
    writeFileSync(thumbPath, "fake-jpg-binary");
    writeFileSync(srtPath, "1\n00:00:00,000 --> 00:00:01,000\nHi\n");
    writeFileSync(pkgPath, "Title PkgSecret456\n\nBody\n\ntag1");

    await repo.save(
      makeState("ep-out", {
        render: { path: ".data/episodes/ep-out/ep-out.mp4", at: "t", thumbnail: thumbPath },
        short: { path: shortPath, title: "Short", scenes: ["s1"], sec: 20, at: "t" },
        package: {
          title: "Title PkgSecret456",
          thumbnailText: "Thumb",
          description: "Body",
          tags: ["tag1"],
          short: { from: "s1", to: "s1", title: "Short PkgSecret456" },
          at: "t",
        },
      }),
    );
    await repo.save(makeState("ep-empty"));

    const conn = await connectTestClient(createDeps("en"));
    try {
      const res = await conn.client.callTool({ name: "episode_outputs", arguments: { episodeId: "ep-out" } });
      expect(res.isError).toBeUndefined();
      const out = res.structuredContent as Record<string, unknown>;
      expect(out).toMatchObject({
        episodeId: "ep-out",
        mp4: mp4Path,
        short: shortPath,
        thumbnail: thumbPath,
        srt: srtPath,
        packageFile: pkgPath,
        packageText: "Title [gizli]\n\nBody\n\ntag1",
      });
      expect(JSON.stringify(out)).not.toContain("PkgSecret456");

      const emptyRes = await conn.client.callTool({ name: "episode_outputs", arguments: { episodeId: "ep-empty" } });
      expect(emptyRes.structuredContent).toEqual({
        episodeId: "ep-empty",
        mp4: null,
        short: null,
        thumbnail: null,
        srt: null,
        packageFile: null,
        packageText: null,
        package: null,
      });
    } finally {
      await conn.close();
    }
  });

  it("handles non-Error, localized, and missing-episode errors cleanly with locale switching", async () => {
    const deps = createDeps("en");
    vi.spyOn(deps.repo, "load").mockRejectedValueOnce("plain string error");
    const conn = await connectTestClient(deps);
    try {
      const strErr = await conn.client.callTool({ name: "episode_show", arguments: { episodeId: "ep-x" } });
      expect(strErr.isError).toBe(true);
      expect(strErr.structuredContent).toEqual({ code: "err.unknown", error: "plain string error" });

      vi.spyOn(deps.repo, "load").mockRejectedValueOnce(new Error("raw boom"));
      const errObj = await conn.client.callTool({ name: "episode_show", arguments: { episodeId: "ep-x" } });
      expect(errObj.isError).toBe(true);
      expect(errObj.structuredContent).toEqual({ code: "err.unknown", error: "raw boom" });

      const badId = await conn.client.callTool({ name: "episode_outputs", arguments: { episodeId: "../evil" } });
      expect(badId.isError).toBe(true);
      expect(badId.structuredContent).toEqual({ code: "api.badEpisode", error: "Invalid episode" });

      for (const toolName of ["episode_show", "episode_status", "episode_run", "episode_approve", "episode_outputs"]) {
        const missingId = await conn.client.callTool({ name: toolName, arguments: { episodeId: "" } });
        expect(missingId.isError).toBe(true);
        expect(missingId.structuredContent).toEqual({ code: "api.badEpisode", error: "Invalid episode" });
      }
    } finally {
      await conn.close();
    }

    const defaultLocaleConn = await connectTestClient(createDeps(undefined));
    try {
      const err = await defaultLocaleConn.client.callTool({ name: "episode_show", arguments: { episodeId: "" } });
      expect(err.structuredContent).toEqual({ code: "api.badEpisode", error: "Invalid episode" });
    } finally {
      await defaultLocaleConn.close();
    }
  });

  it("createDefaultMcpDeps resolves env, locale, shell-only maxBudgetUsd, JSONL and DB ledgers, and jobs", async () => {
    writeFileSync(join(rootDir, ".env"), "YS_MCP_LOCALE=tr\nYS_MCP_MAX_BUDGET_USD=999\n");
    const depsJsonl = createDefaultMcpDeps(rootDir);
    expect(depsJsonl.locale).toBe("tr");
    expect(depsJsonl.maxBudgetUsd).toBeUndefined();
    expect((await depsJsonl.ledgerSnapshot()).entries).toEqual([]);
    expect((await depsJsonl.estimateContext()).latency).toEqual({});
    expect(depsJsonl.workDirOf("abc")).toBe(join(rootDir, ".data", "episodes", "abc"));

    const depsDb = createDefaultMcpDeps(rootDir, { LEDGER: "db", DATABASE_URL: "postgres://mcp-test", YS_MCP_MAX_BUDGET_USD: "15" });
    expect(depsDb.maxBudgetUsd).toBe(15);
    expect(dbCalls).toEqual(["postgres://mcp-test"]);
    const snap = await depsDb.ledgerSnapshot();
    expect(snap.entries).toEqual([]);
    expect(snap.revision).toMatch(/^[a-f0-9]{64}$/);
    expect((await depsDb.estimateContext([])).latency).toEqual({});
    expect(resolveMcpLocale("TR")).toBe("tr");
    expect(resolveMcpLocale(undefined)).toBe("en");
    expect(resolveMaxBudgetUsd(undefined)).toBeUndefined();
    expect(resolveMaxBudgetUsd("0")).toBeUndefined();
    expect(resolveMaxBudgetUsd("abc")).toBeUndefined();
    expect(resolveMaxBudgetUsd("12.5")).toBe(12.5);
  });

  it("jobs runner handles cancel, log bounds, and buildCleanChildEnv without dotenv keys", () => {
    expect(buildCleanChildEnv(undefined, { A: "1" })).toEqual({ A: "1" });
    const runner = createJobRunner({ rootDir, store, spawnImpl: spawnMock as unknown as SpawnFn });
    expect(runner.recentLogs("missing")).toEqual([]);
    runner.cancel("missing");
  });

  it("jobs runner starts, cancels, caps logs at 400, and rejects when already running", async () => {
    const runner = createJobRunner({ rootDir, store, spawnImpl: spawnMock as unknown as SpawnFn });
    const started = await runner.start("j1", "job.script", ["episode", "run", "j1"]);
    expect(started.status).toBe("running");
    await expect(runner.start("j1", "job.script", [])).rejects.toThrow("Önce çalışan iş bitmeli");

    const lines = Array.from({ length: 420 }, (_, i) => `line ${i}`).join("\n");
    children[0]!.stdout.emit("data", Buffer.from(lines));
    expect(runner.recentLogs("j1", 500)).toHaveLength(400);
    expect(runner.recentLogs("j1")[0]).toBe("line 370");

    runner.cancel("j1");
    expect(children[0]!.kill).toHaveBeenCalledTimes(1);
    children[0]!.emit("exit", 1, null);
    expect(runner.get("j1")?.status).toBe("error");
    expect(runner.get("j1")?.log.at(-1)).toContain("Süreç çıkış kodu: 1");

    // Hata olayında da süreç kapanır ve yeniden başlatılabilir
    await runner.start("j1", "job.resume", []);
    children[1]!.emit("error", new Error("ENOENT"));
    expect(runner.get("j1")?.status).toBe("error");
    expect(runner.get("j1")?.log.at(-1)).toBe("Süreç başlatılamadı: ENOENT");
  });

  it("createDefaultMcpDeps uses cwd and process.env defaults when called without arguments", () => {
    const prevRoot = process.env.YS_ROOT;
    delete process.env.YS_ROOT;
    const cwdSpy = vi.spyOn(process, "cwd").mockReturnValueOnce(rootDir);
    try {
      const deps = createDefaultMcpDeps();
      expect(deps.rootDir).toBe(rootDir);
      expect(JsonlLedger).toBeDefined();
    } finally {
      cwdSpy.mockRestore();
      if (prevRoot === undefined) delete process.env.YS_ROOT;
      else process.env.YS_ROOT = prevRoot;
    }
  });
});
