// @vitest-environment happy-dom
// Karakter kurma (06) ve görünüm onayı (07) ekranları (F15).
import { costQuestion } from "@ys/core/cost";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BuildView } from "../../src/app/characters/[id]/build/build-view.tsx";
import { CharacterExtras } from "../../src/app/characters/[id]/character-extras.tsx";
import { LookIcon } from "../../src/app/characters/[id]/look-icons.tsx";
import { LooksView } from "../../src/app/characters/[id]/looks-view.tsx";
import { STYLE_PACKS, stylePackOf } from "@ys/core/styles";
import { PhotoPanel } from "../../src/app/studio/photo-panel.tsx";
import type { StudioCharacter } from "../../src/app/studio/types.ts";
import type { BuildWork, CharacterBuild, LookBox, LookGroup } from "../../src/lib/character-build-types.ts";
import { boxName, buildStep, buildStops, FIXED_GROUPS, keepReturn, parseBuildStep, returnKind, slotName } from "../../src/lib/character-steps.ts";
import { readReturn, type ReturnRequest } from "../../src/lib/return-to.ts";
import { en, json, renderIn, tr } from "./fixtures.tsx";

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

beforeEach(() => { localStorage.clear(); });
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  router.refresh.mockClear();
  router.push.mockClear();
  router.replace.mockClear();
});

const box = (slotId: string, group: LookGroup, over: Partial<LookBox> = {}): LookBox => ({ slotId, group, reasons: [], accepted: false, requested: false, ...over });
const pictured = (slotId: string): Partial<LookBox> => ({ itemId: `i-${slotId}`, image: `img/${slotId}.png` });
/** On iki sabit kutu; `drawn` içindekilerin resmi vardır. */
const fixed = (drawn: string[] = ["front"], over: Record<string, Partial<LookBox>> = {}): LookBox[] =>
  FIXED_GROUPS.flatMap(({ group, slots }) => slots.map((slot) => box(slot, group, { ...(drawn.includes(slot) ? pictured(slot) : {}), ...over[slot] })));
const ALL = FIXED_GROUPS.flatMap((group) => group.slots);

const front = { itemId: "i-front", image: "img/front.png" };
const build = (over: Partial<CharacterBuild> = {}): CharacterBuild => ({
  id: "mira", name: "Mira", description: "Kırmızı paltolu", distinctive: [], boxes: fixed(), candidates: [front, { itemId: "c2", image: "img/c2.png" }], front,
  hasCard: true, usable: true, approved: false, image: "img/front.png", drawn: false, vector: "none", series: [], seriesChoices: [], references: [], referenceChoices: [], drawnOnly: false, photoConfirm: false, ...over,
});
/** Ana resmi olmayan yeni karakter. */
const fresh = (over: Partial<CharacterBuild> = {}): CharacterBuild => build({ boxes: fixed([]), candidates: [], front: undefined, image: undefined, hasCard: false, usable: false, ...over });
const work = (over: Partial<BuildWork> = {}): BuildWork => ({ id: "w1", projectId: "p1", state: "waiting", drawingMain: false, ...over });
const cost = { usd: 0.4, ceilingUsd: 0.5, spentUsd: 0, providerId: "fal:x", unknownProviders: [] as string[], at: "2026-12-23T00:00:00.000Z" };

const toVideo: ReturnRequest = { target: { kind: "tool", tool: "video" }, project: "p9" };
const WORKS = "/api/projects/p1/works";
const ACTION = "/api/projects/p1/works/w1";

interface Call { url: string; method: string; body?: Record<string, unknown> }
/** Sahte sunucu: çağrıları toplar; `answer` yoksa her şey başarılıdır. */
function server(answer: (call: Call) => Response | Promise<Response> | undefined = () => undefined): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const call = { url, method: init?.method ?? "GET", ...(init?.body ? { body: JSON.parse(init.body as string) as Record<string, unknown> } : {}) };
    calls.push(call);
    const custom = await answer(call);
    if (custom) return custom;
    if (url === "/api/estimate") return json({ providerId: "fal:x", totalUsd: 0.4, priceKnown: true, unknownProviders: [] });
    if (call.body?.action === "add-slot") return json({ slotId: `custom-${calls.filter((c) => c.body?.action === "add-slot").length}` });
    if (call.body?.kind === "character") return json({ work: { id: "w-new", projectId: "p9" } });
    return json({ ok: true });
  }));
  return calls;
}
const posts = (calls: Call[]) => calls.filter((call) => call.url !== "/api/estimate");

const click = async (name: string | RegExp, scope: ReturnType<typeof within> | typeof screen = screen) => {
  await act(async () => { fireEvent.click(scope.getByRole("button", { name })); });
};
const button = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;
const link = (name: string | RegExp) => screen.getByRole("link", { name }).getAttribute("href");
const part = (name: string) => document.querySelector(`[data-part="${name}"]`) as HTMLElement;
const boxButton = (slot: string) => button(new RegExp(`^${tr(slotName(slot))}`));
const count = (n: number) => screen.queryByText(tr("character-build.bar.selected", { n }));
const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

describe("adım mantığı", () => {
  it("adres parametresinden yalnız bilinen adımlar okunur", () => {
    expect(["describe", "main", "views", "approve", undefined].map((value) => parseBuildStep(value))).toEqual(["describe", "main", "views", undefined, undefined]);
  });

  it("iş durumuna göre açılacak adım", () => {
    const at = (over: Partial<CharacterBuild>, asked?: "describe" | "main" | "views") => buildStep(build(over), asked);
    expect(at({}, "describe")).toBe("describe");
    expect(at({}, "main")).toBe("main");
    expect(at({ usable: false })).toBe("main");
    expect(at({ work: work({ drawingMain: true }) })).toBe("main");
    expect(at({ work: work({ gate: "main" }) }, "views")).toBe("main");
    expect(at({ work: work({ gate: "review" }) }, "views")).toBe("views");
    expect(at({ work: work({ gate: "views" }) })).toBe("views");
    expect(at({ work: work({ state: "running" }) })).toBe("review");
    expect(at({ work: work({ gate: "review" }) })).toBe("review");
    expect(at({ work: work({ gate: "cost" }) })).toBe("review");
    expect(at({ work: work({ state: "stopped" }) })).toBe("views");
    expect(at({ work: work({ state: "error" }), boxes: fixed(["front", "back"]) })).toBe("review");
    expect(at({ work: work({ state: "error" }), boxes: fixed(["front"], { left: { requested: true } }) })).toBe("review");
    expect(at({ work: work({ state: "done" }), boxes: fixed(["front", "back"]) })).toBe("review");
    expect(at({ work: work({ state: "done" }) })).toBe("views");
    expect(at({ approved: true })).toBe("review");
    expect(at({})).toBe("views");
  });

  it("adım çizgisi: biten adım tıklanır, ana resim yokken sonraki adımlar tıklanmaz; dönüş isteği bağlantılarda kalır", () => {
    const stops = buildStops(build({ approved: true, boxes: fixed(["front", "right"]) }), tr, toVideo);
    expect(stops.map((stop) => [stop.id, stop.done])).toEqual([["describe", true], ["main", true], ["views", true], ["approve", true]]);
    expect(stops[3]!.href).toBe("/characters/mira?return=video&project=p9");
    const early = buildStops(fresh(), tr);
    expect(early.map((stop) => stop.href !== undefined)).toEqual([true, true, false, false]);
    expect(early.map((stop) => stop.done)).toEqual([true, false, false, false]);
    expect(keepReturn("/x")).toBe("/x");
  });

  it("dönüş hedefinin ve kutunun adı", () => {
    expect(returnKind(toVideo)).toBe("video");
    expect(returnKind({ target: { kind: "cast", videoId: "v" } })).toBe("video");
    expect(returnKind({ target: { kind: "project", id: "p" } })).toBe("project");
    expect(boxName({ slotId: "custom-1", label: "At üstünde" }, tr)).toBe("At üstünde");
    expect(boxName({ slotId: "back" }, tr)).toBe(tr("panels.character.slot.back"));
    expect(slotName("expression-1")).toBe("panels.character.slot.happy");
    // Her sabit kutunun iki dilde de adı vardır; ham anahtar ekrana düşmez.
    for (const slot of ALL) for (const t of [tr, en]) expect(t(slotName(slot))).not.toContain("panels.");
  });

  it("her kutunun kendi simgesi vardır; özel görünüm yıldızla çizilir", () => {
    const { container } = renderIn(<>{[...ALL, "custom"].map((slot) => <LookIcon key={slot} slotId={slot} />)}</>);
    const drawings = [...container.querySelectorAll("svg")].map((svg) => svg.innerHTML);
    expect(drawings).toHaveLength(13);
    expect(new Set(drawings).size).toBe(13);
  });
});

describe("görünüm seçiminin tutarı", () => {
  it("alınamazsa eski tutar yerine nedeni yazar", async () => {
    server((call) => (call.url === "/api/estimate" ? json({}, 500) : undefined));
    renderIn(<BuildView build={build({ work: work({ gate: "review" }) })} step="views" />);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 400)); });
    expect(part("secim-cubugu").textContent).toContain(tr("common.cost.failed"));
  });
});

describe("06: ana resmi seç", () => {
  it("adayları gösterir; başka aday seçilince iş ona geçer ve görünüm seçimine gidilir", async () => {
    const calls = server();
    renderIn(<BuildView build={build({ work: work({ gate: "main" }) })} step="main" />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Mira");
    expect(screen.getByText(tr("character-build.newSub"))).toBeTruthy();
    const second = screen.getByRole("button", { name: tr("character-build.main.candidate", { n: 2 }) });
    expect(second.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(second);
    expect(second.getAttribute("aria-pressed")).toBe("true");
    await click(tr("character-build.main.confirm"));
    expect(calls).toEqual([{ url: ACTION, method: "POST", body: { action: "select-main", itemId: "c2" } }]);
    expect(router.push).toHaveBeenCalledWith("/characters/mira/build?step=views");
  });

  it("seçili resim zaten ana resimse ve işte görünüm istenmişse istek göndermeden karakter sayfasına geçer", async () => {
    const calls = server();
    renderIn(<BuildView build={build({ work: work({ gate: "review" }), boxes: fixed(["front", "right"]), approved: true })} step="main" ret={toVideo} />);
    expect(screen.getByText(tr("character-build.sub"))).toBeTruthy();
    expect(link(new RegExp(tr("character-build.return.video")))).toBe("/?tool=video&project=p9&characterId=mira");
    await click(tr("character-build.main.confirm"));
    expect(calls).toEqual([]);
    expect(router.push).toHaveBeenCalledWith("/characters/mira?return=video&project=p9");
  });

  it("iş yokken aday çizmek dönüşteki projede yeni iş açar; adaylar yoksa tek düğme vardır", async () => {
    const calls = server();
    renderIn(<BuildView build={fresh()} step="main" ret={toVideo} />);
    expect(screen.getByText(tr("character-build.main.none"))).toBeTruthy();
    expect(screen.queryByRole("button", { name: tr("character-build.main.confirm") })).toBeNull();
    await click(tr("character-build.main.draw"));
    expect(calls).toEqual([{ url: "/api/projects/p9/works", method: "POST", body: { kind: "character", input: { characterId: "mira", slots: [] } } }]);
    expect(router.refresh).toHaveBeenCalled();
  });

  it("dönüş isteği yoksa iş projesiz açılır; hata tek cümleyle yazar", async () => {
    const calls = server(() => json({ error: "Servis yok" }, 400));
    renderIn(<BuildView build={fresh()} step="main" />);
    await click(tr("character-build.main.draw"));
    expect(calls[0]!.url).toBe("/api/projects/projesiz/works");
    expect(screen.getByRole("alert").textContent).toBe(tr("character-build.page.actionFailed", { reason: "Servis yok" }));
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("seçim kaydedilemezse sonraki adıma geçilmez; aday çizilirken düğmeler kapalıdır", async () => {
    server(() => new Response("{}", { status: 409, headers: { "content-type": "application/json" } }));
    renderIn(<BuildView build={build({ work: work({ gate: "main" }) })} step="main" />);
    await click(tr("character-build.main.confirm"));
    expect(router.push).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe(tr("character-build.page.actionFailed", { reason: "409" }));
    cleanup();
    renderIn(<BuildView build={build({ work: work({ state: "running", drawingMain: true }) })} step="main" />);
    expect(screen.getByRole("status").textContent).toBe(tr("character-build.main.drawing"));
    expect(button(tr("character-build.main.confirm")).disabled).toBe(true);
    expect(button(tr("character-build.main.another")).disabled).toBe(true);
    cleanup();
    renderIn(<BuildView build={fresh({ work: work({ state: "running", drawingMain: true }) })} step="main" />);
    expect(screen.queryByText(tr("character-build.main.none"))).toBeNull();
    expect(screen.queryByRole("button", { name: tr("character-build.main.draw") })).toBeNull();
  });

  it("başka aday: işi varsa yeniden çizdirir; üç turdan sonra tarifi değiştirmeyi önerir", async () => {
    const calls = server();
    renderIn(<BuildView build={build({ work: work({ gate: "main" }) })} step="main" />);
    await click(tr("character-build.main.another"));
    expect(calls[0]!.body).toEqual({ action: "redraw-main" });
    cleanup();
    const many = Array.from({ length: 6 }, (_, i) => ({ itemId: `c${i}`, image: `img/c${i}.png` }));
    renderIn(<BuildView build={build({ candidates: many, front: undefined, work: work({ gate: "main" }) })} step="main" />);
    expect(screen.getByText(tr("character-build.main.manyTried"))).toBeTruthy();
    expect(screen.getByRole("button", { name: tr("character-build.main.candidate", { n: 1 }) }).getAttribute("aria-pressed")).toBe("true");
    await click(tr("character-build.main.anyway"));
    expect(calls[1]!.body).toEqual({ action: "redraw-main" });
    await click(tr("character-build.main.describe"));
    expect(screen.getByRole("dialog")).toBeTruthy();
    // "Ana resmi seç" adımındayken pencere kapanınca adres değişmez.
    await click(tr("character-build.edit.cancel"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("duran ya da hata veren iş nedeni, Devam et ve İşi gör ile gösterilir", async () => {
    const calls = server();
    renderIn(<BuildView build={build({ work: work({ state: "error", error: "Kota doldu" }) })} step="main" />);
    expect(screen.getByRole("alert").textContent).toBe("Kota doldu");
    expect(link(tr("character-build.page.details"))).toBe("/projects/p1/works/w1?detail=1");
    await click(tr("character-build.page.resume"));
    expect(calls).toEqual([{ url: WORKS, method: "POST", body: { workId: "w1" } }]);
    cleanup();
    renderIn(<BuildView build={build({ work: work({ state: "error" }) })} step="main" />);
    expect(screen.getByRole("alert").textContent).toBe(tr("character-build.page.failed"));
    cleanup();
    renderIn(<BuildView build={build({ work: work({ state: "stopped" }) })} step="main" />);
    expect(screen.getByRole("alert").textContent).toBe(tr("character-build.page.stopped"));
  });

  it("duran ya da hata veren çizim işi sayfadan silinir: önce sorar, yalnız iş kaydı gider", async () => {
    const calls = server();
    renderIn(<BuildView build={build({ work: work({ state: "stopped" }) })} step="main" />);
    await click(tr("work.delete"));
    expect(calls).toEqual([]);
    await click(tr("home.delete.yes"));
    expect(calls).toEqual([{ url: ACTION, method: "DELETE", body: {} }]);
    expect(router.refresh).toHaveBeenCalled();
  });

  it("harcama onayı bekleyen iş onaylanır; onaylanmadan yeni aday çizdirilmez", async () => {
    const calls = server();
    renderIn(<BuildView build={fresh({ work: work({ gate: "cost", cost }) })} step="main" />);
    expect(screen.queryByRole("button", { name: tr("character-build.main.draw") })).toBeNull();
    await click(tr("cost.approve.action"));
    expect(calls).toEqual([{ url: ACTION, method: "POST", body: { action: "approve-cost", usd: 0.4, question: costQuestion(cost) } }]);
    expect(router.refresh).toHaveBeenCalled();
  });

  it("Tarif et adımı pencereyi açar; kayıt adı ve tarifi yazar, kapanınca adres sadeleşir", async () => {
    let fail: Response | Error | undefined = json({ error: "Ad dolu" }, 400);
    const calls: Call[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? "GET", body: JSON.parse(init!.body as string) as Record<string, unknown> });
      if (fail instanceof Error) throw fail;
      return fail ?? json({ ok: true });
    }));
    renderIn(<BuildView build={build()} step="describe" ret={toVideo} />);
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.change(dialog.getByLabelText(tr("character-build.edit.name")), { target: { value: "Mira 2" } });
    fireEvent.change(dialog.getByLabelText(tr("character-build.edit.description")), { target: { value: "Mavi paltolu" } });
    await click(tr("character-build.edit.save"));
    expect(calls[0]).toEqual({ url: "/api/characters/studio/mira", method: "PATCH", body: { name: "Mira 2", description: "Mavi paltolu" } });
    expect(screen.getByRole("alert").textContent).toBe(tr("character-build.page.actionFailed", { reason: "Ad dolu" }));
    // Gövdesiz hata ve kopan bağlantı.
    fail = new Response("bozuk", { status: 500 });
    await click(tr("character-build.edit.save"));
    expect(screen.getByRole("alert").textContent).toBe(tr("character-build.page.actionFailed", { reason: "500" }));
    fail = new Error("ağ");
    await click(tr("character-build.edit.save"));
    expect(screen.getByRole("alert").textContent).toBe(tr("character-build.page.actionFailed", { reason: "" }));
    fail = undefined;
    fireEvent.change(dialog.getByLabelText(tr("character-build.edit.name")), { target: { value: " " } });
    expect(button(tr("character-build.edit.save")).disabled).toBe(true);
    fireEvent.change(dialog.getByLabelText(tr("character-build.edit.name")), { target: { value: "Mira" } });
    await click(tr("character-build.edit.save"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(router.refresh).toHaveBeenCalled();
    expect(router.replace).toHaveBeenCalledWith("/characters/mira/build?return=video&project=p9");
  });
});

describe("06: görünümleri seç", () => {
  const views = (over: Partial<CharacterBuild> = {}, ret?: ReturnRequest) => renderIn(<BuildView build={build(over)} step="views" ret={ret} />);

  it("on iki kutu açık gelir; hazır setler ve tek kutu seçimi sayacı değiştirir, önden kapanmaz", () => {
    server();
    views();
    expect(count(12)).toBeTruthy();
    expect(boxButton("front").getAttribute("aria-disabled")).toBe("true");
    expect(boxButton("front").textContent).toContain(tr("character-build.box.locked"));
    fireEvent.click(boxButton("front"));
    expect(count(12)).toBeTruthy();
    const preset = (name: "angles" | "full" | "own") => button(new RegExp(`^${tr(`character-build.preset.${name}`)}`));
    expect(preset("full").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(preset("angles"));
    expect(count(4)).toBeTruthy();
    expect(preset("angles").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(preset("own"));
    expect(preset("own").getAttribute("aria-pressed")).toBe("true");
    expect(count(4)).toBeTruthy();
    fireEvent.click(boxButton("pose-1"));
    expect(count(5)).toBeTruthy();
    fireEvent.click(boxButton("pose-1"));
    expect(count(4)).toBeTruthy();
    fireEvent.click(preset("full"));
    expect(count(12)).toBeTruthy();
    expect(link(tr("character-build.bar.back"))).toBe("/characters/mira/build?step=main");
  });

  it("özel görünüm yazılır, silinir, en çok altı tanedir ve sayfa yeniden açılınca durur", () => {
    server();
    const stored = [box("custom-1", "custom", { label: "Kayıtlı", ...pictured("custom-1") })];
    const { unmount } = views({ boxes: [...fixed(), ...stored] });
    const input = () => screen.getByLabelText(tr("character-build.custom.label")) as HTMLInputElement;
    const add = (value: string) => {
      fireEvent.change(input(), { target: { value } });
      fireEvent.submit(input().closest("form")!);
    };
    add("   ");
    expect(count(13)).toBeTruthy();
    add("At üstünde");
    const long = "Profilden bakarken elinde uzun bir kitap tutuyor ve uzağa bakıyor";
    add(long);
    expect(count(15)).toBeTruthy();
    expect(screen.getByTitle(long).textContent).toContain(long.slice(0, 40).trim());
    fireEvent.click(screen.getByTitle(long));
    fireEvent.click(button(tr("character-build.custom.remove", { name: "At üstünde" })));
    expect(count(14)).toBeTruthy();
    for (let i = 0; i < 4; i++) add(`Ek ${i}`);
    expect(screen.getByText(tr("character-build.custom.limit", { n: 6 }))).toBeTruthy();
    add("Yedinci");
    expect(count(18)).toBeTruthy();
    unmount();
    views({ boxes: [...fixed(), ...stored] });
    expect(count(18)).toBeTruthy();
  });

  it("işi olan karakterde yazılanlar eklenir, seçilenler üretilir ve karakter sayfasına geçilir", async () => {
    const calls = server();
    views({ work: work({ gate: "views" }) }, toVideo);
    fireEvent.click(button(new RegExp(`^${tr("character-build.preset.angles")}`)));
    fireEvent.change(screen.getByLabelText(tr("character-build.custom.label")), { target: { value: "Profil" } });
    await click(tr("character-build.custom.add"));
    await click(tr("character-build.bar.make", { n: 5 }));
    expect(posts(calls).map((call) => call.body)).toEqual([
      { action: "add-slot", label: "Profil" },
      { action: "generate-slots", slots: ["right", "left", "back", "custom-1"] },
    ]);
    expect(router.push).toHaveBeenCalledWith("/characters/mira?return=video&project=p9");
    expect(count(12)).toBeTruthy();
  });

  it("yarıda kalan gönderimde eklenen görünüm taslaktan düşer, hata yazar", async () => {
    let added = 0;
    server((call) => (call.body?.action === "add-slot" && ++added === 2 ? json({ error: "Sınır doldu" }, 400) : undefined));
    views({ work: work({ gate: "views" }) });
    for (const value of ["Bir", "İki"]) {
      fireEvent.change(screen.getByLabelText(tr("character-build.custom.label")), { target: { value } });
      fireEvent.click(button(tr("character-build.custom.add")));
    }
    await click(tr("character-build.bar.make", { n: 14 }));
    expect(screen.getByRole("alert").textContent).toBe(tr("character-build.page.actionFailed", { reason: "Sınır doldu" }));
    expect(screen.queryByRole("button", { name: tr("character-build.custom.remove", { name: "Bir" }) })).toBeNull();
    expect(screen.getByRole("button", { name: tr("character-build.custom.remove", { name: "İki" }) })).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
  });

  it("işi olmayan karakterde seçim ve yazılanlarla tek iş açılır", async () => {
    const calls = server();
    views({ boxes: [...fixed(["front", "back"]), box("custom-2", "custom", { label: "Kayıtlı", ...pictured("custom-2") })] });
    fireEvent.click(button(new RegExp(`^${tr("character-build.preset.angles")}`)));
    expect(boxButton("back").textContent).toContain(tr("character-build.box.drawn"));
    fireEvent.change(screen.getByLabelText(tr("character-build.custom.label")), { target: { value: "Profil" } });
    fireEvent.click(button(tr("character-build.custom.add")));
    await click(tr("character-build.bar.make", { n: 6 }));
    expect(posts(calls)).toEqual([{
      url: "/api/projects/projesiz/works", method: "POST",
      body: { kind: "character", input: { characterId: "mira", mainItemId: "i-front", slots: ["right", "left", "custom-3"], customSlots: [{ slotId: "custom-3", label: "Profil" }] } },
    }]);
    expect(router.push).toHaveBeenCalledWith("/characters/mira");
  });

  it("dönüş projesi varsa iş orada açılır", async () => {
    const calls = server();
    views({}, toVideo);
    await click(tr("character-build.bar.make", { n: 12 }));
    expect(posts(calls)[0]!.url).toBe("/api/projects/p9/works");
  });

  it("tahmini tutar çubukta yazar; yeni görünüm yoksa ya da çizim sürerken üretme kapalıdır", async () => {
    vi.useFakeTimers();
    const calls = server();
    views({ references: ["r1"] });
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(calls[0]).toEqual({ url: "/api/estimate", method: "POST", body: expect.objectContaining({ kind: "character", mainItemId: "i-front", referenceItemIds: ["r1"] }) });
    expect(part("secim-cubugu").textContent).toContain("0,40");
    cleanup();
    views({ boxes: fixed(ALL) });
    expect(part("secim-cubugu").textContent).toContain(tr("character-build.bar.nothingNew"));
    expect(button(tr("character-build.bar.make", { n: 12 })).disabled).toBe(true);
    cleanup();
    views({ work: work({ state: "running" }) });
    expect(part("secim-cubugu").textContent).toContain(tr("character-build.bar.busy"));
    expect(button(tr("character-build.bar.make", { n: 12 })).disabled).toBe(true);
  });

  it("soldaki küçük resim ana resmi değiştirir; Tarifi değiştir tarif adımına götürür", async () => {
    const calls = server();
    const many = [front, ...Array.from({ length: 5 }, (_, i) => ({ itemId: `c${i}`, image: `img/c${i}.png` }))];
    views({ work: work({ gate: "views" }), candidates: many });
    await click(tr("character-build.main.candidate", { n: 1 }));
    expect(posts(calls)).toEqual([]);
    await click(tr("character-build.main.candidate", { n: 2 }));
    expect(posts(calls)[0]!.body).toEqual({ action: "select-main", itemId: "c0" });
    await click(tr("character-build.main.anyway"));
    expect(posts(calls)[1]!.body).toEqual({ action: "redraw-main" });
    await click(tr("character-build.main.describe"));
    expect(router.push).toHaveBeenCalledWith("/characters/mira/build?step=describe");
  });

  it("işi yoksa ya da çizim sürerken küçük resme basmak ana resmi değiştirmez", async () => {
    const calls = server();
    views();
    await click(tr("character-build.main.candidate", { n: 2 }));
    cleanup();
    views({ work: work({ state: "running" }) });
    await click(tr("character-build.main.candidate", { n: 2 }));
    expect(posts(calls)).toEqual([]);
  });

  it("seçim yoldayken ikinci aday seçimi gönderilmez", async () => {
    let finish!: (value: Response) => void;
    const calls = server((call) => (call.body?.action === "select-main" ? new Promise<Response>((resolve) => { finish = resolve; }) : undefined));
    views({ candidates: [front, { itemId: "c2", image: "img/c2.png" }, { itemId: "c3", image: "img/c3.png" }], work: work({ gate: "views" }) });
    await click(tr("character-build.main.candidate", { n: 2 }));
    await click(tr("character-build.main.candidate", { n: 3 }));
    expect(posts(calls).map((call) => call.body)).toEqual([{ action: "select-main", itemId: "c2" }]);
    await act(async () => { finish(json({ ok: true })); });
  });
});

describe("07: görünüm onayı", () => {
  const looks = (over: Partial<CharacterBuild> = {}, props: Partial<Parameters<typeof LooksView>[0]> = {}) =>
    renderIn(<LooksView build={build(over)} {...props} />);
  const ready = (over: Record<string, Partial<LookBox>> = {}) => fixed(ALL, over);
  const poses = { "pose-2": { reasons: ["el bozuk"] }, "pose-3": { reasons: ["el bozuk"] }, "pose-4": { reasons: ["yüz farklı"] } };

  it("özet kartı, hazır görünümler ve onay: eksik yoksa tek basışta onaylanır", async () => {
    const calls = server();
    looks({ boxes: ready() });
    const summary = within(part("karakter-ozeti"));
    expect(summary.getByRole("img").getAttribute("src")).toBe("/api/assets/img/front.png");
    expect(summary.getAllByText(tr("character-build.card.afterApproval"))).toHaveLength(3);
    expect(summary.getByText(tr("character-build.card.noDrawing"))).toBeTruthy();
    expect(screen.getByRole("heading", { name: tr("character-build.page.ready", { n: 12 }) })).toBeTruthy();
    expect(screen.getByText(tr("character-build.page.noFlag"))).toBeTruthy();
    expect(screen.queryByRole("button", { name: tr("character-build.box.redraw", { name: tr("panels.character.slot.front") }) })).toBeNull();
    expect(link(tr("character-build.use.video"))).toBe("/?tool=video&characterId=mira");
    expect(link(tr("character-build.use.photo"))).toBe("/?tool=photo&characterId=mira");
    expect(link(tr("character-build.use.gameAsset"))).toBe("/?tool=game-asset&characterId=mira");
    expect(link(tr("character-build.use.model3d"))).toBe("/?tool=model3d&characterId=mira");
    await click(tr("character-build.page.approve"));
    expect(posts(calls)).toEqual([{ url: "/api/characters/studio/mira/identity-card", method: "POST", body: { status: "ready", items: ALL.map((slot) => `i-${slot}`) } }]);
    expect(router.push).not.toHaveBeenCalled();
    expect(router.refresh).toHaveBeenCalled();
  });

  it("onaylı karakter yeşil bantla gelir; yalnız soldan görünüm eksikse ekleme önerilir", () => {
    server();
    looks({ boxes: ready(), approved: true });
    expect(screen.getByRole("heading", { name: tr("character-build.page.approved") })).toBeTruthy();
    expect(screen.getByText(tr("character-build.page.approvedSub"))).toBeTruthy();
    expect(within(part("karakter-ozeti")).getAllByText(tr("character-build.card.ready"))).toHaveLength(3);
    expect(screen.queryByRole("button", { name: tr("character-build.page.approve") })).toBeNull();
    expect(screen.queryByText(tr("character-build.page.noLeft"))).toBeNull();
    cleanup();
    looks({ boxes: fixed(ALL.filter((slot) => slot !== "left")), approved: true }, { ret: toVideo });
    expect(screen.getByText(tr("character-build.page.noLeft"))).toBeTruthy();
    expect(link(tr("character-build.page.addLeft"))).toBe("/characters/mira/build?step=views&return=video&project=p9");
  });

  it("iş bir seçim bekliyorsa o adıma giden düğme çıkar", () => {
    server();
    for (const gate of ["views", "main"] as const) {
      looks({ work: work({ gate }) }, { ret: toVideo });
      expect(screen.getAllByRole("link", { name: new RegExp(tr(`character-build.step.${gate}`)) }).at(-1)!.getAttribute("href")).toBe(`/characters/mira/build?step=${gate}&return=video&project=p9`);
      expect(part("onay-bandi").textContent).toContain(tr(`character-build.step.${gate}`));
      cleanup();
    }
    looks({ work: work({ gate: "review" }) });
    expect(part("onay-bandi").querySelector("a")).toBeNull();
  });

  it("eksik görünümde bir kez uyarır, ikinci basışta onaylar ve geldiği yere döner", async () => {
    const calls = server();
    looks({ boxes: fixed(["front"]) }, { ret: toVideo });
    expect(screen.getByRole("heading", { name: tr("character-build.page.readyOne") })).toBeTruthy();
    await click(tr("character-build.approveReturn.video"));
    expect(screen.getByRole("alert").textContent).toBe(tr("character-build.page.missing", { n: 11 }));
    expect(posts(calls)).toEqual([]);
    await click(tr("character-build.page.approveAnyway"));
    expect(posts(calls)).toHaveLength(1);
    expect(router.push).toHaveBeenCalledWith("/?tool=video&project=p9&characterId=mira");
  });

  it("onaylanamazsa dönülmez, neden yazar", async () => {
    server(() => json({ error: "Kart okunamadı" }, 500));
    looks({ boxes: ready() }, { ret: toVideo });
    await click(tr("character-build.approveReturn.video"));
    expect(screen.getByRole("alert").textContent).toBe(tr("character-build.page.actionFailed", { reason: "Kart okunamadı" }));
    expect(router.push).not.toHaveBeenCalled();
  });

  it("işaretli görünümler nedenleriyle yazar ve tek düğmeyle yeniden çizilir", async () => {
    const calls = server();
    looks({ boxes: ready(poses), work: work({ gate: "review" }) });
    expect(screen.getByText(tr("character-build.page.flagged", { n: 3, reasons: "el bozuk, yüz farklı" }))).toBeTruthy();
    expect(screen.getAllByText("el bozuk")).toHaveLength(2);
    await click(tr("character-build.page.redrawPoses", { n: 3 }));
    expect(posts(calls)).toEqual([{ url: ACTION, method: "POST", body: { action: "redraw-slots", slots: ["pose-2", "pose-3", "pose-4"] } }]);
    cleanup();
    looks({ boxes: ready({ back: { reasons: ["kıyafet farklı"] }, "expression-1": { reasons: ["x"], accepted: true } }), work: work({ gate: "review" }) });
    expect(screen.getByRole("button", { name: tr("character-build.page.redrawFlagged", { n: 1 }) })).toBeTruthy();
    expect(screen.getByText(tr("character-build.box.accepted"))).toBeTruthy();
  });

  it("kutudan yeniden çizim not alır; vazgeçilirse istek gitmez", async () => {
    const calls = server();
    looks({ boxes: ready(), work: work({ state: "done" }) });
    const redraw = tr("character-build.box.redraw", { name: tr("panels.character.slot.back") });
    await click(redraw);
    await click(tr("character-build.edit.cancel"));
    expect(screen.queryByRole("dialog")).toBeNull();
    await click(redraw);
    fireEvent.change(screen.getByLabelText(tr("character-build.redraw.note")), { target: { value: " yüzü net olsun " } });
    await click(tr("character-build.redraw.action"));
    expect(posts(calls)[0]!.body).toEqual({ action: "redraw-slots", slots: ["back"], note: "yüzü net olsun" });
    await flush();
    cleanup();
    looks({ boxes: ready(), work: work({ state: "done" }) });
    await click(redraw);
    await click(tr("character-build.redraw.action"));
    expect(posts(calls)[1]!.body).toEqual({ action: "redraw-slots", slots: ["back"] });
  });

  it("çizim sürerken istek sıraya girer ve bitince tek tek gönderilir", async () => {
    const calls = server();
    const running = build({ boxes: fixed(["front", "right", "back"], { left: { requested: true } }), work: work({ state: "running" }) });
    const view = (value: CharacterBuild) => <LooksView build={value} />;
    const { rerender } = renderIn(view(running));
    expect(screen.getByRole("status").textContent).toContain(tr("character-build.page.drawing", { done: 2, total: 3 }));
    expect(screen.getByText(tr("character-build.box.drawing"))).toBeTruthy();
    for (const slot of ["right", "back"]) {
      await click(tr("character-build.box.redraw", { name: tr(slotName(slot)) }));
      await click(tr("character-build.redraw.action"));
    }
    expect(screen.getAllByText(tr("character-build.box.queued"))).toHaveLength(2);
    expect(posts(calls)).toEqual([]);
    const { LocaleProvider } = await import("../../src/app/locale-provider.tsx");
    const wrap = (value: CharacterBuild) => <LocaleProvider locale="tr">{view(value)}</LocaleProvider>;
    const idle = build({ boxes: fixed(["front", "right", "left", "back"]), work: work({ gate: "review" }) });
    await act(async () => { rerender(wrap(idle)); });
    expect(posts(calls).map((call) => call.body)).toEqual([{ action: "redraw-slots", slots: ["right"] }]);
    // Aynı sayfa verisiyle ikincisi gönderilmez.
    await flush();
    expect(posts(calls)).toHaveLength(1);
    await act(async () => { rerender(wrap({ ...idle })); });
    expect(posts(calls).map((call) => call.body)).toEqual([{ action: "redraw-slots", slots: ["right"] }, { action: "redraw-slots", slots: ["back"] }]);
    expect(screen.queryByText(tr("character-build.box.queued"))).toBeNull();
  });

  it("işi olmayan eski kartta yeniden çizim önce boş bir iş açar, sonra o işe gönderir", async () => {
    const calls = server();
    const old = build({ boxes: ready() });
    const { rerender } = renderIn(<LooksView build={old} ret={toVideo} />);
    await click(tr("character-build.box.redraw", { name: tr("panels.character.slot.back") }));
    await click(tr("character-build.redraw.action"));
    expect(posts(calls)).toEqual([{ url: "/api/projects/p9/works", method: "POST", body: { kind: "character", input: { characterId: "mira", mainItemId: "i-front", slots: [] } } }]);
    const { LocaleProvider } = await import("../../src/app/locale-provider.tsx");
    await act(async () => { rerender(<LocaleProvider locale="tr"><LooksView build={{ ...old, work: work({ gate: "review" }) }} ret={toVideo} /></LocaleProvider>); });
    expect(posts(calls)[1]).toEqual({ url: ACTION, method: "POST", body: { action: "redraw-slots", slots: ["back"] } });
  });

  it("istek sürerken ikinci basış yeni istek göndermez", async () => {
    let finish!: (value: Response) => void;
    const calls = server((call) => (call.url === ACTION ? new Promise<Response>((resolve) => { finish = resolve; }) : undefined));
    looks({ boxes: ready(), work: work({ state: "done" }) });
    for (let i = 0; i < 2; i++) {
      await click(tr("character-build.box.redraw", { name: tr("panels.character.slot.back") }));
      await click(tr("character-build.redraw.action"));
    }
    expect(posts(calls)).toHaveLength(1);
    await act(async () => { finish(json({ ok: true })); });
  });

  it("istek yoldayken başka kutu sıraya girer, aynı kutu ikinci kez gönderilmez", async () => {
    let finish!: (value: Response) => void;
    let first = true;
    const calls = server((call) => (call.url === ACTION && first ? ((first = false), new Promise<Response>((resolve) => { finish = resolve; })) : undefined));
    const { LocaleProvider } = await import("../../src/app/locale-provider.tsx");
    const value = build({ boxes: ready(poses), work: work({ state: "done" }) });
    const { rerender } = renderIn(<LooksView build={value} />);
    await click(tr("character-build.page.redrawPoses", { n: 3 }));
    await click(tr("character-build.page.redrawPoses", { n: 3 }));
    await click(tr("character-build.box.redraw", { name: tr("panels.character.slot.back") }));
    await click(tr("character-build.redraw.action"));
    expect(screen.getAllByText(tr("character-build.box.queued"))).toHaveLength(1);
    await click(tr("character-build.box.open", { name: tr("panels.character.slot.back") }));
    expect(within(part("gorunum-penceresi")).queryByRole("button", { name: tr("character-build.redraw.action") })).toBeNull();
    await act(async () => { finish(json({ ok: true })); });
    expect(posts(calls)).toHaveLength(1);
    await act(async () => { rerender(<LocaleProvider locale="tr"><LooksView build={{ ...value }} /></LocaleProvider>); });
    expect(posts(calls).map((call) => call.body)).toEqual([
      { action: "redraw-slots", slots: ["pose-2", "pose-3", "pose-4"] },
      { action: "redraw-slots", slots: ["back"] },
    ]);
  });

  it("iş açılamazsa sıra boşalır: kutu sırada kalmaz, yeniden istenebilir", async () => {
    const calls = server(() => json({ error: "Dolu" }, 409));
    looks({ boxes: ready() });
    for (let i = 0; i < 2; i++) {
      await click(tr("character-build.box.redraw", { name: tr("panels.character.slot.back") }));
      await click(tr("character-build.redraw.action"));
      await flush();
      expect(screen.queryByText(tr("character-build.box.queued"))).toBeNull();
    }
    expect(posts(calls)).toHaveLength(2);
  });

  it("eklenen görünümün çizimi başlamazsa yeniden deneme ikinci kutu açmaz", async () => {
    let refuse = true;
    const calls = server((call) => (call.body?.action === "generate-slots" && refuse ? json({ error: "Dolu" }, 409) : undefined));
    looks({ boxes: ready(), work: work({ state: "done" }) });
    await click(tr("character-build.add.button"));
    fireEvent.change(screen.getByLabelText(tr("character-build.custom.label")), { target: { value: "Profil" } });
    await click(tr("character-build.add.action"));
    refuse = false;
    await click(tr("character-build.add.action"));
    expect(posts(calls).map((call) => call.body?.action)).toEqual(["add-slot", "generate-slots", "generate-slots"]);
    expect(posts(calls).at(-1)!.body).toEqual({ action: "generate-slots", slots: ["custom-1"] });
  });

  it("ayırt edici özellikler özette yazar", () => {
    looks({ distinctive: ["yeşil atkı", "ben"] });
    expect(screen.getByText("yeşil atkı · ben")).toBeTruthy();
  });

  it("yeniden çizim reddedilirse neden yazar", async () => {
    server(() => json({ error: "İş kilitli" }, 409));
    looks({ boxes: ready(), work: work({ state: "done" }) });
    await click(tr("character-build.box.redraw", { name: tr("panels.character.slot.back") }));
    await click(tr("character-build.redraw.action"));
    expect(screen.getByRole("alert").textContent).toBe(tr("character-build.page.actionFailed", { reason: "İş kilitli" }));
  });

  it("onay kutusuz eski görünümleri de gönderir", async () => {
    const calls = server();
    looks({ boxes: ready(), hiddenItems: ["gulus"] });
    await click(tr("character-build.page.approve"));
    expect(posts(calls).at(-1)!.body).toEqual({ status: "ready", items: [...ALL.map((slot) => `i-${slot}`), "gulus"] });
  });

  it("reddedilen kabul ve onay sayfayı yeniler; eski işin kartı ilerlemişse bunu yazar", async () => {
    server((call) => (call.body?.action === "accept-slot" || call.body?.status === "ready" ? json({ error: "Başka resim var" }, 409)
      : call.body?.action === "redraw-slots" ? json({ mainMoved: true }) : undefined));
    looks({ boxes: ready({ back: { reasons: ["kıyafet farklı"] } }), work: work({ state: "done" }) });
    await click(tr("character-build.box.open", { name: tr(slotName("back")) }));
    router.refresh.mockClear();
    await click(tr("character-build.view.use"));
    expect(router.refresh).toHaveBeenCalledTimes(1);
    await click(tr("common.close"));
    await click(tr("character-build.page.approve"));
    await click(tr("character-build.page.approveAnyway"));
    expect(router.refresh).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(tr("character-build.page.mainMoved"))).toBeNull();
    await click(tr("character-build.box.redraw", { name: tr(slotName("right")) }));
    await click(tr("character-build.redraw.action"));
    expect(screen.getByRole("status").textContent).toBe(tr("character-build.page.mainMoved"));
  });

  it("büyük resim: nedeni, indirme ve Bunu kullan; yeniden çiz not penceresine geçer", async () => {
    let refuse = true;
    const calls = server((call) => (call.body?.action === "accept-slot" && refuse ? json({ error: "Kart değişti" }, 409) : undefined));
    looks({ boxes: ready({ back: { reasons: ["kıyafet farklı"] }, left: { reasons: ["yan değil"], accepted: true } }), work: work({ state: "running" }) });
    const open = async (slot: string) => click(tr("character-build.box.open", { name: tr(slotName(slot)) }));
    await open("back");
    const dialog = () => within(part("gorunum-penceresi"));
    expect(dialog().getByText("kıyafet farklı")).toBeTruthy();
    const download = dialog().getByRole("link", { name: tr("character-build.view.download") });
    expect(download.getAttribute("href")).toBe("/api/assets/img/back.png");
    expect(download.getAttribute("download")).toBe("mira-back.png");
    await click(tr("character-build.view.use"));
    expect(dialog().getByRole("alert").textContent).toBe(tr("character-build.page.actionFailed", { reason: "Kart değişti" }));
    refuse = false;
    await click(tr("character-build.view.use"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(posts(calls).at(-1)!.body).toEqual({ action: "accept-slot", slotId: "back", itemId: "i-back" });
    await open("left");
    expect(dialog().getByText(new RegExp(tr("character-build.box.accepted")))).toBeTruthy();
    expect(dialog().queryByRole("button", { name: tr("character-build.view.use") })).toBeNull();
    await click(tr("common.close"));
    await open("front");
    expect(dialog().queryByRole("button", { name: tr("character-build.redraw.action") })).toBeNull();
    await click(tr("common.close"));
    await open("right");
    await click(tr("character-build.redraw.action"), dialog());
    expect(part("yeniden-cizim")).toBeTruthy();
  });

  it("çizilmemiş ama istenmiş görünüm boş kutuyla yazar; yarım kalan iş Devam et ile sürer", async () => {
    const calls = server();
    looks({ boxes: fixed(["front"], { left: { requested: true } }), work: work({ state: "stopped" }) });
    expect(screen.getByText(tr("character-build.box.notDrawn"))).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe(tr("character-build.page.stopped"));
    expect(link(tr("character-build.page.details"))).toBe("/projects/p1/works/w1?detail=1");
    await click(tr("character-build.page.resume"));
    expect(posts(calls)).toEqual([{ url: WORKS, method: "POST", body: { workId: "w1" } }]);
    cleanup();
    looks({ work: work({ state: "error" }) });
    expect(screen.getByRole("alert").textContent).toBe(tr("character-build.page.failed"));
    cleanup();
    server(() => json({ error: "Başlatılamadı" }, 500));
    looks({ work: work({ state: "error", error: "Kota doldu" }) });
    await click(tr("character-build.page.resume"));
    expect(screen.getAllByRole("alert").map((node) => node.textContent)).toEqual(["Kota doldu", tr("character-build.page.actionFailed", { reason: "Başlatılamadı" })]);
  });

  it("soru değiştiği için reddedilen onayda sayfa yenilenir ve sunucunun cümlesi kartta kalır", async () => {
    server(() => json({ error: "Harcama sorusu değişti" }, 409));
    for (const view of [() => renderIn(<BuildView build={fresh({ work: work({ gate: "cost", cost }) })} step="main" />), () => looks({ work: work({ gate: "cost", cost }) })]) {
      router.refresh.mockClear();
      view();
      await click(tr("cost.approve.action"));
      expect(screen.getByRole("alert").textContent).toBe("Harcama sorusu değişti");
      expect(router.refresh).toHaveBeenCalled();
      cleanup();
    }
  });

  it("harcama onayı bandın üstünde durur", async () => {
    const calls = server();
    looks({ work: work({ gate: "cost", cost }) });
    await click(tr("cost.approve.action"));
    expect(posts(calls)).toEqual([{ url: ACTION, method: "POST", body: { action: "approve-cost", usd: 0.4, question: costQuestion(cost) } }]);
  });

  it("ana resmi olmayan karakter ana resim adımına yönlendirilir; adaylar çizilirken onay sorulmaz", () => {
    server();
    renderIn(<LooksView build={fresh()} />);
    expect(screen.getByRole("heading", { name: tr("character-build.page.chooseMain") })).toBeTruthy();
    expect(screen.getAllByRole("link", { name: new RegExp(tr("character-build.step.main")) }).at(-1)!.getAttribute("href")).toBe("/characters/mira/build?step=main");
    expect(screen.queryByRole("link", { name: tr("character-build.use.video") })).toBeNull();
    expect(screen.queryByRole("button", { name: tr("character-build.add.button") })).toBeNull();
    expect(screen.getByText(tr("characters.noDrawing"))).toBeTruthy();
    expect(within(part("karakter-ozeti")).getAllByText(tr("character-build.card.noMain"))).toHaveLength(3);
    cleanup();
    looks({ work: work({ state: "running", drawingMain: true }) });
    expect(screen.getByRole("status").textContent).toBe(tr("character-build.page.drawingMain"));
    expect(screen.queryByRole("button", { name: tr("character-build.page.approve") })).toBeNull();
  });

  it("yalnız çizimi olan karakterde adım çizgisi yoktur, video düğmesi açıktır", () => {
    server();
    looks({ hasCard: false, usable: false, front: undefined, boxes: fixed([]), vector: "ready", drawn: true, image: "lib/mira.svg" });
    expect(part("adim-cizgisi")).toBeNull();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Mira");
    expect(link(tr("character-build.use.video"))).toBe("/?tool=video&characterId=mira");
    expect(within(part("karakter-ozeti")).getByRole("img").className).toContain("object-contain");
    expect(within(part("karakter-ozeti")).getByText(tr("character-build.card.ready"))).toBeTruthy();
    expect(screen.queryByRole("button", { name: tr("character-build.card.draw") })).toBeNull();
  });

  it("çizgi video için çizim stil seçtirir, tutarı yazar ve onaydan sonra başlar", async () => {
    let refuse = true;
    const calls = server(() => (refuse ? json({ error: "Zaten çiziliyor" }, 409) : undefined));
    looks({ boxes: ready(), stylePack: "clay", drawingError: true });
    expect(screen.getByRole("alert").textContent).toBe(tr("character-build.card.drawFailed"));
    await click(tr("character-build.card.draw"));
    expect(within(part("cizim-penceresi").closest("dialog")!).getByText(tr("character-build.card.drawNote"))).toBeTruthy();
    const chosen = () => within(screen.getByRole("group", { name: tr("bank.add.pack") }));
    expect(chosen().getByText(stylePackOf("clay")!.name.tr)).toBeTruthy();
    expect(posts(calls)).toEqual([]);
    await click(tr("tools.style.change"));
    // Çizim hazır paket ister: pencerede kendi stil kurulamaz.
    expect(screen.queryByRole("button", { name: new RegExp(tr("tools.own.title")) })).toBeNull();
    // Çizgi çizimde karaktere uymayan stiller sondaki "Diğerleri" bölümündedir.
    expect([...document.querySelectorAll("[data-part=stil-grubu]")].at(-1)!.textContent).toBe(tr("tools.style.others"));
    fireEvent.doubleClick(screen.getByRole("button", { name: stylePackOf("noir")!.name.tr }));
    await click(tr("character-build.card.drawStart"));
    expect(screen.getByText(tr("character-build.page.actionFailed", { reason: "Zaten çiziliyor" }))).toBeTruthy();
    refuse = false;
    await click(tr("character-build.card.drawStart"));
    expect(posts(calls).at(-1)).toEqual({ url: "/api/characters/studio/mira/vector", method: "POST", body: { confirmed: true, pack: "noir" } });
    expect(screen.queryByRole("dialog")).toBeNull();
    await click(tr("character-build.card.draw"));
    await click(tr("character-build.edit.cancel"));
    expect(screen.queryByRole("dialog")).toBeNull();
    cleanup();
    renderIn(<LooksView build={build({ stylePack: "yok" })} />);
    await click(tr("character-build.card.draw"));
    expect(chosen().getByText(STYLE_PACKS[0]!.name.tr)).toBeTruthy();
  });

  it("çizim sürerken sayfa sık yenilenir", async () => {
    vi.useFakeTimers();
    server();
    looks({ vector: "drawing" });
    expect(within(part("karakter-ozeti")).getByText(tr("character-build.card.drawingNow"))).toBeTruthy();
    await act(async () => { await vi.advanceTimersByTimeAsync(8000); });
    expect(router.refresh).toHaveBeenCalled();
  });

  it("tarifi düzenle penceresi açılıp kapanır; örnek fotoğraf uyarısı ve alt bölümler gösterilir", async () => {
    server();
    looks({ description: "" }, { notice: "referenceFailed", extras: <p>alt bölüm</p> });
    expect(screen.getByRole("alert").textContent).toBe(tr("characters.referenceFailed"));
    expect(screen.getByText("alt bölüm")).toBeTruthy();
    await click(tr("character-build.card.edit"));
    expect(part("tarif-penceresi")).toBeTruthy();
    await click(tr("character-build.edit.cancel"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("yeni görünüm: işi olan karakterde eklenir ve çizdirilir", async () => {
    const calls = server();
    looks({ boxes: ready(), work: work({ state: "done" }) });
    await click(tr("character-build.add.button"));
    expect(button(tr("character-build.add.action")).disabled).toBe(true);
    const long = "Profilden bakarken elinde uzun bir kitap tutuyor ve uzağa bakıyor";
    fireEvent.change(screen.getByLabelText(tr("character-build.custom.label")), { target: { value: long } });
    await click(tr("character-build.add.action"));
    expect(posts(calls).map((call) => call.body)).toEqual([
      { action: "add-slot", label: long.slice(0, 40).trim(), description: long },
      { action: "generate-slots", slots: ["custom-1"] },
    ]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("yeni görünüm: işi yoksa yeni iş açar; hata penceresinde kalır", async () => {
    let refuse = true;
    const calls = server(() => (refuse ? json({ error: "Olmadı" }, 500) : undefined));
    looks({ boxes: [...ready(), box("custom-2", "custom", { label: "Kayıtlı", ...pictured("custom-2") })] });
    expect(screen.getByRole("region", { name: tr("character-build.group.custom") })).toBeTruthy();
    await click(tr("character-build.add.button"));
    expect(link(tr("character-build.add.ready"))).toBe("/characters/mira/build?step=views");
    fireEvent.change(screen.getByLabelText(tr("character-build.custom.label")), { target: { value: "Profil" } });
    await click(tr("character-build.add.action"));
    expect(within(part("gorunum-ekleme")).getByRole("alert").textContent).toBe(tr("character-build.page.actionFailed", { reason: "Olmadı" }));
    refuse = false;
    await click(tr("character-build.add.action"));
    expect(posts(calls).at(-1)!.body).toEqual({ kind: "character", input: { characterId: "mira", mainItemId: "i-front", slots: ["custom-3"], customSlots: [{ slotId: "custom-3", label: "Profil" }] } });
    expect(screen.queryByRole("dialog")).toBeNull();
    await click(tr("character-build.add.button"));
    await click(tr("common.close"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("yeni görünüm: altı özel görünüm doluyken ya da çizim sürerken kapalıdır", async () => {
    server();
    const six = Array.from({ length: 6 }, (_, i) => box(`custom-${i + 1}`, "custom", { label: `Ek ${i}`, ...pictured(`custom-${i + 1}`) }));
    looks({ boxes: [...ready(), ...six], work: work({ state: "running" }) });
    await click(tr("character-build.add.button"));
    const dialog = within(part("gorunum-ekleme"));
    expect(dialog.getByText(tr("character-build.custom.limit", { n: 6 }))).toBeTruthy();
    expect(dialog.getByText(tr("character-build.bar.busy"))).toBeTruthy();
    expect(button(tr("character-build.add.action")).disabled).toBe(true);
  });

  it("İngilizcede de okunur", () => {
    server();
    renderIn(<LooksView build={build({ boxes: ready() })} />, "en");
    expect(screen.getByRole("heading", { name: en("character-build.page.ready", { n: 12 }) })).toBeTruthy();
  });
});

describe("07: seri yüzü, örnek fotoğraflar, işler ve kullanım", () => {
  const extras = (over: Partial<CharacterBuild> = {}) => renderIn(<CharacterExtras build={build(over)} usageUrl="/api/characters/studio/mira/usage" />);
  const emptyUsage = (call: Call) => (call.url.endsWith("/usage") ? json({ uses: [], jobs: [] }) : undefined);

  it("çizimi olmayan karakter seri yüzü olamaz; fotoğraf ve kullanım yoksa yazar", async () => {
    server(emptyUsage);
    extras();
    expect(screen.getByText(tr("character-build.series.needsDrawing"))).toBeTruthy();
    expect(screen.getByText(tr("characters.referenceEmpty"))).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe(tr("characters.usageLoading"));
    expect(await screen.findByText(tr("characters.usedInEmpty"))).toBeTruthy();
    expect(screen.queryByText(tr("characters.jobs"))).toBeNull();
  });

  it("seri eklenir ve çıkarılır; hata yazar", async () => {
    let refuse = false;
    const calls = server((call) => emptyUsage(call) ?? (refuse ? json({ error: "Olmadı" }, 500) : undefined));
    extras({ libraryId: "lib1", series: ["Masal"], seriesChoices: ["Uzay"] });
    const input = screen.getByLabelText(tr("character-build.series.name")) as HTMLInputElement;
    await act(async () => { fireEvent.submit(input.closest("form")!); });
    fireEvent.change(input, { target: { value: " Uzay " } });
    await click(tr("character-build.series.add"));
    expect(calls.at(-1)).toEqual({ url: "/api/characters/mascot", method: "POST", body: { id: "lib1", series: "Uzay", on: true } });
    expect(input.value).toBe("");
    await click(tr("character-build.series.remove", { name: "Masal" }));
    expect(calls.at(-1)!.body).toEqual({ id: "lib1", series: "Masal", on: false });
    refuse = true;
    fireEvent.change(input, { target: { value: "Deniz" } });
    await click(tr("character-build.series.add"));
    expect(screen.getByRole("alert").textContent).toBe(tr("character-build.page.actionFailed", { reason: "Olmadı" }));
    expect(input.value).toBe("Deniz");
  });

  it("örnek fotoğraf eklenir; olmazsa yazar", async () => {
    let refuse = true;
    const calls = server((call) => emptyUsage(call) ?? (refuse ? json({ error: "x" }, 400) : undefined));
    extras({ references: ["r0"], referenceChoices: [{ id: "r1", title: "Portre" }, { id: "r2" }] });
    const select = screen.getByLabelText(tr("characters.addReference")) as HTMLSelectElement;
    expect([...select.options].map((option) => option.textContent)).toEqual([tr("characters.chooseReference"), "Portre", "r2"]);
    expect(screen.getByText("r0")).toBeTruthy();
    fireEvent.change(select, { target: { value: "r1" } });
    await click(tr("characters.addReference"));
    expect(screen.getByRole("alert").textContent).toBe(tr("characters.referenceFailed"));
    refuse = false;
    await click(tr("characters.addReference"));
    expect(calls.at(-1)).toEqual({ url: "/api/characters/studio/mira/references", method: "POST", body: { itemId: "r1" } });
    expect([...select.options].map((option) => option.value)).toEqual(["", "r2"]);
    expect(screen.getByText("Portre")).toBeTruthy();
  });

  it("karakterin işleri durumuyla listelenir ve silinir; kullanıldığı yerler ayrı yazar", async () => {
    const jobs = [
      { key: "j1", href: "/projects/p/works/w1", title: "Proje · bir", kind: "character", status: "error", projectId: "p", workId: "w1" },
      { key: "j2", href: "/projects/p/works/w2", title: "Proje · iki", kind: "character" },
    ];
    server((call) => (call.url.endsWith("/usage") ? json({ uses: [{ key: "u", href: "/videos/v", title: "Film", kind: "video" }], jobs, truncated: true }) : undefined));
    extras();
    expect(await screen.findByText(tr("characters.jobs"))).toBeTruthy();
    expect(screen.getByRole("link", { name: `Proje · bir · ${tr("work.status.error" as never)} · ${tr("characters.jobLog")}` }).getAttribute("href")).toBe("/projects/p/works/w1");
    expect(screen.getByRole("link", { name: `Proje · iki · ${tr("characters.jobLog")}` })).toBeTruthy();
    expect(screen.getByRole("link", { name: `Film · ${tr("work.kind.video.title" as never)}` }).getAttribute("href")).toBe("/videos/v");
    expect(screen.getByText(tr("characters.usageTruncated"))).toBeTruthy();
    await click(tr("work.delete"));
    await click(tr("home.delete.yes"));
    expect(screen.queryByText(/Proje · bir/)).toBeNull();
    expect(router.refresh).toHaveBeenCalled();
  });

  it("kullanım alınamazsa yazar; sayfadan çıkılınca geç gelen yanıt yok sayılır", async () => {
    server(() => json({ error: "x" }, 500));
    extras();
    expect((await screen.findByRole("alert")).textContent).toBe(tr("characters.usageFailed"));
    cleanup();
    for (const answer of [(resolve: (value: Response) => void) => resolve(json({})), (resolve: (value: Response) => void) => resolve(new Response("bozuk"))]) {
      let finish!: (value: Response) => void;
      vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => { finish = resolve; })));
      const view = extras();
      view.unmount();
      await act(async () => { answer(finish); await new Promise((resolve) => setTimeout(resolve, 0)); });
    }
    server((call) => (call.url.endsWith("/usage") ? json({}) : undefined));
    extras();
    expect(await screen.findByText(tr("characters.usedInEmpty"))).toBeTruthy();
  });
});

describe("git, tamamla, dön: panel → karakter → panel", () => {
  /** Son `router.push` adresi. */
  const pushed = () => new URL(router.push.mock.calls.at(-1)![0] as string, "http://studio.test");
  const character = (state: StudioCharacter["state"]): StudioCharacter => ({ id: "mira", name: "Mira", state, usable: true, order: 0, image: "/c/mira.png" });
  const panel = (state: StudioCharacter["state"], picks?: string[]) =>
    renderIn(<PhotoPanel project="p1" projects={[{ id: "p1", name: "Evliya" }]} characters={[character(state)]} onStarted={vi.fn()} {...(picks ? { prefill: { picks } } : {})} />);
  const prompt = () => screen.getByLabelText("Ne görünsün?") as HTMLTextAreaElement;
  const checked = () => screen.getAllByRole("radio", { checked: true }).map((el) => el.textContent);
  /** Taslaktaki alanlar (yazım zamanı `at` panel alanı değildir). */
  const fields = () => (JSON.parse(localStorage.getItem("ys.draft.photo.p1")!) as { values: Record<string, unknown>; refs: string[] });
  const shown = () => ({ values: fields().values, refs: fields().refs, prompt: prompt().value, checked: checked(), mira: button(/^Mira/).getAttribute("aria-pressed") });

  it("dönüşte panel alanları bayt bayt aynı, karakter seçili", async () => {
    server();
    // 1. Panel: alanlar doldurulur, görünümleri eksik karakter seçilip tamamlamaya gidilir.
    const first = panel("incomplete");
    fireEvent.change(prompt(), { target: { value: "  Galata kulesi,\nakşam ışığı  " } });
    fireEvent.click(screen.getByRole("radio", { name: "Dikey" }));
    fireEvent.click(button(/^Mira/));
    const before = shown();
    expect(before.mira).toBe("true");
    await click(tr("common.characters.complete"));
    const toBuild = pushed();
    expect(toBuild.pathname).toBe("/characters/mira/build");
    first.unmount();

    // 2. Kurma ekranı: dönüş isteği adresten okunur, eksik görünümler istenir.
    const ret = readReturn(toBuild.searchParams)!;
    const second = renderIn(<BuildView build={build({ work: work({ gate: "views" }) })} step="views" ret={ret} />);
    fireEvent.click(button(new RegExp(`^${tr("character-build.preset.angles")}`)));
    await click(tr("character-build.bar.make", { n: 4 }));
    const toApproval = pushed();
    expect(toApproval.pathname).toBe("/characters/mira");
    second.unmount();

    // 3. Onay ekranı: onaylayınca panele dönülür.
    const third = renderIn(<LooksView build={build({ boxes: fixed([...ALL]), work: work({ gate: "review" }) })} ret={readReturn(toApproval.searchParams)!} />);
    await click(tr(`character-build.approveReturn.${returnKind(ret)}`));
    const back = pushed();
    expect(back.pathname + back.search).toBe("/?tool=photo&project=p1&characterId=mira");
    third.unmount();

    // 4. Panel adresteki karakterle yeniden açılır (`/?characterId=` → `prefill.picks`, pages.test).
    panel("ready", back.searchParams.getAll("characterId"));
    expect(shown()).toEqual(before);
    expect(prompt().value).toBe("  Galata kulesi,\nakşam ışığı  ");
  });
});

describe("07: uzun tarif", () => {
  it("uzun tarif kapalı başlar ve düğmeyle açılır; kısa tarifte düğme yoktur", () => {
    const long = "Uzun bir tarif. ".repeat(30);
    const first = renderIn(<LooksView build={build({ description: long })} />);
    const text = () => screen.getByText(long.trim(), { exact: false });
    expect(text().className).toContain("line-clamp-4");
    fireEvent.click(screen.getByRole("button", { name: tr("character-build.description.more") }));
    expect(text().className).not.toContain("line-clamp-4");
    expect(screen.getByRole("button", { name: tr("character-build.description.less") }).getAttribute("aria-expanded")).toBe("true");
    first.unmount();
    renderIn(<LooksView build={build({ description: "Kısa." })} />);
    expect(screen.queryByRole("button", { name: tr("character-build.description.more") })).toBeNull();
  });
});
