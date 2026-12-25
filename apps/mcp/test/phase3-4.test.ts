import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AGY_BACKEND, CharacterIdentityCard, paperPosterRecipe, msg, resetRuntimeEnv, setRedactedSecrets, type MessageLocale, type OpenAiProviderConfig } from "@ys/core";
import type { CostEntry, ProviderAdapter } from "@ys/media-gateway";
import {
  addGalleryItem,
  CharacterRepository,
  EpisodeRepo,
  ProjectRepo,
  saveAcpSettings,
  saveCustomStyle,
  STYLE_SAMPLES_KEY,
  type EpisodeState,
} from "@ys/pipeline/light";
import { exportModel3dGlb } from "@ys/pipeline/model3d-glb";
import { type SpawnFn } from "@ys/pipeline/service";
import { FsAssetStore, putJson } from "@ys/storage";
import { createJobRunner } from "../src/jobs.ts";
import { createMcpServer, type McpServerDeps } from "../src/server.ts";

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

function fakeProvider(over: Partial<ProviderAdapter> & { id: string }): ProviderAdapter {
  return {
    local: false,
    capabilities: ["t2i", "i2i_multiref"],
    limits: {},
    qualityPrior: 0.8,
    price: { unit: "per_output", usd: 0.02 },
    generate: async () => {
      throw new Error("no paid call in tests");
    },
    ...over,
  };
}

function validPngBytes(): Uint8Array {
  return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]);
}

async function connectTestClient(deps: McpServerDeps) {
  const server = createMcpServer(deps);
  const client = new Client({ name: "mcp-phase3-4-test", version: "1.0.0" });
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

describe("apps/mcp Phase 3 & Phase 4 tools and resources", () => {
  let rootDir: string;
  let allowedDir: string;
  let outsideDir: string;
  let store: FsAssetStore;
  let repo: EpisodeRepo;
  let projectRepo: ProjectRepo;
  let children: FakeChild[];
  let spawnMock: ReturnType<typeof vi.fn>;
  let entries: CostEntry[];
  let providers: ProviderAdapter[];

  const createDeps = (locale: MessageLocale = "en", over: Partial<McpServerDeps> = {}): McpServerDeps => {
    const jobs = createJobRunner({
      rootDir,
      store,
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
      allowedDirs: [allowedDir],
      maxBudgetUsd: 10,
      pollIntervalMs: 10,
      maxWaitSec: 2,
      ...over,
    };
  };

  beforeEach(() => {
    rootDir = mkdtempSync(join(tmpdir(), "ys-mcp-p34-"));
    allowedDir = join(rootDir, "allowed");
    outsideDir = join(rootDir, "outside");
    mkdirSync(join(rootDir, ".data", "episodes"), { recursive: true });
    mkdirSync(allowedDir, { recursive: true });
    mkdirSync(outsideDir, { recursive: true });
    store = new FsAssetStore(join(rootDir, ".data", "assets"));
    repo = new EpisodeRepo(store);
    projectRepo = new ProjectRepo(store);
    children = [];
    spawnMock = vi.fn((command: string, args: string[], options: Record<string, unknown>) => {
      const child = new FakeChild(command, args, options);
      children.push(child);
      return child;
    });
    entries = [];
    providers = [fakeProvider({ id: "fake:t2i", capabilities: ["t2i", "i2i_multiref"] })];
    setRedactedSecrets([]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetRuntimeEnv();
    setRedactedSecrets([]);
    rmSync(rootDir, { recursive: true, force: true });
  });

  it("exposes all Phase 1–4 tools and Phase 3 resources with secret redaction", async () => {
    setRedactedSecrets(["SUPER_SECRET_KEY_123"]);
    const charId = "abcdef12".padEnd(32, "0");
    const charKey = `library/vector/character/${charId}.svg`;
    await store.put(
      charKey,
      new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><circle cx="20" cy="20" r="10" fill="#1d2b53"/></svg>'),
    );
    await putJson(store, `${charKey}.json`, {
      check: { kind: "character", name: "Ada", recognizable: 9, passed: true, defects: [], attempts: 1, sources: [], refs: [] },
      identity: {
        name: "Ada",
        description: "Secret note SUPER_SECRET_KEY_123",
        role: "presenter",
        bank: true,
        pack: "flat-explainer",
        artStyle: "flat",
        lineStyle: "outline",
        episodes: [],
        mascotOf: [],
      },
    });

    const project = await projectRepo.create("Resource Project");
    const work = await projectRepo.createWork(project.id, "photo", { prompt: "Photo with SUPER_SECRET_KEY_123", budgetUsd: 2 });
    await addGalleryItem(store, validPngBytes(), {
      media: "image",
      mimeType: "image/png",
      source: { kind: "photo", projectId: project.id, workId: work.id, stage: "generate" },
      title: "Img SUPER_SECRET_KEY_123",
      characterIds: [],
      tags: [],
    });

    const conn = await connectTestClient(createDeps("en"));
    try {
      const tools = await conn.client.listTools();
      expect(tools.tools.map((t) => t.name)).toEqual(
        expect.arrayContaining([
          "bank_list",
          "bank_show",
          "bank_add",
          "gallery_list",
          "gallery_get_image",
          "work_list",
          "work_show",
          "work_create",
          "work_run",
          "work_approve",
          "work_cancel",
          "work_outputs",
          "styles_list",
          "settings_models_get",
          "settings_models_set",
          "settings_providers_get",
        ]),
      );

      const listedRes = await conn.client.listResources();
      expect(listedRes.resources.map((r) => r.uri)).toEqual(
        expect.arrayContaining(["ys://episodes", "ys://bank", "ys://gallery"]),
      );

      const templates = await conn.client.listResourceTemplates();
      expect(templates.resourceTemplates.map((t) => t.uriTemplate)).toEqual(
        expect.arrayContaining(["ys://episodes/{id}", "ys://works/{id}"]),
      );

      const bankRes = await conn.client.readResource({ uri: "ys://bank" });
      const bankText = (bankRes.contents[0] as { text: string }).text;
      expect(bankText).not.toContain("SUPER_SECRET_KEY_123");
      expect(JSON.parse(bankText).total).toBe(1);

      const galRes = await conn.client.readResource({ uri: "ys://gallery" });
      const galText = (galRes.contents[0] as { text: string }).text;
      expect(galText).not.toContain("SUPER_SECRET_KEY_123");
      expect(JSON.parse(galText).total).toBe(1);

      const workRes = await conn.client.readResource({ uri: `ys://works/${work.id}` });
      const workText = (workRes.contents[0] as { text: string }).text;
      expect(workText).not.toContain("SUPER_SECRET_KEY_123");
      expect(JSON.parse(workText).work.id).toBe(work.id);

      await expect(conn.client.readResource({ uri: "ys://works/missing-work" })).rejects.toThrow(/Work not found/);
    } finally {
      await conn.close();
    }
  });

  it("runs bank_list, bank_show (with optional image), bank_add (allowed dirs), gallery_list, and gallery_get_image", async () => {
    const charId = "12345678".padEnd(32, "0");
    const charKey = `library/vector/character/${charId}.svg`;
    await store.put(
      charKey,
      new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48"><rect width="40" height="40" fill="#2e86ab"/></svg>'),
    );
    await putJson(store, `${charKey}.json`, {
      check: { kind: "character", name: "Mina", recognizable: 9, passed: true, defects: [], attempts: 1, sources: [], refs: [] },
      identity: { name: "Mina", description: "Host", role: "presenter", bank: true, pack: "flat-explainer", artStyle: "flat", lineStyle: "outline", episodes: [], mascotOf: ["Tech"] },
    });

    const project = await projectRepo.create("Media Gallery");
    const work = await projectRepo.createWork(project.id, "photo", { prompt: "Cafe", budgetUsd: 1 });
    const imgItem = await addGalleryItem(store, validPngBytes(), {
      media: "image",
      mimeType: "image/png",
      source: { kind: "photo", projectId: project.id, workId: work.id, stage: "generate" },
      title: "Cafe shot",
      characterIds: [],
      tags: [],
    });

    const refPath = join(allowedDir, "mina-ref.png");
    const outsidePath = join(outsideDir, "outside.png");
    writeFileSync(refPath, validPngBytes());
    writeFileSync(outsidePath, validPngBytes());

    const conn = await connectTestClient(createDeps("en"));
    try {
      const bankList = await conn.client.callTool({ name: "bank_list", arguments: { series: "tech", bankOnly: true } });
      expect((bankList.structuredContent as { total: number }).total).toBe(1);

      const bankShow = await conn.client.callTool({ name: "bank_show", arguments: { id: "12345678", includeImage: true } });
      expect(bankShow.isError).not.toBe(true);
      expect(bankShow.content).toHaveLength(2);
      expect((bankShow.content as unknown[])[1]).toMatchObject({ type: "image", mimeType: "image/png" });

      const bankShowErr = await conn.client.callTool({ name: "bank_show", arguments: { id: "nope" } });
      expect(bankShowErr.isError).toBe(true);
      expect(bankShowErr.structuredContent).toMatchObject({ code: "err.bank.notFound" });

      const bankAddBadPath = await conn.client.callTool({
        name: "bank_add",
        arguments: { name: "Ali", description: "Engineer", pack: "flat-explainer", referenceImages: [outsidePath] },
      });
      expect(bankAddBadPath.isError).toBe(true);
      expect(bankAddBadPath.structuredContent).toMatchObject({ code: "mcp.files.outsideAllowedDirs" });

      const bankAddOk = await conn.client.callTool({
        name: "bank_add",
        arguments: { name: "Ali", description: "Engineer", pack: "flat-explainer", referenceImages: [refPath] },
      });
      expect(bankAddOk.isError).not.toBe(true);
      expect((bankAddOk.structuredContent as { ok: boolean; referenceUploads: unknown[] }).referenceUploads).toHaveLength(1);
      expect(children.at(-1)?.args).toEqual(expect.arrayContaining(["bank", "add", "--reference-images"]));
      children.at(-1)?.emit("exit", 0, null);

      const galList = await conn.client.callTool({ name: "gallery_list", arguments: { kind: "photo", projectId: project.id } });
      expect((galList.structuredContent as { total: number }).total).toBe(1);

      const galImg = await conn.client.callTool({ name: "gallery_get_image", arguments: { itemId: imgItem.id } });
      expect(galImg.isError).not.toBe(true);
      expect((galImg.content as unknown[])[0]).toMatchObject({ type: "image", mimeType: "image/png" });
      expect(galImg.structuredContent).toMatchObject({ itemId: imgItem.id, key: imgItem.key });

      const galImgErr = await conn.client.callTool({ name: "gallery_get_image", arguments: { key: `gallery/blobs/${"e".repeat(64)}.png` } });
      expect(galImgErr.isError).toBe(true);
      expect(galImgErr.structuredContent).toMatchObject({ code: "mcp.gallery.badKey" });
    } finally {
      await conn.close();
    }
  });

  it("creates, lists, shows, changes and deletes a series, and opens a dialogue episode from it", async () => {
    providers = [fakeProvider({ id: "fake:tts", capabilities: ["tts"] })];
    const charId = "5e".repeat(16);
    const charKey = `library/vector/character/${charId}.svg`;
    await store.put(charKey, new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 800"><rect width="40" height="40" fill="#2e86ab"/></svg>'));
    await putJson(store, `${charKey}.json`, {
      check: { kind: "character", name: "Walt", recognizable: 9, passed: true, defects: [], attempts: 1, sources: [], refs: [] },
      identity: { name: "Walt", description: "Anchor", bank: true, pack: "office-comedy", artStyle: "flat", lineStyle: "outline", episodes: [], mascotOf: [], voices: { tr: { providerId: "fake:tts", voiceId: "walt" } } },
    });

    const conn = await connectTestClient(createDeps("en"));
    try {
      const call = async (name: string, args: Record<string, unknown>) => {
        const out = await conn.client.callTool({ name, arguments: args });
        return { out, data: out.structuredContent as Record<string, any> };
      };
      const made = (await call("series_save", { name: "Evening Desk", cast: [{ characterId: charId }], setting: "a small studio" })).data.series;
      expect(made).toMatchObject({ name: "Evening Desk", version: 1, cast: [{ characterId: charId, name: "Walt", active: true }] });

      const changed = (await call("series_save", { id: made.id, version: 1, name: "Night Desk" })).data.series;
      expect(changed).toMatchObject({ name: "Night Desk", version: 2, aliases: ["Evening Desk"] });
      expect((await call("series_save", { id: made.id, version: 1, lang: "en" })).data).toMatchObject({ code: "err.series.changed" });

      expect((await call("series_list", {})).data).toMatchObject({ total: 1, series: [{ id: made.id }] });

      const episode = await call("episode_create", { topic: "First night", seriesId: made.id, dialogue: { scenes: [{ lines: [{ speaker: "Walt", text: "Merhaba." }] }] }, manual: true, budgetUsd: 5 });
      expect(episode.data).not.toHaveProperty("code");
      const shown = (await call("series_show", { series: "Night Desk" })).data;
      expect(shown.series.id).toBe(made.id);
      expect(shown.episodes).toMatchObject([{ topic: "First night" }]);

      expect((await call("series_delete", { id: made.id, version: 2 })).data).toEqual({ ok: true, deleted: "Night Desk" });
      expect((await call("series_show", { series: made.id })).data).toMatchObject({ code: "err.series.missing" });
      expect(await repo.list()).toHaveLength(1);
    } finally {
      await conn.close();
    }
  });

  it("creates, lists, shows, runs (with wait/progress), approves, cancels, and exports works across all 4 kinds", async () => {
    const project = await projectRepo.create("All Works");
    const deps = createDeps("en", { maxBudgetUsd: 5 });
    const origStart = deps.jobs.start.bind(deps.jobs);
    let autoExit = false;
    deps.jobs.start = async (...args) => {
      const res = await origStart(...args);
      const childIdx = children.length - 1;
      if (autoExit) setTimeout(() => children[childIdx]?.emit("exit", 0, null), 20);
      return res;
    };

    const conn = await connectTestClient(deps);
    try {
      // 1. Photo work: budget required & capped by YS_MCP_MAX_BUDGET_USD
      const photoOverCap = await conn.client.callTool({
        name: "work_create",
        arguments: { kind: "photo", projectId: project.id, prompt: "Mountain", budgetUsd: 8 },
      });
      expect(photoOverCap.isError).toBe(true);
      expect(photoOverCap.structuredContent).toMatchObject({ code: "api.budget.exceedsMax" });

      const photoCreated = await conn.client.callTool({
        name: "work_create",
        arguments: { kind: "photo", projectId: project.id, prompt: "Mountain", budgetUsd: 2 },
      });
      expect(photoCreated.isError).not.toBe(true);
      expect((photoCreated.structuredContent as { job: null }).job).toBeNull();

      // `maxCostUsd` fotoğraf ve karakterde de sınır sayılır; açık `budgetUsd` onu ezer.
      for (const limit of [{ maxCostUsd: 2 }, { input: { maxCostUsd: 2 } }, { maxCostUsd: 9, budgetUsd: 2 }]) {
        const aliased = await conn.client.callTool({ name: "work_create", arguments: { kind: "photo", projectId: project.id, prompt: "Lake", ...limit } });
        expect(aliased.isError).not.toBe(true);
        expect((aliased.structuredContent as { work: { input: Record<string, unknown> } }).work.input.budgetUsd).toBe(2);
      }
      const aliasedOverCap = await conn.client.callTool({ name: "work_create", arguments: { kind: "character", projectId: project.id, characterId: "any", maxCostUsd: 8 } });
      expect(aliasedOverCap.structuredContent).toMatchObject({ code: "api.budget.exceedsMax" });

      const own = await saveCustomStyle(store, paperPosterRecipe());
      const customPhoto = await conn.client.callTool({ name: "work_create", arguments: { kind: "photo", projectId: project.id, prompt: "Sea", budgetUsd: 1, customStyleId: own.id } });
      expect(customPhoto.isError).not.toBe(true);
      const customId = (customPhoto.structuredContent as { workId: string }).workId;
      expect((await projectRepo.getWork(project.id, customId))?.input.customStyleId).toBe(own.id);

      // 2. Character work with inline newCharacter creation
      const charCreated = await conn.client.callTool({
        name: "work_create",
        arguments: {
          kind: "character",
          projectId: project.id,
          budgetUsd: 2,
          newCharacter: { name: "Leo", description: "Red scarf" },
        },
      });
      expect(charCreated.isError).not.toBe(true);
      const charWorkId = (charCreated.structuredContent as { workId: string }).workId;

      // Çizim (banka) karakteri: onaysız karakter işi açılmaz, photoLook ile çizim stiliyle açılır, look eski işi onaylar.
      const drawnKey = `library/vector/character/${"d2".padEnd(32, "0")}.svg`;
      await store.put(drawnKey, new TextEncoder().encode("<svg viewBox='0 0 10 10'/>"));
      await putJson(store, `${drawnKey}.json`, {
        check: { kind: "character", name: "Evliya", recognizable: 9, passed: true, defects: [], attempts: 1, sources: [], refs: [] },
        identity: { name: "Evliya", description: "Turban", bank: true, pack: "flat-explainer", artStyle: "flat", lineStyle: "outline", episodes: [], mascotOf: [] },
      });
      const drawn = (await new CharacterRepository(store).list()).find((c) => c.name === "Evliya")!;
      const unconfirmed = await conn.client.callTool({ name: "work_create", arguments: { kind: "character", projectId: project.id, characterId: drawn.id, budgetUsd: 1 } });
      expect(unconfirmed.structuredContent).toMatchObject({ code: "err.character.photoLookUnconfirmed" });
      const confirmed = await conn.client.callTool({ name: "work_create", arguments: { kind: "character", projectId: project.id, characterId: drawn.id, budgetUsd: 1, photoLook: "drawing", input: { slots: [] } } });
      expect(confirmed.isError, JSON.stringify(confirmed.structuredContent)).not.toBe(true);
      const drawnWorkId = (confirmed.structuredContent as { workId: string }).workId;
      expect((await projectRepo.getWork(project.id, drawnWorkId))!.input).toMatchObject({ photoLook: "drawing", stylePackId: "flat-explainer" });
      const look = await conn.client.callTool({ name: "work_approve", arguments: { workId: drawnWorkId, action: "confirm-photo-look", look: "realistic" } });
      expect(look.isError, JSON.stringify(look.structuredContent)).not.toBe(true);
      expect((await projectRepo.getWork(project.id, drawnWorkId))!.input.photoLook).toBe("realistic");

      // 3. Model3d work: create -> approve gate -> rebuild -> wait
      const modelCreated = await conn.client.callTool({
        name: "work_create",
        arguments: { kind: "model3d", projectId: project.id, prompt: "Wooden crate", stylePackId: "flat-explainer" },
      });
      expect(modelCreated.isError).not.toBe(true);
      const modelWorkId = (modelCreated.structuredContent as { workId: string }).workId;

      const ownStyled = await conn.client.callTool({
        name: "work_create",
        arguments: { kind: "model3d", projectId: project.id, prompt: "Own crate", customStyleId: "a".repeat(32) },
      });
      const ownWorkId = (ownStyled.structuredContent as { workId: string }).workId;
      expect((await projectRepo.getWork(project.id, ownWorkId))!.input.customStyleId).toBe("a".repeat(32));

      const glb = await exportModel3dGlb({
        title: "Crate",
        summary: "Crate",
        parts: [{ name: "box1", kind: "box", position: { x: 0, y: 0.5, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, color: "#8b5a2b", roughness: 0.7, metalness: 0.1 }],
      });
      const glbItem = await addGalleryItem(store, glb, {
        media: "model3d",
        mimeType: "model/gltf-binary",
        source: { kind: "model3d", projectId: project.id, workId: modelWorkId, stage: "build" },
        characterIds: [],
        tags: ["model3d"],
      });
      const modelState = (await projectRepo.getWork(project.id, modelWorkId))!;
      modelState.input.model3dOutput = { fileKey: glbItem.key, mimeType: "model/gltf-binary", bytes: glb.byteLength, partsCount: 1, groups: [], galleryItemId: glbItem.id };
      modelState.done = { plan: "t", build: "t" };
      modelState.waitingFor = "preview";
      await projectRepo.saveWork(modelState);

      const missingApproveArg = await conn.client.callTool({ name: "work_approve", arguments: { workId: modelWorkId } });
      expect(missingApproveArg.isError).toBe(true);
      expect(missingApproveArg.structuredContent).toMatchObject({ code: "mcp.work.approveMissing" });

      // Görülen modelden başkasının onayı reddedilir.
      const stale = await conn.client.callTool({ name: "work_approve", arguments: { workId: modelWorkId, gate: "preview", fileKey: "gallery/blobs/eski.glb" } });
      expect(stale.structuredContent).toMatchObject({ code: "err.model3d.changed" });

      const modelApproved = await conn.client.callTool({
        name: "work_approve",
        arguments: { workId: modelWorkId, gate: "preview", fileKey: glbItem.key },
      });
      expect(modelApproved.isError).not.toBe(true);

      autoExit = true;
      const modelRebuilt = await conn.client.callTool({
        name: "work_approve",
        arguments: { workId: modelWorkId, action: "rebuild", wait: 1 },
      });
      expect(modelRebuilt.structuredContent).toMatchObject({ waited: true, completed: true });
      autoExit = false;

      // 4. Game-asset work: maxCostUsd conversion, waiting review gate, atlas export to allowedDirs only
      const badGameCap = await conn.client.callTool({
        name: "work_create",
        arguments: { kind: "game-asset", assetType: "icon", names: ["Sword"], styleDescription: "pixel", maxCostUsd: 0 },
      });
      expect(badGameCap.isError).toBe(true);
      expect(badGameCap.structuredContent).toMatchObject({ code: "err.gameAsset.capRequired" });

      const gameCreated = await conn.client.callTool({
        name: "work_create",
        arguments: { kind: "game-asset", assetType: "icon", names: ["Sword"], styleDescription: "pixel", maxCostUsd: 2 },
      });
      expect(gameCreated.isError).not.toBe(true);
      const gameProjId = (gameCreated.structuredContent as { projectId: string }).projectId;
      const gameWorkId = (gameCreated.structuredContent as { workId: string }).workId;

      const gameStored = (await projectRepo.getWork(gameProjId, gameWorkId))!;
      gameStored.waitingFor = "review";
      await projectRepo.saveWork(gameStored);

      const gameApproved = await conn.client.callTool({
        name: "work_approve",
        arguments: { workId: gameWorkId, gate: "review" },
      });
      expect(gameApproved.isError).not.toBe(true);

      // Seçmeli onay: yalnız `indices` işe geçer.
      const picking = (await projectRepo.getWork(gameProjId, gameWorkId))!;
      delete picking.approved.review;
      picking.waitingFor = "review";
      picking.items = [0, 1].map((index) => ({ index, idempotencyKey: `k${index}`, status: "done" as const, paidImageCostMicroUsd: 0, transparencyKey: "gallery/blobs/x.png" }));
      await projectRepo.saveWork(picking);
      const pickedItems = await conn.client.callTool({ name: "work_approve", arguments: { workId: gameWorkId, action: "approve-items", indices: [1] } });
      expect(pickedItems.isError, JSON.stringify(pickedItems.structuredContent)).not.toBe(true);
      expect((await projectRepo.getWork(gameProjId, gameWorkId))!.items!.map((item) => item.excluded ?? false)).toEqual([true, false]);

      // F6: karakter işinin adım eylemleri work_approve ile.
      const characters = new CharacterRepository(store);
      const mina = await characters.create({ name: "Mina", description: "Blue jacket" });
      const charWork = await projectRepo.createWork(project.id, "character", { characterId: mina.id, slots: [] });
      const candidate = await addGalleryItem(store, validPngBytes(), { media: "image", mimeType: "image/png", source: { kind: "character", projectId: project.id, workId: charWork.id, stage: "generate" }, characterIds: [mina.id], tags: ["identity:main"] });
      const cardNow = new Date().toISOString();
      await characters.saveIdentityCard(mina.id, CharacterIdentityCard.parse({ id: "mina-card", characterId: mina.id, views: {}, expressions: [], poses: [], status: "draft", createdAt: cardNow, updatedAt: cardNow }));
      charWork.input = { ...charWork.input, mainCandidates: [candidate.id], mainTarget: 1 };
      charWork.waitingFor = "main";
      await projectRepo.saveWork(charWork);
      const badCandidate = await conn.client.callTool({ name: "work_approve", arguments: { workId: charWork.id, action: "select-main", itemId: "nope" } });
      expect(badCandidate.structuredContent).toMatchObject({ code: "err.character.notCandidate" });
      const unknownGate = await conn.client.callTool({ name: "work_approve", arguments: { workId: charWork.id, gate: "main" } });
      expect(unknownGate.structuredContent).toMatchObject({ code: "err.work.unsupportedActionKind" });
      const addSlot = await conn.client.callTool({ name: "work_approve", arguments: { workId: charWork.id, action: "add-slot", label: "on horseback" } });
      expect(addSlot.structuredContent).toMatchObject({ ok: true, slotId: "custom-1" });
      autoExit = true;
      const pick = await conn.client.callTool({ name: "work_approve", arguments: { workId: charWork.id, action: "select-main", itemId: candidate.id, wait: 1 } });
      expect(pick.isError).not.toBe(true);
      expect((await characters.getIdentityCard(mina.id))!.views.front).toBe(candidate.id);
      const stored = (await projectRepo.getWork(project.id, charWork.id))!;
      stored.waitingFor = "cost";
      await projectRepo.saveWork(stored);
      const notNow = await conn.client.callTool({ name: "work_approve", arguments: { workId: charWork.id, gate: "review" } });
      expect(notNow.structuredContent).toMatchObject({ code: "err.character.notApprovable" });
      stored.waitingFor = "review";
      await projectRepo.saveWork(stored);
      const charApproved = await conn.client.callTool({ name: "work_approve", arguments: { workId: charWork.id, approve: "review", wait: 1 } });
      expect(charApproved.isError, JSON.stringify(charApproved.structuredContent)).not.toBe(true);
      expect((await characters.getIdentityCard(mina.id))!.approvedAt).toBeTruthy();
      const redrawCharMain = await conn.client.callTool({ name: "work_approve", arguments: { workId: charWork.id, action: "redraw-main", wait: 1 } });
      expect(redrawCharMain.structuredContent).toMatchObject({ waited: true });
      autoExit = false;

      const atlasId = "atlas-mcp";
      const manifestKey = `projects/${gameProjId}/works/${gameWorkId}/atlas/${atlasId}/manifest.json`;
      const sheetKey = `projects/${gameProjId}/works/${gameWorkId}/atlas/${atlasId}/sheet.png`;
      const previewKey = `projects/${gameProjId}/works/${gameWorkId}/atlas/${atlasId}/preview.png`;
      await store.put(manifestKey, new TextEncoder().encode('{"atlas":1}'));
      await store.put(sheetKey, validPngBytes());
      await store.put(previewKey, validPngBytes());

      const gameAfter = (await projectRepo.getWork(gameProjId, gameWorkId))!;
      gameAfter.done.atlas = "2026-12-06T00:00:00.000Z";
      gameAfter.input = { ...gameAfter.input, atlasId, atlasManifestKey: manifestKey, atlasSheetKey: sheetKey, atlasPreviewKey: previewKey };
      await projectRepo.saveWork(gameAfter);

      const badExport = await conn.client.callTool({
        name: "work_outputs",
        arguments: { workId: gameWorkId, exportDir: outsideDir },
      });
      expect(badExport.isError).toBe(true);
      expect(badExport.structuredContent).toMatchObject({ code: "mcp.files.outsideAllowedDirs" });

      const exportTarget = join(allowedDir, "exported-atlas");
      const okExport = await conn.client.callTool({
        name: "work_outputs",
        arguments: { workId: gameWorkId, exportDir: exportTarget },
      });
      expect(okExport.isError).not.toBe(true);
      expect(readFileSync(join(exportTarget, "manifest.json"), "utf8")).toBe('{"atlas":1}');

      // Bulgu 5: aynı klasöre overwrite: true olmadan ikinci dışa aktarım reddedilir; overwrite: true ile güncellenir
      const noOverwrite = await conn.client.callTool({
        name: "work_outputs",
        arguments: { workId: gameWorkId, exportDir: exportTarget },
      });
      expect(noOverwrite.isError).toBe(true);
      expect(noOverwrite.structuredContent).toMatchObject({ code: "mcp.files.exists" });

      const withOverwrite = await conn.client.callTool({
        name: "work_outputs",
        arguments: { workId: gameWorkId, exportDir: exportTarget, overwrite: true },
      });
      expect(withOverwrite.isError).not.toBe(true);

      // work_list & work_show
      const listRes = await conn.client.callTool({ name: "work_list", arguments: { kind: "all" } });
      expect((listRes.structuredContent as { total: number }).total).toBeGreaterThanOrEqual(4);

      const showRes = await conn.client.callTool({ name: "work_show", arguments: { workId: modelWorkId, projectId: project.id } });
      expect(showRes.structuredContent).toMatchObject({ work: { id: modelWorkId } });

      // work_run with progress notification, error activity & timeout, plus work_cancel
      const progEvents: number[] = [];
      const runTimeout = await conn.client.callTool(
        { name: "work_run", arguments: { workId: charWorkId, wait: 0.04 } },
        undefined,
        { onprogress: (p) => progEvents.push(p.progress) },
      );
      expect(runTimeout.structuredContent).toMatchObject({ waited: true, completed: false, timedOut: true });
      expect(progEvents.length).toBeGreaterThan(0);

      const cancelled = await conn.client.callTool({ name: "work_cancel", arguments: { workId: charWorkId } });
      expect(cancelled.structuredContent).toMatchObject({ ok: true, cancelled: true });
      children.at(-1)?.emit("exit", 0, null);

      // work_run completion on exit + startRun=true in work_create
      autoExit = true;
      const runDone = await conn.client.callTool({ name: "work_run", arguments: { workId: charWorkId, wait: 1 } });
      expect(runDone.structuredContent).toMatchObject({ waited: true, completed: true });

      const createAndRun = await conn.client.callTool({
        name: "work_create",
        arguments: { kind: "photo", projectId: project.id, prompt: "Forest", budgetUsd: 1, startRun: true, wait: 1 },
      });
      expect(createAndRun.structuredContent).toMatchObject({ waited: true, completed: true });

      // Error state and localized text in waitForWorkRun
      const errWork = await projectRepo.getWork(project.id, charWorkId);
      errWork!.lastError = { stage: "generate", message: "Hata", text: msg("err.photo.noOutput"), at: "2026-12-06T00:00:00.000Z" };
      errWork!.activity = [{ at: "2026-12-06T00:00:00.000Z", stage: "generate", level: "error", msg: "boom" }];
      await projectRepo.saveWork(errWork!);
      autoExit = true;
      const notifySpy = vi.spyOn(conn.server.server, "notification").mockRejectedValueOnce(new Error("notify drop"));
      const runAfterErr = await conn.client.callTool(
        { name: "work_run", arguments: { workId: charWorkId, wait: 1 } },
        undefined,
        { onprogress: () => undefined },
      );
      expect(runAfterErr.structuredContent).toMatchObject({
        waited: true,
        completed: true,
        lastError: { stage: "generate" },
      });
      notifySpy.mockRestore();
    } finally {
      await conn.close();
    }
  });

  it("exposes styles_list and Phase 4 settings_models_get/set and settings_providers_get without exposing secrets", async () => {
    await putJson(store, STYLE_SAMPLES_KEY, {
      "flat-explainer": { character: "library/vector/character/c1.svg", background: "library/vector/background/b1.svg", source: "library", at: "2026-12-06T00:00:00.000Z" },
    });
    await saveAcpSettings(store, { backends: [{ ...AGY_BACKEND, models: [{ id: "m1", name: "M1" }] }] });

    const openaiCfg: OpenAiProviderConfig[] = [
      {
        id: "openai-test",
        label: "Test OpenAI",
        baseUrl: "http://127.0.0.1:11434/v1",
        enabled: true,
        capabilities: { chat: true },
        models: { chat: ["llama3"] },
        billing: { kind: "free" },
        qualityPrior: 0.8,
      },
    ];

    const deps = createDeps("tr", {
      baseEnv: {
        YS_OPENAI_PROVIDERS: JSON.stringify(openaiCfg),
        OPENAI_COMPAT_KEY__OPENAI_TEST: "sk-live-secret-do-not-expose",
      },
    });
    const conn = await connectTestClient(deps);
    try {
      const own = await saveCustomStyle(store, paperPosterRecipe());
      const custom = await conn.client.callTool({ name: "styles_list", arguments: { includeCustom: true } });
      expect(custom.structuredContent).toMatchObject({ customStyles: [{ id: own.id, name: own.recipe.name }] });
      const stylesAll = await conn.client.callTool({ name: "styles_list", arguments: {} });
      expect((stylesAll.structuredContent as { total: number }).total).toBeGreaterThan(20);

      const stylesSampled = await conn.client.callTool({ name: "styles_list", arguments: { hasSamples: true } });
      expect((stylesSampled.structuredContent as { total: number; styles: { id: string }[] }).styles.map((s) => s.id)).toEqual(["flat-explainer"]);

      const styles3d = await conn.client.callTool({ name: "styles_list", arguments: { figureOnly: true } });
      expect((styles3d.structuredContent as { total: number }).total).toBeGreaterThan(0);

      const setModels = await conn.client.callTool({
        name: "settings_models_set",
        arguments: { models: { screenwriter: "claude-haiku-5-5", "unknown-role": "claude-haiku-5-5" } },
      });
      expect(setModels.structuredContent).toMatchObject({
        ok: true,
        models: { screenwriter: "claude-haiku-5-5" },
        ignoredKeys: ["unknown-role"],
      });

      const mergedModels = await conn.client.callTool({
        name: "settings_models_set",
        arguments: { models: { director: "acp:agy:m1" }, merge: true },
      });
      expect(mergedModels.structuredContent).toMatchObject({
        models: { screenwriter: "claude-haiku-5-5", director: "acp:agy:m1" },
      });

      const getModels = await conn.client.callTool({ name: "settings_models_get", arguments: {} });
      expect(getModels.structuredContent).toMatchObject({
        models: { screenwriter: "claude-haiku-5-5", director: "acp:agy:m1" },
        effectiveDefaults: { screenwriter: "claude-haiku-5-5" },
      });

      const providersRes = await conn.client.callTool({ name: "settings_providers_get", arguments: {} });
      const rawJson = JSON.stringify(providersRes.structuredContent);
      expect(rawJson).not.toContain("sk-live-secret-do-not-expose");
      const acpList = (providersRes.structuredContent as { acpBackends: Record<string, unknown>[] }).acpBackends;
      expect(Object.keys(acpList[0]!).sort()).toEqual(["allowed", "custom", "efforts", "id", "images", "label", "models"]);
      expect("command" in acpList[0]!).toBe(false);
      expect("args" in acpList[0]!).toBe(false);
      expect(providersRes.structuredContent).toMatchObject({
        openaiProviders: [{ id: "openai-test", hasKey: true }],
        acpBackends: [{ id: "agy", allowed: true }],
        readOnly: { secretsEditable: false, acpWritable: false },
      });
    } finally {
      await conn.close();
    }
  });

  it("validates work_create (incl. YS_MCP_MAX_BUDGET_USD) before creating newCharacter or General project", async () => {
    const conn = await connectTestClient(createDeps("en", { maxBudgetUsd: 5 }));
    try {
      const over = await conn.client.callTool({
        name: "work_create",
        arguments: {
          kind: "character",
          budgetUsd: 50,
          newCharacter: { name: "Should Not Exist", description: "Skipped due to budget" },
        },
      });
      expect(over.isError).toBe(true);
      expect(over.structuredContent).toMatchObject({ code: "api.budget.exceedsMax" });

      expect(await projectRepo.list()).toHaveLength(0);
      expect(await new CharacterRepository(store).list()).toHaveLength(0);
    } finally {
      await conn.close();
    }
  });

  it("covers remaining Phase 3 tool branches (defaults, resource title fallbacks, lock catch, done status, approve variants)", async () => {
    const project = await projectRepo.create("Edge Branch Project");
    // Prompt olmadan yalnızca title ve ne title ne prompt içeren work kaynak listesi
    await projectRepo.createWork(project.id, "model3d", { title: "Titled 3D" });
    const bareWork = await projectRepo.createWork(project.id, "photo", { budgetUsd: 1 });
    // Done fotoğraf işi + yalnızca error mesajlı iş (waitForWorkRun içinde done ve running/no-stage yolları için)
    const doneWork = await projectRepo.createWork(project.id, "photo", { prompt: "Done Shot", budgetUsd: 1 });
    doneWork.done = { brief: "t", prompt: "t", generate: "t", review: "t" };
    await projectRepo.saveWork(doneWork);
    const errPlainWork = await projectRepo.createWork(project.id, "photo", { prompt: "Plain Err Shot", budgetUsd: 1 });
    errPlainWork.lastError = { stage: "check", message: "raw plain message", at: "2026-12-06T00:00:00.000Z" };
    await projectRepo.saveWork(errPlainWork);

    const charId = "87654321".padEnd(32, "0");
    const charKey = `library/vector/character/${charId}.svg`;
    await store.put(charKey, new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"></svg>'));
    await putJson(store, `${charKey}.json`, {
      check: { kind: "character", name: "Ece", recognizable: 9, passed: true, defects: [], attempts: 1, sources: [], refs: [] },
      identity: { name: "Ece", description: "Guide", bank: true, pack: "flat-explainer", artStyle: "flat", lineStyle: "outline", episodes: [], mascotOf: [] },
    });
    const imgItem = await addGalleryItem(store, validPngBytes(), {
      media: "image",
      mimeType: "image/png",
      source: { kind: "photo", projectId: project.id, workId: bareWork.id, stage: "generate" },
      characterIds: [],
      tags: [],
    });

    const deps = createDeps("en", { pollIntervalMs: undefined, maxWaitSec: undefined, maxImageBytes: undefined });
    const origStart = deps.jobs.start.bind(deps.jobs);
    deps.jobs.start = async (...args) => {
      const res = await origStart(...args);
      const childIdx = children.length - 1;
      setTimeout(() => children[childIdx]?.emit("exit", 0, null), 10);
      return res;
    };

    const conn = await connectTestClient(deps);
    try {
      // Resource list fallback titles + bank_show without includeImage + gallery_get_image without maxImageBytes
      const templates = await conn.client.listResources();
      expect(templates.resources.some((r) => r.uri === `ys://works/${bareWork.id}`)).toBe(true);

      const bankNoImg = await conn.client.callTool({ name: "bank_show", arguments: { id: charId } });
      expect(bankNoImg.content).toHaveLength(1);

      const galDefaultCap = await conn.client.callTool({ name: "gallery_get_image", arguments: { itemId: imgItem.id } });
      expect(galDefaultCap.isError).not.toBe(true);

      // work_create: missing projectId, nested input override + existing maxCostMicroUsd, startRun without wait
      const missingProj = await conn.client.callTool({
        name: "work_create",
        arguments: { kind: "photo", projectId: "missing-proj", prompt: "Sea", budgetUsd: 1 },
      });
      expect(missingProj.isError).toBe(true);
      expect(missingProj.structuredContent).toMatchObject({ code: "err.work.projectMissing" });

      const gameMicro = await conn.client.callTool({
        name: "work_create",
        arguments: {
          kind: "game-asset",
          projectId: project.id,
          input: { projectId: project.id, assetType: "icon", names: ["Shield"], styleDescription: "pixel", maxCostMicroUsd: 1_500_000 },
        },
      });
      expect(gameMicro.isError).not.toBe(true);
      const gmWorkId = (gameMicro.structuredContent as { workId: string }).workId;

      // game-asset waiting review -> work_run returns job: null (no wait) + approve using `approve: "review"` + work_cancel idle
      const gmStored = (await projectRepo.getWork(project.id, gmWorkId))!;
      gmStored.waitingFor = "review";
      await projectRepo.saveWork(gmStored);

      const runWaiting = await conn.client.callTool({ name: "work_run", arguments: { workId: gmWorkId } });
      expect(runWaiting.structuredContent).toMatchObject({ job: null });

      const approveDirect = await conn.client.callTool({ name: "work_approve", arguments: { workId: gmWorkId, approve: "review" } });
      expect(approveDirect.structuredContent).toMatchObject({ ok: true });

      const cancelIdle = await conn.client.callTool({ name: "work_cancel", arguments: { workId: bareWork.id } });
      expect(cancelIdle.structuredContent).toMatchObject({ cancelled: false });

      // work_approve model3d via action without gate + unknown gate on model3d
      const mOther = await projectRepo.createWork(project.id, "model3d", { prompt: "Box" });
      const badAction = await conn.client.callTool({ name: "work_approve", arguments: { workId: mOther.id, gate: "other" } });
      expect(badAction.isError).toBe(true);

      const badPhotoApprove = await conn.client.callTool({ name: "work_approve", arguments: { workId: bareWork.id, action: "approve" } });
      expect(badPhotoApprove.isError).toBe(true);

      // harcama onayı bekleyen iş: work_run tutarı gösterir, MCP'den onaylanamaz
      const costWork = await projectRepo.createWork(project.id, "photo", { prompt: "Cost", budgetUsd: 1 });
      costWork.waitingFor = "cost";
      costWork.costRequest = { usd: 0.4, at: "t", spentUsd: 0, providerId: "fal:x", ceilingUsd: 0.5, unknownProviders: [] };
      await projectRepo.saveWork(costWork);
      const costRun = await conn.client.callTool({ name: "work_run", arguments: { workId: costWork.id, wait: 0.04 } });
      expect(costRun.structuredContent).toMatchObject({ waitingFor: "cost", costRequest: { usd: 0.4 } });

      // work_run without wait + work_run with wait on done work (activity yok, lock get throws -> catch, status=done, pct=100, msg=done)
      const noWaitRun = await conn.client.callTool({ name: "work_run", arguments: { workId: bareWork.id } });
      expect(noWaitRun.isError).not.toBe(true);
      await new Promise((r) => setTimeout(r, 25));

      const origGet = store.get.bind(store);
      const lockSpy = vi.spyOn(store, "get").mockImplementation(async (k) => {
        if (k.includes("/lock")) throw new Error("lock boom");
        return origGet(k);
      });
      const doneRunWait = await conn.client.callTool(
        { name: "work_run", arguments: { workId: doneWork.id, wait: 1 } },
        undefined,
        { onprogress: () => undefined },
      );
      expect(doneRunWait.structuredContent).toMatchObject({
        waited: true,
        completed: true,
      });
      const errPlainWait = await conn.client.callTool({ name: "work_run", arguments: { workId: errPlainWork.id, wait: 1 } });
      expect(errPlainWait.structuredContent).toMatchObject({
        waited: true,
        completed: true,
        lastError: { message: "raw plain message" },
      });
      lockSpy.mockRestore();

      // work_run wait with empty activity while running (stageName + running message branch)
      const runningWork = await projectRepo.createWork(project.id, "photo", { prompt: "River", budgetUsd: 1 });
      const rStatus = await conn.client.callTool({ name: "work_run", arguments: { workId: runningWork.id, wait: 0.5 } });
      expect(rStatus.structuredContent).toMatchObject({ waited: true, completed: true });
    } finally {
      await conn.close();
    }
  });

  it("work_create, work_run and episode_create say when a used identity card is unapproved or incomplete", async () => {
    const characters = new CharacterRepository(store);
    const now = "2026-12-22T00:00:00.000Z";
    const project = await projectRepo.create("Warnings");
    const mira = await characters.create({ name: "Mira", description: "x" });
    const front = await addGalleryItem(store, validPngBytes(), { media: "image", mimeType: "image/png", source: { kind: "character", projectId: project.id, workId: "w", stage: "generate" }, title: "Mira", characterIds: [mira.id], tags: [] });
    await characters.saveIdentityCard(mira.id, CharacterIdentityCard.parse({ id: "mira-card", characterId: mira.id, views: { front: front.id }, expressions: [], poses: [], status: "draft", createdAt: now, updatedAt: now }));
    const conn = await connectTestClient(createDeps("en"));
    try {
      const warning = [expect.stringContaining("Mira: the identity card is unapproved or incomplete")];
      const photo = await conn.client.callTool({ name: "work_create", arguments: { kind: "photo", projectId: project.id, prompt: "Sea", budgetUsd: 1, characterId: mira.id } });
      expect(photo.structuredContent).toMatchObject({ warnings: warning });
      const asset = await conn.client.callTool({
        name: "work_create",
        arguments: { kind: "game-asset", projectId: project.id, input: { projectId: project.id, assetType: "icon", names: ["Shield"], styleDescription: "pixel", characterId: mira.id, maxCostMicroUsd: 1_500_000 } },
      });
      expect(asset.structuredContent).toMatchObject({ warnings: warning });
      const run = await conn.client.callTool({ name: "work_run", arguments: { workId: (photo.structuredContent as { workId: string }).workId } });
      expect(run.structuredContent).toMatchObject({ warnings: warning });

      const plain = await conn.client.callTool({ name: "work_create", arguments: { kind: "photo", projectId: project.id, prompt: "Sea", budgetUsd: 1 } });
      expect(plain.structuredContent).not.toHaveProperty("warnings");
      // Karakter işi kartın kendisini üretir: uyarılmaz.
      const build = await conn.client.callTool({ name: "work_create", arguments: { kind: "character", projectId: project.id, characterId: mira.id, budgetUsd: 1 } });
      expect(build.structuredContent).not.toHaveProperty("warnings");

      const episode = await conn.client.callTool({ name: "episode_create", arguments: { topic: "Harbour", motionMode: "still", budgetUsd: 1, cardCharacters: [mira.id] } });
      expect(episode.structuredContent).toMatchObject({ warnings: warning });
      const bare = await conn.client.callTool({ name: "episode_create", arguments: { topic: "Harbour", motionMode: "still", budgetUsd: 1 } });
      expect(bare.structuredContent).not.toHaveProperty("warnings");

      // Serinin çizim maskotu çizgi olmayan videoda kadroya girmez: söylenir.
      const key = `library/vector/character/${"a".repeat(32)}.svg`;
      await store.put(key, new TextEncoder().encode("<svg viewBox='0 0 1 1'></svg>"));
      await store.put(`${key}.json`, new TextEncoder().encode(JSON.stringify({ check: { kind: "character", name: "Kedi", recognizable: 8, passed: true }, identity: { name: "Kedi", description: "d", pack: "flat-explainer", artStyle: "flat", lineStyle: "outline", episodes: [], mascotOf: ["Towers"] } })));
      const series = await conn.client.callTool({ name: "episode_create", arguments: { topic: "Harbour", motionMode: "still", budgetUsd: 1, series: "Towers" } });
      expect(series.structuredContent).toMatchObject({ warnings: [expect.stringContaining("A drawn series character will not appear in this video: Kedi")] });
    } finally {
      await conn.close();
    }
  });

  it("links_set üyeliği değiştirir, gallery_list projesizi süzer, project_delete kip ister", async () => {
    const a = await projectRepo.create("Bir");
    const b = await projectRepo.create("İki");
    const conn = await connectTestClient(createDeps("en"));
    const call = async (name: string, args: Record<string, unknown>) => conn.client.callTool({ name, arguments: args });
    const data = <T,>(result: unknown) => (result as { structuredContent: T }).structuredContent;
    try {
      // Projesiz üretim sistem projesine yazılır; kayıt ilk işte açılır.
      const created = await call("work_create", { kind: "photo", prompt: "Lake", budgetUsd: 1 });
      expect(created.isError).not.toBe(true);
      const workId = data<{ work: { id: string; projectId: string } }>(created).work;
      expect(workId.projectId).toBe("projesiz");
      // Projesiz üretimde de MCP sınır ister: sorulacak kimse yok.
      for (const projectId of [undefined, "projesiz"]) {
        const unlimited = await call("work_create", { kind: "photo", ...(projectId ? { projectId } : {}), prompt: "Sky", startRun: true });
        expect(unlimited.structuredContent).toMatchObject({ code: "api.budget.limitRequired" });
      }
      const explicit = await call("work_create", { kind: "photo", projectId: "projesiz", prompt: "Hill", budgetUsd: 1 });
      expect(data<{ work: { projectId: string } }>(explicit).work.projectId).toBe("projesiz");
      const item = await addGalleryItem(store, validPngBytes(), {
        media: "image",
        mimeType: "image/png",
        source: { kind: "photo", projectId: "projesiz", workId: workId.id, stage: "generate" },
        title: "Lake shot",
        characterIds: [],
        tags: [],
      });
      const list = async (args: Record<string, unknown>) => data<{ total: number }>(await call("gallery_list", args)).total;
      expect(await list({ project: "none", sort: "name" })).toBe(1);

      const linked = await call("links_set", { targets: [{ type: "item", id: item.id }], add: [a.id, b.id] });
      expect(data<{ projects: { projects: string[] }[] }>(linked).projects[0]!.projects.sort()).toEqual([a.id, b.id].sort());
      expect(await list({ project: "none" })).toBe(0);
      expect(await list({ project: a.id, work: workId.id })).toBe(1);
      await call("links_set", { targets: [{ type: "item", id: item.id }], remove: [a.id] });
      expect(await list({ project: a.id })).toBe(0);
      expect(await list({ project: b.id })).toBe(1);
      expect((await call("links_set", { targets: [] })).isError).toBe(true);
      expect((await call("links_set", { targets: [{ type: "item", id: "yok" }], add: [a.id] })).isError).toBe(true);

      const photo = await projectRepo.createWork(a.id, "photo", { prompt: "Cafe", budgetUsd: 1 });
      for (const args of [{ projectId: a.id }, { projectId: a.id, mode: "all" }]) {
        expect((await call("project_delete", args)).isError).toBe(true);
      }
      expect((await projectRepo.get(a.id))?.deletedAt).toBeUndefined();
      expect(await projectRepo.getWork(a.id, photo.id)).not.toBeNull();
      expect((await call("project_delete", { projectId: "projesiz", mode: "keep" })).isError).toBe(true);
      expect((await call("project_delete", { projectId: "yok", mode: "keep" })).isError).toBe(true);
      const removed = await call("project_delete", { projectId: a.id, mode: "with-works" });
      expect(data(removed)).toMatchObject({ ok: true, projectId: a.id, mode: "with-works", deleted: 1 });
      expect(await projectRepo.get(a.id)).toBeNull();
      const kept = await call("project_delete", { projectId: b.id, mode: "keep" });
      expect(data(kept)).toMatchObject({ ok: true, mode: "keep", moved: 1 });
      expect((await projectRepo.get(b.id))?.deletedAt).toBeDefined();
      expect(await list({ project: "none" })).toBe(1);
    } finally {
      await conn.close();
    }
  });

  it("work_logs reads old activity and redacted episode attempts without starting jobs", async () => {
    const deps = createDeps("en");
    const conn = await connectTestClient(deps);
    try {
      const projects = new ProjectRepo(deps.store);
      const project = await projects.create("Logs");
      const work = await projects.createWork(project.id, "photo", { prompt: "fixture" });
      const old = await conn.client.callTool({ name: "work_logs", arguments: { workId: work.id, projectId: project.id } });
      expect(old.structuredContent).toMatchObject({ id: work.id, attempts: null, activity: [] });
      await putJson(deps.store, "episodes/ep-logs/state.json", { id: "ep-logs", input: {}, activity: [] });
      await putJson(deps.store, "episodes/ep-logs/attempts.json", [
        { id: "1", at: "t", stage: "script", durationMs: 1, outcome: "ok" },
        { id: "2", at: "t", stage: "script", durationMs: 2, outcome: "failed", raw: "Bearer hide-token prompt: hide-prompt" },
      ]);
      const errors = await conn.client.callTool({ name: "work_logs", arguments: { episodeId: "ep-logs", errors: true, limit: 1 } });
      expect(errors.structuredContent).toMatchObject({ id: "ep-logs", attempts: [{ id: "2", raw: "Bearer [gizli]" }] });
      expect(JSON.stringify(errors)).not.toMatch(/hide-token|hide-prompt/);
      const invalid = await conn.client.callTool({ name: "work_logs", arguments: {} });
      expect(invalid.isError).toBe(true);
      const absent = await conn.client.callTool({ name: "work_logs", arguments: { episodeId: "absent" } });
      expect(absent.isError).toBe(true);
    } finally {
      await conn.close();
    }
  });
});
