// @vitest-environment happy-dom
// Karakterin kayıtlı stili panellerde ön seçilir, kullanıcının seçimi kazanır; yalnız çizimi olan karakter ve çizgi
// olmayan videoda serinin çizim karakteri kullanıcıya söylenir.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BuildView } from "../../src/app/characters/[id]/build/build-view.tsx";
import { characterRecord } from "../../src/app/studio/character-panel.tsx";
import { characterStyleOf } from "../../src/app/studio/panel-common.tsx";
import { GameAssetPanel } from "../../src/app/studio/game-asset-panel.tsx";
import { PhotoPanel } from "../../src/app/studio/photo-panel.tsx";
import type { StudioCharacter } from "../../src/app/studio/types.ts";
import type { CharacterBuild } from "../../src/lib/character-build-types.ts";
import { FIXED_GROUPS } from "../../src/lib/character-steps.ts";
import { en, json, renderIn, tr } from "./fixtures.tsx";
import { people as cast, panel as videoPanel, videoApi } from "./video-fixtures.tsx";

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const CUSTOM = "b".repeat(32);
const styled: StudioCharacter = { id: "nur", name: "Nur", state: "ready", usable: true, order: 0, image: "/c/nur.png", style: "pixel" };
const own: StudioCharacter = { id: "ece", name: "Ece", state: "ready", usable: true, order: 1, style: "custom", customStyleId: CUSTOM };
const drawing: StudioCharacter = { id: "evliya", name: "Evliya", state: "drawn", usable: false, order: 2 };
const people = [styled, own, drawing];

let api: ReturnType<typeof vi.fn>;
const bodies = (match: (url: string) => boolean) => api.mock.calls.filter(([url, init]) => init?.method === "POST" && match(url as string)).map(([, init]) => JSON.parse(String((init as RequestInit).body)) as Record<string, any>);
const estimated = () => bodies((url) => url === "/api/estimate").at(-1)!;
const sent = () => bodies((url) => url.endsWith("/works")).at(-1)!.input as Record<string, unknown>;
const stub = (estimate: object = { totalUsd: 0.2, providerId: "fal:flux", priceKnown: true }) => {
  api = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/estimate") return json(estimate);
    if (url.startsWith("/api/model-options")) return json({ providers: [], agentOptions: [] });
    if (url.endsWith("/works") && init?.method === "POST") return json({ work: { id: "w1", projectId: "p1" } }, 201);
    return json({ items: [] });
  });
  vi.stubGlobal("fetch", api);
};

beforeEach(() => { localStorage.clear(); stub(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); router.push.mockReset(); });

const click = async (element: HTMLElement) => { await act(async () => { fireEvent.click(element); }); };
const button = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;
const pick = (name: string) => click(button(new RegExp(`^${name}`)));

describe("fotoğraf panelinde karakterin stili", () => {
  const photo = () => renderIn(<PhotoPanel project="p1" projects={[{ id: "p1", name: "P" }]} characters={people} onStarted={vi.fn()} />);
  const write = () => fireEvent.change(screen.getByLabelText(tr("studio.photo.prompt")), { target: { value: "Demlik" } });
  const send = () => click(button(tr("studio.photo.submit")));

  it("seçilen karakterin stili ön seçilir ve isteğe sıkı bağlılıkla girer", async () => {
    photo();
    write();
    await pick("Nur");
    expect(screen.getByText(tr("tools.style.fromCharacter"))).toBeTruthy();
    await send();
    expect(sent()).toMatchObject({ stylePackId: "pixel", styleLock: true, characterIds: ["nur"] });
  });

  it("kullanıcı sıkı bağlılığı kapatırsa öyle kalır", async () => {
    photo();
    write();
    await pick("Nur");
    await click(button(/^Gelişmiş/));
    await click(screen.getByRole("switch", { name: tr("studio.photo.styleLock") }));
    await send();
    expect(sent()).toMatchObject({ stylePackId: "pixel", styleLock: false });
  });

  it("yalnız çizimi olan karakterde nedeni ve fotoğraf görünümü bağlantısını gösterir", async () => {
    photo();
    write();
    await pick("Evliya");
    expect(document.body.textContent).toContain(tr("common.characters.needPhotoLook", { name: "Evliya" }));
    const links = screen.getAllByRole("button", { name: tr("common.characters.photoLook") });
    for (const link of links) await click(link);
    expect(router.push.mock.calls.map(([url]) => String(url).split("?")[0])).toEqual(links.map(() => "/characters/evliya/build"));
  });
});

describe("oyun varlığı panelinde karakterin stili", () => {
  const game = () => renderIn(<GameAssetPanel project="p1" projects={[{ id: "p1", name: "P" }]} characters={people} onStarted={vi.fn()} />);
  const add = () => {
    fireEvent.click(button(/^Gelişmiş/));
    const items = screen.getByLabelText(tr("panels.game.items"));
    fireEvent.change(items, { target: { value: "Altın" } });
    fireEvent.keyDown(items, { key: "Enter" });
  };
  const send = () => click(button(/öğe.*üret/));

  it("karakterin paketi ön seçilir; kullanıcının çip seçimi kazanır", async () => {
    game();
    add();
    await pick("Nur");
    expect(screen.getByText(tr("tools.style.fromCharacter"))).toBeTruthy();
    await send();
    expect(sent()).toMatchObject({ styleLockId: "pixel" });
    const chips = [...screen.getByRole("group", { name: tr("panels.game.style") }).querySelectorAll("button")];
    const other = chips.find((chip) => chip.getAttribute("aria-pressed") === "false")!;
    await click(other);
    expect(screen.queryByText(tr("tools.style.fromCharacter"))).toBeNull();
    await send();
    expect(sent().styleLockId).not.toBe("pixel");
  });

  it("karakterin kendi stili ön seçilir", async () => {
    game();
    add();
    await pick("Ece");
    expect(screen.getByText(tr("tools.style.custom"))).toBeTruthy();
    await send();
    expect(sent()).toMatchObject({ customStyleId: CUSTOM });
  });

  it("yalnız çizimi olan karakterde fotoğraf görünümü adımına götürür", async () => {
    game();
    add();
    await click(screen.getByRole("group", { name: tr("panels.game.style") }).querySelector("button")!);
    await pick("Evliya");
    expect(document.body.textContent).toContain(tr("common.characters.needPhotoLook", { name: "Evliya" }));
    await click(screen.getAllByRole("button", { name: tr("common.characters.photoLook") }).at(-1)!);
    expect(String(router.push.mock.calls.at(-1)![0])).toMatch(/^\/characters\/evliya\/build\?/);
  });
});

describe("karakterin stilini ön seçme", () => {
  it("yalnız seçilmemiş alanı olan panelde de karakterin stili gelir; seçim yapıldıysa gelmez", () => {
    const fields = { style: "auto" };
    expect(characterStyleOf(fields, fields, [styled], ["nur"])).toEqual({ style: "pixel", customStyleId: "" });
    expect(characterStyleOf({ style: "noir" }, fields, [styled], ["nur"])).toBeUndefined();
    expect(characterStyleOf(fields, fields, [drawing], ["evliya", "yok"])).toBeUndefined();
  });
});

describe("karakter kaydı", () => {
  it("kendi stil seçildiyse kimliği kayda gider", () => {
    const values = { name: "Mira", description: "d", distinctive: "", refs: [], style: "custom", customStyleId: CUSTOM };
    expect(characterRecord(values as never)).toMatchObject({ customStyleId: CUSTOM });
  });
});

describe("video panelinde serinin çizim karakteri", () => {
  const warning = () => document.querySelector('[data-part="seri-uyarisi"]');

  it("çizgi olmayan videoda kadroya girmeyeceği düğmeden önce söylenir", async () => {
    videoApi();
    videoPanel({ prefill: { values: { topic: "Kule", series: "bilim kısa", look: "realistic" }, picks: [] } });
    await waitFor(() => expect(warning()).toBeTruthy());
    expect(warning()!.textContent).toBe(tr("video-panel.series.drawnSkipped", { names: "Kedi" }));
  });

  it("fotoğraf görünümüyle kadroya seçilen maskot sayılmaz", async () => {
    videoApi();
    const tilki: StudioCharacter = { id: "tilki", name: "Tilki", state: "ready", usable: true, order: 4, drawn: { id: "4".repeat(32), pack: "flat-explainer", lineStyle: "flat", image: "/drawn/4.svg", mascotOf: ["Bilim Kısa"] } };
    videoPanel({ characters: [...cast, tilki], prefill: { values: { topic: "Kule", series: "bilim kısa", look: "realistic" }, picks: ["tilki"] } });
    await waitFor(() => expect(warning()?.textContent).toBe(tr("video-panel.series.drawnSkipped", { names: "Kedi" })));
  });

  it("çizgi videoda ve serisiz videoda uyarı yoktur", async () => {
    videoApi();
    videoPanel({ prefill: { values: { topic: "Kule", series: "bilim kısa", look: "drawing" }, picks: [] } });
    await act(async () => {});
    expect(warning()).toBeNull();
    cleanup();
    localStorage.clear();
    videoPanel({ prefill: { values: { topic: "Kule", series: "", look: "realistic" }, picks: [] } });
    await act(async () => {});
    expect(warning()).toBeNull();
  });
});

describe("fotoğraf görünümü onayında çizim referansı", () => {
  const build: CharacterBuild = {
    id: "evliya", name: "Evliya", description: "d", distinctive: [], stylePack: "ottoman-miniature", lineStyle: "outline",
    boxes: FIXED_GROUPS.flatMap(({ group, slots }) => slots.map((slotId) => ({ slotId, group, reasons: [], accepted: false, requested: false }))),
    candidates: [], hasCard: false, usable: false, approved: false, image: "library/vector/character/c.svg", drawn: true, vector: "ready",
    series: [], seriesChoices: [], references: [], referenceChoices: [], drawnOnly: true, photoConfirm: true,
  };
  const note = () => document.querySelector('[data-part="cizim-referansi"]')?.textContent;
  const PRICE = { totalUsd: 0.2, providerId: "fal:flux", priceKnown: true, billing: "paid" };

  it("çizimin gideceğini yazar ve bekleyen işin modeliyle sorar", async () => {
    stub(PRICE);
    renderIn(<BuildView build={{ ...build, work: { id: "w1", projectId: "p1", state: "stopped", drawingMain: false, engine: { tier: "standard", providerId: "fal:x", fallbackProviderIds: ["openai:y"] } } }} step="main" />);
    await waitFor(() => expect(note()).toBe(tr("character-build.photo.drawingSent")));
    expect(estimated()).toMatchObject({ drawingRef: true, tier: "standard", providerId: "fal:x", fallbackProviderIds: ["openai:y"] });
  });

  it("referans alan servis yoksa çizimin gönderilemeyeceğini yazar", async () => {
    stub({ ...PRICE, drawingUnused: true });
    renderIn(<BuildView build={build} step="main" />, "en");
    await waitFor(() => expect(note()).toBe(en("character-build.photo.drawingUnused")));
  });
});
