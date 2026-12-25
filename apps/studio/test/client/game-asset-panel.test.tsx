// @vitest-environment happy-dom
// Stüdyo'nun oyun varlığı paneli (F13): iş gövdesi eski formun alanlarını taşır (§6.13).
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GameAssetPanel, gameAssetInput, gameCount, type GameAssetPanelProps } from "../../src/app/studio/game-asset-panel.tsx";
import type { GameAssetValues, StudioCharacter } from "../../src/app/studio/types.ts";
import { json, renderIn } from "./fixtures.tsx";

const router = { push: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const base: GameAssetValues = { names: [], assetType: "icon", style: "auto", styleText: "", perItem: "1", characterIds: [], background: "#ff00ff", description: "", size: "256", padding: "2", extrude: "0", sheetSize: "2048", limit: "", model: "", backups: [] };
const mira: StudioCharacter = { id: "mira", name: "Mira", state: "ready", usable: true, order: 0, image: "/c/mira.png" };

let reply: () => Response;
let api: ReturnType<typeof vi.fn>;
const posts = () => api.mock.calls.filter(([url, init]) => init?.method === "POST" && url !== "/api/estimate").map(([url, init]) => [url, JSON.parse(String(init.body))]);

beforeEach(() => {
  localStorage.clear();
  reply = () => json({ work: { id: "w1", projectId: "p1" } }, 201);
  api = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/estimate") return json({ totalUsd: 0.2, providerId: "fal:flux" });
    if (url.startsWith("/api/model-options")) return json({ providers: [], agentOptions: [] });
    if (url.endsWith("/works") && init?.method === "POST") return reply();
    return json({ items: [] });
  });
  vi.stubGlobal("fetch", api);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const panel = (props: Partial<GameAssetPanelProps> = {}) => renderIn(<GameAssetPanel project="p1" projects={[{ id: "p1", name: "Evliya" }]} characters={[mira]} onStarted={vi.fn()} {...props} />);
const items = () => screen.getByLabelText("Neler lazım?") as HTMLInputElement;

describe("gameAssetInput", () => {
  it("eski formun alanları; serbest tarif stil çipinin yerine geçer", () => {
    const values = { ...base, names: [" Altın ", "", "Anahtar"], perItem: "2", style: "pixel", limit: "1", characterIds: ["mira"], model: "fal:flux", backups: ["openai:img"] };
    expect(gameCount(values)).toBe(4);
    expect(gameAssetInput(values, "p1")).toEqual({ projectId: "p1", assetType: "icon", names: ["Altın", "Anahtar"], description: "", count: 4, atlasSize: 2048, padding: 2, extrude: 0, size: 256, styleLockId: "pixel", characterId: "mira", characterIds: ["mira"], backgroundColor: "#ff00ff", maxCostMicroUsd: 1_000_000, providerId: "fal:flux", fallbackProviderIds: ["openai:img"] });
    expect(gameAssetInput({ ...values, styleText: " yağlı boya ", size: "" }, undefined)).toMatchObject({ projectId: "projesiz", styleDescription: "yağlı boya", size: 256 });
    expect(gameAssetInput(base, "p1")).not.toHaveProperty("styleLockId");
    expect(gameAssetInput({ ...base, style: "custom", customStyleId: "a".repeat(32) }, "p1")).toMatchObject({ customStyleId: "a".repeat(32) });
  });
});

describe("Oyun varlığı paneli", () => {
  it.each([["tr", "Paket boyutu"], ["en", "Sheet size"]] as const)("Gelişmiş paket alanlarını sade dille gösterir (%s)", (locale, sheetLabel) => {
    renderIn(<GameAssetPanel project="p1" projects={[{ id: "p1", name: "Evliya" }]} characters={[mira]} onStarted={vi.fn()} />, locale);
    fireEvent.click(screen.getByRole("button", { name: /Gelişmiş|Advanced/ }));
    expect(screen.getByText(sheetLabel)).toBeTruthy();
    const text = document.body.textContent!.toLowerCase();
    expect(text).not.toMatch(/atlas|extrude|workflow|padding/);
  });

  it.each([
    [{ totalUsd: null, providerId: null, tooManyRefs: { needed: 3, max: 1 } }, /en çok 1 alıyor/],
    [undefined, /Tutar hesaplanamadı/],
  ])("tutar yoksa nedeni yazar (%#)", async (answer, sentence) => {
    api.mockImplementation(async () => json(answer ?? {}, answer ? 200 : 500));
    panel();
    fireEvent.change(items(), { target: { value: "Altın," } });
    fireEvent.click(screen.getByRole("group", { name: "Hangi stilde?" }).querySelector("button")!);
    await waitFor(() => expect(screen.getByRole("region").textContent).toMatch(sentence));
    expect(screen.getByRole("region").textContent).not.toMatch(/Yaklaşık/);
  });

  it("öğeler Enter, virgül ve yapıştırmayla eklenir, çıkarılır; stil seçilmeden gönderilmez", async () => {
    const onStarted = vi.fn();
    panel({ onStarted });
    expect(screen.getByText("Önce en az bir öğe yaz")).toBeTruthy();
    fireEvent.change(items(), { target: { value: "Altın" } });
    fireEvent.keyDown(items(), { key: "Enter" });
    fireEvent.change(items(), { target: { value: "Anahtar," } });
    fireEvent.paste(items(), { clipboardData: { getData: () => "İksir\nKalkan" } });
    expect(screen.getByText("4 öğe")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Kalkan öğesini çıkar" }));
    expect(screen.getByText("Bir stil seç ya da Gelişmiş'te tarif et")).toBeTruthy();
    fireEvent.click(screen.getByRole("group", { name: "Hangi stilde?" }).querySelector("button")!);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "3 öğeyi üret" })); });
    expect(posts()).toEqual([["/api/projects/p1/works", { kind: "game-asset", input: expect.objectContaining({ names: ["Altın", "Anahtar", "İksir"], count: 3, styleLockId: "pixel" }), request: expect.any(String) }]]);
    expect(onStarted).toHaveBeenCalledWith(expect.objectContaining({ id: "w1", title: "Altın, Anahtar ve İksir" }));
  });

  it("adresle gelen alanlar ve seçilen karakter dolar; sunucu hatası satırda görünür", async () => {
    reply = () => json({ error: "Sınır yetmez" }, 400);
    const onPrefilled = vi.fn();
    panel({ prefill: { values: { names: ["Altın"], style: "pixel" }, picks: ["mira", "yok"] }, onPrefilled });
    await waitFor(() => expect(onPrefilled).toHaveBeenCalled());
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "1 öğeyi üret" })); });
    expect(posts()[0]![1].input).toMatchObject({ characterId: "mira", characterIds: ["mira"] });
    expect(screen.getByText("Sınır yetmez")).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "1 öğeyi üret" })); });
    const ids = api.mock.calls.filter(([url, init]) => String(url).endsWith("/works") && init?.method === "POST").map(([, init]) => JSON.parse(String(init.body)).request);
    expect(ids[0]).toEqual(expect.any(String));
    expect(ids[1]).toBe(ids[0]);
  });
});

it("passes a selected custom style id to a game asset work", async () => {
  const id = "a".repeat(32);
  panel({ customs: [{ id, name: "Kendi paletim", palette: ["#ffffff", "#000000", "#ff0000"] }] });
  fireEvent.change(items(), { target: { value: "İksir" } });
  fireEvent.keyDown(items(), { key: "Enter" });
  fireEvent.click(screen.getByRole("button", { name: "Hepsi" }));
  fireEvent.click(screen.getByRole("button", { name: "Kendi paletim" }));
  fireEvent.click(screen.getByRole("button", { name: "Bu stili kullan" }));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "1 öğeyi üret" })));
  expect(posts()[0]![1].input.customStyleId).toBe(id);
});
