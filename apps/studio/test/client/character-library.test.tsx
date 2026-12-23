// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SharedCharacter, CharacterIdentityCard } from "@ys/core";
import { CharacterDetail } from "../../src/app/characters/[id]/character-detail.tsx";
import { CharacterCreate } from "../../src/app/characters/character-create.tsx";
import { CharactersView } from "../../src/app/characters/characters-view.tsx";
import type { CharacterEntry, CharacterSummary } from "../../src/lib/character-library-types.ts";
import { en, json, renderIn, tr } from "./fixtures.tsx";

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("../../src/app/characters/character-bank", () => ({ CharacterBank: () => <div data-testid="create-form" data-create-form="video" /> }));
vi.mock("../../src/app/characters/character-studio", () => ({ CharacterStudio: (props: { hideList?: boolean; photoId?: string; onCreated?: (id: string, referenceFailed?: boolean) => void; onChanged?: () => void; runningJob?: { workId: string } }) => <div data-testid="create-form" data-create-form="identity" data-hide-list={String(Boolean(props.hideList))} data-photo={props.photoId ?? ""} data-running={props.runningJob?.workId ?? ""}><button type="button" onClick={() => props.onCreated?.("mina 1")}>created</button><button type="button" onClick={() => props.onCreated?.("mina 1", true)}>created-failed</button><button type="button" onClick={() => props.onChanged?.()}>changed</button></div> }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); router.refresh.mockClear(); router.push.mockClear(); });
type LibraryChar = SharedCharacter & { identityCard: { status: "draft" | "ready" } | null };
const studio = (id: string, extra: Partial<LibraryChar> = {}) => ({ id, name: id, description: `Appearance ${id}`, distinctive: [], source: { type: "studio" as const }, referenceItemIds: [], identityCard: null, ...extra });
const draft = { id: "card", characterId: "mina", views: {}, expressions: [], poses: [], status: "draft" as const, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() } satisfies CharacterIdentityCard;

describe("unified character library", () => {
  it("ön görünüşü olan karakterde animasyon uyarısı çıkmaz", () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({})));
    renderIn(<CharacterDetail character={studio("mina")} card={{ ...draft, views: { front: "front" } }} identityItems={[]} usedIn={[]} packs={[]} />);
    expect(screen.queryByText(tr("characters.animationNotReady"))).toBeNull();
  });

  it("keeps one selected character-creation form visible at a time", () => {
    renderIn(<CharacterCreate initial={[]} series={[]} initialJob={null} />);
    expect(screen.getByTestId("create-form").getAttribute("data-create-form")).toBe("identity");
    fireEvent.click(screen.getByRole("button", { name: tr("characters.create.video") }));
    expect(screen.getByTestId("create-form").getAttribute("data-create-form")).toBe("video");
    fireEvent.click(screen.getByRole("button", { name: tr("characters.create.identity") }));
    expect(screen.getByTestId("create-form").getAttribute("data-create-form")).toBe("identity");
  });

  it("keeps the create form behind a New character button on the library page and opens the new character's page after creating", () => {
    renderIn(<CharacterCreate collapsible initial={[]} series={[]} initialJob={null} />);
    expect(screen.queryByTestId("create-form")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: tr("characters.new") }));
    expect(screen.getByTestId("create-form").getAttribute("data-hide-list")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "created" }));
    expect(router.push).toHaveBeenCalledWith("/characters/mina%201");
  });

  it("opens the form at once for a photo and keeps the retry list when a character is given", () => {
    renderIn(<CharacterCreate collapsible defaultOpen photoId="img-1" initialInput={{ characterId: "mina" }} initial={[]} series={[]} initialJob={null} />);
    expect(screen.getByTestId("create-form").getAttribute("data-photo")).toBe("img-1");
    expect(screen.getByTestId("create-form").getAttribute("data-hide-list")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "created" }));
    expect(router.push).toHaveBeenCalled();
  });

  it("kayıttan sonra her zaman karakterin kendi sayfasına geçer", () => {
    renderIn(<CharacterCreate initial={[]} series={[]} initialJob={null} />);
    fireEvent.click(screen.getByRole("button", { name: "created" }));
    expect(router.push).toHaveBeenCalledWith("/characters/mina%201");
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
    // Ön görünüşü olmayan karakter için "animasyon için hazır değil" uyarısı.
    expect(screen.getByText(tr("characters.animationNotReady"))).toBeTruthy();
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
    expect((await screen.findByRole("alert")).textContent).toBe("Gerçekçi görünüm işi tamamlanamadı.");
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => { throw "offline"; }));
    renderIn(<CharacterDetail character={studio("mina")} card={draft} identityItems={[]} usedIn={[]} packs={[{ id: "flat-explainer", name: "Flat" }]} />);
    fireEvent.click(screen.getByRole("button", { name: tr("characters.generateDrawing") }));
    expect((await screen.findByRole("alert")).textContent).toBe("Gerçekçi görünüm işi tamamlanamadı.");
  });

  it("adds a gallery photo to a character reference list and localizes a failed save", async () => {
    const character = studio("mina");
    const referenceItems = [{ id: "photo-1" }];
    const save = vi.fn(async () => json({ character }, 200));
    vi.stubGlobal("fetch", save);
    renderIn(<CharacterDetail character={character} card={null} identityItems={[]} referenceItems={referenceItems} usedIn={[]} packs={[]} />);
    expect(screen.getByRole("link", { name: tr("characters.makeModel3d") }).getAttribute("href")).toContain("characterId=mina");
    fireEvent.change(screen.getByLabelText(tr("characters.addReference")), { target: { value: "photo-1" } });
    fireEvent.click(screen.getByRole("button", { name: tr("characters.addReference") }));
    await waitFor(() => expect(screen.getByText("photo-1", { selector: "li" })).toBeTruthy());
    expect(save).toHaveBeenCalledWith("/api/characters/studio/mina/references", expect.objectContaining({ method: "POST" }));
    cleanup();

    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "offline" }, 500)));
    renderIn(<CharacterDetail character={character} card={null} identityItems={[]} referenceItems={referenceItems} usedIn={[]} packs={[]} />);
    fireEvent.change(screen.getByLabelText(tr("characters.addReference")), { target: { value: "photo-1" } });
    fireEvent.click(screen.getByRole("button", { name: tr("characters.addReference") }));
    expect(await screen.findByText(tr("characters.referenceFailed"))).toBeTruthy();
  });

  it("ignores a completed vector poll after the character detail unmounts", async () => {
    Object.defineProperty(window, "confirm", { configurable: true, value: () => true });
    let resolvePoll!: (response: Response) => void;
    const fetcher = vi.fn((url: string) => url.includes("/vector") ? Promise.resolve(json({ job: { status: "running" } }, 202)) : new Promise<Response>((resolve) => { resolvePoll = resolve; }));
    vi.stubGlobal("fetch", fetcher);
    const view = renderIn(<CharacterDetail character={studio("mina")} card={draft} identityItems={[]} referenceItems={[]} usedIn={[]} packs={[{ id: "flat-explainer", name: "Flat" }]} />);
    fireEvent.click(screen.getByRole("button", { name: tr("characters.generateDrawing") }));
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
    view.unmount();
    await act(async () => { resolvePoll(json({ job: { status: "done" } })); await Promise.resolve(); });
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("stops polling and reports a failed vector job", async () => {
    Object.defineProperty(window, "confirm", { configurable: true, value: () => true });
    const fetcher = vi.fn(async (url: string) => url.includes("/vector") ? json({ job: { status: "running" } }, 202) : json({ job: { status: "error" } }));
    vi.stubGlobal("fetch", fetcher);
    renderIn(<CharacterDetail character={studio("mina")} card={draft} identityItems={[]} usedIn={[]} packs={[{ id: "flat-explainer", name: "Flat" }]} />);
    fireEvent.click(screen.getByRole("button", { name: tr("characters.generateDrawing") }));
    expect(await screen.findByText(tr("characters.drawingFailed"))).toBeTruthy();
    expect(router.refresh).not.toHaveBeenCalled();
    cleanup();

    const unexpected = vi.fn(async (url: string) => url.includes("/vector") ? json({ job: { status: "running" } }, 202) : json({ job: { status: "waiting" } }));
    vi.stubGlobal("fetch", unexpected);
    renderIn(<CharacterDetail character={studio("mina")} card={draft} identityItems={[]} usedIn={[]} packs={[{ id: "flat-explainer", name: "Flat" }]} />);
    fireEvent.click(screen.getByRole("button", { name: tr("characters.generateDrawing") }));
    expect(await screen.findByText(tr("characters.drawingFailed"))).toBeTruthy();
  });

  it("handles an already-linked drawing response and unexpected polling responses", async () => {
    Object.defineProperty(window, "confirm", { configurable: true, value: () => true });
    vi.stubGlobal("fetch", vi.fn(async () => json({ existing: true })));
    renderIn(<CharacterDetail character={studio("mina")} card={draft} identityItems={[]} usedIn={[]} packs={[{ id: "flat-explainer", name: "Flat" }]} />);
    fireEvent.click(screen.getByRole("button", { name: tr("characters.generateDrawing") }));
    expect(await screen.findByText(tr("characters.drawingDone"))).toBeTruthy();
    expect(router.refresh).toHaveBeenCalledOnce();
    cleanup();

    const badPoll = vi.fn(async (url: string) => url.includes("/vector") ? json({ job: { status: "running" } }, 202) : json({}, 500));
    vi.stubGlobal("fetch", badPoll);
    renderIn(<CharacterDetail character={studio("mina")} card={draft} identityItems={[]} usedIn={[]} packs={[{ id: "flat-explainer", name: "Flat" }]} />);
    fireEvent.click(screen.getByRole("button", { name: tr("characters.generateDrawing") }));
    expect(await screen.findByText(tr("characters.drawingFailed"))).toBeTruthy();
  });

  it("lists the character's own generation jobs with status and a log link, apart from where it is used", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ uses: [], jobs: [{ key: "j1", href: "/projects/p/works/w1", title: "Proje · 5dd10ebd", kind: "character", status: "stalled" }, { key: "j2", href: "/projects/p/works/w2", title: "Proje · 7", kind: "character" }], truncated: false })));
    renderIn(<CharacterDetail character={studio("mina")} card={null} identityItems={[]} usedIn={[]} usageUrl="/api/characters/studio/mina/usage" packs={[]} />);
    expect(await screen.findByText(tr("characters.jobs"))).toBeTruthy();
    expect(screen.getByRole("link", { name: new RegExp(`Proje · 5dd10ebd · ${tr("work.status.stalled")}`) }).getAttribute("href")).toBe("/projects/p/works/w1");
    expect(screen.getAllByRole("link", { name: new RegExp(tr("characters.jobLog")) })).toHaveLength(2);
  });

  it("lets a character's own generation job be deleted from its page", async () => {
    const jobs = [{ key: "j1", href: "/projects/p/works/w1", title: "Proje · bir", kind: "character", status: "error", projectId: "p", workId: "w1" }, { key: "j2", href: "/projects/p/works/w2", title: "Proje · iki", kind: "character", status: "running", projectId: "p", workId: "w2" }];
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => init?.method === "DELETE" ? json({ ok: true }) : json({ uses: [], jobs, truncated: false }));
    vi.stubGlobal("fetch", fetcher);
    renderIn(<CharacterDetail character={studio("mina")} card={null} identityItems={[]} usedIn={[]} usageUrl="/api/characters/studio/mina/usage" packs={[]} />);
    expect(await screen.findByText(tr("characters.jobs"))).toBeTruthy();
    const buttons = screen.getAllByRole("button", { name: tr("work.delete") }) as HTMLButtonElement[];
    expect(buttons.map((b) => b.disabled)).toEqual([false, true]);
    fireEvent.click(buttons[0]!);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: tr("home.delete.yes") })));
    expect(fetcher).toHaveBeenCalledWith("/api/projects/p/works/w1", expect.objectContaining({ method: "DELETE" }));
    expect(screen.queryByRole("link", { name: /Proje · bir/ })).toBeNull();
    expect(screen.getByRole("link", { name: /Proje · iki/ })).toBeTruthy();
  });

  it("loads usage on demand, displays truncated results and reports an API failure", async () => {
    const fetcher = vi.fn(async () => json({ uses: [{ key: "u1", href: "/episodes/e1", title: "A video", kind: "video" }], truncated: true }));
    vi.stubGlobal("fetch", fetcher);
    renderIn(<CharacterDetail character={studio("mina")} card={null} identityItems={[]} usedIn={[]} usageUrl="/api/characters/studio/mina/usage" packs={[]} />);
    expect(await screen.findByRole("link", { name: /A video/ })).toBeTruthy();
    expect(screen.getByText(tr("characters.usageTruncated"))).toBeTruthy();
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => json({}, 500)));
    renderIn(<CharacterDetail character={studio("mina")} card={null} identityItems={[]} usedIn={[]} usageUrl="/api/characters/studio/mina/usage" packs={[]} />);
    expect(await screen.findByText(tr("characters.usageFailed"))).toBeTruthy();
  });

  it("polls the drawing job until completion and refreshes the detail", async () => {
    Object.defineProperty(window, "confirm", { configurable: true, value: () => true });
    let polls = 0;
    const fetcher = vi.fn(async (url: string) => url.includes("/vector") ? json({ job: { status: "running" } }, 202) : json({ job: { status: ++polls === 1 ? "running" : "done" } }));
    vi.stubGlobal("fetch", fetcher);
    renderIn(<CharacterDetail character={studio("mina")} card={draft} identityItems={[]} usedIn={[]} packs={[{ id: "flat-explainer", name: "Flat" }]} />);
    fireEvent.click(screen.getByRole("button", { name: tr("characters.generateDrawing") }));
    await waitFor(() => expect(router.refresh).toHaveBeenCalledOnce(), { timeout: 4000 });
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(screen.getByText(tr("characters.drawingDone"))).toBeTruthy();
    expect(router.refresh).toHaveBeenCalledOnce();
  });

  it("reports a failed polled drawing job and lazily loads bounded usage details", async () => {
    Object.defineProperty(window, "confirm", { configurable: true, value: () => true });
    const fetcher = vi.fn(async (url: string) => {
      if (url.includes("/vector")) return json({ job: { status: "running" } }, 202);
      if (url === "/api/characters") return json({ job: { status: "error" } });
      return json({ uses: [{ key: "u1", href: "/episodes/e1", title: "A video", kind: "video" }], truncated: true });
    });
    vi.stubGlobal("fetch", fetcher);
    renderIn(<CharacterDetail character={studio("mina")} card={draft} identityItems={[]} usedIn={[]} usageUrl="/api/characters/studio/mina/usage" packs={[{ id: "flat-explainer", name: "Flat" }]} />);
    expect(await screen.findByRole("link", { name: /A video/ })).toBeTruthy();
    expect(screen.getByText(tr("characters.usageTruncated"))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: tr("characters.generateDrawing") }));
    expect((await screen.findByRole("alert")).textContent).toBe(tr("characters.drawingFailed"));
  });

  it("shows a localized message when usage loading fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({}, 500)));
    renderIn(<CharacterDetail character={studio("mina")} card={null} identityItems={[]} usedIn={[]} usageUrl="/api/characters/studio/mina/usage" packs={[]} />);
    expect(await screen.findByText(tr("characters.usageFailed"))).toBeTruthy();
  });

  it("shows an empty usage state when the lazy result has no uses", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ truncated: false })));
    renderIn(<CharacterDetail character={studio("mina")} card={null} identityItems={[]} usedIn={[]} usageUrl="/api/characters/studio/mina/usage" packs={[]} />);
    expect(await screen.findByText(tr("characters.usedInEmpty"))).toBeTruthy();
  });

  it("ignores usage responses and failures after unmount", async () => {
    let resolve!: (value: Response) => void;
    const pending = new Promise<Response>((done) => { resolve = done; });
    vi.stubGlobal("fetch", vi.fn(() => pending));
    const view = renderIn(<CharacterDetail character={studio("mina")} card={null} identityItems={[]} usedIn={[]} usageUrl="/api/characters/studio/mina/usage" packs={[]} />);
    view.unmount();
    await act(async () => { resolve(json({ uses: [] })); await pending; });

    let reject!: (reason: unknown) => void;
    const failed = new Promise<Response>((_done, fail) => { reject = fail; });
    vi.stubGlobal("fetch", vi.fn(() => failed));
    const failedView = renderIn(<CharacterDetail character={studio("mina2")} card={null} identityItems={[]} usedIn={[]} usageUrl="/api/characters/studio/mina2/usage" packs={[]} />);
    failedView.unmount();
    await act(async () => { reject(new Error("offline")); await failed.catch(() => undefined); });
  });

  it("ignores a poll response or failure after the detail unmounts", async () => {
    Object.defineProperty(window, "confirm", { configurable: true, value: () => true });
    let resolvePoll!: (value: Response) => void;
    const fetcherOk = vi.fn((url: string) =>
      url.includes("/vector")
        ? Promise.resolve(json({ job: { status: "running" } }, 202))
        : new Promise<Response>((done) => { resolvePoll = done; }),
    );
    vi.stubGlobal("fetch", fetcherOk);
    const okView = renderIn(<CharacterDetail character={studio("mina")} card={draft} identityItems={[]} usedIn={[]} packs={[{ id: "flat-explainer", name: "Flat" }]} />);
    fireEvent.click(screen.getByRole("button", { name: tr("characters.generateDrawing") }));
    await waitFor(() => expect(fetcherOk).toHaveBeenCalledTimes(2));
    okView.unmount();
    await act(async () => { resolvePoll(json({ job: { status: "done" } })); await Promise.resolve(); });
    expect(router.refresh).not.toHaveBeenCalled();

    let rejectPoll!: (reason: unknown) => void;
    const fetcher = vi.fn((url: string) => url.includes("/vector") ? Promise.resolve(json({ job: { status: "running" } }, 202)) : new Promise<Response>((_done, fail) => { rejectPoll = fail; }));
    vi.stubGlobal("fetch", fetcher);
    const view = renderIn(<CharacterDetail character={studio("mina")} card={draft} identityItems={[]} usedIn={[]} packs={[{ id: "flat-explainer", name: "Flat" }]} />);
    fireEvent.click(screen.getByRole("button", { name: tr("characters.generateDrawing") }));
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
    view.unmount();
    await act(async () => { rejectPoll(new Error("offline")); await Promise.resolve(); });
  });

  it("renders legacy bank drawings, approved cards, and used-in links without starting work", () => {
    const bankKey = `library/vector/character/${"b".repeat(32)}.svg`;
    const readyCard = { ...draft, status: "ready" as const };
    const { container } = renderIn(<CharacterDetail character={{ ...studio("bank"), distinctive: ["silver ring"], source: { type: "bank", key: bankKey } }} videoId="bank-id" card={readyCard} identityItems={[{ id: "front", key: "gallery/blobs/front.png" }]} usedIn={[{ key: "w1", href: "/projects/p1/works/w1", title: "Portraits", kind: "character" }]} packs={[]} />);
    expect(screen.getAllByRole("img", { name: "bank" })[0]!.getAttribute("src")).toBe(`/api/assets/${bankKey}`);
    expect(screen.getByRole("link", { name: /Portraits/ }).getAttribute("href")).toBe("/projects/p1/works/w1");
    expect(screen.getByRole("link", { name: tr("characters.startVideo") })).toBeTruthy();
    expect([...container.querySelectorAll("button")].filter((button) => !button.closest("[data-testid=create-form]"))).toHaveLength(0);
    cleanup();
    renderIn(<CharacterDetail character={studio("empty")} card={null} identityItems={[]} usedIn={[]} packs={[]} />);
    expect(screen.getByText(tr("characters.noDrawing"))).toBeTruthy();
    expect(screen.getByText(/Gerçekçi görünüm yok/)).toBeTruthy();
  });

  it("PR 59 incelemesi: iş değişince sayfa tazelenir, sürmekte olan iş stüdyoya verilir, örnek fotoğraf uyarısı gösterilir", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => { calls.push(url); return json({ uses: [], jobs: [{ key: "j", href: "/x", title: "İş", kind: "character", status: "running", projectId: "p1", workId: "w1" }] }); }));
    renderIn(<CharacterDetail character={studio("mina")} card={null} identityItems={[]} usedIn={[]} usageUrl="/api/characters/studio/mina/usage" packs={[]} notice="referenceFailed" />);
    await waitFor(() => expect(screen.getByTestId("create-form").getAttribute("data-running")).toBe("w1"));
    expect(screen.getAllByRole("alert").some((node) => node.textContent?.includes(tr("characters.referenceFailed")))).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "changed" }));
    expect(router.refresh).toHaveBeenCalled();
    await waitFor(() => expect(calls.length).toBeGreaterThanOrEqual(2));
  });

  it("PR 59 incelemesi: örnek fotoğraf eklenemezse karakter sayfası uyarıyla açılır; çizgi görünümünde fotoğraf notu çıkar", () => {
    renderIn(<CharacterCreate photoId="img-1" initial={[]} series={[]} initialJob={null} />);
    fireEvent.click(screen.getByRole("button", { name: "created-failed" }));
    expect(router.push).toHaveBeenCalledWith("/characters/mina%201?referenceFailed=1");
    fireEvent.click(screen.getByRole("button", { name: tr("characters.create.video") }));
    expect(screen.getByText(tr("characters.photoNeedsRealistic"))).toBeTruthy();
  });
});

describe("character page of an approved card", () => {
  const legacy = { ...draft, views: { front: "f", side: "s", back: "b" } };
  const show = (card: CharacterIdentityCard) => {
    vi.stubGlobal("fetch", vi.fn(async () => json({})));
    renderIn(<CharacterDetail character={studio("mina")} card={card} identityItems={[]} usedIn={[]} packs={[]} />);
  };

  it("says only that the left view is missing on an old approved card", () => {
    show({ ...legacy, status: "ready" });
    expect(screen.getByText(tr("characters.noLeftView"))).toBeTruthy();
    expect(screen.queryByText(new RegExp(tr("characters.draftWarning")))).toBeNull();
    expect(screen.getAllByText(new RegExp(tr("characters.card.ready"))).length).toBeGreaterThan(0);
  });

  it("treats approvedAt as approval and stays quiet about the left view when other angles are missing too", () => {
    show({ ...draft, views: { front: "f" }, approvedAt: "2026-12-22T00:00:00.000Z" });
    expect(screen.queryByText(tr("characters.noLeftView"))).toBeNull();
    expect(screen.getAllByText(new RegExp(tr("characters.card.ready"))).length).toBeGreaterThan(0);
  });
});

describe("Karakterler ekranı (05)", () => {
  const entry = (id: string, summary: Partial<CharacterSummary>, extra: Partial<CharacterEntry> = {}): CharacterEntry => ({
    id, name: id, description: `Görünüş ${id}`, distinctive: [], source: { type: "studio" }, referenceItemIds: [], identityCard: null,
    summary: { photo: "none", vector: "none", approved: false, usable: false, missing: 0, ...summary }, ...extra,
  });
  const card = (name: string) => screen.getByRole("heading", { name }).closest("article")!;
  const within = (name: string) => ({
    text: () => card(name).textContent!,
    button: (label: string) => [...card(name).querySelectorAll("button")].find((node) => node.textContent === label),
    link: (label: string) => [...card(name).querySelectorAll("a")].find((node) => node.textContent === label),
  });
  const work = (state: "running" | "waiting" | "stopped" | "error", gate?: string) => ({ id: `w-${state}`, projectId: "p1", state, ...(gate ? { gate } : {}) });

  it("dört durum: yarım kalan, hazır, yalnız çizgi çizimi olan ve süren karakterin satırları ve eylemleri", () => {
    renderIn(<CharactersView characters={[
      entry("Evliya", { photo: "failed", work: work("error"), image: "gallery/blobs/e.png" }, { description: "", role: "Osmanlı seyyahı" }),
      entry("Mira", { photo: "ready", approved: true, usable: true, missing: 1, image: "gallery/blobs/m.png" }),
      entry("John", { vector: "ready", videoId: "v1", image: "library/vector/character/j.svg", drawn: true }),
      entry("Süren", { photo: "running", work: work("running") }),
    ]} />);
    const evliya = within("Evliya");
    expect(evliya.text()).toContain("Osmanlı seyyahı");
    expect(evliya.text()).toContain(`${tr("characters.lib.row.photo")}${tr("characters.lib.photo.failed")}`);
    expect(evliya.text()).toContain(`${tr("characters.lib.row.vector")}${tr("characters.lib.vector.none")}`);
    expect(evliya.button(tr("characters.lib.action.resume"))).toBeTruthy();
    expect(evliya.link(tr("characters.lib.action.why"))!.getAttribute("href")).toBe("/jobs?job=w-error");
    expect(card("Evliya").querySelector("img")!.getAttribute("src")).toBe("/api/assets/gallery/blobs/e.png");
    expect(screen.getByRole("link", { name: tr("characters.lib.open", { name: "Evliya" }) }).getAttribute("href")).toBe("/characters/Evliya");

    const mira = within("Mira");
    expect(mira.text()).toContain(`${tr("characters.lib.row.photo")}${tr("characters.lib.photo.ready")}`);
    expect(mira.button(tr("characters.lib.action.use"))!.getAttribute("aria-haspopup")).toBe("menu");
    expect(card("Mira").querySelectorAll("a")).toHaveLength(1);

    const john = within("John");
    expect(john.text()).toContain(`${tr("characters.lib.row.photo")}${tr("characters.lib.photo.none")}`);
    expect(john.text()).toContain(`${tr("characters.lib.row.vector")}${tr("characters.lib.vector.ready")}`);
    expect(john.link(tr("characters.lib.action.addLook"))!.getAttribute("href")).toBe("/characters/John/build");
    expect(card("John").querySelector("img")!.className).toContain("object-contain");

    const running = within("Süren");
    expect(running.text()).toContain(tr("characters.lib.photo.running"));
    expect(running.link(tr("characters.lib.action.job"))!.getAttribute("href")).toBe("/jobs?job=w-running");
    expect(running.button(tr("characters.lib.action.use"))).toBeUndefined();
    expect(card("Süren").textContent).toContain(tr("characters.lib.noImage"));
  });

  it("öteki durumlar: onay bekleyen, duran, eksik, onaysız, çizimi süren ve hiçbir şeyi olmayan karakter", () => {
    renderIn(<CharactersView characters={[
      entry("Bekleyen", { photo: "waiting", work: work("waiting", "views") }),
      entry("Duran", { photo: "stopped", usable: true, work: work("stopped") }),
      entry("Eksik", { photo: "incomplete", usable: true, missing: 9 }),
      entry("Onaysız", { photo: "incomplete", usable: true, missing: 0 }),
      entry("Çizen", { vector: "drawing", usable: true, photo: "running", work: work("running") }),
      entry("Boş", {}, { description: "" }),
    ]} />);
    expect(within("Bekleyen").text()).toContain(tr("characters.lib.photo.waiting"));
    expect(within("Bekleyen").link(tr("characters.lib.action.resume"))!.getAttribute("href")).toBe("/projects/p1/works/w-waiting?detail=1");
    expect(within("Duran").text()).toContain(tr("characters.lib.photo.stopped"));
    expect(within("Duran").button(tr("characters.lib.action.resume"))).toBeTruthy();
    expect(card("Duran").querySelectorAll("a")).toHaveLength(1);
    expect(within("Eksik").text()).toContain(tr("characters.lib.photo.missing", { n: "9" }));
    expect(within("Eksik").button(tr("characters.lib.action.use"))).toBeTruthy();
    expect(within("Eksik").link(tr("characters.lib.action.addLook"))).toBeTruthy();
    expect(within("Onaysız").text()).toContain(tr("characters.lib.photo.unapproved"));
    expect(within("Onaysız").link(tr("characters.lib.action.addLook"))).toBeUndefined();
    expect(within("Çizen").text()).toContain(`${tr("characters.lib.row.vector")}${tr("characters.lib.vector.drawing")}`);
    expect(within("Çizen").button(tr("characters.lib.action.use"))).toBeTruthy();
    expect(card("Boş").querySelectorAll("button")).toHaveLength(0);
    expect(card("Boş").querySelectorAll("a")).toHaveLength(1);
    expect(card("Boş").querySelector("p")).toBeNull();
  });

  it("arama ad, tarif, rol ve seride arar; foto, çizgi ve eksik süzgeç sözcükleridir", () => {
    renderIn(<CharactersView characters={[
      entry("Evliya", { photo: "failed", work: work("error") }, { role: "Seyyah" }),
      entry("Mira", { photo: "ready", usable: true }),
      entry("John", { vector: "ready", videoId: "v1" }, { series: ["Bilim tarihi"] }),
    ]} />);
    const search = screen.getByRole("searchbox", { name: tr("characters.lib.search") });
    const names = () => screen.queryAllByRole("heading", { level: 2 }).map((node) => node.textContent);
    fireEvent.change(search, { target: { value: "seyyah" } });
    expect(names()).toEqual(["Evliya"]);
    fireEvent.change(search, { target: { value: "BİLİM" } });
    expect(names()).toEqual(["John"]);
    fireEvent.change(search, { target: { value: "görünüş mira" } });
    expect(names()).toEqual(["Mira"]);
    fireEvent.change(search, { target: { value: "foto" } });
    expect(names()).toEqual(["Mira"]);
    fireEvent.change(search, { target: { value: "çizgi" } });
    expect(names()).toEqual(["John"]);
    fireEvent.change(search, { target: { value: "eksik" } });
    expect(names()).toEqual(["Evliya", "John"]);
    fireEvent.change(search, { target: { value: "yok böyle biri" } });
    expect(screen.getByText(tr("characters.lib.noMatch"))).toBeTruthy();
    // Yeni karakter kartı her zaman sonda durur.
    expect(screen.getByRole("link", { name: new RegExp(tr("characters.lib.newCard")) }).getAttribute("href")).toBe("/create/character");
  });

  it("İngilizcede süzgeç sözcükleri ve metinler İngilizce; boş kütüphanede yalnız yeni karakter kartı", () => {
    const view = renderIn(<CharactersView characters={[entry("Mira", { photo: "ready", usable: true }), entry("John", { vector: "ready", videoId: "v1" })]} />, "en");
    fireEvent.change(screen.getByRole("searchbox", { name: en("characters.lib.search") }), { target: { value: "drawn" } });
    expect(screen.getAllByRole("heading", { level: 2 }).map((node) => node.textContent)).toEqual(["John"]);
    expect(screen.getByRole("link", { name: en("characters.lib.new") }).getAttribute("href")).toBe("/create/character");
    view.unmount();
    renderIn(<CharactersView characters={[]} />);
    expect(screen.getByText(tr("characters.lib.empty"))).toBeTruthy();
    expect(screen.queryByText(tr("characters.lib.noMatch"))).toBeNull();
    expect(document.querySelector("form, textarea, select")).toBeNull();
  });

  it("Kullan menüsü karakteri seçili gelen araçları açar; önden görünümü ya da çizimi olmayan araç kapalıdır", () => {
    renderIn(<CharactersView characters={[entry("Mira", { photo: "ready", usable: true }), entry("John", { vector: "ready", videoId: "v1" })]} />);
    fireEvent.click(within("Mira").button(tr("characters.lib.action.use"))!);
    const menu = screen.getByRole("menu", { name: tr("characters.lib.use.label", { name: "Mira" }) });
    const item = (label: string) => [...menu.querySelectorAll('[role="menuitem"]')].find((node) => node.textContent === label)!;
    // Gerçekçi görünümü olan karakter de videoda seçilir (F12 paneli görünümü ona göre açar).
    expect(item(tr("characters.lib.use.video")).getAttribute("href")).toBe("/?tool=video&characterId=Mira");
    expect(item(tr("characters.lib.use.photo")).getAttribute("href")).toBe("/?tool=photo&characterId=Mira");
    expect(item(tr("characters.lib.use.gameAsset")).getAttribute("href")).toBe("/create/game-asset?characterId=Mira");
    expect(item(tr("characters.lib.use.model3d")).getAttribute("href")).toBe("/create/model3d?characterId=Mira");
    fireEvent.keyDown(menu, { key: "Escape" });
    fireEvent.click(within("John").button(tr("characters.lib.action.use"))!);
    const johnMenu = screen.getByRole("menu");
    const johnItem = (label: string) => [...johnMenu.querySelectorAll('[role="menuitem"]')].find((node) => node.textContent === label)!;
    expect(johnItem(tr("characters.lib.use.video")).getAttribute("href")).toBe("/?tool=video&characterId=John");
    expect(johnItem(tr("characters.lib.use.photo")).getAttribute("aria-disabled")).toBe("true");
    expect(johnItem(tr("characters.lib.use.gameAsset")).getAttribute("aria-disabled")).toBe("true");
  });

  it("Devam et yarım kalan işi bir istekle sürdürür ve sayfayı tazeler; olmazsa nedeni söyler", async () => {
    let finish!: (response: Response) => void;
    const fetcher = vi.fn(() => new Promise<Response>((resolve) => { finish = resolve; }));
    vi.stubGlobal("fetch", fetcher);
    renderIn(<CharactersView characters={[entry("Bir", { photo: "failed", work: work("error") }), entry("İki", { photo: "stopped", work: { ...work("stopped"), projectId: "p 2" } })]} />);
    fireEvent.click(within("Bir").button(tr("characters.lib.action.resume"))!);
    // İlk istek bitmeden ikinci kartın düğmesi de istek göndermez.
    fireEvent.click(within("İki").button(tr("characters.lib.action.resume"))!);
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher).toHaveBeenCalledWith("/api/projects/p1/works", expect.objectContaining({ method: "POST", body: JSON.stringify({ workId: "w-error" }) }));
    expect((within("Bir").button(tr("characters.lib.action.resume")) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { finish(json({ ok: true })); });
    expect(router.refresh).toHaveBeenCalledOnce();

    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "iş kilitli" }, 409)));
    fireEvent.click(within("İki").button(tr("characters.lib.action.resume"))!);
    expect(await screen.findByText(tr("characters.lib.resumeFailed", { reason: "iş kilitli" }))).toBeTruthy();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("bozuk", { status: 500 })));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    fireEvent.click(within("İki").button(tr("characters.lib.action.resume"))!);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(screen.getByText(tr("characters.lib.resumeFailed", { reason: "500" }))).toBeTruthy();
    expect(vi.mocked(fetch)).toHaveBeenCalledWith("/api/projects/p%202/works", expect.anything());
    expect(router.refresh).toHaveBeenCalledOnce();
    // Bildirim bir süre sonra kendiliğinden kapanır.
    act(() => { vi.advanceTimersByTime(8000); });
    expect(screen.queryByText(tr("characters.lib.resumeFailed", { reason: "500" }))).toBeNull();
  });
});
