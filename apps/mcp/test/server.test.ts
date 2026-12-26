import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { msg, resetRuntimeEnv, setRedactedSecrets, type MessageLocale } from "@ys/core";
import { JsonlLedger, type CostEntry, type ProviderAdapter } from "@ys/media-gateway";
import { setVoice } from "@ys/pipeline";
import { youtubeInput, type EpisodeState } from "@ys/pipeline/light";
import {
  buildCleanChildEnv,
  EpisodeRepo,
  type SpawnFn,
} from "@ys/pipeline/service";
import { FsAssetStore, getJson, putJson } from "@ys/storage";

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

  it("episode_set_voice changes a rendered episode in place or explicitly copies it", async () => {
    const script = { title: "t", scenes: [{ id: "s1", narration: "Kervan yola çıktı." }] };
    const done = { style: "t", story: "t", script: "t", cast: "t", concept: "t" };
    await repo.save(makeState("ep-voice", { script, done } as never));
    await repo.save(makeState("ep-done", { script, done: { ...done, render: "t" } } as never));
    const conn = await connectTestClient(createDeps("en"));
    try {
      const set = await conn.client.callTool({ name: "episode_set_voice", arguments: { episodeId: "ep-voice", providerId: "fake:tts", voiceId: "nova" } });
      expect(set.structuredContent).toMatchObject({ ok: true, episodeId: "ep-voice", copied: false });
      expect((await repo.load("ep-voice")).input.voiceChoice).toEqual({ providerId: "fake:tts", voiceId: "nova" });

      const changed = await conn.client.callTool({ name: "episode_set_voice", arguments: { episodeId: "ep-done", providerId: "fake:tts", wait: 0 } });
      expect(changed.structuredContent).toMatchObject({ ok: true, episodeId: "ep-done", copied: false });
      expect((await repo.load("ep-done")).input.voiceChoice).toEqual({ providerId: "fake:tts" });
      const copied = await conn.client.callTool({ name: "episode_set_voice", arguments: { episodeId: "ep-voice", providerId: "fake:tts", copy: true, wait: 0 } });
      const { episodeId } = copied.structuredContent as { episodeId: string };
      expect(episodeId).not.toBe("ep-voice");
      expect((await repo.load(episodeId)).input.voiceChoice).toEqual({ providerId: "fake:tts" });
      expect((await repo.load("ep-voice")).input.voiceChoice).toEqual({ providerId: "fake:tts", voiceId: "nova" });

      const missing = await conn.client.callTool({ name: "episode_set_voice", arguments: { episodeId: "ep-voice", providerId: "gone:tts" } });
      expect(missing.structuredContent).toMatchObject({ code: "err.voice.chosenMissing" });

      const auto = await conn.client.callTool({ name: "episode_set_voice", arguments: { episodeId: "ep-voice" } });
      expect(auto.structuredContent).toMatchObject({ ok: true, copied: false });
      expect((await repo.load("ep-voice")).input.voiceChoice).toBeUndefined();
    } finally {
      await conn.close();
    }
  });

  it("episode_create takes a ready dialogue; a line and one speaker's voice can be changed", async () => {
    const conn = await connectTestClient(createDeps("en"));
    try {
      const made = await conn.client.callTool({
        name: "episode_create",
        arguments: {
          topic: "Sohbet",
          lang: "tr",
          startRun: false,
          dialogue: { speakers: [{ name: "Anlatıcı", voice: { providerId: "fake:tts", voiceId: "nova" } }], lines: [{ text: "Merhaba.", note: "selam" }], elements: [{ text: " Başlık ", kind: "card", scene: "s1", line: "l1", speaker: "Anlatıcı", note: "gizli" }] },
        },
      });
      const { episodeId: id } = made.structuredContent as { episodeId: string };
      const state = await repo.load(id);
      expect(state.input.dialogue!.scenes[0]!.lines).toEqual([{ speaker: "sp1", text: "Merhaba.", note: "selam" }]);
      expect(state.input.dialogue!.elements).toEqual([{ id: "e1", text: " Başlık ", kind: "card", scene: "s1", line: "l1", speaker: "sp1", note: "gizli" }]);
      await repo.save({ ...state, approvals: {}, script: { title: "Sohbet", scenes: [{ id: "s1", beatId: "b1", narration: "Merhaba.", lines: [{ id: "l1", speaker: "sp1", text: "Merhaba." }] }] } } as never);

      const edited = await conn.client.callTool({ name: "episode_edit_narration", arguments: { episodeId: id, sceneId: "s1", lineId: "l1", narration: "Selam." } });
      expect(edited.structuredContent).toMatchObject({ ok: true });
      expect((await repo.load(id)).script!.scenes[0]!.narration).toBe("Selam.");
      // Yalnız replikli senaryoda narration'sız düzenleme boş metin sayılır ve reddedilir.
      const empty = await conn.client.callTool({ name: "episode_edit_narration", arguments: { episodeId: id, sceneId: "s1" } });
      expect(empty.isError).toBe(true);

      const set = await conn.client.callTool({ name: "episode_set_voice", arguments: { episodeId: id, speaker: "sp1", providerId: "fake:tts", voiceId: "ash" } });
      expect(set.structuredContent).toMatchObject({ ok: true });
      expect((await repo.load(id)).input.dialogue!.speakers[0]!.voice).toEqual({ providerId: "fake:tts", voiceId: "ash" });
      expect((await repo.load(id)).input.dialogue!.elements).toEqual(state.input.dialogue!.elements);
    } finally {
      await conn.close();
    }
  });

  it("episode_discard_change goes back to the last working draft", async () => {
    const done = { style: "t", story: "t", script: "t", cast: "t", concept: "t", voice: "t", timeline: "t" };
    const script = { title: "t", scenes: [{ id: "s1", narration: "Kervan yola çıktı." }] };
    await repo.save(makeState("ep-kept", { script, done, voice: {}, timeline: { durationInFrames: 1 } } as never));
    const conn = await connectTestClient(createDeps("en"));
    try {
      // İş başlatmadan: ses seçimi işlenmiş, üretimi düşmüş bölüm.
      await repo.update("ep-kept", (s) => { setVoice(s, { providerId: "fake:tts" }); });
      const shown = await conn.client.callTool({ name: "episode_show", arguments: { episodeId: "ep-kept" } });
      expect(shown.structuredContent).toMatchObject({ keptDraft: { at: expect.any(String) } });
      const back = await conn.client.callTool({ name: "episode_discard_change", arguments: { episodeId: "ep-kept" } });
      expect(back.structuredContent).toMatchObject({ ok: true, episodeId: "ep-kept" });
      const state = await repo.load("ep-kept");
      expect([state.keptDraft, state.input.voiceChoice, Boolean(state.timeline)]).toEqual([undefined, undefined, true]);
      const again = await conn.client.callTool({ name: "episode_discard_change", arguments: { episodeId: "ep-kept" } });
      expect(again.structuredContent).toMatchObject({ code: "err.action.noKeptDraft" });
    } finally {
      await conn.close();
    }
  });

  it("lists versions and refuses operations on missing versions", async () => {
    await repo.save(makeState("ep-versions"));
    const conn = await connectTestClient(createDeps("en"));
    try {
      const list = await conn.client.callTool({ name: "episode_versions", arguments: { episodeId: "ep-versions" } });
      expect(list.structuredContent).toMatchObject({ versions: [], voices: [], renders: [] });
      for (const name of ["episode_restore_version", "episode_pin_version", "episode_unpin_version", "episode_use_voice"]) {
        const result = await conn.client.callTool({ name, arguments: { episodeId: "ep-versions", version: 1 } });
        expect(result.isError).toBe(true);
      }
      await putJson(store, "episodes/ep-versions/versions/index.json", { schema: 1, next: 2, versions: [{ n: 1, file: "one", at: "t", fp: "a", saved: true }], renders: [] });
      for (const name of ["episode_pin_version", "episode_unpin_version"]) {
        const result = await conn.client.callTool({ name, arguments: { episodeId: "ep-versions", version: 1 } });
        expect(result.structuredContent).toMatchObject({ ok: true, episodeId: "ep-versions" });
      }
    } finally {
      await conn.close();
    }
  });

  it("reports a missing dialogue service", async () => {
    const conn = await connectTestClient(createDeps("en"));
    try {
      const result = await conn.client.callTool({ name: "dialogue_assist", arguments: { mode: "compose", request: "hi", lang: "en", noteLang: "tr", targetSec: 30, speakers: [{ id: "sp1", name: "Ada" }] } });
      expect(result.isError).toBe(true);
    } finally { await conn.close(); }
  });

  it("returns a dialogue proposal without applying it", async () => {
    const dialogueAssist = vi.fn(async () => ({ mode: "compose" as const, dialogue: { speakers: [], lines: [], scenes: [] }, suggestions: [], elements: [], seconds: 5, costUsd: 0.01 }));
    const conn = await connectTestClient(createDeps("en", { dialogueAssist }));
    try {
      const args = { mode: "compose", request: "hello", lang: "en", noteLang: "tr", targetSec: 30, speakers: [{ id: "sp1", name: "Ada" }] };
      const result = await conn.client.callTool({ name: "dialogue_assist", arguments: args });
      expect(result.structuredContent).toMatchObject({ mode: "compose", seconds: 5 });
      expect(dialogueAssist).toHaveBeenCalledWith(args);
    } finally { await conn.close(); }
  });

  it("lists all 54 tools with required episodeId schemas and reads version from root package.json", async () => {
    writeFileSync(join(rootDir, "package.json"), JSON.stringify({ version: "9.8.7" }));
    const conn = await connectTestClient(createDeps("en"));
    try {
      expect(conn.client.getServerVersion()).toEqual({ name: "ai-video-factory", version: "9.8.7" });
      const { tools } = await conn.client.listTools();
      expect(tools.map((t) => t.name).sort()).toEqual([
        "bank_add",
        "bank_list",
        "bank_show",
        "dialogue_assist",
        "episode_add_cast",
        "episode_approve",
        "episode_cancel",
        "episode_create",
        "episode_create_footage",
        "episode_create_motion",
        "episode_create_youtube",
        "episode_delete",
        "episode_discard_change",
        "episode_edit_narration",
        "episode_estimate",
        "episode_get_image",
        "episode_list",
        "episode_make_shorts",
        "episode_outputs",
        "episode_pin_version",
        "episode_redraw",
        "episode_redraw_cast",
        "episode_replan",
        "episode_restore_version",
        "episode_rewrite_script",
        "episode_run",
        "episode_set_lang",
        "episode_set_options",
        "episode_set_voice",
        "episode_show",
        "episode_status",
        "episode_unpin_version",
        "episode_use_voice",
        "episode_versions",
        "gallery_get_image",
        "gallery_list",
        "links_set",
        "project_delete",
        "series_delete",
        "series_list",
        "series_save",
        "series_show",
        "settings_models_get",
        "settings_models_set",
        "settings_providers_get",
        "styles_list",
        "work_approve",
        "work_cancel",
        "work_create",
        "work_list",
        "work_logs",
        "work_outputs",
        "work_run",
        "work_show",
      ]);
      for (const name of [
        "episode_show",
        "episode_status",
        "episode_run",
        "episode_approve",
        "episode_outputs",
        "episode_make_shorts",
        "episode_replan",
        "episode_redraw",
        "episode_redraw_cast",
        "episode_add_cast",
        "episode_edit_narration",
        "episode_rewrite_script",
        "episode_set_lang",
        "episode_set_options",
        "episode_set_voice",
        "episode_delete",
        "episode_discard_change",
        "episode_versions",
        "episode_restore_version",
        "episode_pin_version",
        "episode_unpin_version",
        "episode_use_voice",
        "episode_cancel",
        "episode_get_image",
      ]) {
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

  it("a spending question is shown but never offered as a gate; an estimate without a provider says why", async () => {
    const request = { usd: 0.4, at: "t", spentUsd: 0, providerId: "fal:x", ceilingUsd: 0.5, unknownProviders: [] };
    await repo.save(makeState("ep-cost", { waitingFor: "cost", costRequest: request }));
    providers = [];
    const conn = await connectTestClient(createDeps("en"));
    try {
      const shown = await conn.client.callTool({ name: "episode_show", arguments: { episodeId: "ep-cost" } });
      expect(shown.structuredContent).toMatchObject({ waitingFor: "cost", waitingGates: [], costRequest: { usd: 0.4 } });
      const photo = await conn.client.callTool({ name: "episode_estimate", arguments: { kind: "photo", mode: "single", aspectRatio: "16:9" } });
      expect(typeof (photo.structuredContent as { reason: unknown }).reason).toBe("string");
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

      // Yalnız fiyatı bilinmeyen harcama: tutar 0 yazılmaz.
      await repo.save(makeState("ep-unpriced"));
      entries.push({ at: "2026-11-10T10:04:00.000Z", episodeId: "ep-unpriced", providerId: "omni:x", capability: "t2i", estimateMicros: 0, cacheHit: false, requestHash: "h4", priceKnown: false });
      const unpriced = await conn.client.callTool({ name: "episode_show", arguments: { episodeId: "ep-unpriced" } });
      expect((unpriced.structuredContent as { costs: unknown }).costs).toMatchObject({ spentUsd: null, unpriced: 1, price: "price not reported" });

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

  it("episode_create and episode_estimate take the look, the motion note and the frame format", async () => {
    const conn = await connectTestClient(createDeps("en"));
    try {
      const made = await conn.client.callTool({ name: "episode_create", arguments: { topic: "Voyage", look: "realistic", motionBrief: "only the journey scenes", aspect: "1:1" } });
      expect(made, JSON.stringify(made)).not.toHaveProperty("isError", true);
      const { input } = await repo.load((made.structuredContent as { episodeId: string }).episodeId);
      expect(input).toMatchObject({ look: "realistic", motionMode: "animated", motionBrief: "only the journey scenes", stylePack: "photoreal-cinematic", qa: true, width: 1080, height: 1080 });
      const share = await conn.client.callTool({ name: "episode_create", arguments: { topic: "Voyage", motionMode: "mixed", aiClipRatio: 0.4 } });
      expect((await repo.load((share.structuredContent as { episodeId: string }).episodeId)).input.aiClipRatio).toBe(0.4);
      expect((await conn.client.callTool({ name: "episode_estimate", arguments: { minutes: 1, aiClipRatio: 2 } })).isError).toBe(true);
      const missing = await conn.client.callTool({ name: "episode_create", arguments: { topic: "Voyage", sceneImages: [{ itemId: "00000000-0000-4000-8000-000000000000", note: "opening" }] } });
      expect(missing.isError).toBe(true);
      expect(JSON.stringify(missing.content)).toContain("picture was not found");
      const clash = await conn.client.callTool({ name: "episode_create", arguments: { topic: "Voyage", look: "realistic", stylePack: "flat-explainer" } });
      expect(clash.isError).toBe(true);
      const estimate = await conn.client.callTool({ name: "episode_estimate", arguments: { minutes: 1, look: "animation", motionBrief: "slow", aspect: "9:16" } });
      expect(estimate, JSON.stringify(estimate)).not.toHaveProperty("isError", true);
      const styles = await conn.client.callTool({ name: "styles_list", arguments: {} });
      expect((styles.structuredContent as { styles: { id: string; group: string; realistic: boolean }[] }).styles.filter((s) => s.realistic)).toEqual([expect.objectContaining({ id: "photoreal-cinematic", group: "realistic" })]);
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

  it("episode_run model ve servis seçimini yazar; süren bölümde reddeder", async () => {
    await repo.save(makeState("ep-choice"));
    const conn = await connectTestClient(createDeps("en"));
    try {
      const args = { episodeId: "ep-choice", agentModels: { director: "claude-haiku-5-5" } };
      expect((await conn.client.callTool({ name: "episode_run", arguments: args })).isError).toBeUndefined();
      expect((await repo.load("ep-choice")).input.agentModels).toEqual({ director: "claude-haiku-5-5" });
      const busy = await conn.client.callTool({ name: "episode_run", arguments: { episodeId: "ep-choice", providerId: "klip" } });
      expect(busy.structuredContent).toMatchObject({ code: "api.busy" });
      expect((await repo.load("ep-choice")).input.providerId).toBeUndefined();
    } finally {
      await conn.close();
    }
  });

  it("episode_redraw_cast ve episode_add_cast kadro durağının eylemlerini yapar", async () => {
    await repo.save(makeState("ep-cast", {
      script: { title: "t", scenes: [{ id: "s1", narration: "Kervan yola çıktı." }] },
      cast: { characters: [{ id: "c1", name: "Kervancı", kind: "person", role: "", visualDescription: "yaşlı", scenes: ["s1"] }], locations: [] },
      concept: { candidates: { c1: [{ key: "assets/c1.png", mimeType: "image/png" }] }, selected: { c1: { key: "assets/c1.png", mimeType: "image/png" } } },
    } as never));
    const conn = await connectTestClient(createDeps("en"));
    try {
      const redraw = await conn.client.callTool({ name: "episode_redraw_cast", arguments: { episodeId: "ep-cast", castId: "c1", note: "younger" } });
      expect(redraw.isError).toBeUndefined();
      expect((await repo.load("ep-cast")).castDraw).toMatchObject({ id: "c1", note: "younger" });
      expect(children.at(-1)!.args.slice(2)).toEqual(["episode", "run", "ep-cast", "--until", "concept"]);
      children.at(-1)!.emit("exit", 0, null);
      const added = await conn.client.callTool({ name: "episode_add_cast", arguments: { episodeId: "ep-cast", kind: "person", name: "Nadia", description: "innkeeper's daughter" } });
      expect(added.isError).toBeUndefined();
      expect((await repo.load("ep-cast")).added).toMatchObject([{ id: "u1", name: "Nadia" }]);
      children.at(-1)!.emit("exit", 0, null);
      const missing = await conn.client.callTool({ name: "episode_add_cast", arguments: { episodeId: "ep-cast", kind: "character" } });
      expect(missing.isError).toBe(true);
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
        done: { style: "t", story: "t", script: "t" },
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
    await expect(depsJsonl.dialogueAssist!({})).rejects.toThrow();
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

  it("jobs runner aynı bölüme eşzamanlı iki başlatmadan yalnız birini alır; hata hakkı bırakır", async () => {
    const runner = createJobRunner({ rootDir, store, spawnImpl: spawnMock as unknown as SpawnFn });
    const idle = { fileStatus: "idle" };
    const both = await Promise.allSettled([runner.start("j2", "job.resume", ["a"], idle), runner.start("j2", "job.resume", ["b"], idle)]);
    expect(both.map((r) => r.status)).toEqual(["fulfilled", "rejected"]);
    expect((both[1] as PromiseRejectedResult).reason.message).toBe("Önce çalışan iş bitmeli");
    expect(children).toHaveLength(1);

    spawnMock.mockImplementationOnce(() => {
      throw new Error("spawn EACCES");
    });
    await expect(runner.start("j3", "job.resume", [])).rejects.toThrow("spawn EACCES");
    await expect(runner.start("j3", "job.resume", [], undefined, async () => Promise.reject(new Error("seçim")))).rejects.toThrow("seçim");
    expect((await runner.start("j3", "job.resume", [])).status).toBe("running");

    // Ayrılmış bölüm meşgul görünür (arada silinmesin ya da değiştirilmesin).
    let seen: boolean | undefined;
    await runner.start("j4", "job.resume", [], idle, async () => {
      seen = await runner.isBusy("j4", {}, "idle");
    });
    expect(seen).toBe(true);
  });

  it("episode_run eşzamanlı iki istekte tek süreç açar ve yalnız kazananın seçimini yazar", async () => {
    await repo.save(makeState("ep-twice"));
    const conn = await connectTestClient(createDeps("en"));
    try {
      const run = (model: string) => conn.client.callTool({ name: "episode_run", arguments: { episodeId: "ep-twice", agentModels: { director: model } } });
      const results = await Promise.all([run("claude-haiku-5-5"), run("claude-sonnet-5-6")]);
      expect(results.filter((r) => r.isError)).toHaveLength(1);
      expect(results.find((r) => r.isError)?.structuredContent).toMatchObject({ code: "api.busy" });
      expect(children).toHaveLength(1);
      const winner = results[0]!.isError ? "claude-sonnet-5-6" : "claude-haiku-5-5";
      expect((await repo.load("ep-twice")).input.agentModels).toEqual({ director: winner });
    } finally {
      await conn.close();
    }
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

  it("enforces YS_MCP_ALLOWED_DIRS (shell-only, realpath, symlink escape) and YS_FOOTAGE_MAX_MB on footage and motion creation", async () => {
    const allowedDir = join(rootDir, "allowed-media");
    const outsideDir = join(rootDir, "outside-media");
    mkdirSync(allowedDir, { recursive: true });
    mkdirSync(outsideDir, { recursive: true });

    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 1]);
    const mp4Bytes = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0]);
    const allowedPng = join(allowedDir, "logo.png");
    const dotdotPng = join(allowedDir, "..foo.png");
    const allowedMp4 = join(allowedDir, "clip.mp4");
    const badMagic = join(allowedDir, "fake.png");
    const outsidePng = join(outsideDir, "secret.png");
    const outsideMissing = join(outsideDir, "missing-outside.png");
    const symlinkEscape = join(allowedDir, "escape.png");
    writeFileSync(allowedPng, pngBytes);
    writeFileSync(dotdotPng, pngBytes);
    writeFileSync(allowedMp4, mp4Bytes);
    writeFileSync(badMagic, Buffer.from("not-a-png-file-1234"));
    writeFileSync(outsidePng, pngBytes);
    symlinkSync(outsidePng, symlinkEscape);

    // .env içindeki YS_MCP_ALLOWED_DIRS yoksayılır, sadece kabuk ortamından okunur
    writeFileSync(join(rootDir, ".env"), `YS_MCP_ALLOWED_DIRS=${allowedDir}\n`);
    const envCheckDeps = createDefaultMcpDeps(rootDir, {
      YS_MCP_ALLOWED_DIRS: `relative/dir${delimiter}${allowedDir}`,
    });
    expect(envCheckDeps.allowedDirs).toEqual([realpathSync(allowedDir)]);
    const noShellDirs = createDefaultMcpDeps(rootDir, {});
    expect(noShellDirs.allowedDirs).toEqual([]);

    // İzinli dizin yoksa dosya isteyen araçlar reddedilir
    const noDirConn = await connectTestClient(createDeps("en"));
    try {
      const refusedFootage = await noDirConn.client.callTool({
        name: "episode_create_footage",
        arguments: { files: [allowedMp4] },
      });
      expect(refusedFootage.isError).toBe(true);
      expect(refusedFootage.structuredContent).toMatchObject({ code: "mcp.files.noAllowedDirs" });

      const refusedMotion = await noDirConn.client.callTool({
        name: "episode_create_motion",
        arguments: { topic: "No dirs", assets: [allowedPng] },
      });
      expect(refusedMotion.isError).toBe(true);
      expect(refusedMotion.structuredContent).toMatchObject({ code: "mcp.files.noAllowedDirs" });

      // Motion assets olmadan çalışır
      const motionNoAssets = await noDirConn.client.callTool({
        name: "episode_create_motion",
        arguments: { brief: "Kinetic intro", sec: 20, vertical: true, colors: ["#ff4f1f"], narration: true },
      });
      expect(motionNoAssets.isError).toBeUndefined();
      const motionId = (motionNoAssets.structuredContent as { episodeId: string }).episodeId;
      const motionState = await repo.load(motionId);
      expect(motionState.input).toMatchObject({
        topic: "Kinetic intro",
        targetSec: 20,
        width: 1080,
        height: 1920,
        motion: { colors: ["#ff4f1f"], narration: true },
      });
    } finally {
      await noDirConn.close();
    }

    const conn = await connectTestClient(createDeps("en", { allowedDirs: [allowedDir], maxBudgetUsd: 8 }));
    try {
      // Dış yol (var olan ve var olmayan birebir aynı hata) ve symlink kaçışı reddedilir
      for (const badPath of [outsidePng, outsideMissing, symlinkEscape, "relative/clip.mp4"]) {
        const res = await conn.client.callTool({ name: "episode_create_footage", arguments: { files: [badPath] } });
        expect(res.isError).toBe(true);
        expect(res.structuredContent).toMatchObject({ code: "mcp.files.outsideAllowedDirs" });
      }

      // ..foo.png gibi izinli dizin içindeki dosya adı kabul edilir
      const dotdotOk = await conn.client.callTool({
        name: "episode_create_footage",
        arguments: { files: [dotdotPng], topic: "Dotdot File" },
      });
      expect(dotdotOk.isError).toBeUndefined();

      // Var olmayan dosya ve dizin reddedilir
      const missingFile = await conn.client.callTool({
        name: "episode_create_footage",
        arguments: { files: [join(allowedDir, "missing.mp4")] },
      });
      expect(missingFile.structuredContent).toMatchObject({ code: "mcp.files.notFound" });

      const subDir = join(allowedDir, "subdir");
      mkdirSync(subDir, { recursive: true });
      const dirAsFile = await conn.client.callTool({
        name: "episode_create_footage",
        arguments: { files: [subDir] },
      });
      expect(dirAsFile.structuredContent).toMatchObject({ code: "mcp.files.notFound" });

      const rootDirAsFile = await conn.client.callTool({
        name: "episode_create_footage",
        arguments: { files: [allowedDir] },
      });
      expect(rootDirAsFile.structuredContent).toMatchObject({ code: "mcp.files.outsideAllowedDirs" });

      // Sahte magic bytes reddedilir; motion video uzantısını da reddeder
      const badSignature = await conn.client.callTool({
        name: "episode_create_footage",
        arguments: { files: [badMagic] },
      });
      expect(badSignature.structuredContent).toMatchObject({ code: "api.footage.type" });

      const videoInMotion = await conn.client.callTool({
        name: "episode_create_motion",
        arguments: { topic: "Bad asset", assets: [allowedMp4] },
      });
      expect(videoInMotion.structuredContent).toMatchObject({ code: "api.footage.type" });

      // YS_FOOTAGE_MAX_MB sınırı uygulanır
      process.env.YS_FOOTAGE_MAX_MB = "0.000001";
      const tooBig = await conn.client.callTool({
        name: "episode_create_footage",
        arguments: { files: [allowedMp4] },
      });
      expect(tooBig.structuredContent).toMatchObject({ code: "api.footage.tooLarge" });
      delete process.env.YS_FOOTAGE_MAX_MB;

      // Bütçe tavanı kontrolü (dosya yüklemeden önce reddeder)
      const overCapFootage = await conn.client.callTool({
        name: "episode_create_footage",
        arguments: { files: [allowedMp4], budgetUsd: 12 },
      });
      expect(overCapFootage.structuredContent).toMatchObject({ code: "api.budget.exceedsMax" });

      const overCapMotion = await conn.client.callTool({
        name: "episode_create_motion",
        arguments: { topic: "Expensive", assets: [allowedPng], budgetUsd: 12 },
      });
      expect(overCapMotion.structuredContent).toMatchObject({ code: "api.budget.exceedsMax" });

      // Boş files reddedilir
      const emptyFiles = await conn.client.callTool({
        name: "episode_create_footage",
        arguments: { files: [] },
      });
      expect(emptyFiles.structuredContent).toMatchObject({ code: "api.footage.uploads" });

      // startRun: false ile footage oluşturma
      const footageIdle = await conn.client.callTool({
        name: "episode_create_footage",
        arguments: { files: [allowedMp4], topic: "Idle Footage" },
      });
      expect(footageIdle.structuredContent).toMatchObject({ status: "idle" });

      // Geçerli footage + motion oluşturma (startRun: true)
      const footageRes = await conn.client.callTool({
        name: "episode_create_footage",
        arguments: {
          files: [allowedMp4, allowedPng],
          topic: "City Walk",
          targetSec: 45,
          overlays: ["Hook Line"],
          narration: false,
          transcribe: true,
          budgetUsd: 5,
          startRun: true,
        },
      });
      expect(footageRes.isError).toBeUndefined();
      const footPayload = footageRes.structuredContent as {
        episodeId: string;
        uploads: { key: string; name: string }[];
        job: { status: string };
      };
      expect(footPayload.uploads).toHaveLength(2);
      expect(footPayload.uploads[0]!.key).toMatch(/^uploads\/footage\/[0-9a-f]{24}-[0-9a-f]{8}\.mp4$/);
      expect(await store.get(footPayload.uploads[0]!.key)).toEqual(mp4Bytes);
      expect(footPayload.job.status).toBe("running");
      children.at(-1)!.emit("exit", 0, null);

      const motionRes = await conn.client.callTool({
        name: "episode_create_motion",
        arguments: { topic: "Product Launch", sec: 30, assets: [allowedPng], startRun: true },
      });
      expect(motionRes.isError).toBeUndefined();
      const motionId = (motionRes.structuredContent as { episodeId: string }).episodeId;
      expect((await repo.load(motionId)).input.motion?.pending).toHaveLength(1);
      children.at(-1)!.emit("exit", 0, null);
    } finally {
      delete process.env.YS_FOOTAGE_MAX_MB;
      await conn.close();
    }
  });

  it("episode_create_youtube and episode_make_shorts enforce rights, budgets, and candidates", async () => {
    const conn = await connectTestClient(createDeps("en", { maxBudgetUsd: 10 }));
    try {
      const noRights = await conn.client.callTool({
        name: "episode_create_youtube",
        arguments: { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", rightsConfirmed: false },
      });
      expect(noRights.isError).toBe(true);
      expect(noRights.structuredContent).toMatchObject({ code: "api.youtube.rights" });

      const overBudget = await conn.client.callTool({
        name: "episode_create_youtube",
        arguments: { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", rightsConfirmed: true, budgetUsd: 25 },
      });
      expect(overBudget.structuredContent).toMatchObject({ code: "api.budget.exceedsMax" });

      const ytIdle = await conn.client.callTool({
        name: "episode_create_youtube",
        arguments: { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", rightsConfirmed: true },
      });
      expect(ytIdle.structuredContent).toMatchObject({ status: "idle" });

      const ytCreated = await conn.client.callTool({
        name: "episode_create_youtube",
        arguments: {
          url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
          rightsConfirmed: true,
          count: 4,
          minSec: 20,
          maxSec: 50,
          transcribe: true,
          budgetUsd: 5,
          startRun: true,
        },
      });
      expect(ytCreated.isError).toBeUndefined();
      const ytId = (ytCreated.structuredContent as { episodeId: string }).episodeId;
      expect(children.at(-1)!.args.slice(2)).toEqual(["episode", "run", ytId]);
      children.at(-1)!.emit("exit", 0, null);

      // Rapor olmadan shorts hata verir
      const missingReport = await conn.client.callTool({
        name: "episode_make_shorts",
        arguments: { episodeId: ytId, candidates: ["c1"] },
      });
      expect(missingReport.structuredContent).toMatchObject({ code: "err.youtube.noReport" });

      // Rapor ve video ekleyip review: true ile ve startRun: true ile shorts üret
      await store.put(`assets/youtube/${ytId}/video.mp4`, new Uint8Array([1, 2, 3]));
      await repo.update(ytId, (s) => {
        s.youtube = {
          video: { key: `assets/youtube/${ytId}/video.mp4`, durationMs: 90_000, width: 1080, height: 1920, audio: true },
          meta: { title: "Demo Video", uploader: "Channel", durationSec: 90 },
          report: {
            summary: "Summary",
            cuts: [],
            candidates: [
              {
                id: "c1",
                title: "First Short",
                hook: "Wait for it",
                why: "Great moment",
                durationMs: 25_000,
                score: 9,
                segments: [{ fromMs: 0, toMs: 25_000, reason: "intro" }],
              },
              {
                id: "c2",
                title: "Second Short",
                hook: "Look here",
                why: "Action",
                durationMs: 30_000,
                score: 8,
                segments: [{ fromMs: 30_000, toMs: 60_000, reason: "climax" }],
              },
            ],
          },
        } as unknown as EpisodeState["youtube"];
      });

      const badPick = await conn.client.callTool({
        name: "episode_make_shorts",
        arguments: { episodeId: ytId, candidates: ["bad"] },
      });
      expect(badPick.structuredContent).toMatchObject({ code: "api.youtube.candidates" });

      const reviewShorts = await conn.client.callTool({
        name: "episode_make_shorts",
        arguments: { episodeId: ytId, candidates: ["c1"], review: true, music: false },
      });
      expect(reviewShorts.isError).toBeUndefined();
      const reviewPayload = reviewShorts.structuredContent as { ids: string[]; review: boolean; jobs: unknown[] };
      expect(reviewPayload.ids).toHaveLength(1);
      expect(reviewPayload.review).toBe(true);
      expect(reviewPayload.jobs).toEqual([]);

      const runShorts = await conn.client.callTool({
        name: "episode_make_shorts",
        arguments: { episodeId: ytId, candidates: ["c2"], review: false, startRun: true },
      });
      expect(runShorts.isError).toBeUndefined();
      const runPayload = runShorts.structuredContent as { ids: string[]; jobs: { episodeId: string }[] };
      expect(runPayload.jobs).toHaveLength(1);
      expect(runPayload.jobs[0]!.episodeId).toBe(runPayload.ids[0]);
      children.at(-1)!.emit("exit", 0, null);
    } finally {
      await conn.close();
    }
  });

  it("supports editing actions (replan, redraw, edit narration, rewrite script, options), delete, and cancel", async () => {
    await repo.save(
      makeState("ep-edit", {
        script: { title: "Title", logline: "Log", scenes: [{ id: "s1", narration: "Old narration" }] } as unknown as EpisodeState["script"],
        shots: [
          {
            id: "sh1",
            sceneId: "s1",
            kind: "still_motion",
            startMs: 0,
            endMs: 2000,
            description: "Desc",
            imagePrompt: "Img",
            motionPrompt: "Mot",
            camera: "static",
          },
        ],
        done: { style: "t", story: "t", script: "t", keyframes: "t" },
      }),
    );

    const conn = await connectTestClient(createDeps("en"));
    try {
      // edit_narration
      const edited = await conn.client.callTool({
        name: "episode_edit_narration",
        arguments: { episodeId: "ep-edit", sceneId: "s1", narration: "Updated narration" },
      });
      expect(edited.isError).toBeUndefined();
      expect((await repo.load("ep-edit")).script?.scenes[0]?.narration).toBe("Updated narration");

      // set_options (boş reddedilir, dolular uygulanır)
      const emptyOpts = await conn.client.callTool({
        name: "episode_set_options",
        arguments: { episodeId: "ep-edit" },
      });
      expect(emptyOpts.structuredContent).toMatchObject({ code: "mcp.options.empty" });

      const setOpts = await conn.client.callTool({
        name: "episode_set_options",
        arguments: { episodeId: "ep-edit", captions: false, sfx: false, music: false, short: false, world: true },
      });
      expect(setOpts.isError).toBeUndefined();
      expect(setOpts.structuredContent).toMatchObject({
        options: { captions: false, sfx: false, music: false, short: false, world: true },
      });

      // Yazı tipi: yüz istemeyen değişiklikler (ağ yok); verilmeyen alan şimdiki değerinde kalır, boş ad varsayılana döner.
      const bold = await conn.client.callTool({ name: "episode_set_options", arguments: { episodeId: "ep-edit", fontChoice: { captionLook: "bold" } } });
      expect(bold.structuredContent).toMatchObject({ options: { fonts: { heading: null, body: null, captionLook: "bold" } } });
      const face = { id: "lora", family: "Lora", version: "5.0.0", weight: 700, generic: "serif" as const, em: 0.5, files: { latin: "library/fonts/lora/5.0.0/700/latin.woff", "latin-ext": "library/fonts/lora/5.0.0/700/latin-ext.woff" } };
      await repo.update("ep-edit", (s) => { s.fonts = { heading: face, body: face, reason: { heading: "h", body: "b" }, captionLook: "bold" }; });
      const kept = await conn.client.callTool({ name: "episode_set_options", arguments: { episodeId: "ep-edit", fontChoice: {} } });
      expect(kept.structuredContent).toMatchObject({ options: { fonts: { heading: "Lora", body: "Lora", captionLook: "bold" } } });
      const cleared = await conn.client.callTool({ name: "episode_set_options", arguments: { episodeId: "ep-edit", fontChoice: { heading: "", body: "" } } });
      expect(cleared.structuredContent).toMatchObject({ options: { fonts: { heading: null, body: null, captionLook: "bold" } } });
      const unknownFont = await conn.client.callTool({ name: "episode_set_options", arguments: { episodeId: "ep-edit", fontChoice: { heading: "yok-boyle-yuz" } } });
      expect(unknownFont.structuredContent).toMatchObject({ code: "api.fonts.unknown" });

      // replan (boş shotIds reddedilir, geçerli replan + cancel)
      const badReplan = await conn.client.callTool({
        name: "episode_replan",
        arguments: { episodeId: "ep-edit", shotIds: [], note: "Fix framing" },
      });
      expect(badReplan.structuredContent).toMatchObject({ code: "mcp.action.badShots" });

      const replanned = await conn.client.callTool({
        name: "episode_replan",
        arguments: { episodeId: "ep-edit", shotIds: ["sh1"], note: "Zoom closer" },
      });
      expect(replanned.isError).toBeUndefined();
      expect((await repo.load("ep-edit")).replans?.s1?.note).toBe("Zoom closer");

      // Çalışırken episode_delete reddedilir, episode_cancel ile iptal edilir
      const busyDel = await conn.client.callTool({ name: "episode_delete", arguments: { episodeId: "ep-edit" } });
      expect(busyDel.structuredContent).toMatchObject({ code: "api.busy" });

      const cancelled = await conn.client.callTool({ name: "episode_cancel", arguments: { episodeId: "ep-edit" } });
      expect(cancelled.isError).toBeUndefined();
      expect(cancelled.structuredContent).toMatchObject({ ok: true, cancelled: true });
      await repo.save({ ...await repo.load("ep-edit"), lastError: { stage: "keyframes", message: "SIGTERM", at: "2026-01-01T00:00:00.000Z" } });
      children.at(-1)!.emit("exit", 1, null);
      // Durdurma kalıcıdır: Stüdyo yeniden açılınca da iş hata değil, "durdu" görünür.
      await vi.waitFor(async () => {
        expect((await repo.load("ep-edit")).stoppedAt).toEqual(expect.any(String));
        expect(await getJson(store, "episodes/ep-edit/run.lock.json")).toBeNull();
      });

      // Boşta cancel
      // Boşta ve job kaydı olmadan cancel
      const neverRanCancel = await conn.client.callTool({ name: "episode_cancel", arguments: { episodeId: "ep-never-ran" } });
      expect(neverRanCancel.structuredContent).toMatchObject({ ok: true, cancelled: false, job: null });

      const idleCancel = await conn.client.callTool({ name: "episode_cancel", arguments: { episodeId: "ep-edit" } });
      expect(idleCancel.structuredContent).toMatchObject({ ok: true, cancelled: false });

      // redraw
      const badRedraw = await conn.client.callTool({
        name: "episode_redraw",
        arguments: { episodeId: "ep-edit", shotIds: [] },
      });
      expect(badRedraw.structuredContent).toMatchObject({ code: "mcp.action.badShots" });

      const redrawn = await conn.client.callTool({
        name: "episode_redraw",
        arguments: { episodeId: "ep-edit", shotIds: ["sh1"] },
      });
      expect(redrawn.isError).toBeUndefined();
      expect((await repo.load("ep-edit")).redraws?.sh1).toBe(1);
      children.at(-1)!.emit("exit", 0, null);

      // Notlu yeniden çizim ve çizmeden hareketli yapma aynı araçtadır; ikisi birlikte verilemez.
      const noteAndMoving = await conn.client.callTool({
        name: "episode_redraw",
        arguments: { episodeId: "ep-edit", shotIds: ["sh1"], note: "x", moving: true },
      });
      expect(noteAndMoving.structuredContent).toMatchObject({ code: "mcp.action.noteAndMoving" });
      await repo.update("ep-edit", (s) => {
        s.input.motionMode = "mixed";
        s.shots![0]!.kind = "still_motion";
        s.keyframes = { sh1: "assets/k.png" as never };
      });
      const redrawnWithNote = await conn.client.callTool({
        name: "episode_redraw",
        arguments: { episodeId: "ep-edit", shotIds: ["sh1"], note: "gökyüzü daha koyu" },
      });
      expect(redrawnWithNote.isError).toBeUndefined();
      expect((await repo.load("ep-edit")).shots![0]!.imagePrompt).toContain("gökyüzü daha koyu");
      children.at(-1)!.emit("exit", 0, null);
      await repo.update("ep-edit", (s) => { s.keyframes = { sh1: "assets/k.png" as never }; });
      const moving = await conn.client.callTool({
        name: "episode_redraw",
        arguments: { episodeId: "ep-edit", shotIds: ["sh1"], moving: true },
      });
      expect(moving.isError).toBeUndefined();
      expect((await repo.load("ep-edit")).shots![0]!.kind).toBe("ai_clip");
      children.at(-1)!.emit("exit", 0, null);

      // rewrite_script
      const rewritten = await conn.client.callTool({
        name: "episode_rewrite_script",
        arguments: { episodeId: "ep-edit" },
      });
      expect(rewritten.isError).toBeUndefined();
      expect(children.at(-1)!.args.slice(2)).toEqual(["episode", "rewrite-script", "ep-edit"]);
      children.at(-1)!.emit("exit", 0, null);

      // rewrite_script notla: not durumda saklanır, iş aynı komutla başlar
      const noted = await conn.client.callTool({
        name: "episode_rewrite_script",
        arguments: { episodeId: "ep-edit", note: "Daha merak uyandıran bir giriş" },
      });
      expect(noted.isError).toBeUndefined();
      expect((await repo.load("ep-edit")).scriptNote).toBe("Daha merak uyandıran bir giriş");
      expect(children.at(-1)!.args.slice(2)).toEqual(["episode", "rewrite-script", "ep-edit"]);
      children.at(-1)!.emit("exit", 0, null);

      // episode_set_lang: dil değişir, senaryo işi senaryo onayına kadar çalışır; aynı dil iş açmaz
      const jobsBefore = children.length;
      const langed = await conn.client.callTool({ name: "episode_set_lang", arguments: { episodeId: "ep-edit", lang: "de" } });
      expect(langed.isError).toBeUndefined();
      expect((await repo.load("ep-edit")).input.lang).toBe("de");
      expect(children.at(-1)!.args.slice(2)).toEqual(["episode", "run", "ep-edit", "--until", "script"]);
      children.at(-1)!.emit("exit", 0, null);
      const same = await conn.client.callTool({ name: "episode_set_lang", arguments: { episodeId: "ep-edit", lang: "de" } });
      expect(same.isError).toBeUndefined();
      expect(children.length).toBe(jobsBefore + 1);
      // Senaryo onaylandıktan sonra reddeder: dil ve onaylar durur, iş açılmaz
      await repo.update("ep-edit", (s) => { s.approvals = { script: "t", concept: "t" }; });
      const locked = await conn.client.callTool({ name: "episode_set_lang", arguments: { episodeId: "ep-edit", lang: "fr" } });
      expect(locked.isError).toBe(true);
      expect(locked.structuredContent).toMatchObject({ code: "err.action.langLocked" });
      expect(await repo.load("ep-edit")).toMatchObject({ approvals: { script: "t", concept: "t" }, input: { lang: "de" } });
      expect(children.length).toBe(jobsBefore + 1);

      // episode_delete render klasörü ve store kayıtlarını siler
      const renderDir = join(rootDir, ".data", "episodes", "ep-edit");
      mkdirSync(renderDir, { recursive: true });
      writeFileSync(join(renderDir, "ep-edit.mp4"), "video");
      const deleted = await conn.client.callTool({ name: "episode_delete", arguments: { episodeId: "ep-edit" } });
      expect(deleted.structuredContent).toEqual({ ok: true, episodeId: "ep-edit" });
      await expect(repo.load("ep-edit")).rejects.toThrow();
    } finally {
      await conn.close();
    }
  });

  it("episode_get_image returns base64 PNG/JPEG with strict episode prefix validation and size cap", async () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
    const jpgBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);

    const stillKey = "assets/stills/ep-img/sh1-abc.jpg";
    const keyframeKey = "assets/hash123/fake-t2i-1/kf.png";
    const previewKey = "assets/hash456/fake-t2i-2/preview.png";
    const conceptKey = "assets/hash789/fake-t2i-3/char.png";
    const otherEpStill = "assets/stills/ep-other/sh1.jpg";
    const badTextKey = "assets/stills/ep-img/not-an-image.png";

    await store.put(stillKey, jpgBytes);
    await store.put(keyframeKey, pngBytes);
    await store.put(previewKey, pngBytes);
    await store.put(conceptKey, pngBytes);
    await store.put(otherEpStill, jpgBytes);
    await store.put(badTextKey, Buffer.from("not-png"));

    const epDir = join(rootDir, ".data", "episodes", "ep-img");
    mkdirSync(epDir, { recursive: true });
    const thumbPath = join(epDir, "ep-img.jpg");
    writeFileSync(thumbPath, jpgBytes);

    await repo.save(
      makeState("ep-img", {
        stills: { sh1: { key: stillKey, mimeType: "image/jpeg" } },
        keyframes: { sh1: { key: keyframeKey, mimeType: "image/png" } },
        concept: {
          candidates: { c1: [{ key: conceptKey, mimeType: "image/png" }] },
          selected: { c1: { key: conceptKey, mimeType: "image/png" } },
          previews: [{ key: previewKey, mimeType: "image/png", caption: "Opening" }],
        },
        render: { path: join(epDir, "ep-img.mp4"), at: "t", thumbnail: thumbPath },
      }),
    );

    // Varsayılan maxImageBytes ile de çalışır
    const defaultImgConn = await connectTestClient(createDeps("en"));
    try {
      const defImg = await defaultImgConn.client.callTool({ name: "episode_get_image", arguments: { episodeId: "ep-img", kind: "still" } });
      expect(defImg.isError).toBeUndefined();
    } finally {
      await defaultImgConn.close();
    }

    const conn = await connectTestClient(createDeps("en", { maxImageBytes: 64 }));
    try {
      const byKey = await conn.client.callTool({
        name: "episode_get_image",
        arguments: { episodeId: "ep-img", key: stillKey },
      });
      expect(byKey.isError).toBeUndefined();
      expect(byKey.content).toEqual([
        { type: "image", data: Buffer.from(jpgBytes).toString("base64"), mimeType: "image/jpeg" },
      ]);

      for (const [kind, expectedMime] of [
        ["still", "image/jpeg"],
        ["keyframe", "image/png"],
        ["preview", "image/png"],
        ["concept", "image/png"],
        ["thumbnail", "image/jpeg"],
      ] as const) {
        const res = await conn.client.callTool({ name: "episode_get_image", arguments: { episodeId: "ep-img", kind } });
        expect(res.isError).toBeUndefined();
        expect((res.content as { mimeType: string }[])[0]!.mimeType).toBe(expectedMime);
      }

      // Başka bölümün key'i veya traversal reddedilir
      for (const badKey of [otherEpStill, "episodes/ep-img/state.json", "../secret.png", "assets/unknown/x.png"]) {
        const res = await conn.client.callTool({
          name: "episode_get_image",
          arguments: { episodeId: "ep-img", key: badKey },
        });
        expect(res.isError).toBe(true);
        expect(res.structuredContent).toMatchObject({ code: "mcp.image.badKey" });
      }

      // Bozuk görsel imzası reddedilir
      const notImg = await conn.client.callTool({
        name: "episode_get_image",
        arguments: { episodeId: "ep-img", key: badTextKey },
      });
      expect(notImg.structuredContent).toMatchObject({ code: "mcp.image.notImage" });

      // Boyut sınırı reddedilir
      const bigKey = "assets/stills/ep-img/big.png";
      await store.put(bigKey, Buffer.concat([pngBytes, Buffer.alloc(100)]));
      const tooBig = await conn.client.callTool({
        name: "episode_get_image",
        arguments: { episodeId: "ep-img", key: bigKey },
      });
      expect(tooBig.structuredContent).toMatchObject({ code: "mcp.image.tooLarge" });

      // Hedef eksik
      const noTarget = await conn.client.callTool({ name: "episode_get_image", arguments: { episodeId: "ep-img" } });
      expect(noTarget.structuredContent).toMatchObject({ code: "mcp.image.missingTarget" });
    } finally {
      await conn.close();
    }
  });

  it("exposes ys://episodes and ys://episodes/{id} resources with secret redaction", async () => {
    setRedactedSecrets(["ResourceSecret777"]);
    await repo.save(
      makeState("ep-res", {
        story: { title: "Title ResourceSecret777" } as EpisodeState["story"],
      }),
    );

    const conn = await connectTestClient(createDeps("en"));
    try {
      const list = await conn.client.listResources();
      expect(list.resources.some((r) => r.uri === "ys://episodes")).toBe(true);
      expect(list.resources.some((r) => r.uri === "ys://episodes/ep-res")).toBe(true);

      const templates = await conn.client.listResourceTemplates();
      expect(templates.resourceTemplates.map((t) => t.uriTemplate)).toContain("ys://episodes/{id}");

      const allRes = await conn.client.readResource({ uri: "ys://episodes" });
      const allJson = JSON.parse((allRes.contents[0] as { text: string }).text) as { episodes: { id: string }[]; total: number };
      expect(allJson.total).toBe(1);
      expect(allJson.episodes[0]!.id).toBe("ep-res");

      await repo.save(makeState("ep-res-notitle"));
      const list2 = await conn.client.listResources();
      expect(list2.resources.find((r) => r.uri === "ys://episodes/ep-res-notitle")?.title).toBe("Osmanlı Matbaası");

      const oneRes = await conn.client.readResource({ uri: "ys://episodes/ep-res" });
      const oneText = (oneRes.contents[0] as { text: string }).text;
      expect(oneText).not.toContain("ResourceSecret777");
      expect(JSON.parse(oneText)).toMatchObject({ summary: { id: "ep-res", title: "Title [gizli]" } });

      await expect(conn.client.readResource({ uri: "ys://episodes/missing-ep" })).rejects.toThrow();
    } finally {
      await conn.close();
    }
  });

  it("episode_run and make_shorts support wait with notifications/progress and timeout handling", async () => {
    await repo.save(
      makeState("ep-wait", {
        script: { title: "W", logline: "L", scenes: [{ id: "s1", narration: "n" }] } as unknown as EpisodeState["script"],
        stats: { voice: { startedAt: "2026-11-10T10:00:00.000Z" } },
      }),
    );

    const conn = await connectTestClient(createDeps("en", { pollIntervalMs: 15, maxWaitSec: 5 }));
    try {
      const progressEvents: { progress: number; total?: number; message?: string }[] = [];
      const runPromise = conn.client.callTool(
        { name: "episode_run", arguments: { episodeId: "ep-wait", wait: 2 } },
        undefined,
        { onprogress: (p) => progressEvents.push(p) },
      );

      // Kısa süre sonra state heartbeat/activity güncelle ve süreci tamamla
      await new Promise((r) => setTimeout(r, 25));
      await repo.update("ep-wait", (s) => {
        s.heartbeatAt = new Date().toISOString();
        s.renderPct = 42;
        s.activity = [{ at: new Date().toISOString(), level: "info", msg: "Rendering frame 42" }];
      });
      await new Promise((r) => setTimeout(r, 30));
      children.at(-1)!.emit("exit", 0, null);

      const res = await runPromise;
      expect(res.isError).toBeUndefined();
      expect(res.structuredContent).toMatchObject({ waited: true, completed: true, timedOut: false });
      expect(progressEvents.length).toBeGreaterThanOrEqual(2);
      expect(progressEvents.some((p) => p.message?.includes("Rendering frame 42"))).toBe(true);
      expect(progressEvents.at(-1)?.progress).toBe(100);

      // Timeout senaryosu: iş bitmeden wait süresi dolar
      const timeoutRes = await conn.client.callTool({
        name: "episode_run",
        arguments: { episodeId: "ep-wait", wait: 0.03 },
      });
      expect(timeoutRes.isError).toBeUndefined();
      expect(timeoutRes.structuredContent).toMatchObject({ waited: true, completed: false, timedOut: true });
      children.at(-1)!.emit("exit", 0, null);

      // progressOf (done/total) + activity.text (Msg) + hata durumu + AbortSignal iptali
      await repo.update("ep-wait", (s) => {
        delete s.renderPct;
        s.voice = { s1: { key: "v1", mimeType: "audio/mpeg", durationMs: 1000, words: [], estimatedTiming: false } };
        s.stats = { voice: { startedAt: new Date().toISOString() } };
        s.activity = [{ at: new Date().toISOString(), level: "info", msg: "fallback", text: msg("api.noVideo") }];
      });
      const progEvents2: { progress: number; message?: string }[] = [];
      const waitMsgRun = conn.client.callTool(
        { name: "episode_run", arguments: { episodeId: "ep-wait", wait: 2 } },
        undefined,
        { onprogress: (p) => progEvents2.push(p) },
      );
      await new Promise((r) => setTimeout(r, 25));
      await repo.update("ep-wait", (s) => {
        s.activity = [];
        s.lastError = { stage: "voice", message: "boom", at: new Date().toISOString() };
        delete s.stats?.voice;
      });
      children.at(-1)!.emit("exit", 1, null);
      const errWaitRes = await waitMsgRun;
      expect(errWaitRes.structuredContent).toMatchObject({ waited: true, completed: true, status: { status: "error" } });
      expect(progEvents2.some((p) => p.message === "No video")).toBe(true);
      expect(progEvents2.at(-1)?.message).toBe("Stopped with error");

      // AbortSignal ile bekleme sırasında iptal (sleep zamanlayıcısı içindeyken tetiklenir)
      const abortConn = await connectTestClient(createDeps("en", { pollIntervalMs: 300, maxWaitSec: 5 }));
      try {
        const ac = new AbortController();
        const abortRun = abortConn.client.callTool(
          { name: "episode_run", arguments: { episodeId: "ep-wait", wait: 5 } },
          undefined,
          { signal: ac.signal },
        );
        await new Promise((r) => setTimeout(r, 30));
        ac.abort();
        await expect(abortRun).rejects.toThrow();
        children.at(-1)!.emit("exit", 0, null);
      } finally {
        await abortConn.close();
      }

      // Çoklu episode wait + creation/approve/edit wait dalları (child çıkışlarını kısa timer ile tetikle)
      const allowedDir = join(rootDir, "wait-media");
      mkdirSync(allowedDir, { recursive: true });
      const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 1]);
      const pngFile = join(allowedDir, "a.png");
      writeFileSync(pngFile, pngBytes);

      const waitDeps = createDeps("en", { allowedDirs: [allowedDir], pollIntervalMs: 10, maxWaitSec: 2 });
      const origStart = waitDeps.jobs.start.bind(waitDeps.jobs);
      waitDeps.jobs.start = async (...args) => {
        const res = await origStart(...args);
        const childIdx = children.length - 1;
        setTimeout(() => children[childIdx]?.emit("exit", 0, null), 20);
        return res;
      };
      const wConn = await connectTestClient(waitDeps);
      try {
        const c1 = await wConn.client.callTool({ name: "episode_create", arguments: { topic: "Wait Create", motionMode: "vector", startRun: true, wait: 1 } });
        expect(c1.structuredContent).toMatchObject({ waited: true, completed: true });

        const cFoot = await wConn.client.callTool({ name: "episode_create_footage", arguments: { files: [pngFile], startRun: true, wait: 1 } });
        expect(cFoot.structuredContent).toMatchObject({ waited: true, completed: true });

        const cMot = await wConn.client.callTool({ name: "episode_create_motion", arguments: { topic: "Wait Mot", startRun: true, wait: 1 } });
        expect(cMot.structuredContent).toMatchObject({ waited: true, completed: true });

        const cYt = await wConn.client.callTool({
          name: "episode_create_youtube",
          arguments: { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", rightsConfirmed: true, startRun: true, wait: 1 },
        });
        expect(cYt.structuredContent).toMatchObject({ waited: true, completed: true });

        const epW = (c1.structuredContent as { episodeId: string }).episodeId;
        await repo.update(epW, (s) => {
          s.script = { title: "T", logline: "L", scenes: [{ id: "s1", narration: "n" }] } as unknown as EpisodeState["script"];
          s.done = { style: "t", story: "t", script: "t" };
          s.shots = [{ id: "sh1", sceneId: "s1", kind: "still_motion", startMs: 0, endMs: 1000, description: "d", imagePrompt: "p", motionPrompt: "m", camera: "static" }];
        });
        const appW = await wConn.client.callTool({ name: "episode_approve", arguments: { episodeId: epW, gate: "script", startRun: true, wait: 1 } });
        expect(appW.structuredContent).toMatchObject({ waited: true, completed: true });

        const replanW = await wConn.client.callTool({ name: "episode_replan", arguments: { episodeId: epW, shotIds: ["sh1"], note: "Fix", wait: 1 } });
        expect(replanW.structuredContent).toMatchObject({ waited: true, completed: true });

        const redrawW = await wConn.client.callTool({ name: "episode_redraw", arguments: { episodeId: epW, shotIds: ["sh1"], wait: 1 } });
        expect(redrawW.structuredContent).toMatchObject({ waited: true, completed: true });

        const rewriteW = await wConn.client.callTool({ name: "episode_rewrite_script", arguments: { episodeId: epW, wait: 1 } });
        expect(rewriteW.structuredContent).toMatchObject({ waited: true, completed: true });

        await repo.save(makeState("ep-yt-multi", {
          youtube: {
            video: { key: "assets/youtube/ep-yt-multi/v.mp4", durationMs: 60_000, width: 1080, height: 1920, audio: true },
            meta: { title: "YT", uploader: "U", durationSec: 60 },
            report: {
              summary: "S",
              cuts: [],
              candidates: [
                { id: "c1", title: "S1", hook: "H1", why: "W1", durationMs: 20_000, score: 9, segments: [{ fromMs: 0, toMs: 20_000, reason: "r" }] },
                { id: "c2", title: "S2", hook: "H2", why: "W2", durationMs: 20_000, score: 8, segments: [{ fromMs: 20_000, toMs: 40_000, reason: "r" }] },
              ],
            },
          } as unknown as EpisodeState["youtube"],
        }, { youtube: youtubeInput({ url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", count: 2, transcribe: true }) }));
        const multiProg: number[] = [];
        const shortsWait = await wConn.client.callTool(
          { name: "episode_make_shorts", arguments: { episodeId: "ep-yt-multi", candidates: ["c1", "c2"], startRun: true, wait: 2 } },
          undefined,
          { onprogress: (p) => multiProg.push(p.progress) },
        );
        expect(shortsWait.structuredContent).toMatchObject({ waited: true, completed: true });
        expect((shortsWait.structuredContent as { episodes: unknown[] }).episodes).toHaveLength(2);
        expect(multiProg.at(-1)).toBe(100);
      } finally {
        await wConn.close();
      }

      // Varsayılan pollIntervalMs ve maxWaitSec ile wait
      const defWaitDeps = createDeps("en");
      const origDefStart = defWaitDeps.jobs.start.bind(defWaitDeps.jobs);
      defWaitDeps.jobs.start = async (...args) => {
        const res = await origDefStart(...args);
        setTimeout(() => children.at(-1)?.emit("exit", 0, null), 10);
        return res;
      };
      const defWaitConn = await connectTestClient(defWaitDeps);
      try {
        const defRes = await defWaitConn.client.callTool({ name: "episode_run", arguments: { episodeId: "ep-wait", wait: 1 } });
        expect(defRes.structuredContent).toMatchObject({ waited: true, completed: true });

        // Bulgu 4: sendNotification reddetse bile episode_run sonucu başarıyla döner
        const notifySpy = vi.spyOn(defWaitConn.server.server, "notification").mockRejectedValue(new Error("notify failed"));
        const notifyFailRes = await defWaitConn.client.callTool(
          { name: "episode_run", arguments: { episodeId: "ep-wait", wait: 1 } },
          undefined,
          { onprogress: () => undefined },
        );
        expect(notifyFailRes.isError).toBeUndefined();
        expect(notifyFailRes.structuredContent).toMatchObject({ waited: true, completed: true, episodeId: "ep-wait" });
        notifySpy.mockRestore();
      } finally {
        await defWaitConn.close();
      }
    } finally {
      await conn.close();
    }
  });
});
