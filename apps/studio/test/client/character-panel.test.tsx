// @vitest-environment happy-dom
// Stüdyo'nun karakter paneli (F13): gövdeler eski formun gövdeleriyle aynı alanları taşır (§5.3, §6.7).
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CharacterPanel, FULL_SLOTS, characterDrawing, characterRecord, characterSlots, characterWorkInput, slotName, type CharacterPanelProps } from "../../src/app/studio/character-panel.tsx";
import type { CharacterValues } from "../../src/app/studio/types.ts";
import { json, renderIn, tr } from "./fixtures.tsx";

const router = { push: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const base: CharacterValues = { name: "", description: "", distinctive: "", refs: [], set: "full", slots: [...FULL_SLOTS], style: "auto", photo: true, drawn: false, role: "", reference: "", lineStyle: "", limit: "", model: "", backups: [], gateModel: "", guessModel: "", planModel: "", drawModel: "" };

let replies: Record<string, () => Response>;
let api: ReturnType<typeof vi.fn>;
const posts = () => api.mock.calls.filter(([url, init]) => init?.method === "POST" && url !== "/api/estimate").map(([url, init]) => [url, JSON.parse(String(init.body))]);

beforeEach(() => {
  localStorage.clear();
  replies = {};
  api = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST" && replies[url]) return replies[url]!();
    if (url === "/api/estimate") return json({ totalUsd: 0.5, providerId: "fal:flux" });
    if (url.startsWith("/api/model-options")) return json({ providers: [], agentOptions: [] });
    if (url.startsWith("/api/gallery?")) return json({ items: [] });
    return json({});
  });
  vi.stubGlobal("fetch", api);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  router.push.mockReset();
});

const panel = (props: Partial<CharacterPanelProps> = {}) => renderIn(<CharacterPanel project="p1" projects={[{ id: "p1", name: "Evliya" }]} onStarted={vi.fn()} {...props} />);
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const submit = () => act(async () => { fireEvent.click(screen.getByRole("button", { name: "Karakteri oluştur" })); });

describe("karakter gövdeleri", () => {
  it("görünüm seti: tam set, yalnız yönler ya da seçilenler sırayla", () => {
    expect(characterSlots({ set: "full", slots: [] })).toEqual(FULL_SLOTS);
    expect(characterSlots({ set: "angles", slots: [] })).toEqual(["right", "left", "back"]);
    expect(characterSlots({ set: "custom", slots: ["pose-1", "right", "yok"] })).toEqual(["right", "pose-1"]);
    expect(["right", "expression-1", "pose-1"].map(slotName).every((key) => key.startsWith("panels.character.slot."))).toBe(true);
  });

  it("kayıt, iş ve çizim yalnız dolu alanları taşır", () => {
    const values: CharacterValues = { ...base, name: " Mira ", description: " Kısa saç ", distinctive: "gözlük, atkı,", style: "flat-explainer", limit: "2", model: "fal:flux", backups: ["openai:img"], gateModel: "claude-haiku-5-5", role: " sunucu ", reference: " Mira ", lineStyle: "flat", set: "angles" };
    expect(characterRecord(values)).toEqual({ name: "Mira", description: "Kısa saç", distinctive: ["gözlük", "atkı"], stylePack: "flat-explainer" });
    expect(characterWorkInput(values, "mira")).toEqual({ characterId: "mira", slots: ["right", "left", "back"], stylePackId: "flat-explainer", budgetUsd: 2, providerId: "fal:flux", fallbackProviderIds: ["openai:img"], agentModels: { "asset-gate": "claude-haiku-5-5" } });
    expect(characterWorkInput(base, "mira")).toEqual({ characterId: "mira", slots: FULL_SLOTS });
    expect(characterWorkInput({ ...base, style: "custom", customStyleId: "a".repeat(32) }, "mira")).toMatchObject({ customStyleId: "a".repeat(32) });
    expect(characterDrawing(values, "mira")).toEqual({ name: "Mira", description: "Kısa saç. gözlük. atkı", role: "sunucu", pack: "flat-explainer", lineStyle: "flat", reference: "Mira", characterId: "mira", agentModels: { "asset-gate": "claude-haiku-5-5" } });
    expect(characterDrawing(base)).toEqual({ name: "", description: "", role: "", pack: undefined, reference: "" });
  });
});

describe("Karakter paneli", () => {
  it("stil penceresi uymayanları sona ayırır; çizgi çizim istenince gerçekçi paket de sona geçer", async () => {
    const open = async () => act(async () => { fireEvent.click(screen.getByRole("button", { name: tr("tools.style.change") })); });
    const headings = () => [...document.querySelectorAll("[data-part=stil-grubu]")].map((heading) => heading.textContent);
    panel();
    await open();
    expect(headings().at(-1)).toBe(tr("tools.style.others"));
    expect(headings()).toContain(tr("tools.style.group.realistic"));
    cleanup();
    panel({ prefill: { values: { name: "Mira", drawn: true } } });
    await open();
    expect(headings().at(-1)).toBe(tr("tools.style.others"));
    expect(headings()).not.toContain(tr("tools.style.group.realistic"));
  });

  it("eksik alanı söyler; kayıt ve iş sırayla açılır, sayfa değişmez", async () => {
    const onStarted = vi.fn();
    replies["/api/characters/studio"] = () => json({ character: { id: "mira" } }, 201);
    replies["/api/projects/p1/works"] = () => json({ work: { id: "w1", projectId: "p1" } }, 201);
    panel({ onStarted });
    expect(screen.getByText("Karakterin adını yaz")).toBeTruthy();
    type("Adı", "Mira");
    expect(screen.getByText("Nasıl biri olduğunu yaz ya da fotoğraf ekle")).toBeTruthy();
    type("Nasıl biri?", "Kısa saç");
    await submit();
    expect(posts()).toEqual([
      ["/api/characters/studio", { name: "Mira", description: "Kısa saç", distinctive: [] }],
      ["/api/projects/p1/works", { kind: "character", input: { characterId: "mira", slots: FULL_SLOTS }, request: expect.any(String) }],
    ]);
    expect(onStarted).toHaveBeenCalledWith({ id: "w1", projectId: "p1", title: "Mira" });
    expect(router.push).not.toHaveBeenCalled();
  });

  it("yarıda kalan gönderim tekrarında ikinci kayıt açılmaz", async () => {
    replies["/api/characters/studio"] = () => json({ character: { id: "mira" } }, 201);
    let first = true;
    replies["/api/projects/p1/works"] = () => {
      if (first) { first = false; return json({ error: "Olmadı" }, 500); }
      return json({ work: { id: "w1", projectId: "p1" } }, 201);
    };
    panel();
    type("Adı", "Mira");
    type("Nasıl biri?", "Kısa saç");
    await submit();
    expect(screen.getByText("Olmadı")).toBeTruthy();
    await submit();
    expect(posts().filter(([url]) => url === "/api/characters/studio")).toHaveLength(1);
    const sent = posts().filter(([url]) => url === "/api/projects/p1/works");
    expect(sent).toHaveLength(2);
    // Yanıtı alınamayan iş isteği aynı kimlikle yinelenir.
    expect(sent[0]![1].request).toEqual(expect.any(String));
    expect(sent[1]![1].request).toBe(sent[0]![1].request);
  });

  it("çizim olmazsa başka alan değişse de ikinci kayıt ve iş açılmaz", async () => {
    replies["/api/characters/studio"] = () => json({ character: { id: "mira" } }, 201);
    replies["/api/projects/p1/works"] = () => json({ work: { id: "w1", projectId: "p1" } }, 201);
    replies["/api/characters"] = () => json({ error: "Meşgul" }, 409);
    panel({ prefill: { values: { name: "Mira", description: "Kısa saç", style: "flat-explainer", drawn: true } } });
    await waitFor(() => expect((screen.getByLabelText("Adı") as HTMLInputElement).value).toBe("Mira"));
    await submit();
    type("Rolü", "sunucu");
    await submit();
    expect(posts().map(([url]) => url)).toEqual(["/api/characters/studio", "/api/projects/p1/works", "/api/characters", "/api/characters"]);
  });

  it("fotoğraf görünümünün tutarı alınamazsa bunu söyler", async () => {
    api.mockImplementation(async () => json({}, 500));
    panel({ prefill: { values: { name: "Mira", description: "Kısa saç", style: "flat-explainer", photo: true, drawn: false } } });
    await waitFor(() => expect(screen.getByText("Tutar hesaplanamadı.")).toBeTruthy());
  });

  it("ad gerçek kişiye benziyorsa sorar; evet denirse aranacak ad olur", async () => {
    replies["/api/characters"] = () => json({ job: {} }, 202);
    panel({ prefill: { values: { name: "Mira", description: "Kısa saç", style: "flat-explainer", photo: false, drawn: true } } });
    await waitFor(() => expect((screen.getByLabelText("Adı") as HTMLInputElement).value).toBe("Mira"));
    expect(screen.queryByRole("switch", { name: "Gerçek bir kişi mi?" })).toBeNull();
    type("Adı", "Neil Armstrong");
    fireEvent.click(screen.getByRole("switch", { name: "Gerçek bir kişi mi?" }));
    type("Adı", "Buzz Aldrin");
    await submit();
    expect(posts()[0]![1]).toMatchObject({ name: "Buzz Aldrin", reference: "Buzz Aldrin" });
  });

  it("önceki işin kaydı alanlar değişmediyse yeniden kullanılır ve dönüş isteğine götürür", async () => {
    replies["/api/projects/p1/works"] = () => json({ work: { id: "w2", projectId: "p1" } }, 201);
    panel({ prefill: { characterId: "mira", values: { name: "Mira", description: "Kısa saç", distinctive: "", refs: [], style: "auto" }, returnTo: { target: { kind: "tool", tool: "photo" }, project: "p1" } } });
    await waitFor(() => expect((screen.getByLabelText("Adı") as HTMLInputElement).value).toBe("Mira"));
    await submit();
    expect(posts().map(([url]) => url)).toEqual(["/api/projects/p1/works"]);
    expect(router.push).toHaveBeenCalledWith("/?tool=photo&project=p1&characterId=mira");
  });

  it("yalnız çizgi video: tek çizim isteği gider, kayıt ve iş açılmaz", async () => {
    replies["/api/characters"] = () => json({ job: {} }, 202);
    panel({ prefill: { values: { name: "Mira", description: "Kısa saç", style: "flat-explainer", photo: false, drawn: true } } });
    await waitFor(() => expect(screen.getByText("Çizim arka planda yapılır")).toBeTruthy());
    await submit();
    expect(posts()).toEqual([["/api/characters", { name: "Mira", description: "Kısa saç", role: "", pack: "flat-explainer", reference: "" }]]);
    expect(screen.getByRole("status").textContent).toContain("Mira çiziliyor");
  });

  it("çizgi videoda örnek fotoğraflar galeri kimliğiyle çizime gider ve esin olduğu söylenir", async () => {
    replies["/api/characters"] = () => json({ job: {} }, 202);
    const refs = [{ id: "00000000-0000-4000-8000-000000000001", image: `/api/assets/gallery/blobs/${"a".repeat(64)}.png`, title: "Çizim" }];
    panel({ prefill: { values: { name: "Mira", description: "Kısa saç", style: "flat-explainer", photo: false, drawn: true, refs } } as never });
    await waitFor(() => expect(screen.getByText(tr("drawing.examples"))).toBeTruthy());
    await submit();
    expect(posts()[0]![1]).toMatchObject({ exampleItemIds: [refs[0]!.id] });
  });
});
