// @vitest-environment happy-dom
import { act as reactAct, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
// "Sesi değiştir" bölümü kendi testindedir (voice-change.test.tsx); burada yalnız yeri.
vi.mock("../../src/app/videos/[id]/voice-change", async (original) => ({ ...(await original<Record<string, unknown>>()), VoiceChange: () => <div data-voice-change="" /> }));

import { PronunciationPanel } from "../../src/app/episodes/[id]/pronunciation-panel.tsx";
import { LocaleProvider } from "../../src/app/locale-provider.tsx";
import { ScriptStop } from "../../src/app/videos/[id]/script-stop.tsx";
import type { EpisodeState } from "@ys/pipeline/light";
import { en, makeData, makeState, renderIn, tr } from "./fixtures.tsx";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const view = () => ({ lang: "tr", revision: 3, fingerprint: "fp", effective: [{ written: "C++", spoken: "si pılas pılas", origin: "builtin" }], shared: [], overrides: {}, pending: null });
const impact = () => ({ fingerprint: "fp", revision: 3, rulesFingerprint: "rules", affected: ["s1"], retained: ["s2"], stages: ["voice", "render"], scenes: [{ sceneId: "s1", script: "C++", recorded: "si pılas pılas", spoken: "local", status: "changed" }] });
describe("pronunciation editor", () => {
  it("loads on demand, saves an explicit shared rule and requires saved rules before impact review", async () => {
    const fetch = vi.fn(async (_url: unknown, init?: RequestInit) => init?.method === "POST" ? Response.json({ ok: true }) : Response.json(view())); vi.stubGlobal("fetch", fetch);
    renderIn(<PronunciationPanel id="e" busy={false} version="1" />); expect(fetch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: tr("pronunciation.title") })); await screen.findByLabelText(tr("pronunciation.written"));
    fireEvent.change(screen.getByLabelText(tr("pronunciation.written")), { target: { value: "C++" } });
    fireEvent.change(screen.getByLabelText(tr("pronunciation.spoken")), { target: { value: "see plus plus" } });
    fireEvent.change(screen.getByLabelText(tr("pronunciation.scope")), { target: { value: "shared" } });
    expect(screen.getByRole("button", { name: tr("pronunciation.preview") }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: tr("pronunciation.save") }));
    await waitFor(() => expect((screen.getByLabelText(tr("pronunciation.written")) as HTMLInputElement).value).toBe(""));
    const write = fetch.mock.calls.find((c) => c[1]?.method === "POST")!; expect(JSON.parse(write[1]!.body as string)).toMatchObject({ type: "put", scope: "shared", written: "C++", spoken: "see plus plus", revision: 3 });
  });
  it("shows current/desired forms before applying a revision-bound impact", async () => {
    const fetch = vi.fn(async (_url: unknown, init?: RequestInit) => init?.method === "POST" ? JSON.parse(init.body as string).type === "preview" ? Response.json(impact()) : Response.json({ ok: true }) : Response.json(view())); vi.stubGlobal("fetch", fetch);
    renderIn(<PronunciationPanel id="e" busy={false} version="1" />, "en"); fireEvent.click(screen.getByRole("button", { name: en("pronunciation.title") })); await screen.findByLabelText(en("pronunciation.written"));
    fireEvent.click(screen.getByRole("button", { name: en("pronunciation.preview") }));
    const apply = await screen.findByRole("button", { name: en("pronunciation.apply") }); expect(screen.getByText(en("pronunciation.recorded") + ": si pılas pılas")).toBeTruthy();
    fireEvent.click(apply); await waitFor(() => expect(fetch.mock.calls.some((c) => c[1]?.method === "POST" && JSON.parse(c[1].body as string).type === "apply")).toBe(true));
    expect(JSON.parse(fetch.mock.calls.find((c) => c[1]?.method === "POST" && JSON.parse(c[1].body as string).type === "apply")![1]!.body as string)).toEqual({ type: "apply", fingerprint: "fp", revision: 3, rulesFingerprint: "rules" });
  });
  it("retains the editing revision across refresh and preserves rejected form content", async () => {
    let revision = 3; const fetch = vi.fn(async (_url: unknown, init?: RequestInit) => init?.method === "POST" ? Response.json({ error: "Stale rule" }, { status: 400 }) : Response.json({ ...view(), revision })); vi.stubGlobal("fetch", fetch);
    renderIn(<PronunciationPanel id="e" busy={false} version="1" />); fireEvent.click(screen.getByRole("button", { name: tr("pronunciation.title") })); await screen.findByLabelText(tr("pronunciation.written"));
    fireEvent.change(screen.getByLabelText(tr("pronunciation.written")), { target: { value: "C++" } }); fireEvent.change(screen.getByLabelText(tr("pronunciation.spoken")), { target: { value: "local" } });
    fireEvent.change(screen.getByLabelText(tr("pronunciation.scope")), { target: { value: "shared" } });
    revision = 4; fireEvent.click(screen.getByRole("button", { name: tr("research.refresh") })); await screen.findByText(tr("pronunciation.revision", { lang: "tr", revision: 4 }));
    fireEvent.click(screen.getByRole("button", { name: tr("pronunciation.save") })); expect((await screen.findByRole("alert")).textContent).toBe("Stale rule");
    expect(JSON.parse(fetch.mock.calls.find((c) => c[1]?.method === "POST")![1]!.body as string).revision).toBe(3);
    expect((screen.getByLabelText(tr("pronunciation.spoken")) as HTMLInputElement).value).toBe("local");
  });
  it("does not publish a late impact after production starts", async () => {
    let finish!: (r: Response) => void;
    vi.stubGlobal("fetch", vi.fn(async (_url: unknown, init?: RequestInit) => init?.method === "POST" ? new Promise<Response>((resolve) => { finish = resolve; }) : Response.json(view())));
    const { rerender } = renderIn(<PronunciationPanel id="e" busy={false} version="1" />); fireEvent.click(screen.getByRole("button", { name: tr("pronunciation.title") })); await screen.findByLabelText(tr("pronunciation.written"));
    fireEvent.click(screen.getByRole("button", { name: tr("pronunciation.preview") }));
    rerender(<LocaleProvider locale="tr"><PronunciationPanel id="e" busy version="1" /></LocaleProvider>);
    await reactAct(async () => finish(Response.json(impact()))); expect(screen.queryByRole("button", { name: tr("pronunciation.apply") })).toBeNull();
  });
  it("edits/removes scoped rules, pages effective terms and explains a no-change impact", async () => {
    const data = { ...view(), shared: [{ lang: "tr", written: "Shared", spoken: "ortak" }], overrides: { Local: "yerel" }, pending: { scenes: ["s1"] }, effective: Array.from({ length: 31 }, (_, i) => ({ written: `Term ${i}`, spoken: "term", origin: "shared" })) };
    const empty = { ...impact(), affected: [], retained: [], stages: [], scenes: [{ ...impact().scenes[0]!, recorded: undefined, status: "missing" }] };
    const fetcher = vi.fn(async (_url: unknown, init?: RequestInit) => init?.method === "POST" ? Response.json(JSON.parse(init.body as string).type === "preview" ? empty : { ok: true }) : Response.json(data)); vi.stubGlobal("fetch", fetcher);
    renderIn(<PronunciationPanel id="e" busy={false} version="1" />, "en"); fireEvent.click(screen.getByRole("button", { name: en("pronunciation.title") })); await screen.findByLabelText(en("pronunciation.written"));
    fireEvent.click(within(screen.getByText(/Shared → ortak/).closest("li")!).getByRole("button", { name: en("research.edit") }));
    expect(screen.getByLabelText(en("pronunciation.written"))).toHaveProperty("value", "Shared");
    fireEvent.change(screen.getByLabelText(en("pronunciation.spoken")), { target: { value: "updated" } });
    fireEvent.click(screen.getByRole("button", { name: en("research.cancel") }));
    const local = screen.getByText(/Local → yerel/).closest("li")!;
    fireEvent.click(within(local).getByRole("button", { name: en("pronunciation.remove") }));
    await waitFor(() => expect(fetcher.mock.calls.some(([, init]) => init?.method === "POST")).toBe(true));
    await waitFor(() => expect(screen.getByRole("button", { name: en("pronunciation.preview") })).toHaveProperty("disabled", false));
    const details = screen.getByText(en("pronunciation.effective")).closest("details")!; fireEvent.click(within(details).getByText(en("pronunciation.effective")));
    fireEvent.click(within(details).getByRole("button", { name: en("quality.next") })); expect(within(details).getByText(/Term 30 →/)).toBeTruthy();
    fireEvent.click(within(details).getByRole("button", { name: en("quality.previous") })); expect(within(details).getByText(/Term 0 →/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: en("pronunciation.preview") })); expect(await screen.findByRole("button", { name: en("pronunciation.apply") })).toHaveProperty("disabled", true);
    expect(screen.getByText(en("pronunciation.recorded") + ": " + en("voiceAudit.unknown"))).toBeTruthy();
  });
  it.each(["http", "network"])("preserves a new rule after a %s save failure", async (failure) => {
    vi.stubGlobal("fetch", vi.fn(async (_url: unknown, init?: RequestInit) => { if (init?.method !== "POST") return Response.json(view()); if (failure === "network") throw "offline"; return Response.json({}, { status: 400 }); }));
    renderIn(<PronunciationPanel id="e" busy={false} version="1" />, "en"); fireEvent.click(screen.getByRole("button", { name: en("pronunciation.title") })); await screen.findByLabelText(en("pronunciation.written"));
    fireEvent.change(screen.getByLabelText(en("pronunciation.written")), { target: { value: "Word" } }); fireEvent.change(screen.getByLabelText(en("pronunciation.spoken")), { target: { value: "word" } });
    fireEvent.click(screen.getByRole("button", { name: en("pronunciation.save") })); expect((await screen.findByRole("alert")).textContent).toBe(en("pronunciation.error"));
    expect(screen.getByLabelText(en("pronunciation.written"))).toHaveProperty("value", "Word");
  });
  it("ignores an obsolete write failure after production starts", async () => {
    let reject!: (e: Error) => void;
    vi.stubGlobal("fetch", vi.fn(async (_url: unknown, init?: RequestInit) => init?.method === "POST" ? new Promise<Response>((_yes, no) => { reject = no; }) : Response.json(view())));
    const v = renderIn(<PronunciationPanel id="e" busy={false} version="1" />, "en"); fireEvent.click(screen.getByRole("button", { name: en("pronunciation.title") })); await screen.findByLabelText(en("pronunciation.written"));
    fireEvent.click(screen.getByRole("button", { name: en("pronunciation.preview") }));
    v.rerender(<LocaleProvider locale="en"><PronunciationPanel id="e" busy version="1" /></LocaleProvider>); await reactAct(async () => reject(new Error("Obsolete write failure")));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

const SCENES = [{ id: "s1", narration: "Hz. Evliya TBMM'yi anlattı.", beatId: "b1", visualIntent: "x", emotion: "calm", location: "l" }, { id: "s2", narration: "Halk içti.", beatId: "b1", visualIntent: "x", emotion: "calm", location: "l" }];
const reads = (over: Record<string, unknown> = {}) => ({
  lang: "tr", revision: 7, fingerprint: "fp", effective: [], pending: null, outdated: [] as string[],
  lines: { s1: [{ written: "Hz.", spoken: "hazreti" }, { written: "Evliya", spoken: "evliya" }], s2: [] },
  shared: [] as { lang: string; written: string; spoken: string }[], overrides: {} as Record<string, string>, ...over,
});

/** Senaryo durağını, okunuş adresine verilen cevaplarla kurar. */
function stop(opts: { view?: unknown; estimate?: unknown; listen?: () => Response; write?: () => Response; impact?: unknown; busy?: boolean; locale?: "tr" | "en"; result?: boolean } = {}) {
  const bodies: Record<string, unknown>[] = [];
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (!url.endsWith("/pronunciations")) return Response.json({ error: "yok" }, { status: 404 });
    if (!init?.method) return Response.json(opts.view ?? reads());
    const body = JSON.parse(init.body as string) as Record<string, unknown>;
    bodies.push(body);
    if (body.type === "listen") return body.estimate ? Response.json(opts.estimate ?? { usd: 0, priceKnown: true, unknownProviders: [], paidBy: "local" }) : (opts.listen?.() ?? Response.json({ key: "assets/kelime.mp3" }));
    if (body.type === "preview") return Response.json(opts.impact ?? { affected: ["s1"], fingerprint: "ifp", revision: 7, rulesFingerprint: "rules" });
    return opts.write?.() ?? Response.json({ ok: true });
  });
  vi.stubGlobal("fetch", fetcher);
  const send = vi.fn(async (_action: Record<string, unknown>) => opts.result ?? true);
  const state = makeState({ script: { scenes: SCENES }, done: { style: "x", story: "x", script: "x" } as EpisodeState["done"] });
  const view = renderIn(<ScriptStop data={makeData(state)} busy={opts.busy ?? false} act={send} />, opts.locale);
  return { bodies, fetcher, send, state, view };
}

const settle = () => reactAct(async () => undefined);
const press = async (el: Element) => reactAct(async () => void fireEvent.click(el));
const chip = (name: string) => screen.findByRole("button", { name });
const popup = () => screen.getByRole("dialog", { name: tr("video-stops.reads.label") });
const field = (name: string) => within(popup()).getByLabelText(name) as HTMLInputElement;
const listen = () => within(popup()).getByRole("button", { name: tr("video-stops.reads.listen") }) as HTMLButtonElement;
const writes = (bodies: Record<string, unknown>[]) => bodies.filter((body) => body.type !== "listen");

describe("reading line in the script", () => {
  it("draws only the differently read words and nothing for a scene without them", async () => {
    stop();
    await chip("Hz. → hazreti");
    expect(screen.getByRole("button", { name: `Evliya → ${tr("video-stops.reads.same")}` })).toBeTruthy();
    expect(document.querySelectorAll('[data-part="okunus"]')).toHaveLength(1);
    cleanup();
    stop({ view: reads({ lines: {} }) });
    await settle();
    expect(document.querySelector('[data-part="okunus"]')).toBeNull();
  });

  it("stays away when the readings can't be read", async () => {
    for (const fetcher of [async () => Response.json({ error: "x" }, { status: 500 }), async () => Response.json({}), async () => { throw new Error("ağ"); }]) {
      vi.stubGlobal("fetch", vi.fn(fetcher));
      renderIn(<ScriptStop data={makeData(makeState({ script: { scenes: SCENES } }))} busy={false} act={vi.fn()} />);
      await settle();
      expect(document.querySelector('[data-part="okunus"]')).toBeNull();
      cleanup();
    }
    const { fetcher } = stop({ busy: true });
    await settle();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("goes from a word to a saved shared reading in three clicks, with the cost written before listening", async () => {
    const play = vi.fn(async () => undefined);
    vi.spyOn(window.HTMLMediaElement.prototype, "play").mockImplementation(play);
    const { bodies } = stop({ estimate: { usd: 0, priceKnown: true, unknownProviders: [], chars: 12 } });
    await press(await chip("Hz. → hazreti"));
    expect(field(tr("video-stops.reads.spoken")).value).toBe("hazreti");
    expect(document.activeElement).toBe(field(tr("video-stops.reads.spoken")));
    expect(listen().disabled).toBe(true);
    await waitFor(() => expect(within(popup()).getByText(tr("video-stops.reads.chars", { n: "12" }))).toBeTruthy());
    expect(bodies).toEqual([{ type: "listen", written: "Hz.", spoken: "hazreti", estimate: true }]);
    await press(listen());
    expect(bodies[1]).toEqual({ unpriced: [], type: "listen", written: "Hz.", spoken: "hazreti", usd: 0 });
    expect(popup().querySelector("audio")!.getAttribute("src")).toBe("/api/assets/assets/kelime.mp3");
    expect(play).toHaveBeenCalledOnce();
    fireEvent.change(field(tr("video-stops.reads.spoken")), { target: { value: "hazret" } });
    // Yeni yazının tutarı gelene kadar eski tutarla dinlenmez.
    expect(listen().disabled).toBe(true);
    expect(within(popup()).getByRole("radio", { name: tr("video-stops.reads.shared") }).getAttribute("aria-checked")).toBe("true");
    await press(within(popup()).getByRole("button", { name: tr("common.save") }));
    expect(writes(bodies)).toEqual([{ type: "put", scope: "shared", written: "Hz.", spoken: "hazret", revision: 7 }]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("writes what each kind of voice costs", async () => {
    const cases: [Record<string, unknown>, () => string][] = [
      [{ usd: 0, priceKnown: true, unknownProviders: [], paidBy: "local" }, () => "Bu bilgisayarda, ücretsiz"],
      [{ usd: 0.4, priceKnown: true, unknownProviders: [], chars: 3 }, () => `${tr("video-stops.reads.chars", { n: "3" })} · Yaklaşık $0,40`],
      [{ usd: 0, priceKnown: false, unknownProviders: ["omniroute"], chars: 3 }, () => `${tr("video-stops.reads.chars", { n: "3" })} · omniroute fiyat bildirmiyor`],
    ];
    for (const [estimate, text] of cases) {
      stop({ estimate });
      await press(await chip("Hz. → hazreti"));
      await waitFor(() => expect(within(popup()).getByText((content) => content.replace(/\s/g, " ") === text())).toBeTruthy());
      cleanup();
    }
  });

  it("ignores a cost that arrives after the text changed", async () => {
    const waiting: ((response: Response) => void)[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => (init?.method ? new Promise<Response>((resolve) => waiting.push(resolve)) : url.endsWith("/pronunciations") ? Response.json(reads()) : Response.json({}, { status: 404 }))));
    renderIn(<ScriptStop data={makeData(makeState({ script: { scenes: SCENES } }))} busy={false} act={vi.fn()} />);
    await press(await chip("Hz. → hazreti"));
    const change = (value: string) => fireEvent.change(field(tr("video-stops.reads.spoken")), { target: { value } });
    await waitFor(() => expect(waiting).toHaveLength(1));
    change("bir");
    await waitFor(() => expect(waiting).toHaveLength(2));
    change("iki");
    await waitFor(() => expect(waiting).toHaveLength(3));
    await reactAct(async () => {
      waiting[0]!(Response.json({ usd: 0, priceKnown: true, unknownProviders: [], paidBy: "local" }));
      waiting[1]!(Response.json({ error: "eski" }, { status: 400 }));
    });
    expect(listen().disabled).toBe(true);
    expect(within(popup()).queryByRole("alert")).toBeNull();
  });

  it("moves an in-this-video rule to every video and can go back to the original", async () => {
    const view = reads({ overrides: { "hz.": "hazret" }, shared: [{ lang: "tr", written: "Hz.", spoken: "hazreti" }] });
    let { bodies } = stop({ view });
    await press(await chip("Hz. → hazreti"));
    expect(field(tr("video-stops.reads.spoken")).value).toBe("hazret");
    expect(within(popup()).getByRole("radio", { name: tr("video-stops.reads.episode") }).getAttribute("aria-checked")).toBe("true");
    await press(within(popup()).getByRole("radio", { name: tr("video-stops.reads.shared") }));
    await press(within(popup()).getByRole("button", { name: tr("common.save") }));
    expect(writes(bodies)).toEqual([
      { type: "put", scope: "shared", written: "Hz.", spoken: "hazret", revision: 7 },
      { type: "remove", scope: "episode", written: "hz.", fingerprint: "fp" },
    ]);
    await press(await chip("Hz. → hazreti"));
    await press(within(popup()).getByRole("button", { name: tr("video-stops.reads.restore") }));
    expect(writes(bodies).at(-1)).toEqual({ type: "remove", scope: "episode", written: "hz.", fingerprint: "fp" });
    cleanup();
    ({ bodies } = stop({ view: reads({ shared: [{ lang: "tr", written: "HZ.", spoken: "hazret" }] }) }));
    await press(await chip("Hz. → hazreti"));
    await press(within(popup()).getByRole("button", { name: tr("video-stops.reads.restore") }));
    expect(writes(bodies)).toEqual([{ type: "remove", scope: "shared", written: "HZ.", revision: 7 }]);
  });

  it("adds a word picked by hand for this video only, saving with Enter", async () => {
    const { bodies } = stop();
    await chip("Hz. → hazreti");
    await press(screen.getByRole("button", { name: tr("video-stops.reads.pick") }));
    expect(document.activeElement).toBe(field(tr("video-stops.reads.word")));
    expect(listen().disabled).toBe(true);
    const save = within(popup()).getByRole("button", { name: tr("common.save") }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.submit(save.closest("form")!);
    expect(within(popup()).queryByRole("button", { name: tr("video-stops.reads.restore") })).toBeNull();
    fireEvent.change(field(tr("video-stops.reads.word")), { target: { value: " Evliya " } });
    expect(field(tr("video-stops.reads.spoken")).value).toBe("evliya");
    fireEvent.change(field(tr("video-stops.reads.word")), { target: { value: "Çelebi" } });
    expect(field(tr("video-stops.reads.spoken")).value).toBe("Çelebi");
    await press(within(popup()).getByRole("radio", { name: tr("video-stops.reads.episode") }));
    await reactAct(async () => void fireEvent.submit(save.closest("form")!));
    expect(writes(bodies)).toEqual([{ type: "put", scope: "episode", written: "Çelebi", spoken: "Çelebi", fingerprint: "fp" }]);
  });

  it("opens the same window for a word selected in the text", async () => {
    stop({ view: reads({ lines: {} }) });
    await settle();
    const box = screen.getByRole("textbox", { name: tr("video-stops.script.scene", { n: 2 }) }) as HTMLTextAreaElement;
    box.setSelectionRange(0, 5);
    await reactAct(async () => void fireEvent.select(box));
    await press(await chip(tr("video-stops.reads.fix")));
    expect(within(popup()).getByText("Halk")).toBeTruthy();
    expect(field(tr("video-stops.reads.spoken")).value).toBe("Halk");
    fireEvent.keyDown(field(tr("video-stops.reads.spoken")), { key: "a" });
    fireEvent.keyDown(field(tr("video-stops.reads.spoken")), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: tr("video-stops.reads.fix") }));
    await press(screen.getByRole("button", { name: tr("video-stops.reads.fix") }));
    await reactAct(async () => void fireEvent.pointerDown(document.body));
    expect(screen.queryByRole("dialog")).toBeNull();
    box.setSelectionRange(0, 0);
    await reactAct(async () => void fireEvent.select(box));
    expect(screen.queryByRole("button", { name: tr("video-stops.reads.fix") })).toBeNull();
    await reactAct(async () => void fireEvent.change(box, { target: { value: "a".repeat(121) } }));
    box.setSelectionRange(0, 121);
    await reactAct(async () => void fireEvent.select(box));
    expect(screen.queryByRole("button", { name: tr("video-stops.reads.fix") })).toBeNull();
  });

  it("shows what went wrong and keeps the window open", async () => {
    stop({ write: () => Response.json({ error: "Sözlük değişti" }, { status: 409 }), listen: () => new Response("x", { status: 500 }) });
    await press(await chip("Hz. → hazreti"));
    await waitFor(() => expect(listen().disabled).toBe(false));
    await press(listen());
    expect(within(popup()).getByRole("alert").textContent).toBe(tr("video-stops.reads.failed"));
    await press(within(popup()).getByRole("button", { name: tr("common.save") }));
    expect(within(popup()).getByRole("alert").textContent).toBe("Sözlük değişti");
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => (init?.method ? Response.json({ error: "Ses servisi yok" }, { status: 400 }) : url.endsWith("/pronunciations") ? Response.json(reads()) : Response.json({}, { status: 404 }))));
    renderIn(<ScriptStop data={makeData(makeState({ script: { scenes: SCENES } }))} busy={false} act={vi.fn()} />);
    await press(await chip("Hz. → hazreti"));
    await waitFor(() => expect(within(popup()).getByRole("alert").textContent).toBe("Ses servisi yok"));
  });

  it("keeps this video's rule when the shared write fails, and reads the readings again", async () => {
    const { bodies, fetcher } = stop({ view: reads({ overrides: { "hz.": "hazret" } }), write: () => Response.json({ error: "Sözlük değişti" }, { status: 409 }) });
    await press(await chip("Hz. → hazreti"));
    await press(within(popup()).getByRole("radio", { name: tr("video-stops.reads.shared") }));
    const reads_ = () => fetcher.mock.calls.filter((call) => !call[1]?.method).length;
    const before = reads_();
    await press(within(popup()).getByRole("button", { name: tr("common.save") }));
    expect(writes(bodies)).toEqual([{ type: "put", scope: "shared", written: "Hz.", spoken: "hazret", revision: 7 }]);
    await waitFor(() => expect(reads_()).toBeGreaterThan(before));
  });

  it("drops the suffix and punctuation of a selected word, so the saved rule can match", async () => {
    stop();
    await chip("Hz. → hazreti");
    const box = document.getElementById("sahne0") as HTMLTextAreaElement;
    const start = box.value.indexOf("TBMM");
    box.setSelectionRange(start, start + "TBMM'yi".length);
    await reactAct(async () => void fireEvent.select(box));
    await press(await chip(tr("video-stops.reads.fix")));
    expect(popup().querySelector("form p")!.textContent).toBe("TBMM");
  });

  it("redoes only the affected voices and continues the video", async () => {
    let made = stop({ view: reads({ lines: {}, outdated: ["s2"] }), locale: "en" });
    await press(await chip(en("video-stops.reads.redo")));
    expect(made.bodies).toEqual([{ type: "preview" }, { type: "apply", fingerprint: "ifp", revision: 7, rulesFingerprint: "rules" }]);
    expect(made.send).toHaveBeenCalledExactlyOnceWith({ type: "resume" });
    cleanup();
    made = stop({ view: reads({ outdated: ["s1"] }), impact: { affected: [] } });
    await press(await chip(tr("video-stops.reads.redo")));
    expect(made.bodies).toEqual([{ type: "preview" }]);
    expect(made.send).not.toHaveBeenCalled();
    cleanup();
    made = stop({ view: reads({ outdated: ["s1"] }), write: () => Response.json({ error: "Kurallar değişti" }, { status: 409 }) });
    await press(await chip(tr("video-stops.reads.redo")));
    expect(screen.getByRole("alert").textContent).toBe("Kurallar değişti");
    expect(made.send).not.toHaveBeenCalled();
  });
});
