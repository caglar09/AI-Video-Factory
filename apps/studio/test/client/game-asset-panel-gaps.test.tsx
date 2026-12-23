// @vitest-environment happy-dom
// Oyun varlığı panelinin seyrek yolları (yeni arayüz kapsam tamamlaması).
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { STYLE_PACKS } from "@ys/core/styles";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GameAssetPanel, gameAssetInput, gameCount, type GameAssetPanelProps } from "../../src/app/studio/game-asset-panel.tsx";
import type { GameAssetValues, StudioCharacter } from "../../src/app/studio/types.ts";
import { json, renderIn, tr } from "./fixtures.tsx";

const router = { push: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const base: GameAssetValues = { names: ["Altın"], assetType: "icon", style: "auto", styleText: "", perItem: "1", characterIds: [], background: "#ff00ff", description: "", size: "256", padding: "2", extrude: "0", sheetSize: "2048", limit: "", model: "", backups: [] };
const mira: StudioCharacter = { id: "mira", name: "Mira", state: "ready", usable: true, order: 0, image: "/c/mira.png" };
const raw: StudioCharacter = { id: "ham", name: "Ham", state: "preparing", usable: false, order: 1 } as StudioCharacter;
const other = STYLE_PACKS.find((p) => !["pixel", "watercolor", "comic-pop"].includes(p.id))!;

let replies: (() => Response)[];
let estimate: object;
let api: ReturnType<typeof vi.fn>;
const posts = () => api.mock.calls.filter(([url, init]) => init?.method === "POST" && url !== "/api/estimate").map(([url, init]) => [url, JSON.parse(String(init.body))]);

beforeEach(() => {
  localStorage.clear();
  replies = [];
  estimate = { totalUsd: 0.2, providerId: "fal:flux" };
  api = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/estimate") return json(estimate);
    if (url.startsWith("/api/model-options")) return json({ providers: [{ id: "fal:flux", name: "Flux" }], agentOptions: [] });
    if (init?.method === "POST") return (replies.shift() ?? (() => json({ work: { id: "w1", projectId: "p1" } }, 201)))();
    return json({ items: [] });
  });
  vi.stubGlobal("fetch", api);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  router.push.mockReset();
});

const panel = (props: Partial<GameAssetPanelProps> = {}) => renderIn(<GameAssetPanel project="p1" projects={[{ id: "p1", name: "Evliya" }]} characters={[mira, raw]} onStarted={vi.fn()} {...props} />);
const items = () => screen.getByLabelText(tr("panels.game.items")) as HTMLInputElement;
const add = (name: string) => { fireEvent.change(items(), { target: { value: name } }); fireEvent.blur(items()); };
const advanced = () => fireEvent.click(screen.getByRole("button", { name: tr("tools.advanced") }));
const submit = (n = 1) => act(async () => void fireEvent.click(screen.getByRole("button", { name: tr("panels.game.submit", { n }) })));

describe("oyun varlığı gövdesi", () => {
  it("bozuk adet bir sayılır, bozuk sayı varsayılana döner", () => {
    expect(gameCount({ ...base, perItem: "x" })).toBe(1);
    expect(gameAssetInput({ ...base, size: "abc", sheetSize: " ", padding: "3.7" }, "p1")).toMatchObject({ size: 256, atlasSize: 2048, padding: 3 });
  });
});

describe("Oyun varlığı paneli seyrek yolları", () => {
  it("projenin stili ve kullanılabilir varsayılan karakteri gelir; dolgusuz açılır", async () => {
    panel({ projects: [{ id: "p1", name: "Evliya", defaultStylePackId: other.id, defaultCharacterIds: ["ham", "mira"] }] });
    expect(screen.getByRole("button", { name: other.name.tr }).getAttribute("aria-pressed")).toBe("true");
    add("Altın");
    await submit();
    expect(posts()[0]![1].input).toMatchObject({ styleLockId: other.id, characterIds: ["mira"] });
  });

  it("yalnız seçim dolgusu karakter ekler; hazır olmayan karakter ve fazla sayı engeller", async () => {
    panel({ prefill: { picks: ["ham"] } as never, characters: [mira, raw] });
    add("Altın");
    fireEvent.click(screen.getByRole("group", { name: tr("panels.game.style") }).querySelector("button")!);
    expect(await screen.findByText(tr("studio.photo.cantUse", { name: "Ham" }))).toBeTruthy();
    advanced();
    fireEvent.change(screen.getByLabelText(tr("panels.game.perItem")), { target: { value: "31" } });
    expect(screen.getByText(tr("panels.game.tooMany", { n: 31, max: 30 }))).toBeTruthy();
  });

  it("tek parça yapıştırma ve Enter dışı tuş eklemez; hepsi penceresinden seçilen stil çip olur", () => {
    panel();
    fireEvent.change(items(), { target: { value: "Al" } });
    fireEvent.paste(items(), { clipboardData: { getData: () => "tın" } });
    fireEvent.keyDown(items(), { key: "a" });
    expect(screen.getByText(tr("panels.game.itemCount", { n: 0 }))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: tr("panels.game.allStyles") }));
    fireEvent.doubleClick(screen.getByRole("button", { name: other.name.tr }));
    expect(screen.getByRole("button", { name: other.name.tr }).getAttribute("aria-pressed")).toBe("true");
  });

  it("gelişmiş alanlar gövdeye yazılır; yeni ve eksik karakter bağlantıları dönüşle açılır", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    panel({ prefill: { values: { names: ["Altın"] } } });
    advanced();
    await screen.findAllByRole("option", { name: "Flux" });
    fireEvent.change(screen.getByLabelText(tr("studio.photo.drawModel")), { target: { value: "fal:flux" } });
    fireEvent.change(screen.getByLabelText(tr("common.model.backup")), { target: { value: "" } });
    fireEvent.click(screen.getByText(tr("panels.game.type.tile")));
    fireEvent.change(screen.getByLabelText(tr("panels.game.background")), { target: { value: "#00ff00" } });
    fireEvent.change(screen.getByLabelText(tr("panels.game.description")), { target: { value: "açıklama" } });
    fireEvent.change(screen.getByLabelText(tr("panels.game.styleText")), { target: { value: "yağlı boya" } });
    expect(screen.getByText(tr("panels.game.styleFromText"))).toBeTruthy();
    fireEvent.change(screen.getByLabelText(tr("panels.game.itemSize")), { target: { value: "128" } });
    fireEvent.change(screen.getByLabelText(tr("panels.game.sheetSize")), { target: { value: "1024" } });
    fireEvent.change(screen.getByLabelText(tr("panels.game.spacing")), { target: { value: "4" } });
    fireEvent.change(screen.getByLabelText(tr("panels.game.edge")), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText(tr("studio.photo.limit")), { target: { value: "3" } });
    await submit();
    expect(posts()[0]![1].input).toMatchObject({ assetType: "tile", backgroundColor: "#00ff00", description: "açıklama", styleDescription: "yağlı boya", size: 128, atlasSize: 1024, padding: 4, extrude: 1, maxCostMicroUsd: 3_000_000, providerId: "fal:flux" });
    await act(async () => void vi.advanceTimersByTimeAsync(400));
  });

  it("servis yoksa söyler; hata yazısı yoksa genel cümle, ağ hatasında da; yeniden dener", async () => {
    estimate = {};
    replies = [() => json({}, 500), () => { throw new Error("offline"); }];
    panel({ prefill: { values: { names: ["Altın"], style: "pixel", model: "fal:flux", backups: ["x:y"] } } });
    expect(await screen.findByText(tr("studio.photo.noService"))).toBeTruthy();
    await submit();
    expect(screen.getByText(tr("panels.game.failed"))).toBeTruthy();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: tr("common.failure.retry") })));
    expect(screen.getByText(tr("panels.game.failed"))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: tr("panels.game.removeItem", { name: "Altın" }) }));
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: tr("common.failure.retry") })));
    expect(posts()).toHaveLength(2);
  });

  it("karakter kutuları yeni karakter ve tamamlama sayfasına götürür; projesiz iş gider; başka sekmenin taslağı yüklenir", async () => {
    const onClose = vi.fn();
    const half = { ...mira, id: "yarim", name: "Yarım", state: "incomplete" } as StudioCharacter;
    panel({ onClose, project: undefined, projects: [], characters: [half] });
    fireEvent.blur(items());
    add("Altın");
    fireEvent.click(screen.getByRole("group", { name: tr("panels.game.style") }).querySelector("button")!);
    advanced();
    fireEvent.click(screen.getByRole("button", { name: /Yarım/, pressed: false }));
    fireEvent.click(screen.getByRole("button", { name: tr("common.characters.complete") }));
    fireEvent.click(screen.getByRole("button", { name: new RegExp(tr("common.characters.new").replace("+", "")) }));
    expect(router.push).toHaveBeenCalledTimes(2);
    await submit();
    expect(posts()[0]![0]).toBe("/api/projects/projesiz/works");
    localStorage.setItem("ys.draft.game-asset.none", JSON.stringify({ v: 1, at: new Date().toISOString(), values: { names: ["Elmas"] }, refs: [] }));
    act(() => void window.dispatchEvent(new StorageEvent("storage", { key: "ys.draft.game-asset.none", newValue: "{}" })));
    fireEvent.click(screen.getByRole("button", { name: tr("tools.draft.reload") }));
    expect(screen.getByRole("button", { name: tr("panels.game.removeItem", { name: "Elmas" }) })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: tr("tools.panel.close") }));
    expect(onClose).toHaveBeenCalled();
  });
});
