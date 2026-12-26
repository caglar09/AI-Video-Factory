// @vitest-environment happy-dom
// Diyaloglu videoda Senaryo durağının düzeltmeleri: konuşan başına ses, repliğin konuşanı ve notu, ekran öğeleri.
import type { EpisodeState } from "@ys/pipeline/light";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("../../src/app/episodes/[id]/voice-audit-card", () => ({ VoiceAuditCard: () => null }));

import { ScriptStop } from "../../src/app/videos/[id]/script-stop.tsx";
import { VersionPanel } from "../../src/app/videos/[id]/version-panel.tsx";
import { json, makeData, makeState, renderIn, tr } from "./fixtures.tsx";

const speakers = [
  { id: "sp1", name: "Ada", voice: { providerId: "tts:fake", voiceId: "ada-tr" } },
  { id: "sp2", name: "Bo", voice: { providerId: "tts:open" } },
];
const elements = [
  { id: "e1", text: "Başlık", kind: "card", speaker: "sp2", line: "l2" },
  { id: "e2", text: "Ortam", scene: "s1" },
];
const lines = [
  { id: "l1", speaker: "sp1", text: "Merhaba herkese.", note: "selam demek" },
  { id: "l2", speaker: "sp2", text: "Selam." },
];
const script = { title: "Sohbet", scenes: [{ id: "s1", beatId: "b1", narration: "Merhaba herkese. Selam.", visualIntent: "x", emotion: "calm", location: "oda", lines }] };
const story = { title: "Sohbet", logline: "x", premise: "", hook: "Merhaba.", beats: [] };
const services = [
  { id: "tts:fake", service: "tts", model: "fake", billing: "free", needsVoiceId: true },
  { id: "tts:open", service: "tts", model: "open", billing: "free", needsVoiceId: false },
];

type Send = (action: Record<string, unknown>, onBody?: (body: Record<string, unknown>) => void) => Promise<boolean>;
const make = (over: Partial<EpisodeState> = {}, input: Record<string, unknown> = {}) =>
  makeData(makeState({ script, story, done: { style: "x", story: "x", script: "x" } as EpisodeState["done"], ...over }, { dialogue: { speakers, scenes: [], elements, ...input } } as never));
const click = (el: Element) => act(async () => void fireEvent.click(el));
const change = (el: Element, value: string) => act(async () => void fireEvent.change(el, { target: { value } }));
const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
const card = (part: string) => document.querySelector(`[data-part="${part}"]`) as HTMLElement;
const speaker = (n: number) => within(card("konusan-sesleri")).getAllByRole("listitem")[n]!;
const field = (root: HTMLElement, label: string) => within(root).getByLabelText(label);

let posts: unknown[];
let fetcher: ReturnType<typeof vi.fn>;
beforeEach(() => {
  posts = [];
  push.mockClear();
  window.confirm = vi.fn(() => true);
  HTMLMediaElement.prototype.play = vi.fn(async () => undefined);
  fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/voice") && init?.method !== "POST") return json({ impact: "save", services, voiceId: "" });
    if (url === "/api/series/voice") {
      posts.push(JSON.parse(String(init!.body)));
      return json({ sentence: "Merhaba herkese.", sample: { usd: 0, priceKnown: true, unknownProviders: [] } });
    }
    if (url.endsWith("/action")) {
      posts.push(JSON.parse(String(init!.body)));
      return json({ ok: true, ids: ["2026-11-01-kopya-abc123"] });
    }
    return json({ error: "yok" }, 404);
  });
  vi.stubGlobal("fetch", fetcher);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function show(data = make(), send = vi.fn<Send>(async () => true), busy = false) {
  const view = renderIn(<ScriptStop data={data} busy={busy} act={send} />);
  await act(async () => {});
  return { ...view, send };
}

describe("konuşan sesleri", () => {
  it("her konuşanın sesini yazar, kendi repliğiyle dinletir ve yalnız değişince uygulatır", async () => {
    vi.useFakeTimers();
    const { send } = await show();
    await act(async () => void (await vi.advanceTimersByTimeAsync(400)));
    expect(posts).toContainEqual({ type: "quote", providerId: "tts:fake", voiceId: "ada-tr", lang: "tr", text: "Merhaba herkese." });
    expect(screen.getByText(tr("video-stops.speaker.only"), { exact: false })).toBeTruthy();
    expect(screen.queryByText(tr("video-stops.voice.kept"))).toBeNull();
    expect(within(speaker(0)).queryByRole("button", { name: tr("video-stops.speaker.applyNamed", { name: "Ada" }) })).toBeNull();

    const id = field(speaker(0), tr("series.voice.id"));
    await change(id, "  ");
    expect(button(tr("video-stops.speaker.applyNamed", { name: "Ada" })).disabled).toBe(true);
    await change(id, "yeni");
    await click(button(tr("video-stops.speaker.applyNamed", { name: "Ada" })));
    expect(send).toHaveBeenLastCalledWith({ type: "set-voice", speaker: "sp1", providerId: "tts:fake", voiceId: "yeni" });
    expect(within(speaker(0)).getByText(tr("video-stops.voice.saved"))).toBeTruthy();

    // "Servis seçin" kayıtlı sesi değiştirmez, uygulanacak bir şey yoktur.
    await change(field(speaker(1), tr("series.voice.service")), "");
    expect(within(speaker(1)).queryByRole("button", { name: tr("video-stops.speaker.applyNamed", { name: "Bo" }) })).toBeNull();
    await change(field(speaker(1), tr("series.voice.service")), "tts:fake");
    expect(button(tr("video-stops.speaker.applyNamed", { name: "Bo" })).disabled).toBe(true);
  });

  it("reddedilen ve hata veren uygulama seçimi korur", async () => {
    const send = vi.fn<Send>(async () => false);
    await show(make(), send);
    await change(field(speaker(0), tr("series.voice.id")), "yeni");
    await click(button(tr("video-stops.speaker.applyNamed", { name: "Ada" })));
    expect(within(speaker(0)).queryByText(tr("video-stops.voice.saved"))).toBeNull();
    send.mockRejectedValueOnce(new Error("olmadı"));
    await click(button(tr("video-stops.speaker.applyNamed", { name: "Ada" })));
    expect(within(speaker(0)).getByRole("alert").textContent).toBe("olmadı");
  });

  it("bitmiş videoda yeni sesle kopya açar; meşgulken düğmeler kapalıdır", async () => {
    const done = { style: "x", story: "x", script: "x", concept: "x", render: "x" } as EpisodeState["done"];
    await show(make({ done, approvals: { script: "t" } }));
    expect(screen.getByText(tr("video-stops.voice.kept"))).toBeTruthy();
    await change(field(speaker(0), tr("series.voice.id")), "yeni");
    await click(button(tr("video-stops.speaker.copyNamed", { name: "Ada" })));
    expect(posts).toContainEqual({ type: "copy-voice", speaker: "sp1", providerId: "tts:fake", voiceId: "yeni" });
    expect(push).toHaveBeenCalledWith(expect.stringContaining("2026-11-01-kopya-abc123"));
    cleanup();
    await show(make({ done }), undefined, true);
    await change(field(speaker(0), tr("series.voice.id")), "yeni");
    expect(button(tr("video-stops.speaker.applyNamed", { name: "Ada" })).disabled).toBe(true);
  });

  it("servisler okunamazsa yeniden dener; senaryo yokken de konuşanlar görünür", async () => {
    fetcher.mockImplementationOnce(async () => json({}, 500));
    await show(make({ script: undefined, done: {} as EpisodeState["done"] }));
    expect(within(card("konusan-sesleri")).getByRole("alert").textContent).toContain(tr("video-stops.voice.failed"));
    await click(within(card("konusan-sesleri")).getByRole("button", { name: tr("common.retry") }));
    expect(field(speaker(0), tr("series.voice.service"))).toBeTruthy();
  });

  it("sürümlerin ses sekmesinde de konuşan başına seçilir", async () => {
    fetcher.mockImplementation(async (url: string) => (url.endsWith("/versions") ? json({ versions: [], voices: [], renders: [] }) : json({ impact: "retime", services, voiceId: "" })));
    renderIn(<VersionPanel data={make()} busy={false} act={vi.fn(async () => true)} projectId="p1" onWatch={vi.fn()} onWatchVersion={vi.fn()} onListenVoice={vi.fn()} onRestored={vi.fn()} />);
    await act(async () => {});
    await act(async () => {});
    expect(card("konusan-sesleri")).toBeTruthy();
    expect(card("ses-degistir")).toBeNull();
  });
});

describe("repliğin konuşanı ve notu", () => {
  it("konuşan seçimi hemen kaydolur; tek konuşanda ya da onayda yalnız adı yazar", async () => {
    const { send } = await show();
    await change(screen.getByRole("combobox", { name: tr("video-stops.line.speaker", { n: 2 }) }), "sp1");
    expect(send).toHaveBeenLastCalledWith({ type: "edit-line", sceneId: "s1", lineId: "l2", speaker: "sp1", before: "Selam." });
    cleanup();
    await show(make({}, { speakers: [speakers[0]] }));
    expect(screen.queryByRole("combobox", { name: tr("video-stops.line.speaker", { n: 1 }) })).toBeNull();
    // Kaydı silinmiş konuşan kimliğiyle seçili kalır.
    cleanup();
    await show(make({}, { speakers: [speakers[0], { id: "sp3", name: "Cem", voice: speakers[0]!.voice }] }));
    expect((screen.getByRole("combobox", { name: tr("video-stops.line.speaker", { n: 2 }) }) as HTMLSelectElement).value).toBe("sp2");
  });

  it("notu düğmeyle ya da Enter ile kaydeder; boş notta önce ekleme düğmesi vardır", async () => {
    // Cevapta özet olmayabilir.
    const { send } = await show(make(), vi.fn<Send>(async (_action, onBody) => (onBody?.({}), true)));
    const note = screen.getByRole("textbox", { name: tr("video-stops.line.note", { n: 1 }) }) as HTMLInputElement;
    expect(note.value).toBe("selam demek");
    await act(async () => void fireEvent.keyDown(note, { key: "Enter" }));
    expect(send).not.toHaveBeenCalled();
    await change(note, "yeni not");
    await click(button(tr("video-stops.line.saveNote", { n: 1 })));
    expect(send).toHaveBeenLastCalledWith({ type: "edit-line", sceneId: "s1", lineId: "l1", note: "yeni not" }, expect.any(Function));
    await click(button(tr("video-stops.line.note", { n: 2 })));
    const second = screen.getByRole("textbox", { name: tr("video-stops.line.note", { n: 2 }) });
    await change(second, "argo");
    await act(async () => void fireEvent.keyDown(second, { key: "a" }));
    await act(async () => void fireEvent.keyDown(second, { key: "Enter" }));
    expect(send).toHaveBeenLastCalledWith({ type: "edit-line", sceneId: "s1", lineId: "l2", note: "argo" }, expect.any(Function));
    // Yalnız boşluk değişikliği kayıt istemez.
    await change(note, "selam demek ");
    expect(screen.queryByRole("button", { name: tr("video-stops.line.saveNote", { n: 1 }) })).toBeNull();
  });

  it("kaydedilemeyen not nedenini yazar; onaylı senaryoda not yalnız okunur", async () => {
    await show(make(), vi.fn<Send>(async () => false));
    await change(screen.getByRole("textbox", { name: tr("video-stops.line.note", { n: 1 }) }), "x");
    await click(button(tr("video-stops.line.saveNote", { n: 1 })));
    expect(screen.getByText(tr("video-stops.script.saveFailed"))).toBeTruthy();
    cleanup();
    await show(make({ approvals: { script: "t" } }));
    expect(screen.getByText(tr("video-stops.line.lockedNote", { note: "selam demek" }))).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: tr("video-stops.line.note", { n: 1 }) })).toBeNull();
    expect(screen.queryByRole("combobox", { name: tr("video-stops.line.speaker", { n: 1 }) })).toBeNull();
  });

  it("kaydedilmemiş not onaydan önce kaydedilir ve özet ilerler", async () => {
    const send = vi.fn<Send>(async (action, onBody) => (action.type === "edit-line" && onBody?.({ seen: "ozet-not" }), true));
    const data = make();
    data.gateDigests = { script: "ozet-0" } as never;
    await show(data, send);
    await change(screen.getByRole("textbox", { name: tr("video-stops.line.note", { n: 1 }) }), "yeni");
    // İkinci repliğin kayıtlı notu yok: o da onaydan önce kaydedilir.
    await click(button(tr("video-stops.line.note", { n: 2 })));
    await change(screen.getByRole("textbox", { name: tr("video-stops.line.note", { n: 2 }) }), "argo");
    await click(button(tr("video-stops.script.approve")));
    expect(send.mock.calls.map(([a]) => [a.type, a.lineId, a.note, a.seen])).toEqual([
      ["edit-line", "l1", "yeni", "ozet-0"], ["edit-line", "l2", "argo", "ozet-not"], ["approve-script", undefined, undefined, "ozet-not"],
    ]);
  });
});

describe("ekran öğeleri", () => {
  const item = (n: number) => within(card("ekran-ogeleri")).getByRole("group", { name: tr("dialogue-new.element", { n }) });

  it("ekler, düzeltir, siler ve listeyi bütün olarak kaydeder", async () => {
    const { send } = await show();
    expect(screen.queryByRole("button", { name: tr("video-stops.elements.save") })).toBeNull();
    await change(field(item(1), tr("dialogue-new.elementKind")), "list");
    await change(field(item(1), tr("dialogue-new.elementItems")), "bir\niki");
    await click(button(tr("dialogue-new.addElement")));
    expect(button(tr("video-stops.elements.save")).disabled).toBe(true);
    expect(within(card("ekran-ogeleri")).getByText(tr("dialogue-new.need.element"))).toBeTruthy();
    await change(field(item(3), tr("dialogue-new.elementText")), "Üçüncü");
    await click(button(tr("dialogue-new.removeElement", { n: 2 })));
    await click(button(tr("video-stops.elements.save")));
    expect(send).toHaveBeenLastCalledWith({
      type: "set-elements",
      elements: [{ text: "Başlık", kind: "list", items: ["bir", "iki"], speaker: "sp2", line: "l2" }, { text: "Üçüncü" }],
      before: elements,
    });
    expect(screen.queryByRole("button", { name: tr("video-stops.elements.save") })).toBeNull();
  });

  it("vazgeçince kayıtlı listeye döner; reddedilen taslak kalır", async () => {
    await show(make(), vi.fn<Send>(async () => false));
    const text = () => field(item(1), tr("dialogue-new.elementText")) as HTMLTextAreaElement;
    await change(text(), "Değişti");
    await click(button(tr("video-stops.elements.save")));
    expect(text().value).toBe("Değişti");
    await click(button(tr("common.cancel")));
    expect(text().value).toBe("Başlık");
  });

  it("kaydedilmemiş öğe onaydan önce kaydedilir; kaydedilemezse onaylanmaz", async () => {
    const send = vi.fn<Send>(async (action) => action.type !== "set-elements");
    await show(make(), send);
    await change(field(item(1), tr("dialogue-new.elementText")), "Yeni");
    await click(button(tr("video-stops.script.approve")));
    expect(send.mock.calls.map(([a]) => a.type)).toEqual(["set-elements"]);
    send.mockImplementation(async () => true);
    await click(button(tr("video-stops.script.approve")));
    expect(send.mock.calls.map(([a]) => a.type)).toEqual(["set-elements", "set-elements", "approve-script"]);
  });

  it("onaydan sonra yalnız okunur; öğe yoksa kart çizilmez", async () => {
    await show(make({ approvals: { script: "t" } }));
    expect(within(card("ekran-ogeleri")).getByText(tr("video-stops.elements.locked"))).toBeTruthy();
    expect(within(card("ekran-ogeleri")).getAllByRole("listitem").map((li) => li.textContent)).toEqual([`Başlık ${tr("dialogue-new.kind.card")}`, `Ortam ${tr("dialogue-new.kind.auto")}`]);
    cleanup();
    await show(make({ approvals: { script: "t" } }, { elements: undefined }));
    expect(card("ekran-ogeleri")).toBeNull();
    cleanup();
    await show(make({ script: undefined, done: {} as EpisodeState["done"] }, { elements: undefined }));
    expect(card("ekran-ogeleri")).toBeTruthy();
  });
});
