// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SharedCharacter } from "@ys/core";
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

describe("unified character library", () => {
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

  it("PR 59 incelemesi: örnek fotoğraf eklenemezse karakter sayfası uyarıyla açılır; çizgi görünümünde fotoğraf notu çıkar", () => {
    renderIn(<CharacterCreate photoId="img-1" initial={[]} series={[]} initialJob={null} />);
    fireEvent.click(screen.getByRole("button", { name: "created-failed" }));
    expect(router.push).toHaveBeenCalledWith("/characters/mina%201?referenceFailed=1");
    fireEvent.click(screen.getByRole("button", { name: tr("characters.create.video") }));
    expect(screen.getByText(tr("characters.photoNeedsRealistic"))).toBeTruthy();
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
    expect(john.link(tr("characters.lib.action.addLook"))!.getAttribute("href")).toBe("/characters/John/build?step=views");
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
    expect(within("Bekleyen").link(tr("characters.lib.action.resume"))!.getAttribute("href")).toBe("/characters/Bekleyen/build");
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
    expect(screen.getByRole("link", { name: new RegExp(tr("characters.lib.newCard")) }).getAttribute("href")).toBe("/?tool=character");
  });

  it("İngilizcede süzgeç sözcükleri ve metinler İngilizce; boş kütüphanede yalnız yeni karakter kartı", () => {
    const view = renderIn(<CharactersView characters={[entry("Mira", { photo: "ready", usable: true }), entry("John", { vector: "ready", videoId: "v1" })]} />, "en");
    fireEvent.change(screen.getByRole("searchbox", { name: en("characters.lib.search") }), { target: { value: "drawn" } });
    expect(screen.getAllByRole("heading", { level: 2 }).map((node) => node.textContent)).toEqual(["John"]);
    expect(screen.getByRole("link", { name: en("characters.lib.new") }).getAttribute("href")).toBe("/?tool=character");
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
    expect(item(tr("characters.lib.use.gameAsset")).getAttribute("href")).toBe("/?tool=game-asset&characterId=Mira");
    expect(item(tr("characters.lib.use.model3d")).getAttribute("href")).toBe("/?tool=model3d&characterId=Mira");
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
