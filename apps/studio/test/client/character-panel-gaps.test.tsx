// @vitest-environment happy-dom
// Karakter panelinin seyrek yolları (yeni arayüz kapsam tamamlaması).
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CharacterPanel, FULL_SLOTS, characterDrawing, characterWorkInput, slotName, type CharacterPanelProps } from "../../src/app/studio/character-panel.tsx";
import type { CharacterValues } from "../../src/app/studio/types.ts";
import { STYLE_PACKS } from "@ys/core";
import { json, renderIn, tr } from "./fixtures.tsx";

const router = { push: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const base: CharacterValues = { name: "", description: "", distinctive: "", refs: [], set: "full", slots: [...FULL_SLOTS], style: "auto", photo: true, drawn: false, role: "", reference: "", lineStyle: "", limit: "", model: "", backups: [], gateModel: "", guessModel: "", planModel: "", drawModel: "" };
const PHOTO = { id: "00000000-0000-4000-8000-000000000001", image: `/api/assets/gallery/blobs/${"a".repeat(64)}.png`, title: "Foto" };
const pack = STYLE_PACKS[0]!;

let replies: Record<string, () => Response>;
let estimate: object;
let api: ReturnType<typeof vi.fn>;
const posts = () => api.mock.calls.filter(([url, init]) => init?.method === "POST" && url !== "/api/estimate").map(([url, init]) => [url, JSON.parse(String(init.body))]);

beforeEach(() => {
  localStorage.clear();
  replies = {};
  estimate = { totalUsd: 0.5, providerId: "fal:flux" };
  api = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST" && replies[url]) return replies[url]!();
    if (url === "/api/estimate") return json(estimate);
    if (url.startsWith("/api/model-options")) return json({ providers: [{ id: "fal:flux", name: "Flux" }], agentOptions: [{ value: "m-1", label: "Model 1", group: "Claude" }] });
    if (url.startsWith("/api/gallery?")) return json({ items: [] });
    return json({});
  });
  vi.stubGlobal("fetch", api);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  router.push.mockReset();
});

const panel = (props: Partial<CharacterPanelProps> = {}) => renderIn(<CharacterPanel project="p1" projects={[{ id: "p1", name: "Evliya" }]} onStarted={vi.fn()} {...props} />);
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const submit = () => act(async () => void fireEvent.click(screen.getByRole("button", { name: tr("panels.character.submit") })));
const toggle = (name: string) => fireEvent.click(screen.getByRole("switch", { name }));
const label = (...args: Parameters<typeof tr>) => tr(...args);

describe("karakter gövdesi: model seçimleri", () => {
  it("tahmin, plan ve çizim modelleri yalnız seçilince gider", () => {
    const values: CharacterValues = { ...base, name: "A", guessModel: "g", planModel: "p", drawModel: "d" };
    expect(characterWorkInput(values, "a")).toMatchObject({ agentModels: { "asset-guess": "g" } });
    expect(characterDrawing(values).agentModels).toEqual({ "asset-planner": "p", "vector-designer:character": "d", "vector-designer:redraw": "d", "asset-guess": "g" });
  });
});

describe("Karakter paneli seyrek yolları", () => {
  it("adım modelleri yan yana durur, her biri adımını ve boşken neyin kullanıldığını söyler", async () => {
    panel();
    fireEvent.click(screen.getByRole("button", { name: label("tools.advanced") }));
    const keys = ["planModel", "drawnModel", "gateModel", "guessModel"] as const;
    const hints = () => keys.map((key) => screen.queryByText(label(`panels.character.${key}Hint`, { task: label(key === "planModel" || key === "drawnModel" ? "task.drawing.name" : "task.asset-check.name") })));
    // Yalnız fotoğraf görünümü: planlayan ve çizen model bir şeyi etkilemez, gösterilmez.
    expect(hints().map(Boolean)).toEqual([false, false, true, true]);
    toggle(label("panels.character.forDrawn"));
    const selects = keys.map((key) => screen.getByLabelText(label(`panels.character.${key}`)));
    const all = [...document.querySelectorAll("select")];
    const first = all.indexOf(selects[0] as HTMLSelectElement);
    expect(all.slice(first, first + 4)).toEqual(selects);
    expect(hints().every(Boolean)).toBe(true);
  });

  it("eksik gereksinimleri sırayla söyler; engelliyken gönderim yapılmaz", async () => {
    panel();
    type(label("panels.character.name"), "Mira");
    toggle(label("panels.character.forPhoto"));
    expect(screen.getByText(label("panels.character.needUse"))).toBeTruthy();
    toggle(label("panels.character.forDrawn"));
    expect(screen.getByText(label("panels.character.needDrawnLook"))).toBeTruthy();
    type(label("panels.character.look"), "Kısa saç");
    expect(screen.getByText(label("panels.character.needStyle"))).toBeTruthy();
    await act(async () => void fireEvent.submit(screen.getByLabelText(label("panels.character.name")).closest("form") ?? document.body));
    expect(posts()).toEqual([]);
  });

  it("projenin stili gelir; örnek foto ile istek referans taşır, yedekli model tahmine yazılır", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    panel({ projects: [{ id: "p1", name: "Evliya", defaultStylePackId: pack.id }], prefill: { values: { name: "Mira", refs: [PHOTO], model: "fal:flux", backups: ["x:y"] } } as never });
    expect(await screen.findByText(label("tools.style.fromProject"))).toBeTruthy();
    expect(screen.getByText(label("panels.character.lookFromPhoto"))).toBeTruthy();
    await act(async () => void vi.advanceTimersByTimeAsync(400));
    const sent = api.mock.calls.find(([url]) => url === "/api/estimate")!;
    expect(JSON.parse(String(sent[1].body))).toMatchObject({ referenceItemIds: [PHOTO.id], fallbackProviderIds: ["x:y"] });
  });

  it("resim servisi yoksa söyler; çizim modunda not değişir", async () => {
    estimate = {};
    panel({ prefill: { values: { name: "Mira", description: "x" } } as never });
    expect(await screen.findByText(label("studio.photo.noService"))).toBeTruthy();
    toggle(label("panels.character.forPhoto"));
    expect(screen.getByText(label("panels.character.drawnNote"))).toBeTruthy();
  });

  it("görünüm seti: seç, yalnız yönler, özel seçim kutuları", () => {
    panel();
    fireEvent.click(screen.getByRole("button", { name: label("panels.character.choose") }));
    fireEvent.click(screen.getByText(label("panels.character.angles")));
    expect(screen.getByText(tr("panels.character.setAngles", { n: 4 }))).toBeTruthy();
    fireEvent.click(screen.getByText(label("panels.character.custom")));
    const group = screen.getByRole("group", { name: label("panels.character.custom") });
    const right = within(group).getByRole("checkbox", { name: tr(slotName("right")) }) as HTMLInputElement;
    expect(right.checked).toBe(true);
    fireEvent.click(right);
    expect(right.checked).toBe(false);
    expect(screen.getByText(tr("panels.character.setCustom", { n: 3 }))).toBeTruthy();
    fireEvent.click(right);
    expect(right.checked).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: label("panels.character.done") }));
    expect(screen.queryByRole("group", { name: label("panels.character.custom") })).toBeNull();
  });

  it("gerçek kişi anahtarı adı izler; gelişmiş alanlar ve modeller gövdeye yazılır", async () => {
    replies["/api/characters"] = () => json({}, 201);
    panel();
    toggle(label("panels.character.forDrawn"));
    toggle(label("panels.character.forPhoto"));
    type(label("panels.character.name"), "Ada Lovelace");
    toggle(label("panels.character.realPerson"));
    type(label("panels.character.name"), "Ada King");
    expect(screen.getByRole("switch", { name: label("panels.character.realPerson") }).getAttribute("aria-checked")).toBe("true");
    type(label("panels.character.name"), "ada");
    type(label("panels.character.name"), "Ada King");
    toggle(label("panels.character.realPerson"));
    toggle(label("panels.character.realPerson"));
    toggle(label("panels.character.realPerson"));
    fireEvent.click(screen.getByRole("button", { name: label("tools.style.change") }));
    fireEvent.doubleClick(screen.getByRole("button", { name: pack.name.tr }));
    fireEvent.click(screen.getByRole("button", { name: label("tools.advanced") }));
    type(label("panels.character.look"), "Kısa saç");
    type(label("panels.character.distinctive"), "gözlük");
    type(label("panels.character.role"), "sunucu");
    type(label("panels.character.reference"), "Ada Lovelace");
    fireEvent.change(screen.getByLabelText(label("panels.character.line")), { target: { value: "flat" } });
    await screen.findAllByRole("option", { name: "Model 1" });
    for (const key of ["panels.character.gateModel", "panels.character.guessModel", "panels.character.planModel", "panels.character.drawnModel"] as const) {
      fireEvent.change(screen.getByLabelText(label(key)), { target: { value: "m-1" } });
    }
    await submit();
    expect(posts()).toEqual([["/api/characters", expect.objectContaining({ pack: pack.id, lineStyle: "flat", role: "sunucu", reference: "Ada Lovelace", agentModels: { "asset-planner": "m-1", "vector-designer:character": "m-1", "vector-designer:redraw": "m-1", "asset-gate": "m-1", "asset-guess": "m-1" } })]]);
    expect(screen.getByRole("status", { name: "" })).toBeTruthy();
  });

  it("foto modeli ve harcama sınırı kayıt ile işe gider", async () => {
    replies["/api/characters/studio"] = () => json({ character: { id: "mira" } }, 201);
    replies["/api/projects/p1/works"] = () => json({ work: { id: "w1", projectId: "p1" } }, 201);
    panel({ prefill: { values: { name: "Mira", description: "x" } } as never });
    fireEvent.click(screen.getByRole("button", { name: label("tools.advanced") }));
    await screen.findAllByRole("option", { name: "Flux" });
    fireEvent.change(screen.getByLabelText(label("studio.photo.drawModel")), { target: { value: "fal:flux" } });
    fireEvent.change(screen.getByLabelText(label("studio.photo.limit")), { target: { value: "2" } });
    await submit();
    expect(posts().at(-1)![1]).toMatchObject({ input: { providerId: "fal:flux", budgetUsd: 2 } });
  });

  it("kayıt yanıtı karaktersizse ve hata yazısızsa genel cümle; yeniden dene gönderir", async () => {
    let status = 200;
    replies["/api/characters/studio"] = () => json({}, status);
    panel({ prefill: { values: { name: "Mira", description: "x" } } as never });
    await submit();
    expect(screen.getByText(label("panels.character.failed"))).toBeTruthy();
    status = 500;
    await submit();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: label("common.failure.retry") })));
    expect(posts()).toHaveLength(3);
  });

  it("dönüş isteği varsa çizim yollanınca istenen yere döner", async () => {
    replies["/api/characters"] = () => json({}, 201);
    panel({ prefill: { values: { name: "Mira", description: "x", drawn: true, photo: false, style: pack.id }, returnTo: { target: { kind: "tool", tool: "video" } } } as never });
    await submit();
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(router.push.mock.calls[0]![0]).toContain("tool=video");
  });

  it("ağ hatası söylenir; eksik alanla yeniden dene bir şey göndermez", async () => {
    replies["/api/characters/studio"] = () => { throw new Error("offline"); };
    panel({ prefill: { values: { name: "Mira", description: "x" } } as never });
    await submit();
    expect(screen.getByText(label("panels.character.failed"))).toBeTruthy();
    type(label("panels.character.name"), "");
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: label("common.failure.retry") })));
    expect(posts()).toHaveLength(1);
  });

  it("projesiz panelde kayıt örnek fotoyla, iş projesiz adrese gider; bozuk örnek sayılmaz", async () => {
    replies["/api/characters/studio"] = () => json({ character: { id: "mira" } }, 201);
    replies["/api/projects/projesiz/works"] = () => json({ work: { id: "w1", projectId: "projesiz" } }, 201);
    panel({ project: undefined, prefill: { values: { name: "Mira", refs: [PHOTO, { id: "bozuk" }] } } as never });
    await submit();
    expect(posts().map(([url, body]) => [url, (body as { referenceItemIds?: string[] }).referenceItemIds])).toEqual([["/api/characters/studio", [PHOTO.id]], ["/api/projects/projesiz/works", undefined]]);
  });

  it("yalnız dönüş isteğiyle açılır; örnek foto kaldırılabilir", () => {
    panel({ prefill: { returnTo: { target: { kind: "tool", tool: "video" } } } as never });
    expect((screen.getByLabelText(label("panels.character.name")) as HTMLInputElement).value).toBe("");
    cleanup();
    localStorage.clear();
    panel({ prefill: { values: { refs: [PHOTO] } } as never });
    fireEvent.click(screen.getByRole("button", { name: tr("tools.ref.remove", { name: PHOTO.title }) }));
    expect(screen.queryByText(label("panels.character.lookFromPhoto"))).toBeNull();
  });

  it("başka sekmede değişen taslak yeniden yüklenebilir; kapat çağrılır", async () => {
    const onClose = vi.fn();
    panel({ onClose });
    type(label("panels.character.name"), "Mira");
    localStorage.setItem("ys.draft.character.p1", JSON.stringify({ v: 1, at: new Date().toISOString(), values: { name: "Deniz" }, refs: [] }));
    act(() => void window.dispatchEvent(new StorageEvent("storage", { key: "ys.draft.character.p1", newValue: "{}" })));
    fireEvent.click(screen.getByRole("button", { name: label("tools.draft.reload") }));
    expect((screen.getByLabelText(label("panels.character.name")) as HTMLInputElement).value).toBe("Deniz");
    fireEvent.click(screen.getByRole("button", { name: label("tools.panel.close") }));
    expect(onClose).toHaveBeenCalled();
  });
});
