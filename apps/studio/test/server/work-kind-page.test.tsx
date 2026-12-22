import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("../../src/lib/locale", () => ({ getI18n: async () => ({ t: (key: string) => key }) }));
const routeState = vi.hoisted(() => ({ sourceWork: null as { id: string; projectId: string; kind: string; input: Record<string, unknown> } | null, rejectGet: false, rejectEpisode: false, episode: null as { input: Record<string, unknown> } | null }));

vi.mock("../../src/lib/server", () => ({
  store: () => ({}),
  repo: () => ({
    summaries: async () => ({
      episodes: [
        {
          id: "ep-1",
          createdAt: "2026-12-01T00:00:00.000Z",
          input: { topic: "Kısa", series: "Bilim", lang: "tr", preset: "youtube", aspectRatio: "16:9" },
          done: {},
          stats: {},
          status: { status: "idle" },
        },
      ],
      notices: [],
    }),
    load: async () => { if (routeState.rejectEpisode || !routeState.episode) throw new Error("missing episode"); return routeState.episode; },
  }),
  getJob: () => null,
}));
vi.mock("@ys/pipeline/light", async (orig) => {
  const actual = await orig<typeof import("@ys/pipeline/light")>();
  return { ...actual, listLibraryCharacters: async () => [], loadStyleSamples: async () => ({}), summarizeSeries: () => [{ name: "Science" }] as never, CharacterRepository: class { async list() { return []; } async getIdentityCard() { return null; } }, ProjectRepo: class { async get(id: string) { return { id }; } async getWork() { if (routeState.rejectGet) throw new Error("missing"); return routeState.sourceWork; } } };
});
vi.mock("../../src/app/characters/character-create", () => ({
  CharacterCreate: ({ initialInput, initialProjectId }: { initialInput?: Record<string, unknown>; initialProjectId?: string }) => <div data-character-create="" data-project={initialProjectId} data-character={initialInput?.characterId} />,
}));
vi.mock("../../src/app/new-episode-form", () => ({ NewEpisodeForm: ({ projectId, initialTopic, initialSeries, initialVideoInput }: { projectId?: string; initialTopic?: string; initialSeries?: string; initialVideoInput?: { preset?: string; characterIds?: string[]; providerId?: string; agentModels?: Record<string, string> } }) => <div data-new-episode="" data-project={projectId} data-topic={initialTopic} data-series={initialSeries} data-preset={initialVideoInput?.preset} data-characters={initialVideoInput?.characterIds?.join(",")} data-provider={initialVideoInput?.providerId} data-agent-models={JSON.stringify(initialVideoInput?.agentModels ?? {})} /> }));
vi.mock("../../src/app/photo-form", () => ({ PhotoForm: ({ initialInput, initialProjectId }: { initialInput?: Record<string, unknown>; initialProjectId?: string }) => <div data-photo-form="" data-prompt={initialInput?.prompt} data-project={initialProjectId} /> }));

describe("character create route", () => {
  it("prefills a failed photo work and keeps its project for a new model attempt", async () => {
    routeState.sourceWork = { id: "w1", projectId: "p1", kind: "photo", input: { prompt: "A red bicycle" } };
    const { default: CreateKindPage } = await import("../../src/app/create/[kind]/page.tsx");
    const page = await CreateKindPage({ params: Promise.resolve({ kind: "photo" }), searchParams: Promise.resolve({ project: "p1", fromWork: "w1" }) });
    const markup = renderToStaticMarkup(page);
    expect(markup).toContain('data-prompt="A red bicycle"');
    expect(markup).toContain('data-project="p1"');
    routeState.sourceWork = null;
    routeState.rejectGet = true;
    const fallback = await CreateKindPage({ params: Promise.resolve({ kind: "photo" }), searchParams: Promise.resolve({ project: "p1", fromWork: "gone" }) });
    expect(renderToStaticMarkup(fallback)).toContain('data-project="p1"');
    routeState.rejectGet = false;
  });
  it("renders the unified character creation form and links to the library instead of a dead-end spec", async () => {
    const { default: CreateKindPage } = await import("../../src/app/create/[kind]/page.tsx");
    const page = await CreateKindPage({ params: Promise.resolve({ kind: "character" }), searchParams: Promise.resolve({}) });
    const markup = renderToStaticMarkup(page);
    expect(markup).toContain("data-character-create");
    expect(markup).toContain('href="/characters"');
  });

  it("prefills a character work's project and selected character", async () => {
    routeState.sourceWork = { id: "cw1", projectId: "p2", kind: "character", input: { characterId: "mira", budgetUsd: 3 } };
    const { default: CreateKindPage } = await import("../../src/app/create/[kind]/page.tsx");
    const page = await CreateKindPage({ params: Promise.resolve({ kind: "character" }), searchParams: Promise.resolve({ project: "p2", fromWork: "cw1" }) });
    expect(renderToStaticMarkup(page)).toContain('data-project="p2" data-character="mira"');
    routeState.sourceWork = null;
  });

  it("prefills the original topic and project when trying another video model", async () => {
    routeState.sourceWork = { id: "vw1", projectId: "p3", kind: "video", input: { episodeId: "ep-2", preset: "tiktok", characterIds: ["a".repeat(32)], providerId: "fake:video", agentModels: { director: "claude-haiku-5-5" } } };
    routeState.episode = { input: { topic: "A paper city", series: "Science" } };
    const { default: CreateKindPage } = await import("../../src/app/create/[kind]/page.tsx");
    const page = await CreateKindPage({ params: Promise.resolve({ kind: "video" }), searchParams: Promise.resolve({ project: "p3", fromWork: "vw1" }) });
    const markup = renderToStaticMarkup(page);
    expect(markup).toContain('data-project="p3" data-topic="A paper city" data-series="Science" data-preset="tiktok"');
    expect(markup).toContain(`data-characters="${"a".repeat(32)}" data-provider="fake:video" data-agent-models="{&quot;director&quot;:&quot;claude-haiku-5-5&quot;}"`);
    routeState.rejectEpisode = true;
    const missingEpisode = await CreateKindPage({ params: Promise.resolve({ kind: "video" }), searchParams: Promise.resolve({ project: "p3", fromWork: "vw1" }) });
    expect(renderToStaticMarkup(missingEpisode)).toContain('data-project="p3"');
    routeState.rejectEpisode = false;
    routeState.sourceWork = null;
    routeState.episode = null;
  });
});
