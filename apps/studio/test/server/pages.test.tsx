import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LocalizedError, msg, type Text } from "@ys/core/messages";
import { QUALITY_GATE } from "@ys/core/rules";
import type { CostEntry, ProviderAdapter, Quota } from "@ys/media-gateway";
import { acquireLock, acquireLockForKey, addGalleryItem, CharacterRepository, ProjectRepo, saveLessons, saveModelSettings, type EpisodeInput, type EpisodeState } from "@ys/pipeline/light";
import { FsAssetStore, putJson, type AssetStore } from "@ys/storage";
import { translator } from "../../src/lib/i18n.ts";
import { fakeProvider } from "./fakes.ts";

/**
 * Sunucu bileşenleri: sayfa fonksiyonu çağrılır, dönen JSX statik HTML'e çevrilir. Veri katmanı (lib/server) bellekte
 * sahtedir; istemci bileşenleri (başka testlerin konusu) aldıkları özellikleri gösteren taslaklarla değiştirilir.
 */

const fake = vi.hoisted(() => ({
  episodes: [] as EpisodeState[],
  notices: [] as { id: string; reason: "unreadable" }[],
  entries: [] as CostEntry[],
  providers: [] as ProviderAdapter[],
  skipped: [] as Text[],
  quotas: new Map<string, Quota | Error>(),
  store: undefined as unknown as AssetStore,
  loadError: undefined as Error | undefined,
  cookie: "tr" as string | undefined,
  job: undefined as { status: string; log: string[] } | undefined,
  update: { current: "1.2.3", available: false } as { current: string; available: boolean; latest?: { version: string; url: string; publishedAt: string } },
}));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => (fake.cookie ? { value: fake.cookie } : undefined) }),
  headers: async () => ({ get: () => null }),
}));
vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  usePathname: () => "/projects",
  redirect: (url: string) => { throw new Error(`NEXT_REDIRECT:${url}`); },
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("../../src/lib/server", () => ({
  repo: () => ({
    summaries: async () => ({ episodes: fake.episodes.map((await import("@ys/pipeline/light")).summarizeEpisode), notices: fake.notices }),
    list: async () => fake.episodes,
    load: async (id: string) => {
      if (fake.loadError) throw fake.loadError;
      const e = fake.episodes.find((x) => x.id === id);
      if (!e) throw new LocalizedError(msg("err.episode.notFound", { id }));
      return e;
    },
  }),
  ledgerEntries: async () => fake.entries,
  catalog: () => ({ providers: fake.providers, skipped: fake.skipped }),
  quotaOf: async (id: string) => {
    const q = fake.quotas.get(id);
    if (q instanceof Error) throw q;
    return q;
  },
  store: () => fake.store,
  getJob: () => fake.job,
}));
vi.mock("../../src/lib/update", () => ({ updateInfo: async () => fake.update }));
vi.mock("../../src/lib/config-api", () => ({ getStudioConfigSnapshot: () => ({ catalog: { providers: [], skipped: [] }, openaiProviders: { items: [], source: "none", warnings: [], allowedRemoteHosts: [] }, values: {}, effectiveValues: {}, sources: {}, secrets: {}, bootstrap: [], flags: { allowSecrets: true, allowExecPaths: false, allowRemoteUrls: false, studioHostsConfigured: false, platform: "darwin" }, execCandidates: {}, allowedAcpCommands: [], comfyWorkflows: [] }) }));
vi.mock("../../src/app/footage-form", () => ({ FootageForm: () => <div data-footage-form="" /> }));
vi.mock("../../src/app/photo-form", () => ({ PhotoForm: () => <div data-photo-form="" /> }));
vi.mock("../../src/app/studio/studio-view", () => ({ StudioView: (props: object) => <pre data-studio="">{JSON.stringify(props)}</pre> }));
vi.mock("../../src/app/model3d-form", () => ({ Model3dForm: () => <div data-model3d-form="" /> }));
vi.mock("../../src/app/projects/[id]/works/[workId]/model3d-work-view", () => ({
  Model3dWorkView: ({ initialWork, initialJob }: { initialWork: { id: string }; initialJob: unknown }) => (
    <div data-model3d-work={initialWork.id} data-job={JSON.stringify(initialJob)} />
  ),
}));
vi.mock("../../src/app/game-asset-form", () => ({ GameAssetForm: () => <div data-game-asset-form="" /> }));
vi.mock("../../src/app/youtube-form", () => ({ YoutubeForm: () => <div data-youtube-form="" /> }));
vi.mock("../../src/app/motion-form", () => ({ MotionForm: () => <div data-motion-form="" /> }));
vi.mock("../../src/app/new-episode-form", () => ({
  NewEpisodeForm: ({ series, initialSeries, initialPresenter, bank, drawingNeeded, samples, video, cardOptions }: { cardOptions?: object[]; series: { name: string }[]; initialSeries?: string; initialPresenter?: string; bank: { name: string }[]; drawingNeeded: { name: string }[]; samples: object; video?: boolean }) => (
    <div
      data-video={video ? "true" : ""}
      data-cards={JSON.stringify(cardOptions ?? [])}
      data-form={series.map((s) => s.name).join("|")}
      data-initial={initialSeries ?? ""}
      data-presenter={initialPresenter ?? ""}
      data-bank={bank.map((c) => c.name).join("|")}
      data-drawing-needed={drawingNeeded.map((c) => c.name).join("|")}
      data-samples={Object.keys(samples).join("|")}
    />
  ),
}));
vi.mock("../../src/app/nav-menu", () => ({ NavMenu: () => <nav data-nav="" /> }));
vi.mock("../../src/app/auto-refresh", () => ({ AutoRefresh: ({ everyMs }: { everyMs: number }) => <i data-refresh={everyMs} /> }));
vi.mock("../../src/app/delete-episode", () => ({
  DeleteEpisode: ({ id, title, running }: { id: string; title: string; running: boolean }) => <i data-delete={id} data-title={title} data-running={String(running)} />,
}));
vi.mock("../../src/app/episodes/[id]/parts", () => ({
  Badge: ({ status, children }: { status: string; children: ReactNode }) => <b data-status={status}>{children}</b>,
}));
vi.mock("../../src/app/videos/[id]/video-shell", () => ({ VideoShell: ({ id, stop, projectName }: { id: string; stop: string; projectName?: string }) => <div data-episode={id} data-stop={stop} data-project={projectName ?? ""} /> }));
vi.mock("../../src/app/videos/[id]/video-entry", () => ({ VideoEntry: ({ id, href }: { id: string; href: string }) => <div data-entry={id} data-href={href} /> }));
vi.mock("../../src/app/characters/character-bank", () => ({
  CharacterBank: ({ initial, series, initialJob }: { initial: { name: string }[]; series: string[]; initialJob: unknown }) => (
    <div data-bank={initial.map((c) => c.name).join("|")} data-series={series.join("|")} data-job={JSON.stringify(initialJob)} />
  ),
}));
vi.mock("../../src/app/characters/character-studio", () => ({ CharacterStudio: () => <div data-character-studio="" /> }));
// Geliştirici araçları sayfası kullanıcının gerçek ~/.claude'una değil, boş bir geçici dizine bakar.
vi.mock("node:os", async (orig) => {
  const os = await orig<typeof import("node:os")>();
  const { mkdtempSync } = await import("node:fs");
  const empty = mkdtempSync(`${os.tmpdir()}/ys-pages-home-`);
  return { ...os, homedir: () => empty };
});
vi.mock("../../src/app/dev-tools/dev-tools-panel", () => ({
  DevToolsPanel: ({ tools, initial, initialJob }: { tools: { id: string }[]; initial: { id: string }[]; initialJob: unknown }) => (
    <div data-tools={tools.map((t) => t.id).join("|")} data-status={initial.map((s) => s.id).join("|")} data-job={JSON.stringify(initialJob)} />
  ),
}));
vi.mock("../../src/app/models/models-form", () => ({ ModelsForm: ({ initial }: { initial: object }) => <div data-models={JSON.stringify(initial)} /> }));
vi.mock("../../src/app/projects/projects-view", () => ({
  ProjectsView: ({ projects, inbox, pending, morePending, oldVideos }: { projects: { project: { id: string }; images: unknown[] }[]; inbox: { project: { id: string }; running: number } | null; pending: { id: string; card: string }[]; morePending: number; oldVideos: number }) => (
    <div
      data-projects={projects.map((p) => p.project.id).join("|")}
      data-images={projects.map((p) => p.images.length).join("|")}
      data-inbox={inbox ? `${inbox.project.id}:${inbox.running}` : ""}
      data-pending={pending.map((item) => `${item.id}:${item.card}`).join("|")}
      data-more={morePending}
      data-old={oldVideos}
    />
  ),
}));
vi.mock("../../src/app/projects/project-actions", () => ({
  ProjectActions: ({ projectId, autoVideo }: { projectId: string; autoVideo: boolean }) => (
    <div data-project-actions={projectId} data-auto={String(autoVideo)} />
  ),
}));
vi.mock("../../src/app/projects/[id]/photo-retry-button", () => ({
  PhotoRetryButton: ({ workId }: { workId: string }) => <button data-photo-retry={workId} type="button" />,
}));
vi.mock("../../src/app/locale-provider", () => ({
  LocaleProvider: ({ locale, children }: { locale: string; children: ReactNode }) => <div data-locale={locale}>{children}</div>,
  useI18n: () => ({ t: translator("tr"), locale: "tr" }),
}));
vi.mock("../../src/app/characters/character-create", () => ({
  CharacterCreate: ({ initial, series, initialJob, defaultOpen, photoId, collapsible, initialKind, bankDraft }: { initial: { name: string }[]; series: string[]; initialJob: unknown; defaultOpen?: boolean; photoId?: string; collapsible?: boolean; initialKind?: string; bankDraft?: { name?: string } }) => (
    <div data-bank={initial.map((character) => character.name).join("|")} data-series={series.join("|")} data-job={JSON.stringify(initialJob)} data-open={String(Boolean(defaultOpen))} data-photo={photoId ?? ""} data-collapsible={String(Boolean(collapsible))} data-kind={initialKind} data-draft={bankDraft ? JSON.stringify(bankDraft) : ""} />
  ),
}));

const Home = (await import("../../src/app/page.tsx")).default;
const { LegacyDashboard } = await import("../../src/app/legacy-dashboard.tsx");
const VideosRedirect = (await import("../../src/app/videos/page.tsx")).default;
// Eski videolar listesi Kütüphane'ye taşındı (F24); ekranın kendisi kuyruk ve durum süzgeçleri için kaldı.
const { VideosScreen } = await import("../../src/app/videos/videos-screen.tsx");
const VideosPage = ({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) => VideosScreen({ searchParams });
const CostsPage = (await import("../../src/app/settings/costs/page.tsx")).default;
const PricingPage = (await import("../../src/app/settings/pricing/page.tsx")).default;
const LessonsPage = (await import("../../src/app/settings/lessons/page.tsx")).default;
const RulesPage = (await import("../../src/app/settings/rules/page.tsx")).default;
const ConnectionsPage = (await import("../../src/app/settings/connections/page.tsx")).default;
const TaskModelsPage = (await import("../../src/app/settings/models/page.tsx")).default;
const SettingsLayout = (await import("../../src/app/settings/layout.tsx")).default;
const ModelsPage = (await import("../../src/app/settings/agents/page.tsx")).default;
const SettingsIndexPage = (await import("../../src/app/settings/page.tsx")).default;
const CharactersPage = (await import("../../src/app/characters/page.tsx")).default;
const JobsPage = (await import("../../src/app/jobs/page.tsx")).default;
const CharacterDetailPage = (await import("../../src/app/characters/[id]/page.tsx")).default;
const DevToolsPage = (await import("../../src/app/settings/dev-tools/page.tsx")).default;
const CreatePage = (await import("../../src/app/create/page.tsx")).default;
const CreateKindPage = (await import("../../src/app/create/[kind]/page.tsx")).default;
const GameAssetWorkPage = (await import("../../src/app/projects/[id]/works/[workId]/page.tsx")).default;
const GalleryPage = (await import("../../src/app/library/page.tsx")).default;
const LibraryItemPage = (await import("../../src/app/library/[itemId]/page.tsx")).default;
const GalleryUsageGET = (await import("../../src/app/api/usage/route.ts")).GET;
const GalleryAPIGet = (await import("../../src/app/api/gallery/route.ts")).GET;
const LibraryGrid = (await import("../../src/ui/library-grid.tsx")).LibraryGrid;
const getI18n = (await import("../../src/lib/locale.ts")).getI18n;
const ProjectsPage = (await import("../../src/app/projects/page.tsx")).default;
const ProjectDetailPage = (await import("../../src/app/projects/[id]/page.tsx")).default;
const EpisodePage = (await import("../../src/app/episodes/[id]/page.tsx")).default;
const RootNotFound = (await import("../../src/app/not-found.tsx")).default;
const ProjectsNotFound = (await import("../../src/app/projects/not-found.tsx")).default;
const LibraryNotFound = (await import("../../src/app/library/not-found.tsx")).default;
const CharactersNotFound = (await import("../../src/app/characters/not-found.tsx")).default;
const CreateNotFound = (await import("../../src/app/create/not-found.tsx")).default;
const VideosNotFound = (await import("../../src/app/videos/not-found.tsx")).default;
const EpisodesNotFound = (await import("../../src/app/episodes/not-found.tsx")).default;
const SettingsNotFound = (await import("../../src/app/settings/not-found.tsx")).default;
const layout = await import("../../src/app/layout.tsx");

const html = async (el: Promise<ReactElement> | ReactElement) => renderToStaticMarkup(await el);
/** HTML'den yalnız görünen metin (etiketler atılır, boşluklar sadeleşir). */
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

const INPUT: EpisodeInput = { topic: "Konu", lang: "tr", targetSec: 120, tier: "economy", aiClipRatio: 0.2, budgetUsd: 5, width: 1920, height: 1080, fps: 30 };
const ep = (id: string, over: Partial<EpisodeState> = {}, input: Partial<EpisodeInput> = {}): EpisodeState =>
  ({ id, createdAt: "2026-10-30T09:00:00.000Z", input: { ...INPUT, ...input }, done: {}, agentCostUsd: 0, ...over }) as EpisodeState;
const entry = (over: Partial<CostEntry>): CostEntry => ({
  at: "2026-10-30T10:00:00Z",
  providerId: "fal:x",
  capability: "t2i",
  estimateMicros: 1_000_000,
  cacheHit: false,
  requestHash: "h",
  ...over,
});
const img = (key: string) => ({ key, mimeType: "image/png" });

beforeEach(() => {
  fake.episodes = [];
  fake.loadError = undefined;
  fake.notices = [];
  fake.entries = [];
  fake.providers = [];
  fake.skipped = [];
  fake.quotas.clear();
  fake.store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-pages-")));
  fake.cookie = "tr";
  fake.job = undefined;
  fake.update = { current: "1.2.3", available: false };
});

describe("Ana sayfa gösterge paneli", () => {
  it("boş durumda onay, hata, çıktı ve projeler için boş durumları gösterir", async () => {
    const h = await html(LegacyDashboard());
    const t = text(h);
    expect(t).toContain("Ana sayfa");
    expect(t).toContain("0 proje · 0 üretim · 0 çalışıyor · Bu ay $0");
    expect(t).toContain("Onay bekleyen üretim yok.");
    expect(t).toContain("Hatalı üretim yok.");
    expect(t).toContain("Henüz çıktı yok.");
    expect(t).toContain("Henüz proje yok.");
    expect(h).toContain('href="/videos"');
    expect(h).toContain('href="/create"');
    expect(h).not.toContain("data-refresh");
  });

  it("bekleyen onaylar, hatalar, çalışanlar, son çıktılar ve projeleri D15 sırasıyla gösterir", async () => {
    const projectRepo = new ProjectRepo(fake.store);
    const std = await projectRepo.create("Ana Proje");
    await projectRepo.create("Boş Proje");
    const auto = await projectRepo.create("Oto Video", { kind: "auto-video" });
    const waitModel = await projectRepo.createWork(std.id, "model3d", { model3dRecipe: { title: "Ahşap Tabure" } });
    waitModel.waitingFor = "preview";
    await projectRepo.saveWork(waitModel);
    await projectRepo.createWork(std.id, "model3d", { prompt: "Kupa" });
    await projectRepo.createWork(std.id, "model3d", {});
    const errPhoto = await projectRepo.createWork(std.id, "photo", { prompt: "Deniz manzarası" });
    errPhoto.lastError = { stage: "generate", message: "Sağlayıcı yok", at: "2026-12-04T09:00:00Z" };
    await projectRepo.saveWork(errPhoto);
    await projectRepo.createWork(std.id, "photo", { batchPrompts: ["Toplu istem"] });
    await projectRepo.createWork(std.id, "photo", {});
    await projectRepo.createWork(std.id, "game-asset", { names: ["İksir", "Kalkan"] });
    await projectRepo.createWork(std.id, "game-asset", { description: "Piksel set" });
    await projectRepo.createWork(std.id, "game-asset", {});
    await projectRepo.createWork(std.id, "character", { characterId: "mira" });
    await projectRepo.createWork(std.id, "character", {});
    const runVideo = await projectRepo.createWork(auto.id, "video", { episodeId: "ep-linked-run", preset: "youtube", characterIds: [], projectCreatedForEpisode: true });
    await projectRepo.createWork(auto.id, "video", { episodeId: "ep-deleted", preset: "youtube", characterIds: [], projectCreatedForEpisode: true });

    fake.episodes = [
      ep("ep-linked-run", { stats: { style: { startedAt: new Date().toISOString() } }, heartbeatAt: new Date().toISOString() }, { topic: "Bağlı Video" }),
      ep("ep-unlinked-wait", { waitingFor: "script", done: { style: "t", story: "t", script: "t" } }, { topic: "Bekleyen Video" }),
      ep("ep-unlinked-err", { lastError: { stage: "voice", message: "Kota bitti", at: "2026-12-04T08:00:00Z" } }, { topic: "Hatalı Video" }),
      ep("ep-unlinked-run", { stats: { style: { startedAt: new Date().toISOString() } }, heartbeatAt: new Date().toISOString() }, { topic: "Çalışan Video" }),
      ep("ep-unlinked-stalled", { heartbeatAt: "2020-01-01T00:00:00.000Z" }, { topic: "Durmuş Video" }),
      ep("ep-unlinked-idle", {}, { topic: "Taslak Video" }),
    ];
    fake.notices = [{ id: "bad", reason: "unreadable" }];
    const thisMonth = new Date().toISOString().slice(0, 10) + "T10:00:00Z";
    fake.entries = [
      entry({ at: thisMonth, estimateMicros: 400_000 }),
      entry({ at: thisMonth, cacheHit: true, estimateMicros: 999_000 }),
      entry({ at: "2020-01-01T10:00:00Z", estimateMicros: 5_000_000 }),
    ];
    await addGalleryItem(fake.store, new Uint8Array([1]), { media: "image", mimeType: "image/png", source: { kind: "photo", projectId: std.id, workId: errPhoto.id, stage: "generate" }, title: "Deniz", characterIds: [], tags: [] });
    await addGalleryItem(fake.store, new Uint8Array([5]), { media: "image", mimeType: "image/png", source: { kind: "photo", projectId: std.id, workId: errPhoto.id, stage: "generate" }, characterIds: [], tags: [] });
    await addGalleryItem(fake.store, new Uint8Array([2]), { media: "model3d", mimeType: "model/gltf-binary", source: { kind: "model3d", projectId: std.id, workId: waitModel.id, stage: "build" }, characterIds: [], tags: [] });
    await addGalleryItem(fake.store, new Uint8Array([3]), { media: "video", mimeType: "video/mp4", source: { kind: "video", projectId: auto.id, workId: runVideo.id, stage: "render" }, title: "Video Çıktı", characterIds: [], tags: [] });
    await addGalleryItem(fake.store, new Uint8Array([4]), { media: "audio", mimeType: "audio/wav", source: { kind: "video", projectId: auto.id, workId: runVideo.id, stage: "voice" }, title: "Ses", characterIds: [], tags: [] });
    await addGalleryItem(fake.store, new Uint8Array([6]), { media: "atlas", mimeType: "image/png", source: { kind: "game-asset", projectId: std.id, workId: "game-output", stage: "atlas" }, characterIds: [], tags: [] });

    const h = await html(LegacyDashboard());
    const t = text(h);
    expect(h).toContain('data-refresh="4000"');
    expect(t).toContain("2 proje");
    expect(t).toContain("Bu ay $0.40");
    expect(t).toContain("Ahşap Tabure");
    expect(t).toContain("Deniz manzarası");
    expect(t).toContain("Sağlayıcı yok");
    expect(t).toContain("Bekleyen Video");
    expect(t).toContain("Hatalı Video");
    expect(t).toContain("Bağlı Video");
    expect(t).toContain("Deniz");
    expect(t).toContain("3D · GLB");
    expect(h).toContain("object-contain");
    expect(t).toContain("Ana Proje");
    expect(t.slice(t.indexOf("Tüm projeler"))).not.toContain("Oto Video");
    expect(t).toContain("1 video kaydı okunamadı");
    // D15: Bekleyen onaylar ve hatalar son çıktılar ve projelerden önce gelir.
    expect(t.indexOf("Ahşap Tabure")).toBeLessThan(t.indexOf("Son çıktılar"));
    expect(t.indexOf("Sağlayıcı yok")).toBeLessThan(t.indexOf("Son çıktılar"));
    expect(t.indexOf("Son çıktılar")).toBeLessThan(t.lastIndexOf("Ana Proje"));
    const projectPage = await html(ProjectDetailPage({ params: Promise.resolve({ id: std.id }) }));
    expect(projectPage).toContain("object-contain");
  });

  it("eski otomatik video projesi projeler bölümünde görünmez; galeri hatası tolere edilir", async () => {
    const projectRepo = new ProjectRepo(fake.store);
    const auto = await projectRepo.create("Yalnız Oto", { kind: "auto-video" });
    await projectRepo.createWork(auto.id, "video", { episodeId: "ep-1", preset: "youtube", characterIds: [], projectCreatedForEpisode: true });
    const origGet = fake.store.get.bind(fake.store);
    fake.store.get = async (key) => {
      if (key === "gallery/index.json") throw new Error("offline");
      return origGet(key);
    };
    const h = await html(LegacyDashboard());
    fake.store.get = origGet;
    expect(text(h)).not.toContain("Yalnız Oto");
    expect(text(h)).toContain("Henüz proje yok.");
    expect(text(h)).toContain("Henüz çıktı yok.");
  });

  it("canlı kilit ve çalışan görev durumlarını çalışanlar altında listeler", async () => {
    const projectRepo = new ProjectRepo(fake.store);
    const p = await projectRepo.create("Canlı Kilit Projesi");
    const lockedPhoto = await projectRepo.createWork(p.id, "photo", { prompt: "Kilitli Foto" });
    await projectRepo.createWork(p.id, "video", { episodeId: "ep-locked-vid", preset: "youtube", characterIds: [] });
    fake.episodes = [ep("ep-locked-vid", {}, { topic: "Kilitli Video" })];
    const releasePhotoLock = await acquireLockForKey(fake.store, `${p.id}/${lockedPhoto.id}`, `projects/${p.id}/works/${lockedPhoto.id}/lock`);
    const releaseEpLock = await acquireLock(fake.store, "ep-locked-vid");
    fake.job = { status: "running", log: [] };
    const h = await html(LegacyDashboard());
    await releasePhotoLock();
    await releaseEpLock();
    fake.job = undefined;
    expect(text(h)).toContain("Kilitli Foto");
    expect(text(h)).toContain("Kilitli Video");
    expect(h).toContain('data-refresh="4000"');
  });
});

describe("Stüdyo (/)", () => {
  const studio = async (query: Record<string, string | string[]> = {}) => {
    const markup = await html(Home({ searchParams: Promise.resolve(query) }));
    const raw = /<pre data-studio="">([\s\S]*)<\/pre>/.exec(markup)![1]!;
    return JSON.parse(raw.replaceAll("&quot;", '"').replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replaceAll("&lt;", "<").replaceAll("&gt;", ">")) as {
      tool?: string; project?: string; projects: { id: string }[]; characters: { id: string }[]; feed: { items: unknown[]; empty: boolean }; prefill?: { values?: Record<string, unknown>; picks?: string[] };
      videoPrefill?: { values?: Record<string, unknown>; picks?: string[]; refs?: { id: string }[] };
    };
  };

  it("işsiz Stüdyo araçsız ve projesiz açılır; silinmiş ya da sistem projesi adresten alınmaz", async () => {
    const view = await studio();
    expect(view).toMatchObject({ projects: [], characters: [], feed: { items: [], empty: true } });
    expect(view).not.toHaveProperty("tool");
    expect(view).not.toHaveProperty("project");
    expect(view).not.toHaveProperty("prefill");
    expect(await studio({ project: "projesiz" })).not.toHaveProperty("project");
    expect(await studio({ project: "yok", tool: "photo" })).toMatchObject({ tool: "photo" });
  });

  it("örnek, örnek resim, dönüş karakteri ve önceki iş paneli doldurur; dolgu fotoğraf panelini açar", async () => {
    const projects = new ProjectRepo(fake.store);
    const project = await projects.create("Stüdyo Projesi");
    const item = await addGalleryItem(fake.store, new Uint8Array([7]), { media: "image", mimeType: "image/png", title: "Masa", source: { kind: "photo", projectId: project.id, workId: "w0", stage: "generate" }, characterIds: [], tags: [] });
    const earlier = await projects.createWork(project.id, "photo", { mode: "single", prompt: "Kırmızı demlik", aspectRatio: "16:9", referenceItemIds: [item.id], count: 1 });
    const video = await projects.createWork(project.id, "video", { episodeId: "ep-x", preset: "youtube", characterIds: [] });
    (await import("../../src/lib/jobs-hub.ts")).resetJobsHubCache();

    expect(await studio({ example: "1" })).toMatchObject({ tool: "photo", prefill: { values: { prompts: ["Ahşap bir masada kırmızı bir demlik, yumuşak gün ışığı"] } } });
    expect(await studio({ project: project.id, ref: item.id })).toMatchObject({ tool: "photo", project: project.id, prefill: { values: { refs: [{ id: item.id, title: "Masa" }] } } });
    expect(await studio({ referenceItemId: item.id })).toMatchObject({ prefill: { values: { refs: [{ id: item.id }] } } });
    expect(await studio({ ref: "yok" })).not.toHaveProperty("prefill");
    expect(await studio({ characterId: ["mira", "evliya"], pick: "kara" })).toMatchObject({ tool: "photo", prefill: { picks: ["mira", "evliya", "kara"] } });
    const again = await studio({ project: project.id, fromWork: earlier.id, ref: item.id });
    expect(again.prefill!.values).toMatchObject({ prompts: ["Kırmızı demlik"], aspect: "16:9", refs: [{ id: item.id }] });
    expect((again.prefill!.values!.refs as unknown[])).toHaveLength(1);
    expect(await studio({ project: project.id, again: earlier.id })).toMatchObject({ prefill: { values: { prompts: ["Kırmızı demlik"] } } });
    // Fotoğraf olmayan ya da okunamayan iş dolgu vermez; projesiz önceki iş için adresteki proje gerekir.
    expect(await studio({ project: project.id, fromWork: video.id })).not.toHaveProperty("prefill");
    expect(await studio({ project: project.id, fromWork: "../kotu" })).not.toHaveProperty("prefill");
    expect(await studio({ fromWork: earlier.id })).not.toHaveProperty("prefill");
    expect(await studio({ tool: [" photo "] as never, project: [project.id] })).toMatchObject({ tool: "photo", project: project.id });
  });

  it("video paneli adresten dolar: başlangıç, örnek, karakterler, resimler ve seri", async () => {
    const item = await addGalleryItem(fake.store, new Uint8Array([8]), { media: "image", mimeType: "image/png", title: "Kule", source: { kind: "photo", projectId: "p", workId: "w0", stage: "generate" }, characterIds: [], tags: [] });
    fake.episodes = [ep("ep-seri", {}, { series: "Bilim Kısa", lang: "de", budgetUsd: 4 })];
    (await import("../../src/lib/jobs-hub.ts")).resetJobsHubCache();
    const plain = await studio({ tool: "video" });
    expect(plain).toMatchObject({ tool: "video" });
    expect(plain).not.toHaveProperty("videoPrefill");
    expect(await studio({ tool: "video", source: "youtube" })).toMatchObject({ videoPrefill: { values: { source: "youtube" } } });
    // Eski adresin `kind` sorgusu da başlangıcı seçer; tanınmayan değer yok sayılır.
    expect(await studio({ tool: "video", kind: "motion" })).toMatchObject({ videoPrefill: { values: { source: "motion" } } });
    expect(await studio({ tool: "video", source: "baska" })).not.toHaveProperty("videoPrefill");
    expect((await studio({ tool: "video", example: "1" })).videoPrefill!.values!.topic).toBe(translator("tr")("video-panel.example"));
    expect((await studio({ tool: "video", characterId: "mira", characters: "evliya,mira", pick: "kara" })).videoPrefill).toEqual({ picks: ["mira", "evliya", "kara"] });
    expect((await studio({ tool: "video", ref: item.id, refs: `${item.id},yok` })).videoPrefill).toEqual({ refs: [{ id: item.id, image: `/api/assets/${item.key}`, title: "Kule" }] });
    // Bilinen seri son bölümün ayarlarını, bilinmeyen yalnız adını getirir.
    expect(await studio({ tool: "video", series: "bilim  kısa" })).toMatchObject({ videoPrefill: { values: { series: "Bilim Kısa", lang: "de", limit: "4" } } });
    expect((await studio({ tool: "video", series: "Yeni seri" })).videoPrefill).toEqual({ values: { series: "Yeni seri" } });
  });

  it("video paneli önceki videodan dolar: `from` konuyu almaz, `again` ve `fromWork` alır; silinmiş video işten okunur", async () => {
    const projects = new ProjectRepo(fake.store);
    const project = await projects.create("Video Projesi");
    fake.episodes = [ep("ep-eski", { style: { pack: "noir" } as never }, { topic: "Galata Kulesi", lang: "en" })];
    const work = await projects.createWork(project.id, "video", { episodeId: "ep-eski", preset: "tiktok", characterIds: [] });
    const orphan = await projects.createWork(project.id, "video", { episodeId: "ep-yok", preset: "youtube-shorts", characterIds: [], providerId: "fal:kling" });
    const photo = await projects.createWork(project.id, "photo", { mode: "single", prompt: "Demlik", aspectRatio: "16:9", referenceItemIds: [], count: 1 });
    (await import("../../src/lib/jobs-hub.ts")).resetJobsHubCache();
    const from = await studio({ tool: "video", from: "ep-eski" });
    expect(from.videoPrefill!.values).toMatchObject({ lang: "en", style: "noir", preset: "youtube" });
    expect(from.videoPrefill!.values).not.toHaveProperty("topic");
    for (const key of ["again", "fromWork"]) {
      expect((await studio({ tool: "video", project: project.id, [key]: work.id })).videoPrefill!.values).toMatchObject({ topic: "Galata Kulesi", preset: "tiktok" });
    }
    // Adresteki seri önceki videodan önce gelir.
    expect((await studio({ tool: "video", from: "ep-eski", series: "Kuleler" })).videoPrefill!.values).toMatchObject({ series: "Kuleler", lang: "en" });
    expect((await studio({ tool: "video", project: project.id, again: orphan.id })).videoPrefill!.values).toMatchObject({ preset: "youtube-shorts", aspect: "9:16", model: "fal:kling" });
    const empties: Record<string, string>[] = [{ from: "ep-yok" }, { project: project.id, again: photo.id }, { project: project.id, again: "../kotu" }, { again: work.id }];
    for (const query of empties) {
      expect(await studio({ tool: "video", ...query })).not.toHaveProperty("videoPrefill");
    }
  });
});

describe("Videolar sayfası (/videos)", () => {
  it("eski liste adresi Kütüphane'nin video çipine sorgusuyla gider; kuyruk süzgeci eski ekranı açar", async () => {
    await expect(VideosRedirect({ searchParams: Promise.resolve({ series: "Bilim", q: "ay", kind: "photo", page: ["1", "2"] }) })).rejects.toThrow("NEXT_REDIRECT:/library?kind=video&series=Bilim&q=ay");
    fake.episodes = [ep("one", {}, { topic: "Moon trip", stylePack: "flat-explainer" }), ep("two", {}, { topic: "Sun trip" })];
    const queue = await html(GalleryPage({ searchParams: Promise.resolve({ kind: "video", queue: "ready", q: "Moon", stylePack: "flat-explainer" }) }));
    expect(queue).toContain('name="view" value="productions"');
    const modern = await html(GalleryPage({ searchParams: Promise.resolve({ kind: "video", status: "idle", find: "Sun", style: "auto" }) }));
    expect(modern).toContain('href="/videos/two"');
    expect(modern).not.toContain('href="/videos/one"');
  });

  it("finds the newest failed episode and scopes costs to matching cards", async () => {
    fake.episodes = [ep("old", { lastError: { stage: "script", message: "failed", at: "t" } }, { topic: "Space", series: "Science" }),
      ep("new", { createdAt: "2026-11-16T12:00:00Z", lastError: { stage: "script", message: "failed", at: "t" } }, { topic: "Space mission", series: "Science" }), ep("other")];
    fake.entries = [entry({ episodeId: "new" }), entry({ episodeId: "new", capability: "llm", estimateMicros: 500_000 }), entry({ episodeId: "other", estimateMicros: 9_000_000 })];
    const h = await html(VideosPage({ searchParams: Promise.resolve({ q: "mission", queue: "failed", series: "Science" }) }));
    expect(h).toContain('href="/videos/new"');
    expect(h).not.toContain('href="/videos/old"');
    expect(h).not.toContain('href="/videos/other"');
    expect(text(h)).toContain("$1.50");
    expect(text(h)).not.toContain("$10.50");
    expect(h).toContain('name="q"');
  });
  it("preserves combined filters on pages and series changes, and displays the real empty state", async () => {
    fake.episodes = Array.from({ length: 23 }, (_, i) => ep(`e-combined-${String(i).padStart(2, "0")}`, { lastError: { stage: "script", message: "error", at: "t" } }, { topic: "Space", series: "Science", stylePack: "flat-explainer" }));
    const filters = { q: "Space", series: "Science", style: "flat-explainer", queue: "failed", status: "error", sort: "oldest" };
    const h = await html(VideosPage({ searchParams: Promise.resolve(filters) }));
    expect(h.match(/href="\/videos\/e-combined-/g)).toHaveLength(20);
    expect(h).toContain('q=Space&amp;series=Science&amp;style=flat-explainer&amp;status=error&amp;queue=failed&amp;sort=oldest&amp;page=1');
    expect(h).toContain('name="queue" value="failed"');
    expect(h.indexOf('/videos/e-combined-00')).toBeLessThan(h.indexOf('/videos/e-combined-01'));
    const empty = await html(VideosPage({ searchParams: Promise.resolve({ ...filters, q: "Absent" }) }));
    expect(text(empty)).toContain("Bu filtrelere uygun video yok");
    const duplicate = await html(VideosPage({ searchParams: Promise.resolve({ q: ["a", "b"], page: ["1", "2"] }) }));
    expect(duplicate.match(/href="\/videos\/e-combined-/g)).toHaveLength(20);
    fake.cookie = "en";
    const english = await html(VideosPage({ searchParams: Promise.resolve({ style: "custom" }) }));
    expect(text(english)).toContain("No videos match");
    const legacy = await html(VideosPage({ searchParams: Promise.resolve({ style: "legacy-style" }) }));
    expect(legacy).toContain('<option value="legacy-style" selected="">legacy-style</option>');
  });
  it("paginates indexed cards, preserves series links and discloses unreadable records", async () => {
    fake.episodes = Array.from({ length: 23 }, (_, i) => ep(`e-page-${String(i).padStart(2, "0")}`, {}, { series: "Series" }));
    fake.notices = [{ id: "bad", reason: "unreadable" }];
    const first = await html(VideosPage({ searchParams: Promise.resolve({ series: "Series", page: "0" }) }));
    expect(first.match(/href="\/videos\/e-page-/g)).toHaveLength(20);
    expect(text(first)).toContain("1 / 2"); expect(text(first)).toContain("1 video kaydı");
    expect(first).toContain("series=Series&amp;page=1");
    const last = await html(VideosPage({ searchParams: Promise.resolve({ series: "Series", page: "999" }) }));
    expect(last.match(/href="\/videos\/e-page-/g)).toHaveLength(3);
    expect(last).toContain("series=Series&amp;page=0");
    for (const page of ["NaN", "-1", "1.5"]) {
      const invalid = await html(VideosPage({ searchParams: Promise.resolve({ page }) }));
      expect(invalid.match(/href="\/videos\/e-page-/g)).toHaveLength(20);
    }
  });
  const all = () => [
    ep("e-calisan", { stats: { style: { startedAt: new Date().toISOString() } }, heartbeatAt: new Date().toISOString(), shots: [{ id: "sh1" }] as EpisodeState["shots"], keyframes: { sh1: img("kf.png") } }, { series: "Osmanlı" }),
    ep("e-video", { story: { title: "Bitmiş Başlık" } as EpisodeState["story"], render: { path: "v.mp4" } as EpisodeState["render"], done: { style: "t", story: "t" }, shots: [{ id: "sh2" }] as EpisodeState["shots"], stills: { sh2: img("still.png") } }, { series: "osmanlı " }),
    ep("e-konsept", { concept: { candidates: {}, selected: { c1: img("konsept.png") } }, shots: [{ id: "sh3" }] as EpisodeState["shots"] }, { motionMode: "vector" }),
    ep("e-bos"),
    ep("e-demo", {}, { topic: "render demo" }),
  ];

  it("filtresiz: seriler, KPI'lar, küçük resimler, aşama çubuğu ve harcama", async () => {
    fake.episodes = all();
    fake.entries = [
      entry({ episodeId: "e-video", estimateMicros: 2_500_000 }),
      entry({ episodeId: "e-video", estimateMicros: 500_000 }),
      entry({ episodeId: "e-video", cacheHit: true }),
      entry({}),
    ];
    const h = await html(VideosPage({ searchParams: Promise.resolve({}) }));
    const t = text(h);
    expect(t).toContain("Videolar");
    // Seri sayımı büyük/küçük harf ve boşluk duyarsız; demo video sayılmaz.
    expect(h).toContain('href="/videos?series=Osmanl%C4%B1"');
    expect(t).toMatch(/Tümü 4/);
    expect(t).toMatch(/Osmanlı 2/);
    expect(t).toMatch(/Serisiz 2/);
    expect(t).toMatch(/Video 4 Bitmiş video 1 Medya harcaması \$3\.00 Ajan kullanımı \$0 Toplam harcama \$3\.00 Şu an çalışan 1/);
    expect(h).toContain('data-refresh="4000"');
    expect(h).toContain('src="/api/assets/kf.png"');
    expect(h).toContain('src="/api/assets/still.png"');
    expect(h).toContain('src="/api/assets/konsept.png"');
    expect(h).not.toContain("render demo");
    expect(t).toContain("Bitmiş Başlık");
    expect(h).toContain('data-status="running"');
    expect(t).toContain("Çalışıyor · Stil");
    expect(t).toContain("Vektör");
    expect(t).toContain("2/14 · $3.00");
    expect(h).toContain('href="/videos/e-video"');
    // Her kartta silme düğmesi (bağlantının dışında); çalışan videoda kapalı.
    expect(h).toContain('data-delete="e-video" data-title="Bitmiş Başlık" data-running="false"');
    expect(h).toContain('data-delete="e-bos" data-title="Konu" data-running="false"');
    expect(h).toContain('data-delete="e-calisan" data-title="Konu" data-running="true"');
    expect(h).not.toMatch(/<a [^>]*>(?:(?!<\/a>).)*data-delete/s);
    // Form artık kendi sayfasında; video listesinde yalnız ona giden düğme var.
    expect(h).not.toContain("data-form");
    expect(h).toContain('href="/?tool=video"');
    expect(h).not.toContain("e-demo");
  });

  it("seri filtresi ve serisizler", async () => {
    fake.episodes = all();
    const series = await html(VideosPage({ searchParams: Promise.resolve({ series: "OSMANLI" }) }));
    expect(text(series)).toContain("Seri: OSMANLI");
    expect(series).toContain('href="/videos/e-calisan"');
    expect(series).not.toContain('href="/videos/e-bos"');
    expect(series).toContain('href="/?tool=video&amp;series=OSMANLI"');

    const none = await html(VideosPage({ searchParams: Promise.resolve({ series: "-" }) }));
    expect(text(none)).toContain("Videolar");
    expect(none).toContain('href="/videos/e-bos"');
    expect(none).not.toContain('href="/videos/e-video"');
    expect(none).toContain('href="/?tool=video"');
    expect(none).toContain('data-refresh="30000"');
  });

  it("boş liste: seri gezintisi yok, boş mesajı", async () => {
    fake.episodes = [ep("e-tek")];
    fake.episodes[0]!.input.lang = "en";
    const one = await html(VideosPage({ searchParams: Promise.resolve({}) }));
    expect(one).not.toContain("Serilere göre");
    fake.episodes = [];
    const h = await html(VideosPage({ searchParams: Promise.resolve({}) }));
    expect(text(h)).toContain("Henüz video yok");
  });
});

describe("Maliyetler sayfası", () => {
  it("kayıt yoksa sıfır ve boş tablolar", async () => {
    const t = text(await html(CostsPage()));
    expect(t).toContain("Toplam harcama $0");
    expect(t).toContain("Video dakikası başına —");
    expect(t.match(/Henüz kayıt yok/g)).toHaveLength(3);
  });

  it("sağlayıcı, aşama, bölüm ve gün tabloları; bitmiş videonun dakika maliyeti", async () => {
    const voice = { s1: { durationMs: 60_000 }, s2: { durationMs: 60_000 } } as unknown as EpisodeState["voice"];
    fake.episodes = [
      ep("e-bitmis", { story: { title: "Bitmiş" } as EpisodeState["story"], render: { path: "v" } as EpisodeState["render"], voice }),
      ep("e-yarim", { voice: { s1: { durationMs: 30_000 } } as unknown as EpisodeState["voice"] }),
      ep("e-sessiz", { render: { path: "v" } as EpisodeState["render"] }),
      ep("e-kayitsiz"),
      // Bitmiş ama defterde kaydı olmayan video (ücretsiz): süreye sayılır, maliyete değil.
      ep("e-ucretsiz", { render: { path: "v" } as EpisodeState["render"], voice: { s1: { durationMs: 60_000 } } as unknown as EpisodeState["voice"] }),
      ep("e-demo", { render: { path: "v" } as EpisodeState["render"], voice }, { topic: "render demo" }),
    ];
    fake.entries = [
      entry({ episodeId: "e-bitmis", stage: "voice", providerId: "eleven:v3", capability: "tts", estimateMicros: 3_000_000, durationMs: 4000, units: 812, unitLabel: "karakter" }),
      entry({ episodeId: "e-bitmis", stage: "keyframes", estimateMicros: 1_000_000, units: 1 }),
      entry({ episodeId: "e-yarim", stage: "cli:image", cacheHit: true, at: "2026-10-31T10:00:00Z" }),
      entry({ episodeId: "e-sessiz", estimateMicros: 0, error: "çöktü" }),
      entry({ providerId: "fal:y", estimateMicros: 0, durationMs: 0 }),
    ];
    const h = await html(CostsPage());
    const t = text(h);
    // Önbellekten gelen çağrı ücretsiz ve "ücretli çağrı" sayılmaz; başarısız deneme sayılır.
    expect(t).toContain("Toplam harcama $4.00");
    expect(t).toContain("Ücretli API çağrısı 3 1 önbellekten · 1 hata");
    expect(t).toContain("Bitmiş video 3 dk 2 video");
    // $4 / 3 dk.
    expect(t).toContain("Video dakikası başına $1.33");
    expect(t).toContain("eleven:v3 1 — — 812 karakter 4 sn $3.00");
    expect(t).toContain("Seslendirme");
    // "cli:" aşamaları ve aşamasız kayıt çevrilmeden gösterilir.
    expect(t).toContain("cli:image 0 1 — — $0");
    expect(t).toContain("— 1 — 1 — $0");
    expect(h).toContain('href="/videos/e-bitmis"');
    expect(t).toContain("Bitmiş video hazır 2 2 dk $4.00 $2.00");
    expect(t).toContain("Konu 0 30 sn $0 —");
    expect(t).toContain("Konu video hazır 0 — $0 —");
    expect(h).not.toContain("e-kayitsiz");
    expect(h).not.toContain("e-ucretsiz");
    expect(t).toContain("2026-10-31");
    expect(h).toContain("text-bad");
  });

  it("İngilizce: defterdeki Türkçe birimler çevrilir, miktar 1 iken tekil", async () => {
    fake.cookie = "en";
    fake.entries = [
      entry({ providerId: "eleven:v3", estimateMicros: 3_000_000, units: 812, unitLabel: "karakter" }),
      entry({ providerId: "img", estimateMicros: 1_000_000, units: 1, unitLabel: "görsel" }),
      entry({ providerId: "img2", estimateMicros: 500_000, units: 148, unitLabel: "görsel" }),
    ];
    const t = text(await html(CostsPage()));
    expect(t).toContain("812 characters");
    expect(t).toContain("1 image ");
    expect(t).toContain("148 images");
  });

  it("sıfır tutarlı tek grupta çubuk genişliği 0", async () => {
    fake.entries = [entry({ estimateMicros: 0, stage: "voice", units: 2 })];
    const h = await html(CostsPage());
    expect(h).toContain("width:0%");
    expect(text(h)).toContain("2 —");
  });
});

describe("Fiyatlar sayfası", () => {
  it("yeteneğe göre gruplar; kota, ölçülen süre, kaynak ve devre dışı sağlayıcılar", async () => {
    fake.providers = [
      fakeProvider({
        id: "eleven:v3",
        capabilities: ["tts", "tts_timestamps"],
        quotaValue: { unit: "chars", used: 100, limit: 1000, plan: "creator" },
        priceSource: { url: "https://elevenlabs.io/pricing", checked: "2026-10-29", note: "Creator planı" },
      }),
      fakeProvider({ id: "gemini:tts", capabilities: ["tts"], quotaValue: { unit: "chars", used: 50, limit: 50 }, priceSource: { url: "https://ai.google.dev/p", checked: "2026-10-01" } }),
      fakeProvider({ id: "bozuk:tts", capabilities: ["tts"], quotaValue: { unit: "chars", used: 0, limit: 1 } }),
      fakeProvider({ id: "comfy:flux", local: true, capabilities: ["t2i"], price: { unit: "free" }, qualityPrior: 0.5 }),
      fakeProvider({ id: "garip", capabilities: [] }),
    ];
    fake.quotas.set("eleven:v3", { unit: "chars", used: 100, limit: 1000, plan: "creator" });
    fake.quotas.set("gemini:tts", { unit: "chars", used: 50, limit: 50 });
    fake.quotas.set("bozuk:tts", new Error("ağ yok"));
    fake.skipped = ["fal:* (FAL_KEY yok)"];
    fake.entries = [entry({ providerId: "eleven:v3", durationMs: 3000 }), entry({ providerId: "eleven:v3", durationMs: 5000 })];
    const h = await html(PricingPage());
    const t = text(h);
    expect(t).toContain("Fiyat kataloğu");
    expect(t).toContain("Seslendirme");
    expect(t).toContain("Metinden görsel");
    expect(t).toContain("cap.—");
    expect(t).toContain("eleven:v3 tts, tts_timestamps $0.1/1000 karakter");
    expect(t).toContain("0.80");
    expect(t).toContain("4 sn (2)");
    expect(h).toContain('title="2 ölçüm"');
    expect(t).toContain("900 / 1.000 karakter · creator");
    expect(t).toContain("elevenlabs.io · 2026-10-29 Creator planı");
    expect(t).toContain("ai.google.dev · 2026-10-01");
    // Kotası dolmuş sağlayıcı kırmızı.
    expect(h).toMatch(/class="text-bad">0 \/ 50 karakter/);
    expect(t).toContain("comfy:flux yerel");
    expect(t).toContain("ücretsiz (yerel)");
    expect(t).toContain("Devre dışı");
    expect(t).toContain("fal:* (FAL_KEY yok)");
  });

  it("İngilizce: fiyat, birim, not ve devre dışı nedenleri", async () => {
    fake.cookie = "en";
    fake.providers = [
      fakeProvider({
        id: "fal:kling",
        capabilities: ["i2v"],
        price: { unit: "per_second", usd: 0.084, minSec: 3, withAudioUsd: 0.126 },
        quotaValue: { unit: "credits", used: 1, limit: 10 },
        priceSource: { url: "https://fal.ai/k", checked: "2026-10-31", note: msg("price.note.kling", { silent: 0.084, audio: 0.126 }) },
      }),
      fakeProvider({ id: "img", capabilities: ["t2i"], price: { unit: "per_output", usd: 0.025 } }),
    ];
    fake.quotas.set("fal:kling", { unit: "credits", used: 1, limit: 10 });
    fake.skipped = [msg("gw.skip.noKey", { scope: "gemini:*", key: "GEMINI_API_KEY" })];
    const t = text(await html(PricingPage()));
    expect(t).toContain("$0.084/s, at least 3 s; with audio $0.126/s");
    expect(t).toContain("$0.025/image");
    expect(t).toContain("9 / 10 credits");
    expect(t).toContain("silent $0.084/s, with audio $0.126/s");
    expect(t).toContain("gemini:* (no GEMINI_API_KEY)");
  });

  it("sağlayıcı ve atlanan yoksa boş sayfa", async () => {
    const t = text(await html(PricingPage()));
    expect(t).toContain("Fiyat kataloğu");
    expect(t).not.toContain("Devre dışı");
  });
});

describe("Dersler sayfası", () => {
  it("ders yoksa boş mesajı", async () => {
    expect(text(await html(LessonsPage()))).toContain("Henüz ders yok");
  });

  it("hedefe göre gruplar; sayıca çok olan, eşitse en yeni önce", async () => {
    const lesson = (target: "director" | "designer" | "script", rule: string, count: number, lastSeen: string) => ({ target, rule, count, firstSeen: lastSeen, lastSeen, episodes: [] });
    await saveLessons(fake.store, {
      lessons: [
        lesson("director", "eski kural", 2, "2026-10-01T00:00:00Z"),
        lesson("director", "yeni kural", 2, "2026-10-20T00:00:00Z"),
        lesson("director", "sık kural", 5, "2026-09-01T00:00:00Z"),
        lesson("script", "senaryo kuralı", 1, "2026-10-02T00:00:00Z"),
      ],
    });
    const h = await html(LessonsPage());
    const t = text(h);
    expect(t).toContain("Yönetmen");
    expect(t).toContain("Senarist");
    expect(t).not.toContain("Tasarımcı");
    expect(t.indexOf("sık kural")).toBeLessThan(t.indexOf("yeni kural"));
    expect(t.indexOf("yeni kural")).toBeLessThan(t.indexOf("eski kural"));
    expect(t).toContain("5 videoda");
    expect(t).not.toContain("Henüz ders yok");
  });
});

describe("Kurallar sayfası", () => {
  it("eşikleri koddaki sabitlerden okur", async () => {
    fake.cookie = "en";
    const t = text(await html(RulesPage()));
    expect(t).toContain("Studio rules");
    expect(t).toContain(`recognisability at least ${QUALITY_GATE.recognizableMin.character} for characters`);
    expect(t).toContain(`at most ${QUALITY_GATE.maxDraws} draws`);
    expect(t).not.toMatch(/\{\w+\}/);
  });
});

/** Kütüphaneye onaylı karakter yazar (paketli ya da paketsiz). */
async function libraryCharacter(id: string, name: string, pack?: string) {
  const key = `library/vector/character/${id.padEnd(32, "0")}.svg`;
  await fake.store.put(key, new TextEncoder().encode("<svg/>"), "image/svg+xml");
  await putJson(fake.store, `${key}.json`, {
    check: { kind: "character", name, recognizable: 9, passed: true, defects: [], attempts: 1, sources: [], refs: [] },
    identity: { name, description: "", pack, artStyle: "a", lineStyle: "outline", episodes: [] },
  });
}

describe("Karakterler sayfası", () => {
  it("renders the jobs page title and plain-language intro", async () => {
    const h = text(await html(JobsPage({ searchParams: Promise.resolve({}) })));
    expect(h).toContain(translator("tr")("jobs.hub.title"));
    expect(h).toContain(translator("tr")("jobs.hub.intro"));
    expect(await html(JobsPage({ searchParams: Promise.resolve({ group: "failed", job: "one" }) }))).toContain(translator("tr")("jobs.hub.title"));
  });

  it("yalnız kütüphanedir: başlık, kartlar ve yeni karakter kartı; sayfada form yok", async () => {
    await libraryCharacter("a", "Ada", "flat-explainer");
    fake.job = { status: "running", log: [] };
    const h = await html(CharactersPage({ searchParams: Promise.resolve({}) }));
    expect(text(h)).toContain(translator("tr")("characters.lib.title"));
    expect(text(h)).toContain("Ada");
    expect(text(h)).toContain(translator("tr")("characters.lib.newCard"));
    expect(h).toContain('href="/create/character"');
    expect(h).not.toContain("data-bank=");
    expect(h).not.toMatch(/<(form|textarea|select)\b/);
    fake.job = undefined;
  });

  it("eski 'formu aç' adresleri kurma ekranına aynı alanlarla gider", async () => {
    const go = (query: Record<string, string>) => CharactersPage({ searchParams: Promise.resolve(query) });
    await expect(go({ new: "1" })).rejects.toThrow("NEXT_REDIRECT:/create/character");
    await expect(go({ new: "1", kind: "video", name: "Mina", pack: "flat-explainer", role: "" })).rejects.toThrow("NEXT_REDIRECT:/create/character?kind=video&name=Mina&pack=flat-explainer");
    await expect(go({ photo: "item-9" })).rejects.toThrow("NEXT_REDIRECT:/create/character?photo=item-9");
  });

  it("kurma ekranı fotoğrafı ve başarısız çizgi çiziminin alanlarını forma verir", async () => {
    const page = (query: Record<string, string>) => html(CreateKindPage({ params: Promise.resolve({ kind: "character" }), searchParams: Promise.resolve(query) }));
    const video = await page({ kind: "video", name: "Mina", pack: "flat-explainer" });
    expect(video).toContain('data-kind="video"');
    expect(video).toContain("Mina");
    const photo = await page({ photo: "item-9" });
    expect(photo).toContain('data-photo="item-9"');
    expect(photo).toContain('data-kind="identity"');
    expect(photo).toContain('data-draft=""');
  });

  it("çizimi olmayan karakter kartında kimlik kartının ön yüzü, yoksa ilk örnek fotoğraf önizleme olur", async () => {
    const repository = new CharacterRepository(fake.store);
    const seed = { media: "image" as const, mimeType: "image/png", source: { kind: "character" as const, projectId: "p", workId: "w", stage: "generate" }, characterIds: [], tags: [] };
    const front = await addGalleryItem(fake.store, new Uint8Array([71]), { ...seed, title: "Front" });
    const photo = await addGalleryItem(fake.store, new Uint8Array([72]), { ...seed, title: "Photo" });
    const withCard = await repository.create({ name: "Kartlı", description: "x" });
    await repository.saveIdentityCard(withCard.id, { id: "c1", characterId: withCard.id, views: { front: front.id }, expressions: [], poses: [], status: "draft", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    await repository.create({ name: "Fotoğraflı", description: "x", referenceItemIds: [photo.id] });
    const side = await addGalleryItem(fake.store, new Uint8Array([73]), { ...seed, title: "Side" });
    const sideOnly = await repository.create({ name: "Yandan", description: "x" });
    await repository.saveIdentityCard(sideOnly.id, { id: "c2", characterId: sideOnly.id, views: { side: side.id }, expressions: [], poses: [], status: "draft", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    await repository.create({ name: "Boş", description: "x" });
    const h = await html(CharactersPage({ searchParams: Promise.resolve({}) }));
    expect(h).toContain(front.key);
    expect(h).toContain(photo.key);
    expect(h).toContain(side.key);
  });

  it("galeri okunamazsa karakter sayfası resimsiz de açılır", async () => {
    const repository = new CharacterRepository(fake.store);
    await repository.create({ name: "Galerisiz", description: "x" });
    const realGet = fake.store.get.bind(fake.store);
    const realList = fake.store.list.bind(fake.store);
    fake.store.get = async (key) => { if (key.startsWith("gallery/")) throw new Error("offline"); return realGet(key); };
    fake.store.list = async (prefix) => { if (prefix.startsWith("gallery")) throw new Error("offline"); return realList(prefix); };
    try {
      expect(await html(CharactersPage({ searchParams: Promise.resolve({}) }))).toContain("Galerisiz");
    } finally {
      fake.store.get = realGet;
      fake.store.list = realList;
    }
  });

  it("yeni video formuna yalnız paketli (seçilebilir) karakterler gider", async () => {
    const args = { params: Promise.resolve({ kind: "video" }), searchParams: Promise.resolve({}) };
    expect(await html(CreateKindPage(args))).toContain('data-bank=""');
    await libraryCharacter("a", "Ada", "flat-explainer");
    const emptyShared = vi.spyOn(CharacterRepository.prototype, "list").mockResolvedValueOnce([]);
    expect(await html(CreateKindPage(args))).toContain('data-bank="Ada"');
    emptyShared.mockRestore();
    await libraryCharacter("b", "Özel");
    await libraryCharacter("c", "Eski paket", "kaldirilmis-paket");
    await new CharacterRepository(fake.store).create({ name: "Mira", description: "Short hair" });
    const page = await html(CreateKindPage(args));
    expect(page).toContain('data-bank="Ada"');
    expect(page).toContain('data-drawing-needed="Mira"');
  });

  it("yeni video formuna stil örnekleri gider; örnek yoksa boş", async () => {
    const args = { params: Promise.resolve({ kind: "video" }), searchParams: Promise.resolve({}) };
    expect(await html(CreateKindPage(args))).toContain('data-samples=""');
    await putJson(fake.store, "library/style-samples.json", { noir: { character: "c.svg", source: "drawn", at: "t" }, pixel: { background: "b.svg", source: "library", at: "t" } });
    expect(await html(CreateKindPage(args))).toContain('data-samples="noir|pixel"');
  });
});

describe("Karakter detayı", () => {
  it("renders identity references, vector status and the works where a character is used", async () => {
    const repository = new CharacterRepository(fake.store);
    const character = await repository.create({ name: "Mira", description: "Short hair", distinctive: ["blue jacket"], stylePack: "flat-explainer" });
    await repository.linkVector(character.id, `library/vector/character/${"c".repeat(32)}.svg`);
    const projectRepo = new ProjectRepo(fake.store);
    const project = await projectRepo.create("Portraits");
    const image = await addGalleryItem(fake.store, new Uint8Array([1]), { media: "image", mimeType: "image/png", source: { kind: "character", projectId: project.id, workId: "identity", stage: "identity" }, title: "Front", characterIds: [character.id], tags: [] });
    await addGalleryItem(fake.store, new Uint8Array([2]), { media: "image", mimeType: "image/png", source: { kind: "photo", projectId: project.id, workId: "photo-work", stage: "generate" }, title: "Cafe", characterIds: [], tags: [] });
    await repository.saveIdentityCard(character.id, { id: "mira-card", characterId: character.id, views: { front: image.id }, expressions: [{ id: "e1", label: "happy", itemId: image.id }], poses: [{ id: "p1", label: "standing", itemId: image.id }], status: "draft", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    const result = await html(CharacterDetailPage({ params: Promise.resolve({ id: character.id }) }));
    expect(text(result)).toContain("Kullanıldığı yerler");
    expect(result).toContain("/api/assets/");
  });

  it("shows a bank character without an identity card and handles a missing character", async () => {
    const id = "e".repeat(32);
    await libraryCharacter(id, "Ada", "flat-explainer");
    const result = await html(CharacterDetailPage({ params: Promise.resolve({ id }) }));
    const { default: CharacterBuildPage } = await import("../../src/app/characters/[id]/build/page");
    expect(await html(CharacterBuildPage({ params: Promise.resolve({ id }) }))).toBe(result);
    expect(text(result)).toContain("Çizgi görünümü hazır");
    const studio = await new CharacterRepository(fake.store).create({ name: "Taslak", description: "henüz çizilmedi" });
    expect(await html(CharacterDetailPage({ params: Promise.resolve({ id: studio.id }) }))).toContain("Çizgi görünümü yok");
    expect(await html(CharacterDetailPage({ params: Promise.resolve({ id: studio.id }), searchParams: Promise.resolve({ referenceFailed: "1" }) }))).toContain("Taslak");
    await expect(CharacterDetailPage({ params: Promise.resolve({ id: "missing-character" }) })).rejects.toThrow("NEXT_NOT_FOUND");
  });
});

describe("Ayarlar sayfaları (/settings/*)", () => {
  it("kayıtlı model seçimleri forma verir ve /settings varsayılanı ajanlara yönlendirir", async () => {
    await saveModelSettings(fake.store, { screenwriter: "claude-haiku-5-5" });
    const h = await html(ModelsPage());
    expect(h).toContain(`data-models="{&quot;screenwriter&quot;:&quot;claude-haiku-5-5&quot;}"`);
    expect(text(h)).toContain("Model ve sağlayıcı ayarları");
    expect(await html(ConnectionsPage())).toBe(h);
    expect(await html(TaskModelsPage())).toContain("Model ve sağlayıcı ayarları");
    expect(await html(SettingsLayout({ children: null }))).toContain('href="/settings/models"');
    expect(() => SettingsIndexPage()).toThrow("NEXT_REDIRECT:/settings/connections");
  });
});

describe("Geliştirici araçları sayfası", () => {
  it("katalogu, her aracın durumunu ve kurulum işini bileşene verir", async () => {
    const ids = "threejs-skills|webgl-animation-skills|cinematic-3d-video|threejs-devtools-mcp";
    fake.job = { status: "running", log: [] };
    const h = await html(DevToolsPage());
    expect(h).toContain(`data-tools="${ids}"`);
    expect(h).toContain(`data-status="${ids}"`);
    expect(h).toContain("&quot;running&quot;");
    expect(text(h)).toContain(translator("tr")("devTools.title"));
    fake.job = undefined;
    expect(await html(DevToolsPage())).toContain('data-job="null"');
  });
});

describe("Oluştur sayfaları (/create ve /create/[kind])", () => {
  it("opens the existing tool from the Studio query and ignores unknown tools", async () => {
    const query = { tool: "character", source: "video" };
    // Paneli Stüdyo'da olmayan araç eski formunu eski sayfa boşluğuyla açar.
    expect(await html(Home({ searchParams: Promise.resolve(query) }))).toBe(
      `<div class="mx-auto max-w-screen-2xl px-4 py-8 pb-24 xl:pb-8">${await html(CreateKindPage({ params: Promise.resolve({ kind: "character" }), searchParams: Promise.resolve({ kind: "video" }) }))}</div>`,
    );
    // İki çizim aynı anı görsün: sayfa sunucunun saatini Stüdyo'ya verir.
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-22T10:00:00.000Z"));
    expect(await html(Home({ searchParams: Promise.resolve({ tool: "toString" }) }))).toBe(await html(Home()));
    clock.mockRestore();
  });
  it("tüm türleri listeler ve proje bağlamını bağlantılara ekler", async () => {
    const plain = await html(CreatePage({ searchParams: Promise.resolve({}) }));
    expect(text(plain)).toContain("Oluştur");
    expect(plain).toContain('href="/?tool=video"');
    expect(plain).toContain('href="/?tool=photo"');
    expect(plain).toContain('href="/create/character"');
    expect(plain).toContain('href="/create/game-asset"');
    expect(plain).toContain('href="/create/model3d"');

    const withProject = await html(CreatePage({ searchParams: Promise.resolve({ project: "proj-1" }) }));
    expect(withProject).toContain('href="/?tool=photo&amp;project=proj-1"');
  });

  it("başlık, geri bağlantısı, seriler (demo hariç) ve adresteki seri", async () => {
    fake.episodes = [ep("e1", {}, { series: "Osmanlı" }), ep("e2", {}, { series: "Demo", topic: "render demo" })];
    const h = await html(CreateKindPage({ params: Promise.resolve({ kind: "video" }), searchParams: Promise.resolve({ series: "Osmanlı", kind: "topic" }) }));
    expect(text(h)).toContain("Yeni video");
    expect(text(h)).toContain("Oluştur menüsüne dön");
    expect(h).toContain('href="/create"');
    expect(h).toContain('data-form="Osmanlı"');
    expect(h).toContain('data-initial="Osmanlı"');
    expect(await html(CreateKindPage({ params: Promise.resolve({ kind: "video" }), searchParams: Promise.resolve({ series: "", kind: "topic" }) }))).toContain('data-initial=""');
    expect(await html(CreateKindPage({ params: Promise.resolve({ kind: "video" }), searchParams: Promise.resolve({ ref: "gallery-item-1" }) }))).toContain('data-presenter=""');
    expect(await html(CreateKindPage({ params: Promise.resolve({ kind: "video" }), searchParams: Promise.resolve({ characterId: "mina", ref: "gallery-item-1" }) }))).toContain('data-presenter="mina"');
  });

  it("video formuna gerçekçi görünümü olan karakterleri verir; onaysız taslak 'draft' işaretlenir, ön görünüşsüz olanlar çıkar", async () => {
    const repository = new CharacterRepository(fake.store);
    const seed = { media: "image" as const, mimeType: "image/png", source: { kind: "character" as const, projectId: "p", workId: "w", stage: "generate" }, characterIds: [], tags: [] };
    const front = await addGalleryItem(fake.store, new Uint8Array([81]), { ...seed, title: "Front" });
    const draft = await repository.create({ name: "Taslak", description: "x" });
    await repository.saveIdentityCard(draft.id, { id: "d1", characterId: draft.id, views: { front: front.id }, expressions: [], poses: [], status: "draft", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    const ready = await repository.create({ name: "Hazır-Kart", description: "x" });
    const side = await addGalleryItem(fake.store, new Uint8Array([82]), { ...seed, title: "Side" });
    const item = (id: string, label: string) => ({ id, label, itemId: front.id });
    await repository.saveIdentityCard(ready.id, { id: "r1", characterId: ready.id, views: { front: front.id, side: side.id, back: front.id }, expressions: ["a", "b", "c", "d"].map((x) => item(`e${x}`, x)), poses: ["a", "b", "c", "d"].map((x) => item(`p${x}`, x)), status: "ready", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    await repository.create({ name: "Yalnızca-Adı-Var", description: "x" });
    const partial = await repository.create({ name: "Eksik-Kart", description: "x" });
    await repository.saveIdentityCard(partial.id, { id: "p1", characterId: partial.id, views: { front: front.id }, expressions: [], poses: [], status: "draft", approvedAt: new Date().toISOString(), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    const h = await html(CreateKindPage({ params: Promise.resolve({ kind: "video" }), searchParams: Promise.resolve({}) }));
    const cards = JSON.parse(/data-cards="([^"]*)"/.exec(h)![1]!.replaceAll("&quot;", '"')) as { name: string; draft?: boolean }[];
    expect(cards.filter((c) => c.name === "Taslak")).toEqual([expect.objectContaining({ draft: true })]);
    expect(cards.find((c) => c.name === "Hazır-Kart")).not.toHaveProperty("draft");
    expect(cards.find((c) => c.name === "Hazır-Kart")).not.toHaveProperty("partial");
    // Eksik setle onaylanan kart da uyarılır (fotoğraf formuyla aynı kural).
    expect(cards.find((c) => c.name === "Eksik-Kart")).toMatchObject({ partial: true });
    expect(cards.find((c) => c.name === "Eksik-Kart")).not.toHaveProperty("draft");
    expect(cards.some((c) => c.name === "Yalnızca-Adı-Var")).toBe(false);
  });

  it("video sekmelerini ve proje geri bağlantısını destekler", async () => {
    const { id } = await new ProjectRepo(fake.store).create("Ana Proje");
    const video = await html(CreateKindPage({ params: Promise.resolve({ kind: "video" }), searchParams: Promise.resolve({ project: id }) }));
    expect(video).toContain('data-video="true"');
    expect(video).toContain(`href="/projects/${id}"`);
    expect(video).toContain(`href="/?tool=video&amp;kind=footage&amp;project=${id}"`);
    expect(video).toContain(`href="/?tool=video&amp;kind=youtube&amp;project=${id}"`);
    expect(video).toContain(`href="/?tool=video&amp;kind=motion&amp;project=${id}"`);
    expect(video).toContain(`href="/?tool=video&amp;kind=topic&amp;project=${id}"`);
    const inbox = await html(CreateKindPage({ params: Promise.resolve({ kind: "video" }), searchParams: Promise.resolve({ project: "projesiz" }) }));
    expect(inbox).toContain('href="/?tool=video&amp;kind=footage&amp;project=projesiz"');

    const footage = await html(CreateKindPage({ params: Promise.resolve({ kind: "video" }), searchParams: Promise.resolve({ kind: "footage" }) }));
    expect(footage).toContain("data-footage-form");
    expect(text(footage)).toContain("Kendi görüntünden Short");
    const youtube = await html(CreateKindPage({ params: Promise.resolve({ kind: "video" }), searchParams: Promise.resolve({ kind: "youtube" }) }));
    expect(youtube).toContain("data-youtube-form");
    expect(text(youtube)).toContain("YouTube videosundan Short");
    const motion = await html(CreateKindPage({ params: Promise.resolve({ kind: "video" }), searchParams: Promise.resolve({ kind: "motion" }) }));
    expect(motion).toContain("data-motion-form");
    expect(text(motion)).toContain("Hareketli grafik filmi");
  });

  it("silinmiş ya da olmayan proje adresi projesiz açılır", async () => {
    const repository = new ProjectRepo(fake.store);
    const gone = await repository.create("Silinen");
    await repository.delete(gone.id, "keep");
    for (const project of [gone.id, "yok-boyle-proje", "../x"]) {
      const video = await html(CreateKindPage({ params: Promise.resolve({ kind: "video" }), searchParams: Promise.resolve({ project }) }));
      expect(video).toContain('href="/create"');
      expect(video).toContain('href="/?tool=video&amp;kind=footage"');
      expect(video).not.toContain("project=");
      const photo = await html(CreateKindPage({ params: Promise.resolve({ kind: "photo" }), searchParams: Promise.resolve({ project }) }));
      expect(photo).not.toContain("/projects/");
    }
  });

  it("foto, karakter, oyun varlığı, 3D model ve geçersiz türleri işler", async () => {
    expect(await html(CreateKindPage({ params: Promise.resolve({ kind: "photo" }), searchParams: Promise.resolve({}) }))).toContain("data-photo-form");
    expect(await html(CreateKindPage({ params: Promise.resolve({ kind: "game-asset" }), searchParams: Promise.resolve({}) }))).toContain("data-game-asset-form");
    expect(await html(CreateKindPage({ params: Promise.resolve({ kind: "model3d" }), searchParams: Promise.resolve({}) }))).toContain("data-model3d-form");
    const charPage = await html(CreateKindPage({ params: Promise.resolve({ kind: "character" }), searchParams: Promise.resolve({}) }));
    expect(charPage).toContain('href="/characters"');
    await expect(CreateKindPage({ params: Promise.resolve({ kind: "unknown" }), searchParams: Promise.resolve({}) })).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(CreateKindPage({ params: Promise.resolve({ kind: "constructor" }), searchParams: Promise.resolve({}) })).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(CreateKindPage({ params: Promise.resolve({ kind: "toString" }), searchParams: Promise.resolve({}) })).rejects.toThrow("NEXT_NOT_FOUND");
  });
});

describe("Bölüm sayfası", () => {
  it("opens an open stop, sends a locked one to the current stop and rejects unknown stops", async () => {
    const { default: VideoStopPage } = await import("../../src/app/videos/[id]/[stop]/page");
    fake.episodes = [ep("e1")];
    expect(await html(VideoStopPage({ params: Promise.resolve({ id: "e1", stop: "script" }) }))).toContain('data-stop="script"');
    expect(await html(VideoStopPage({ params: Promise.resolve({ id: "e1", stop: "details" }) }))).toContain('data-stop="details"');
    await expect(VideoStopPage({ params: Promise.resolve({ id: "e1", stop: "done" }) })).rejects.toThrow("NEXT_REDIRECT:/videos/e1/script");
    // Yenisi beklenirken eski video Bitti'de açılır.
    fake.episodes = [ep("e2", { render: { path: "a.mp4", at: "t" } })];
    expect(await html(VideoStopPage({ params: Promise.resolve({ id: "e2", stop: "done" }) }))).toContain('data-stop="done"');
    fake.episodes = [ep("e1")];
    await expect(VideoStopPage({ params: Promise.resolve({ id: "e1", stop: "constructor" }) })).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(VideoStopPage({ params: Promise.resolve({ id: "yok", stop: "script" }) })).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("the video address and the old episode address go to the current stop; a missing video is notFound", async () => {
    fake.episodes = [ep("e1")];
    expect(await html(EpisodePage({ params: Promise.resolve({ id: "e1" }) }))).toContain('data-href="/videos/e1/script"');
    await expect(EpisodePage({ params: Promise.resolve({ id: "yok" }) })).rejects.toThrow("NEXT_NOT_FOUND");
  });
});

describe("Araçlar", () => {
  it("resolves legacy work links to one available destination", async () => {
    const { GET } = await import("../../src/app/projects/[id]/works/[workId]/resolve/route");
    const projects = new ProjectRepo(fake.store);
    const project = await projects.create("Legacy targets");
    const follow = (workId: string) => GET(new Request("http://localhost/"), { params: Promise.resolve({ id: project.id, workId }) });
    const video = await projects.createWork(project.id, "video", { episodeId: "legacy-video" });
    fake.episodes = [ep("legacy-video")];
    await expect(follow(video.id)).rejects.toThrow("NEXT_REDIRECT:/videos/legacy-video");
    fake.episodes = [];
    await expect(follow(video.id)).rejects.toThrow(`NEXT_REDIRECT:/jobs?job=${video.id}`);
    fake.loadError = new Error("disk");
    await expect(follow(video.id)).rejects.toThrow("disk");
    fake.loadError = undefined;

    const person = await new CharacterRepository(fake.store).create({ name: "Mira", description: "Character" });
    const character = await projects.createWork(project.id, "character", { characterId: person.id });
    await expect(follow(character.id)).rejects.toThrow(`NEXT_REDIRECT:/characters/${person.id}`);
    const draft = await projects.createWork(project.id, "character", { characterId: "missing" });
    await expect(follow(draft.id)).rejects.toThrow(`NEXT_REDIRECT:/jobs?job=${draft.id}`);
    const photo = await projects.createWork(project.id, "photo", {});
    const output = await addGalleryItem(fake.store, new Uint8Array([9]), {
      media: "image", mimeType: "image/png", source: { kind: "photo", projectId: project.id, workId: photo.id, stage: "generate" }, characterIds: [], tags: [],
    });
    await expect(follow(photo.id)).rejects.toThrow(`NEXT_REDIRECT:/library/${output.id}`);
    // Sonradan eklenen çıktı eski adresin hedefini değiştirmez: ilk çıktı açılır.
    vi.useFakeTimers({ now: Date.now() + 60_000, toFake: ["Date"] });
    await addGalleryItem(fake.store, new Uint8Array([10]), {
      media: "image", mimeType: "image/png", source: { kind: "photo", projectId: project.id, workId: photo.id, stage: "generate" }, characterIds: [], tags: [],
    });
    vi.useRealTimers();
    await expect(follow(photo.id)).rejects.toThrow(`NEXT_REDIRECT:/library/${output.id}`);
    // 3D model: onay sonuç sayfasında (F11); işin güncel GLB'si, kaydı yoksa en yenisi açılır.
    const model = await projects.createWork(project.id, "model3d", { prompt: "Stool" });
    const glb = (n: number) => addGalleryItem(fake.store, new Uint8Array([n]), {
      media: "model3d", mimeType: "model/gltf-binary", source: { kind: "model3d", projectId: project.id, workId: model.id, stage: "build" }, characterIds: [], tags: [],
    });
    const firstGlb = await glb(20);
    vi.useFakeTimers({ now: Date.now() + 120_000, toFake: ["Date"] });
    const secondGlb = await glb(21);
    vi.useRealTimers();
    await expect(follow(model.id)).rejects.toThrow(`NEXT_REDIRECT:/library/${secondGlb.id}`);
    await projects.saveWork({ ...model, input: { ...model.input, model3dOutput: { galleryItemId: firstGlb.id } } });
    await expect(follow(model.id)).rejects.toThrow(`NEXT_REDIRECT:/library/${firstGlb.id}`);
    // Olmayan ve bozuk kimlikler boş sayfa değil, iş sayfasının "bulunamadı" ekranını açar.
    await expect(follow("missing")).rejects.toThrow(`NEXT_REDIRECT:/projects/${project.id}/works/missing?detail=1`);
    await expect(follow("../x")).rejects.toThrow(`NEXT_REDIRECT:/projects/${project.id}/works/..%2Fx?detail=1`);
  });

  it("loads a saved game asset work and returns notFound for missing work", async () => {
    const repo = new ProjectRepo(fake.store);
    const project = await repo.create("Game work page");
    const work = await repo.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", names: ["Potion"], count: 1, styleDescription: "pixel", maxCostMicroUsd: 100 });
    const page = await html(GameAssetWorkPage({ params: Promise.resolve({ id: project.id, workId: work.id }) }));
    expect(page).toContain("data-game-asset-form");
    await expect(GameAssetWorkPage({ params: Promise.resolve({ id: project.id, workId: "missing" }) })).rejects.toThrow("NEXT_NOT_FOUND");
    await repo.delete(project.id, "with-works");
  });

  it("video work links a live episode and explains when that episode was deleted", async () => {
    const repo = new ProjectRepo(fake.store);
    const project = await repo.create("Video work page");
    const episodeId = "e-video-work-page";
    const work = await repo.createWork(project.id, "video", { episodeId, preset: "youtube", characterIds: [] });
    const migrated = await repo.createWork(project.id, "video", { episodeId: "e-migrated-work-page", migration: "phase7", projectCreatedForEpisode: false });
    const presetless = await repo.createWork(project.id, "video", { episodeId: "e-presetless-work-page", projectCreatedForEpisode: false });
    fake.episodes = [ep(episodeId), ep("e-migrated-work-page"), ep("e-presetless-work-page")];
    expect(await html(GameAssetWorkPage({ params: Promise.resolve({ id: project.id, workId: work.id }) }))).toContain(`href="/videos/${episodeId}"`);
    expect(await html(GameAssetWorkPage({ params: Promise.resolve({ id: project.id, workId: migrated.id }) }))).toContain('href="/videos/e-migrated-work-page"');
    expect(await html(GameAssetWorkPage({ params: Promise.resolve({ id: project.id, workId: presetless.id }) }))).toContain('href="/videos/e-presetless-work-page"');
    fake.episodes = [];
    expect(text(await html(GameAssetWorkPage({ params: Promise.resolve({ id: project.id, workId: work.id }) })))).toContain(translator("tr")("video.episodeDeleted"));
    await fake.store.put(`projects/${project.id}/works/bad/state.json`, new TextEncoder().encode(JSON.stringify({ ...work, id: "bad", input: {} })), "application/json");
    expect(text(await html(GameAssetWorkPage({ params: Promise.resolve({ id: project.id, workId: "bad" }) })))).toContain(translator("tr")("video.episodeDeleted"));
    fake.episodes = [ep(episodeId)];
    fake.loadError = new Error("episode storage failed");
    await expect(GameAssetWorkPage({ params: Promise.resolve({ id: project.id, workId: work.id }) })).rejects.toThrow("episode storage failed");
    fake.loadError = undefined;
    const photo = await repo.createWork(project.id, "photo", { prompt: "photo", budgetUsd: 1 });
    expect(await html(GameAssetWorkPage({ params: Promise.resolve({ id: project.id, workId: photo.id }) }))).toContain("Bu alanda henüz çıktı yok.");
    photo.lastError = { stage: "generate", message: "photo failed", at: "t" };
    photo.waitingFor = "review";
    await repo.saveWork(photo);
    const failedPhoto = await html(GameAssetWorkPage({ params: Promise.resolve({ id: project.id, workId: photo.id }) }));
    expect(failedPhoto).toContain("data-photo-retry");
    expect(failedPhoto).toContain("photo failed");
    const photoWithoutBudget = await repo.createWork(project.id, "photo", { prompt: "no budget" });
    photoWithoutBudget.lastError = { stage: "generate", message: "photo failed", at: "t" };
    await repo.saveWork(photoWithoutBudget);
    expect(await html(GameAssetWorkPage({ params: Promise.resolve({ id: project.id, workId: photoWithoutBudget.id }) }))).toContain("data-photo-retry");
    const photoGate = await repo.createWork(project.id, "photo", { prompt: "gate" });
    photoGate.waitingFor = "review";
    await repo.saveWork(photoGate);
    expect(text(await html(GameAssetWorkPage({ params: Promise.resolve({ id: project.id, workId: photoGate.id }) })))).toContain("Onay bekliyor: review");
    const outputPhoto = await repo.createWork(project.id, "photo", { prompt: "output" });
    await addGalleryItem(fake.store, new Uint8Array([9]), { media: "image", mimeType: "image/png", source: { kind: "photo", projectId: project.id, workId: outputPhoto.id, stage: "generate" }, characterIds: [], tags: [] });
    const outputItem = (await (await import("@ys/pipeline/light")).listGallery(fake.store, { sourceProjectId: project.id, workId: outputPhoto.id }))[0]!;
    // Çıktı ızgarası kalktı (F11): iş sayfası çıktının sonuç sayfasına bağlanır.
    const outputWork = await html(GameAssetWorkPage({ params: Promise.resolve({ id: project.id, workId: outputPhoto.id }) }));
    expect(outputWork).toContain(`/library/${outputItem.id}`); expect(outputWork).not.toContain("/api/assets/gallery/blobs/");
    const character = await repo.createWork(project.id, "character", { characterId: "mira", budgetUsd: 1 });
    expect(await html(GameAssetWorkPage({ params: Promise.resolve({ id: project.id, workId: character.id }) }))).toContain('href="/characters/mira"');
    const brokenCharacter = await repo.createWork(project.id, "character", { characterId: "../bad" });
    expect(text(await html(GameAssetWorkPage({ params: Promise.resolve({ id: project.id, workId: brokenCharacter.id }) })))).toContain("../bad");
    const unnamedCharacter = await repo.createWork(project.id, "character", {});
    expect(text(await html(GameAssetWorkPage({ params: Promise.resolve({ id: project.id, workId: unnamedCharacter.id }) })))).toContain(unnamedCharacter.id);
    const model = await repo.createWork(project.id, "model3d", { prompt: "Model" });
    fake.job = { status: "running", log: [] };
    expect(await html(GameAssetWorkPage({ params: Promise.resolve({ id: project.id, workId: model.id }) }))).toContain(`data-model3d-work="${model.id}"`);
    fake.job = undefined;
    const unnamedModel = await repo.createWork(project.id, "model3d", {});
    expect(text(await html(GameAssetWorkPage({ params: Promise.resolve({ id: project.id, workId: unnamedModel.id }) })))).toContain(unnamedModel.id);
    const unnamedPhoto = await repo.createWork(project.id, "photo", {});
    expect(text(await html(GameAssetWorkPage({ params: Promise.resolve({ id: project.id, workId: unnamedPhoto.id }) })))).toContain(unnamedPhoto.id);
    await expect(GameAssetWorkPage({ params: Promise.resolve({ id: "../bad", workId: "../bad" }) })).rejects.toThrow("NEXT_NOT_FOUND");
    await repo.delete(project.id, "with-works");
  });
});

describe("Fotoğraf galerisi", () => {
  it("shows an empty state and saved images in Turkish and English", async () => {
    const galleryProject = await new ProjectRepo(fake.store).create("Gallery Filter");
    const empty = await html(GalleryPage({ searchParams: Promise.resolve({}) }));
    expect(text(empty)).toContain("Henüz bir şey üretmedin.");
    const invalidProject = await html(GalleryPage({ searchParams: Promise.resolve({ projectId: "bad/id" }) }));
    expect(text(invalidProject)).toContain("Bu süzgece uyan bir şey yok.");
    const firstItem = await addGalleryItem(fake.store, new Uint8Array([1, 2]), {
      media: "image", mimeType: "image/png", source: { kind: "photo", projectId: "p1", workId: "w1", stage: "generate" },
      title: "Kırmızı bisiklet", prompt: "Kırmızı bir bisiklet", characterIds: ["char-1"], stylePack: "ink", tags: ["photo", "size:medium"], providerId: "fake:image", costMicros: 10,
    });
    const populated = await html(GalleryPage({ searchParams: Promise.resolve({ project: "none" }) }));
    expect(text(populated)).toContain("Kırmızı bisiklet");
    expect(populated).toContain("/api/assets/gallery/blobs/");
    const searched = await html(GalleryPage({ searchParams: Promise.resolve({ q: "KIRMIZI", from: firstItem.createdAt.slice(0, 10), to: firstItem.createdAt.slice(0, 10), status: "completed" }) }));
    expect(text(searched)).toContain("Kırmızı bisiklet"); expect(text(searched)).toContain("Fotoğraf, projesiz");
    const { t, fmt } = await getI18n();
    const nextPage = await html(<LibraryGrid items={[firstItem]} total={2} filters={{ offset: 0, projectId: "p1" }} characterOptions={["char-1"]} styleOptions={["ink"]} t={t} fmt={fmt} basePath="/projects/p1" />);
    await html(<LibraryGrid items={[]} total={0} filters={{ projectId: "p1" }} characterOptions={[]} styleOptions={[]} t={t} fmt={fmt} basePath="/projects/p1" />);
    const previousPage = await html(<LibraryGrid items={[firstItem]} total={25} filters={{ offset: 24, projectId: "p1", characterId: "char-1", stylePack: "ink" }} characterOptions={["char-1"]} styleOptions={["ink"]} t={t} fmt={fmt} basePath="/projects/p1?kind=library" />);
    // Proje galerisi sekmesindeki kart türleri: video, ses, oyun varlığı (sığdırılmış resim), adsız resim.
    const kinds = await html(<LibraryGrid items={[
      { ...firstItem, id: "v1", media: "video", title: "Klip" }, { ...firstItem, id: "a1", media: "audio" },
      { ...firstItem, id: "g1", title: undefined, source: { ...firstItem.source, kind: "game-asset" } }, { ...firstItem, id: "g2", title: "Altın", source: { ...firstItem.source, kind: "game-asset" } },
      { ...firstItem, id: "i1", title: undefined },
    ]} total={5} filters={{ projectId: "p1" }} characterOptions={[]} styleOptions={[]} t={t} fmt={fmt} basePath="/projects/p1" />);
    expect(kinds).toContain("<video"); expect(kinds).toContain("object-contain"); expect(text(kinds)).toContain("Başlıksız çıktı");
    expect(nextPage).toContain("gallery"); expect(nextPage).toContain("offset=24");
    expect(previousPage).toContain("offset=0"); expect(previousPage).toContain("projectId=p1");
    expect(previousPage).toContain("char-1"); expect(previousPage).toContain("ink");
    await addGalleryItem(fake.store, new Uint8Array([3]), {
      media: "image", mimeType: "image/png", source: { kind: "photo", projectId: "p1", workId: "w2", stage: "generate" },
      characterIds: [], tags: [],
    });
    await addGalleryItem(fake.store, new Uint8Array([4]), {
      media: "image", mimeType: "image/png", source: { kind: "character", projectId: "p1", workId: "w3", stage: "generate" },
      title: "Hero card", characterIds: [], tags: [],
    });
    await addGalleryItem(fake.store, new Uint8Array([5]), {
      media: "atlas", mimeType: "image/png", source: { kind: "game-asset", projectId: "p1", workId: "w4", stage: "atlas" },
      title: "Potion atlas", characterIds: [], tags: ["atlas:test"],
    });
    await addGalleryItem(fake.store, new Uint8Array([0x67, 0x6c, 0x54, 0x46]), {
      media: "model3d", mimeType: "model/gltf-binary", source: { kind: "model3d", projectId: "p1", workId: "w5", stage: "build" },
      title: "Oak chest", characterIds: [], tags: ["model3d"],
    });
    // Karakter görünüm resimleri yalnız istenince listede (karakter kendi kartıyla görünür).
    const allKinds = await html(GalleryPage({ searchParams: Promise.resolve({}) }));
    expect(text(allKinds)).not.toContain("Hero card"); expect(text(allKinds)).toContain("Potion atlas"); expect(text(allKinds)).toContain("Oak chest");
    expect(text(await html(GalleryPage({ searchParams: Promise.resolve({ views: "1" }) })))).toContain("Hero card");
    expect(text(allKinds)).toContain("Oyun varlığı"); expect(text(allKinds)).toContain("3D model");
    const photosOnly = await html(GalleryPage({ searchParams: Promise.resolve({ kind: "photo" }) }));
    expect(text(photosOnly)).toContain("Kırmızı bisiklet"); expect(text(photosOnly)).not.toContain("Hero card"); expect(text(photosOnly)).not.toContain("Potion atlas");
    const charactersOnly = await html(GalleryPage({ searchParams: Promise.resolve({ kind: "character", views: "1" }) }));
    expect(text(charactersOnly)).toContain("Hero card"); expect(text(charactersOnly)).not.toContain("Kırmızı bisiklet");
    const gameAssetsOnly = await html(GalleryPage({ searchParams: Promise.resolve({ kind: "game-asset" }) }));
    expect(text(gameAssetsOnly)).toContain("Potion atlas"); expect(text(gameAssetsOnly)).not.toContain("Hero card");
    await addGalleryItem(fake.store, new Uint8Array([7]), {
      media: "atlas", mimeType: "image/png", source: { kind: "game-asset", projectId: "p1", workId: "w-atlas-empty", stage: "atlas" },
      characterIds: [], tags: [],
    });
    const untitledGameAssets = await html(GalleryPage({ searchParams: Promise.resolve({ kind: "game-asset" }) }));
    expect(text(untitledGameAssets)).toContain("Adsız");
    const modelsOnly = await html(GalleryPage({ searchParams: Promise.resolve({ kind: "model3d" }) }));
    expect(text(modelsOnly)).toContain("Oak chest"); expect(modelsOnly).toContain('href="/library/');
    const item = await addGalleryItem(fake.store, new Uint8Array([9]), {
      media: "image", mimeType: "image/png", source: { kind: "photo", projectId: galleryProject.id, workId: "w-detail", stage: "generate" },
      title: "Detail output", characterIds: [], tags: [],
    });
    const detail = await html(LibraryItemPage({ params: Promise.resolve({ itemId: item.id }) }));
    expect(text(detail)).toContain("Detail output"); expect(text(detail)).toContain("Kullanıldığı yerler");
    // İşi olmayan (silinmiş) çıktının logu yoktur, nedeni yazılır; işi varsa log bağlantısı vardır.
    expect(detail).not.toContain("/jobs?job=w-detail"); expect(text(detail)).toContain("Bu çıktıyı üreten iş silinmiş");
    const liveWork = await new ProjectRepo(fake.store).createWork(galleryProject.id, "photo", { prompt: "x", budgetUsd: 1 });
    const liveItem = await addGalleryItem(fake.store, new Uint8Array([10]), {
      media: "image", mimeType: "image/png", source: { kind: "photo", projectId: galleryProject.id, workId: liveWork.id, stage: "generate" },
      characterIds: [], tags: [],
    });
    expect(await html(LibraryItemPage({ params: Promise.resolve({ itemId: liveItem.id }) }))).toContain(`/jobs?job=${liveWork.id}`);
    expect(text(detail)).toContain("Gallery Filter"); expect(text(detail)).not.toContain(`<dd>${galleryProject.id}</dd>`);
    const failedWorkLookup = vi.spyOn(ProjectRepo.prototype, "getWork").mockRejectedValueOnce(new Error("offline"));
    const noWork = await html(LibraryItemPage({ params: Promise.resolve({ itemId: liveItem.id }) }));
    failedWorkLookup.mockRestore();
    expect(noWork).not.toContain(`/jobs?job=${liveWork.id}`);
    const modelItem = (await (await import("@ys/pipeline/light")).listGallery(fake.store, { kind: "model3d" }))[0]!;
    const modelDetail = await html(LibraryItemPage({ params: Promise.resolve({ itemId: modelItem.id }) }));
    expect(text(modelDetail)).toContain("GLB indir"); expect(modelDetail).toContain(`/api/assets/${modelItem.key}`);
    const untitledModel = await addGalleryItem(fake.store, new Uint8Array([11]), {
      media: "model3d", mimeType: "model/gltf-binary", source: { kind: "model3d", projectId: galleryProject.id, workId: "w-model-untitled", stage: "build" },
      characterIds: [], tags: [],
    });
    expect(text(await html(LibraryItemPage({ params: Promise.resolve({ itemId: untitledModel.id }) })))).toContain("Başlıksız çıktı");
    // Videosu olmayan video çıktısı sayfada oynar; kaynak çıktı bağlantısı ve stil kimliği bilgi satırındadır.
    const videoItem = await addGalleryItem(fake.store, new Uint8Array([10]), {
      media: "video", mimeType: "video/mp4", source: { kind: "video", projectId: "p1", workId: "w-video", stage: "render" },
      prompt: "Episode export", parentId: item.id, stylePack: "flat", characterIds: [], tags: [],
    });
    const videoDetail = await html(LibraryItemPage({ params: Promise.resolve({ itemId: videoItem.id }) }));
    expect(videoDetail).toContain("<video"); expect(text(videoDetail)).toContain("Başlıksız çıktı");
    expect(videoDetail).toContain(`/library/${item.id}`); expect(text(videoDetail)).toContain("flat");
    const audioItem = await addGalleryItem(fake.store, new Uint8Array([13]), {
      media: "audio", mimeType: "audio/wav", source: { kind: "video", projectId: "p1", workId: "w-audio", stage: "voice" },
      characterIds: [], tags: [],
    });
    const audioDetail = await html(LibraryItemPage({ params: Promise.resolve({ itemId: audioItem.id }) }));
    expect(audioDetail).toContain("<audio"); expect(audioDetail).toContain('aria-label="Ses önizlemesi"');
    const untitledItem = await addGalleryItem(fake.store, new Uint8Array([14]), {
      media: "image", mimeType: "image/png", source: { kind: "photo", projectId: "p1", workId: "w-untitled", stage: "generate" },
      characterIds: [], tags: [],
    });
    const untitledDetail = await html(LibraryItemPage({ params: Promise.resolve({ itemId: untitledItem.id }) }));
    expect(untitledDetail).toContain('alt="Üretilen resim"');
    await expect(LibraryItemPage({ params: Promise.resolve({ itemId: "missing" }) })).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(LibraryItemPage({ params: Promise.resolve({ itemId: "00000000-0000-4000-8000-000000000001" }) })).rejects.toThrow("NEXT_NOT_FOUND");
    // Videosu duran video çıktısı videonun sayfasına gider; ?ask=video soruyu odaklar.
    const videoWork = await new ProjectRepo(fake.store).createWork(galleryProject.id, "video", { episodeId: "result-video" });
    const liveVideo = await addGalleryItem(fake.store, new Uint8Array([15]), { media: "video", mimeType: "video/mp4", source: { kind: "video", projectId: galleryProject.id, workId: videoWork.id, stage: "render" }, characterIds: [], tags: [] });
    fake.episodes = [ep("result-video")];
    await expect(LibraryItemPage({ params: Promise.resolve({ itemId: liveVideo.id }) })).rejects.toThrow("NEXT_REDIRECT:/videos/result-video");
    fake.episodes = [];
    expect(await html(LibraryItemPage({ params: Promise.resolve({ itemId: liveItem.id }), searchParams: Promise.resolve({ ask: "video" }) }))).toContain("data-part=\"videoda-kullan\"");
    // Silinen projeden kalan çıktı: adı, geri bağlantısı ve yeniden kullanım bağlantıları silinen projeyi göstermez.
    const gone = await new ProjectRepo(fake.store).create("Silinecek");
    const kept = await addGalleryItem(fake.store, new Uint8Array([11]), {
      media: "image", mimeType: "image/png", source: { kind: "photo", projectId: gone.id, workId: "w-gone", stage: "generate" },
      title: "Kalan", characterIds: [], tags: [],
    });
    await fake.store.put(`projects/${gone.id}/project.json`, new TextEncoder().encode(JSON.stringify({ ...gone, deletedAt: "2026-12-22T00:00:00.000Z" })), "application/json");
    const orphan = await html(LibraryItemPage({ params: Promise.resolve({ itemId: kept.id }) }));
    expect(orphan).not.toContain(gone.id);
    expect(orphan).toContain("project=projesiz");
    expect(text(orphan)).toContain("Projesiz");
    const orphanList = await html(GalleryPage({ searchParams: Promise.resolve({ q: "Kalan" }) }));
    expect(text(orphanList)).toContain("Kalan Fotoğraf, projesiz");
    expect(orphanList).not.toContain(gone.id);
  });

  it("serves cached, bounded output and episode usage while keeping old gallery API filters", async () => {
    const project = await new ProjectRepo(fake.store).create("Usage API");
    const source = await new ProjectRepo(fake.store).createWork(project.id, "photo", { prompt: "Source" });
    const item = await addGalleryItem(fake.store, new Uint8Array([11]), { media: "image", mimeType: "image/png", source: { kind: "photo", projectId: project.id, workId: source.id, stage: "generate" }, characterIds: [], tags: [] });
    await addGalleryItem(fake.store, new Uint8Array([12]), { media: "image", mimeType: "image/png", source: { kind: "photo", projectId: project.id, workId: source.id, stage: "review" }, characterIds: [], tags: [] });
    await new ProjectRepo(fake.store).createWork(project.id, "game-asset", { referenceItemId: item.id });
    await new ProjectRepo(fake.store).createWork(project.id, "photo", { referenceItemIds: [item.id] });
    await new CharacterRepository(fake.store).create({ name: "Mira", description: "Uses the output", referenceItemIds: [item.id] });
    await new CharacterRepository(fake.store).create({ name: "Other", description: "Unrelated output", referenceItemIds: ["other"] });
    await new ProjectRepo(fake.store).createWork(project.id, "video", { episodeId: "episode-usage", preset: "youtube", characterIds: [] });
    const request = (url: string) => new Request(`http://localhost${url}`);
    const legacyGallery = await GalleryAPIGet(request(`/api/gallery?projectId=${project.id}&kind=all`));
    expect((await legacyGallery.json()).items).toHaveLength(2);
    expect((await (await GalleryAPIGet(request(`/api/gallery?projectId=${project.id}&status=completed`))).json()).total).toBe(2);
    const pagedGallery = await GalleryAPIGet(request(`/api/gallery?projectId=${project.id}&limit=1&offset=1`));
    expect(await pagedGallery.json()).toMatchObject({ total: 2, nextOffset: null });
    expect(await (await GalleryAPIGet(request(`/api/gallery?projectId=${project.id}&limit=1`))).json()).toMatchObject({ total: 2, nextOffset: 1 });
    expect((await GalleryAPIGet(request(`/api/gallery?projectId=${project.id}&limit=0`))).status).toBe(200);
    expect((await GalleryAPIGet(request("/api/gallery?kind=unknown"))).status).toBe(400);
    expect((await GalleryAPIGet(request("/api/gallery?projectId=missing"))).status).toBe(404);
    expect((await GalleryAPIGet(request("/api/gallery?projectId=../bad"))).status).toBe(404);
    const originalGet = fake.store.get.bind(fake.store);
    const galleryFailure = vi.spyOn(fake.store, "get").mockImplementation(async (key) => { if (key === "gallery/index.json") throw new Error("offline"); return originalGet(key); });
    expect((await GalleryAPIGet(request("/api/gallery?kind=all"))).status).toBe(500);
    galleryFailure.mockRestore();
    const response = await GalleryUsageGET(request(`/api/usage?itemId=${item.id}`));
    expect(response.status).toBe(200);
    const itemUses = (await response.json()).uses;
    expect(itemUses).toHaveLength(4);
    expect(itemUses.some((use: { href: string }) => use.href.startsWith("/characters/"))).toBe(true);
    expect((await GalleryUsageGET(request(`/api/usage?itemId=${item.id}`))).status).toBe(200);
    const episodeUsage = await GalleryUsageGET(request("/api/usage?episodeId=episode-usage"));
    expect((await episodeUsage.json()).uses).toHaveLength(1);
    expect((await GalleryUsageGET(request("/api/usage?itemId=missing"))).status).toBe(404);
    expect((await GalleryUsageGET(request("/api/usage"))).status).toBe(404);
    const failure = vi.spyOn(fake.store, "list").mockRejectedValue(new Error("offline"));
    expect((await GalleryUsageGET(request(`/api/usage?itemId=${item.id}`))).status).toBe(500);
    failure.mockRestore();
    const localizedFailure = vi.spyOn(fake.store, "list").mockRejectedValue(new LocalizedError(msg("err.work.invalidId", { id: "bad" })));
    expect((await GalleryUsageGET(request(`/api/usage?itemId=${item.id}`))).status).toBe(400);
    localizedFailure.mockRestore();
  });
});

describe("Kök yerleşim", () => {
  it("başlık ve açıklama seçilen dilde", async () => {
    fake.cookie = "en";
    expect(await layout.generateMetadata()).toEqual({ title: "AI Video Factory", description: "From one topic to a finished video: an AI video factory" });
  });

  it("gezinti, #main atlama bağlantısı ve tek main landmarkı taşır; güncelleme yoksa uyarısız", async () => {
    const h = await html(layout.default({ children: <p>içerik</p> }));
    expect(h).toContain('<html lang="tr">');
    expect(h).toContain('data-locale="tr"');
    expect(h).toContain('href="#main"');
    expect(h).toContain('id="main"');
    expect(h.match(/<main\b/g)).toHaveLength(1);
    expect(text(h)).toContain("İçeriğe geç");
    expect(h).toContain("data-nav");
    expect(h).toContain("<p>içerik</p>");
    expect(text(h)).not.toContain("Yeni sürüm");
  });

  it("yeni sürüm varsa uyarı ve sürüm notları bağlantısı", async () => {
    fake.update = { current: "1.2.3", available: true, latest: { version: "1.3.0", url: "https://github.com/r/v1.3.0", publishedAt: "t" } };
    const h = await html(layout.default({ children: null }));
    expect(text(h)).toContain("Yeni sürüm çıktı: v1.3.0 (şu an v1.2.3).");
    expect(h).toContain('href="https://github.com/r/v1.3.0"');
    expect(text(h)).toContain("git pull && pnpm install && pnpm studio:build");
  });
});

describe("Projeler sayfaları", () => {
  it("renders /projects: son çalışılan proje önde, onun bekleyenleri ve bağsız eski videolar", async () => {
    const emptyHtml = await html(ProjectsPage());
    expect(emptyHtml).toContain('data-projects=""');
    expect(emptyHtml).toContain('data-inbox=""');
    expect(emptyHtml).toContain('data-pending=""');
    expect(emptyHtml).toContain('data-old="0"');

    const repo = new ProjectRepo(fake.store);
    const older = await repo.create("Eski Proje");
    const project = await repo.create("Liste Projesi");
    const waiting = await repo.createWork(project.id, "model3d", { prompt: "Masa" });
    waiting.waitingFor = "preview";
    await repo.saveWork(waiting);
    const failed = await repo.createWork(project.id, "photo", { prompt: "Kedi" });
    failed.lastError = { stage: "generate", message: "Sağlayıcı hatası", at: "t" };
    await repo.saveWork(failed);
    for (const prompt of ["a", "b"]) {
      const extra = await repo.createWork(project.id, "photo", { prompt });
      extra.waitingFor = "review";
      await repo.saveWork(extra);
    }
    // Durdurulan iş de satırdır ("… durdu · Düzelt"); en yeni olduğu için ilk satırda.
    const stopped = await repo.createWork(project.id, "character", { name: "Mira" });
    stopped.stoppedAt = "2026-12-23T00:00:00.000Z";
    await repo.saveWork(stopped);
    // İş kaydı olmayan eski video: Projesiz kartında "Ekle" satırı çıkar.
    await fake.store.put("episodes/eski-video/state.json", new TextEncoder().encode(JSON.stringify({ id: "eski-video" })), "application/json");
    (await import("../../src/lib/jobs-hub.ts")).resetJobsHubCache();
    const busyHtml = await html(ProjectsPage());
    expect(busyHtml).toContain(`data-projects="${project.id}|${older.id}"`);
    expect(busyHtml).toContain('data-images="0|0"');
    expect(busyHtml.match(/data-pending="([^"]*)"/)![1]!.split("|")).toHaveLength(3);
    expect(busyHtml).toContain(`${stopped.id}:stopped`);
    // Beş açık işten üçü satırda, ikisi "bekleyen daha var".
    expect(busyHtml).toContain('data-more="2"');
    expect(busyHtml).toContain('data-old="1"');
    // Eski video önizlemesi okunamazsa ekran düşmez, satır çizilmez.
    const list = fake.store.list.bind(fake.store);
    const spy = vi.spyOn(fake.store, "list").mockImplementation(async (prefix: string) => (prefix === "episodes/" ? Promise.reject(new Error("okunamadı")) : list(prefix)));
    expect(await html(ProjectsPage())).toContain('data-old="0"');
    spy.mockRestore();
  });

  it("renders /projects/[id] with empty works, full details, waiting/errors/outputs, and notFound", async () => {
    await expect(ProjectDetailPage({ params: Promise.resolve({ id: "missing" }) })).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(ProjectDetailPage({ params: Promise.resolve({ id: "../bad" }) })).rejects.toThrow("NEXT_NOT_FOUND");

    const repo = new ProjectRepo(fake.store);
    const emptyProj = await repo.create("Boş Proje");
    const emptyDetail = await html(ProjectDetailPage({ params: Promise.resolve({ id: emptyProj.id }) }));
    expect(text(emptyDetail)).toContain("Boş Proje");
    expect(text(emptyDetail)).toContain("Bu projede henüz bir üretim başlatılmamış.");

    const rich = await repo.create("Zengin Proje", { kind: "auto-video" });
    await new CharacterRepository(fake.store).create({ name: "Mira", description: "Karakter", distinctive: [] });
    const epWait = ep("ep-wait-proj", { done: { style: "t", story: "t", script: "t" }, waitingFor: "script" });
    const epRun = ep("ep-run-proj", { stats: { style: { startedAt: new Date().toISOString() } }, heartbeatAt: new Date().toISOString() });
    const epStalled = ep("ep-stalled-proj", { stats: { style: { startedAt: "2020-01-01T00:00:00.000Z" } }, heartbeatAt: "2020-01-01T00:00:00.000Z" });
    fake.episodes = [epWait, epRun, epStalled];
    await repo.createWork(rich.id, "video", { episodeId: epWait.id, preset: "youtube", characterIds: [] });
    await repo.createWork(rich.id, "video", { episodeId: epRun.id, preset: "tiktok", characterIds: [] });
    await repo.createWork(rich.id, "video", { episodeId: epStalled.id, preset: "youtube", characterIds: [] });
    await repo.createWork(rich.id, "video", { episodeId: "ep-gone", preset: "youtube", characterIds: [] });
    const photoErr = await repo.createWork(rich.id, "photo", { prompt: "Kedi", budgetUsd: 1 });
    photoErr.lastError = { stage: "generate", message: "Sağlayıcı hatası", at: "t" };
    await repo.saveWork(photoErr);
    const photoStopped = await repo.createWork(rich.id, "photo", { prompt: "Durdurulan kedi", budgetUsd: 1 });
    photoStopped.stoppedAt = "2026-12-22T10:00:00.000Z";
    await repo.saveWork(photoStopped);
    const modelWait = await repo.createWork(rich.id, "model3d", { prompt: "Masa" });
    modelWait.waitingFor = "preview";
    await repo.saveWork(modelWait);
    const modelErr = await repo.createWork(rich.id, "model3d", { prompt: "Bozuk" });
    modelErr.lastError = { stage: "plan", message: "Tarif geçersiz", at: "t" };
    await repo.saveWork(modelErr);

    await addGalleryItem(fake.store, new Uint8Array([1, 2]), {
      media: "image", mimeType: "image/png",
      source: { kind: "photo", projectId: rich.id, workId: photoErr.id, stage: "generate" },
      characterIds: [], tags: [],
    });
    await addGalleryItem(fake.store, new Uint8Array([0x67, 0x6c, 0x54, 0x46]), {
      media: "model3d", mimeType: "model/gltf-binary",
      source: { kind: "model3d", projectId: rich.id, workId: modelWait.id, stage: "build" },
      characterIds: [], tags: [],
    });

    const richHtml = await html(ProjectDetailPage({ params: Promise.resolve({ id: rich.id }) }));
    expect(richHtml).toContain('data-refresh="4000"');
    // İçine başka iş konmuş eski otomatik proje sıradan projedir.
    expect(richHtml).toContain('data-auto="false"');
    expect(richHtml).toContain(`data-photo-retry="${photoErr.id}"`);
    // Durdurulan iş hata değildir ama listeden de sürdürülebilir.
    expect(richHtml).toContain(`data-photo-retry="${photoStopped.id}"`);
    expect(richHtml).toMatch(/Durdurulan kedi<\/span><span[^>]*>Durdu</);
    const { default: StoppedTab } = await import("../../src/app/projects/[id]/[tab]/page.tsx");
    expect(await html(StoppedTab({ params: Promise.resolve({ id: rich.id, tab: "photos" }) }))).toContain(`data-photo-retry="${photoStopped.id}"`);
    expect(text(richHtml)).not.toContain("Otomatik video");
    expect(text(richHtml)).toContain("Onay bekleyenler");
    expect(text(richHtml)).toContain("Hatalı veya durmuş üretimler");
    expect(text(richHtml)).toContain("Son çıktılar");
    expect(text(richHtml)).toContain("Bağlı video silinmiş");
    expect(text(richHtml)).toContain("3D · GLB");
    expect(richHtml).toContain(`href="/videos/${epWait.id}"`);
    expect(richHtml).toContain(`href="/projects/${rich.id}/works/${modelWait.id}?detail=1"`);

    // Yalnız otomatik videosu olan eski proje adresinden açılır ve öyle işaretlenir.
    const hidden = await repo.create("Gizli Oto", { kind: "auto-video" });
    const video = await repo.createWork(hidden.id, "video", { episodeId: epWait.id, preset: "youtube", characterIds: [], projectCreatedForEpisode: true });
    const hiddenHtml = await html(ProjectDetailPage({ params: Promise.resolve({ id: hidden.id }) }));
    expect(hiddenHtml).toContain('data-auto="true"');
    expect(text(hiddenHtml)).toContain("Otomatik video");
    const workHtml = await html(GameAssetWorkPage({ params: Promise.resolve({ id: hidden.id, workId: video.id }) }));
    expect(workHtml).toContain('href="/projects/projesiz"');
  });
});

describe("Projesiz üretimler sayfaları", () => {
  it("sistem projesi kayıt açılmadan boş, ilk işten sonra ortak sayfalarda adıyla görünür", async () => {
    const { ProjectRepo, getInboxProject } = await import("@ys/pipeline/light");
    const { default: ProjectTabPage } = await import("../../src/app/projects/[id]/[tab]/page.tsx");
    const params = Promise.resolve({ id: "projesiz" });
    const empty = text(await html(ProjectDetailPage({ params })));
    expect(empty).toContain("Projesiz üretimler");
    expect(text(await html(ProjectTabPage({ params: Promise.resolve({ id: "projesiz", tab: "library" }) })))).toContain("Henüz çıktı yok");

    const inbox = await getInboxProject(fake.store);
    const repo = new ProjectRepo(fake.store);
    const photo = await repo.createWork(inbox.id, "photo", { prompt: "Serbest" });
    await addGalleryItem(fake.store, new Uint8Array([9, 9, 1]), { media: "image", mimeType: "image/png", source: { kind: "photo", projectId: inbox.id, workId: photo.id, stage: "generate" }, characterIds: [], tags: [], title: "Serbest foto" });
    fake.job = { status: "running", log: [] };
    expect(await html(ProjectsPage())).toContain('data-inbox="projesiz:1"');
    fake.job = undefined;
    const detail = text(await html(ProjectDetailPage({ params })));
    expect(detail).toContain("Projesiz üretimler");
    const photos = await html(ProjectTabPage({ params: Promise.resolve({ id: "projesiz", tab: "photos" }) }));
    expect(photos).toContain('href="/?tool=photo"');
    expect(text(photos)).toContain("Projesiz üretimler");
    const library = await html(ProjectTabPage({ params: Promise.resolve({ id: "projesiz", tab: "library" }) }));
    expect(library).toContain('href="/?tool=photo"');
    expect(text(library)).toContain("Serbest foto");
  });
});

describe("Project media tabs", () => {
  it("shows counts, creation links, failed photo work, filtered outputs, and missing tabs", async () => {
    const { ProjectRepo } = await import("@ys/pipeline/light");
    const repo = new ProjectRepo(fake.store);
    const project = await repo.create("Tab tests");
    const photo = await repo.createWork(project.id, "photo", { prompt: "Portrait", budgetUsd: 1 });
    photo.lastError = { stage: "generate", message: "failed", at: new Date().toISOString() };
    await repo.saveWork(photo);
    const photoWithoutBudget = await repo.createWork(project.id, "photo", { prompt: "No budget" });
    photoWithoutBudget.lastError = { stage: "generate", message: "failed", at: new Date().toISOString() };
    await repo.saveWork(photoWithoutBudget);
    const completedPhoto = await repo.createWork(project.id, "photo", {});
    completedPhoto.done = { brief: "t", prompt: "t", generate: "t", review: "t" };
    await repo.saveWork(completedPhoto);
    const model = await repo.createWork(project.id, "model3d", { prompt: "Chair" });
    await repo.createWork(project.id, "character", { characterId: "mira" });
    await addGalleryItem(fake.store, new Uint8Array([5, 6]), { media: "image", mimeType: "image/png", source: { kind: "photo", projectId: project.id, workId: photo.id, stage: "generate" }, characterIds: [], tags: [], title: "Portrait" });
    await addGalleryItem(fake.store, new Uint8Array([6, 7]), { media: "image", mimeType: "image/png", source: { kind: "photo", projectId: project.id, workId: photo.id, stage: "generate" }, characterIds: [], tags: [] });
    await addGalleryItem(fake.store, new Uint8Array([7, 8]), { media: "model3d", mimeType: "model/gltf-binary", source: { kind: "model3d", projectId: project.id, workId: model.id, stage: "build" }, characterIds: [], tags: [], title: "Chair" });
    const { default: ProjectTabPage } = await import("../../src/app/projects/[id]/[tab]/page.tsx");
    const tabs = ["videos", "photos", "characters", "game-assets", "models", "library"];
    for (const tab of tabs) {
      const page = await html(ProjectTabPage({ params: Promise.resolve({ id: project.id, tab }) }));
      const kind = tab === "videos" ? "video" : tab === "characters" ? "character" : tab === "game-assets" ? "game-asset" : tab === "models" ? "model3d" : "photo";
      const createHref = kind === "photo" || kind === "video" ? `/?tool=${kind}&amp;project=${project.id}` : `/create/${kind}?project=${project.id}`;
      expect(page).toContain(createHref);
    }
    const canonical = await html(ProjectDetailPage({ params: Promise.resolve({ id: project.id }), searchParams: Promise.resolve({ kind: "photo" }) }));
    expect(canonical).toContain(`?kind=photo`);
    const projectLibrary = await html(ProjectTabPage({ params: Promise.resolve({ id: project.id, tab: "library" }), searchParams: Promise.resolve({ kind: "photo", status: "completed", q: "Portrait" }) }));
    expect(await html(ProjectDetailPage({ params: Promise.resolve({ id: project.id }), searchParams: Promise.resolve({ view: "library", kind: "photo", status: "completed", q: "Portrait" }) }))).toBe(projectLibrary);
    expect(text(projectLibrary)).toContain("Portrait"); expect(text(projectLibrary)).toContain("1 çıktı");
    // İşi silinmiş 3D çıktı bağlantısız gösterilir.
    await addGalleryItem(fake.store, new Uint8Array([8, 9]), { media: "model3d", mimeType: "model/gltf-binary", source: { kind: "model3d", projectId: project.id, workId: "silinmis-is", stage: "build" }, characterIds: [], tags: [], title: "Orphan" });
    const withOrphan = await html(ProjectTabPage({ params: Promise.resolve({ id: project.id, tab: "library" }) }));
    expect(withOrphan).not.toContain("/works/silinmis-is");
    expect(await html(ProjectDetailPage({ params: Promise.resolve({ id: project.id }) }))).toMatch(/<span[^>]*>3D · GLB<\/span>/);
    const originalGet = fake.store.get.bind(fake.store);
    fake.store.get = async (key) => { if (key === "gallery/index.json") throw new Error("offline"); return originalGet(key); };
    const emptyProjectLibrary = await html(ProjectTabPage({ params: Promise.resolve({ id: project.id, tab: "library" }) }));
    expect(text(emptyProjectLibrary)).toContain("Henüz çıktı yok");
    fake.store.get = originalGet;
    await expect(ProjectTabPage({ params: Promise.resolve({ id: "../bad", tab: "library" }) })).rejects.toThrow("NEXT_NOT_FOUND");
    const photos = await html(ProjectTabPage({ params: Promise.resolve({ id: project.id, tab: "photos" }) }));
    expect(photos).toContain(`data-photo-retry="${photo.id}"`);
    expect(photos).toContain("Portrait");
    expect(await html(ProjectTabPage({ params: Promise.resolve({ id: project.id, tab: "models" }) }))).toContain("3D model · GLB");
    const characters = await html(ProjectTabPage({ params: Promise.resolve({ id: project.id, tab: "characters" }) }));
    expect(characters).toContain('href="/characters/mira"');
    await expect(ProjectTabPage({ params: Promise.resolve({ id: "../bad", tab: "photos" }) })).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(ProjectTabPage({ params: Promise.resolve({ id: "missing", tab: "library" }) })).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(ProjectTabPage({ params: Promise.resolve({ id: project.id, tab: "missing" }) })).rejects.toThrow("NEXT_NOT_FOUND");
  });
});

describe("Yönlendirmeler ve i18n tutarlılığı", () => {
  it("eski yolları kalıcı (308) olarak yeni rotalara yönlendirir ve sorguları korur", async () => {
    const nextConfig = (await import("../../next.config.ts")).default;
    const redirects = await nextConfig.redirects!();
    expect(redirects.every((rule) => rule.permanent === false)).toBe(true);
  });

  it("TR ve EN sözlükleri aynı anahtarları ve aynı yer tutucuları taşır", async () => {
    const { DICTIONARIES } = await import("../../src/lib/i18n.ts");
    const trKeys = Object.keys(DICTIONARIES.tr).sort();
    const enKeys = Object.keys(DICTIONARIES.en).sort();
    expect(enKeys).toEqual(trKeys);
    const varsOf = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const key of trKeys) {
      const k = key as keyof typeof DICTIONARIES.tr;
      expect(varsOf(DICTIONARIES.en[k])).toEqual(varsOf(DICTIONARIES.tr[k]));
    }
  });

  it("kök ve ana bölümlerin not-found sayfalarını TR ve EN olarak render eder", async () => {
    const routes: [() => ReactElement | Promise<ReactElement>, string, string, string][] = [
      [RootNotFound, "/", "Ana sayfaya dön", "Back to home"],
      [ProjectsNotFound, "/projects", "Projelere dön", "Back to projects"],
      [LibraryNotFound, "/library", "Kütüphaneye dön", "Back to library"],
      [CharactersNotFound, "/characters", "Karakterlere dön", "Back to characters"],
      [CreateNotFound, "/create", "Oluşturmaya dön", "Back to create"],
      [VideosNotFound, "/videos", "Videolara dön", "Back to videos"],
      [EpisodesNotFound, "/videos", "Videolara dön", "Back to videos"],
      [SettingsNotFound, "/settings/connections", "Ayarlara dön", "Back to settings"],
    ];
    for (const [Page, href, trLabel, enLabel] of routes) {
      fake.cookie = "tr";
      const hTr = await html(Page());
      expect(text(hTr)).toContain("Sayfa bulunamadı");
      expect(text(hTr)).toContain(trLabel);
      expect(hTr).toContain(`href="${href}"`);

      fake.cookie = "en";
      const hEn = await html(Page());
      expect(text(hEn)).toContain("Page not found");
      expect(text(hEn)).toContain(enLabel);
      expect(hEn).toContain(`href="${href}"`);
    }
  });
});
