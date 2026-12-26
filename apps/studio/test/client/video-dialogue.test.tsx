// @vitest-environment happy-dom
// Video aracının diyalog kaynağı: seriden ya da kütüphaneden konuşanlar, sorulan adlar, notlar, ekran öğeleri, ses
// tutarı ve bölüm açılınca Senaryo durağına geçiş. Sahte uçlar; gerçek çağrı yok.
import type { SeriesRecord } from "@ys/core/series";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const router = { push: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import type { DialogueSources } from "../../src/app/studio/types.ts";
import { json, tr } from "./fixtures.tsx";
import { button, choices, panel, radio, type, valueOf } from "./video-fixtures.tsx";

const voice = (voiceId: string) => ({ providerId: "openai:x:tts", voiceId });
const character = (id: string, name: string, voices: Record<string, { providerId: string; voiceId?: string }> = { tr: voice(id) }) =>
  ({ id, name, image: `/c/${id}.svg`, pack: "p", lineStyle: "flat", voices });

const record = {
  id: "s1", name: "Haber Masası", version: 1, lang: "tr", aspect: "16:9",
  cast: [
    { characterId: "a", name: "Walt", voices: { tr: voice("w") }, active: true },
    { characterId: "gone", name: "Jesse", voices: {}, active: true },
  ],
  look: {}, format: { tempo: "normal" }, captions: true, music: true, sfx: true, createdAt: "", updatedAt: "",
} as unknown as SeriesRecord;

const sources: DialogueSources = {
  cast: [character("a", "Ada"), character("b", "Bora"), character("d", "Derya", {})],
  series: [record],
  services: [{ id: "openai:x:tts", service: "openai", name: "Sunucum", model: "tts", needsVoiceId: false, billing: "paid" as const }],
};

let creates: Record<string, unknown>[];
let quotes: Record<string, unknown>[];
let quoteStatus: number;

beforeEach(() => {
  localStorage.clear();
  creates = [];
  quotes = [];
  quoteStatus = 200;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    if (url === "/api/series/voice") {
      if (body.type === "dialogue") { quotes.push(body); return json({ usd: 0.02, priceKnown: true, unknownProviders: [] }, quoteStatus); }
      return json({ sentence: "Merhaba", sample: { chars: 7, usd: 0.001, priceKnown: true, unknownProviders: [] } });
    }
    if (url === "/api/episodes") { creates.push(body); return json({ id: "v1", workId: "w1", projectId: "p1" }); }
    return json({});
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  router.push.mockReset();
});

const open = (dialogue: DialogueSources = sources, prefill?: Parameters<typeof panel>[0]) => {
  panel({ choices: { ...choices, dialogue }, ...prefill });
  fireEvent.click(radio(tr("video-panel.source.dialogue")));
};
const select = (label: string, value: string, nth = 0) => fireEvent.change(screen.getAllByLabelText(label)[nth]!, { target: { value } });
const lines = (text: string) => type(tr("dialogue-new.text"), text);
const blocked = () => (button(tr("video-panel.submit.dialogue")).disabled ? document.querySelector("[data-part=panel-alti]")!.textContent : "");
const submit = () => act(async () => { fireEvent.click(button(tr("video-panel.submit.dialogue"))); });
const speaker = tr("series.cast.character");

describe("serisiz bölüm", () => {
  it("iki karakter, sorulan ad, sahibi seçilen satır, not, öğeler; bölüm açılır ve Senaryo durağına gidilir", async () => {
    open();
    expect(blocked()).toContain(tr("dialogue-new.need.character"));
    select(speaker, "a");
    fireEvent.click(button(tr("dialogue-new.addSpeaker")));
    select(speaker, "b", 1);
    // Aynı karakter ikinci kez seçilemez.
    expect((within(screen.getAllByLabelText(speaker)[1]!).getByRole("option", { name: "Ada" }) as HTMLOptionElement).disabled).toBe(true);
    lines("Ada: Merhaba.\nBorra: Selam.\nNe haber?");
    expect(blocked()).toContain(tr("dialogue-new.need.unknown"));
    type(tr("dialogue-new.unknownWho", { name: "Borra" }), "1");
    expect(blocked()).toContain(tr("dialogue-new.need.who", { n: 1 }));
    type(tr("dialogue-new.lineSpeaker", { n: 3 }), "0");
    fireEvent.click(button(tr("dialogue-new.noteLabel", { n: 2 })));
    type(tr("dialogue-new.noteLabel", { n: 2 }), "selam vermek");

    fireEvent.click(button(tr("dialogue-new.addElement")));
    expect(blocked()).toContain(tr("dialogue-new.need.element"));
    type(tr("dialogue-new.elementText"), "Gündem");
    type(tr("dialogue-new.elementKind"), "list");
    type(tr("dialogue-new.elementItems"), "bir\niki");
    type(tr("dialogue-new.elementSpeaker"), "1");
    type(tr("dialogue-new.elementLine"), "Borra: Selam.#1");
    type(tr("dialogue-new.elementNote"), "köşede");
    fireEvent.click(button(tr("dialogue-new.addElement")));
    select(tr("dialogue-new.elementText"), "Silinecek", 1);
    type(tr("dialogue-new.title"), "İlk bölüm");
    fireEvent.click(button(tr("dialogue-new.removeElement", { n: 2 })));

    await waitFor(() => expect(quotes.at(-1)).toMatchObject({ lang: "tr", parts: [{ voiceId: "a" }, { voiceId: "b" }] }));
    await waitFor(() => expect(document.querySelector("[data-part=panel-alti]")!.textContent).toContain("$0,02"));
    await submit();
    await waitFor(() => expect(creates).toHaveLength(1));
    expect(creates[0]).toMatchObject({
      topic: "İlk bölüm", lang: "tr", aspect: "9:16",
      dialogue: {
        speakers: [{ name: "Ada", character: "a" }, { name: "Bora", character: "b" }],
        lines: [{ speaker: "Ada", text: "Merhaba." }, { speaker: "Bora", text: "Selam.", note: "selam vermek" }, { speaker: "Ada", text: "Ne haber?" }],
        elements: [{ text: "Gündem", kind: "list", items: ["bir", "iki"], speaker: "Bora", line: "l2", note: "köşede" }],
      },
    });
    expect(creates[0]).not.toHaveProperty("captions");
    expect(router.push).toHaveBeenCalledWith("/videos/v1");
    // Sözler temizlenir, kadro kalır.
    expect(valueOf(tr("dialogue-new.text"))).toBe("");
    expect(screen.getAllByLabelText(speaker)).toHaveLength(2);
  });

  it("anlatıcı, ad, ses seçimi, dil ve biçim; konuşan çıkarılır", async () => {
    open();
    select(speaker, "narrator");
    expect(valueOf(tr("series.cast.name"))).toBe(tr("dialogue-new.narratorName"));
    type(tr("series.cast.name"), "Ses");
    lines("Bir varmış.");
    expect(blocked()).toContain(tr("dialogue-new.need.voice", { name: "Ses" }));
    select(tr("series.voice.service"), "openai:x:tts");
    expect(blocked()).toBe("");
    select(tr("series.voice.service"), "");
    expect(blocked()).not.toBe("");
    select(tr("series.voice.service"), "openai:x:tts");
    type(tr("video-panel.lang"), "en");
    fireEvent.click(radio(tr("series.aspect.1:1")));
    await submit();
    await waitFor(() => expect(creates[0]).toMatchObject({ lang: "en", aspect: "1:1", dialogue: { speakers: [{ name: "Ses", voice: { providerId: "openai:x:tts" } }] } }));

    fireEvent.click(button(tr("dialogue-new.addSpeaker")));
    select(speaker, "d", 1);
    select(tr("series.cast.name"), "Derya", 1);
    select(tr("series.cast.name"), "Anlatan", 0);
    fireEvent.click(button(tr("series.cast.removeNamed", { name: "Derya" })));
    expect(screen.getAllByLabelText(speaker)).toHaveLength(1);
    // Seçimi boşaltınca ad alanı da kalkar.
    select(speaker, "");
    expect(screen.queryByLabelText(tr("series.cast.name"))).toBeNull();
    for (let i = 0; i < 3; i++) fireEvent.click(button(tr("dialogue-new.addSpeaker")));
    expect(screen.queryByRole("button", { name: tr("dialogue-new.addSpeaker") })).toBeNull();
    fireEvent.click(button(tr("series.cast.removeNamed", { name: "4" })));
    expect(screen.getAllByLabelText(speaker)).toHaveLength(3);
  });

  it("ses servisi yoksa bağlantı önerilir; tutar alınamazsa söylenir", async () => {
    open({ ...sources, services: [] });
    expect(screen.getByRole("link", { name: tr("series.voice.connect") })).toBeTruthy();
    quoteStatus = 400;
    select(speaker, "a");
    lines("Ada: a");
    await waitFor(() => expect(document.querySelector("[data-part=panel-alti]")!.textContent).toContain(tr("common.cost.failed")));
  });

  it("diyalog seçimleri yoksa form boş listelerle açılır", () => {
    panel();
    fireEvent.click(radio(tr("video-panel.source.dialogue")));
    expect(screen.getByLabelText(tr("dialogue-new.series"))).toBeTruthy();
  });
});

describe("serinin bölümü", () => {
  it("seri sayfasından gelindiğinde seri seçili; bölüme alınmayan ve sesi olmayan konuşan", async () => {
    open(sources, { prefill: { values: { source: "dialogue" }, seriesId: "s1" } });
    await waitFor(() => expect(valueOf(tr("dialogue-new.series"))).toBe("s1"));
    expect(screen.getByText(tr("dialogue-new.voiceOf", { voice: "w · Sunucum" }))).toBeTruthy();
    expect(screen.getByText(tr("dialogue-new.voiceMissing", { name: "Jesse", lang: "Türkçe" }))).toBeTruthy();
    lines("Walt: Selam.\nJesse: Yo.");
    expect(blocked()).toContain(tr("dialogue-new.need.voice", { name: "Jesse" }));
    fireEvent.click(screen.getByRole("checkbox", { name: tr("dialogue-new.inEpisodeNamed", { name: "Jesse" }) }));
    expect(blocked()).toContain(tr("dialogue-new.need.excluded", { name: "Jesse" }));
    fireEvent.click(screen.getByRole("checkbox", { name: tr("dialogue-new.inEpisodeNamed", { name: "Jesse" }) }));
    select(tr("series.voice.service"), "openai:x:tts");
    await submit();
    await waitFor(() => expect(creates[0]).toMatchObject({ seriesId: "s1", aspect: "16:9", dialogue: { speakers: [{ name: "Walt", character: "a" }, { name: "Jesse", voice: { providerId: "openai:x:tts" } }] } }));
    // Seri seçimini kaldırınca serisiz forma dönülür.
    select(tr("dialogue-new.series"), "");
    expect(screen.getAllByLabelText(speaker)).toHaveLength(1);
  });

  it("silinmiş seri söylenir; aynı seri yeniden gelince yazılan korunur", async () => {
    open(sources, { prefill: { values: { source: "dialogue" }, seriesId: "yok" } });
    await waitFor(() => expect(valueOf(tr("dialogue-new.series"))).toBe("yok"));
    expect(blocked()).toContain(tr("dialogue-new.series.missing"));
    lines("Kalsın");
    cleanup();
    open(sources, { prefill: { values: { source: "dialogue" }, seriesId: "yok" } });
    await waitFor(() => expect(valueOf(tr("dialogue-new.text"))).toBe("Kalsın"));
  });
});
