// @vitest-environment happy-dom
// Seri formu, seri sayfası ve ses seçici: kadro ve sesler, çıkarılan oyuncunun dönüşü, gönderilen gövde, dinleme ve
// silme. Sahte uçlar; gerçek çağrı yok.
import type { SeriesRecord } from "@ys/core/series";
import type { VoiceService } from "@ys/pipeline/light";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const router = { push: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { SeriesView } from "../../src/app/series/[id]/series-view.tsx";
import { SeriesForm, voiceOf } from "../../src/app/series/series-form.tsx";
import type { CastCharacter, SeriesEpisodeRow } from "../../src/app/series/types.ts";
import { VOICES } from "../../src/lib/voices.ts";
import { json, renderIn, tr } from "./fixtures.tsx";

const services: VoiceService[] = [
  { id: "elevenlabs:m", service: "elevenlabs", model: "m", needsVoiceId: false, billing: "paid" as const },
  { id: "openai:x:tts", service: "openai", name: "Sunucum", model: "tts", needsVoiceId: true, billing: "paid" as const },
];
const own = (voiceId: string) => ({ providerId: "openai:x:tts", voiceId });
const character = (id: string, name: string, pack = "p", voices: CastCharacter["voices"] = { tr: own(id), en: own(`${id}-en`) }): CastCharacter =>
  ({ id, name, image: `/c/${id}.svg`, pack, lineStyle: "flat", voices });
const characters = [character("a", "Ada"), character("b", "Bora"), character("c", "Cem", "q", {})];

const record = {
  id: "s1", name: "Masa", version: 3, lang: "tr", aspect: "16:9", setting: "Stüdyo",
  cast: [
    { characterId: "a", name: "Walt", role: "sunucu", voices: { tr: own("w"), en: own("w-en") }, active: true },
    { characterId: "gone", name: "Jesse", voices: {}, active: true },
    { characterId: "b", name: "Saul", role: "konuk", voices: { tr: own("s") }, active: false },
  ],
  look: { fontChoice: { captionLook: "bold" } }, format: { tempo: "brisk" }, captions: false, music: true, sfx: false, createdAt: "", updatedAt: "",
} as unknown as SeriesRecord;

let calls: { url: string; method: string; body: Record<string, unknown> }[];
let answer: (url: string, body: Record<string, unknown>) => Response | Promise<Response>;
let play: ReturnType<typeof vi.fn<() => Promise<void>>>;

const quoted = () => json({ sentence: "Merhaba", sample: { chars: 7, usd: 0.001, priceKnown: true, unknownProviders: [] } });

beforeEach(() => {
  calls = [];
  answer = (url, body) => (url === "/api/series/voice" ? (body.type === "quote" ? quoted() : json({ key: "assets/s.mp3" })) : json({ series: { ...record, id: "s2" } }));
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (!url.startsWith("/api/series")) return json({});
    const body = JSON.parse(String(init!.body)) as Record<string, unknown>;
    calls.push({ url, method: init!.method!, body });
    return answer(url, body);
  }));
  play = vi.fn(async () => undefined);
  HTMLMediaElement.prototype.play = play;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  router.push.mockReset();
  router.refresh.mockReset();
});

const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
const select = (label: string, value: string, nth = 0) => fireEvent.change(screen.getAllByLabelText(label)[nth]!, { target: { value } });
const click = (element: HTMLElement) => act(async () => { fireEvent.click(element); });
const saved = () => calls.filter((c) => c.url !== "/api/series/voice");
const text = () => document.body.textContent!;

describe("yeni seri", () => {
  it("eksikler sırayla söylenir; kadro, sesler ve ayarlar gönderilir", async () => {
    renderIn(<SeriesForm characters={characters} services={services} name="Eski" />);
    expect((screen.getByLabelText(tr("series.form.name")) as HTMLInputElement).value).toBe("Eski");
    select(tr("series.form.name"), "");
    expect(text()).toContain(tr("series.form.missingName"));
    select(tr("series.form.name"), "Yeni Masa");
    expect(text()).toContain(tr("series.form.missingCharacter"));
    await click(button(tr("series.cast.removeNamed", { name: "1" })));
    expect(text()).toContain(tr("series.form.missingCast"));
    await click(button(tr("series.cast.add")));
    select(tr("series.cast.character"), "a");
    await click(button(tr("series.cast.add")));
    expect((within(screen.getAllByLabelText(tr("series.cast.character"))[1]!).getByRole("option", { name: "Ada" }) as HTMLOptionElement).disabled).toBe(true);
    select(tr("series.cast.character"), "b", 1);
    select(tr("series.cast.name"), "ada", 1);
    expect(text()).toContain(tr("series.form.duplicate"));
    select(tr("series.cast.character"), "c", 1);
    expect(text()).toContain(tr("series.cast.sameStyle"));
    await click(button(tr("series.form.create")));
    expect(saved()).toHaveLength(0);
    select(tr("series.cast.character"), "b", 1);
    select(tr("series.cast.role"), "  konuk ", 1);
    // Bir dilin sesi değiştirilir, öbürününki kaldırılır.
    select(tr("series.voice.service"), "elevenlabs:m");
    select(tr("series.settings.lang"), "en");
    select(tr("series.voice.service"), "");
    expect(text()).toContain(tr("series.cast.otherLangs", { langs: "Türkçe" }));
    select(tr("series.cast.voiceLang"), "de");
    select(tr("series.settings.setting"), " Masa başı ");
    await click(screen.getByRole("radio", { name: tr("series.aspect.1:1") }));
    await click(screen.getByRole("radio", { name: new RegExp(tr("series.tempo.relaxed")) }));
    for (const name of ["captions", "music", "sfx"] as const) await click(screen.getByRole("switch", { name: tr(`series.settings.${name}`) }));
    await click(button(tr("series.form.create")));
    expect(saved()).toEqual([{
      url: "/api/series", method: "POST",
      body: {
        name: "Yeni Masa", lang: "en", aspect: "1:1", setting: "Masa başı", captions: false, music: false, sfx: false, format: { tempo: "relaxed" }, fontChoice: null,
        cast: [
          { characterId: "a", name: "Ada", role: "", voices: { tr: { providerId: "elevenlabs:m", voiceId: VOICES[0]!.id }, en: null }, active: true },
          { characterId: "b", name: "Bora", role: "konuk", active: true },
        ],
      },
    }]);
    expect(router.push).toHaveBeenCalledWith("/series/s2");
  });

  it("karakter ve ses servisi yoksa nereye gidileceği yazar", () => {
    renderIn(<SeriesForm characters={[]} services={[]} />);
    expect(screen.getByRole("link", { name: tr("series.cast.newCharacter") })).toBeTruthy();
    expect(screen.getByRole("link", { name: tr("series.voice.connect") })).toBeTruthy();
    expect(button(tr("series.cast.add")).disabled).toBe(true);
    expect(voiceOf({ voices: {}, edits: { tr: null } }, "tr")).toBeUndefined();
  });
});

describe("seriyi düzenleme", () => {
  it("kayıt forma dolar; çıkarılan oyuncu aynı adı ve sesiyle döner; sürüm gönderilir", async () => {
    renderIn(<SeriesForm record={record} characters={characters} services={services} />);
    expect(screen.getAllByLabelText(tr("series.cast.name"))).toHaveLength(2);
    // Kütüphanede olmayan oyuncu adıyla seçili kalır.
    expect((screen.getAllByLabelText(tr("series.cast.character"))[1] as HTMLSelectElement).value).toBe("gone");
    await click(button(tr("series.cast.restore", { name: "Saul" })));
    expect((screen.getAllByLabelText(tr("series.cast.name"))[2] as HTMLInputElement).value).toBe("Saul");
    await click(button(tr("series.form.save")));
    expect(saved()[0]).toMatchObject({
      url: "/api/series/s1", method: "PUT",
      body: { version: 3, name: "Masa", format: { tempo: "brisk" }, fontChoice: { captionLook: "bold" }, cast: [{ name: "Walt" }, { characterId: "gone" }, { name: "Saul", role: "konuk" }] },
    });
    // Bir kez çıkarılan yeniden seçilince de kayıttaki adıyla gelir.
    await click(button(tr("series.cast.removeNamed", { name: "Saul" })));
    select(tr("series.cast.character"), "b", 1);
    expect((screen.getAllByLabelText(tr("series.cast.name"))[1] as HTMLInputElement).value).toBe("Saul");
    // Rolü olmayan eski oyuncu da döner; seçimi boşaltınca ad da boşalır.
    await click(button(tr("series.cast.restore", { name: "Jesse" })));
    expect((screen.getAllByLabelText(tr("series.cast.role"))[2] as HTMLInputElement).value).toBe("");
    select(tr("series.cast.character"), "", 2);
    expect((screen.getAllByLabelText(tr("series.cast.name"))[2] as HTMLInputElement).value).toBe("");
  });

  it("sunucu hatası çevrilir; cevapsız istek söylenir", async () => {
    renderIn(<SeriesForm record={record} characters={characters} services={services} />);
    answer = () => json({ error: "bir hata" }, 409);
    await click(button(tr("series.form.save")));
    expect(screen.getByRole("alert").textContent).toBe("bir hata");
    answer = () => new Response("x", { status: 500 });
    await click(button(tr("series.form.save")));
    expect(screen.getByRole("alert").textContent).toBe(tr("series.form.failed"));
    // Sunucunun Türkçe mesajı ekran diline çevrilir.
    answer = () => json({ error: "Konu gerekli" }, 400);
    await click(button(tr("series.form.save")));
    expect(screen.getByRole("alert").textContent).toBe(tr("err.topic"));
    answer = () => Promise.reject(new Error("ağ"));
    await click(button(tr("series.form.save")));
    expect(screen.getByRole("alert").textContent).toBe(tr("series.form.failed"));
    expect(router.push).not.toHaveBeenCalled();
  });
});

describe("dinleme ve ses seçici", () => {
  const form = () => renderIn(<SeriesForm characters={[character("a", "Ada", "p", {})]} services={services} />);

  it("tutar gelmeden çalmaz; tutarla örnek ister ve çalar", async () => {
    form();
    select(tr("series.cast.character"), "a");
    select(tr("series.voice.service"), "elevenlabs:m");
    const listen = () => button(tr("series.voice.listenTo", { name: "Ada" }));
    expect(listen().disabled).toBe(true);
    await waitFor(() => expect(listen().disabled).toBe(false));
    await click(listen());
    expect(calls.at(-1)).toMatchObject({ body: { type: "sample", providerId: "elevenlabs:m", voiceId: VOICES[0]!.id, lang: "tr", usd: 0.001, unpriced: [] } });
    expect(play).toHaveBeenCalled();
    expect(document.querySelector("audio")!.getAttribute("src")).toBe("/api/assets/assets/s.mp3");
    answer = () => new Response("x", { status: 500 });
    await click(listen());
    expect(screen.getByRole("alert").textContent).toBe(tr("series.voice.failed"));
  });

  it("tutar alınamazsa nedeni yazar; hazır sesten kendi kimliğine geçilir", async () => {
    answer = () => json({ error: "ses yok" }, 400);
    form();
    select(tr("series.cast.character"), "a");
    select(tr("series.voice.service"), "elevenlabs:m");
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("ses yok"));
    select(tr("series.voice.name"), "__own");
    select(tr("series.voice.idOptional"), "benim-ses");
    expect((screen.getByLabelText(tr("series.voice.name")) as HTMLSelectElement).value).toBe("__own");
    select(tr("series.voice.idOptional"), "");
    select(tr("series.voice.name"), VOICES[1]!.id);
    expect(screen.queryByLabelText(tr("series.voice.idOptional"))).toBeNull();
    select(tr("series.voice.service"), "openai:x:tts");
    select(tr("series.voice.id"), "nova");
    expect((screen.getByLabelText(tr("series.voice.id")) as HTMLInputElement).value).toBe("nova");
  });

  it("seçim değişince eski cevap yazılmaz; ses adı olmayan seçim de dinlenir", async () => {
    let release = () => {};
    answer = (_url, body) => (body.providerId === "openai:x:tts" ? new Promise<Response>((resolve) => { release = () => resolve(body.voiceId ? json({ error: "eski" }, 400) : quoted()); }) : quoted());
    form();
    select(tr("series.cast.character"), "a");
    select(tr("series.voice.service"), "openai:x:tts");
    await waitFor(() => expect(calls).toHaveLength(1));
    const first = release;
    select(tr("series.voice.id"), "nova");
    await waitFor(() => expect(calls).toHaveLength(2));
    const second = release;
    select(tr("series.voice.service"), "elevenlabs:m");
    await act(async () => { first(); second(); });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("bağlı olmayan servis kimliğiyle görünür", () => {
    renderIn(<SeriesForm record={record} characters={characters} services={[]} />);
    expect(screen.getAllByRole("option", { name: "openai:x:tts" }).length).toBeGreaterThan(0);
  });
});

describe("seri sayfası", () => {
  const episodes: SeriesEpisodeRow[] = [
    { id: "e2", number: 2, title: "İkinci", status: "waiting", version: 3 },
    { id: "e1", number: 1, title: "Birinci", status: "done" },
  ];
  const view = (rows = episodes, others = [{ id: "s9", name: "Öbür" }]) =>
    renderIn(<SeriesView record={record} episodes={rows} characters={characters} services={services} others={others} />);

  it("bölümler, kurulum, öbür seriler ve yeni bölüm bağlantısı", () => {
    view();
    expect(screen.getByRole("link", { name: tr("series.page.newEpisode") }).getAttribute("href")).toBe("/?tool=video&source=dialogue&seriesId=s1");
    expect(screen.getByRole("link", { name: /İkinci/ }).getAttribute("href")).toBe("/videos/e2");
    expect(text()).toContain(tr("series.page.fromSetup", { n: 3 }));
    expect(text()).toContain("w · Sunucum");
    expect(text()).toContain(tr("series.voice.none"));
    expect(screen.getByRole("link", { name: "Öbür" })).toBeTruthy();
    expect(screen.queryByText("Saul")).toBeNull();
  });

  it("silme onayla olur; hata pencerede kalır", async () => {
    renderIn(<SeriesView record={{ ...record, setting: undefined } as unknown as SeriesRecord} episodes={[]} characters={characters} services={services} others={[]} />);
    expect(text()).toContain(tr("series.page.noEpisodes"));
    await click(button(tr("series.page.delete")));
    const confirm = () => button(tr("series.page.deleteConfirm"));
    answer = () => json({ error: "sürüm eski" }, 409);
    await click(confirm());
    expect(screen.getByRole("alert").textContent).toBe("sürüm eski");
    answer = () => new Response("x", { status: 500 });
    await click(confirm());
    expect(screen.getByRole("alert").textContent).toBe(tr("series.form.failed"));
    answer = () => Promise.reject(new Error("ağ"));
    await click(confirm());
    expect(screen.getByRole("alert").textContent).toBe(tr("series.form.failed"));
    await click(within(screen.getByRole("dialog")).getByRole("button", { name: tr("series.form.cancel") }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await click(button(tr("series.page.delete")));
    let finish = () => {};
    answer = () => new Promise<Response>((resolve) => { finish = () => resolve(json({ error: "olmadı" }, 409)); });
    await click(confirm());
    // Silme sürerken pencere kapanmaz.
    await click(button(tr("common.close")));
    expect(screen.getByRole("dialog")).toBeTruthy();
    await act(async () => { finish(); });
    await click(button(tr("common.close")));
    expect(screen.queryByRole("dialog")).toBeNull();
    await click(button(tr("series.page.delete")));
    answer = () => json({ ok: true });
    await click(confirm());
    expect(saved().at(-1)).toEqual({ url: "/api/series/s1", method: "DELETE", body: { version: 3 } });
    expect(router.push).toHaveBeenCalledWith("/series");
  });
});
