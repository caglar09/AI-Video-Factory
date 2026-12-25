// @vitest-environment happy-dom
import type { EpisodeState } from "@ys/pipeline/light";
import { act as reactAct, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
// "Sesi değiştir" bölümü kendi testindedir (voice-change.test.tsx); burada yalnız yeri.
vi.mock("../../src/app/videos/[id]/voice-change", async (original) => ({ ...(await original<Record<string, unknown>>()), VoiceChange: () => <div data-voice-change="" /> }));

import { LocaleProvider } from "../../src/app/locale-provider.tsx";
import { EditStop } from "../../src/app/videos/[id]/edit-stop.tsx";
import { tabsOf, TABS } from "../../src/app/episodes/[id]/parts.tsx";
import { frameFor, freshId, PLAN_LIMIT } from "../../src/lib/footage-plan.ts";
import { en, json, makeData, makeState, okAct, renderIn, tr } from "./fixtures.tsx";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const footage = {
  sources: [
    { id: "f1", key: "k/f1.mp4", name: "yol.mp4", ext: "mp4", kind: "video" as const, durationMs: 20000, width: 1920, height: 1080, audio: true },
    { id: "f2", key: "k/f2.jpg", name: "foto.jpg", ext: "jpg", kind: "image" as const, durationMs: 0, width: 800, height: 600, audio: false },
  ],
  narration: true,
  transcribe: true,
  texts: [],
};
const plan = {
  title: "Gezi",
  beats: [
    { id: "b1", narration: "Yola çıktık.", mood: "warm" as const, segments: [
      { source: "f1", fromMs: 1000, toMs: 4000, focusX: 0.3, fit: "cover" as const, audio: "ambient" as const, why: "yol" },
      { source: "f2", fromMs: 0, toMs: 2000, focusX: 0.5, fit: "contain" as const, audio: "mute" as const, why: "foto" },
    ] },
    { id: "b2", narration: "", mood: "night" as const, segments: [{ source: "f9", fromMs: 0, toMs: 2000, focusX: 0.5, fit: "cover" as const, audio: "original" as const, why: "" }] },
  ],
  overlays: [{ text: "Kanca", style: "hook" as const, beat: "b1", position: "top" as const }],
};
const scan = { f1: { frames: [{ atMs: 1000, key: "fr/f1-1000.jpg" }, { atMs: 3000, key: "fr/f1-3000.jpg" }] }, f2: { frames: [{ atMs: 0, key: "fr/f2-0.jpg" }] } };
const script = { scenes: plan.beats.map((b) => ({ id: b.id, beatId: b.id, narration: b.narration, visualIntent: "", emotion: b.mood, location: "" })) };
const cuts = [
  { id: "b1-sh1", beat: "b1", source: "f1", kind: "video" as const, fromMs: 1000, toMs: 4000, speed: 0.75, holdMs: 1200, startMs: 0, durMs: 5200, focusX: 0.3, fit: "cover" as const, audio: "ambient" as const, why: "yol" },
];
type Sent = { type: string; plan: { beats: { id: string; narration: string; mood: string; segments: { source: string; fromMs: number; toMs: number; focusX: number; fit: string; audio: string }[] }[]; overlays: { text: string; style: string; beat: string; position: string }[] } };

const state = (over: Partial<EpisodeState> = {}, input: object = {}) =>
  makeState({ script, footagePlan: plan, footageScan: scan, ...over } as Partial<EpisodeState>, { footage, width: 1080, height: 1920, ...input });
const view = (s: EpisodeState, props: { busy?: boolean; act?: ReturnType<typeof okAct>; focusScene?: string } = {}, locale: "tr" | "en" = "tr") =>
  renderIn(<EditStop data={makeData(s)} busy={props.busy ?? false} act={props.act ?? okAct()} focusScene={props.focusScene} />, locale);

const rows = () => [...document.querySelectorAll<HTMLElement>("li[data-beat]")];
const order = () => rows().map((r) => r.dataset.beat);
const openRow = (i: number) => fireEvent.click(within(rows()[i]!).getByRole("button", { name: /^(Parçalar|Parts)/ }));
const label = (key: Parameters<typeof tr>[0]) => screen.getAllByLabelText(tr(key)) as HTMLInputElement[];
const approve = () => screen.getByRole("button", { name: tr("other-stops.edit.approve") }) as HTMLButtonElement;
const save = () => reactAct(async () => void fireEvent.click(screen.getByRole("button", { name: tr("footage.edit.save") })));
const sent = (act: ReturnType<typeof okAct>) => act.mock.calls.at(-1)![0] as unknown as Sent;

/** Anlatım önizleme ucunun sahtesi: gönderilen metni kabul eder. */
function mockEdits(before: () => string = () => "Yola çıktık.") {
  const bodies: Record<string, unknown>[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    bodies.push(body);
    return json({ changed: true, before: before(), after: body.narration, fingerprint: "fp" });
  }));
  return bodies;
}

describe("kurgu yardımcıları", () => {
  it("en yakın taranmış kare; taslak kimliği çakışmaz; footage bölümünde konsept sekmesi yok", () => {
    expect(frameFor(scan, "f1", 2500, 4000)).toBe("fr/f1-3000.jpg");
    expect(frameFor(scan, "f1", 0, 1000)).toBe("fr/f1-1000.jpg");
    expect(frameFor(scan, "f9", 0, 1000)).toBeUndefined();
    expect(frameFor(undefined, "f1", 0, 1000)).toBeUndefined();
    expect(freshId({ beats: [{ id: "new2" }] })).toBe("new3");
    expect(freshId({ beats: [] })).toBe("new1");
    expect(tabsOf(makeState())).toEqual(TABS);
    expect(tabsOf(state())).toEqual(["overview", "script", "shots", "costs", "activity"]);
  });
});

describe("Kurgu durağı", () => {
  it("satır: kare, anlatım, süre; satıra tıklayınca parça şeridi açılır ve kapanır", () => {
    view(state({ footageCuts: cuts }));
    expect(rows()[0]!.querySelector("img")!.getAttribute("src")).toBe("/api/assets/fr/f1-3000.jpg");
    expect((rows()[0]!.querySelector("img") as HTMLImageElement).style.objectPosition).toBe("30% 50%");
    expect(rows()[1]!.querySelector("img")).toBeNull();
    // Zamanlanmış sahnede gerçek süre, ötekinde parçaların toplamı.
    expect(rows()[0]!.textContent).toContain(tr("other-stops.seconds", { n: "5.2" }));
    expect(rows()[1]!.textContent).toContain(tr("other-stops.seconds", { n: "2.0" }));
    expect(screen.getByText(tr("other-stops.edit.stats", { n: 2, sec: 7, target: 180 }))).toBeTruthy();
    expect(document.querySelector("[data-part=parca-seridi]")).toBeNull();
    fireEvent.click(rows()[0]!.querySelector("[data-part=tutamac]") ?? rows()[0]!.firstElementChild!);
    expect(rows()[0]!.querySelectorAll("[data-segment]")).toHaveLength(2);
    // Alan içinde tıklamak satırı kapatmaz.
    fireEvent.click(within(rows()[0]!).getByRole("textbox", { name: tr("edit.narration", { scene: 1 }) }));
    expect(document.querySelector("[data-part=parca-seridi]")).toBeTruthy();
    openRow(0);
    expect(document.querySelector("[data-part=parca-seridi]")).toBeNull();
  });

  it("onaylı kurgu salt okunur; önizlemeye bağlanır ve yeniden açılabilir", () => {
    const act = okAct();
    view(state({ footageCuts: cuts, approvals: { script: "t" }, footageCheck: { "b1-sh1": { verdict: "ok", evidence: "fine" } } }), { act });
    expect(screen.getByText(tr("other-stops.edit.locked"))).toBeTruthy();
    expect(screen.queryByRole("button", { name: tr("other-stops.edit.approve") })).toBeNull();
    expect(screen.getByRole("link", { name: tr("other-stops.toPreview") }).getAttribute("href")).toContain("/preview");
    fireEvent.click(screen.getByRole("button", { name: tr("other-stops.edit.reopen") }));
    expect(act).toHaveBeenCalledWith({ type: "revoke-script" });
    expect(screen.queryByLabelText(tr("footage.edit.text"))).toBeNull();
    expect(document.querySelector('[data-overlay-item="hook"]')!.textContent).toContain("Kanca");
    openRow(0);
    const strip = document.querySelector("[data-part=parca-seridi]") as HTMLElement;
    expect(within(strip).queryByRole("combobox")).toBeNull();
    expect(strip.textContent).toContain(tr("footage.mood.warm"));
    const first = strip.querySelector('[data-segment="b1-1"]') as HTMLElement;
    expect(first.textContent).toContain(tr("footage.plan.range", { from: "1.0", to: "4.0" }));
    expect(first.textContent).toContain("×0.75");
    expect(first.textContent).toContain(tr("footage.plan.hold", { sec: "1.2" }));
    expect(first.textContent).toContain(tr("footage.fit.cover"));
    expect(first.textContent).toContain(tr("footage.audio.ambient"));
    expect(first.querySelector("[data-check]")).toBeNull();
    const still = strip.querySelector('[data-segment="b1-2"]') as HTMLElement;
    expect(still.textContent).toContain(tr("footage.plan.still", { sec: "2.0" }));
    expect(still.textContent).toContain(tr("footage.audio.mute"));
    openRow(1);
    // Kaynağı bilinmeyen parça: kare yerine boş kutu, kimliği.
    const lost = document.querySelector('[data-segment="b2-1"]') as HTMLElement;
    expect(lost.querySelector("img")).toBeNull();
    expect(lost.textContent).toContain("f9");
    expect(rows()[1]!.textContent).toContain(tr("footage.plan.noNarration"));
    cleanup();
    view(state({ approvals: { script: "t", concept: "t" } }));
    expect(screen.getByText(tr("other-stops.edit.approved"))).toBeTruthy();
    expect(screen.queryByRole("button", { name: tr("other-stops.edit.reopen") })).toBeNull();
  });

  it("bütün alanlar düzenlenir; kayıt eski düzenleyicinin isteğiyle gider; kaydedilmeden onay sebebiyle kapalı", async () => {
    const act = okAct();
    view(state({ footageCuts: cuts }), { act });
    openRow(0);
    expect(approve().disabled).toBe(false);
    expect(screen.queryByText(tr("other-stops.edit.unsavedCard"))).toBeNull();
    fireEvent.change(label("footage.edit.from")[0]!, { target: { value: "1.5" } });
    fireEvent.change(label("footage.edit.to")[0]!, { target: { value: "3" } });
    fireEvent.change(label("footage.edit.seconds")[0]!, { target: { value: "2.5" } });
    fireEvent.change(label("footage.edit.focus")[0]!, { target: { value: "0.8" } });
    fireEvent.change(label("footage.edit.fit")[0]!, { target: { value: "contain" } });
    fireEvent.change(label("footage.edit.audio")[0]!, { target: { value: "original" } });
    expect(label("footage.edit.audio")[1]!.disabled).toBe(true);
    fireEvent.change(label("footage.edit.mood")[0]!, { target: { value: "dramatic" } });
    // Zamanlama taslakta geçersiz: süre parçalardan.
    expect(rows()[0]!.textContent).not.toContain(tr("other-stops.seconds", { n: "5.2" }));
    expect(screen.getByText(tr("other-stops.edit.unsavedCard"))).toBeTruthy();
    expect(approve().disabled).toBe(true);
    expect(screen.getByText(tr("other-stops.unsaved"))).toBeTruthy();
    fireEvent.change(label("footage.edit.text")[0]!, { target: { value: "Yeni kanca" } });
    fireEvent.change(label("footage.edit.style")[0]!, { target: { value: "title" } });
    fireEvent.change(label("footage.edit.position")[0]!, { target: { value: "center" } });
    fireEvent.change(label("footage.edit.beat")[0]!, { target: { value: "b2" } });
    await save();
    expect(sent(act).type).toBe("edit-footage");
    expect(sent(act).plan.beats.map((b) => b.id)).toEqual(["b1", "b2"]);
    expect(sent(act).plan.beats[0]).toMatchObject({ mood: "dramatic", segments: [{ fromMs: 1500, toMs: 3000, focusX: 0.8, fit: "contain", audio: "original" }, { toMs: 2500 }] });
    expect(sent(act).plan.overlays).toEqual([{ text: "Yeni kanca", style: "title", beat: "b2", position: "center" }]);
    // Kabul edilen kayıttan sonra taslak sunucudaki kurguya döner.
    expect(screen.queryByText(tr("other-stops.edit.unsavedCard"))).toBeNull();
    // Geri al taslağı bırakır; reddedilen kayıtta taslak durur.
    fireEvent.click(screen.getByLabelText(tr("footage.edit.textRemove")));
    expect(screen.queryByLabelText(tr("footage.edit.text"))).toBeNull();
    act.mockResolvedValueOnce(false);
    await save();
    expect(screen.getByText(tr("other-stops.edit.unsavedCard"))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: tr("footage.edit.reset") }));
    expect(screen.getByLabelText(tr("footage.edit.text"))).toBeTruthy();
  });

  it("parça, sahne ve yazı eklenir; kaynak değişir (resimde aralık ve ses sıfırlanır); yeni sahneye anlatım yazılır", async () => {
    const act = okAct();
    view(state(), { act });
    openRow(0);
    fireEvent.click(screen.getByRole("button", { name: tr("footage.edit.addPart") }));
    expect(rows()[0]!.querySelectorAll("[data-segment]")).toHaveLength(3);
    fireEvent.change(label("footage.edit.source")[2]!, { target: { value: "f2" } });
    fireEvent.change(label("footage.edit.source")[0]!, { target: { value: "f1" } });
    fireEvent.click(screen.getByRole("button", { name: tr("footage.edit.addBeat") }));
    // Yeni sahne açık gelir.
    expect(rows()[2]!.querySelectorAll("[data-segment]")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: tr("footage.edit.addText") }));
    const boxes = label("footage.edit.narration") as unknown as HTMLTextAreaElement[];
    expect(boxes).toHaveLength(2);
    fireEvent.change(boxes[0]!, { target: { value: "Konuşmanın üstüne" } });
    await save();
    expect(sent(act).plan.beats.map((b) => b.id)).toEqual(["b1", "b2", "new3"]);
    expect(sent(act).plan.beats[0]!.segments[2]).toMatchObject({ source: "f2", fromMs: 0, toMs: 3000, audio: "mute" });
    expect(sent(act).plan.beats[1]!.narration).toBe("Konuşmanın üstüne");
    expect(sent(act).plan.beats[2]!.segments).toEqual([{ source: "f1", fromMs: 0, toMs: 3000, focusX: 0.5, fit: "cover", audio: "mute", why: "" }]);
    expect(sent(act).plan.overlays.at(-1)).toEqual({ text: "", style: "label", beat: "b1", position: "top" });
  });

  it("sınırda ekleme kilitli; resim kaynaklı ilk parça; anlatım kapalıysa anlatım yazılmaz ve ses seçilmez", () => {
    const imageFirst = { ...footage, sources: [footage.sources[1]!, footage.sources[0]!], narration: false };
    const full = { ...plan, beats: Array.from({ length: PLAN_LIMIT.beats }, (_, i) => ({ ...plan.beats[0]!, id: "b" + (i + 1), segments: Array.from({ length: PLAN_LIMIT.segments }, () => plan.beats[0]!.segments[0]!) })), overlays: Array.from({ length: PLAN_LIMIT.overlays }, () => plan.overlays[0]!) };
    view(state({ footagePlan: full } as Partial<EpisodeState>, { footage: imageFirst }));
    openRow(0);
    for (const key of ["footage.edit.addBeat", "footage.edit.addText", "footage.edit.addPart"] as const) expect((screen.getByRole("button", { name: tr(key) }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    view(state({}, { footage: imageFirst }));
    expect(screen.queryByLabelText(tr("footage.edit.narration"))).toBeNull();
    expect(document.querySelector("[data-voice-change]")).toBeNull();
    expect(screen.queryByText(tr("other-stops.audit"))).toBeNull();
    openRow(0);
    fireEvent.click(screen.getByRole("button", { name: tr("footage.edit.addPart") }));
    expect(rows()[0]!.querySelectorAll("[data-segment]")).toHaveLength(3);
  });

  it("sahne silinince yazıları da gider; son sahne ve tek parça silinemez", () => {
    view(state());
    openRow(1);
    expect(label("footage.edit.remove")[0]!.disabled).toBe(true);
    openRow(0);
    fireEvent.click(label("footage.edit.remove")[1]!);
    expect(rows()[0]!.querySelectorAll("[data-segment]")).toHaveLength(1);
    fireEvent.click(label("footage.edit.beatRemove")[0]!);
    expect(screen.queryByLabelText(tr("footage.edit.text"))).toBeNull();
    openRow(0);
    expect(label("footage.edit.beatRemove")[0]!.disabled).toBe(true);
  });

  it("klavye sıralaması: ok düğmesi sahneyi ve parçayı taşır, odak taşınanın üstünde kalır", () => {
    view(state());
    const down = () => within(rows()[0]!).getByRole("button", { name: tr("footage.edit.beatDown") });
    down().focus();
    fireEvent.click(down());
    expect(order()).toEqual(["b2", "b1"]);
    // Sona gelen sahnede aşağı kapalı: odak yukarıda.
    expect(document.activeElement).toBe(within(rows()[1]!).getByRole("button", { name: tr("footage.edit.beatUp") }));
    fireEvent.click(document.activeElement!);
    expect(order()).toEqual(["b1", "b2"]);
    expect(document.activeElement).toBe(down());
    openRow(0);
    const segment = (i: number) => rows()[0]!.querySelectorAll<HTMLElement>("[data-segment]")[i]!;
    fireEvent.click(within(segment(0)).getByRole("button", { name: tr("footage.edit.right") }));
    expect(segment(1).textContent).toContain("yol.mp4");
    expect(document.activeElement).toBe(within(segment(1)).getByRole("button", { name: tr("footage.edit.left") }));
    fireEvent.click(document.activeElement!);
    expect(segment(0).textContent).toContain("yol.mp4");
    expect(document.activeElement).toBe(within(segment(0)).getByRole("button", { name: tr("footage.edit.right") }));
  });

  it("tutamaçlar: başlangıç ve bitiş kaydırılır, arada en az 0,8 sn kalır; tam değer sayıdan yazılır", async () => {
    const act = okAct();
    view(state(), { act });
    openRow(0);
    const start = () => screen.getByLabelText(tr("other-stops.edit.start")) as HTMLInputElement;
    const end = () => screen.getByLabelText(tr("other-stops.edit.end")) as HTMLInputElement;
    // Resimde tutamaç yok.
    expect(document.querySelectorAll("[data-part=tutamaclar]")).toHaveLength(1);
    expect(start().max).toBe("20");
    fireEvent.change(start(), { target: { value: "2" } });
    expect(start().value).toBe("2");
    fireEvent.change(start(), { target: { value: "9" } });
    expect(start().value).toBe("3.2");
    fireEvent.change(end(), { target: { value: "1" } });
    expect(end().value).toBe("4");
    fireEvent.change(end(), { target: { value: "8.5" } });
    expect(screen.getByText(tr("other-stops.edit.length", { sec: "5.3" }))).toBeTruthy();
    await save();
    expect(sent(act).plan.beats[0]!.segments[0]).toMatchObject({ fromMs: 3200, toMs: 8500 });
  });

  it("sürükle bırak: sahneler ve aynı sahnenin parçaları yer değiştirir", () => {
    view(state());
    const grip = (name: string) => screen.getByTitle(name);
    // Sürükleme yokken bırakma bir şey yapmaz.
    fireEvent.drop(rows()[1]!);
    expect(order()).toEqual(["b1", "b2"]);
    fireEvent.dragStart(grip(tr("other-stops.edit.drag", { n: 1 })), { dataTransfer: { setData: vi.fn() } });
    expect(fireEvent.dragOver(rows()[1]!)).toBe(false);
    fireEvent.drop(rows()[1]!);
    expect(order()).toEqual(["b2", "b1"]);
    openRow(1);
    const segments = () => [...rows()[1]!.querySelectorAll<HTMLElement>("[data-segment]")];
    fireEvent.drop(segments()[0]!);
    fireEvent.dragStart(grip(tr("other-stops.edit.dragPart", { n: 1 })));
    // Parça sürüklerken sahne satırı hedef değil.
    expect(fireEvent.dragOver(rows()[0]!)).toBe(true);
    fireEvent.drop(rows()[0]!);
    expect(order()).toEqual(["b2", "b1"]);
    expect(fireEvent.dragOver(segments()[1]!)).toBe(false);
    fireEvent.drop(segments()[1]!);
    expect(segments()[1]!.textContent).toContain("yol.mp4");
    // Sahne sürüklerken parça hedef değil.
    // Sahne parçanın üstüne bırakılınca satırı hedef alır.
    fireEvent.dragStart(grip(tr("other-stops.edit.drag", { n: 1 })));
    expect(fireEvent.dragOver(segments()[0]!)).toBe(false);
    fireEvent.drop(segments()[0]!);
    expect(order()).toEqual(["b1", "b2"]);
  });

  it("kayıtlı anlatım yerinde kaydedilir ve geri alınır; kurgu taslağı anlatım kaydında korunur", async () => {
    const act = okAct();
    const bodies = mockEdits();
    const start = state({ narrationEdit: { sceneId: "b1", id: "e1", at: "t" } } as Partial<EpisodeState>);
    const screenView = view(start, { act });
    fireEvent.click(screen.getByRole("button", { name: tr("common.undo") }));
    await vi.waitFor(() => expect(act).toHaveBeenCalledWith({ type: "undo-narration-edit", editId: "e1", fingerprint: "fp" }));
    openRow(0);
    fireEvent.change(label("footage.edit.mood")[0]!, { target: { value: "cool" } });
    const box = screen.getByRole("textbox", { name: tr("edit.narration", { scene: 1 }) });
    fireEvent.change(box, { target: { value: "Yeni cümle." } });
    expect(approve().disabled).toBe(true);
    await reactAct(async () => void fireEvent.click(screen.getByRole("button", { name: tr("common.save") })));
    expect(bodies.at(-1)).toMatchObject({ type: "preview", sceneId: "b1", narration: "Yeni cümle." });
    expect(act).toHaveBeenCalledWith({ type: "edit-narration", sceneId: "b1", narration: "Yeni cümle.", fingerprint: "fp" }, expect.any(Function));
    // Sunucudaki anlatım değişti: kurgu taslağı (hava) durur.
    const next = state({ footagePlan: { ...plan, beats: [{ ...plan.beats[0]!, narration: "Yeni cümle." }, plan.beats[1]!] }, script: { scenes: [{ ...script.scenes[0]!, narration: "Yeni cümle." }, script.scenes[1]!] } } as Partial<EpisodeState>);
    screenView.rerender(<LocaleProvider locale="tr"><EditStop data={makeData(next)} busy={false} act={act} /></LocaleProvider>);
    expect((label("footage.edit.mood")[0] as unknown as HTMLSelectElement).value).toBe("cool");
  });

  it("Kurguyu kaydet önce kaydedilmemiş anlatımı yazar; okunamayan kayıtta sebep görünür", async () => {
    const act = okAct();
    mockEdits();
    view(state(), { act });
    fireEvent.change(screen.getByRole("textbox", { name: tr("edit.narration", { scene: 1 }) }), { target: { value: "Önce bu." } });
    openRow(0);
    fireEvent.change(label("footage.edit.mood")[0]!, { target: { value: "day" } });
    await save();
    expect(act.mock.calls.map((c) => c[0].type)).toEqual(["edit-narration", "edit-footage"]);
    cleanup();
    mockEdits(() => "Başka oturumun metni.");
    const narrated = state({ narrationEdit: { sceneId: "b1", id: "e1", at: "t" } } as Partial<EpisodeState>);
    view(narrated, { act });
    fireEvent.change(screen.getByRole("textbox", { name: tr("edit.narration", { scene: 1 }) }), { target: { value: "Eskisinin üstüne" } });
    openRow(0);
    fireEvent.change(label("footage.edit.mood")[0]!, { target: { value: "day" } });
    await save();
    expect(screen.getAllByRole("alert").at(-1)!.textContent).toBe(tr("video-stops.script.changed"));
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "geri alınamaz" }, 409)));
    fireEvent.change(screen.getByRole("textbox", { name: tr("edit.narration", { scene: 1 }) }), { target: { value: plan.beats[0]!.narration } });
    await reactAct(async () => void fireEvent.click(screen.getByRole("button", { name: tr("common.undo") })));
    expect(screen.getByRole("alert").textContent).toBe("geri alınamaz");
  });

  it("kadraj denetimi parça kartında: düzeltildi, boş kare, özne kesik", () => {
    const more = [
      cuts[0]!,
      { ...cuts[0]!, id: "b1-sh2", source: "f2", kind: "image" as const, speed: 1, holdMs: 0, startMs: 5200, durMs: 2000, audio: "mute" as const },
      { ...cuts[0]!, id: "b2-sh1", beat: "b2", source: "f9", speed: 1, holdMs: 0, startMs: 7200, audio: "original" as const },
    ];
    const footageCheck = {
      "b1-sh1": { verdict: "subject_cut" as const, evidence: "face cut", fixed: { focusX: 0.9, fit: "cover" as const } },
      "b1-sh2": { verdict: "empty" as const, evidence: "black" },
      "b2-sh1": { verdict: "subject_cut" as const, evidence: "edge" },
    };
    view(state({ footageCuts: more, footageCheck, approvals: { script: "t" } }));
    openRow(0);
    const badge = (id: string) => document.querySelector(`[data-segment="${id}"] [data-check]`) as HTMLElement;
    expect(badge("b1-1").textContent).toBe(tr("footage.check.fixed"));
    expect(badge("b1-1").title).toBe("face cut");
    expect(badge("b1-2").textContent).toBe(tr("footage.check.empty"));
    openRow(1);
    expect(badge("b2-1").textContent).toBe(tr("footage.check.cut"));
  });

  it("onay kurguyu onaylar; yazısız plan; senaryoda olmayan sahne anlatımı plandan gelir; İngilizce", () => {
    const act = okAct();
    view(state({ footagePlan: { ...plan, overlays: [] }, script: { scenes: [] } } as unknown as Partial<EpisodeState>), { act }, "en");
    expect(screen.queryByRole("list", { name: en("footage.plan.overlays") })).toBeNull();
    expect((screen.getByRole("textbox", { name: en("edit.narration", { scene: 1 }) }) as HTMLTextAreaElement).value).toBe("Yola çıktık.");
    fireEvent.click(screen.getByRole("button", { name: en("other-stops.edit.approve") }));
    expect(act).toHaveBeenCalledWith({ type: "approve-script" });
  });

  it("kurgu yokken bilgi; iş sürerken düzenleme yok; ses bölümü seslendirmeden sonra da durur", () => {
    view(state({ footagePlan: undefined }));
    expect(screen.getByText(tr("other-stops.edit.none"))).toBeTruthy();
    expect(screen.queryByRole("button", { name: tr("other-stops.edit.approve") })).toBeNull();
    cleanup();
    view(state({ footagePlan: undefined }), { busy: true });
    expect(screen.getByText(tr("other-stops.edit.writing"))).toBeTruthy();
    cleanup();
    view(state({ done: { voice: "t" } } as Partial<EpisodeState>), { busy: true });
    expect(screen.queryByRole("button", { name: tr("footage.edit.addBeat") })).toBeNull();
    expect(document.querySelector("[data-voice-change]")).toBeTruthy();
    expect(approve().disabled).toBe(true);
  });

  it("senaryoda göster: istenen sahne açılır ve odaklanır", () => {
    view(state(), { focusScene: "b2" });
    expect(document.activeElement).toBe(rows()[1]);
    expect(rows()[1]!.querySelector("[data-part=parca-seridi]")).toBeTruthy();
    cleanup();
    view(state(), { focusScene: "yok" });
    expect(document.querySelector("[data-part=parca-seridi]")).toBeNull();
  });
});
