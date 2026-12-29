// @vitest-environment happy-dom
import { act, cleanup, fireEvent, renderHook, screen, waitFor, within } from "@testing-library/react";
import { useState, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => <a href={href} {...rest}>{children}</a> }));

import { isVoysLity, SesKutuphanesi, useVoiceNames } from "../../src/ui/kit/voice-library.tsx";
import { SesSecici, type VoiceValue } from "../../src/ui/kit/voice-pick.tsx";
import type { VoiceRow } from "../../src/lib/voyslity-types.ts";
import { voiceName } from "../../src/lib/voice-label.ts";
import { en, json, renderIn, tr } from "./fixtures.tsx";

const voice = (id: string, over: Partial<VoiceRow> = {}): VoiceRow => ({ id, name: `Ad ${id}`, languages: [], preview: true, usable: true, ...over });
const page = (voices: VoiceRow[], hasMore = false, total?: number) => ({ voices, hasMore, ...(total === undefined ? {} : { total }) });

let lists: URL[] = [];
let answer: (url: URL, signal: AbortSignal) => Response | Promise<Response>;
let names: Record<string, string> = {};
let play: ReturnType<typeof vi.fn>;
let pause: ReturnType<typeof vi.fn>;

beforeEach(() => {
  lists = [];
  names = {};
  answer = () => json(page([voice("ses1")]));
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input, "http://localhost");
    if (url.pathname.endsWith("/names")) return json({ names });
    lists.push(url);
    return answer(url, init!.signal!);
  }));
  play = vi.fn(async () => {});
  pause = vi.fn();
  vi.spyOn(window.HTMLMediaElement.prototype, "play").mockImplementation(play as never);
  vi.spyOn(window.HTMLMediaElement.prototype, "pause").mockImplementation(pause as never);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const press = async (el: Element) => { await act(async () => void fireEvent.click(el)); };
const change = async (el: Element, value: string) => { await act(async () => void fireEvent.change(el, { target: { value } })); };
const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
const select = (name: Parameters<typeof tr>[0]) => screen.getByRole("combobox", { name: tr(name) }) as HTMLSelectElement;
const search = () => screen.getByRole("searchbox") as HTMLInputElement;
const audio = () => document.querySelector("audio")!;
const rows = () => [...document.querySelectorAll("[data-voice]")].map((el) => el.getAttribute("data-voice"));

async function open(props: Partial<Parameters<typeof SesKutuphanesi>[0]> = {}) {
  const onPick = vi.fn();
  const rendered = renderIn(<SesKutuphanesi value="" lang="tr" onPick={onPick} {...props} />);
  await press(screen.getByRole("button", { name: props.speaker ? tr("voice-library.openFor", { name: props.speaker }) : tr("voice-library.open") }));
  return { onPick, rendered };
}

describe("ses listesi penceresi", () => {
  it("videonun diliyle açılır, adları ve bilinen etiketleri yazar; seçince kimliği verir ve kapanır", async () => {
    answer = () => json(page([
      voice("ses1", { gender: "female", age: "middle_aged", accent: "istanbul", useCase: "narrative_story", description: "Sakin" }),
      voice("ses2", { gender: "başka", age: "bilinmeyen", preview: false }),
    ], false, 2));
    const { onPick } = await open({ lang: "tr-TR", value: "ses1" });
    await screen.findByText("Ad ses1", { exact: false });
    expect(lists[0]!.search).toBe("?language=tr&page=1");
    expect(select("voice-library.language").value).toBe("tr");
    expect(document.activeElement).toBe(search());
    expect(screen.getByText(tr("voice-library.shownOf", { n: 2, total: 2 }))).toBeTruthy();
    expect(screen.getByText(`${tr("voice-library.gender.female")} · ${tr("voice-library.age.middle_aged")} · istanbul · ${tr("voice-library.useCase.narrative_story")}`)).toBeTruthy();
    expect(screen.getByText("başka · bilinmeyen")).toBeTruthy();
    expect(screen.getByText("Sakin")).toBeTruthy();
    expect(screen.getByText(tr("voice-library.current"))).toBeTruthy();
    expect(screen.getByText(tr("voice-library.noPreview"))).toBeTruthy();
    await press(button(tr("voice-library.pickNamed", { name: "Ad ses2" })));
    expect(onPick).toHaveBeenCalledWith("ses2");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("kullanılamayan sesler kapalıdır ve nedeni yazar; örneği yine dinlenir", async () => {
    answer = () => json(page([voice("a", { usable: false, restriction: "paid" }), voice("b", { usable: false, restriction: "locked" }), voice("c", { usable: false })]));
    await open({ lang: "xx" });
    await screen.findByText("Ad a");
    expect(lists[0]!.search).toBe("?page=1");
    expect(screen.getByText(tr("voice-library.shown", { n: 3 }))).toBeTruthy();
    for (const key of ["paid", "locked", "other"] as const) expect(screen.getByText(tr(`voice-library.unusable.${key}`))).toBeTruthy();
    expect(button(tr("voice-library.pickNamed", { name: "Ad a" })).disabled).toBe(true);
    expect(button(tr("voice-library.playNamed", { name: "Ad a" })).disabled).toBe(false);
  });

  it("örnekler tek tek çalar ve durur; çalamazsa söyler", async () => {
    answer = () => json(page([voice("a"), voice("b c")]));
    const { rendered } = await open();
    await screen.findByText("Ad a");
    await press(button(tr("voice-library.playNamed", { name: "Ad a" })));
    expect(audio().getAttribute("src")).toBe("/api/voices/voyslity/preview?id=a");
    pause.mockClear();
    await press(button(tr("voice-library.playNamed", { name: "Ad b c" })));
    expect(audio().getAttribute("src")).toBe("/api/voices/voyslity/preview?id=b%20c");
    expect(screen.queryByRole("button", { name: tr("voice-library.stopNamed", { name: "Ad a" }) })).toBeNull();
    await press(button(tr("voice-library.stopNamed", { name: "Ad b c" })));
    expect(pause).toHaveBeenCalledTimes(1);
    // Durdurulduktan sonraki ses hatası bildirilmez.
    await act(async () => void fireEvent.error(audio()));
    expect(screen.queryByText(tr("voice-library.playFailed"))).toBeNull();
    await press(button(tr("voice-library.playNamed", { name: "Ad a" })));
    await act(async () => void fireEvent.ended(audio()));
    expect(button(tr("voice-library.playNamed", { name: "Ad a" }))).toBeTruthy();
    await press(button(tr("voice-library.playNamed", { name: "Ad a" })));
    await act(async () => void fireEvent.error(audio()));
    expect(screen.getByRole("alert").textContent).toBe(tr("voice-library.playFailed"));
    play.mockRejectedValueOnce(new Error("engel"));
    await press(button(tr("voice-library.playNamed", { name: "Ad b c" })));
    expect(screen.getByRole("alert").textContent).toBe(tr("voice-library.playFailed"));
    // Başkasına geçildiğinde kesilen çalmanın reddi hata değildir.
    let reject!: (error: Error) => void;
    play.mockImplementationOnce(() => new Promise((_resolve, no) => { reject = no; }));
    await press(button(tr("voice-library.playNamed", { name: "Ad a" })));
    await press(button(tr("voice-library.playNamed", { name: "Ad b c" })));
    await act(async () => reject(new Error("kesildi")));
    expect(screen.queryByRole("alert")).toBeNull();
    // Filtre değişince çalan örnek durur: sesi yeni listede olmayabilir.
    await press(button(tr("voice-library.playNamed", { name: "Ad a" })));
    pause.mockClear();
    await change(select("voice-library.gender"), "female");
    expect(pause).toHaveBeenCalled();
    await screen.findByText("Ad a");
    expect(screen.queryByRole("button", { name: tr("voice-library.stopNamed", { name: "Ad a" }) })).toBeNull();
    rendered.unmount();
  });

  it("filtreler hemen, arama yazmayı bitirince sorulur; temizlemek dili de kaldırır", async () => {
    await open();
    await screen.findByText("Ad ses1");
    expect(select("voice-library.sort").options[0]!.textContent).toBe(tr("voice-library.sort.trending"));
    expect([...select("voice-library.sort").options].map((one) => one.value)).toEqual(["", "latest", "most_users", "character_usage"]);
    await change(select("voice-library.gender"), "female");
    await change(select("voice-library.quality"), "famous");
    await waitFor(() => expect(lists.at(-1)!.search).toBe("?language=tr&gender=female&quality=famous&page=1"));
    const before = lists.length;
    vi.useFakeTimers();
    await change(search(), "a");
    await act(async () => void vi.advanceTimersByTimeAsync(400));
    await change(search(), " ayşe ");
    await act(async () => void vi.advanceTimersByTimeAsync(499));
    expect(lists).toHaveLength(before);
    await act(async () => void vi.advanceTimersByTimeAsync(1));
    expect(lists).toHaveLength(before + 1);
    expect(lists.at(-1)!.searchParams.get("search")).toBe("ayşe");
    await press(button(tr("voice-library.clear")));
    await act(async () => void vi.advanceTimersByTimeAsync(500));
    expect(search().value).toBe("");
    expect(lists.at(-1)!.search).toBe("?page=1");
    expect(screen.queryByRole("button", { name: tr("voice-library.clear") })).toBeNull();
  });

  it("devamını yükler, yinelenen sesi bir kez gösterir ve eski yanıtı yok sayar", async () => {
    answer = (url) => json(url.searchParams.get("page") === "1" ? page([voice("a")], true) : page([voice("a"), voice("b")]));
    await open();
    await screen.findByText("Ad a");
    await press(button(tr("voice-library.more")));
    await screen.findByText("Ad b");
    expect(rows()).toEqual(["a", "b"]);
    expect(screen.queryByRole("button", { name: tr("voice-library.more") })).toBeNull();

    const held: { signal: AbortSignal; resolve: (res: Response) => void; reject: (error: Error) => void }[] = [];
    answer = (_url, signal) => new Promise((resolve, reject) => held.push({ signal, resolve, reject }));
    await change(select("voice-library.gender"), "female");
    expect(screen.getByText(tr("voice-library.loading"))).toBeTruthy();
    expect(rows()).toEqual([]);
    await change(select("voice-library.gender"), "male");
    await change(select("voice-library.gender"), "neutral");
    expect(held[0]!.signal.aborted).toBe(true);
    await act(async () => held[2]!.resolve(json(page([voice("yeni")]))));
    await act(async () => held[0]!.resolve(json(page([voice("eski")]))));
    await act(async () => held[1]!.reject(new Error("abort")));
    expect(rows()).toEqual(["yeni"]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("boş sonuç söylenir", async () => {
    answer = () => json(page([]));
    await open();
    expect(await screen.findByText(tr("voice-library.empty"))).toBeTruthy();
  });

  it.each([
    [() => json({ code: "busy", retryAfter: 12 }, 429), tr("voice-library.error.busy", { sec: 12 })],
    [() => json({ code: "busy" }, 429), tr("voice-library.error.busy", { sec: 60 })],
    [() => json({ code: "licence" }, 502), tr("voice-library.error.licence")],
    [() => json({ code: "tuhaf" }, 500), tr("voice-library.error.unavailable")],
    [() => json({}, 500), tr("voice-library.error.unavailable")],
    [() => json({}), tr("voice-library.error.unavailable")],
    [() => new Response("<html>"), tr("voice-library.error.unavailable")],
  ])("hata düz sözle yazılır ve yeniden denenir (%#)", async (response, text) => {
    answer = response;
    await open();
    expect((await screen.findByRole("alert")).textContent).toContain(text);
    answer = () => json(page([voice("ses1")]));
    await press(button(tr("common.retry")));
    expect(await screen.findByText("Ad ses1")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each(["noKey", "key"] as const)("%s: Bağlantılar ekranına yollar", async (code) => {
    answer = () => json({ code }, 409);
    await open();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(tr(`voice-library.error.${code}`));
    expect(within(alert).getByRole("link", { name: tr("voice-library.connect") }).getAttribute("href")).toBe("/settings/connections");
  });

  it("İngilizce arayüzde dil adları ve metinler İngilizcedir", async () => {
    renderIn(<SesKutuphanesi value="" lang="en" onPick={vi.fn()} />, "en");
    await press(screen.getByRole("button", { name: en("voice-library.open") }));
    await screen.findByText("Ad ses1");
    const language = screen.getByRole("combobox", { name: en("voice-library.language") }) as HTMLSelectElement;
    expect([...language.options].find((one) => one.value === "tr")!.textContent).toBe("Turkish");
  });

  it("seçili sesin adı bilinirse yazılır; kapalıyken açılmaz", async () => {
    names = { ses1: "Ayşe" };
    await (async () => renderIn(<SesKutuphanesi value="ses1" lang="tr" speaker="Ada" disabled onPick={vi.fn()} />))();
    expect(await screen.findByText(tr("voice-library.picked", { name: "Ayşe" }))).toBeTruthy();
    expect(button(tr("voice-library.openFor", { name: "Ada" })).disabled).toBe(true);
  });

  it("pencere kapatılınca seçim yapılmaz", async () => {
    const { onPick } = await open({ speaker: "Ada" });
    await press(button(tr("common.close")));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onPick).not.toHaveBeenCalled();
  });
});

describe("ses adları", () => {
  it("yalnız VoysLity kimlikleri sorulur; okunamazsa kimlik kalır", async () => {
    expect(isVoysLity(undefined)).toBe(false);
    expect(isVoysLity("elevenlabs:tts")).toBe(false);
    const fetchMock = vi.fn(async () => json({ names: { a: "A" } }));
    vi.stubGlobal("fetch", fetchMock);
    renderHook(() => useVoiceNames([undefined, { providerId: "elevenlabs:tts", voiceId: "x" }, { providerId: "voyslity:v3" }]));
    expect(fetchMock).not.toHaveBeenCalled();
    const known = renderHook(() => useVoiceNames([{ providerId: "voyslity:v3", voiceId: "b" }, { providerId: "voyslity:v3", voiceId: "a" }, { providerId: "voyslity:v3", voiceId: "a" }]));
    await waitFor(() => expect(known.result.current).toEqual({ a: "A" }));
    expect(fetchMock).toHaveBeenCalledWith("/api/voices/voyslity/names?ids=a%2Cb", { cache: "no-store" });
    for (const reply of [async () => json({}, 500), async () => json({}), async () => { throw new Error("ağ"); }]) {
      vi.stubGlobal("fetch", vi.fn(reply));
      const none = renderHook(() => useVoiceNames([{ providerId: "voyslity:v3", voiceId: "a" }]));
      await act(async () => {});
      expect(none.result.current).toEqual({});
      none.unmount();
    }
    let late!: (res: Response) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => { late = resolve; })));
    const gone = renderHook(() => useVoiceNames([{ providerId: "voyslity:v3", voiceId: "a" }]));
    gone.unmount();
    await act(async () => late(json({ names: { a: "A" } })));
  });

  it("ses satırında ad, yoksa kimlik yazar", () => {
    const pick = { providerId: "voyslity:v3", voiceId: "ses1" };
    expect(voiceName(pick, [], tr, { ses1: "Ayşe" })).toBe("Ayşe · voyslity:v3");
    expect(voiceName(pick, [], tr)).toBe("ses1 · voyslity:v3");
  });
});

describe("konuşanın sesi", () => {
  const services = [
    { id: "voyslity:v3", service: "voyslity", model: "v3", billing: "paid" as const, needsVoiceId: true },
    { id: "local:say", service: "say", model: "say", billing: "free" as const, needsVoiceId: false },
  ];
  function Field({ onChange }: { onChange: (value: VoiceValue | undefined) => void }) {
    const [value, setValue] = useState<VoiceValue | undefined>({ providerId: "voyslity:v3" });
    return <SesSecici value={value} services={services} lang="tr" empty="—" onChange={(next) => { setValue(next); onChange(next); }} />;
  }

  it("listeden seçilen kimlik aynı alana yazılır; elle yazmak da sürer; başka serviste liste yoktur", async () => {
    const onChange = vi.fn();
    renderIn(<Field onChange={onChange} />);
    const field = () => screen.getByRole("textbox", { name: tr("series.voice.id") }) as HTMLInputElement;
    await change(field(), "elle");
    expect(onChange).toHaveBeenLastCalledWith({ providerId: "voyslity:v3", voiceId: "elle" });
    await press(button(tr("voice-library.open")));
    await press(await screen.findByRole("button", { name: tr("voice-library.pickNamed", { name: "Ad ses1" }) }));
    expect(onChange).toHaveBeenLastCalledWith({ providerId: "voyslity:v3", voiceId: "ses1" });
    expect(field().value).toBe("ses1");
    await change(screen.getByRole("combobox", { name: tr("series.voice.service") }), "local:say");
    expect(screen.queryByRole("button", { name: tr("voice-library.open") })).toBeNull();
  });
});
