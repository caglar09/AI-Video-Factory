// @vitest-environment happy-dom
import type { EpisodeState } from "@ys/pipeline/light";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => nav }));
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => <a href={href} {...rest}>{children}</a> }));

import { LocaleProvider } from "../../src/app/locale-provider.tsx";
import { offersVoice, VoiceChange, type VoiceView } from "../../src/app/videos/[id]/voice-change.tsx";
import { VoiceField } from "../../src/app/videos/[id]/voice-field.tsx";
import { VOICES } from "../../src/lib/voices.ts";
import { json, makeData, makeState, okAct, renderIn, tr } from "./fixtures.tsx";

const ID = "2026-10-31-kahve-abc123";
const service = (id: string, over: Partial<VoiceView["services"][number]> = {}): VoiceView["services"][number] => ({ id, service: id.split(":")[0]!, model: id.split(":").at(-1)!, billing: "free", needsVoiceId: false, ...over });
const SERVICES = [
  service("openai:omni:s3-pro", { service: "openai:omni", name: "OmniRoute", billing: "unknown" }),
  service("openai:omni:s3-free", { service: "openai:omni", name: "OmniRoute" }),
  service("elevenlabs:tts", { model: "v3", billing: "paid", needsVoiceId: true }),
  service("local:say", { service: "say", needsVoiceId: true }),
  service("baska:tts"),
];
const view = (over: Partial<VoiceView> = {}): VoiceView => ({ impact: "retime", services: SERVICES, voiceId: "", sentence: "Bir zamanlar kahve yasaktı.", ...over });
const cost = (over = {}) => ({ usd: 0, priceKnown: false, unknownProviders: ["openai:omni:s3-pro"], ...over });
const QUOTE = { sentence: "Bir zamanlar kahve yasaktı.", sample: cost(), all: cost({ usd: 0.5, priceKnown: true, unknownProviders: [] }) };

type Posted = Record<string, unknown>;
/** Ses ucu: GET görünümü, POST tutar ve örnek; kopya `action` ucuna gider. */
function api(current: () => VoiceView | Response, post: (body: Posted, url: string) => Response | Promise<Response> = (body) => json(body.type === "quote" ? QUOTE : { key: "assets/o.mp3" })) {
  const posted: Posted[] = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (!init?.method) {
      const next = current();
      return next instanceof Response ? next : json(next);
    }
    const body = JSON.parse(String(init.body)) as Posted;
    posted.push(body);
    return post(body, url);
  });
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, posted };
}

const state = (over: Partial<EpisodeState> = {}, input: Partial<EpisodeState["input"]> = {}) => makeState({ done: {}, ...over }, input);
async function show(current = state(), props: { busy?: boolean; act?: ReturnType<typeof okAct>; defaultOpen?: boolean; projectId?: string } = {}) {
  const send = props.act ?? okAct();
  const rendered = renderIn(<VoiceChange data={makeData(current)} busy={props.busy ?? false} act={send} defaultOpen={props.defaultOpen} projectId={props.projectId} />);
  await act(async () => {});
  return { send, rendered };
}
const box = (name: Parameters<typeof tr>[0]) => screen.getByRole("combobox", { name: tr(name) }) as HTMLSelectElement;
const field = () => screen.getByRole("textbox", { name: tr("video-stops.voice.id") }) as HTMLInputElement;
const button = (name: Parameters<typeof tr>[0]) => screen.getByRole("button", { name: tr(name) }) as HTMLButtonElement;
const choose = async (el: HTMLElement, value: string) => { await act(async () => void fireEvent.change(el, { target: { value } })); };
const press = async (el: Element) => { await act(async () => void fireEvent.click(el)); };
/** Tutar 300 ms sonra sorulur. */
const priced = () => screen.findByText(new RegExp(tr("video-stops.voice.allPrice", { price: "" })));

beforeEach(() => nav.push.mockClear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Sesi değiştir: senaryosu olan video", () => {
  it("anlatım değişince ses görünümünü yeniden ister", async () => {
    const scripted = (narration: string) => state({ script: { title: "t", scenes: [{ id: "s1", narration }] } } as never);
    const { fetchMock } = api(() => view());
    const { rendered, send } = await show(scripted("bir"));
    await act(async () => rendered.rerender(<LocaleProvider locale="tr"><VoiceChange data={makeData(scripted("iki"))} busy={false} act={send} /></LocaleProvider>));
    expect(fetchMock.mock.calls.filter(([, init]) => !(init as RequestInit | undefined)?.method)).toHaveLength(2);
  });
});

describe("Sesi değiştir: nerede görünür", () => {
  it("sesi olmayan ya da kopyalanamayan videoda hiç çizilmez", async () => {
    expect(offersVoice(state())).toBe(true);
    expect(offersVoice(state({}, { youtube: { url: "u" } } as never))).toBe(false);
    expect(offersVoice(state({}, { footage: { narration: false } } as never))).toBe(false);
    expect(offersVoice(state({}, { motion: { narration: false } } as never))).toBe(false);
    expect(offersVoice(state({ done: { render: "t" } }, { footage: { narration: true } } as never))).toBe(true);
    expect(offersVoice(state({ done: { render: "t" } }, { motion: { narration: true } } as never))).toBe(true);
    const { fetchMock } = api(() => view());
    const hidden = state({}, { youtube: { url: "u" } } as never);
    await show(hidden);
    renderIn(<VoiceField data={makeData(hidden)} busy={false} act={okAct()} />);
    expect(document.querySelector("[data-part=ses-degistir]")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("kapalı gelirse açılınca okur; sunucu ses yok derse boş kalır", async () => {
    const { fetchMock } = api(() => view({ impact: "none" }));
    await show(state(), { defaultOpen: false });
    expect(fetchMock).not.toHaveBeenCalled();
    await press(button("video-stops.voice.title"));
    expect(fetchMock).toHaveBeenCalledWith(`/api/episodes/${ID}/voice`, { cache: "no-store" });
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("okunamazsa söyler ve yeniden dener", async () => {
    let answer: VoiceView | Response = json({ error: "x" }, 500);
    api(() => answer);
    await show();
    expect(screen.getByRole("alert").textContent).toContain(tr("video-stops.voice.failed"));
    // Beklenmeyen gövde de hatadır.
    answer = json({});
    await press(button("common.retry"));
    expect(screen.getByRole("alert")).toBeTruthy();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("ağ yok"); }));
    await press(button("common.retry"));
    expect(screen.getByRole("alert")).toBeTruthy();
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {})));
    await press(button("common.retry"));
    expect(screen.getByRole("status").textContent).toBe(tr("video-stops.voice.loading"));
  });

  it("geç gelen cevap kapatılan bölüme yazılmaz", async () => {
    for (const settle of ["resolve", "reject"] as const) {
      let done!: () => void;
      vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((res, rej) => { done = () => (settle === "resolve" ? res(json(view())) : rej(new Error("x"))); })));
      const { rendered } = await show();
      rendered.unmount();
      await act(async () => done());
    }
    expect(screen.queryByRole("combobox")).toBeNull();
  });
});

describe("Sesi değiştir: seçim", () => {
  it("servis, model ve ses adı; servis değişince eski ad taşınmaz, kayıtlı servise dönülünce geri gelir", async () => {
    const { posted } = api(() => view({ choice: { providerId: "openai:omni:s3-pro", voiceId: "nova" } }));
    await show();
    const serviceBox = box("video-stops.voice.service");
    expect([...serviceBox.options].map((o) => o.textContent)).toEqual([tr("video-stops.voice.auto"), "OmniRoute", tr("connections.name.elevenlabs"), tr("connections.name.say"), "baska"]);
    expect(serviceBox.value).toBe("openai:omni");
    expect(field().value).toBe("nova");
    expect(button("video-stops.voice.apply").disabled).toBe(true);
    await choose(box("video-stops.voice.model"), "openai:omni:s3-free");
    expect(field().value).toBe("nova");

    // ElevenLabs hazır ses sunar; elle yazma da seçilebilir.
    await choose(serviceBox, "elevenlabs");
    const voices = box("video-stops.voice.label");
    expect(voices.value).toBe(VOICES[0]!.id);
    expect([...voices.options].map((o) => o.value)).not.toContain("");
    await choose(voices, VOICES[1]!.id);
    expect(voices.value).toBe(VOICES[1]!.id);
    await choose(voices, "__own");
    await choose(field(), "benim-sesim");
    expect(voices.value).toBe("__own");

    await choose(serviceBox, "say");
    expect(field().value).toBe("");
    expect(screen.getByText(tr("video-stops.voice.idRequired"))).toBeTruthy();
    expect(button("video-stops.voice.apply").disabled).toBe(true);
    expect(button("video-stops.voice.sample").disabled).toBe(true);

    await choose(serviceBox, "openai:omni");
    expect(field().value).toBe("nova");
    expect(box("video-stops.voice.model").value).toBe("openai:omni:s3-pro");
    expect(screen.getByText(tr("video-stops.voice.idHint"))).toBeTruthy();

    await choose(serviceBox, "");
    expect(screen.queryByRole("combobox", { name: tr("video-stops.voice.model") })).toBeNull();
    expect(box("video-stops.voice.label").value).toBe("");
    await priced();
    expect(posted.at(-1)).toEqual({ type: "quote", providerId: "", voiceId: "" });
  });

  it("bağlı olmayan seçili servisi söyler; servis yoksa bağlantılara götürür", async () => {
    api(() => view({ choice: { providerId: "openai:eski:m" }, services: [] }));
    await show();
    expect(screen.getByRole("alert").textContent).toBe(tr("video-stops.voice.missing", { service: "openai:eski:m" }));
    expect(screen.getByText(tr("video-stops.voice.none"))).toBeTruthy();
    expect(screen.getByRole("link", { name: tr("video-stops.voice.connect") }).getAttribute("href")).toBe("/settings/connections");
    expect(box("video-stops.voice.service").value).toBe("");
  });

  it("kayıtlı servis yokken listeden ayrılıp dönmek eski sesi korur", async () => {
    api(() => view({ voiceId: "ozel-kimlik" }));
    await show();
    expect(box("video-stops.voice.label").value).toBe("__own");
    expect(field().value).toBe("ozel-kimlik");
    await choose(box("video-stops.voice.service"), "baska");
    expect(field().value).toBe("");
    await choose(box("video-stops.voice.service"), "");
    expect(field().value).toBe("ozel-kimlik");
  });

  it("eski seçim bağlı değilken Otomatik seçmek sesi taşımaz", async () => {
    api(() => view({ choice: { providerId: "openai:eski:m", voiceId: "v" } }));
    await show();
    await choose(box("video-stops.voice.service"), "baska");
    await choose(box("video-stops.voice.service"), "");
    expect(box("video-stops.voice.label").value).toBe("");
  });
});

describe("Sesi değiştir: tutar, örnek, uygulama", () => {
  it("tutarı düğmeden önce yazar, örneği çalar ve seçimi uygular", async () => {
    const current = view();
    const { posted } = api(() => current);
    const { send } = await show();
    expect(screen.getByText(tr("video-stops.voice.impact.retime"))).toBeTruthy();
    expect(screen.getByText(tr("video-stops.voice.sentence", { text: current.sentence! }))).toBeTruthy();
    await choose(box("video-stops.voice.service"), "openai:omni");
    expect(button("video-stops.voice.apply").disabled).toBe(true);
    await priced();
    expect(document.body.textContent).toContain("openai:omni:s3-pro");
    await press(button("video-stops.voice.sample"));
    expect(posted.at(-1)).toEqual({ type: "sample", providerId: "openai:omni:s3-pro", voiceId: "", usd: 0, unpriced: ["openai:omni:s3-pro"] });
    const player = () => screen.getByLabelText(tr("video-stops.voice.player")) as HTMLAudioElement;
    expect(player().src).toContain("assets/o.mp3");
    const first = player();
    await press(button("video-stops.voice.sample"));
    expect(player()).not.toBe(first);

    await press(button("video-stops.voice.apply"));
    expect(send).toHaveBeenCalledWith({ type: "set-voice", providerId: "openai:omni:s3-pro", voiceId: "" });
  });

  it("uygulanan seçim kaydedildi diye yazılır, reddedilen yazılmaz", async () => {
    let current = view({ impact: "save" });
    api(() => current);
    const act1 = vi.fn(async (_action: Record<string, unknown>) => {
      current = view({ impact: "save", choice: { providerId: "baska:tts" } });
      return true;
    });
    const rendered = renderIn(<VoiceChange data={makeData(state())} busy={false} act={act1} />);
    await act(async () => {});
    await choose(box("video-stops.voice.service"), "baska");
    await priced();
    await press(button("video-stops.voice.apply"));
    rendered.rerender(<LocaleProvider locale="tr"><VoiceChange data={makeData(state({}, { voiceChoice: { providerId: "baska:tts" } }))} busy={false} act={act1} /></LocaleProvider>);
    await act(async () => {});
    expect(screen.getByText(tr("video-stops.voice.saved"))).toBeTruthy();
    await choose(box("video-stops.voice.service"), "");
    expect(screen.queryByText(tr("video-stops.voice.saved"))).toBeNull();
  });

  it("sunucunun reddini gösterir; örnek hatası da yazılır", async () => {
    let reply = json({ error: "Onaylanan tutar değişti" }, 400);
    api(() => view(), (body) => (body.type === "quote" ? json(QUOTE) : reply));
    const send = vi.fn(async (_action: Record<string, unknown>) => false);
    await show(state(), { act: send });
    await choose(box("video-stops.voice.service"), "baska");
    await priced();
    await press(button("video-stops.voice.sample"));
    expect(screen.getByRole("alert").textContent).toBe("Onaylanan tutar değişti");
    reply = new Response("x", { status: 500 });
    await press(button("video-stops.voice.sample"));
    expect(screen.getByRole("alert").textContent).toBe(tr("video-stops.voice.failed"));
    await press(button("video-stops.voice.apply"));
    expect(screen.queryByText(tr("video-stops.voice.saved"))).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("tutar okunamazsa sebebini yazar ve uygulatmaz; geç gelen cevap yok sayılır", async () => {
    let settle: ((ok: boolean) => void) | undefined;
    let slow = false;
    api(() => view(), () => {
      if (!slow) return json({ error: "Seslendirme servisi yok" }, 400);
      return new Promise<Response>((res) => { settle = (ok) => res(ok ? json(QUOTE) : json({ error: "geç" }, 400)); });
    });
    await show();
    await choose(box("video-stops.voice.service"), "baska");
    expect((await screen.findByRole("alert")).textContent).toBe("Seslendirme servisi yok");
    expect(button("video-stops.voice.apply").disabled).toBe(true);
    slow = true;
    for (const ok of [true, false]) {
      await choose(box("video-stops.voice.service"), "openai:omni");
      await vi.waitFor(() => expect(settle).toBeTruthy());
      const answer = settle!;
      settle = undefined;
      await choose(box("video-stops.voice.service"), "baska");
      await act(async () => answer(ok));
      expect(screen.queryByText("geç")).toBeNull();
      expect(screen.queryByText(new RegExp(tr("video-stops.voice.allPrice", { price: "" })))).toBeNull();
      settle = undefined;
      await choose(box("video-stops.voice.service"), "");
    }
  });

  it("senaryo yokken tutar ve örnek yoktur; seçim yine kaydedilir", async () => {
    const { posted } = api(() => view({ impact: "save", sentence: undefined }));
    const { send } = await show();
    expect(screen.getByText(tr("video-stops.voice.noSentence"))).toBeTruthy();
    expect(screen.queryByRole("button", { name: tr("video-stops.voice.sample") })).toBeNull();
    await choose(box("video-stops.voice.service"), "baska");
    await press(button("video-stops.voice.apply"));
    expect(send).toHaveBeenCalledWith({ type: "set-voice", providerId: "baska:tts", voiceId: "" });
    expect(posted).toEqual([]);
  });

  it("bitmiş videoda ses yerinde de değişir; istenirse ayrı kopya açılır ve ona gidilir", async () => {
    let reply = json({ error: "olmaz" }, 409);
    const { posted } = api(() => view(), (body) => (body.type === "quote" ? json(QUOTE) : reply));
    const { send } = await show(state({ done: { render: "t", concept: "t" } }), { projectId: "p1" });
    await choose(box("video-stops.voice.service"), "baska");
    await priced();
    await press(button("video-stops.voice.copy"));
    expect(screen.getByRole("alert").textContent).toBe("olmaz");
    reply = json({ ids: ["yeni"] });
    await press(button("video-stops.voice.copy"));
    expect(nav.push).toHaveBeenCalledWith("/videos/yeni");
    expect(posted.at(-1)).toEqual({ type: "copy-voice", providerId: "baska:tts", voiceId: "", projectId: "p1" });
    await press(button("video-stops.voice.apply"));
    expect(send).toHaveBeenCalledWith({ type: "set-voice", providerId: "baska:tts", voiceId: "" });
  });

  it("VoysLity sesi listeden seçilir: kimlik aynı alana yazılır ve uygulanacak seçim olur", async () => {
    const voyslity = service("voyslity:v3", { billing: "paid", needsVoiceId: true });
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/voices/voyslity/names")) return json({ names: {} });
      if (url.startsWith("/api/voices/voyslity")) return json({ voices: [{ id: "ses1", name: "Ayşe", languages: [], preview: false, usable: true }], hasMore: false });
      return init?.method ? json(QUOTE) : json(view({ services: [voyslity] }));
    });
    vi.stubGlobal("fetch", fetchMock);
    await show();
    await choose(box("video-stops.voice.service"), "voyslity");
    await press(button("voice-library.open"));
    await press(await screen.findByRole("button", { name: tr("voice-library.pickNamed", { name: "Ayşe" }) }));
    expect(field().value).toBe("ses1");
    await priced();
    expect(button("video-stops.voice.apply").disabled).toBe(false);
  });

  it("iş sürerken hiçbir şey seçilemez", async () => {
    api(() => view({ impact: "rebuild" }));
    await show(state({ done: { render: "t", concept: "t" } }), { busy: true });
    expect(box("video-stops.voice.service").disabled).toBe(true);
    expect(button("video-stops.voice.copy").disabled).toBe(true);
    expect(button("video-stops.voice.apply").disabled).toBe(true);
    expect(screen.getByText(tr("video-stops.voice.impact.rebuild"))).toBeTruthy();
    expect(screen.getByText(tr("video-stops.voice.kept"))).toBeTruthy();
  });

  it("bitmiş footage videosunda kopya önerilmez", async () => {
    api(() => view({ impact: "local" }));
    await show(state({ done: { render: "t", concept: "t" } }, { footage: { narration: true } } as never));
    expect(screen.queryByRole("button", { name: tr("video-stops.voice.copy") })).toBeNull();
    expect(screen.queryByText(tr("video-stops.voice.copyHint"))).toBeNull();
    expect(screen.getByText(tr("video-stops.voice.kept"))).toBeTruthy();
  });
});
