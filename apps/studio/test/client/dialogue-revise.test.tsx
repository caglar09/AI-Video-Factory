// @vitest-environment happy-dom
// Senaryo durağında yapay zekâya düzelttirme: kabul edilen replik `edit-line` ile (`before`) yazılır. Sahte uçlar.
import type { EpisodeState } from "@ys/pipeline/light";
import type { DialogueAssistRequest, DialogueSuggestion } from "@ys/pipeline/light";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("../../src/app/episodes/[id]/voice-audit-card", () => ({ VoiceAuditCard: () => null }));

import { ScriptStop } from "../../src/app/videos/[id]/script-stop.tsx";
import { LocaleProvider } from "../../src/app/locale-provider.tsx";
import { json, makeData, makeState, renderIn, tr } from "./fixtures.tsx";

const speakers = [{ id: "sp1", name: "Ada", voice: { providerId: "tts:open" } }, { id: "sp2", name: "Bo", voice: { providerId: "tts:open" } }];
type Line = { id: string; speaker: string; text: string; note?: string };
const start: Line[] = [{ id: "l1", speaker: "sp1", text: "Merhaba herkese.", note: "selam demek" }, { id: "l2", speaker: "sp2", text: "Selam." }];
const story = { title: "S", logline: "x", premise: "", hook: "x", beats: [] };
const make = (lines: Line[] = start, elements: unknown[] = [], over: Partial<EpisodeState> = {}) => makeData(makeState({
  script: { title: "S", scenes: [{ id: "s1", beatId: "b1", narration: lines.map((line) => line.text).join(" "), visualIntent: "", emotion: "calm", location: "", lines }] } as never,
  story, done: { style: "x", story: "x", script: "x" } as EpisodeState["done"], ...over,
}, { dialogue: { speakers, scenes: [], elements } } as never));

type Send = (action: Record<string, unknown>) => Promise<boolean>;

let bodies: DialogueAssistRequest[];
let suggestions: DialogueSuggestion[];
let proposed: unknown[];
beforeEach(() => {
  bodies = [];
  proposed = [];
  suggestions = [
    { kind: "changed", line: { id: "l1", speaker: "sp1", text: "Selamlar.", note: "selam demek" }, oldText: "Merhaba herkese.", reason: "kısa" },
    { kind: "note", line: { id: "l2", speaker: "sp2", text: "Selam.", note: "karşılık" }, reason: "" },
  ];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/dialogue/assist") {
      bodies.push(JSON.parse(String(init!.body)) as DialogueAssistRequest);
      return json({ mode: "revise", suggestions, elements: proposed, seconds: 9, costUsd: 0 });
    }
    return json({ impact: "save", services: [], voiceId: "" });
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
const press = (name: string) => act(async () => void fireEvent.click(button(name)));
const panel = () => document.querySelector<HTMLElement>("[data-part=oneri]");
const what = (n: number, name: string) => `${tr("dialogue-assist.line", { n })} · ${name}`;
const accept = (title: string) => press(tr("dialogue-assist.acceptNamed", { what: title }));
const undo = (title: string) => press(tr("dialogue-assist.undoNamed", { what: title }));

async function show(data = make(), send = vi.fn<Send>(async () => true)) {
  const view = renderIn(<ScriptStop data={data} busy={false} act={send} />);
  await act(async () => {});
  const update = async (next: typeof data) => {
    await act(async () => view.rerender(<LocaleProvider locale="tr"><ScriptStop data={next} busy={false} act={send} /></LocaleProvider>));
  };
  return { send, update, view, rerender: (busy: boolean) => act(async () => view.rerender(<LocaleProvider locale="tr"><ScriptStop data={data} busy={busy} act={send} /></LocaleProvider>)) };
}
async function ask() {
  await press(tr("dialogue-assist.revise"));
  fireEvent.change(screen.getByLabelText(tr("dialogue-assist.request.revise")), { target: { value: " kısalt " } });
  await press(tr("dialogue-assist.send"));
}

describe("Senaryo durağında düzelttirme", () => {
  it("replik eklenmeden sorulur; kabul edilen `before` ile yazılır ve geri alınır", async () => {
    const { send, update } = await show();
    await press(tr("dialogue-assist.revise"));
    expect(screen.getByText(tr("dialogue-assist.stopHint"))).toBeTruthy();
    await press(tr("common.cancel"));
    await ask();
    expect(bodies[0]).toEqual({
      mode: "revise", request: "kısalt", lang: "tr", noteLang: "tr", targetSec: 5, keepLines: true,
      speakers: [{ id: "sp1", name: "Ada" }, { id: "sp2", name: "Bo" }],
      lines: [{ id: "l1", speaker: "sp1", text: "Merhaba herkese.", note: "selam demek" }, { id: "l2", speaker: "sp2", text: "Selam." }],
    });
    // Kutu durağın kendi tahminini kullanır (yan panelle aynı sayı): 3 sözcük 2 sn, önerilen 2 sözcük 1 sn.
    expect(panel()!.textContent).toContain(tr("dialogue-assist.length", { sec: 1, now: 2 }));
    expect(screen.getByText(tr("video-stops.script.statsOne", { sec: 2 }))).toBeTruthy();
    expect(send).not.toHaveBeenCalled();

    await accept(what(1, "Ada"));
    expect(send).toHaveBeenLastCalledWith({ type: "edit-line", sceneId: "s1", lineId: "l1", before: "Merhaba herkese.", text: "Selamlar." });
    await update(make([{ ...start[0]!, text: "Selamlar." }, start[1]!]));
    await accept(what(2, "Bo"));
    expect(send).toHaveBeenLastCalledWith({ type: "edit-line", sceneId: "s1", lineId: "l2", before: "Selam.", note: "karşılık" });
    await update(make([{ ...start[0]!, text: "Selamlar." }, { ...start[1]!, note: "karşılık" }]));
    await undo(what(2, "Bo"));
    expect(send).toHaveBeenLastCalledWith({ type: "edit-line", sceneId: "s1", lineId: "l2", before: "Selam.", note: "" });
    await update(make([{ ...start[0]!, text: "Selamlar." }, start[1]!]));
    await undo(what(1, "Ada"));
    expect(send).toHaveBeenLastCalledWith({ type: "edit-line", sceneId: "s1", lineId: "l1", before: "Selamlar.", text: "Merhaba herkese." });
    await update(make());
    await press(tr("dialogue-assist.discard"));
    expect(panel()).toBeNull();
  });

  it("seçilen replikler istenir; sonradan değişen ya da elle yazılmakta olan repliğin üstüne yazılmaz", async () => {
    const { send, update } = await show();
    await press(tr("dialogue-assist.revise"));
    fireEvent.change(screen.getByLabelText(tr("dialogue-assist.request.revise")), { target: { value: "x" } });
    await act(async () => void fireEvent.click(screen.getByRole("radio", { name: tr("dialogue-assist.scope.some") })));
    fireEvent.click(screen.getAllByRole("checkbox")[1]!);
    await press(tr("dialogue-assist.send"));
    expect(bodies[0]!.selectedIds).toEqual(["l2"]);

    // Elle yazılan, henüz kaydedilmemiş metin.
    const box = screen.getByLabelText(tr("video-stops.script.line", { n: 1, speaker: "Ada" }));
    await act(async () => void fireEvent.change(box, { target: { value: "Benim sözüm." } }));
    expect(button(tr("dialogue-assist.acceptNamed", { what: what(1, "Ada") })).disabled).toBe(true);
    // Başka yerden değişen replik.
    await update(make([start[0]!, { ...start[1]!, text: "Başka." }]));
    expect(button(tr("dialogue-assist.acceptNamed", { what: what(2, "Bo") })).disabled).toBe(true);
    expect(screen.getAllByText(tr("dialogue-assist.stale"))).toHaveLength(2);
    expect(send).not.toHaveBeenCalled();
  });

  it("hepsini sırayla yazar, reddedilince durur; ekran metni öğe listesine eklenip çıkarılır", async () => {
    proposed = [{ id: "e2", kind: "list", text: "Gündem", items: ["a", "b"] }, { id: "e3", text: "Son" }];
    suggestions = [
      suggestions[0]!,
      { kind: "changed", line: { id: "l2", speaker: "sp2", text: "Selam sana." }, oldText: "Selam.", reason: "" },
      { kind: "unchanged", line: { id: "l3", speaker: "sp9", text: "Hoş geldin." } },
    ];
    const kept = [{ id: "e1", kind: "list", text: "Eski", items: ["x"] }, { id: "e2", text: "Düz" }];
    const send = vi.fn<Send>(async () => false);
    // Konuşanı silinmiş replik kimliğiyle yazılır.
    const { rerender } = await show(make([...start, { id: "l3", speaker: "sp9", text: "Hoş geldin." }], kept), send);
    await ask();
    expect(bodies[0]!.elements).toEqual([{ text: "Eski", kind: "list", items: ["x"] }, { text: "Düz" }]);
    expect(panel()!.textContent).toContain(tr("dialogue-assist.elementHint"));

    await press(tr("dialogue-assist.acceptAll"));
    expect(send).toHaveBeenCalledTimes(1);
    expect(screen.getByDisplayValue("Gündem")).toBeTruthy();
    await undo("Gündem");
    expect(screen.queryByDisplayValue("Gündem")).toBeNull();
    await accept("Gündem");
    expect(screen.getByDisplayValue("Gündem")).toBeTruthy();
    // Yazılamayan replik açık kalır.
    send.mockResolvedValue(true);
    await accept(what(1, "Ada"));
    expect(send).toHaveBeenCalledTimes(2);
    await press(tr("dialogue-assist.acceptAll"));
    expect(send).toHaveBeenCalledTimes(3);
    // Sayfa başka bir iş yaparken ekran metni düğmeleri de bekler.
    await rerender(true);
    expect(button(tr("dialogue-assist.undoNamed", { what: "Son" })).disabled).toBe(true);
  });

  it("öneri alınamazsa nedeni yazar; hiçbir şey yazılmaz", async () => {
    const { send } = await show();
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "Kullanılamadı." }, 400)));
    await ask();
    expect(screen.getByRole("alert").textContent).toBe("Kullanılamadı.");
    expect(panel()).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it("onaylı senaryoda ve diyalogsuz videoda düğme yoktur", async () => {
    await show(make(start, [], { approvals: { script: "x" } as never }));
    expect(screen.queryByRole("button", { name: tr("dialogue-assist.revise") })).toBeNull();
  });

  it("tek sahneli senaryoda \"sahne\" tekil yazılır", async () => {
    await show();
    expect(screen.getByText(tr("video-stops.script.statsOne", { sec: 2 }))).toBeTruthy();
  });
});
