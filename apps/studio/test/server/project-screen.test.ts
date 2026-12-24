import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProjectDetail } from "../../src/lib/projects.ts";

const fake = vi.hoisted(() => ({ entries: [] as unknown[], gallery: [] as unknown[], members: { characterIds: ["mira"] }, states: {} as Record<string, unknown>, all: [] as unknown[], listFails: false, galleryFails: false, attemptsFail: false }));
vi.mock("server-only", () => ({}));
vi.mock("../../src/lib/server", () => ({
  store: () => ({}),
  repo: () => ({
    load: async (id: string) => { if (!(id in fake.states)) throw new Error("yok"); return fake.states[id]; },
    list: async () => { if (fake.listFails) throw new Error("yok"); return fake.all; },
  }),
}));
vi.mock("../../src/lib/character-library", () => ({ loadCharacterLibrary: async () => fake.entries }));
vi.mock("@ys/pipeline/light", () => ({
  readMembers: async () => fake.members,
  attemptsKey: (record: { id: string }) => record.id,
  readAttempts: async () => { if (fake.attemptsFail) throw new Error("yok"); return []; },
  isCharacterMember: (_project: unknown, members: { characterIds: string[] }, id: string) => members.characterIds.includes(id),
  listGallery: async () => { if (fake.galleryFails) throw new Error("yok"); return fake.gallery; },
}));

const { loadProjectScreen } = await import("../../src/lib/project-screen.ts");

const card = { characterId: "mira", slots: [{ slotId: "front", kind: "direction", itemId: "f", direction: "front" }, { slotId: "right", kind: "direction", itemId: "gone", direction: "right" }] };
const entry = (id: string, photo: string, usable: boolean, vector = "none", extra: object = {}) => ({ id, name: id.toUpperCase(), identityCard: null, source: { type: "studio" }, summary: { photo, usable, vector }, ...extra });
const detail = (works: unknown[] = [], gallery: unknown[] = []) => ({ summary: { project: { id: "p1" } }, works, gallery } as unknown as ProjectDetail);
const work = (id: string, kind: string, input: object, status = "completed") => ({ work: { id, kind, input }, status: { status } });
const photo = { id: "pic", media: "image", source: { kind: "photo" } };

afterEach(() => { fake.entries = []; fake.gallery = []; fake.states = {}; fake.all = []; fake.listFails = false; fake.galleryFails = false; fake.attemptsFail = false; });

describe("loadProjectScreen", () => {
  it("describes every character and marks the project's own", async () => {
    fake.gallery = [{ id: "f", key: "gallery/front.png" }];
    fake.entries = [
      entry("mira", "incomplete", true, "none", { identityCard: card }),
      entry("built", "ready", true),
      entry("drawn", "none", false, "ready", { summary: { photo: "none", usable: false, vector: "ready", image: "library/d.svg" } }),
      entry("empty", "none", false),
      // Çizim karakterinin fotoğraf görünümleri kartta çiziminin yerine geçmez.
      entry("bank", "incomplete", true, "ready", { source: { type: "bank", key: "library/b.svg" }, identityCard: card, summary: { photo: "incomplete", usable: true, vector: "ready", image: "library/b.svg" } }),
    ];
    const screen = await loadProjectScreen(detail([work("c", "character", { characterId: "built" }), work("x", "character", {})]), "tr");
    expect(screen.characters.map(({ id, status, member }) => [id, status, member])).toEqual([["mira", "half", true], ["built", "ready", true], ["drawn", "drawn", false], ["empty", "none", false], ["bank", "half", false]]);
    expect(screen.characters[4]).toMatchObject({ image: "library/b.svg", looks: [] });
    expect(screen.characters[0]!.looks).toEqual(["gallery/front.png"]);
    expect(screen.characters[2]!.image).toBe("library/d.svg");
    expect(screen.next).toEqual({ kind: "character", name: "MIRA", href: "/?tool=video&project=p1&characterId=mira" });
  });

  it("suggests nothing while work is waiting", async () => {
    fake.galleryFails = true;
    expect((await loadProjectScreen(detail([work("p", "photo", {}, "waiting")]), "tr")).next).toBeUndefined();
  });

  it("does not ask for a Short of a vertical video", async () => {
    fake.states = { tall: { input: { width: 1080, height: 1920 }, render: { at: "2026-01-01T00:00:00Z" } } };
    expect((await loadProjectScreen(detail([work("v", "video", { episodeId: "tall" })]), "tr")).next).toBeUndefined();
  });

  it("counts a photo used by any episode and reads project videos", async () => {
    fake.all = [{ input: { sceneImages: [{ itemId: "pic" }] } }, { input: {} }];
    fake.states = { ep: { input: {}, render: { at: "2026-01-01T00:00:00Z" }, short: {} } };
    const works = [work("v", "video", { episodeId: "ep" }), work("v2", "video", { episodeId: "gone" }), work("v3", "video", {})];
    expect((await loadProjectScreen(detail(works, [photo]), "tr")).next).toBeUndefined();
    fake.listFails = true;
    expect((await loadProjectScreen(detail(works, [photo]), "tr")).next).toEqual({ kind: "photo", href: "/?tool=video&project=p1&ref=pic" });
  });

  it("previews each video card: the first still once rendered, the first line before that", async () => {
    const script = { scenes: [{ narration: "İlk cümle." }] };
    fake.states = { done: { input: {}, render: {}, keyframes: { a: { key: "assets/stills/a.jpg" } }, script }, draft: { input: {}, keyframes: { a: { key: "x" } }, script }, bare: { input: {}, render: {} } };
    const works = [work("v1", "video", { episodeId: "done" }), work("v2", "video", { episodeId: "draft" }, "waiting"), work("v3", "video", { episodeId: "bare" })];
    expect((await loadProjectScreen(detail(works), "tr")).videos).toEqual({ v1: { image: "assets/stills/a.jpg", text: "İlk cümle." }, v2: { text: "İlk cümle." }, v3: {} });
  });

  it("says why a stopped row stopped in one plain sentence, not the service's raw text", async () => {
    const at = "2026-12-01T00:00:00Z";
    const stopped = (id: string) => ({ work: { id, projectId: "p1", kind: "photo", input: {}, lastError: { stage: "generate", message: "POST https://svc.example/v1 fetch failed {raw}", at } }, status: { status: "error" } });
    const first = (await loadProjectScreen(detail([stopped("a"), work("b", "photo", {})]), "tr")).reasons;
    expect(Object.keys(first)).toEqual(["a"]);
    expect(first.a).not.toContain("svc.example");
    // Deneme dosyası okunamazsa cümle yalnız kayıtlı hatadan kurulur.
    fake.attemptsFail = true;
    expect((await loadProjectScreen(detail([stopped("a")]), "tr")).reasons.a).toBe(first.a);
  });
});
