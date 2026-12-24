// @vitest-environment happy-dom
// Stüdyo'nun az gezilen yolları: 3D paneli, ortak panel parçaları, dolgu işlevleri, akış kartı ve deneme tablosu.
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { stylePackOf } from "@ys/core/styles";
import type { AttemptRecord } from "@ys/pipeline/light";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocaleProvider } from "../../src/app/locale-provider.tsx";
import { Model3dPanel, type Model3dPanelProps } from "../../src/app/studio/model3d-panel.tsx";
import { postJson, useEstimate } from "../../src/app/studio/panel-common.tsx";
import { characterValuesOf, gameAssetValuesOf, model3dValuesOf } from "../../src/app/studio/prefill.ts";
import { StudioView } from "../../src/app/studio/studio-view.tsx";
import type { StudioViewProps } from "../../src/app/studio/types.ts";
import type { FeedData, FeedItem } from "../../src/lib/studio-feed-types.ts";
import { AttemptTable } from "../../src/ui/kit/attempts.tsx";
import { json, renderIn, tr } from "./fixtures.tsx";

const router = { push: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const ID = "00000001-0000-4000-8000-000000000000";
const IMAGE = `/api/assets/gallery/blobs/${"a".repeat(64)}.png`;

let feed: FeedData;
let replies: Record<string, () => Response | Promise<Response>>;
let api: ReturnType<typeof vi.fn>;
const posted = (suffix: string) => api.mock.calls.filter(([url, init]) => String(url).endsWith(suffix) && init?.method === "POST").map(([, init]) => JSON.parse(String(init.body)));
const item = (over: Partial<FeedItem>): FeedItem => ({ id: "w1", kind: "photo", card: "done", title: "Demlik", projectId: "p1", projectIds: ["p1"], createdAt: "2026-12-22T11:00:00.000Z", at: "2026-12-22T11:00:00.000Z", outputs: [], href: "/x", ...over });
const feedOf = (items: FeedItem[]): FeedData => ({ items, truncated: false, empty: items.length === 0, running: false });

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, "", "/");
  feed = feedOf([]);
  replies = {};
  api = vi.fn(async (url: string, init?: RequestInit) => {
    for (const [prefix, reply] of Object.entries(replies)) if (String(url).startsWith(prefix) && (init?.method === "POST" || prefix === "/api/estimate")) return reply();
    if (String(url).startsWith("/api/jobs/hub?")) return json(feed);
    if (url === "/api/estimate") return json({ totalUsd: null });
    if (String(url).startsWith("/api/model-options")) return json({ providers: [], agentOptions: [{ value: "claude-haiku-5-5", label: "Haiku", group: "Claude" }] });
    return json({ items: [] });
  });
  vi.stubGlobal("fetch", api);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  router.push.mockReset();
  router.refresh.mockReset();
});

const panel = (props: Partial<Model3dPanelProps> = {}) => renderIn(<Model3dPanel projects={[]} characters={[]} onStarted={vi.fn()} {...props} />);
const object = () => screen.getByLabelText(tr("panels.model3d.object")) as HTMLTextAreaElement;
const press = (name: string) => act(async () => { fireEvent.click(screen.getByRole("button", { name })); });

describe("3D model paneli: kalan yollar", () => {
  it("sunucu hatasında 5xx tekrar denenir, 4xx bekletilir; boş gövdede genel cümle yazılır", async () => {
    replies["/api/projects/"] = () => new Response("bozuk", { status: 500 });
    panel();
    fireEvent.change(object(), { target: { value: "Tabure" } });
    await press(tr("panels.model3d.submit"));
    expect(screen.getByText(tr("panels.model3d.failed"))).toBeTruthy();
    // Tekrar dene gövdeyi yeniden yollar; tarif silinmişse hiçbir şey gitmez.
    await press(tr("common.failure.retry"));
    expect(posted("/works")).toHaveLength(2);
    fireEvent.change(object(), { target: { value: "" } });
    await press(tr("common.failure.retry"));
    expect(posted("/works")).toHaveLength(2);
    fireEvent.change(object(), { target: { value: "Sandık" } });
    replies["/api/projects/"] = () => json({ error: "Kota doldu" }, 400);
    await press(tr("panels.model3d.submit"));
    expect(screen.getByText("Kota doldu")).toBeTruthy();
    expect(screen.queryByRole("button", { name: tr("common.failure.retry") })).toBeNull();
  });

  it("örnek resim, stil, karakter ve model seçimi iş gövdesine yazılır", async () => {
    replies["/api/projects/"] = () => json({ work: { id: "w1", projectId: "p1" } }, 201);
    panel({
      project: "p1",
      projects: [{ id: "p1", name: "Evliya", defaultStylePackId: "pixel" }],
      characters: [{ id: "mira", name: "Mira", state: "ready", usable: true, order: 0 }],
      prefill: { values: { prompt: "Tabure", refs: [{ id: ID, image: IMAGE }] } },
    });
    await waitFor(() => expect(object().value).toBe("Tabure"));
    fireEvent.click(screen.getByRole("button", { name: tr("tools.advanced") }));
    fireEvent.change(screen.getByLabelText(tr("panels.model3d.character")), { target: { value: "mira" } });
    await waitFor(() => expect(screen.getByRole("option", { name: "Haiku" })).toBeTruthy());
    fireEvent.change(screen.getByLabelText(tr("panels.model3d.designModel")), { target: { value: "claude-haiku-5-5" } });
    expect((screen.getByLabelText(tr("panels.model3d.designModel")) as HTMLSelectElement).value).toBe("claude-haiku-5-5");
    await press(tr("panels.model3d.submit"));
    expect(posted("/works")[0].input).toEqual({ prompt: "Tabure", stylePackId: "pixel", characterId: "mira", referenceItemId: ID, agentModels: { "model3d-designer": "claude-haiku-5-5" } });
    fireEvent.click(screen.getByRole("button", { name: tr("tools.ref.remove", { name: tr("tools.ref.untitled") }) }));
    fireEvent.click(screen.getByRole("button", { name: tr("tools.style.change") }));
    fireEvent.doubleClick(screen.getByRole("button", { name: stylePackOf("clay")!.name.tr }));
    await press(tr("panels.model3d.submit"));
    expect(posted("/works")[1].input).toMatchObject({ stylePackId: "clay" });
    expect(posted("/works")[1].input.referenceItemId).toBeUndefined();
  });

  it("başka sekmede değişen taslak yeniden yüklenebilir", async () => {
    panel();
    fireEvent.change(object(), { target: { value: "Tabure" } });
    localStorage.setItem("ys.draft.model3d.none", JSON.stringify({ v: 1, at: new Date().toISOString(), values: { prompt: "Sandık" }, refs: [] }));
    act(() => { window.dispatchEvent(new StorageEvent("storage", { key: "ys.draft.model3d.none", newValue: "{}" })); });
    await press(tr("tools.draft.reload"));
    expect(screen.queryByRole("button", { name: tr("tools.draft.reload") })).toBeNull();
    expect(object().value).toBe("Sandık");
  });
});

describe("ortak panel parçaları", () => {
  const wait = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 350)); });

  it("JSON olmayan cevap boş gövde sayılır", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("x", { status: 502 })));
    expect(await postJson("/u", {})).toEqual({ ok: false, status: 502, body: {} });
  });

  it("kütüphane adresi geçersiz örnek resim gövdeye girmez", async () => {
    replies["/api/projects/"] = () => json({ work: { id: "w1", projectId: "p1" } }, 201);
    panel({ prefill: { values: { prompt: "Tabure", refs: [{ id: "bozuk", image: "x" }] } } });
    await waitFor(() => expect(object().value).toBe("Tabure"));
    await press(tr("panels.model3d.submit"));
    expect(posted("/works")[0].input).toEqual({ prompt: "Tabure" });
  });

  it("tahmin reddedilir ya da ağ düşerse tutar yazılmaz; fiyat bilinmiyorsa sayı yoktur", async () => {
    replies["/api/estimate"] = () => json({}, 500);
    const hook = renderHook(({ body }) => useEstimate(body), { initialProps: { body: "a" } });
    await wait();
    expect(hook.result.current).toEqual({ cost: undefined, missing: false, failed: true, unknown: [] });
    replies["/api/estimate"] = () => Promise.reject(new Error("ağ"));
    hook.rerender({ body: "b" });
    await wait();
    expect(hook.result.current.cost).toBeUndefined();
    expect(api).toHaveBeenCalledTimes(2);
    replies["/api/estimate"] = () => json({ providerId: "s", totalUsd: null });
    hook.rerender({ body: "c" });
    await waitFor(() => expect(hook.result.current.cost).toEqual({ usd: null, priceKnown: false, unknownProviders: [] }));
  });
});

describe("dolgu işlevleri", () => {
  const refOf = (id: string) => (id === ID ? { id, image: IMAGE } : undefined);

  it("boş girdide yalnız varsayılanlar gelir", () => {
    expect(gameAssetValuesOf({})).toEqual({ names: [], perItem: "1", characterIds: [], description: "", limit: "", model: "", backups: [], styleChosen: true });
    expect(model3dValuesOf({}, refOf)).toEqual({ refs: [], characterId: "", designModel: "" });
    expect(characterValuesOf({}, { name: "Mira", description: "d" }, refOf)).toMatchObject({ distinctive: "", refs: [], style: "auto", set: "full", limit: "", model: "", gateModel: "", guessModel: "" });
  });

  it("dolu girdide her alan taşınır", () => {
    expect(gameAssetValuesOf({ names: ["A"], assetType: "ui", styleDescription: "pastel", backgroundColor: "#fff", size: 64, padding: 2, extrude: 1, atlasSize: 1024, characterId: "m", maxCostMicroUsd: 2_500_000, providerId: "s", description: "not" }))
      .toMatchObject({ assetType: "ui", styleText: "pastel", background: "#fff", size: "64", padding: "2", extrude: "1", sheetSize: "1024", characterIds: ["m"], limit: "2.5", model: "s", description: "not" });
    expect(gameAssetValuesOf({ styleLockId: "kilit", styleDescription: "x" })).toMatchObject({ style: "kilit", styleText: "" });
    expect(model3dValuesOf({ prompt: "Tabure", referenceItemId: ID, stylePackId: "pixel", characterId: "m", agentModels: { "model3d-designer": "h" } }, refOf))
      .toEqual({ prompt: "Tabure", refs: [{ id: ID, image: IMAGE }], style: "pixel", characterId: "m", designModel: "h" });
    expect(model3dValuesOf({ referenceItemId: "yok" }, refOf).refs).toEqual([]);
    expect(characterValuesOf({ agentModels: { "asset-gate": "g", "asset-guess": "t" }, budgetUsd: 3, stylePackId: "pixel" }, { name: "M", description: "d", referenceItemIds: [ID, "yok"], distinctive: ["a", "b"] }, refOf))
      .toMatchObject({ distinctive: "a, b", refs: [{ id: ID, image: IMAGE }], style: "pixel", limit: "3", gateModel: "g", guessModel: "t" });
    expect(characterValuesOf({}, { name: "M", description: "d", stylePack: "clay" }, refOf).style).toBe("clay");
    expect(gameAssetValuesOf({ names: ["A"], count: 3 }).perItem).toBe("3");
    expect(characterValuesOf({ slots: ["right"] }, { name: "M", description: "d" }, refOf)).toMatchObject({ set: "custom", slots: ["right"] });
  });
});

describe("Stüdyo görünümü: kalan yollar", () => {
  const view = (over: Partial<StudioViewProps> = {}) => <LocaleProvider locale="tr"><StudioView projects={[{ id: "p1", name: "Evliya" }]} characters={[]} feed={feed} now={Date.parse("2026-12-22T12:00:00.000Z")} {...over} /></LocaleProvider>;

  it("karakter, oyun ve 3D dolgusu uygulanır; aynı sayfaya gelen yeni dolgu panele verilir", async () => {
    const shown = render(view({ tool: "character", characterPrefill: { values: { name: "Mira" } } }));
    await waitFor(() => expect(screen.getByDisplayValue("Mira")).toBeTruthy());
    await waitFor(() => expect(window.location.search).toBe("?tool=character"));
    shown.rerender(view({ tool: "character", characterPrefill: { values: { name: "Deniz" } } }));
    await waitFor(() => expect(screen.getByDisplayValue("Deniz")).toBeTruthy());
    shown.rerender(view({ tool: "game-asset", gameAssetPrefill: { values: { names: ["Altın"] } } }));
    await waitFor(() => expect(screen.getByText(/Altın/)).toBeTruthy());
    shown.rerender(view({ tool: "model3d", model3dPrefill: { values: { prompt: "Sandık" } } }));
    await waitFor(() => expect(screen.getByDisplayValue("Sandık")).toBeTruthy());
  });

  it("panel kapatılır; çekim videosunda konuşma dökümü kapatılabilir", async () => {
    render(view({ tool: "character" }));
    await press(tr("tools.panel.close"));
    expect(screen.queryByLabelText(tr("panels.character.name"))).toBeNull();
    cleanup();
    render(view({ tool: "model3d" }));
    await press(tr("tools.panel.close"));
    expect(screen.queryByLabelText(tr("panels.model3d.object"))).toBeNull();
    cleanup();
    render(view({ tool: "video", videoPrefill: { values: { source: "footage" } } }));
    await press(tr("tools.advanced"));
    const transcribe = screen.getByRole("switch", { name: new RegExp(tr("video-panel.transcribe")) });
    const before = transcribe.getAttribute("aria-checked");
    fireEvent.click(transcribe);
    expect(transcribe.getAttribute("aria-checked")).not.toBe(before);
  });

  it("adı olmayan yeni iş aracın adıyla karta yazılır", async () => {
    replies["/api/projects/"] = () => json({ work: { id: "yeni", kind: "model3d", projectId: "p1" } }, 201);
    feed = feedOf([item({})]);
    render(view({ tool: "model3d" }));
    fireEvent.change(object(), { target: { value: "Tabure" } });
    await press(tr("panels.model3d.submit"));
    await waitFor(() => expect(screen.getAllByText(tr("common.tool.model3d")).length).toBeGreaterThan(1));
  });

  it("ana resim karttan seçilir; hata sunucunun cümlesiyle söylenir", async () => {
    feed = feedOf([
      item({ id: "k1", kind: "character", card: "waiting", gate: "main", mains: [{ id: "m1", key: "a.png" }, { id: "m2", key: "b.png" }] }),
      item({ id: "g1", kind: "game-asset", card: "waiting", gate: "review", outputs: [{ id: "cikti", media: "image", key: "c.png", title: "c" }] as FeedItem["outputs"] }),
    ]);
    replies["/api/projects/"] = () => json({ ok: true });
    render(view());
    await press(tr("studio.main.option", { n: 2 }));
    expect(posted("/works/k1")).toEqual([{ action: "select-main", itemId: "m2" }]);
    expect(screen.getByRole("link", { name: tr("studio.action.review") }).getAttribute("href")).toContain("cikti");
    replies["/api/projects/"] = () => json({ error: "Aday kalmadı" }, 409);
    await press(tr("studio.main.option", { n: 1 }));
    await waitFor(() => expect(screen.getByText(/Aday kalmadı/)).toBeTruthy());
  });
});

describe("deneme tablosu", () => {
  const attempt: AttemptRecord = { id: "a", at: "2026-12-22T10:00:00Z", stage: "generate", durationMs: 1, outcome: "failed", raw: "uzun cevap" };

  it("eski işin günlüğü yalnız hatalara süzülür; ham cevap basınca açılır", () => {
    const activity = [{ at: attempt.at, level: "info", text: { key: "log.ilk" } }, { at: attempt.at, level: "error", text: { key: "log.son" } }] as never;
    renderIn(<AttemptTable attempts={null} activity={activity} onlyErrors />);
    expect(screen.queryByText(/log\.ilk/)).toBeNull();
    expect(screen.getByText(/log\.son/)).toBeTruthy();
    cleanup();
    renderIn(<AttemptTable attempts={[attempt]} />);
    const raw = screen.getByRole("button", { name: "uzun cevap" });
    fireEvent.click(raw);
    expect(raw.getAttribute("aria-expanded")).toBe("true");
  });
});
