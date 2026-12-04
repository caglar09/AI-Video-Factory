// @vitest-environment happy-dom
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SharedCharacter, CharacterIdentityCard } from "@ys/core";
import { CharacterLibrary } from "../../src/app/characters/character-library.tsx";
import { CharacterDetail } from "../../src/app/characters/[id]/character-detail.tsx";
import { CharacterCreate } from "../../src/app/characters/character-create.tsx";
import { json, renderIn, tr } from "./fixtures.tsx";

vi.mock("../../src/app/characters/character-bank", () => ({ CharacterBank: () => <div data-testid="create-form" data-create-form="video" /> }));
vi.mock("../../src/app/characters/character-studio", () => ({ CharacterStudio: () => <div data-testid="create-form" data-create-form="identity" /> }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
type LibraryChar = SharedCharacter & { identityCard: { status: "draft" | "ready" } | null };
const studio = (id: string, extra: Partial<LibraryChar> = {}) => ({ id, name: id, description: `Appearance ${id}`, distinctive: [], source: { type: "studio" as const }, referenceItemIds: [], identityCard: null, ...extra });
const draft = { id: "card", characterId: "mina", views: {}, expressions: [], poses: [], status: "draft" as const, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() } satisfies CharacterIdentityCard;

describe("unified character library", () => {
  it("filters by representation and searches names/descriptions", () => {
    const characters = [studio("mina", { identityCard: { status: "draft" } }), studio("ready", { vector: { bankKey: `library/vector/character/${"a".repeat(32)}.svg` } }), { ...studio("bank"), source: { type: "bank" as const, key: `library/vector/character/${"b".repeat(32)}.svg` } }];
    renderIn(<CharacterLibrary characters={characters} />);
    expect(screen.getAllByRole("link")).toHaveLength(3);
    fireEvent.change(screen.getByLabelText(tr("characters.filter")), { target: { value: "card" } });
    expect(screen.getAllByRole("link")).toHaveLength(1);
    fireEvent.change(screen.getByLabelText(tr("characters.filter")), { target: { value: "video" } });
    expect(screen.getAllByRole("link")).toHaveLength(2);
    fireEvent.change(screen.getByLabelText(tr("characters.filter")), { target: { value: "drawing" } });
    expect(screen.getAllByRole("link")).toHaveLength(1);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "absent" } });
    expect(screen.getByText(tr("characters.empty"))).toBeTruthy();
  });

  it("keeps one selected character-creation form visible at a time", () => {
    renderIn(<CharacterCreate initial={[]} series={[]} initialJob={null} />);
    expect(screen.getByTestId("create-form").getAttribute("data-create-form")).toBe("identity");
    fireEvent.click(screen.getByRole("button", { name: tr("characters.create.video") }));
    expect(screen.getByTestId("create-form").getAttribute("data-create-form")).toBe("video");
    fireEvent.click(screen.getByRole("button", { name: tr("characters.create.identity") }));
    expect(screen.getByTestId("create-form").getAttribute("data-create-form")).toBe("identity");
  });

  it("shows identity artwork, warns on drafts and asks before starting an agent drawing", async () => {
    const confirm = vi.fn(() => false); Object.defineProperty(window, "confirm", { configurable: true, value: confirm });
    const fetcher = vi.fn(async () => json({})); vi.stubGlobal("fetch", fetcher);
    const { container } = renderIn(<CharacterDetail character={studio("mina")} card={draft} identityItems={[{ id: "front", key: "gallery/blobs/front.png", title: "Front" }]} usedIn={[]} packs={[{ id: "flat-explainer", name: "Flat" }]} />);
    expect(screen.getByRole("status").textContent).toContain(tr("characters.draftWarning"));
    expect(screen.getByText(tr("bank.add.cost"))).toBeTruthy();
    expect(screen.getByRole("img", { name: "Front" }).getAttribute("src")).toBe("/api/assets/gallery/blobs/front.png");
    expect(screen.getByText(tr("characters.startVideo")).getAttribute("aria-disabled")).toBe("true");
    fireEvent.change(container.querySelector("select")!, { target: { value: "flat-explainer" } });
    fireEvent.click(screen.getByRole("button", { name: tr("characters.generateDrawing") }));
    expect(confirm).toHaveBeenCalledOnce(); expect(fetcher).not.toHaveBeenCalled();
    expect(container.querySelector("select")).toBeTruthy();
  });

  it("reports failed confirmed drawing requests and preserves enabled video/photo actions", async () => {
    Object.defineProperty(window, "confirm", { configurable: true, value: () => true });
    const fetcher = vi.fn(async () => json({ error: "offline" }, 500)); vi.stubGlobal("fetch", fetcher);
    renderIn(<CharacterDetail character={studio("mina")} videoId="bank-id" card={draft} identityItems={[]} usedIn={[]} packs={[{ id: "flat-explainer", name: "Flat" }]} />);
    expect(screen.getByRole("link", { name: tr("characters.startVideo") }).getAttribute("href")).toContain("characterId=bank-id");
    expect(screen.getByRole("link", { name: tr("characters.makePhoto") })).toBeTruthy();
    expect(screen.getByRole("link", { name: tr("characters.makeGameAsset") })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: tr("characters.generateDrawing") }));
    expect((await screen.findByRole("alert")).textContent).toBe("offline"); expect(fetcher).toHaveBeenCalledOnce();
    cleanup();
    const success = vi.fn(async () => json({ job: { status: "running" } }, 202)); vi.stubGlobal("fetch", success);
    renderIn(<CharacterDetail character={studio("mina")} card={draft} identityItems={[]} usedIn={[]} packs={[{ id: "flat-explainer", name: "Flat" }]} />);
    fireEvent.click(screen.getByRole("button", { name: tr("characters.generateDrawing") }));
    expect(await screen.findByRole("status")).toBeTruthy();
    expect((screen.getByRole("button", { name: tr("characters.generateDrawing") }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    const emptyBody = vi.fn(async () => json({}, 500)); vi.stubGlobal("fetch", emptyBody);
    renderIn(<CharacterDetail character={studio("mina")} card={draft} identityItems={[]} usedIn={[]} packs={[{ id: "flat-explainer", name: "Flat" }]} />);
    fireEvent.click(screen.getByRole("button", { name: tr("characters.generateDrawing") }));
    expect((await screen.findByRole("alert")).textContent).toBe("Kimlik kartı işi tamamlanamadı.");
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => { throw "offline"; }));
    renderIn(<CharacterDetail character={studio("mina")} card={draft} identityItems={[]} usedIn={[]} packs={[{ id: "flat-explainer", name: "Flat" }]} />);
    fireEvent.click(screen.getByRole("button", { name: tr("characters.generateDrawing") }));
    expect((await screen.findByRole("alert")).textContent).toBe("Kimlik kartı işi tamamlanamadı.");
  });

  it("renders legacy bank drawings, approved cards, and used-in links without starting work", () => {
    const bankKey = `library/vector/character/${"b".repeat(32)}.svg`;
    const readyCard = { ...draft, status: "ready" as const };
    const { container } = renderIn(<CharacterDetail character={{ ...studio("bank"), distinctive: ["silver ring"], source: { type: "bank", key: bankKey } }} videoId="bank-id" card={readyCard} identityItems={[{ id: "front", key: "gallery/blobs/front.png" }]} usedIn={[{ key: "w1", href: "/projects/p1/works/w1", title: "Portraits", kind: "character" }]} packs={[]} />);
    expect(screen.getAllByRole("img", { name: "bank" })[0]!.getAttribute("src")).toBe(`/api/assets/${bankKey}`);
    expect(screen.getByRole("link", { name: /Portraits/ }).getAttribute("href")).toBe("/projects/p1/works/w1");
    expect(screen.getByRole("link", { name: tr("characters.startVideo") })).toBeTruthy();
    expect(container.querySelector("button")).toBeNull();
    cleanup();
    renderIn(<CharacterDetail character={studio("empty")} card={null} identityItems={[]} usedIn={[]} packs={[]} />);
    expect(screen.getByText(tr("characters.noDrawing"))).toBeTruthy();
    expect(screen.getByText(/Kimlik kartı yok/)).toBeTruthy();
  });
});
