// @vitest-environment happy-dom
import type { EpisodeState } from "@ys/pipeline/light";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock("../../src/app/episodes/[id]/voice-audit-card", () => ({ VoiceAuditCard: () => <div data-voice-audit="" /> }));

// "Sesi değiştir" bölümü kendi testindedir (voice-change.test.tsx); burada yalnız yeri.
vi.mock("../../src/app/videos/[id]/voice-change", async (original) => ({ ...(await original<Record<string, unknown>>()), VoiceChange: () => <div data-voice-change="" /> }));

import { LocaleProvider } from "../../src/app/locale-provider.tsx";
import { languageName, ScriptStop } from "../../src/app/videos/[id]/script-stop.tsx";
import type { EpisodeResponse } from "../../src/lib/types.ts";
import { en, json, makeData, makeState, renderIn, row, makeEstimate, tr } from "./fixtures.tsx";

const ID = "2026-10-31-kahve-abc123";
const scene = (id: string, narration: string) => ({ id, beatId: "b1", narration, visualIntent: "x", emotion: "calm", location: "cafe" });
const script = { scenes: [scene("s1", "Bir zamanlar kahve yasaktı."), scene("s2", "Halk yine de içti.")] };
const story = { title: "Kahve Yasağı", logline: "Kahvenin yasaklandığı yıllar.", premise: "", hook: "Bir fincan yüzünden.", beats: [] };
const voice = (durationMs: number) => ({ key: "assets/v.mp3", mimeType: "audio/mpeg", durationMs, words: [], estimatedTiming: false, status: "done" as const, log: [], startedAt: "x" });

// Satırın altındaki okunuş ve dayanaklar ayrı testlerdedir; burada yalnız "yeniden yaz" bağlantısı için alıntılı bir kaynak döner.
const RESEARCH = { revision: 1, sources: [{ id: "k1", title: "K", url: "https://example.org/k", publisher: "", date: "", excerpt: "Alıntı", locator: "" }], claims: [] };
const grounds = (url: string) => (url.endsWith("/research") ? json(RESEARCH) : json({ error: "yok" }, 404));
const rewriteName = () => tr("video-stops.sources.rewrite");

type EditBody = Record<string, unknown>;
const WRITTEN = { style: "x", story: "x", script: "x" } as EpisodeState["done"];
/** Önizleme cevabına sunucudaki metni (`before`) ekler; handler başkasını verebilir. */
function mockEdits(handler: (body: EditBody) => Response = (body) => json(body.type === "preview" ? { changed: true, after: String(body.narration), fingerprint: "fp" } : { fingerprint: "ufp" })) {
  const bodies: EditBody[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (!init?.method) return grounds(url);
    expect(url).toBe(`/api/episodes/${ID}/edits`);
    const body = JSON.parse(String(init!.body)) as EditBody;
    bodies.push(body);
    const res = handler(body);
    if (body.type !== "preview" || !res.ok) return res;
    return json({ before: script.scenes.find((s) => s.id === body.sceneId)!.narration, ...((await res.json()) as object) });
  }));
  return bodies;
}

function show(over: Partial<EpisodeState> = {}, data: Partial<EpisodeResponse> = {}, opts: { busy?: boolean; focusScene?: string; locale?: "tr" | "en"; result?: boolean; act?: Parameters<typeof ScriptStop>[0]["act"] } = {}) {
  const act = vi.fn(opts.act ?? (async (_action: Record<string, unknown>) => opts.result ?? true));
  const state = makeState({ script, story, ...over, done: { ...WRITTEN, ...over.done } });
  const view = renderIn(<ScriptStop data={makeData(state, data)} busy={opts.busy ?? false} act={act} focusScene={opts.focusScene} />, opts.locale);
  return { act, view, state };
}

const click = async (el: Element) => act(async () => void fireEvent.click(el));
const box = (n: number) => screen.getByRole("textbox", { name: tr("video-stops.script.scene", { n }) }) as HTMLTextAreaElement;
const type = (el: HTMLTextAreaElement, value: string) => act(async () => void fireEvent.change(el, { target: { value } }));

beforeEach(() => {
  window.confirm = vi.fn(() => true);
  vi.stubGlobal("fetch", vi.fn(async (url: string) => grounds(url)));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("ScriptStop: scenes", () => {
  it("lists every scene with its seconds and the approve card with its cost", () => {
    show({}, { estimates: { ...makeData(makeState()).estimates, still: makeEstimate("still", { rows: [row({ stage: "cast", costUsd: 0.2, seconds: 30 }), row({ stage: "concept", costUsd: 0.3, seconds: 90, priceKnown: false, providerId: "omni" }), row({ stage: "cast", costUsd: 0, seconds: 0, priceKnown: false }), row({ stage: "voice", costUsd: 5 })] }) } });
    expect(screen.getByRole("heading", { name: tr("video-stops.script.title") })).toBeTruthy();
    expect(box(1).value).toBe(script.scenes[0]!.narration);
    expect(box(1).id).toBe("sahne0");
    expect(document.querySelector('[data-part="sahne-metni"]')).toBeTruthy();
    expect(document.querySelectorAll('[data-part="sahne-metni"]')).toHaveLength(1);
    expect(screen.getByRole("heading", { name: tr("video-stops.script.ready") })).toBeTruthy();
    expect(screen.getByRole("button", { name: tr("video-stops.script.approve") })).toBeTruthy();
    expect(document.body.textContent).toContain(tr("video-stops.script.approveNote"));
    // Taslak (Kısaca) hikâyeden gelir.
    expect(document.body.textContent).toContain(story.hook);
    expect(document.body.textContent).toContain(tr("video-stops.script.stats", { n: 2, sec: 4 }));
  });

  it("uses the voice's length when a scene is read and draws the palette placeholder", () => {
    show({ voice: { s1: voice(7400) }, style: { palette: ["#111111", "#222222", "#333333", "#444444"] } as EpisodeState["style"] });
    expect(screen.getAllByText(tr("video-stops.script.seconds", { n: 7 }))).toHaveLength(1);
    expect(document.querySelector('rect[fill="#111111"]')).toBeTruthy();
  });

  it("says the script is being written or is missing", () => {
    show({ script: undefined, story: undefined }, {}, { busy: true });
    expect(screen.getByText(tr("video-stops.script.writing"))).toBeTruthy();
    expect(screen.queryByRole("button", { name: tr("video-stops.script.approve") })).toBeNull();
    expect(screen.queryByRole("button", { name: rewriteName() })).toBeNull();
    cleanup();
    show({ script: undefined });
    expect(screen.getByText(tr("video-stops.script.none"))).toBeTruthy();
  });

  it("saves a scene through the preview and says what it refreshes", async () => {
    const bodies = mockEdits();
    const { act: send } = show({ voice: { s1: voice(5000) } }, { sceneShots: { s1: 3, s2: 2 } });
    await type(box(1), "Yeni metin burada.");
    expect(screen.getByText(tr("video-stops.script.impact", { n: 3 }))).toBeTruthy();
    expect(screen.getByText(tr("video-stops.script.lineHint", { sec: 2, words: 3 }))).toBeTruthy();
    expect(screen.getByText(tr("video-stops.script.unsaved", { n: 1 }))).toBeTruthy();
    await type(box(2), "Halk yine de içti. Gizlice.");
    expect(screen.getByText(tr("video-stops.script.impactShots", { n: 2 }))).toBeTruthy();
    await click(screen.getAllByRole("button", { name: tr("common.saveAndRedo") })[0]!);
    expect(bodies).toEqual([{ type: "preview", sceneId: "s1", narration: "Yeni metin burada." }]);
    expect(send).toHaveBeenCalledWith({ type: "edit-narration", sceneId: "s1", narration: "Yeni metin burada.", fingerprint: "fp" }, expect.any(Function));
  });

  it("shows only the voice impact for a voiced scene without shots and skips an unchanged save", async () => {
    mockEdits((body) => json({ changed: false, after: body.narration, fingerprint: "fp" }));
    const { act: send } = show({ voice: { s1: voice(5000) } });
    await type(box(1), "Bir zamanlar kahve yasaktı. ");
    expect(screen.queryByText(tr("video-stops.script.unsaved", { n: 1 }))).toBeNull();
    await type(box(1), "Bir başka metin");
    expect(screen.getByText(tr("video-stops.script.impactVoice"))).toBeTruthy();
    await click(screen.getByRole("button", { name: tr("common.saveAndRedo") }));
    expect(send).not.toHaveBeenCalled();
  });

  it("shows the server's refusal and keeps the text when a save fails", async () => {
    mockEdits(() => json({ error: "Senaryo değişti" }, 409));
    show();
    await type(box(1), "Başka");
    await click(screen.getByRole("button", { name: tr("common.save") }));
    expect(screen.getByRole("alert").textContent).toBe("Senaryo değişti");
    cleanup();
    mockEdits((body) => json({ changed: true, after: body.narration, fingerprint: "fp" }));
    show({}, {}, { result: false });
    await type(box(1), "Başka");
    await click(screen.getByRole("button", { name: tr("common.save") }));
    expect(screen.getByRole("alert").textContent).toBe(tr("video-stops.script.saveFailed"));
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("x", { status: 500 })));
    show();
    await type(box(1), "Başka");
    await click(screen.getByRole("button", { name: tr("common.save") }));
    expect(screen.getByRole("alert").textContent).toBe("edit");
  });

  it("undoes the last saved edit of its scene", async () => {
    const bodies = mockEdits();
    const { act: send } = show({ narrationEdit: { id: "ed1", at: "x", sceneId: "s2", count: 1 } });
    expect(screen.getAllByRole("button", { name: tr("common.undo") })).toHaveLength(1);
    await click(screen.getByRole("button", { name: tr("common.undo") }));
    expect(bodies).toEqual([{ type: "undo-preview", editId: "ed1" }]);
    expect(send).toHaveBeenCalledWith({ type: "undo-narration-edit", editId: "ed1", fingerprint: "ufp" });
    cleanup();
    mockEdits(() => json({ error: "Geri alınamaz" }, 409));
    show({ narrationEdit: { id: "ed1", at: "x", sceneId: "s2" } });
    await click(screen.getByRole("button", { name: tr("common.undo") }));
    expect(screen.getByRole("alert").textContent).toBe("Geri alınamaz");
  });

  it("puts the asked scene in focus once", async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    const { view, state } = show({}, {}, { focusScene: "s2" });
    expect(document.activeElement).toBe(box(2));
    view.rerender(<LocaleProvider locale="tr"><ScriptStop data={makeData(state)} busy={false} act={vi.fn()} focusScene="s2" /></LocaleProvider>);
    expect(scroll).toHaveBeenCalledTimes(1);
    cleanup();
    show({}, {}, { focusScene: "yok" });
    expect(document.activeElement).toBe(document.body);
  });
});

describe("ScriptStop: approve and unsaved text", () => {
  it("approves the script it showed; its own saves move the digest forward, a stale screen keeps the old one", async () => {
    mockEdits();
    // Sunucu yalnız ekran güncelken yeni özet döner.
    for (const [reply, approved] of [[{ seen: "d1" }, "d1"], [{}, "d0"]] as const) {
      const act = vi.fn(async (action: Record<string, unknown>, onBody?: (body: Record<string, unknown>) => void) => {
        if (action.type === "edit-narration") onBody?.(reply);
        return true;
      });
      show({}, { gateDigests: { script: "d0", concept: "c", preview: "p" } }, { act });
      await type(box(2), "Herkes içti.");
      await click(screen.getByRole("button", { name: tr("video-stops.script.approve") }));
      expect(act.mock.calls.map((c) => c[0])).toEqual([{ type: "edit-narration", sceneId: "s2", narration: "Herkes içti.", fingerprint: "fp", seen: "d0" }, { type: "approve-script", seen: approved }]);
      cleanup();
    }
  });

  it("saves unsaved scenes before approving, and does not approve when one fails", async () => {
    const bodies = mockEdits();
    const { act: send } = show();
    await type(box(2), "Herkes içti.");
    await click(screen.getByRole("button", { name: tr("video-stops.script.approve") }));
    expect(bodies).toEqual([{ type: "preview", sceneId: "s2", narration: "Herkes içti." }]);
    expect(send.mock.calls.map((c) => c[0])).toEqual([{ type: "edit-narration", sceneId: "s2", narration: "Herkes içti.", fingerprint: "fp" }, { type: "approve-script" }]);
    cleanup();
    mockEdits(() => json({ error: "Değişti" }, 409));
    const second = show();
    await type(box(1), "Yeni");
    await click(screen.getByRole("button", { name: tr("video-stops.script.approve") }));
    expect(second.act).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe("Değişti");
  });

  it("asks before leaving with unsaved text and lets the user stay", async () => {
    show();
    const link = document.createElement("a");
    link.href = "#leave";
    document.body.append(link);
    // Tarayıcı gezinmesi yerine yakalayıcının kararı okunur.
    const blocked: boolean[] = [];
    link.addEventListener("click", (event) => { blocked.push(event.defaultPrevented); event.preventDefault(); });
    const confirm = vi.mocked(window.confirm);
    fireEvent.click(link);
    expect(confirm).not.toHaveBeenCalled();
    await type(box(1), "Yarım kalan");
    confirm.mockReturnValueOnce(false);
    fireEvent.click(link);
    expect(confirm).toHaveBeenCalledWith(tr("video-stops.script.leave"));
    fireEvent.click(link);
    // Kalmayı seçilen tıklama bağlantıya hiç ulaşmaz.
    expect(blocked).toEqual([false, false]);
    // Yeni sekmede ve indirmede sorulmaz; bağlantı dışı tıklama sorulmaz.
    link.target = "_blank";
    fireEvent.click(link);
    link.target = "";
    link.setAttribute("download", "");
    fireEvent.click(link);
    fireEvent.click(document.body);
    expect(confirm).toHaveBeenCalledTimes(2);
    const unload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    link.remove();
  });

  it("does not let the old text be approved or edited while a rewrite is unfinished", async () => {
    show({ done: { script: undefined } as unknown as EpisodeState["done"], narrationEdit: { id: "ed1", at: "x", sceneId: "s1" } });
    expect(screen.getByText(tr("video-stops.script.halfway"))).toBeTruthy();
    expect(screen.queryByRole("button", { name: tr("video-stops.script.approve") })).toBeNull();
    expect(screen.queryByRole("button", { name: tr("common.undo") })).toBeNull();
    expect(box(1).disabled).toBe(true);
    // Yeni bir not ya da başka dil yazımı baştan başlatabilir.
    expect(screen.getByRole("textbox", { name: tr("video-stops.script.noteLabel") })).toBeTruthy();
    expect((screen.getByRole("combobox", { name: tr("video-stops.lang.label") }) as HTMLSelectElement).disabled).toBe(false);
    cleanup();
    show({ done: { script: undefined } as unknown as EpisodeState["done"] }, {}, { busy: true });
    expect(screen.getByText(tr("video-stops.script.rewriting"))).toBeTruthy();
  });

  it("drops a draft when the scene changed elsewhere and never saves it over the new text", async () => {
    const bodies = mockEdits();
    const { act: send, view, state } = show();
    await type(box(1), "Eski taslak");
    const rewritten = { ...state, script: { scenes: [scene("s1", "Yeni senaryonun cümlesi."), script.scenes[1]!] } } as EpisodeState;
    view.rerender(<LocaleProvider locale="tr"><ScriptStop data={makeData(rewritten)} busy={false} act={send} /></LocaleProvider>);
    expect(box(1).value).toBe("Yeni senaryonun cümlesi.");
    expect(screen.queryByText(tr("video-stops.script.unsaved", { n: 1 }))).toBeNull();
    await click(screen.getByRole("button", { name: tr("video-stops.script.approve") }));
    expect(bodies).toEqual([]);
    expect(send.mock.calls.map((c) => c[0])).toEqual([{ type: "approve-script" }]);
    cleanup();
    // Ekran henüz yenilenmediyse sunucudaki metin farkı yakalanır.
    mockEdits((body) => json({ changed: true, before: "Yeni senaryonun cümlesi.", after: body.narration, fingerprint: "fp" }));
    const stale = show();
    await type(box(1), "Eski taslak");
    await click(screen.getByRole("button", { name: tr("video-stops.script.approve") }));
    expect(stale.act).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe(tr("video-stops.script.changed"));
  });

  it("asks on the browser's Back button too", async () => {
    let copy: unknown = null;
    Object.defineProperty(window.history, "state", { configurable: true, get: () => copy });
    const push = vi.spyOn(window.history, "pushState").mockImplementation(() => undefined);
    const back = vi.spyOn(window.history, "back").mockImplementation(() => undefined);
    const pop = () => act(async () => void window.dispatchEvent(new Event("popstate")));
    const confirm = vi.mocked(window.confirm);
    show();
    await pop();
    expect(back).not.toHaveBeenCalled();
    await type(box(1), "Yarım kalan");
    expect(push).toHaveBeenCalledExactlyOnceWith({ ysGuard: true }, "", window.location.href);
    // Kopyanın üstüne dönülmesi (sayfa içi bağlantıdan Geri) çıkış değildir.
    copy = { ysGuard: true };
    await pop();
    expect(confirm).not.toHaveBeenCalled();
    copy = null;
    // Kalınca kopya yeniden eklenir.
    confirm.mockReturnValueOnce(false);
    await pop();
    expect(confirm).toHaveBeenCalledExactlyOnceWith(tr("video-stops.script.leave"));
    expect(push).toHaveBeenCalledTimes(2);
    expect(back).not.toHaveBeenCalled();
    // Vazgeçince kopya durur; yeniden yazınca ikincisi eklenmez, Geri sormadan çıkar.
    await click(screen.getByRole("button", { name: tr("common.cancel") }));
    await type(box(1), "Yine");
    expect(push).toHaveBeenCalledTimes(2);
    await click(screen.getByRole("button", { name: tr("common.cancel") }));
    await pop();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(back).toHaveBeenCalledTimes(1);
    // Çıkmak seçilince de bir adım daha geri gidilir.
    await type(box(1), "Son");
    await pop();
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(back).toHaveBeenCalledTimes(2);
    Reflect.deleteProperty(window.history, "state");
  });

  it("shows the approved card, goes to cast and can reopen the script", async () => {
    const { act: send } = show({ approvals: { script: "x" } });
    expect(screen.getByRole("heading", { name: tr("video-stops.script.lockedTitle") })).toBeTruthy();
    // Onaylı metin değişmez ama kelime seçilebilir (okunuş ve dayanak).
    expect(box(1).readOnly).toBe(true);
    expect(screen.getByRole("link", { name: tr("video-stops.script.toCast") }).getAttribute("href")).toBe(`/videos/${ID}/cast`);
    expect(screen.queryByRole("textbox", { name: tr("video-stops.script.noteLabel") })).toBeNull();
    await click(screen.getByRole("button", { name: tr("video-stops.script.reopen") }));
    expect(send).toHaveBeenCalledWith({ type: "revoke-script" });
    cleanup();
    show({ approvals: { script: "x", concept: "x" } });
    expect(screen.queryByRole("button", { name: tr("video-stops.script.reopen") })).toBeNull();
    cleanup();
    // Otomatik onaylı bölümde onay geri alınmaz.
    show({}, {}, {});
    cleanup();
    renderIn(<ScriptStop data={makeData(makeState({ script, done: WRITTEN, approvals: { script: "x" } }, { autoApprove: true }))} busy={false} act={vi.fn()} />);
    expect(screen.queryByRole("button", { name: tr("video-stops.script.reopen") })).toBeNull();
  });
});

describe("ScriptStop: note, voice and language", () => {
  it("rewrites with a note and asks first when hand edits would be lost", async () => {
    const { act: send } = show();
    const note = screen.getByRole("textbox", { name: tr("video-stops.script.noteLabel") });
    fireEvent.change(note, { target: { value: "Daha kısa" } });
    await click(screen.getByRole("button", { name: tr("video-stops.script.rewrite") }));
    expect(send).toHaveBeenCalledWith({ type: "rewrite-script", note: "Daha kısa" });
    expect((note as HTMLTextAreaElement).value).toBe("");
    cleanup();

    const edited = show({ narrationEdit: { id: "e", at: "x", count: 2 } }, {}, { result: false });
    const box2 = screen.getByRole("textbox", { name: tr("video-stops.script.noteLabel") }) as HTMLTextAreaElement;
    fireEvent.change(box2, { target: { value: "Giriş değişsin" } });
    await click(screen.getByRole("button", { name: tr("video-stops.script.rewrite") }));
    expect(screen.getByRole("dialog", { name: tr("video-stops.confirm.noteTitle") })).toBeTruthy();
    expect(screen.getByText(tr("video-stops.confirm.edits", { n: 2 }))).toBeTruthy();
    await click(screen.getByRole("button", { name: tr("video-stops.confirm.no") }));
    expect(edited.act).not.toHaveBeenCalled();
    expect(box2.value).toBe("Giriş değişsin");
    await click(screen.getByRole("button", { name: tr("video-stops.script.rewrite") }));
    await click(screen.getByRole("button", { name: tr("video-stops.confirm.yes") }));
    expect(edited.act).toHaveBeenCalledWith({ type: "rewrite-script", note: "Giriş değişsin" });
    // Sunucu reddederse not kutuda kalır.
    expect(box2.value).toBe("Giriş değişsin");
  });

  it("keeps the voice section, plays the current voice and shows the quota", async () => {
    const play = vi.fn(async () => undefined);
    HTMLMediaElement.prototype.play = play;
    const quota = { providerId: "elevenlabs", quota: { used: 9000, limit: 10000, unit: "chars" }, needed: 400 } as EpisodeResponse["quota"];
    show({ voice: { s1: voice(3000) } }, { quota });
    expect(document.querySelector("[data-voice-change]")).toBeTruthy();
    await click(screen.getByRole("button", { name: tr("video-stops.voice.listen") }));
    expect(play).toHaveBeenCalled();
    // Tarayıcı çalmayı reddederse sessiz kalır.
    play.mockRejectedValueOnce(new Error("autoplay"));
    await click(screen.getByRole("button", { name: tr("video-stops.voice.listen") }));
    expect(screen.getByText(tr("video-stops.voice.quota", { left: "1.000", needed: "400" }))).toBeTruthy();
    cleanup();
    show({}, { quota: { ...quota!, needed: 2000 } });
    expect(screen.getByText(tr("video-stops.voice.quotaShort", { left: "1.000", needed: "2.000" })).className).toContain("text-kit-red");
    cleanup();
    show({ done: { voice: "x" } as EpisodeState["done"] }, { quota: { ...quota!, quota: { ...quota!.quota, used: 12000 } } });
    expect(screen.getByText(tr("video-stops.voice.quotaShort", { left: "0", needed: "400" }))).toBeTruthy();
  });

  it("asks before changing the language and says the voice may not fit", async () => {
    const { act: send } = show({}, {}, {});
    const lang = screen.getByRole("combobox", { name: tr("video-stops.lang.label") }) as HTMLSelectElement;
    expect([...lang.options].map((o) => o.value)).toContain("pt-BR");
    await act(async () => void fireEvent.change(lang, { target: { value: "tr" } }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await act(async () => void fireEvent.change(lang, { target: { value: "en" } }));
    const english = languageName("en", "tr");
    expect(screen.getByRole("dialog", { name: tr("video-stops.confirm.langTitle", { lang: english }) })).toBeTruthy();
    expect(screen.getByText(tr("video-stops.confirm.langBody"))).toBeTruthy();
    await click(screen.getByRole("button", { name: tr("video-stops.confirm.no") }));
    expect(send).not.toHaveBeenCalled();
    await act(async () => void fireEvent.change(lang, { target: { value: "en" } }));
    await click(screen.getByRole("button", { name: tr("video-stops.confirm.yes") }));
    expect(send).toHaveBeenCalledWith({ type: "set-lang", lang: "en" });
    cleanup();

    const other = renderIn(<ScriptStop data={makeData(makeState({ script, narrationEdit: { id: "e", at: "x" } }, { voiceId: "custom-voice", lang: "xx" }))} busy={false} act={vi.fn(async () => true)} />);
    const langBox = screen.getByRole("combobox", { name: tr("video-stops.lang.label") }) as HTMLSelectElement;
    expect(langBox.value).toBe("xx");
    await act(async () => void fireEvent.change(langBox, { target: { value: "de" } }));
    expect(screen.getByText(tr("video-stops.confirm.voice", { lang: languageName("de", "tr") }))).toBeTruthy();
    expect(screen.getByText(tr("video-stops.confirm.edits", { n: 1 }))).toBeTruthy();
    expect(screen.queryByText(tr("video-stops.confirm.langBody"))).toBeNull();
    await click(screen.getByRole("button", { name: tr("common.close") }));
    expect(screen.queryByRole("dialog")).toBeNull();
    other.unmount();
  });

  it("locks the language after the approval and says how to change it", () => {
    const langBox = () => screen.getByRole("combobox", { name: tr("video-stops.lang.label") }) as HTMLSelectElement;
    show();
    expect(langBox().disabled).toBe(false);
    expect(screen.queryByText(tr("video-stops.lang.fixed"))).toBeNull();
    expect(screen.queryByText(tr("video-stops.lang.reopenFirst"))).toBeNull();
    cleanup();
    // Kadro onaylanmadan senaryo yeniden açılabilir.
    show({ approvals: { script: "x" } });
    expect(langBox().disabled).toBe(true);
    expect(screen.getByText(tr("video-stops.lang.reopenFirst"))).toBeTruthy();
    expect(screen.getByText(tr("video-stops.script.lockedSub"))).toBeTruthy();
    cleanup();
    // Bitmiş videoda yeniden açma yok: dil sabit kalır.
    show({ approvals: { script: "x", concept: "x", preview: "x" }, done: { cast: "x", render: "x" } as EpisodeState["done"] });
    expect(langBox().disabled).toBe(true);
    expect(screen.getByText(tr("video-stops.lang.fixed"))).toBeTruthy();
    expect(screen.getByText(tr("video-stops.script.approvedSub"))).toBeTruthy();
  });

  it("drops unsaved text once a rewrite starts, so it can't overwrite the new script", async () => {
    show();
    await type(box(1), "Yarım kalan");
    const lang = screen.getByRole("combobox", { name: tr("video-stops.lang.label") });
    await act(async () => void fireEvent.change(lang, { target: { value: "en" } }));
    await click(screen.getByRole("button", { name: tr("video-stops.confirm.yes") }));
    expect(box(1).value).toBe(script.scenes[0]!.narration);
    expect(screen.queryByText(tr("video-stops.script.unsaved", { n: 1 }))).toBeNull();
    await type(box(2), "Yine yarım");
    fireEvent.change(screen.getByRole("textbox", { name: tr("video-stops.script.noteLabel") }), { target: { value: "Daha kısa" } });
    await click(screen.getByRole("button", { name: tr("video-stops.script.rewrite") }));
    await click(screen.getByRole("button", { name: tr("video-stops.confirm.yes") }));
    expect(box(2).value).toBe(script.scenes[1]!.narration);
    cleanup();
    // Sunucu reddederse yazılan metin kaybolmaz.
    show({}, {}, { result: false });
    await type(box(1), "Yarım kalan");
    await act(async () => void fireEvent.change(screen.getByRole("combobox", { name: tr("video-stops.lang.label") }), { target: { value: "en" } }));
    await click(screen.getByRole("button", { name: tr("video-stops.confirm.yes") }));
    expect(box(1).value).toBe("Yarım kalan");
  });

  it("asks before rewriting from the sources when approvals or hand edits would go", async () => {
    const sources = async () => screen.findByRole("button", { name: rewriteName() });
    // Bitmiş video: onaylar ve ücretli adımlar gideceği için önce sorar.
    const finished = show({ approvals: { script: "x", concept: "x", preview: "x" }, done: { cast: "x", render: "x" } as EpisodeState["done"] }, {}, { result: false });
    await click(await sources());
    expect(screen.getByRole("dialog", { name: tr("video-stops.confirm.sourcesTitle") })).toBeTruthy();
    expect(screen.getByText(tr("video-stops.confirm.approvals"))).toBeTruthy();
    await click(screen.getByRole("button", { name: tr("video-stops.confirm.no") }));
    expect(finished.act).not.toHaveBeenCalled();
    await click(await sources());
    await click(screen.getByRole("button", { name: tr("video-stops.confirm.yes") }));
    expect(finished.act).toHaveBeenCalledExactlyOnceWith({ type: "rewrite-script" });
    cleanup();
    const edited = show({ narrationEdit: { id: "e", at: "x", count: 2 } });
    await click(await sources());
    expect(screen.getByText(tr("video-stops.confirm.edits", { n: 2 }))).toBeTruthy();
    expect(screen.queryByText(tr("video-stops.confirm.approvals"))).toBeNull();
    await click(screen.getByRole("button", { name: tr("video-stops.confirm.yes") }));
    expect(edited.act).toHaveBeenCalledExactlyOnceWith({ type: "rewrite-script" });
    cleanup();
    // Onay kaydı olmayan eski bitmiş videoda not da sorar.
    const old = show({ done: { cast: "x", render: "x" } as EpisodeState["done"] });
    fireEvent.change(screen.getByRole("textbox", { name: tr("video-stops.script.noteLabel") }), { target: { value: "Daha kısa" } });
    await click(screen.getByRole("button", { name: tr("video-stops.script.rewrite") }));
    expect(screen.getByRole("dialog", { name: tr("video-stops.confirm.noteTitle") })).toBeTruthy();
    expect(old.act).not.toHaveBeenCalled();
  });

  it("names languages in the screen language and falls back to the code", () => {
    expect(languageName("en", "en")).toBe("English");
    expect(languageName("not a code!", "en")).toBe("not a code!");
  });

  it("passes the research rewrite on and writes in English", async () => {
    const { act: send } = show({}, {}, { locale: "en" });
    expect(screen.getByRole("button", { name: en("video-stops.script.approve") })).toBeTruthy();
    await click(await screen.findByRole("button", { name: en("video-stops.sources.rewrite") }));
    expect(send).toHaveBeenCalledWith({ type: "rewrite-script" });
    cleanup();
    show({ story: undefined });
    await act(async () => undefined);
    expect(screen.queryByRole("button", { name: rewriteName() })).toBeNull();
  });
});

describe("ScriptStop: claims without a source", () => {
  const claim = (id: string, over: object = {}) => ({ id, sceneId: "s1", quote: "Bir zamanlar kahve yasaktı.", statement: "Kahve yasaktı.", kind: "fact", links: [], narrationHash: "h", updatedAt: "x", origin: "writer", fingerprint: id, status: "unreviewed", anchorCurrent: true, dependentShots: [], ...over });
  const link = (relation: string) => [{ sourceId: "k1", relation }];

  it("marks the scene and the claim, and only informs: the script can still be approved", async () => {
    const claims = [
      claim("c1"),
      claim("c2", { kind: "reconstruction", quote: "Bir zamanlar" }),
      // Yorum olgu değildir; kararı verilmiş, kaynağı olan ve cümlesi metinden silinmiş iddia da işaretlenmez.
      claim("c3", { kind: "interpretation" }),
      claim("c4", { status: "excluded" }),
      claim("c5", { status: "supported" }),
      claim("c6", { links: link("supports") }),
      claim("c7", { status: "stale", anchorCurrent: false, quote: "Kahve hiç gelmedi." }),
      // Bağlam bağlantısı dayanak değildir. Sahne sonradan değişse de cümle duruyorsa iddia hâlâ kaynaksızdır.
      claim("d1", { sceneId: "s2", quote: "Halk yine de içti.", links: link("context"), status: "stale", anchorCurrent: false }),
    ];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (url.endsWith("/research") ? json({ ...RESEARCH, claims }) : json({ error: "yok" }, 404))));
    show();
    const mark = await screen.findByRole("button", { name: tr("video-stops.sources.unsourcedMany", { n: 2 }) });
    expect(screen.getByRole("button", { name: tr("video-stops.sources.unsourcedOne") })).toBeTruthy();
    await click(mark);
    expect(document.querySelectorAll("[data-unsourced]")).toHaveLength(2);
    expect((screen.getByRole("button", { name: tr("video-stops.script.approve") }) as HTMLButtonElement).disabled).toBe(false);
    expect(box(1).value).toBe(script.scenes[0]!.narration);
  });
});
