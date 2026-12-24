// @vitest-environment happy-dom
// Çizim karakteri: fotoğraf görünümü yalnız ayrı, tutarlı bir onayla başlar; karakterin resmi çizimidir.
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BuildView } from "../../src/app/characters/[id]/build/build-view.tsx";
import { LooksView } from "../../src/app/characters/[id]/looks-view.tsx";
import type { BuildWork, CharacterBuild, LookBox, LookGroup } from "../../src/lib/character-build-types.ts";
import { FIXED_GROUPS } from "../../src/lib/character-steps.ts";
import { en, json, renderIn, tr } from "./fixtures.tsx";

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); });
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  router.refresh.mockClear();
});

const box = (slotId: string, group: LookGroup, over: Partial<LookBox> = {}): LookBox => ({ slotId, group, reasons: [], accepted: false, requested: false, ...over });
const fixed = (drawn: string[] = []): LookBox[] =>
  FIXED_GROUPS.flatMap(({ group, slots }) => slots.map((slot) => box(slot, group, drawn.includes(slot) ? { itemId: `i-${slot}`, image: `img/${slot}.png` } : {})));
const front = { itemId: "i-front", image: "img/front.png" };
const DRAWING = "library/vector/character/c.svg";
/** Bankaya kabul edilmiş çizim, henüz fotoğraf görünümü yok. */
const drawn = (over: Partial<CharacterBuild> = {}): CharacterBuild => ({
  id: "evliya", name: "Evliya", description: "Sarıklı gezgin", distinctive: [], stylePack: "ottoman-miniature", lineStyle: "outline",
  boxes: fixed(), candidates: [], hasCard: false, usable: false, approved: false, image: DRAWING, drawn: true, vector: "ready",
  series: [], seriesChoices: [], references: [], referenceChoices: [], drawnOnly: true, photoConfirm: true, ...over,
});
/** Fotoğraf görünümü de olan çizim karakteri. */
const withLook = (over: Partial<CharacterBuild> = {}): CharacterBuild => drawn({ boxes: fixed(["front", "right"]), candidates: [front], front, hasCard: true, usable: true, photoConfirm: false, ...over });
const work = (over: Partial<BuildWork> = {}): BuildWork => ({ id: "w1", projectId: "p1", state: "waiting", drawingMain: false, ...over });

interface Call { url: string; method: string; body?: Record<string, unknown> }
const PRICE = { providerId: "fal:x", totalUsd: 0.4, priceKnown: true, unknownProviders: [] as string[], billing: "paid" };
function server(estimate: object = PRICE, answer: (call: Call) => Response | undefined = () => undefined): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const call = { url, method: init?.method ?? "GET", ...(init?.body ? { body: JSON.parse(init.body as string) as Record<string, unknown> } : {}) };
    calls.push(call);
    if (url === "/api/estimate") return json(estimate);
    return answer(call) ?? json({ ok: true, work: { id: "w-new", projectId: "projesiz" } });
  }));
  return calls;
}
const posts = (calls: Call[]) => calls.filter((call) => call.url !== "/api/estimate");
const estimates = (calls: Call[]) => calls.filter((call) => call.url === "/api/estimate").map((call) => call.body);
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(1000); });
const click = async (name: string, scope: ReturnType<typeof within> | typeof screen = screen) => {
  await act(async () => { fireEvent.click(scope.getByRole("button", { name })); });
};
const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
const href = (name: string) => screen.getByRole("link", { name }).getAttribute("href")!;
const part = (name: string) => document.querySelector(`[data-part="${name}"]`) as HTMLElement | null;

describe("onay paneli", () => {
  it("onaylanmadan hiçbir şey çizdirmez; servisi, sayıyı ve tutarı söyler; çizim stiliyle açar", async () => {
    const calls = server();
    renderIn(<BuildView build={drawn()} step="main" />);
    const confirm = tr("character-build.photo.confirm2");
    // Tutar gelmeden onaylanamaz.
    expect(button(confirm).disabled).toBe(true);
    await settle();
    const panel = part("foto-onayi")!.textContent!;
    expect(panel).toContain(tr("character-build.photo.sub", { name: "Evliya" }));
    expect(panel).toContain("fal:x");
    expect(panel).toContain(tr("character-build.photo.countCandidates"));
    expect(panel).toContain("0,40");
    expect(posts(calls)).toEqual([]);
    expect(estimates(calls)).toEqual([{ kind: "character", slots: [], drawingRef: true, referenceItemIds: [], agentModels: {} }]);
    expect((screen.getByRole("radio", { name: tr("character-build.photo.drawing") }) as HTMLInputElement).checked).toBe(true);
    expect(href(tr("character-build.edit.cancel"))).toBe("/characters/evliya");
    await click(confirm);
    expect(posts(calls)).toEqual([{ url: "/api/projects/projesiz/works", method: "POST", body: { kind: "character", input: { characterId: "evliya", slots: [], photoLook: "drawing" } } }]);
  });

  it("gerçekçi seçim görünür bir tercihtir; dönüş projesinde açılır", async () => {
    const calls = server();
    renderIn(<BuildView build={drawn({ references: ["r1"] })} step="views" ret={{ target: { kind: "tool", tool: "video" }, project: "p9" }} />);
    await settle();
    fireEvent.click(screen.getByRole("radio", { name: tr("character-build.photo.realistic") }));
    await click(tr("character-build.photo.confirm2"));
    expect(posts(calls)[0]).toMatchObject({ url: "/api/projects/p9/works", body: { input: { photoLook: "realistic" } } });
  });

  it("onaysız eski işte seçim işe yazılır ve resim çizdirilmez; ana resim varsa görünüm başına tutar yazar", async () => {
    const calls = server();
    renderIn(<BuildView build={drawn({ boxes: fixed(["front"]), front, candidates: [front], hasCard: true, usable: true, work: work({ gate: "views" }) })} step="views" />);
    await settle();
    expect(part("foto-onayi")!.textContent).toContain(tr("character-build.photo.countViews"));
    expect(part("foto-onayi")!.textContent).toContain(tr("character-build.photo.perView", { price: tr("common.cost.about", { amount: "$0,40" }) }).slice(0, 10));
    expect(estimates(calls)).toEqual([{ kind: "character", slots: ["right"], mainItemId: "i-front", referenceItemIds: [], agentModels: {} }]);
    await click(tr("character-build.photo.confirm"));
    expect(posts(calls)).toEqual([{ url: "/api/projects/p1/works/w1", method: "POST", body: { action: "confirm-photo-look", look: "drawing" } }]);
  });

  it("işi olmayan eski kartta onay ana resimle boş iş açar", async () => {
    const calls = server();
    renderIn(<BuildView build={drawn({ front, candidates: [front], hasCard: true, usable: true })} step="main" />);
    await settle();
    await click(tr("character-build.photo.confirm"));
    expect(posts(calls)[0]!.body).toEqual({ kind: "character", input: { characterId: "evliya", slots: [], photoLook: "drawing", mainItemId: "i-front" } });
  });

  it("süren, hata veren ya da harcama soran eski işin durumu panelde de görünür", async () => {
    server();
    renderIn(<BuildView build={drawn({ work: work({ state: "error", error: "Servis yok" }) })} step="main" />);
    expect(part("foto-onayi")!.textContent).toContain("Servis yok");
    cleanup();
    renderIn(<BuildView build={drawn({ work: work({ state: "running" }) })} step="main" />);
    await settle();
    expect(button(tr("character-build.photo.confirm2")).disabled).toBe(true);
  });

  it.each([
    [{ providerId: "omniroute:x", totalUsd: null, priceKnown: false, unknownProviders: ["omniroute:x"], billing: "unknown" }, () => tr("character-build.photo.unknownPrice", { detail: tr("common.cost.unknown", { service: "omniroute:x" }) })],
    [{ providerId: "omniroute:x", totalUsd: 0, priceKnown: true, unknownProviders: [], billing: "free" }, () => tr("character-build.photo.zeroPrice")],
    [{ providerId: "codex:x", totalUsd: 0, priceKnown: true, unknownProviders: [], billing: "subscription" }, () => tr("common.cost.subscription")],
    [{ providerId: "comfy:x", totalUsd: 0, priceKnown: true, unknownProviders: [], billing: "free", local: true }, () => tr("common.cost.local")],
  ])("bilinmeyen ya da sıfır tutara ücretsiz demez (%#)", async (estimate, expected) => {
    server(estimate);
    renderIn(<BuildView build={drawn()} step="main" />);
    await settle();
    const text = part("foto-onayi")!.textContent!;
    expect(text.toLocaleLowerCase("tr")).toContain(expected().toLocaleLowerCase("tr"));
    expect(text).not.toContain(tr("common.cost.none"));
  });

  it("tutar alınamazsa bunu söyler", async () => {
    server();
    vi.stubGlobal("fetch", vi.fn(async () => json({}, 500)));
    renderIn(<BuildView build={drawn()} step="main" />);
    await settle();
    expect(part("foto-onayi")!.textContent).toContain(tr("common.cost.failed"));
    expect(button(tr("character-build.photo.confirm2")).disabled).toBe(true);
  });

  it("bağlı resim servisi yoksa onaylanamaz ve bağlantılara gönderir", async () => {
    server({ providerId: null, totalUsd: null, priceKnown: true, unknownProviders: [] });
    renderIn(<BuildView build={drawn()} step="main" />);
    await settle();
    expect(part("foto-onayi")!.textContent).toContain(tr("character-build.photo.noService"));
    expect(href(tr("character-build.photo.connections"))).toBe("/settings/connections");
    expect(button(tr("character-build.photo.confirm2")).disabled).toBe(true);
  });

  it("yarıda kalmış eski iş panelden sürdürülür", async () => {
    const calls = server();
    renderIn(<BuildView build={drawn({ work: work({ state: "stopped" }) })} step="main" />);
    await settle();
    await click(tr("character-build.page.resume"));
    expect(posts(calls)).toEqual([{ url: "/api/projects/p1/works", method: "POST", body: { workId: "w1" } }]);
  });

  it("onay reddedilirse neden yazar; İngilizcede de okunur", async () => {
    server(PRICE, () => json({ error: "Servis yok" }, 409));
    renderIn(<BuildView build={drawn()} step="main" />, "en");
    await settle();
    await click(en("character-build.photo.confirm2"));
    expect(screen.getByRole("alert").textContent).toBe(en("character-build.page.actionFailed", { reason: "Servis yok" }));
  });
});

describe("çizim karakterinin sayfası", () => {
  it("görünüm yokken çizimle video ana eylemdir; ana resim istemez; fotoğraf görünümü ayrı ve ikincildir", () => {
    const calls = server();
    renderIn(<LooksView build={drawn()} />);
    expect(screen.queryByText(tr("character-build.page.chooseMain"))).toBeNull();
    expect(screen.queryByRole("link", { name: tr("character-build.step.main") })).toBeNull();
    expect(part("cizim-paneli")!.textContent).toContain(tr("character-build.drawn.title"));
    expect(href(tr("character-build.use.video"))).toBe("/?tool=video&characterId=evliya");
    expect(href(tr("character-build.drawn.make"))).toBe("/characters/evliya/build?step=main");
    const change = new URL(href(tr("character-build.drawn.change")), "http://x").searchParams;
    expect(Object.fromEntries(change)).toEqual({ tool: "character", kind: "video", name: "Evliya", description: "Sarıklı gezgin", pack: "ottoman-miniature", lineStyle: "outline" });
    expect(screen.queryByRole("button", { name: tr("character-build.drawn.remove") })).toBeNull();
    expect(part("karakter-ozeti")!.textContent).toContain(tr("character-build.card.noPhoto"));
    expect(screen.getByRole("img", { name: "Evliya" }).getAttribute("src")).toBe(`/api/assets/${DRAWING}`);
    expect(calls).toEqual([]);
  });

  it("onaylı fotoğraf görünümü ayrı başlıkta durur; kapak çizim kalır; kaldırma sorar", async () => {
    const calls = server();
    renderIn(<LooksView build={withLook({ work: work({ state: "done" }) })} />);
    expect(screen.getByRole("heading", { name: tr("character-build.drawn.look") })).toBeTruthy();
    expect(screen.getByRole("img", { name: "Evliya" }).getAttribute("src")).toBe(`/api/assets/${DRAWING}`);
    expect(screen.getAllByRole("link", { name: tr("character-build.use.video") })).toHaveLength(1);
    expect(screen.queryByRole("link", { name: tr("character-build.drawn.make") })).toBeNull();
    await click(tr("character-build.drawn.remove"));
    const dialog = within(part("gorunum-kaldirma")!);
    expect(part("gorunum-kaldirma")!.textContent).toContain(tr("character-build.drawn.removeText"));
    await click(tr("character-build.edit.cancel"), dialog);
    expect(part("gorunum-kaldirma")).toBeNull();
    expect(calls).toEqual([]);
    await click(tr("character-build.drawn.remove"));
    await click(tr("character-build.drawn.removeConfirm"), within(part("gorunum-kaldirma")!));
    expect(calls).toEqual([{ url: "/api/characters/studio/evliya/identity-card", method: "DELETE" }]);
    expect(router.refresh).toHaveBeenCalled();
    expect(part("gorunum-kaldirma")).toBeNull();
  });

  it("kaldırma reddedilirse neden pencerede kalır; çizim sürerken kaldırılamaz", async () => {
    server(PRICE, () => json({ error: "İş sürüyor" }, 409));
    renderIn(<LooksView build={withLook()} />);
    await click(tr("character-build.drawn.remove"));
    await click(tr("character-build.drawn.removeConfirm"), within(part("gorunum-kaldirma")!));
    expect(part("gorunum-kaldirma")!.textContent).toContain("İş sürüyor");
    cleanup();
    // JSON olmayan hata gövdesinde durum kodu yazar.
    server(PRICE, () => new Response("bozuk", { status: 502 }));
    renderIn(<LooksView build={withLook()} />);
    await click(tr("character-build.drawn.remove"));
    await click(tr("character-build.drawn.removeConfirm"), within(part("gorunum-kaldirma")!));
    expect(part("gorunum-kaldirma")!.textContent).toContain("502");
    cleanup();
    // Gövdede neden yazmıyorsa da durum kodu yazar.
    server(PRICE, () => json({}, 503));
    renderIn(<LooksView build={withLook()} />);
    await click(tr("character-build.drawn.remove"));
    await click(tr("character-build.drawn.removeConfirm"), within(part("gorunum-kaldirma")!));
    expect(part("gorunum-kaldirma")!.textContent).toContain("503");
    cleanup();
    renderIn(<LooksView build={withLook({ work: work({ state: "running" }) })} />);
    expect(button(tr("character-build.drawn.remove")).disabled).toBe(true);
  });

  it("onaysız eski görünümde ücretli düğmeler yoktur, onay bağlantısı vardır", () => {
    server();
    renderIn(<LooksView build={withLook({ photoConfirm: true, work: work({ gate: "views" }) })} />);
    expect(screen.queryByRole("button", { name: tr("character-build.box.redraw", { name: tr("panels.character.slot.right") }) })).toBeNull();
    expect(screen.queryByRole("button", { name: tr("character-build.add.button") })).toBeNull();
    expect(part("gorunumler")!.textContent).toContain(tr("character-build.drawn.confirmFirst"));
    expect(href(tr("character-build.drawn.confirmLink"))).toBe("/characters/evliya/build?step=main");
    // Onay (ücretsiz) durur.
    expect(button(tr("character-build.page.approve"))).toBeTruthy();
  });

  it("onaysız eski kartta işaretli görünümler tek düğmeyle de yeniden çizdirilemez", () => {
    server();
    const boxes = fixed(["front", "right"]).map((b) => (b.slotId === "right" ? { ...b, reasons: ["kesik"] } : b));
    renderIn(<LooksView build={withLook({ photoConfirm: true, boxes })} />);
    expect(screen.queryByRole("button", { name: tr("character-build.page.redrawFlagged", { n: 1 }) })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: tr("character-build.box.open", { name: tr("panels.character.slot.right") }) }));
    expect(screen.queryByRole("button", { name: tr("character-build.redraw.action") })).toBeNull();
  });

  it("ana resmi seçilmemiş görünümde yarım olduğunu söyler, çizimi ana eylem bırakır", () => {
    server();
    renderIn(<LooksView build={drawn({ photoConfirm: false, hasCard: true, work: work({ gate: "main" }) })} />);
    expect(screen.queryByText(tr("character-build.page.chooseMain"))).toBeNull();
    expect(part("gorunumler")!.textContent).toContain(tr("character-build.drawn.unfinished"));
    expect(href(tr("character-build.step.main"))).toBe("/characters/evliya/build?step=main");
    expect(button(tr("character-build.drawn.remove"))).toBeTruthy();
  });

  it("karma karakterin sayfası değişmez", () => {
    server();
    renderIn(<LooksView build={withLook({ drawnOnly: false, image: front.image, drawn: false })} />);
    expect(part("cizim-paneli")).toBeNull();
    expect(screen.queryByRole("button", { name: tr("character-build.drawn.remove") })).toBeNull();
    expect(screen.getByRole("button", { name: tr("character-build.add.button") })).toBeTruthy();
  });
});
