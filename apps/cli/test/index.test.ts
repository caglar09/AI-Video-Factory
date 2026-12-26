import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { CharacterIdentityCard, paperPosterRecipe, resetRuntimeEnv, setRedactedSecrets, STYLE_PACKS } from "@ys/core";
import type { CostEntry, GenerationRequest, ProviderAdapter, RunOptions } from "@ys/media-gateway";
import { acquireLockForKey, CharacterRepository, listGallery, loadLessons, patchLocalSecrets, ProjectRepo, saveConfigSettings, saveCustomStyle, saveLessons } from "@ys/pipeline/light";
import { FsAssetStore, putJson, type AssetStore } from "@ys/storage";

/**
 * CLI giriş noktası: modül içe aktarılınca main() çalışır ve process.exit ile biter. Her test modülü yeniden yükler,
 * process.exit'i yakalar ve çıktıyı toplar. Gerçek üretim, Claude ya da Postgres çağrısı yapılmaz; çalışma klasörü
 * geçici bir dizindir.
 */

const fake = vi.hoisted(() => {
  const state = {
    providers: [] as ProviderAdapter[],
    skipped: [] as string[],
    gateways: [] as { opts: Record<string, unknown>; generated: [GenerationRequest, RunOptions][]; planned: [GenerationRequest, unknown][] }[],
    planResult: [] as { adapter: { id: string }; estimateMicros: number; score: number }[],
    imageBytes: undefined as Uint8Array | undefined,
    /** Ağ geçidi bu dolu olduğunda üretim yerine onu fırlatır. */
    generateError: undefined as Error | undefined,
    /** Üretim sonucuna eklenir (fiyatı bilinmeyen sonuç gibi). */
    generateExtra: {} as Record<string, unknown>,
    pipelines: [] as Record<string, unknown>[],
    dbUrls: [] as string[],
    dbRecords: [] as unknown[],
    curateCalls: 0,
  };
  class FakeGateway {
    readonly generated: [GenerationRequest, RunOptions][] = [];
    readonly planned: [GenerationRequest, unknown][] = [];
    constructor(readonly opts: { log?: (m: string) => void; store?: AssetStore }) {
      opts.log?.("ağ geçidi günlüğü");
      state.gateways.push(this as never);
    }
    plan(req: GenerationRequest, policy: unknown) {
      this.planned.push([req, policy]);
      return state.planResult;
    }
    async generate(req: GenerationRequest, run: RunOptions) {
      this.generated.push([req, run]);
      if (state.generateError) throw state.generateError;
      await this.opts.store?.put("assets/x.png", state.imageBytes ?? new Uint8Array([1, 2, 3]), "image/png");
      return { providerId: "fake:p", costMicros: 1_250_000, cacheHit: false, files: [{ key: "assets/x.png", uri: "assets/x.png", mimeType: "image/png" }], words: req.capability === "tts" ? [{}, {}] : undefined, ...state.generateExtra };
    }
  }
  class FakePipeline {
    constructor(opts: { log: (m: string) => void; agentDeps: { log: (m: string) => void } }) {
      opts.log("pipeline günlüğü");
      opts.agentDeps.log("ajan günlüğü");
      state.pipelines.push(opts as never);
    }
    async drawStyleSamples(packs: string[]) {
      return Object.fromEntries(packs.map((p) => [p, { character: "c.svg", source: "drawn", at: "t" }]));
    }
  }
  class FakeDbLedger {
    constructor(db: { url: string }) {
      state.dbUrls.push(db.url);
    }
    async spent() {
      return 3_500_000;
    }
    async list() {
      return [];
    }
    async record(e: unknown) {
      state.dbRecords.push(e);
    }
  }
  return { state, FakeGateway, FakePipeline, FakeDbLedger };
});

const cached = vi.hoisted(() => ({
  gateway: undefined as Record<string, unknown> | undefined,
  light: undefined as Record<string, unknown> | undefined,
}));

vi.mock("@ys/media-gateway", async () => ({
  ...(cached.gateway ??= await import("@ys/media-gateway")),
  createProvidersFromEnv: () => ({ providers: fake.state.providers, skipped: fake.state.skipped }),
  MediaGateway: fake.FakeGateway,
}));
const fakeAgents = vi.hoisted(() => ({
  AgentError: class AgentError extends Error { costUsd = 0; model = "fake"; agent = "asset-gate"; },
  agentSpendOf: (source: { model?: string; costUsd: number }) => [{ model: source.model ?? "?", costUsd: source.costUsd }],
  assetGuess: async () => ({ data: { guess: "Mina portrait", confidence: 9 }, name: "asset-guess", model: "fake", costUsd: 0.01, durationMs: 1 }),
  assetGate: async (input: { references?: unknown[] }) => ({ data: { recognizable: 8, fidelity: input.references?.length ? 8 : null, limbs: null, defects: [] }, name: "asset-gate", model: "fake", costUsd: 0.01, durationMs: 1 }),
  improvePhotoPrompt: async (prompt: string) => prompt,
  designModel3d: async (input: { prompt: string }, _deps?: unknown, hooks?: { onResult?: (r: unknown) => Promise<void> | void }) => {
    const data = {
      title: input.prompt,
      summary: "Fake 3D chest",
      parts: [{ name: "chest_box", kind: "box" as const, group: "body", position: { x: 0, y: 0.25, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 0.8, y: 0.5, z: 0.6 }, color: "#8b5a2b", roughness: 0.7, metalness: 0.1 }],
    };
    await hooks?.onResult?.({ data, name: "model3d-designer", model: "fake:fast", costUsd: 0.01, durationMs: 5 });
    return data;
  },
}));
vi.mock("@ys/agents", () => fakeAgents);
vi.mock("../../../packages/agents/src/index.ts", () => fakeAgents);
vi.mock("@ys/db", () => ({ createDb: (url: string) => ({ url }), DbCostLedger: fake.FakeDbLedger }));
vi.mock("@ys/pipeline", async () => ({
  ...(cached.light ??= await import("@ys/pipeline/light")),
  EpisodePipeline: fake.FakePipeline,
  // Yedek gerçek işlevdir; yalnız geçici kök okur.
  backupStore: (await import("../../../packages/pipeline/src/backup.ts")).backupStore,
  curateLessons: async (
    book: { lessons: { target: string; rule: string; count: number }[] },
    opts: { deps: { log: (m: string) => void }; onCall: (t: string, res: unknown, before: number) => Promise<void> },
  ) => {
    fake.state.curateCalls++;
    opts.deps.log("küratör günlüğü");
    // Yönetmen kuralları tek kurala birleşir.
    const before = book.lessons.filter((l) => l.target === "director").length;
    book.lessons = [...book.lessons.filter((l) => l.target !== "director"), { ...book.lessons.find((l) => l.target === "director")!, rule: "birleşik kural", count: 3 }];
    await opts.onCall("director", { model: "claude-haiku-5-5", costUsd: 0.01, durationMs: 1200, data: { rules: [{ rule: "birleşik kural" }] } }, before);
    return book;
  },
}));
const episodeMod = vi.hoisted(() => ({ episodeCommand: vi.fn(async () => {}), renderDemo: vi.fn(async () => {}) }));
vi.mock("../src/episode.ts", async (orig) => ({ ...(await orig<object>()), ...episodeMod }));
const dialogueMod = vi.hoisted(() => ({ dialogueCommand: vi.fn(async (deps: { print: (text: string) => void }) => { deps.print("{}"); }) }));
vi.mock("../src/dialogue.ts", () => dialogueMod);
const doctorMod = vi.hoisted(() => ({ doctorCommand: vi.fn(async (_options: unknown) => 0) }));
vi.mock("../src/doctor.ts", () => doctorMod);
const skillsMod = vi.hoisted(() => ({ skillsCommand: vi.fn(async (_sub?: string, _ids?: string[]) => 0) }));
vi.mock("../src/skills.ts", () => skillsMod);
const avfMod = vi.hoisted(() => ({ avfSkillsCommand: vi.fn(async (_sub?: string, _opts?: unknown) => 0) }));
vi.mock("../src/avf-skills.ts", () => avfMod);

const cwd = process.cwd();
let dir = "";

beforeAll(() => {
  delete process.env.STORE;
  delete process.env.LEDGER;
});
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ys-cli-"));
  writeFileSync(join(dir, "package.json"), JSON.stringify({ version: "4.5.6" }));
  process.chdir(dir);
  Object.assign(fake.state, { providers: [], skipped: [], gateways: [], planResult: [], imageBytes: undefined, generateError: undefined, generateExtra: {}, pipelines: [], dbUrls: [], dbRecords: [], curateCalls: 0 });
  episodeMod.episodeCommand.mockReset();
  episodeMod.renderDemo.mockReset();
  doctorMod.doctorCommand.mockClear();
  skillsMod.skillsCommand.mockClear();
});
afterEach(() => {
  resetRuntimeEnv();
  setRedactedSecrets([]);
  process.chdir(cwd);
  process.exitCode = undefined;
  delete process.env.LEDGER;
  delete process.env.DATABASE_URL;
  vi.restoreAllMocks();
});
afterAll(() => {
  process.exitCode = undefined;
});

/** CLI'ı verilen argümanlarla çalıştırır; çıkış kodunu ve çıktıyı döndürür. */
async function cli(...args: string[]): Promise<{ code: number; out: string; err: string; fail: string | undefined }> {
  const out: string[] = [];
  const err: string[] = [];
  vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => void out.push(a.map(String).join(" ")));
  vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => void err.push(a.map(String).join(" ")));
  process.argv = [process.execPath, "index.ts", ...args];
  vi.resetModules();
  const code = await new Promise<number>((resolve, reject) => {
    vi.spyOn(process, "exit").mockImplementation(((c?: number) => {
      resolve(Number(c ?? 0));
      return undefined as never;
    }) as typeof process.exit);
    import("../src/index.ts").catch(reject);
  });
  vi.restoreAllMocks();
  // fail: stderr'in son satırı (hata mesajı; öncesinde ağ geçidi günlükleri olabilir).
  return { code, out: out.join("\n"), err: err.join("\n"), fail: err.at(-1) };
}

const provider = (over: Partial<ProviderAdapter> & { id: string }): ProviderAdapter => ({
  local: false,
  capabilities: ["t2i"],
  limits: {},
  qualityPrior: 0.75,
  price: { unit: "per_output", usd: 0.04 },
  generate: async () => {
    throw new Error("testte üretim yapılmaz");
  },
  ...over,
});
const lastGateway = () => fake.state.gateways.at(-1)!;

it("diyalog komutunu yönlendirir", async () => {
  const result = await cli("dialogue", "write", "--file", "request.json");
  expect(result.code).toBe(0);
  expect(dialogueMod.dialogueCommand).toHaveBeenCalled();
});

describe("yardım, sürüm ve listeler", () => {
  it("doctor üretim veya Postgres başlatmadan seçenekleri tanılamaya aktarır ve panel ayarlarını yükler", async () => {
    const store = new FsAssetStore(join(dir, ".data", "assets"));
    await saveConfigSettings(store, { values: { YS_IMAGE_CLI: "codex" } });
    patchLocalSecrets(dir, { GEMINI_API_KEY: "panel-doc-secret" });
    process.env.LEDGER = "db"; process.env.DATABASE_URL = "postgres://must-not-connect";
    expect((await cli("doctor", "--json", "--check-local")).code).toBe(0);
    expect(doctorMod.doctorCommand).toHaveBeenCalledWith({ json: true, checkLocal: true });
    const coreAfter = await import("@ys/core");
    expect(coreAfter.getRuntimeEnv().YS_IMAGE_CLI).toBe("codex");
    expect(coreAfter.getRuntimeEnv().GEMINI_API_KEY).toBe("panel-doc-secret");
    coreAfter.resetRuntimeEnv();
    coreAfter.setRedactedSecrets([]);
    expect(fake.state.dbUrls).toEqual([]); expect(fake.state.gateways).toEqual([]); expect(fake.state.pipelines).toEqual([]);
  });
  it("skills sağlayıcı ya da defter kurmadan alt komutu ve araçları aktarır, çıkış kodunu korur", async () => {
    skillsMod.skillsCommand.mockResolvedValueOnce(1);
    expect((await cli("skills", "install", "threejs-skills", "cinematic-3d-video")).code).toBe(1);
    expect(skillsMod.skillsCommand).toHaveBeenCalledWith("install", ["threejs-skills", "cinematic-3d-video"]);
    expect((await cli("skills")).code).toBe(0);
    expect(skillsMod.skillsCommand).toHaveBeenLastCalledWith(undefined, []);
    expect(fake.state.gateways).toEqual([]); expect(fake.state.pipelines).toEqual([]);
  });
  it("skills avf alt komutu kendi kurucusuna gider", async () => {
    avfMod.avfSkillsCommand.mockResolvedValueOnce(1);
    expect((await cli("skills", "avf", "install", "--agent", "codex", "--project", "--dir", "hedef")).code).toBe(1);
    expect(avfMod.avfSkillsCommand).toHaveBeenCalledWith("install", { agent: "codex", project: true, dir: "hedef" });
    expect(skillsMod.skillsCommand).not.toHaveBeenCalled();
  });
  it("komutsuz ya da --help yardım basar ve 0 ile çıkar", async () => {
    for (const args of [[], ["--help"], ["providers", "-h"]]) {
      const r = await cli(...args);
      expect(r.code).toBe(0);
      expect(r.out).toContain("Kullanım: pnpm ys <komut>");
      expect(r.out).toContain("video yerinde değişir, --copy ayrı kopya açar");
    }
  });

  it(".env dosyası yüklenir; version kök package.json'dan", async () => {
    writeFileSync(join(dir, ".env"), "YS_CLI_TEST_ENV=evet\n");
    expect((await cli("version")).out).toBe("AI Video Factory v4.5.6");
    expect(process.env.YS_CLI_TEST_ENV).toBe("evet");
    writeFileSync(join(dir, "package.json"), "{}");
    expect((await cli("--version")).out).toBe("AI Video Factory v0.0.0");
  });

  it("series list kayıtlı seri kurulumlarını yazar", async () => {
    const id = "ab".repeat(8);
    await putJson(new FsAssetStore(join(dir, ".data", "assets")), `series/${id}.json`, {
      id, version: 3, name: "Masa", aliases: [], cast: [{ characterId: "c1", name: "Walt", voices: {}, active: true }],
      look: {}, lang: "tr", aspect: "9:16", captions: true, music: true, sfx: true, format: {},
      createdAt: "2026-12-26T00:00:00.000Z", updatedAt: "2026-12-26T00:00:00.000Z",
    });
    const r = await cli("series", "list");
    expect(r.code).toBe(0);
    expect(r.out).toContain(`${id}  Masa  kurulum 3  tr  9:16  Walt`);
  });

  it("styles tüm paketleri listeler", async () => {
    const r = await cli("styles");
    expect(r.out.split("\n")).toHaveLength(STYLE_PACKS.length);
    expect(r.out).toContain(STYLE_PACKS[0]!.name.tr);
  });

  it("styles samples verilen paketlerin örneklerini çizdirir ve durumlarını yazar", async () => {
    const r = await cli("styles", "samples", "noir");
    expect(r.out.split("\n")).toHaveLength(STYLE_PACKS.length);
    expect(r.out).toContain(`${"noir".padEnd(18)} karakter  -  çizildi`);
    expect(r.err).toContain("pipeline günlüğü");
  });

  it("sınır yazılmamış iş onay beklerken nasıl onaylanacağını söyler; approve-cost onayı yazar", async () => {
    const { CostApprovalRequiredError } = await import("@ys/media-gateway");
    const store = new FsAssetStore(join(dir, ".data", "assets"));
    const repo = new ProjectRepo(store);
    const project = await repo.create("Onay CLI");
    fake.state.generateError = new CostApprovalRequiredError("fake:p", "t2i", 200_000, 0, undefined, []);
    const asked = await cli("photo", "new", project.id, "--prompt", "A chair");
    expect(asked.code, asked.fail).toBe(0);
    const work = (await repo.listWorks(project.id))[0]!;
    expect(work.waitingFor).toBe("cost");
    expect(JSON.parse(asked.out).waitingFor).toBe("cost");
    expect(asked.err).toContain(`⏸ Harcama onayı bekleniyor: yaklaşık $0.2000  →  pnpm ys photo approve-cost ${project.id} ${work.id}`);

    expect((await cli("photo", "approve-cost", project.id)).fail).toBe("Kullanım: photo approve-cost <proje> <iş>");
    const approved = await cli("photo", "approve-cost", project.id, work.id);
    expect(approved.code, approved.fail).toBe(0);
    expect(approved.out).toContain(`Harcama onaylandı: $0.2000  →  pnpm ys photo run ${project.id} ${work.id}`);
    expect((await repo.getWork(project.id, work.id))?.input.costApproval).toMatchObject({ usd: 0.2 });
    // Onaydan sonraki koşu tavanı ağ geçidine verir.
    fake.state.generateError = undefined;
    await cli("photo", "run", project.id, work.id);
    expect(lastGateway().generated[0]![1].approvalCapMicros).toBe(250_000);
    // Bekleyen soru kalmayınca onay reddedilir.
    expect((await cli("photo", "approve-cost", project.id, work.id)).code).toBe(1);
  });

  it("approve-cost karakter ve oyun görseli işlerinde de aynı kullanımı ve denetimi uygular", async () => {
    for (const command of ["character", "game-asset"]) {
      expect((await cli(command, "approve-cost", "p")).fail).toBe(`Kullanım: ${command} approve-cost <proje> <iş>`);
      expect((await cli(command, "approve-cost", "p", "w")).code).toBe(1);
    }
    expect((await cli("character", "new", "p")).fail).toContain("--character <id>");
  });

  it("providers fiyat bildirmeyen servisi sayı göstermeden yazar", async () => {
    fake.state.providers = [provider({ id: "omni:flux", price: { unit: "unknown" } })];
    const r = await cli("providers");
    expect(r.out).toMatch(/omni:flux\s+q=0\.75 {2}fiyat bildirmiyor/);
    expect(r.out).not.toContain("$0");
  });

  it("providers fiyatı, kaliteyi ve atlananları gösterir", async () => {
    fake.state.providers = [provider({ id: "comfy:flux", local: true, price: { unit: "free" } }), provider({ id: "fal:x", capabilities: ["t2i", "i2i_multiref"] })];
    fake.state.skipped = ["eleven:* (ELEVENLABS_API_KEY yok)"];
    const r = await cli("providers");
    expect(r.out).toMatch(/comfy:flux\s+q=0\.75 {2}ücretsiz/);
    expect(r.out).toMatch(/fal:x\s+q=0\.75 {2}\$0\.04 per_output\s+t2i, i2i_multiref/);
    expect(r.out).toContain("Atlananlar:\n  eleven:* (ELEVENLABS_API_KEY yok)");
  });

  it("library kütüphanedeki karakterleri listeler; --backfill kimlik yazar", async () => {
    const store = new FsAssetStore(join(dir, ".data", "assets"));
    const check = { kind: "character", name: "x", recognizable: 8, passed: true, defects: [], attempts: 1, sources: [], refs: [] };
    await putJson(store, `library/vector/character/${"a".repeat(32)}.svg.json`, {
      check,
      identity: { name: "Fatih", description: "d", artStyle: "noir", lineStyle: "ink", pack: "noir-pack", episodes: ["e1", "e2"] },
    });
    await putJson(store, `library/vector/character/${"b".repeat(32)}.svg.json`, {
      check,
      identity: { name: "Özel", description: "d", artStyle: "noir", lineStyle: "flat", episodes: [] },
    });
    const r = await cli("library");
    expect(r.out).toMatch(/^aaaaaaaa {2}Fatih\s+noir-pack\s+ink\s+2 bölüm$/m);
    expect(r.out).toMatch(/^bbbbbbbb {2}Özel\s+özel\s+flat\s+0 bölüm$/m);
    expect((await cli("library", "--backfill")).out).toContain("0 karaktere kimlik yazıldı");
    // Karakter bankası komutu aynı kütüphaneyi listeler.
    expect((await cli("bank")).out).toMatch(/^aaaaaaaa {2}Fatih\s+noir-pack\s+ink\s+2 bölüm$/m);
    expect(fake.state.pipelines.length).toBeGreaterThan(0);
  });
});

describe("cost", () => {
  it("JSONL defterini sağlayıcıya göre özetler; --episode süzer", async () => {
    mkdirSync(join(dir, ".data"));
    const e = (o: Partial<CostEntry>) => JSON.stringify({ at: "t", providerId: "fal:x", capability: "t2i", estimateMicros: 1_000_000, cacheHit: false, requestHash: "h", ...o });
    writeFileSync(join(dir, ".data", "ledger.jsonl"), [e({ episodeId: "e1" }), e({ episodeId: "e1", cacheHit: true }), e({ episodeId: "e2", providerId: "eleven:v3", estimateMicros: 500_000 })].join("\n") + "\n");
    const all = await cli("cost");
    expect(all.out).toMatch(/fal:x\s+2 çağrı\s+1 önbellek {2}\$1\.00/);
    expect(all.out).toMatch(/eleven:v3\s+1 çağrı\s+0 önbellek {2}\$0\.50/);
    expect(all.out).toMatch(/TOPLAM\s+\$1\.50/);
    const one = await cli("cost", "--episode", "e2");
    expect(one.out).not.toContain("fal:x");
    expect(one.out).toMatch(/TOPLAM\s+\$0\.50/);
  });

  it("LEDGER=db: bölüm harcamasını Postgres defterinden okur, bölümsüz uyarır", async () => {
    process.env.LEDGER = "db";
    process.env.DATABASE_URL = "postgres://test";
    expect((await cli("cost", "--episode", "e1")).out).toBe("$3.50");
    expect(fake.state.dbUrls).toContain("postgres://test");
    expect((await cli("cost")).out).toBe("--episode gerekli (LEDGER=db)");
  });
});

describe("lessons", () => {
  const lesson = (target: string, rule: string, count: number) => ({ target, rule, count, firstSeen: "t", lastSeen: "t", episodes: [] });
  const store = () => new FsAssetStore(join(dir, ".data", "assets"));

  it("hedefe göre, sayıca çok olan önce listeler; Claude çağrılmaz", async () => {
    await saveLessons(store(), { lessons: [lesson("director", "az", 1), lesson("director", "çok", 4), lesson("script", "senaryo", 2)] } as never);
    const r = await cli("lessons");
    expect(r.out).toContain("director:\n  [4] çok\n  [1] az");
    expect(r.out).toContain("designer:\n\nscript:\n  [2] senaryo");
    expect(fake.state.curateCalls).toBe(0);
  });

  it("--curate birleştirir, maliyeti deftere yazar ve defteri kaydeder", async () => {
    await saveLessons(store(), { lessons: [lesson("director", "a", 1), lesson("director", "b", 2)] } as never);
    const r = await cli("lessons", "--curate");
    expect(r.code).toBe(0);
    expect(r.err).toContain("küratör günlüğü");
    expect(r.err).toContain("director: 2 → 1 kural");
    expect(r.out).toContain("[3] birleşik kural");
    expect((await loadLessons(store())).lessons.map((l) => l.rule)).toEqual(["birleşik kural"]);
    const ledger = readFileSync(join(dir, ".data", "ledger.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as CostEntry);
    expect(ledger).toEqual([
      expect.objectContaining({ stage: "review", providerId: "claude:claude-haiku-5-5", capability: "llm", estimateMicros: 10_000, cacheHit: false, requestHash: "lessons:director", durationMs: 1200 }),
    ]);
  });
});

describe("episode ve render-demo", () => {
  it("episode alt komutu bayraklarla episodeCommand'a gider; günlükler stderr'e", async () => {
    const r = await cli("episode", "select", "e1", "c1=2", "--no-qa", "--no-realism", "--style-pack", "noir", "--minutes", "2", "--lang", "en", "--series", "S");
    expect(r.code).toBe(0);
    expect(episodeMod.episodeCommand).toHaveBeenCalledTimes(1);
    const [pipeline, sub, id, args] = episodeMod.episodeCommand.mock.calls[0] as unknown as [unknown, string, string, Record<string, unknown>];
    expect(pipeline).toBeInstanceOf(fake.FakePipeline);
    expect(sub).toBe("select");
    expect(id).toBe("e1");
    expect(args).toMatchObject({ noQa: true, noRealism: true, stylePack: "noir", gate: "c1=2", pick: "c1=2", minutes: "2", lang: "en", series: "S", tier: "economy", noNarration: false, noTranscribe: false });
    expect(fake.state.pipelines[0]).toMatchObject({ workDir: ".data/episodes" });
    expect(r.err).toContain("  · ağ geçidi günlüğü");
    expect(r.err).toContain("pipeline günlüğü");
    expect(r.err).toContain("ajan günlüğü");
  });

  it("footage bayrakları: birden çok dosya ve yazı, anlatım ve döküm kapatılabilir", async () => {
    await cli("episode", "new", "--footage", "a.mp4", "--footage", "b.jpg", "--sec", "45", "--overlay", "Bir", "--overlay", "İki", "--no-narration", "--no-transcribe");
    const args = (episodeMod.episodeCommand.mock.calls[0] as unknown as unknown[])[3] as Record<string, unknown>;
    expect(args).toMatchObject({ footage: ["a.mp4", "b.jpg"], sec: "45", overlay: ["Bir", "İki"], noNarration: true, noTranscribe: true });
    await cli("episode", "new", "--youtube", "dQw4w9WgXcQ", "--count", "4", "--min", "25", "--max", "50", "--candidates", "c1,c2", "--review", "--no-music");
    expect((episodeMod.episodeCommand.mock.calls[1] as unknown as unknown[])[3]).toMatchObject({ youtube: "dQw4w9WgXcQ", count: "4", min: "25", max: "50", candidates: "c1,c2", review: true, noMusic: true });
  });

  it("film bayrakları: renkler ve görseller birden çok, anlatım isteğe bağlı", async () => {
    await cli("episode", "new", "--film", "--topic", "Brif", "--color", "#2563eb", "--color", "#f59e0b", "--asset", "logo.png", "--asset", "ekran.jpg", "--narration", "--vertical");
    const args = (episodeMod.episodeCommand.mock.calls[0] as unknown as unknown[])[3] as Record<string, unknown>;
    expect(args).toMatchObject({ film: true, topic: "Brif", color: ["#2563eb", "#f59e0b"], asset: ["logo.png", "ekran.jpg"], narration: true, vertical: true });
    await cli("episode", "new", "--film", "--topic", "Brif");
    expect((episodeMod.episodeCommand.mock.calls[1] as unknown as unknown[])[3]).toMatchObject({ film: true, narration: false });
  });

  it("render-demo API'siz demo hattını çalıştırır", async () => {
    const r = await cli("render-demo");
    expect(r.code).toBe(0);
    expect(episodeMod.renderDemo).toHaveBeenCalledTimes(1);
    expect(episodeMod.episodeCommand).not.toHaveBeenCalled();
  });
});

describe("üretim komutları", () => {
  it("game-asset dry-run estimates without calls, then new and explicit retry use the shared gateway", async () => {
    const store = new FsAssetStore(join(dir, ".data", "assets"));
    const repo = new ProjectRepo(store);
    const project = await repo.create("Game CLI");
    fake.state.planResult = [{ adapter: { id: "fake:image" }, estimateMicros: 25_000, score: 1 }];
    const dryRun = await cli("game-asset", "new", project.id, "--asset-name", "Potion", "--style", "pixel art", "--character", "hero", "--size", "128", "--max-cost-usd", "5", "--count", "2", "--provider", "fake:image", "--dry-run");
    expect(dryRun.code).toBe(0);
    expect(JSON.parse(dryRun.out)).toMatchObject({ count: 2, estimateMicroUsd: 50_000, providers: [{ id: "fake:image" }] });
    expect(lastGateway().planned).toHaveLength(1);
    expect(lastGateway().planned[0]?.[0].capability).toBe("i2i_multiref");
    expect(lastGateway().planned[0]?.[0].providerId).toBe("fake:image");
    expect((lastGateway().planned[0]?.[1] as { allow?: string[] }).allow).toEqual(["fake:image"]);
    expect(lastGateway().generated).toHaveLength(0);
    expect(await repo.listWorks(project.id)).toEqual([]);
    fake.state.planResult = [];
    const noProvider = await cli("game-asset", "new", project.id, "--asset-name", "Potion", "--style", "pixel art", "--max-cost-usd", "5", "--dry-run");
    expect(JSON.parse(noProvider.out).estimateMicroUsd).toBeNull();
    expect(lastGateway().generated).toHaveLength(0);

    fake.state.imageBytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAE0lEQVQImWP4z8DAAMIQguH/fwAo6QT8hsFn7wAAAABJRU5ErkJggg==", "base64");
    const created = await cli("game-asset", "new", project.id, "--asset-name", "Potion", "--style", "pixel art", "--max-cost-usd", "5", "--atlas-size", "512", "--padding", "3", "--extrude", "1");
    expect(created.code, created.fail).toBe(0);
    const output = JSON.parse(created.out) as { workId: string; waitingFor?: string; items: { status: string }[] };
    expect(output.waitingFor).toBe("review");
    expect(output.items[0]?.status).toBe("review");
    expect(lastGateway().generated).toHaveLength(1);
    const work = (await repo.getWork(project.id, output.workId))!;
    expect(work.input).toMatchObject({ atlasSize: 512, padding: 3, extrude: 1 });
    work.items![0]!.status = "unknown";
    delete work.done.generate;
    await repo.saveWork(work);
    const retried = await cli("game-asset", "run", project.id, work.id, "--retry-item", "0");
    expect(retried.code, retried.fail).toBe(0);
    expect(lastGateway().generated).toHaveLength(1);
    expect((await repo.getWork(project.id, work.id))?.items?.[0]?.status).toBe("done");
    expect((await cli("game-asset", "run", project.id, work.id, "--retry-item", "1")).fail).toContain("öğe numaraları geçersiz");
  });

  it("game-asset rejects missing, mismatched and malformed CLI commands", async () => {
    expect((await cli("game-asset")).fail).toContain("Kullanım: game-asset");
    expect((await cli("game-asset", "new")).fail).toContain("Kullanım: game-asset");
    const store = new FsAssetStore(join(dir, ".data", "assets"));
    const repo = new ProjectRepo(store);
    const project = await repo.create("Bad game input");
    expect((await cli("game-asset", "new", project.id, "--asset-name", "Potion", "--max-cost-usd", "1")).code).toBe(1);
    // Sınır isteğe bağlı: yazılmazsa iş açılır ve sağlayıcı çağrısına tavan verilmez (ağ geçidi ücretliyi sorar).
    await cli("game-asset", "new", project.id, "--asset-name", "Potion", "--style", "pixel art");
    const uncapped = (await repo.listWorks(project.id)).find((w) => w.kind === "game-asset" && w.input.maxCostMicroUsd === undefined);
    expect(uncapped).toBeDefined();
    expect(lastGateway().generated[0]![1].budgetCapMicros).toBeUndefined();
    const photo = await repo.createWork(project.id, "photo", {});
    expect((await cli("game-asset", "run", project.id, photo.id)).fail).toBe(`Oyun varlığı işi bulunamadı: ${photo.id}`);
    expect((await cli("game-asset", "run", project.id, "missing")).fail).toBe("Oyun varlığı işi bulunamadı: missing");
    const state = await repo.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", names: ["Potion"], styleDescription: "pixel", maxCostMicroUsd: 100 });
    expect((await cli("game-asset", "run", project.id, state.id, "--retry-item=-1")).fail).toContain("sıfır veya daha büyük");
  });

  it("downloads a previously approved atlas without calling an image provider", async () => {
    const store = new FsAssetStore(join(dir, ".data", "assets"));
    const repo = new ProjectRepo(store);
    const project = await repo.create("Atlas export CLI");
    const work = await repo.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", names: ["Potion"], styleDescription: "pixel", maxCostMicroUsd: 100 });
    const base = `projects/${project.id}/works/${work.id}/atlas/test`;
    work.input = { ...work.input, atlasId: "test", atlasManifestKey: `${base}/manifest.json`, atlasSheetKey: `${base}/sheet.png`, atlasPreviewKey: `${base}/preview.png` };
    work.approved.review = "approved";
    work.done = { brief: "x", prompt: "x", generate: "x", transparency: "x", review: "x", atlas: "x", export: "x" };
    await repo.saveWork(work);
    await store.put(`${base}/manifest.json`, new TextEncoder().encode("{}"));
    await store.put(`${base}/sheet.png`, new Uint8Array([1, 2]));
    await store.put(`${base}/preview.png`, new Uint8Array([3, 4]));
    const directory = join(dir, "atlas-output");
    const result = await cli("game-asset", "export", project.id, work.id, "--output-dir", directory);
    expect(result.code, result.fail).toBe(0);
    expect(JSON.parse(result.out)).toMatchObject({ atlasId: "test", downloads: [join(directory, "manifest.json"), join(directory, "sheet.png"), join(directory, "preview.png")] });
    expect(readFileSync(join(directory, "manifest.json"), "utf8")).toBe("{}");
    expect(new Uint8Array(readFileSync(join(directory, "sheet.png")))).toEqual(new Uint8Array([1, 2]));
    expect(lastGateway().generated).toEqual([]);
    const defaults = await cli("game-asset", "export", project.id, work.id);
    expect(defaults.code).toBe(0);
    expect(JSON.parse(defaults.out).downloads).toEqual([join(process.cwd(), "atlas-test", "manifest.json"), join(process.cwd(), "atlas-test", "sheet.png"), join(process.cwd(), "atlas-test", "preview.png")]);
    const blocked = await repo.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", names: ["Potion"], styleDescription: "pixel", maxCostMicroUsd: 100 });
    blocked.done = { brief: "x", prompt: "x", generate: "x", transparency: "x", review: "x" };
    await repo.saveWork(blocked);
    expect((await cli("game-asset", "export", project.id, blocked.id)).fail).toContain("incelemesi onaylanmalı");
    expect(lastGateway().generated).toEqual([]);
    const missingId = await repo.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", names: ["Potion"], styleDescription: "pixel", maxCostMicroUsd: 100 });
    missingId.done = { brief: "x", prompt: "x", generate: "x", transparency: "x", review: "x", atlas: "x", export: "x" };
    await repo.saveWork(missingId);
    expect((await cli("game-asset", "export", project.id, missingId.id)).fail).toContain("incelemesi onaylanmalı");
    work.input.atlasSheetKey = undefined;
    await repo.saveWork(work);
    expect((await cli("game-asset", "export", project.id, work.id)).fail).toContain("manifesti bulunamadı");
    work.input.atlasSheetKey = `${base}/sheet.png`;
    await repo.saveWork(work);
    await store.delete(`${base}/sheet.png`);
    expect((await cli("game-asset", "export", project.id, work.id)).fail).toContain("manifesti bulunamadı");
  });

  it("warns on stderr when a photo or game-asset work uses an unapproved or incomplete identity card", async () => {
    const store = new FsAssetStore(join(dir, ".data", "assets"));
    const characters = new CharacterRepository(store);
    const now = "2026-12-22T00:00:00.000Z";
    const mira = await characters.create({ name: "Mira", description: "x" });
    await characters.saveIdentityCard(mira.id, CharacterIdentityCard.parse({ id: "mira-card", characterId: mira.id, views: { front: "a" }, expressions: [], poses: [], status: "draft", createdAt: now, updatedAt: now }));
    const project = await new ProjectRepo(store).create("Uyarı");
    fake.state.planResult = [{ adapter: { id: "fake:image" }, estimateMicros: 25_000, score: 1 }];
    const warning = "Mira: karakter kartı onaysız ya da eksik";
    const photo = await cli("photo", "new", project.id, "--prompt", "A", "--character", mira.id, "--dry-run");
    expect(photo.err).toContain(warning);
    expect(JSON.parse(photo.out)).toMatchObject({ count: 1 });
    const asset = await cli("game-asset", "new", project.id, "--asset-name", "Potion", "--style", "pixel art", "--character", mira.id, "--max-cost-usd", "5", "--dry-run");
    expect(asset.err).toContain(warning);
    expect(JSON.parse(asset.out)).toMatchObject({ assetType: "icon" });
    const none = await cli("photo", "new", project.id, "--prompt", "A", "--dry-run");
    expect(none.err).not.toContain("karakter kartı");
  });

  it("photo new project creates a gallery image through the shared gateway; photo run resumes a stored work", async () => {
    const store = new FsAssetStore(join(dir, ".data", "assets"));
    const repo = new ProjectRepo(store);
    const project = await repo.create("Kampanya");
    const created = await cli("photo", "new", project.id, "--prompt", "Kırmızı bisiklet", "--aspect", "9:16", "--size", "large", "--budget", "1");
    expect(created.code).toBe(0);
    expect(JSON.parse(created.out)).toMatchObject({ projectId: project.id, done: { brief: expect.any(String), prompt: expect.any(String), generate: expect.any(String), review: expect.any(String) } });
    expect(lastGateway().generated[0]![0]).toMatchObject({ capability: "t2i", prompt: "Kırmızı bisiklet", aspectRatio: "9:16", sizePreset: "large" });
    expect(await listGallery(store, { kind: "photo", projectId: project.id })).toHaveLength(1);

    const work = await repo.createWork(project.id, "photo", { mode: "single", prompt: "İkinci", budgetUsd: 1 });
    const resumed = await cli("photo", "run", project.id, work.id);
    expect(resumed.code).toBe(0);
    expect(lastGateway().generated[0]![0].prompt).toBe("İkinci");
    await store.put(`unknown/${work.id}/generate~photo-1.json`, new TextEncoder().encode("{}"));
    expect((await cli("photo", "run", project.id, work.id, "--retry-unknown")).code).toBe(0);
    expect(await store.list(`unknown/${work.id}/`)).toEqual([`unknown/${work.id}/generate~photo-1.json`]);
  });

  it("lists saved styles and passes their id into photo work", async () => {
    const store = new FsAssetStore(join(dir, ".data", "assets"));
    const style = await saveCustomStyle(store, paperPosterRecipe());
    const project = await new ProjectRepo(store).create("Own style");
    const listed = await cli("styles", "--custom");
    expect(listed.out).toContain(style.id);
    const result = await cli("photo", "new", project.id, "--prompt", "A kite", "--custom-style-id", style.id, "--budget", "1");
    expect(result.code).toBe(0);
    expect(lastGateway().generated[0]![0].prompt).toContain(style.recipe.promptPrefix);
  });

  it("passes a saved style id into 3D model work", async () => {
    const store = new FsAssetStore(join(dir, ".data", "assets"));
    const style = await saveCustomStyle(store, paperPosterRecipe());
    const repo = new ProjectRepo(store);
    const project = await repo.create("Own 3D style");
    const result = await cli("model3d", "new", project.id, "--prompt", "A stool", "--custom-style-id", style.id);
    expect(result.code).toBe(0);
    expect((await repo.listWorks(project.id))[0]!.input.customStyleId).toBe(style.id);
  });

  it("photo reports invalid commands, missing IDs and unknown stored work", async () => {
    expect((await cli("photo", "run")).fail).toBe("Kullanım: photo run <proje> <iş>");
    expect((await cli("photo", "new")).fail).toBe("Kullanım: photo new <proje> --prompt ...");
    expect((await cli("photo", "unknown")).fail).toBe("Kullanım: photo new <proje> ... | photo run <proje> <iş>");
    const store = new FsAssetStore(join(dir, ".data", "assets"));
    const project = await new ProjectRepo(store).create("Not found");
    expect((await cli("photo", "run", project.id, "missing")).fail).toBe("Fotoğraf işi bulunamadı: missing");
  });

  it("photo validates a new work input before it is stored", async () => {
    const repo = new ProjectRepo(new FsAssetStore(join(dir, ".data", "assets")));
    const project = await repo.create("Invalid input");
    const result = await cli("photo", "new", project.id, "--mode", "batch");
    expect(result.code).toBe(1);
    expect(await repo.listWorks(project.id)).toEqual([]);
    expect(lastGateway().generated).toHaveLength(0);
    // Sınırsız iş açılır; tavan verilmediği için ücretli çağrıyı ağ geçidi onaya çevirir.
    const uncapped = await cli("photo", "new", project.id, "--prompt", "A chair");
    expect(uncapped.code, uncapped.fail).toBe(0);
    expect((await repo.listWorks(project.id))[0]?.input).not.toHaveProperty("budgetUsd");
    expect(lastGateway().generated[0]![1].budgetCapMicros).toBeUndefined();
  });

  it("resumes legacy uncapped photo work without a Zod error and without inventing a cap", async () => {
    const store = new FsAssetStore(join(dir, ".data", "assets"));
    const repo = new ProjectRepo(store);
    const project = await repo.create("Legacy uncapped");
    const work = await repo.createWork(project.id, "photo", { mode: "single", prompt: "A lamp" });

    const result = await cli("photo", "run", project.id, work.id);

    expect(result.code, result.fail).toBe(0);
    expect(result.fail).not.toContain("ZodError");
    expect(lastGateway().generated[0]![1].budgetCapMicros).toBeUndefined();
  });

  it("photo refuses to run a different work kind", async () => {
    const repo = new ProjectRepo(new FsAssetStore(join(dir, ".data", "assets")));
    const project = await repo.create("Wrong kind");
    const character = await repo.createWork(project.id, "character", { mode: "single", prompt: "valid" });
    expect((await cli("photo", "run", project.id, character.id)).fail).toBe("Bu iş fotoğraf işi değil");
    expect(fake.state.gateways.at(-1)?.generated ?? []).toHaveLength(0);
  });

  it("character CLI creates and lists shared records without generating images", async () => {
    const created = await cli("character", "create", "--name", "Mina", "--desc", "Short dark hair", "--distinctive", "blue jacket");
    expect(created.code).toBe(0);
    expect(JSON.parse(created.out)).toMatchObject({ name: "Mina", description: "Short dark hair", distinctive: ["blue jacket"] });
    const listed = await cli("character", "list");
    expect(JSON.parse(listed.out)).toHaveLength(1);
    expect(fake.state.gateways.at(-1)?.generated ?? []).toHaveLength(0);
    const defaulted = await cli("character", "create", "--name", "Ari", "--desc", "Green hat");
    expect(JSON.parse(defaulted.out).distinctive).toEqual([]);
  });

  it("character edit adı ve tarifi ayrı ayrı değiştirir", async () => {
    const { id } = JSON.parse((await cli("character", "create", "--name", "Mina", "--desc", "Short dark hair")).out) as { id: string };
    expect(JSON.parse((await cli("character", "edit", id, "--name", "Mina K")).out)).toMatchObject({ name: "Mina K", description: "Short dark hair" });
    expect(JSON.parse((await cli("character", "edit", id, "--desc", "")).out)).toMatchObject({ name: "Mina K", description: "" });
    expect((await cli("character", "edit", id)).fail).toContain("character edit <karakter>");
    expect((await cli("character", "edit")).fail).toContain("character edit <karakter>");
    expect((await cli("character", "edit", "yok", "--name", "A")).code).toBe(1);
  });

  it("character CLI validates a budgeted identity work and resumes an already completed work", async () => {
    const created = await cli("character", "create", "--name", "Mina", "--desc", "Short dark hair", "--distinctive", "blue jacket");
    const character = JSON.parse(created.out) as { id: string };
    const store = new FsAssetStore(join(dir, ".data", "assets"));
    const project = await new ProjectRepo(store).create("Identity CLI");
    const now = new Date().toISOString();
    const card = CharacterIdentityCard.parse({ id: "mina-card", characterId: character.id, views: { front: "front", side: "side", back: "back" },
      expressions: Array.from({ length: 4 }, (_, i) => ({ id: `e${i}`, label: `e${i}`, itemId: `e${i}` })),
      poses: Array.from({ length: 4 }, (_, i) => ({ id: `p${i}`, label: `p${i}`, itemId: `p${i}` })), status: "ready", createdAt: now, updatedAt: now });
    await new CharacterRepository(store).saveIdentityCard(character.id, card);
    const result = await cli("character", "new", project.id, "--character", character.id, "--budget", "2", "--only", "review");
    expect(result.code, result.fail).toBe(0);
    const work = JSON.parse(result.out) as { workId: string; done: Record<string, string> };
    expect(work.done).toMatchObject({ review: expect.any(String) });
    // Sınır verilmezse iş sınırsız kaydedilir; ücretli çağrı onay sorar.
    const unlimited = await cli("character", "new", project.id, "--character", character.id, "--only", "review");
    expect(unlimited.code, unlimited.fail).toBe(0);
    const unlimitedId = (JSON.parse(unlimited.out) as { workId: string }).workId;
    expect((await new ProjectRepo(store).getWork(project.id, unlimitedId))?.input.budgetUsd).toBeUndefined();
    const completed = await new ProjectRepo(store).createWork(project.id, "character", { characterId: character.id, budgetUsd: 2 });
    completed.done = Object.fromEntries(["brief", "identity", "references", "generate", "review"].map((stage) => [stage, now]));
    await new ProjectRepo(store).saveWork(completed);
    const resumed = await cli("character", "run", project.id, completed.id);
    expect(resumed.code).toBe(0);
    expect(fake.state.gateways.at(-1)?.generated).toHaveLength(0);
    expect((await new ProjectRepo(store).getWork(project.id, completed.id))?.input.budgetUsd).toBe(2);
    // Sonucu bilinmeyen çizim işareti yalnız açık bayrakla kalkar.
    completed.input = { ...completed.input, unknownDraws: { right: { jobId: "job-7", at: now } } };
    await new ProjectRepo(store).saveWork(completed);
    await cli("character", "run", project.id, completed.id);
    expect((await new ProjectRepo(store).getWork(project.id, completed.id))?.input.unknownDraws).toBeTruthy();
    await cli("character", "run", project.id, completed.id, "--retry-unknown");
    expect((await new ProjectRepo(store).getWork(project.id, completed.id))?.input.unknownDraws).toBeUndefined();
  });

  it("çizim karakterinde character new onaysız başlamaz; --photo-look ile başlar", async () => {
    const store = new FsAssetStore(join(dir, ".data", "assets"));
    const project = await new ProjectRepo(store).create("Çizim");
    const hex = "d1".padEnd(32, "0");
    const key = `library/vector/character/${hex}.svg`;
    await store.put(key, new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 10 10'><rect width='10' height='10'/></svg>"));
    await putJson(store, `${key}.json`, {
      realHeight: 1.7,
      identity: { name: "Evliya", description: "Turban", pack: "ottoman-miniature", artStyle: "gouache", lineStyle: "outline", episodes: [], bank: true },
      check: { kind: "character", name: "Evliya", guess: "a man", recognizable: 9, limbs: 9, passed: true, defects: [], attempts: 1, sources: [], refs: [] },
    });
    const id = (await new CharacterRepository(store).list()).find((c) => c.name === "Evliya")!.id;
    const refused = await cli("character", "new", project.id, "--character", id, "--budget", "1", "--slot", "right");
    expect(refused.code).toBe(1);
    expect(refused.fail).toContain("--photo-look drawing|realistic");
    expect(await new ProjectRepo(store).listWorks(project.id)).toEqual([]);
    const started = await cli("character", "new", project.id, "--character", id, "--budget", "1", "--slot", "right", "--photo-look", "drawing");
    expect(started.code, started.fail).toBe(0);
    expect((await new ProjectRepo(store).listWorks(project.id))[0]!.input).toMatchObject({ photoLook: "drawing", stylePackId: "ottoman-miniature" });
  });

  it("F6: character new --slot adım adım çizer; select, views, redraw, add-view, accept ve approve eylemleri", async () => {
    const store = new FsAssetStore(join(dir, ".data", "assets"));
    const repo = new ProjectRepo(store);
    const project = await repo.create("Adım adım");
    const characters = new CharacterRepository(store);
    const character = await characters.create({ name: "Mina", description: "Blue jacket" });
    const started = await cli("character", "new", project.id, "--character", character.id, "--budget", "5", "--slot", "right");
    expect(started.code, started.fail).toBe(0);
    const { workId, waitingFor } = JSON.parse(started.out) as { workId: string; waitingFor: string };
    expect(waitingFor).toBe("main");
    expect(fake.state.gateways.at(-1)?.generated).toHaveLength(2);
    const candidates = (await repo.getWork(project.id, workId))!.input.mainCandidates as string[];
    expect((await cli("character", "select", project.id, workId, "--item", "yok")).fail).toContain("adaylarından");
    // Ana resim yokken add-view reddedilir; eklenen kutu da kayda girmez.
    const early = await cli("character", "add-view", project.id, workId, "--label", "early");
    expect(early.code).toBe(1);
    expect((await repo.getWork(project.id, workId))!.input.customSlots).toBeUndefined();
    const selected = await cli("character", "select", project.id, workId, "--item", candidates[0]!);
    expect(selected.code, selected.fail).toBe(0);
    expect(JSON.parse(selected.out)).toMatchObject({ waitingFor: "review" });
    expect(fake.state.gateways.at(-1)?.generated).toHaveLength(1);
    const views = await cli("character", "views", project.id, workId, "--slot", "back");
    expect(JSON.parse(views.out)).toMatchObject({ waitingFor: "review" });
    const redraw = await cli("character", "redraw", project.id, workId, "--slot", "back", "--note", "arms down");
    expect(redraw.code, redraw.fail).toBe(0);
    expect(fake.state.gateways.at(-1)?.generated.map(([request]) => request.prompt)).toEqual([expect.stringContaining("Note from the user: arms down.")]);
    const added = await cli("character", "add-view", project.id, workId, "--label", "on horseback", "--desc", "in profile");
    expect(added.code, added.fail).toBe(0);
    expect((await characters.getIdentityCard(character.id))!.slots!.map((slot) => slot.slotId)).toContain("custom-1");
    const accepted = await cli("character", "accept", project.id, workId, "--slot", "back");
    const backId = (await characters.getIdentityCard(character.id))!.slots!.find((slot) => slot.slotId === "back")!.itemId;
    expect(JSON.parse(accepted.out)).toMatchObject({ workId, waitingFor: "review", accepted: { slotId: "back", itemId: backId } });
    expect((await cli("character", "accept", project.id, workId, "--slot", "back", "--item", "eski")).fail).toContain("başka bir resim");
    const approved = await cli("character", "approve", project.id, workId);
    expect(JSON.parse(approved.out)).toMatchObject({ done: { review: expect.any(String) } });
    expect((await characters.getIdentityCard(character.id))!.approvedAt).toBeTruthy();
    const main = await cli("character", "redraw", project.id, workId);
    expect(JSON.parse(main.out)).toMatchObject({ waitingFor: "main" });
    expect((await cli("character", "approve", project.id)).fail).toContain("character approve <proje> <iş>");
    expect((await cli("character", "approve", project.id, "yok")).fail).toContain("Karakter işi bulunamadı");
    const photo = await repo.createWork(project.id, "photo", { prompt: "x" });
    expect((await cli("character", "approve", project.id, photo.id)).fail).toContain("Karakter işi bulunamadı");
    // Bu işin kilidi tutuluyor: eylem uygulanmaz.
    const lock = await acquireLockForKey(store, `${project.id}/${workId}`, `projects/${project.id}/works/${workId}/lock`);
    expect((await cli("character", "approve", project.id, workId)).fail).toContain("şu an çalışıyor");
    // Görünümü kabul etmek yalnız kartı değiştirir: çizim sürerken de yapılır.
    const busyAccept = await cli("character", "accept", project.id, workId, "--slot", "back");
    expect(busyAccept.code, busyAccept.fail).toBe(0);
    await lock();
    // Aynı karakterin başka işi çalışıyor.
    const other = await repo.createWork(project.id, "character", { characterId: character.id });
    const otherLock = await acquireLockForKey(store, `${project.id}/${other.id}`, `projects/${project.id}/works/${other.id}/lock`);
    expect((await cli("character", "approve", project.id, workId)).fail).toContain("başka bir iş sürüyor");
    await otherLock();
    // Bozuk iş kilidi gizlenmez.
    await store.put(`projects/${project.id}/works/${workId}/lock`, new TextEncoder().encode("{"));
    expect((await cli("character", "approve", project.id, workId)).code).toBe(1);
  });

  it("PR 64 incelemesi: aynı karakter için başka bir iş sürerken character new / run başlamaz", async () => {
    const store = new FsAssetStore(join(dir, ".data", "assets"));
    const repo = new ProjectRepo(store);
    const project = await repo.create("Çakışma");
    const character = await new CharacterRepository(store).create({ name: "Mina", description: "Blue jacket" });
    const running = await repo.createWork(project.id, "character", { characterId: character.id, budgetUsd: 1 });
    const release = await acquireLockForKey(store, `${project.id}/${running.id}`, `projects/${project.id}/works/${running.id}/lock`);
    expect((await cli("character", "new", project.id, "--character", character.id, "--budget", "1")).fail).toContain("başka bir iş sürüyor");
    const second = await repo.createWork(project.id, "character", { characterId: character.id, budgetUsd: 1 });
    expect((await cli("character", "run", project.id, second.id)).fail).toContain("başka bir iş sürüyor");
    await release();
  });

  it("PR 65 incelemesi: character komutu karakter çalıştırma kilidini tutar ve bırakır", async () => {
    const store = new FsAssetStore(join(dir, ".data", "assets"));
    const repo = new ProjectRepo(store);
    const project = await repo.create("Çalıştırma kilidi");
    const character = await new CharacterRepository(store).create({ name: "Mina", description: "Blue jacket" });
    const key = `characters/${character.id}/run.lock`;
    // Canlı çalıştırma kilidi (aynı anda verilen ikinci komut) iş açmadan reddedilir.
    const release = await acquireLockForKey(store, `character-${character.id}`, key);
    expect((await cli("character", "new", project.id, "--character", character.id, "--budget", "1")).fail).toContain("başka bir iş sürüyor");
    expect(await repo.listWorks(project.id)).toHaveLength(0);
    await release();
    // Kilit bırakılınca komut çalışır, bitince kilidi yine bırakır (ikinci komut da geçer).
    expect((await cli("character", "new", project.id, "--character", character.id, "--budget", "1")).code).toBe(0);
    expect((await cli("character", "new", project.id, "--character", character.id, "--budget", "1")).code).toBe(0);
    // Bozuk kilit dosyası "meşgul" diye gizlenmez, olduğu gibi bildirilir.
    await store.put(key, new TextEncoder().encode("{"));
    expect((await cli("character", "new", project.id, "--character", character.id, "--budget", "1")).code).toBe(1);
  });

  it("rejects incomplete character commands and work of another kind", async () => {
    const store = new FsAssetStore(join(dir, ".data", "assets"));
    const repo = new ProjectRepo(store);
    const project = await repo.create("Invalid character CLI");
    const character = await new CharacterRepository(store).create({ name: "Mina", description: "Blue jacket" });
    expect((await cli("character", "run", project.id)).code).toBe(1);
    expect((await cli("character", "unknown")).code).toBe(1);
    const photo = await repo.createWork(project.id, "photo", { mode: "single", prompt: "x", budgetUsd: 1 });
    expect((await cli("character", "run", project.id, photo.id)).fail).toContain("Karakter işi bulunamadı");
    expect(fake.state.gateways.at(-1)?.generated ?? []).toHaveLength(0);
  });

  it("photo variations accept size, provider, budget and batch-prompt options", async () => {
    const project = await new ProjectRepo(new FsAssetStore(join(dir, ".data", "assets"))).create("Options");
    const result = await cli("photo", "new", project.id, "--mode", "variations", "--prompt", "A kite", "--count", "2", "--budget", "1", "--provider", "fake:image");
    expect(result.code).toBe(0);
    expect(lastGateway().generated).toHaveLength(2);
    expect(lastGateway().generated[0]![1]).toMatchObject({ budgetCapMicros: 1_000_000, policy: { allow: ["fake:image"] } });
    const batch = await cli("photo", "new", project.id, "--mode", "batch", "--batch-prompt", "A kite", "--batch-prompt", "A boat", "--budget", "1");
    expect(batch.code).toBe(0);
    expect(lastGateway().generated.map(([request]) => request.prompt)).toEqual(["A kite", "A boat"]);
  });

  it("model3d CLI creates a GLB model waiting for preview approval, supports approve and run, and validates errors", async () => {
    const store = new FsAssetStore(join(dir, ".data", "assets"));
    const repo = new ProjectRepo(store);
    const project = await repo.create("3D CLI");

    const created = await cli("model3d", "new", project.id, "--prompt", "Wooden chest", "--style-pack", STYLE_PACKS[0]!.id);
    expect(created.code).toBe(0);
    const parsed = JSON.parse(created.out) as { workId: string; waitingFor: string; output: { fileKey: string } };
    expect(parsed.waitingFor).toBe("preview");
    expect(parsed.output.fileKey).toMatch(/^gallery\/blobs\/[a-f0-9]{64}\.glb$/);
    expect(await listGallery(store, { kind: "model3d", projectId: project.id })).toHaveLength(1);
    expect((await repo.getWork(project.id, parsed.workId))?.input.model3dRecipe).toMatchObject({ summary: "Fake 3D chest" });

    const approved = await cli("model3d", "approve", project.id, parsed.workId);
    expect(approved.code).toBe(0);
    expect(JSON.parse(approved.out)).toMatchObject({ done: { plan: expect.any(String), build: expect.any(String), review: expect.any(String) } });
    // Zaten onaylı işte approve tekrar çalışınca mevcut onay korunur.
    expect((await cli("model3d", "approve", project.id, parsed.workId)).code).toBe(0);

    const autoApproved = await cli("model3d", "new", project.id, "--prompt", "Simple chair", "--approve");
    expect(autoApproved.code).toBe(0);
    expect(JSON.parse(autoApproved.out)).toMatchObject({ done: { review: expect.any(String) } });

    const stored = await repo.createWork(project.id, "model3d", { prompt: "Bench" });
    const resumed = await cli("model3d", "run", project.id, stored.id);
    expect(resumed.code).toBe(0);

    expect((await cli("model3d", "new")).fail).toBe("Kullanım: model3d new <proje> --prompt ...");
    expect((await cli("model3d", "run", project.id)).fail).toBe("Kullanım: model3d run <proje> <iş>");
    expect((await cli("model3d", "approve", project.id)).fail).toBe("Kullanım: model3d approve <proje> <iş>");
    expect((await cli("model3d", "unknown")).fail).toBe("Kullanım: model3d new <proje> ... | model3d run <proje> <iş> | model3d approve <proje> <iş>");
    expect((await cli("model3d", "run", project.id, "missing")).fail).toBe("3D model işi bulunamadı: missing");
    const other = await repo.createWork(project.id, "photo", { mode: "single", prompt: "x", budgetUsd: 1 });
    expect((await cli("model3d", "run", project.id, other.id)).fail).toBe("Bu iş 3D model işi değil");
  });

  it("plan para harcamadan sıralamayı gösterir; referanslı görsellerde i2i_multiref seçer ve aday yoksa söyler", async () => {
    const empty = await cli("plan", "--cap", "t2i");
    expect(empty.out).toBe("Uygun sağlayıcı yok.");
    fake.state.planResult = [
      { adapter: { id: "fal:a" }, estimateMicros: 40_000, score: 12.345 },
      { adapter: { id: "fal:b" }, estimateMicros: 1_000_000, score: 1 },
    ];
    const r = await cli("plan", "--cap", "tts", "--text", "merhaba", "--voice", "v1", "--tier", "premium", "--budget", "5", "--provider", "fal:a", "--no-local");
    expect(r.out.split("\n")).toEqual([expect.stringMatching(/^1\. fal:a\s+~\$0\.0400\s+skor=12\.35$/), expect.stringMatching(/^2\. fal:b\s+~\$1\.00\s+skor=1\.00$/)]);
    const [req, policy] = lastGateway().planned[0]!;
    expect(req).toMatchObject({ capability: "tts", text: "merhaba", voiceId: "v1", quality: "standard", providerId: "fal:a" });
    expect(policy).toEqual({ tier: "premium", useLocal: false, allow: ["fal:a"] });
    expect(lastGateway().generated).toHaveLength(0);

    writeFileSync(join(dir, "ref.png"), new Uint8Array([7, 8]));
    const refPlan = await cli("plan", "--cap", "t2i", "--ref", "ref.png", "--prompt", "portrait");
    expect(refPlan.code).toBe(0);
    expect(lastGateway().planned[0]![0]).toMatchObject({
      capability: "i2i_multiref",
      refs: [{ role: "character", mimeType: "image/png" }],
    });
    expect(lastGateway().generated).toHaveLength(0);
  });

  it("photo dry-run estimates without creating works or calling providers, using i2i_multiref with references", async () => {
    const store = new FsAssetStore(join(dir, ".data", "assets"));
    const repo = new ProjectRepo(store);
    const project = await repo.create("Photo dry run");
    fake.state.planResult = [{ adapter: { id: "fake:i2i" }, estimateMicros: 30_000, score: 1 }];
    const withRef = await cli("photo", "new", project.id, "--prompt", "Hero portrait", "--ref", "item-1", "--mode", "variations", "--count", "3", "--dry-run");
    expect(withRef.code).toBe(0);
    expect(JSON.parse(withRef.out)).toMatchObject({ capability: "i2i_multiref", count: 3, estimateMicroUsd: 90_000 });
    expect(lastGateway().planned[0]![0]).toMatchObject({ capability: "i2i_multiref", refs: [{ role: "character" }] });
    expect(lastGateway().generated).toHaveLength(0);
    expect(await repo.listWorks(project.id)).toEqual([]);

    const withChar = await cli("photo", "new", project.id, "--mode", "batch", "--batch-prompt", "One", "--batch-prompt", "Two", "--character", "mina", "--dry-run");
    expect(withChar.code).toBe(0);
    expect(JSON.parse(withChar.out)).toMatchObject({ capability: "i2i_multiref", count: 2, estimateMicroUsd: 60_000 });

    fake.state.planResult = [];
    const noRef = await cli("photo", "new", project.id, "--prompt", "Plain chair", "--provider", "fake:t2i", "--dry-run");
    expect(noRef.code).toBe(0);
    expect(JSON.parse(noRef.out)).toMatchObject({ capability: "t2i", count: 1, estimateMicroUsd: null });
    expect(lastGateway().planned[0]![0]).toMatchObject({ capability: "t2i" });
    expect(lastGateway().planned[0]![1]).toMatchObject({ allow: ["fake:t2i"] });
    expect(lastGateway().generated).toHaveLength(0);
  });

  it("image: referanssız t2i, referanslı i2i_multiref; sonuç JSON olarak basılır", async () => {
    const r = await cli("image", "--prompt", "kedi", "--negative", "köpek", "--aspect", "9:16", "--seed", "7", "--quality", "hero", "--no-cache");
    expect(r.code).toBe(0);
    expect(JSON.parse(r.out)).toEqual({ provider: "fake:p", cost: "$1.25", cacheHit: false, files: ["assets/x.png"] });
    const [req, run] = lastGateway().generated[0]!;
    expect(req).toMatchObject({ capability: "t2i", prompt: "kedi", negativePrompt: "köpek", aspectRatio: "9:16", seed: 7, quality: "hero", refs: [] });
    expect(run).toMatchObject({ stage: "cli:image", noCache: true, policy: { tier: "economy", useLocal: true } });
    expect(run.budgetCapMicros).toBeUndefined();
    expect(r.err).toContain("· ağ geçidi günlüğü");

    writeFileSync(join(dir, "a.PNG"), new Uint8Array([1, 2]));
    writeFileSync(join(dir, "b.jpeg"), new Uint8Array([3]));
    await cli("image", "--prompt", "x", "--ref", "a.PNG", "--ref", "b.jpeg");
    const [refReq] = lastGateway().generated[0]!;
    expect(refReq.capability).toBe("i2i_multiref");
    expect(refReq.refs?.map((r) => [r.role, r.mimeType, [...r.bytes]])).toEqual([
      ["character", "image/png", [1, 2]],
      ["character", "image/jpeg", [3]],
    ]);
  });

  it("video: --image zorunlu; tek kareyle i2v, son kareyle first_last_frame", async () => {
    const missing = await cli("video", "--prompt", "x");
    expect(missing.code).toBe(1);
    expect(missing.fail).toBe("--image gerekli");
    writeFileSync(join(dir, "f.webp"), new Uint8Array([1]));
    writeFileSync(join(dir, "l.png"), new Uint8Array([2]));
    await cli("video", "--image", "f.webp", "--duration", "5");
    expect(lastGateway().generated[0]![0]).toMatchObject({ capability: "i2v", durationSec: 5, refs: [{ role: "first_frame", mimeType: "image/webp" }] });
    await cli("video", "--image", "f.webp", "--last", "l.png");
    expect(lastGateway().generated[0]![0]).toMatchObject({ capability: "first_last_frame", refs: [{ role: "first_frame" }, { role: "last_frame", mimeType: "image/png" }] });
  });

  it("desteklenmeyen dosya türü hata", async () => {
    writeFileSync(join(dir, "x.gif"), new Uint8Array([1]));
    const r = await cli("image", "--ref", "x.gif");
    expect(r.code).toBe(1);
    expect(r.fail).toBe("Desteklenmeyen dosya türü: x.gif");
  });

  it("tts metin ister; sfx ve music; bütçe tavanı bölümle birlikte", async () => {
    expect((await cli("tts")).fail).toBe("--text gerekli");
    const tts = await cli("tts", "--text", "merhaba", "--voice", "v", "--lang", "tr", "--episode", "e1", "--budget", "2,5");
    expect(JSON.parse(tts.out).words).toBe(2);
    expect(lastGateway().generated[0]).toEqual([
      expect.objectContaining({ capability: "tts", text: "merhaba", voiceId: "v", language: "tr" }),
      expect.objectContaining({ episodeId: "e1", budgetCapMicros: 2_500_000, stage: "cli:tts" }),
    ]);
    await cli("sfx", "--prompt", "kapı", "--duration", "3");
    expect(lastGateway().generated[0]![0]).toMatchObject({ capability: "sfx", durationSec: 3 });
    await cli("music", "--prompt", "neşeli");
    expect(lastGateway().generated[0]![0]).toMatchObject({ capability: "music" });
  });

  it("bölümsüz --budget çağrı sınırıdır; geçersiz bütçe reddedilir", async () => {
    const noEp = await cli("sfx", "--prompt", "kapı", "--budget", "3");
    expect(noEp.code, noEp.fail).toBe(0);
    expect(lastGateway().generated[0]![1].budgetCapMicros).toBe(3_000_000);
    expect((await cli("sfx", "--budget", "$5", "--episode", "e1")).fail).toBe("--budget pozitif bir sayı olmalı (ör. 2.5)");
  });

  it("bilinmeyen komut yardımla birlikte hata", async () => {
    const r = await cli("uç");
    expect(r.code).toBe(1);
    expect(r.err).toContain("Bilinmeyen komut: uç");
    expect(r.err).toContain("Kullanım:");
  });
});

describe("çıkış", () => {
  it("process.exitCode korunur", async () => {
    process.exitCode = 3;
    try {
      expect((await cli("styles")).code).toBe(3);
    } finally {
      process.exitCode = undefined;
    }
  });

  it("Error olmayan hata olduğu gibi basılır", async () => {
    episodeMod.renderDemo.mockRejectedValueOnce("düz metin hata" as never);
    const r = await cli("render-demo");
    expect(r.code).toBe(1);
    expect(r.fail).toBe("düz metin hata");
  });
});

describe("bank --models", () => {
  it("ajan modeli seçimini bu çizim için ajan bağımlılıklarına verir; bozuk veya bilinmeyen rol hata", async () => {
    mkdirSync(join(dir, ".data"), { recursive: true });
    await cli("bank", "--models", JSON.stringify({ "asset-gate": "claude-haiku-5-5" }));
    expect((fake.state.pipelines.at(-1) as { agentDeps: { models?: unknown } }).agentDeps.models).toEqual({ "asset-gate": "claude-haiku-5-5" });
    expect((await cli("bank", "--models", "{bozuk")).code).not.toBe(0);
    expect((await cli("bank", "--models", JSON.stringify({ yok: "x" }))).code).not.toBe(0);
  });
});

describe("fiyatı bilinmeyen harcama ve bölüm sınırı", () => {
  it("cost fiyat bildirmeyen çağrıyı tutar diye yazmaz", async () => {
    mkdirSync(join(dir, ".data"));
    writeFileSync(join(dir, ".data", "ledger.jsonl"), JSON.stringify({ at: "t", providerId: "omni:x", capability: "t2i", estimateMicros: 0, cacheHit: false, requestHash: "h", priceKnown: false }) + "\n");
    const r = await cli("cost");
    expect(r.out).toMatch(/omni:x.*fiyat bildirmiyor/);
    expect(r.out).not.toContain("$0.00");
  });

  it("--episode verilip --budget verilmeyince bölümün sınırı kullanılır; bölüm okunamazsa sınır yok", async () => {
    const { EpisodeRepo } = await import("@ys/pipeline");
    await new EpisodeRepo(new FsAssetStore(join(dir, ".data", "assets"))).save({ id: "lim", createdAt: "t", input: { topic: "x", lang: "tr", targetSec: 60, width: 1920, height: 1080, fps: 30, tier: "economy", aiClipRatio: 0, budgetUsd: 2 }, done: {}, approvals: {}, agentCostUsd: 0 } as never);
    expect((await cli("image", "--prompt", "x", "--episode", "lim")).code).toBe(0);
    expect(lastGateway().generated[0]![1].budgetCapMicros).toBe(2_000_000);
    expect((await cli("image", "--prompt", "x", "--episode", "yok")).code).toBe(0);
    expect(lastGateway().generated[0]![1].budgetCapMicros).toBeUndefined();
  });

  it("--episode ile bölümün harcama onayı kullanılır: tavan onayın tavanıdır", async () => {
    const { EpisodeRepo } = await import("@ys/pipeline");
    await new EpisodeRepo(new FsAssetStore(join(dir, ".data", "assets"))).save({ id: "ok", createdAt: "t", input: { topic: "x", lang: "tr", targetSec: 60, width: 1920, height: 1080, fps: 30, tier: "economy", aiClipRatio: 0 }, done: {}, approvals: {}, agentCostUsd: 0, costApproval: { at: "t", usd: 2, spentUsd: 1 } } as never);
    expect((await cli("image", "--prompt", "x", "--episode", "ok")).code).toBe(0);
    const options = lastGateway().generated[0]![1];
    expect(options.budgetCapMicros).toBeUndefined();
    expect(options.approvalCapMicros).toBe(3_500_000);
  });

  it("hareket notlu bölümde tek klip komutu ilk onayla ücretli klip çağıramaz; klip onayı ya da sınır varsa çağırır", async () => {
    const { EpisodeRepo } = await import("@ys/pipeline");
    const repo = new EpisodeRepo(new FsAssetStore(join(dir, ".data", "assets")));
    const save = (id: string, costApproval: object, input: object = {}) => repo.save({ id, createdAt: "t", input: { topic: "x", lang: "tr", targetSec: 60, width: 1920, height: 1080, fps: 30, tier: "economy", aiClipRatio: 0.2, motionBrief: "yalnız yolculuk", ...input }, done: {}, approvals: {}, agentCostUsd: 0, costApproval } as never);
    const first = { at: "t", usd: 2, spentUsd: 1 };
    await save("not", first);
    await save("klip", { ...first, clips: true });
    await save("sinir", first, { budgetUsd: 4 });
    writeFileSync(join(dir, "kare.png"), "x");
    const limits = async (command: string, id: string, ...more: string[]) => {
      expect((await cli(command, "--prompt", "x", "--image", "kare.png", "--episode", id, ...more)).code).toBe(0);
      const { budgetCapMicros, approvalCapMicros } = lastGateway().generated[0]![1];
      return { budgetCapMicros, approvalCapMicros };
    };
    expect(await limits("video", "not")).toEqual({});
    expect(await limits("image", "not")).toEqual({ approvalCapMicros: 3_500_000 });
    expect(await limits("video", "klip")).toEqual({ approvalCapMicros: 3_500_000 });
    expect(await limits("video", "sinir")).toEqual({ budgetCapMicros: 4_000_000 });
    expect(await limits("video", "not", "--budget", "1")).toEqual({ budgetCapMicros: 1_000_000 });
  });

  it("onay gerektiren tek çağrı --budget yolunu söyler", async () => {
    const { CostApprovalRequiredError } = await import("@ys/media-gateway");
    fake.state.generateError = new CostApprovalRequiredError("fake:p", "t2i", 200_000, 0, undefined, []);
    const r = await cli("image", "--prompt", "x");
    expect(r.code).toBe(1);
    expect(r.err).toContain("--budget <USD>");
  });

  it("fiyat bildirmeyen servis --allow-unpriced ister; verilen ad ağ geçidine geçer", async () => {
    const { CostApprovalRequiredError } = await import("@ys/media-gateway");
    fake.state.generateError = new CostApprovalRequiredError("omni:x", "t2i", 0, 0, undefined, ["omni:x"]);
    const stopped = await cli("image", "--prompt", "x", "--budget", "1");
    expect(stopped.code).toBe(1);
    expect(stopped.err).toContain("--allow-unpriced omni:x");
    fake.state.generateError = undefined;
    expect((await cli("image", "--prompt", "x", "--allow-unpriced", "omni:x")).code).toBe(0);
    expect(lastGateway().generated[0]![1]).toMatchObject({ approvedUnpriced: ["omni:x"] });
  });

  it("dry-run ve sonuç fiyatı bilinmeyen serviste sayı yazmaz", async () => {
    const project = await new ProjectRepo(new FsAssetStore(join(dir, ".data", "assets"))).create("Unpriced");
    fake.state.planResult = [{ adapter: { id: "omni:x", price: { unit: "unknown" } } as { id: string }, estimateMicros: 0, score: 1 }];
    for (const args of [["photo", "new", project.id, "--prompt", "A chair", "--dry-run"], ["game-asset", "new", project.id, "--asset-name", "Potion", "--style", "pixel art", "--dry-run"]]) {
      const r = await cli(...args);
      expect(r.code, r.fail).toBe(0);
      expect(JSON.parse(r.out)).toMatchObject({ estimateMicroUsd: null, priceKnown: false, providers: [{ perItemMicroUsd: null }] });
    }
    fake.state.imageBytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAE0lEQVQImWP4z8DAAMIQguH/fwAo6QT8hsFn7wAAAABJRU5ErkJggg==", "base64");
    fake.state.generateExtra = { costMicros: 0, priceKnown: false };
    const made = await cli("game-asset", "new", project.id, "--asset-name", "Potion", "--style", "pixel art", "--max-cost-usd", "5");
    expect(JSON.parse(made.out).paidImageCostMicroUsd).toBeNull();
  });
});

describe("series", () => {
  it("komut deposundaki serileri listeler", async () => {
    const r = await cli("series", "list");
    expect(r.code).toBe(0);
    expect(r.out).toBe("");
  });
});

describe("project ve backup", () => {
  const store = () => new FsAssetStore(join(dir, ".data", "assets"));

  it("project list sistem ve silinmiş projeleri göstermez", async () => {
    const repo = new ProjectRepo(store());
    const live = await repo.create("Canlı");
    const gone = await repo.create("Silinen");
    await putJson(store(), `projects/${gone.id}/project.json`, { ...gone, deletedAt: "2026-12-22T00:00:00.000Z" });
    await putJson(store(), "projects/projesiz/project.json", { id: "projesiz", name: "Projesiz", kind: "inbox", createdAt: gone.createdAt, updatedAt: gone.createdAt });
    const r = await cli("project", "list");
    expect(r.code).toBe(0);
    expect(r.out).toBe(`${live.id}  Canlı`);
    expect(fake.state.gateways).toEqual([]);
  });

  it("project link ve unlink yalnız üyeliği değiştirir", async () => {
    const repo = new ProjectRepo(store());
    const a = await repo.create("Bir");
    const b = await repo.create("İki");
    const work = await repo.createWork(a.id, "photo", { prompt: "Sokak", budgetUsd: 1 });
    const linked = await cli("project", "link", b.id, "--work", work.id);
    expect(linked.code).toBe(0);
    expect(linked.out).toContain(`work ${work.id}: `);
    expect(linked.out).toContain(b.id);
    const unlinked = await cli("project", "unlink", a.id, "--work", work.id);
    expect(unlinked.out).toBe(`work ${work.id}: ${b.id}`);
    expect((await cli("project", "unlink", b.id, "--work", work.id)).out).toBe(`work ${work.id}: projesiz`);
    expect(await repo.getWork(a.id, work.id)).not.toBeNull();
    // Karakter ve çıktı hedefleri de geçer; bulunmayanlar hata verir.
    expect((await cli("project", "link", b.id, "--item", "yok")).code).toBe(1);
    expect((await cli("project", "link", b.id, "--character", "yok")).code).toBe(1);
    expect((await cli("project", "link", b.id)).fail).toContain("En az bir --work");
    expect((await cli("project", "link")).fail).toContain("Kullanım: project");
    expect((await cli("project", "rename", b.id)).code).toBe(1);
  });

  it("project delete --mode olmadan hiçbir şey silmez ve iki seçeneği yazar", async () => {
    const repo = new ProjectRepo(store());
    const project = await repo.create("Osmanlı");
    const work = await repo.createWork(project.id, "photo", { prompt: "Sokak", budgetUsd: 1 });
    for (const mode of [[], ["--mode", "hepsi"]]) {
      const r = await cli("project", "delete", project.id, ...mode);
      expect(r.code).toBe(1);
      expect(r.out).toContain("hiçbir şey silinmedi");
      expect(r.out).toContain("--mode keep        1 üretim silinmez");
      expect(r.out).toContain("--mode with-works  1 üretim kalıcı olarak silinir, 0 üretim");
      expect((await repo.get(project.id))?.deletedAt).toBeUndefined();
      expect(await repo.getWork(project.id, work.id)).not.toBeNull();
    }
    expect((await cli("project", "delete", "yok")).fail).toContain("Proje bulunamadı");
    const kept = await cli("project", "delete", project.id, "--mode", "keep");
    expect(kept.out).toBe("Proje silindi; 1 üretim korundu.");
    expect((await repo.get(project.id))?.deletedAt).toBeDefined();
    expect(await repo.getWork(project.id, work.id)).not.toBeNull();
    expect((await cli("project", "delete", project.id, "--mode", "keep")).code).toBe(1);
  });

  it("project delete --mode with-works siler; çalışan video varken durur", async () => {
    const repo = new ProjectRepo(store());
    const project = await repo.create("Silinecek");
    await repo.createWork(project.id, "video", { episodeId: "2026-calisan-000000", preset: "youtube", characterIds: [] });
    await putJson(store(), "episodes/2026-calisan-000000/state.json", {
      id: "2026-calisan-000000", createdAt: "2026-12-22T00:00:00.000Z", input: { topic: "t", lang: "tr", targetSec: 60, tier: "economy", aiClipRatio: 0, budgetUsd: 1, width: 1920, height: 1080, fps: 30 },
      done: {}, approved: {}, stats: { story: { startedAt: new Date().toISOString() } }, heartbeatAt: new Date().toISOString(), activity: [{ at: new Date().toISOString(), message: "…" }],
    });
    const busy = await cli("project", "delete", project.id, "--mode", "with-works");
    expect(busy.code).toBe(1);
    expect((await repo.get(project.id))?.deletedAt).toBeUndefined();
    await putJson(store(), "episodes/2026-calisan-000000/state.json", {
      id: "2026-calisan-000000", createdAt: "2026-12-22T00:00:00.000Z", input: { topic: "t", lang: "tr", targetSec: 60, tier: "economy", aiClipRatio: 0, budgetUsd: 1, width: 1920, height: 1080, fps: 30 }, done: {},
    });
    const done = await cli("project", "delete", project.id, "--mode", "with-works");
    expect(done.out).toContain("1 üretim silindi, 0 üretim");
    expect(await repo.get(project.id)).toBeNull();
    expect(await store().list("episodes/2026-calisan-000000/")).toEqual([]);
  });

  it("backup kayıtları .data/backups altına yazar ve alınmayanları söyler", async () => {
    await putJson(store(), "settings/routing.json", { a: 1 });
    await store().put("settings/secrets.json", new TextEncoder().encode("gizli"));
    await store().put("gallery/items/g.png", new Uint8Array([1]));
    const r = await cli("backup");
    expect(r.code).toBe(0);
    expect(r.out).toContain("1 dosya");
    expect(r.out).toContain("görsel/ses/video/3D dosyaları (1 dosya)");
    expect(readdirSync(join(dir, ".data", "backups")).filter((name) => name.endsWith(".tar.gz"))).toHaveLength(1);
    expect(fake.state.gateways).toEqual([]);
  });
});

it("log reads redacted attempts without constructing a gateway and preserves legacy jobs", async () => {
  const store = new FsAssetStore(join(dir, ".data", "assets"));
  await putJson(store, "episodes/old/state.json", { id: "old", activity: [{ at: "t", level: "info", msg: "old run" }] });
  expect(JSON.parse((await cli("log", "old")).out)).toMatchObject({ attempts: null, activity: [{ msg: "old run" }] });
  await putJson(store, "episodes/old/attempts.json", [
    { id: "x", stage: "script", outcome: "failed", raw: "Bearer hidden-log-token prompt: hidden-log-prompt" },
    { id: "y", stage: "script", outcome: "ok" },
  ]);
  const filtered = await cli("log", "old", "--errors");
  expect(filtered.code).toBe(0);
  expect(JSON.parse(filtered.out).attempts).toMatchObject([{ id: "x", raw: "Bearer [gizli]" }]);
  expect(filtered.out).not.toMatch(/hidden-log-token|hidden-log-prompt/);
  expect((await cli("log", "missing")).code).toBe(1);
  expect((await cli("log")).code).toBe(1);
  expect(fake.state.gateways).toHaveLength(0);
});
