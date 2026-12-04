import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("../../src/lib/locale", () => ({ getI18n: async () => ({ t: (key: string) => key }) }));
const routeState = vi.hoisted(() => ({ sourceWork: null as { id: string; projectId: string; kind: string; input: Record<string, unknown> } | null, rejectGet: false }));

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
  }),
  getJob: () => null,
}));
vi.mock("@ys/pipeline/light", async (orig) => {
  const actual = await orig<typeof import("@ys/pipeline/light")>();
  return { ...actual, listLibraryCharacters: async () => [], ProjectRepo: class { async getWork() { if (routeState.rejectGet) throw new Error("missing"); return routeState.sourceWork; } } };
});
vi.mock("../../src/app/characters/character-create", () => ({
  CharacterCreate: () => <div data-character-create="" />,
}));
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
});
