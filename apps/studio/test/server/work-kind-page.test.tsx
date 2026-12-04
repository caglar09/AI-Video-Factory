import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("../../src/lib/locale", () => ({ getI18n: async () => ({ t: (key: string) => key }) }));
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
  return { ...actual, listLibraryCharacters: async () => [] };
});
vi.mock("../../src/app/characters/character-create", () => ({
  CharacterCreate: () => <div data-character-create="" />,
}));

describe("character create route", () => {
  it("renders the unified character creation form and links to the library instead of a dead-end spec", async () => {
    const { default: CreateKindPage } = await import("../../src/app/create/[kind]/page.tsx");
    const page = await CreateKindPage({ params: Promise.resolve({ kind: "character" }), searchParams: Promise.resolve({}) });
    const markup = renderToStaticMarkup(page);
    expect(markup).toContain("data-character-create");
    expect(markup).toContain('href="/characters"');
  });
});
