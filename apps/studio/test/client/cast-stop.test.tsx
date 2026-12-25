// @vitest-environment happy-dom
import type { AssetCheck } from "@ys/core";
import type { EpisodeState } from "@ys/pipeline/light";
import { act as reactAct, cleanup, fireEvent, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => <a href={href} {...rest}>{children}</a> }));

import { CastStop } from "../../src/app/videos/[id]/cast-stop.tsx";
import { blockingMembers, castMembers, otherChecks } from "../../src/lib/cast-members.ts";
import { LocaleProvider } from "../../src/app/locale-provider.tsx";
import { gateSentence } from "../../src/lib/gate-sentence.ts";
import type { EpisodeResponse } from "../../src/lib/types.ts";
import { en, makeData, makeEstimate, makeState, okAct, renderIn, row, tr } from "./fixtures.tsx";

afterEach(() => { cleanup(); vi.useRealTimers(); });

const script = {
  scenes: [
    { id: "s1", beatId: "b1", narration: "Sultan kahveyi yasaklar.", visualIntent: "", emotion: "", location: "Saray" },
    { id: "s2", beatId: "b2", narration: "Kahveci direnir.", visualIntent: "", emotion: "", location: "Kahvehane" },
  ],
};
const cast = {
  characters: [
    { id: "c1", name: "Sultan", kind: "person" as const, role: "hükümdar", visualDescription: "kaftanlı", scenes: ["s1"] },
    { id: "c2", name: "Kahveci", kind: "person" as const, role: "esnaf", visualDescription: "önlüklü", scenes: ["s2"] },
  ],
  locations: [{ id: "l1", name: "Kahvehane", visualDescription: "ahşap", scenes: ["s2"] }],
};
const svg = (key: string) => ({ key, mimeType: "image/svg+xml" });
const png = (key: string) => ({ key, mimeType: "image/png" });
const style = { pack: "flat-explainer", artStyle: "Düz", promptPrefix: "", negativeRules: [], palette: ["#101010", "#202020", "#303030"], lighting: "", lensLanguage: "" };

const check = (over: Partial<AssetCheck> & Pick<AssetCheck, "name">): AssetCheck => ({
  kind: "character", guess: "", recognizable: 8, passed: true, defects: [], attempts: 1, sources: [], refs: [], ...over,
});
const all = { c1: svg("c1.svg"), c2: svg("c2.svg"), l1: svg("l1.svg") };

function state(over: Partial<EpisodeState> = {}, input: Parameters<typeof makeState>[1] = {}) {
  return makeState(
    { script, cast, style, approvals: { script: "t" }, concept: { candidates: {}, selected: all }, ...over },
    { motionMode: "vector", ...input },
  );
}
const show = (s: EpisodeState, over: Partial<EpisodeResponse> = {}, act = okAct(), busy = false, locale: "tr" | "en" = "tr") => {
  const view = renderIn(<CastStop data={makeData(s, over)} busy={busy} act={act} projectId="p1" />, locale);
  return { act, view };
};
const click = async (element: Element) => reactAct(async () => void fireEvent.click(element));
const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
const card = (id: string) => within(document.querySelector<HTMLElement>(`[data-part="kadro-${id}"]`)!);
const dialog = () => within(screen.getByRole("dialog"));

describe("kadro kartlarının durumu", () => {
  it("seçili, kabul edilen, kalmayan, seçilecek, eksik ve sonra çizilecek", () => {
    const members = castMembers(state({
      cast: {
        characters: [...cast.characters, { id: "c3", name: "Kedi", kind: "animal" as const, role: "", visualDescription: "", scenes: [] }, { id: "c4", name: "Cezve", kind: "object" as const, role: "", visualDescription: "", scenes: ["s1"], reuse: "cezve" }],
        locations: cast.locations,
      },
      concept: { candidates: { c3: [svg("a.svg")] }, selected: { c1: svg("c1.svg"), c4: svg("c4.svg") } },
      figurePreviews: { "c4.svg": "c4.png" },
      cardCast: { c2: "kayit" },
      added: [{ id: "u1", kind: "thing", name: "Defter", description: "deri", sceneId: "s2" }],
      vectorProps: {
        u1: { description: "deri defter", kind: "prop", key: "u1.svg", name: "Defter" },
        c7: { description: "fincan" },
        c8: { description: "tepsi", rejected: true },
        c9: { description: "masa" },
        "p-at": { description: "at" },
      },
      assetChecks: {
        "c1.svg": check({ name: "Sultan", passed: true, override: { decision: "accepted", at: "t" } }),
        "u1.svg": check({ name: "Defter" }),
        "c2-kotu": check({ name: "Kahveci", passed: false, entityId: "c2", rejectedKey: "c2-en-iyi.svg" }),
        "c9-kotu": check({ name: "Masa", passed: false, entityId: "c9" }),
        "arka": check({ name: "Arka", passed: false }),
      },
    }));
    const by = Object.fromEntries(members.map((m) => [m.id, m]));
    expect(by.c1).toMatchObject({ status: "accepted", type: "person", scene: 1, checkKey: "c1.svg", image: { key: "c1.svg", vector: true } });
    expect(by.c2).toMatchObject({ status: "failed", checkKey: "c2-kotu", image: { key: "c2-en-iyi.svg" } });
    expect(by.c2!.origin).toBeUndefined();
    expect(by.c3).toMatchObject({ status: "choose", type: "animal" });
    expect(by.c3!.scene).toBeUndefined();
    expect(by.c4).toMatchObject({ status: "ok", type: "thing", origin: "library", image: { key: "c4.png", vector: true } });
    expect(by.l1).toMatchObject({ status: "missing", type: "place" });
    expect(by.u1).toMatchObject({ status: "ok", name: "Defter", origin: "added", scene: 2, checkKey: "u1.svg" });
    expect(by.c7).toMatchObject({ status: "later", name: "fincan" });
    expect(by.c8).toMatchObject({ status: "missing" });
    expect(by.c9).toMatchObject({ status: "failed", image: { key: "c9-kotu" } });
    expect(by["p-at"]).toBeUndefined();
    const s = state({ concept: { candidates: {}, selected: {} }, vectorProps: { c9: { description: "masa" } } });
    expect(blockingMembers(castMembers(s), s).map((m) => m.id)).toEqual(["c1", "c2", "l1"]);
    expect(otherChecks(state({ assetChecks: { a: check({ name: "A", passed: false }), b: check({ name: "B", passed: false, entityId: "c1" }), c: check({ name: "C" }) } }), castMembers(state())).map(([key]) => key)).toEqual(["a"]);
  });

  it("görsel modda kapı kaydı yoktur: adaylar seçilir ya da eksiktir", () => {
    const members = castMembers(state({ script: undefined, cardCast: { c1: "kart" }, concept: { candidates: {}, selected: { c1: png("c1.png") } } }, { motionMode: "mixed" }));
    expect(members.map((m) => m.status)).toEqual(["ok", "missing", "missing"]);
    expect(members[0]).toMatchObject({ image: { vector: false } });
    expect(members[0]!.origin).toBe("card");
    expect(members[0]!.scene).toBeUndefined();
  });

  it("tek neden cümlesi", () => {
    const say = (over: Partial<AssetCheck>) => gateSentence(tr, check({ name: "x", passed: false, ...over }));
    expect(say({ override: { decision: "rejected", note: "daha yaşlı", at: "t" } })).toBe("daha yaşlı");
    expect(say({ override: { decision: "rejected", at: "t" } })).toBe(tr("cast.reason.rejected"));
    expect(say({ recognizable: 2, guess: "kedi" })).toBe(tr("cast.reason.guess", { guess: "kedi" }));
    expect(say({ limbs: 3 })).toBe(tr("cast.reason.limbs"));
    expect(say({ floorReads: false, defects: ["upright rugs"] })).toBe(tr("cast.reason.floor"));
    expect(say({ recognizable: 2, defects: ["kulp yok"] })).toBe("kulp yok");
    expect(say({})).toBe(tr("cast.reason.other"));
  });
});

describe("Kadro durağı", () => {
  it("konsept yokken hazırla; iş sürerken bekleme; senaryo yokken düğme yok", async () => {
    const { act, view } = show(state({ concept: undefined }));
    await click(button(tr("cast.prepare")));
    expect(act).toHaveBeenCalledWith({ type: "regenerate-concept" });
    expect(screen.getByRole("heading", { name: tr("cast.approve.notReady") })).toBeTruthy();
    expect(screen.queryByText(tr("cast.approve.readyBody"))).toBeNull();
    expect(button(tr("cast.approve.button")).disabled).toBe(true);
    expect(button(tr("cast.add")).disabled).toBe(true);
    view.rerender(<CastStop data={makeData(state({ concept: undefined }))} busy act={act} />);
    expect(screen.getByText(tr("cast.preparing"))).toBeTruthy();
    view.rerender(<CastStop data={makeData(state({ concept: undefined, script: undefined }))} busy={false} act={act} />);
    expect(screen.queryByRole("button", { name: tr("cast.prepare") })).toBeNull();
  });

  it("geçen kartta ek bilgi yok; notla yeniden çizim yalnız o kartı gönderir", async () => {
    const { act } = show(state());
    const sultan = card("c1");
    expect(sultan.getByText(tr("cast.inScene", { kind: tr("cast.person"), n: 1 }))).toBeTruthy();
    expect(card("l1").getByText(tr("cast.inScene", { kind: tr("cast.place"), n: 2 }))).toBeTruthy();
    expect(sultan.queryByText(tr("cast.why"))).toBeNull();
    await click(sultan.getByRole("button", { name: tr("cast.redrawNote") }));
    expect((sultan.getByRole("button", { name: tr("cast.send") }) as HTMLButtonElement).disabled).toBe(true);
    await click(sultan.getByRole("button", { name: tr("cast.add.back") }));
    await click(sultan.getByRole("button", { name: tr("cast.redrawNote") }));
    fireEvent.change(sultan.getByLabelText(tr("cast.noteLabel")), { target: { value: " sakalsız " } });
    act.mockResolvedValueOnce(false);
    await click(sultan.getByRole("button", { name: tr("cast.send") }));
    expect(act).toHaveBeenLastCalledWith({ type: "redraw-cast", castId: "c1", note: "sakalsız" });
    expect(sultan.getByLabelText(tr("cast.noteLabel"))).toBeTruthy();
    await click(sultan.getByRole("button", { name: tr("cast.send") }));
    expect(sultan.queryByLabelText(tr("cast.noteLabel"))).toBeNull();
    expect(button(tr("cast.approve.button")).disabled).toBe(false);
    expect(screen.getByRole("heading", { name: tr("cast.approve.ready") })).toBeTruthy();
  });

  it("geçmeyen kart: tek cümle, yeniden çiz, yine de kullan ve neye bakarak çizdiği", async () => {
    const assetChecks = {
      "c2-kotu": check({
        name: "Kahveci", passed: false, entityId: "c2", recognizable: 3, fidelity: 4, limbs: 9, guess: "asker", attempts: 3, defects: ["önlük yok"], query: "Ottoman coffee",
        refs: ["r1.jpg", "r2.jpg"], sources: [{ title: "Gravür", url: "https://commons.example/1", license: "CC0" }, { title: "Minyatür", url: "https://commons.example/2" }],
        plan: { subject: "Kahveci", moved: ["cezve"], pose: "", silhouette: "", parts: [], cues: ["önlük"], avoid: [], referencesMatch: null, betterQuery: "" },
        override: { decision: "rejected" as const, note: "yaşlı olsun", at: "t" },
      }),
      "c1.svg": check({ name: "Sultan", refs: ["r3.jpg"], plan: { subject: "Sultan", moved: [], pose: "", silhouette: "", parts: [], cues: [], avoid: [], referencesMatch: null, betterQuery: "" } }),
    };
    const { act } = show(state({ assetChecks, concept: { candidates: {}, selected: { c1: svg("c1.svg"), l1: svg("l1.svg") } } }));
    const failed = card("c2");
    expect(failed.getByText("yaşlı olsun")).toBeTruthy();
    expect(screen.getByRole("heading", { name: tr("cast.approve.waiting", { n: 1 }) })).toBeTruthy();
    expect(screen.getByText(tr("cast.approve.failed", { names: "Kahveci" }))).toBeTruthy();
    expect(button(tr("cast.approve.button")).disabled).toBe(true);
    await click(failed.getByRole("button", { name: tr("cast.redraw") }));
    expect(act).toHaveBeenLastCalledWith({ type: "redraw-cast", castId: "c2" });
    await click(failed.getByRole("button", { name: tr("cast.useAnyway") }));
    expect(act).toHaveBeenLastCalledWith({ type: "accept-asset", key: "c2-kotu" });
    await click(failed.getByRole("button", { name: tr("cast.why") }));
    expect(failed.getByText(tr("gate.guess", { guess: "asker" }))).toBeTruthy();
    expect(failed.getByText(tr("gate.fidelity", { score: 4 })).className).toContain("text-kit-red");
    expect(failed.getByText(tr("gate.limbs", { score: 9 })).className).not.toContain("text-kit-red");
    expect(failed.getByText(tr("gate.planCues", { items: "önlük" }))).toBeTruthy();
    expect(failed.getByText(tr("gate.planMoved", { items: "cezve" }))).toBeTruthy();
    expect(failed.getByText(tr("gate.note", { note: "yaşlı olsun" }))).toBeTruthy();
    expect(failed.getByAltText("Gravür").getAttribute("src")).toBe("/api/assets/r1.jpg");
    expect(failed.getByText("Minyatür").getAttribute("href")).toBe("https://commons.example/2");
    expect(failed.getByText(/Ottoman coffee/)).toBeTruthy();
    await click(failed.getByRole("button", { name: tr("cast.why") }));
    expect(failed.queryByText(tr("gate.guess", { guess: "asker" }))).toBeNull();
    // Geçen kartın ayrıntısı "Değiştir" penceresinde durur.
    await click(card("c1").getByRole("button", { name: tr("cast.change") }));
    expect(dialog().getByText(tr("cast.nothingElse"))).toBeTruthy();
    expect(dialog().getByText(tr("gate.plan"))).toBeTruthy();
    expect(dialog().getByAltText("").getAttribute("src")).toBe("/api/assets/r3.jpg");
    await click(dialog().getByRole("button", { name: tr("common.close") }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("aday seçimi, eksik kart, sonra çizilecek eşya ve onayı kilitleyen neden", async () => {
    const s = state({ concept: { candidates: { c1: [svg("a.svg"), svg("b.svg")] }, selected: { l1: svg("l1.svg") } }, vectorProps: { c7: { description: "fincan", name: "Fincan" } } });
    const { act } = show(s);
    await click(card("c1").getByRole("button", { name: tr("cast.candidate", { name: "Sultan", n: 2 }) }));
    expect(act).toHaveBeenLastCalledWith({ type: "select", entityId: "c1", index: 1 });
    expect(card("c1").getByText(tr("cast.pick"))).toBeTruthy();
    expect(card("c1").queryByRole("button", { name: tr("cast.change") })).toBeNull();
    expect(card("c2").getByText(tr("cast.missing"))).toBeTruthy();
    await click(card("c2").getByRole("button", { name: tr("cast.redraw") }));
    expect(act).toHaveBeenLastCalledWith({ type: "redraw-cast", castId: "c2" });
    expect(card("c7").getByText(tr("cast.later"))).toBeTruthy();
    expect(card("c7").getByText(tr("cast.thing"))).toBeTruthy();
    expect(card("c7").queryByRole("button", { name: tr("cast.change") })).toBeNull();
    expect(screen.getByText(tr("cast.approve.missing", { names: "Sultan ve Kahveci" }))).toBeTruthy();
    expect(button(tr("cast.approve.button")).disabled).toBe(true);
  });

  it("kimlik kartlı karakterde not yok; eksik görünüm için dönüşlü bağlantı", () => {
    const s = state({ cardCast: { c1: "kayit" }, concept: { candidates: {}, selected: { c1: png("a.png"), c2: png("b.png"), l1: png("l.png") } } }, { motionMode: "mixed" });
    show(s, { castCards: { cards: { c1: { characterId: "kayit", name: "Sultan", shaky: true } }, options: [] } });
    const sultan = card("c1");
    expect(sultan.getByText(tr("cast.card"))).toBeTruthy();
    expect(sultan.queryByRole("button", { name: tr("cast.redrawNote") })).toBeNull();
    const href = sultan.getByRole("link", { name: tr("cast.completeViews") }).getAttribute("href")!;
    expect(href).toContain("/characters/kayit");
    expect(href).toContain("p1");
    expect(sultan.getByAltText("Sultan").className).toContain("object-cover");
  });

  it("Değiştir penceresi: öbür adaylar ve kütüphane (çizgi)", async () => {
    const library = [
      { id: "x1", key: "lib/x1.svg", name: "Hoca", description: "", artStyle: "", lineStyle: "flat", episodes: [], mascotOf: [] },
      { id: "x2", key: "b.svg", name: "Aynı", description: "", artStyle: "", lineStyle: "flat", episodes: [], mascotOf: [] },
    ];
    const { act } = show(state({ concept: { candidates: { c1: [svg("c1.svg"), svg("b.svg")] }, selected: all } }), { library });
    await click(card("c1").getByRole("button", { name: tr("cast.change") }));
    act.mockResolvedValueOnce(false);
    await click(dialog().getByRole("button", { name: tr("cast.candidate", { name: "Sultan", n: 2 }) }));
    expect(act).toHaveBeenLastCalledWith({ type: "select", entityId: "c1", index: 1 });
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(dialog().queryByText("Aynı")).toBeNull();
    await click(dialog().getByRole("button", { name: "Hoca" }));
    expect(act).toHaveBeenLastCalledWith({ type: "reuse-character", castId: "c1", key: "lib/x1.svg" });
    expect(screen.queryByRole("dialog")).toBeNull();
    // Mekânda kütüphane yok.
    await click(card("l1").getByRole("button", { name: tr("cast.change") }));
    expect(dialog().queryByText(tr("cast.fromLibrary"))).toBeNull();
  });

  it("Değiştir penceresi: kimlik kartlı karakterler (görsel mod), resimsiz olan da listelenir", async () => {
    const options = [{ id: "k1", name: "Ayşe", image: "ayse.png", shaky: false }, { id: "k2", name: "Veli", shaky: false }];
    const s = state({ concept: { candidates: {}, selected: { c1: png("a.png"), c2: png("b.png"), l1: png("l.png") } } }, { motionMode: "mixed" });
    const { act } = show(s, { castCards: { cards: {}, options } });
    await click(card("c1").getByRole("button", { name: tr("cast.change") }));
    expect(dialog().getAllByRole("presentation")).toHaveLength(1);
    await click(dialog().getByRole("button", { name: "Veli" }));
    expect(act).toHaveBeenLastCalledWith({ type: "reuse-character", castId: "c1", characterId: "k2" });
  });

  it("eksik bir şey ekle: senaryoda geçmeyen adda sorar, geçen adda doğrudan ekler", async () => {
    const { act } = show(state());
    await click(button(tr("cast.add")));
    const submit = () => fireEvent.submit(screen.getByRole("dialog").querySelector("form")!);
    await reactAct(async () => submit());
    expect(act).not.toHaveBeenCalled();
    fireEvent.change(dialog().getByLabelText(tr("cast.add.name")), { target: { value: "Defter" } });
    fireEvent.change(dialog().getByLabelText(tr("cast.add.description")), { target: { value: "deri kaplı" } });
    await click(dialog().getByRole("button", { name: tr("cast.add.submit") }));
    expect(dialog().getByRole("alert").textContent).toBe(tr("cast.add.notInScript", { name: "Defter" }));
    expect(act).not.toHaveBeenCalled();
    await click(dialog().getByRole("radio", { name: tr("cast.thing") }));
    expect(dialog().queryByRole("alert")).toBeNull();
    await click(dialog().getByRole("button", { name: tr("cast.add.submit") }));
    act.mockResolvedValueOnce(false);
    await click(dialog().getByRole("button", { name: tr("cast.add.anyway") }));
    expect(act).toHaveBeenLastCalledWith({ type: "add-cast", kind: "thing", name: "Defter", description: "deri kaplı" });
    fireEvent.change(dialog().getByLabelText(tr("cast.add.name")), { target: { value: "Saray" } });
    fireEvent.change(dialog().getByLabelText(tr("cast.add.name")), { target: { value: "Kahveci" } });
    await click(dialog().getByRole("radio", { name: tr("cast.place") }));
    await click(dialog().getByRole("button", { name: tr("cast.add.submit") }));
    expect(act).toHaveBeenLastCalledWith({ type: "add-cast", kind: "place", name: "Kahveci", description: "deri kaplı" });
    expect(screen.queryByRole("dialog")).toBeNull();
    await click(button(tr("cast.add")));
    await click(dialog().getByRole("button", { name: tr("cast.add.back") }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("kayıtlı karakter ekleme: çizgide kütüphane, görselde kimlik kartı, yoksa bilgi", async () => {
    const library = [{ id: "x1", key: "lib/x1.svg", name: "Hoca", description: "", artStyle: "", lineStyle: "flat", episodes: [], mascotOf: [] }];
    const open = async () => {
      await click(button(tr("cast.add")));
      await click(dialog().getByRole("radio", { name: tr("cast.add.saved") }));
    };
    const pick = async (value: string) => {
      fireEvent.change(dialog().getByLabelText(tr("cast.add.pickSaved")), { target: { value } });
      await click(dialog().getByRole("button", { name: tr("cast.add.submit") }));
      await click(dialog().getByRole("button", { name: tr("cast.add.anyway") }));
    };
    const vector = show(state(), { library });
    await open();
    await pick("lib/x1.svg");
    expect(vector.act).toHaveBeenLastCalledWith({ type: "add-cast", kind: "character", key: "lib/x1.svg" });
    cleanup();
    const raster = show(state({ cardCast: { c1: "k0" } }, { motionMode: "mixed" }), { castCards: { cards: {}, options: [{ id: "k0", name: "Eski", shaky: false }, { id: "k1", name: "Ayşe", shaky: false }] } });
    await open();
    expect(dialog().queryByRole("option", { name: "Eski" })).toBeNull();
    await pick("k1");
    expect(raster.act).toHaveBeenLastCalledWith({ type: "add-cast", kind: "character", characterId: "k1" });
    cleanup();
    show(state({ concept: { candidates: {}, selected: {} } }, { motionMode: "mixed" }));
    await open();
    expect(dialog().getByText(tr("cast.add.noSaved"))).toBeTruthy();
  });

  it("öbür çizimler ve deneme kareleri", async () => {
    const { act } = show(state({
      assetChecks: { arka: check({ name: "Arka sokak", passed: false, defects: ["boş"] }), iyi: check({ name: "İyi" }) },
      concept: { candidates: {}, selected: all, previews: [{ ...png("pv.png"), caption: "Deneme 1" }] },
    }));
    expect(screen.getByText(tr("cast.others", { n: 1 }))).toBeTruthy();
    expect(screen.getByText("Deneme 1")).toBeTruthy();
    await click(button(tr("cast.useAnyway")));
    expect(act).toHaveBeenLastCalledWith({ type: "accept-asset", key: "arka" });
  });

  it("kabul edilen kart sarı notla; kadrosu olmayan konseptte kart yok", () => {
    show(state({ assetChecks: { "c1.svg": check({ name: "Sultan", override: { decision: "accepted", at: "t" } }) } }));
    expect(card("c1").getByText(tr("cast.accepted")).className).toContain("text-kit-accent");
    const empty = state({ cast: undefined, script: undefined, concept: { candidates: {}, selected: {} } });
    expect(castMembers(empty)).toEqual([]);
    expect(blockingMembers([], empty)).toEqual([]);
  });

  it("eklenen kişi ve kabul edilen eşya", () => {
    const members = castMembers(state({
      cast: { characters: [...cast.characters, { id: "u1", name: "Imam", kind: "person" as const, role: "", visualDescription: "", scenes: [] }], locations: [] },
      added: [{ id: "u1", kind: "person", name: "Imam", description: "", sceneId: "s2" }],
      vectorProps: { c9: { description: "fincan", key: "f.svg" }, c8: { description: "tepsi", key: "t.svg" } },
      assetChecks: { "f.svg": check({ name: "Fincan", kind: "prop", override: { decision: "accepted", at: "t" } }) },
    }));
    expect(members.find((m) => m.id === "u1")).toMatchObject({ origin: "added", scene: 2 });
    expect(members.find((m) => m.id === "c9")).toMatchObject({ status: "accepted", checkKey: "f.svg" });
    expect(members.find((m) => m.id === "c8")).toMatchObject({ status: "ok" });
    expect(members.find((m) => m.id === "c8")!.check).toBeUndefined();
  });

  it("fiyat bildirmeyen satırda onay tutarı sayı uydurmaz; kayıt sürerken yazılan not korunur", async () => {
    vi.useFakeTimers();
    let done: (ok: boolean) => void = () => {};
    const act = vi.fn(() => new Promise<boolean>((resolve) => { done = resolve; }));
    const estimates = makeData(makeState()).estimates;
    estimates.mixed = makeEstimate("mixed", { rows: [row({ stage: "voice", costUsd: 0, priceKnown: false })] });
    renderIn(<CastStop data={makeData(mixed({}, { motionBrief: "a" }), { estimates })} busy={false} act={act} />);
    const approval = document.querySelector('[data-part="onay-karti"]')!;
    expect(approval.textContent).toContain("voice");
    expect(approval.textContent).not.toContain("$");
    const box = screen.getByLabelText(tr("look.motion.brief")) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "ab" } });
    await reactAct(async () => { await vi.advanceTimersByTimeAsync(700); });
    fireEvent.change(box, { target: { value: "abc" } });
    await reactAct(async () => done(true));
    expect(box.value).toBe("abc");
  });

  it("onaylı kadro kilitli; İngilizce", () => {
    const s = state({ approvals: { script: "t", concept: "t" }, assetChecks: { arka: check({ name: "Arka", passed: false, rejectedKey: "k.svg" }) } });
    show(s, {}, okAct(), false, "en");
    expect(screen.getByText(en("cast.approvedSub"))).toBeTruthy();
    expect(screen.getByRole("link", { name: en("cast.toPreview") }).getAttribute("href")).toContain("preview");
    for (const key of ["cast.change", "cast.redrawNote", "cast.add", "cast.useAnyway", "cast.approve.button"] as const) expect(screen.queryByRole("button", { name: en(key) })).toBeNull();
    expect(screen.getByRole("link", { name: en("cast.backToScript") })).toBeTruthy();
  });

  it("ses kotası yetmiyorsa onay kapalı ve neden yazılı; onay eylemi gönderilir", async () => {
    const quota = { providerId: "elevenlabs", needed: 5000, quota: { unit: "chars" as const, used: 9000, limit: 10_000 } };
    show(state(), { quota });
    expect(button(tr("cast.approve.button")).disabled).toBe(true);
    expect(screen.getByText(tr("cast.approve.quota"))).toBeTruthy();
    cleanup();
    const { act } = show(state(), { quota: { ...quota, needed: 10 } });
    await click(button(tr("cast.approve.button")));
    expect(act).toHaveBeenLastCalledWith({ type: "approve-concept" });
  });

  const withClips = (usd: number, priceKnown = true) => {
    const rows = [row({ stage: "voice", costUsd: 0.4 }), row({ stage: "clips", providerId: "fal:kling", quantity: 50, costUsd: usd, ...(priceKnown ? {} : { priceKnown: false }) })];
    const estimate = makeEstimate("mixed", { rows });
    return { animated: estimate, mixed: estimate, still: makeEstimate("still"), vector: makeEstimate("vector") };
  };
  const mixed = (over: Partial<EpisodeState> = {}, input = {}) =>
    state({ concept: { candidates: {}, selected: { c1: png("a.png"), c2: png("b.png"), l1: png("l.png") } }, ...over }, { motionMode: "mixed", ...input });

  it("hareket notu gecikmeyle kaydedilir; tutar ve klip notu tazelenir; onay bekleyen metni önce yazar", async () => {
    vi.useFakeTimers();
    const act = okAct();
    const data = () => makeData(mixed(), { estimates: withClips(2) });
    const view = renderIn(<CastStop data={data()} busy={false} act={act} />);
    expect(screen.queryByText(/en çok/)).toBeNull();
    await click(screen.getByRole("button", { expanded: false, name: new RegExp(tr("look.motion")) }));
    const box = screen.getByLabelText(tr("look.motion.brief"));
    fireEvent.change(box, { target: { value: "kamera" } });
    fireEvent.change(box, { target: { value: "kamera döner" } });
    expect(act).not.toHaveBeenCalled();
    expect(screen.getByText(tr("cast.approve.clips", { amount: "$2,00" }))).toBeTruthy();
    await reactAct(async () => { await vi.advanceTimersByTimeAsync(700); });
    expect(act).toHaveBeenCalledTimes(1);
    expect(act).toHaveBeenLastCalledWith({ type: "set-motion", motionMode: "mixed", motionBrief: "kamera döner" });
    view.rerender(<LocaleProvider locale="tr"><CastStop data={makeData(mixed({}, { motionBrief: "kamera döner" }), { estimates: withClips(3) })} busy={false} act={act} /></LocaleProvider>);
    expect(screen.getByText(tr("cast.approve.clips", { amount: "$3,00" }))).toBeTruthy();
    // Kayıtlı metne geri dönüldüyse yeniden gönderilmez.
    fireEvent.change(box, { target: { value: "kamera döner " } });
    await reactAct(async () => { await vi.advanceTimersByTimeAsync(700); });
    expect(act).toHaveBeenCalledTimes(1);
    fireEvent.change(box, { target: { value: "yeni not" } });
    await click(button(tr("cast.approve.button")));
    expect(act.mock.calls.slice(1).map(([a]) => a.type)).toEqual(["set-motion", "approve-concept"]);
  });

  it("not kaydedilemezse onaylanmaz; seçim değişince not birlikte gider; çıkarken bekleyen metin yazılır", async () => {
    vi.useFakeTimers();
    const act = okAct();
    const view = renderIn(<CastStop data={makeData(mixed({}, { motionBrief: "eski" }), { estimates: withClips(2, false) })} busy={false} act={act} />);
    expect(screen.getByText(tr("cast.approve.clipsUnknown"))).toBeTruthy();
    const box = screen.getByLabelText(tr("look.motion.brief"));
    fireEvent.change(box, { target: { value: "olmaz" } });
    act.mockResolvedValueOnce(false);
    await click(button(tr("cast.approve.button")));
    expect(act).toHaveBeenCalledTimes(1);
    await click(screen.getByRole("button", { expanded: false, name: new RegExp(tr("look.motion")) }));
    act.mockResolvedValueOnce(false);
    await click(screen.getByRole("radio", { name: new RegExp(tr("look.motion.still")) }));
    expect(act).toHaveBeenLastCalledWith({ type: "set-motion", motionMode: "still", motionBrief: "olmaz" });
    await click(screen.getByRole("radio", { name: new RegExp(tr("look.motion.animated")) }));
    expect(act).toHaveBeenLastCalledWith({ type: "set-motion", motionMode: "animated", motionBrief: "olmaz" });
    fireEvent.change(box, { target: { value: "son söz" } });
    view.unmount();
    expect(act).toHaveBeenLastCalledWith({ type: "set-motion", motionMode: "mixed", motionBrief: "son söz" });
  });

  it("hareketi dene: fiyat basmadan yazar, klip satırda oynar; fiyat bilinmiyorsa sayı yok", async () => {
    const { act } = show(mixed(), { estimates: withClips(2) });
    expect(screen.getByText(tr("cast.trialCost", { cost: "Yaklaşık $0,20" }))).toBeTruthy();
    await click(button(tr("cast.trialRun")));
    expect(act).toHaveBeenLastCalledWith({ type: "motion-trial" });
    await click(button(tr("cast.trialFrames")));
    expect(act).toHaveBeenLastCalledWith({ type: "preview" });
    expect(document.querySelector("video")).toBeNull();
    cleanup();
    show(mixed({ concept: { candidates: {}, selected: { c1: png("a.png"), c2: png("b.png"), l1: png("l.png") }, trial: { key: "t.mp4", mimeType: "video/mp4" } } }), { estimates: withClips(2, false) });
    expect(document.querySelector("video")!.getAttribute("src")).toBe("/api/assets/t.mp4");
    expect(document.querySelector('[data-part="hareket-dene"]')!.textContent).toContain("fal:kling");
    expect(document.querySelector('[data-part="hareket-dene"]')!.textContent).not.toContain("$");
  });

  it("klip servisi yoksa ya da sabit seçiliyse deneme yok; klip sayısı yoksa sayı yazılmaz", () => {
    const estimates = withClips(2);
    estimates.animated = makeEstimate("animated", { rows: [row({ stage: "clips", quantity: 0, costUsd: 0 })] });
    show(mixed(), { estimates });
    expect(document.querySelector('[data-part="hareket-dene"]')!.textContent).not.toContain("$");
    cleanup();
    estimates.animated = makeEstimate("animated", { rows: [row({ stage: "clips", quantity: 0, costUsd: 0, priceKnown: false, reason: "yok" })] });
    show(mixed(), { estimates });
    expect(screen.queryByText(tr("cast.trial"))).toBeNull();
    cleanup();
    show(state({}, { motionMode: "still" }), { estimates: { ...estimates, animated: undefined as never } });
    expect(screen.queryByText(tr("cast.trial"))).toBeNull();
  });

  it("görünüm değişimi sorar, sonra kadroyu baştan çizdirir", async () => {
    const { act } = show(state());
    const look = () => screen.getByLabelText(tr("cast.look")) as HTMLSelectElement;
    fireEvent.change(look(), { target: { value: "raster" } });
    await click(dialog().getByRole("button", { name: tr("cast.add.back") }));
    expect(act).not.toHaveBeenCalled();
    fireEvent.change(look(), { target: { value: "raster" } });
    await click(dialog().getByRole("button", { name: tr("cast.lookConfirm.yes") }));
    expect(act.mock.calls.map(([a]) => a)).toEqual([{ type: "set-motion", motionMode: "mixed" }, { type: "regenerate-concept" }]);
    fireEvent.change(look(), { target: { value: "drawing" } });
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.change(look(), { target: { value: "raster" } });
    await click(dialog().getByRole("button", { name: tr("common.close") }));
    expect(screen.queryByRole("dialog")).toBeNull();
    cleanup();
    const raster = show(mixed());
    fireEvent.change(look(), { target: { value: "drawing" } });
    raster.act.mockResolvedValueOnce(false);
    await click(dialog().getByRole("button", { name: tr("cast.lookConfirm.yes") }));
    expect(raster.act.mock.calls.map(([a]) => a)).toEqual([{ type: "set-motion", motionMode: "vector" }]);
  });

  it("gerçeğe bakarak çiz yalnız çizgide; kendi stilinde örnek resim yok", async () => {
    const { act } = show(state({ style: { ...style, pack: undefined, palette: [] as unknown as string[] } }, { realism: false, stylePack: "custom" }));
    expect(screen.getByText(tr("cast.ownStyle"))).toBeTruthy();
    expect(document.querySelector('[data-part="stil-karti"] img')).toBeNull();
    const realism = screen.getByRole("switch", { name: tr("cast.realism") });
    expect(realism.getAttribute("aria-checked")).toBe("false");
    await click(realism);
    expect(act).toHaveBeenLastCalledWith({ type: "set-realism", enabled: true });
    cleanup();
    // Paketin örnek resmi yoksa istek de atılmaz (yoksa her açılışta 404 olurdu).
    show(state({ style: undefined }, { stylePack: "flat-explainer" }));
    expect(document.querySelector('[data-part="stil-karti"] img')).toBeNull();
    cleanup();
    show(state({ style: undefined }, { stylePack: "flat-explainer" }), { styleSample: "library/oda.svg" });
    const sample = document.querySelector<HTMLImageElement>('[data-part="stil-karti"] img')!;
    expect(sample.getAttribute("src")).toBe("/api/styles/flat-explainer/sample?kind=background&v=library%2Foda.svg");
    fireEvent.error(sample);
    expect(sample.hidden).toBe(true);
  });
});
