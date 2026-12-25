// @vitest-environment happy-dom
import type { MotionFilm, MotionScene } from "@ys/core";
import type { EpisodeState } from "@ys/pipeline/light";
import { act as reactAct, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
// "Sesi değiştir" bölümü kendi testindedir (voice-change.test.tsx); burada yalnız yeri.
vi.mock("../../src/app/videos/[id]/voice-change", async (original) => ({ ...(await original<Record<string, unknown>>()), VoiceChange: () => <div data-voice-change="" /> }));

import { FilmStop, sceneText } from "../../src/app/videos/[id]/film-stop.tsx";
import { tabsOf } from "../../src/app/episodes/[id]/parts.tsx";
import { en, json, makeData, makeState, okAct, renderIn, tr } from "./fixtures.tsx";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const base = { beats: 4, pace: "beat", transition: "cut", camera: "still", ground: "ground", hit: "none", narration: "" } as const;
const scene = (id: string, over: Partial<MotionScene>): MotionScene => ({ id, language: "kinetic", ...base, kinetic: { lines: ["Tek komut.", "Konudan videoya."], mode: "slam" }, ...over }) as MotionScene;

const scenes: MotionScene[] = [
  scene("m1", { hit: "impact", transition: "cut", camera: "punch", ground: "ink", narration: "Tek komutla video." }),
  scene("m2", { language: "data", illustrative: true, transition: "whip", data: { chart: "bars", title: "Render", unit: "dk", points: [{ label: "Önce", value: 27 }, { label: "Sonra", value: 3 }], callout: "9 kat" } }),
  scene("m3", { language: "diagram", transition: "flash", ground: "accent", diagram: { title: "Hat", nodes: [{ id: "a", label: "Senaryo", col: 0, row: 0 }, { id: "b", label: "Render", col: 1, row: 0 }], edges: [{ from: "a", to: "b" }], packets: true } }),
  scene("m4", { language: "grid", transition: "flood", camera: "pull", grid: { mode: "montage", cards: [{ title: "Ses", stat: "12" }, { title: "Kurgu" }] } }),
  scene("m5", { language: "field", transition: "iris", camera: "drift", field: { kind: "starfield", title: "Bir kez kur." } }),
  scene("m6", { language: "object", transition: "push", camera: "push", object: { preset: "crystal", title: "AI Video Factory", caption: "Konudan videoya" } }),
  scene("m7", { language: "data", transition: "flip", data: { chart: "count", title: "Hız", points: [], count: { to: 9, from: 0, decimals: 0, prefix: "", suffix: "×" } } }),
];
const film: MotionFilm = {
  title: "Video hattı",
  bpm: 120,
  route: "hybrid",
  type: "technical",
  palette: { ground: "#f0f4ff", ink: "#0f172a", accent: "#2563eb", alt: "#dbeafe" },
  sections: [
    { name: "hook", bars: 1, energy: 7 },
    { name: "build", bars: 2, energy: 5 },
    { name: "stop", bars: 1, energy: 1 },
    { name: "peak", bars: 2, energy: 9 },
    { name: "resolve", bars: 1, energy: 3 },
  ],
  scenes,
};
const script = { scenes: scenes.map((s) => ({ id: s.id, beatId: s.id, narration: s.narration, visualIntent: "", emotion: "neutral", location: "" })) };
const motion = (narration = false) => ({ motion: { colors: [], images: [], narration } });
const filmState = (over: Partial<EpisodeState> = {}, narration = false) => makeState({ script, motionFilm: film, done: { script: "t" }, ...over } as Partial<EpisodeState>, motion(narration));
const view = (state: EpisodeState, props: { busy?: boolean; act?: ReturnType<typeof okAct>; focusScene?: string } = {}, locale: "tr" | "en" = "tr") =>
  renderIn(<FilmStop data={makeData(state)} busy={props.busy ?? false} act={props.act ?? okAct()} focusScene={props.focusScene} />, locale);
const rows = () => [...document.querySelectorAll<HTMLElement>("li[data-scene]")];
const approve = () => screen.getByRole("button", { name: tr("film.approve") }) as HTMLButtonElement;
const noteBox = () => screen.getByLabelText(tr("other-stops.film.noteLabel")) as HTMLTextAreaElement;
const send = () => screen.getByRole("button", { name: tr("other-stops.film.rewrite") }) as HTMLButtonElement;

describe("sahnenin ekrandaki metni", () => {
  it("her dil kendi metnini verir; birimler, not, bağlar, başlıklar ve yedekler", () => {
    expect(sceneText(scenes[0]!)).toBe("Tek komut. / Konudan videoya.");
    expect(sceneText(scenes[1]!)).toBe("Render: Önce 27dk, Sonra 3dk (9 kat)");
    expect(sceneText(scene("x", { language: "data", data: { chart: "line", title: "Seri", points: [{ label: "A", value: 1 }, { label: "B", value: 2 }] } }))).toBe("Seri: A 1, B 2");
    expect(sceneText(scenes[6]!)).toBe("Hız: 9×");
    expect(sceneText(scene("x", { language: "data", data: { chart: "count", title: "Pay", unit: "%", points: [], count: { to: 70, from: 0, decimals: 0, prefix: "~", suffix: "" } } }))).toBe("Pay: ~70%");
    expect(sceneText(scenes[2]!)).toBe("Hat: Senaryo → Render");
    expect(sceneText(scene("x", { language: "diagram", diagram: { nodes: [{ id: "a", label: "A", col: 0, row: 0 }, { id: "b", label: "B", col: 1, row: 0 }], edges: [], packets: false } }))).toBe("A, B");
    expect(sceneText(scenes[3]!)).toBe("12 Ses · Kurgu");
    expect(sceneText(scene("x", { language: "grid", grid: { mode: "grid", title: "Hepsi", cards: [{ title: "Log" }] } }))).toBe("Hepsi: Log");
    expect(sceneText(scenes[4]!)).toBe("Bir kez kur.");
    expect(sceneText(scene("x", { language: "field", field: { kind: "sparks", subtitle: "Alt" } }))).toBe("Alt");
    expect(sceneText(scene("x", { language: "field", field: { kind: "bubbles" } }))).toBe("bubbles");
    expect(sceneText(scenes[5]!)).toBe("AI Video Factory / Konudan videoya");
    expect(sceneText(scene("x", { language: "object", object: { preset: "atom" } }))).toBe("atom");
  });
});

describe("Film durağı", () => {
  it("satır: yer tutucu kare, ekrandaki metin, süre, hız, temsili veri ve ayrıntı", () => {
    view(filmState());
    expect(rows()).toHaveLength(scenes.length);
    expect(screen.getAllByTestId("film-scene-text").map((p) => p.textContent)).toEqual(scenes.map(sceneText));
    expect(rows()[0]!.querySelector("svg rect")!.getAttribute("fill")).toBe("#f0f4ff");
    expect(rows()[0]!.textContent).toContain(tr("other-stops.seconds", { n: "2.0" }));
    expect(rows()[0]!.querySelector("[data-pace]")!.textContent).toBe(tr("other-stops.film.medium"));
    expect(screen.getAllByText(tr("film.illustrative"))).toHaveLength(1);
    expect(rows()[0]!.querySelector("details")!.textContent).toContain([tr("film.transition.cut"), tr("film.camera.punch"), tr("film.ground.ink"), "♪ impact"].join(" · "));
    expect(rows()[1]!.querySelector("details")!.textContent).not.toContain("♪");
    for (const l of ["kinetic", "data", "diagram", "grid", "field", "object"] as const) expect(document.body.textContent).toContain(tr(`film.lang.${l}`));
    // Anlatım kapalı: metin kutusu yalnız not kutusu; ses seçilmez.
    expect(document.querySelectorAll("li textarea")).toHaveLength(0);
    expect(document.querySelector("[data-voice-change]")).toBeNull();
    expect(screen.queryByText(tr("other-stops.audit"))).toBeNull();
    expect(screen.getByText(tr("other-stops.film.stats", { n: 7, sec: 14 }))).toBeTruthy();
    expect(screen.queryByText("Logline metni")).toBeNull();
  });

  it("hız sözleri, üretilmiş kare, renkler ve ritim çizelgesi", () => {
    const paced = { ...film, scenes: [scene("p1", { pace: "eighth" }), scene("p2", { pace: "half" }), scene("p3", { pace: "bar" })] };
    view(filmState({ motionFilm: paced, stills: { p1: { key: "s/p1.jpg", mimeType: "image/jpeg" } } } as Partial<EpisodeState>));
    expect([...document.querySelectorAll("[data-pace]")].map((e) => e.textContent)).toEqual([tr("other-stops.film.fast"), tr("other-stops.film.slow"), tr("other-stops.film.slow")]);
    expect(rows()[0]!.querySelector("img")!.getAttribute("src")).toBe("/api/assets/s/p1.jpg");
    for (const c of ["ground", "ink", "accent", "alt"] as const) expect(screen.getByText(tr(`other-stops.film.color.${c}`))).toBeTruthy();
    const rhythm = screen.getByTestId("film-rhythm");
    expect(rhythm.children).toHaveLength(5);
    expect((rhythm.children[0] as HTMLElement).title).toBe(tr("film.section", { name: tr("film.section.hook"), bars: 1, energy: 7 }));
    for (const name of ["hook", "build", "stop", "peak", "resolve"] as const) expect(rhythm.textContent).toContain(tr(`film.section.${name}`));
    expect(document.body.textContent).toContain(tr("film.meta", { bpm: 120, sec: 6, scenes: 3, route: tr("film.route.hybrid") }));
  });

  it("bulgular düz cümleyle, sahnesi ve saniyesiyle; yoksa kutu yok", () => {
    view(filmState({ motionLint: [{ kind: "gap", sceneId: "m3", atSec: 4.5, detail: "3.0 s with nothing new" }, { kind: "hook", atSec: 0, detail: "nothing new" }] } as Partial<EpisodeState>));
    const box = document.querySelector("[data-part=bulgular]") as HTMLElement;
    expect(box.querySelectorAll("li")).toHaveLength(2);
    expect(box.textContent).toContain(tr("other-stops.film.finding.gap"));
    expect(box.textContent).toContain(tr("other-stops.film.where", { n: 3, sec: 4.5 }));
    expect(box.textContent).toContain(tr("other-stops.film.at", { sec: 0 }));
    expect(box.textContent).not.toContain("nothing new");
    cleanup();
    view(filmState({ motionLint: [] } as Partial<EpisodeState>));
    expect(document.querySelector("[data-part=bulgular]")).toBeNull();
  });

  it("notla yeniden yaz: boş notla kapalı; gönderilince eylem gider; onaylıda kutu yok", async () => {
    const act = okAct();
    view(filmState(), { act });
    expect(send().disabled).toBe(true);
    fireEvent.change(noteBox(), { target: { value: "  Daha hızlı açılış " } });
    await reactAct(async () => void fireEvent.click(send()));
    expect(act).toHaveBeenCalledWith({ type: "remake-film", note: "Daha hızlı açılış" });
    expect(noteBox().value).toBe("");
    cleanup();
    view(filmState(), { busy: true });
    expect(noteBox().disabled).toBe(true);
    cleanup();
    view(filmState({ approvals: { script: "t" } }));
    expect(screen.queryByLabelText(tr("other-stops.film.noteLabel"))).toBeNull();
  });

  it("elle düzeltme varsa yeniden yazma önce sorar; vazgeçilince not durur", async () => {
    const act = okAct();
    const confirm = vi.fn(() => false);
    vi.stubGlobal("confirm", confirm);
    view(filmState({ narrationEdit: { sceneId: "m1", id: "e1", at: "t" } } as Partial<EpisodeState>, true), { act });
    fireEvent.change(noteBox(), { target: { value: "Not" } });
    await reactAct(async () => void fireEvent.click(send()));
    expect(confirm).toHaveBeenCalledWith(tr("other-stops.film.rewriteAsk"));
    expect(act).not.toHaveBeenCalled();
    expect(noteBox().value).toBe("Not");
    confirm.mockReturnValue(true);
    act.mockResolvedValueOnce(false);
    await reactAct(async () => void fireEvent.click(send()));
    expect(noteBox().value).toBe("Not");
  });

  it("onay filmi onaylar; onaylıyken önizleme bağlantısı ve yeniden açma", () => {
    const act = okAct();
    view(filmState(), { act });
    fireEvent.click(approve());
    expect(act).toHaveBeenCalledWith({ type: "approve-script" });
    cleanup();
    view(filmState({ approvals: { script: "t" } }), { act });
    expect(screen.queryByRole("button", { name: tr("film.approve") })).toBeNull();
    expect(screen.getByRole("link", { name: tr("other-stops.toPreview") }).getAttribute("href")).toContain("/preview");
    fireEvent.click(screen.getByRole("button", { name: tr("other-stops.film.reopen") }));
    expect(act).toHaveBeenCalledWith({ type: "revoke-script" });
    cleanup();
    view(filmState({}, false));
    cleanup();
    view(makeState({ script, motionFilm: film, done: { script: "t" } } as Partial<EpisodeState>, { ...motion(), autoApprove: true }));
    expect(screen.getByText(tr("other-stops.film.approved"))).toBeTruthy();
    expect(screen.queryByRole("button", { name: tr("other-stops.film.reopen") })).toBeNull();
  });

  it("anlatım açıksa cümle yerinde düzenlenir; kaydedilmeden onay kapalı; kayıt, geri alma ve hata", async () => {
    const act = okAct();
    let before = "Senaryodaki cümle.";
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { narration?: string; type: string };
      return before ? json({ changed: true, before, after: body.narration, fingerprint: "fp" }) : json({ error: "olmadı" }, 409);
    }));
    const partial = { scenes: [{ ...script.scenes[0]!, narration: "Senaryodaki cümle." }] };
    view(filmState({ script: partial, narrationEdit: { sceneId: "m1", id: "e1", at: "t" } } as Partial<EpisodeState>, true), { act });
    const boxes = () => [...document.querySelectorAll("li textarea")] as HTMLTextAreaElement[];
    expect(boxes()).toHaveLength(scenes.length);
    expect(boxes()[0]!.value).toBe("Senaryodaki cümle.");
    expect(boxes()[1]!.value).toBe("");
    expect(document.querySelector("[data-voice-change]")).toBeTruthy();
    expect(screen.getByText(tr("other-stops.audit"))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: tr("common.undo") }));
    await vi.waitFor(() => expect(act).toHaveBeenCalledWith({ type: "undo-narration-edit", editId: "e1", fingerprint: "fp" }));
    fireEvent.change(boxes()[0]!, { target: { value: "Yeni cümle." } });
    expect(approve().disabled).toBe(true);
    expect(screen.getByText(tr("other-stops.unsaved"))).toBeTruthy();
    await reactAct(async () => void fireEvent.click(screen.getByRole("button", { name: tr("common.save") })));
    expect(act).toHaveBeenCalledWith({ type: "edit-narration", sceneId: "m1", narration: "Yeni cümle.", fingerprint: "fp" }, expect.any(Function));
    before = "";
    fireEvent.change(boxes()[0]!, { target: { value: "Senaryodaki cümle." } });
    await reactAct(async () => void fireEvent.click(screen.getByRole("button", { name: tr("common.undo") })));
    expect(screen.getByRole("alert").textContent).toBe("olmadı");
  });

  it("film yokken bilgi; yeniden yazılırken onay yok; İngilizce", () => {
    view(makeState({ script } as Partial<EpisodeState>, motion()));
    expect(screen.getByText(tr("other-stops.film.none"))).toBeTruthy();
    expect(screen.queryByTestId("film-rhythm")).toBeNull();
    cleanup();
    view(filmState({ done: {} }), { busy: true });
    expect(screen.getByText(tr("other-stops.film.writing"))).toBeTruthy();
    expect(screen.queryByRole("button", { name: tr("film.approve") })).toBeNull();
    cleanup();
    view(filmState(), {}, "en");
    expect(screen.getByText(en("other-stops.film.title"))).toBeTruthy();
  });

  it("senaryoda göster: istenen sahne odaklanır", () => {
    view(filmState(), { focusScene: "m3" });
    expect(document.activeElement).toBe(rows()[2]);
    cleanup();
    view(filmState(), { focusScene: "yok" });
    expect(document.activeElement).toBe(document.body);
  });
});

describe("film bölümü sekmeleri", () => {
  it("film bölümünde konsept sekmesi yok", () => {
    expect(tabsOf(filmState())).toEqual(["overview", "script", "shots", "costs", "activity"]);
  });
});
