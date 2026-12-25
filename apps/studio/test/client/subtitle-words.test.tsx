// @vitest-environment happy-dom
import { act as reactAct, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EpisodeState } from "@ys/pipeline/light";

const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => nav }));

import { LocaleProvider } from "../../src/app/locale-provider.tsx";
import { AltyaziKelimeleri } from "../../src/app/videos/[id]/subtitle-words.tsx";
import type { EpisodeResponse } from "../../src/lib/types.ts";
import { en, json, makeData, makeState, okAct, renderIn, tr } from "./fixtures.tsx";

const ID = "2026-10-31-kahve-abc123";
const URL = `/api/episodes/${ID}/pronunciations`;
const word = (text: string, startMs: number, endMs: number) => ({ text, startMs, endMs });
const WORDS = [word("Bir", 100, 300), word("C++'ın", 400, 800), word("tarihi.", 900, 1700), word("İkinci", 5000, 5400), word("sayfa", 5500, 5900)];
const view = (over: Record<string, unknown> = {}) => ({ lang: "tr", revision: 7, fingerprint: "fp", effective: [], shared: [], overrides: {}, pending: null, lines: { s1: [] }, outdated: [] as string[], ...over });
const impact = (over: Record<string, unknown> = {}) => ({ fingerprint: "fp2", revision: 8, rulesFingerprint: "rules", affected: ["s1", "s2"], voiceCost: { usd: 0.4, priceKnown: true, unknownProviders: [] }, ...over });

type Handler = (body: Record<string, unknown>, url: string) => Response | Promise<Response>;
let pronunciation: () => Response | Promise<Response>;
let timeline: () => Response | Promise<Response>;
let write: Handler;
let fetchMock: ReturnType<typeof vi.fn<(url: string, init?: RequestInit) => Promise<Response>>>;
beforeEach(() => {
  nav.push.mockClear();
  pronunciation = () => json(view());
  timeline = () => json({ words: WORDS });
  write = () => json({ ok: true });
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") return write(JSON.parse(init.body as string) as Record<string, unknown>, url);
    if (url === URL) return pronunciation();
    if (url === `/api/episodes/${ID}/timeline?words`) return timeline();
    throw new Error(`beklenmeyen istek: ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const makeVideo = (over: Partial<EpisodeState> = {}, input: Parameters<typeof makeState>[1] = {}, extra: Partial<EpisodeResponse> = {}) =>
  makeData(makeState({ done: { concept: "t", timeline: "t1" } as EpisodeState["done"], ...over }, input), extra);

type Props = Parameters<typeof AltyaziKelimeleri>[0];
async function show(over: Partial<Props> = {}, locale: "tr" | "en" = "tr") {
  const props: Props = { data: makeVideo(), ms: 0, pause: vi.fn(), busy: false, act: okAct(), finished: false, ...over };
  const out = renderIn(<AltyaziKelimeleri {...props} />, locale);
  await reactAct(async () => {});
  return {
    ...out,
    props,
    again: async (next: Partial<Props>) => {
      Object.assign(props, next);
      out.rerender(<LocaleProvider locale={locale}><AltyaziKelimeleri {...props} /></LocaleProvider>);
      await reactAct(async () => {});
    },
  };
}

const click = async (element: Element) => { await reactAct(async () => { fireEvent.click(element); }); };
const line = () => screen.getByRole("group", { name: tr("video-stops.words.label") });
const words = () => within(line()).getAllByRole("button", { name: /okunuşunu düzelt$/ }).map((b) => b.textContent);
const wordButton = (text: string) => within(line()).getByRole("button", { name: tr("video-stops.words.fix", { word: text }) });
const window_ = () => screen.queryByRole("dialog", { name: tr("video-stops.reads.label") });
const posts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "POST").map(([, init]) => JSON.parse(init!.body as string) as Record<string, unknown>);

describe("AltyaziKelimeleri: satır", () => {
  it("o anki altyazı satırını basılabilir kelimeler olarak gösterir; sessizlikte son satır kalır", async () => {
    const shown = await show({ words: WORDS });
    // İlk kelimeden önce de ilk satır görünür.
    expect(words()).toEqual(["Bir", "C++'ın", "tarihi."]);
    expect(screen.getByText(tr("video-stops.words.hint"))).toBeTruthy();
    await shown.again({ ms: 500 });
    expect(wordButton("C++'ın").className).toContain("border-kit-accent");
    expect(wordButton("Bir").className).not.toContain("border-kit-accent");
    await shown.again({ ms: 3000 });
    expect(words()).toEqual(["Bir", "C++'ın", "tarihi."]);
    await shown.again({ ms: 5600 });
    expect(words()).toEqual(["İkinci", "sayfa"]);
    // Kelimeler oynatıcıdan geldiyse zaman çizelgesi istenmez.
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([URL]);
  });

  it("kelime verilmezse sunucudan yalnız kelime zamanlarını okur", async () => {
    await show({ data: makeVideo({}, {}, { sourceRevision: "r1" }) });
    expect(words()).toEqual(["Bir", "C++'ın", "tarihi."]);
  });

  it.each([
    ["zaman çizelgesi yok", () => json({ error: "yok" }, 404)],
    ["istek düştü", () => Promise.reject(new Error("ağ yok"))],
    ["kelime yok", () => json({ words: [] })],
  ])("%s: satır çizilmez", async (_name, answer) => {
    timeline = answer;
    const { container } = await show();
    expect(container.textContent).toBe("");
  });

  it("okunuş görünümü okunamazsa satır çizilmez", async () => {
    pronunciation = () => json({ error: "x" }, 500);
    const { container } = await show({ words: WORDS, data: makeVideo({}, {}, { revision: "r2" }) });
    expect(container.textContent).toBe("");
  });

  it("kaldırılan satıra geç gelen kelimeler durumu değiştirmez", async () => {
    let answer!: (r: Response) => void;
    timeline = () => new Promise<Response>((resolve) => { answer = resolve; });
    const { unmount } = await show();
    unmount();
    await reactAct(async () => answer(json({ words: WORDS })));
    expect(screen.queryByRole("group")).toBeNull();
  });
});

describe("AltyaziKelimeleri: okunuş penceresi", () => {
  it("kelimeye basınca oynatma durur, ek ve noktalama atılmış kelimeyle pencere açılır; kayıttan sonra söyler", async () => {
    const shown = await show({ words: WORDS });
    await click(wordButton("C++'ın"));
    expect(shown.props.pause).toHaveBeenCalled();
    expect(within(window_()!).getByText("C++")).toBeTruthy();
    expect(document.activeElement).toBe(within(window_()!).getByLabelText(tr("video-stops.reads.spoken")));
    // Oynatıcı ilerlese de basılan satır yerinde kalır.
    await shown.again({ ms: 5600 });
    expect(words()).toEqual(["Bir", "C++'ın", "tarihi."]);
    fireEvent.change(within(window_()!).getByLabelText(tr("video-stops.reads.spoken")), { target: { value: "si plas plas" } });
    await click(within(window_()!).getByRole("button", { name: tr("common.save") }));
    expect(posts()).toContainEqual({ type: "put", scope: "shared", written: "C++", spoken: "si plas plas", revision: 7 });
    expect(window_()).toBeNull();
    expect(screen.getByRole("status").textContent).toBe(tr("video-stops.words.saved"));
    expect(document.activeElement).toBe(wordButton("C++'ın"));
    // Yeni kelimede eski kayıt bildirimi kalkar.
    await click(wordButton("Bir"));
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("Esc odağı kelimeye döndürür; satırdan çıkınca oynatıcının satırına döner", async () => {
    const shown = await show({ words: WORDS });
    await click(wordButton("tarihi."));
    await shown.again({ ms: 5600 });
    fireEvent.keyDown(window_()!, { key: "a" });
    expect(window_()).toBeTruthy();
    fireEvent.keyDown(window_()!, { key: "Escape" });
    expect(window_()).toBeNull();
    expect(document.activeElement).toBe(wordButton("tarihi."));
    // Odak satırın içinde dolaşırken satır değişmez.
    await reactAct(async () => wordButton("Bir").focus());
    expect(words()).toEqual(["Bir", "C++'ın", "tarihi."]);
    await reactAct(async () => (document.activeElement as HTMLElement).blur());
    expect(words()).toEqual(["İkinci", "sayfa"]);
  });

  it("klavyeyle satıra girilince satır donar", async () => {
    const shown = await show({ words: WORDS });
    await reactAct(async () => wordButton("Bir").focus());
    await shown.again({ ms: 5600 });
    expect(words()).toEqual(["Bir", "C++'ın", "tarihi."]);
  });

  it("dışarı basınca kapanır ve satır oynatıcıyı izler; pencere açıkken odak çıkışı satırı bırakmaz", async () => {
    const shown = await show({ words: WORDS });
    await click(wordButton("Bir"));
    await shown.again({ ms: 5600 });
    await reactAct(async () => (document.activeElement as HTMLElement).blur());
    expect(words()).toEqual(["Bir", "C++'ın", "tarihi."]);
    await reactAct(async () => { fireEvent.pointerDown(document.body); });
    expect(window_()).toBeNull();
    expect(words()).toEqual(["İkinci", "sayfa"]);
  });
});

describe("AltyaziKelimeleri: çıkmamış videoda sesi yenileme", () => {
  beforeEach(() => { pronunciation = () => json(view({ outdated: ["s1", "s2"] })); });
  const redo = () => screen.getByRole("button", { name: tr("video-stops.reads.redo") });
  const ask = () => screen.queryByRole("dialog", { name: tr("video-stops.words.redoTitle") });

  it("neyin yeniden üretileceğini ve ses tutarını sorar; onaylanınca uygular ve sürdürür", async () => {
    write = (body) => (body.type === "preview" ? json(impact()) : json({ ok: true }));
    const shown = await show({ words: WORDS });
    expect(screen.getByText(tr("video-stops.words.outdated", { n: 2 }))).toBeTruthy();
    await click(redo());
    const dialog = ask()!;
    expect(within(dialog).getByText(`${tr("video-stops.words.redoAll", { n: 2 })} ${tr("video-stops.words.approveAgain")}`)).toBeTruthy();
    expect(within(dialog).getByText(/Yeni ses, tahmin: .*\$0,40/)).toBeTruthy();
    expect(within(dialog).getByText(tr("video-stops.words.restCost"))).toBeTruthy();
    await click(within(dialog).getByRole("button", { name: tr("common.cancel") }));
    expect(ask()).toBeNull();
    await click(redo());
    await click(within(ask()!).getByRole("button", { name: tr("common.close") }));
    expect(ask()).toBeNull();
    expect(shown.props.act).not.toHaveBeenCalled();

    await click(redo());
    await click(within(ask()!).getByRole("button", { name: tr("video-stops.reads.redo") }));
    expect(posts().at(-1)).toEqual({ type: "apply", fingerprint: "fp2", revision: 8, rulesFingerprint: "rules" });
    expect(shown.props.act).toHaveBeenCalledWith({ type: "resume" });
  });

  it("footage'da resim uyarısı yazmaz; tutar bilinmiyorsa $0 demez", async () => {
    write = () => json(impact({ voiceCost: undefined }));
    await show({ words: WORDS, data: makeVideo({}, { footage: { sources: [] } as never, autoApprove: true }) });
    await click(redo());
    expect(within(ask()!).getByText(`${tr("video-stops.words.redoVoiceOnly", { n: 2 })} ${tr("video-stops.words.noApproval")}`)).toBeTruthy();
    expect(within(ask()!).getByText(tr("video-stops.words.voiceUnknown"))).toBeTruthy();
    expect(within(ask()!).queryByText(tr("video-stops.words.restCost"))).toBeNull();
    expect(ask()!.textContent).not.toContain("$0");
  });

  it("etkilenen sahne kalmadıysa sormadan görünümü yeniler", async () => {
    write = () => json(impact({ affected: [] }));
    await show({ words: WORDS });
    pronunciation = () => json(view());
    await click(redo());
    expect(ask()).toBeNull();
    expect(screen.queryByRole("button", { name: tr("video-stops.reads.redo") })).toBeNull();
  });

  it("sunucunun hatasını gösterir; iş sürerken düğme kapalıdır", async () => {
    write = () => json({ error: "Sözlük değişti" }, 400);
    const shown = await show({ words: WORDS });
    await click(redo());
    expect(screen.getByRole("alert").textContent).toBe("Sözlük değişti");
    await shown.again({ busy: true });
    expect((redo() as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("AltyaziKelimeleri: çıkmış videoda", () => {
  const copyButton = () => screen.queryByRole("button", { name: tr("video-stops.words.copy") });

  it("önceki videonun saklanacağını söyler; eski okunuş yoksa kopya düğmesi yok", async () => {
    await show({ words: WORDS, finished: true });
    expect(screen.getByText(tr("video-stops.words.finished"))).toBeTruthy();
    expect(copyButton()).toBeNull();
  });

  it("aynı sesle kopya açabilir ve ona gider", async () => {
    pronunciation = () => json(view({ outdated: ["s1"] }));
    write = () => json({ ids: ["kopya-1"] });
    await show({ words: WORDS, finished: true, projectId: "p1", data: makeVideo({}, { voiceId: "v1" }) });
    expect(screen.getByText(`${tr("video-stops.words.outdated", { n: 1 })} ${tr("video-stops.words.copyNote")}`)).toBeTruthy();
    expect(screen.getByRole("button", { name: tr("video-stops.reads.redo") })).toBeTruthy();
    await click(copyButton()!);
    expect(fetchMock.mock.calls.at(-1)![0]).toBe(`/api/episodes/${ID}/action`);
    expect(posts()).toEqual([{ type: "copy-voice", voiceId: "v1", projectId: "p1" }]);
    expect(nav.push).toHaveBeenCalledWith("/videos/kopya-1");
    // Yeni sayfa açılana kadar ikinci basış ikinci bir kopya açamaz.
    await click(copyButton()!);
    expect((copyButton() as HTMLButtonElement).disabled).toBe(true);
    expect(posts()).toHaveLength(1);
  });

  it("bitmiş videoda okunuşu aynı bölümde yeniler", async () => {
    pronunciation = () => json(view({ outdated: ["s1"] }));
    write = (body) => body.type === "preview" ? json(impact()) : json({ ok: true });
    const shown = await show({ words: WORDS, finished: true });
    await click(screen.getByRole("button", { name: tr("video-stops.reads.redo") }));
    const dialog = screen.getByRole("dialog", { name: tr("video-stops.words.redoTitle") });
    await click(within(dialog).getByRole("button", { name: tr("video-stops.reads.redo") }));
    expect(posts().at(-1)).toMatchObject({ type: "apply" });
    expect(shown.props.act).toHaveBeenCalledWith({ type: "resume" });
    expect(nav.push).not.toHaveBeenCalled();
  });

  it.each([
    ["sunucu hatası", () => json({ error: "Kopyalanamadı" }, 400), "Kopyalanamadı"],
    ["gövdesiz hata", () => new Response("x", { status: 500 }), "HTTP 500"],
  ])("kopya açılamazsa nedeni yazar: %s", async (_name, answer, message) => {
    pronunciation = () => json(view({ outdated: ["s1"] }));
    write = answer;
    await show({ words: WORDS, finished: true });
    await click(copyButton()!);
    expect(posts()).toEqual([{ type: "copy-voice", voiceId: "" }]);
    expect(screen.getByRole("alert").textContent).toBe(message);
    expect(nav.push).not.toHaveBeenCalled();
    expect((copyButton() as HTMLButtonElement).disabled).toBe(false);
  });

  it("kopyalanamayan videoda da sesi yerinde yenilemeyi sunar", async () => {
    pronunciation = () => json(view({ outdated: ["s1"] }));
    await show({ words: WORDS, finished: true, data: makeVideo({}, { motion: true as never }) }, "en");
    expect(screen.getByText(en("video-stops.words.finished"))).toBeTruthy();
    expect(screen.queryByRole("button", { name: en("video-stops.words.copy") })).toBeNull();
    expect(screen.getByRole("button", { name: en("video-stops.reads.redo") })).toBeTruthy();
  });
});
