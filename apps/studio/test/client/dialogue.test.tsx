// @vitest-environment happy-dom
// Diyaloglu video (adım 1): Stüdyo'nun yalnız bölümü bozmayan parçaları — replikler, ses adları ve tek ses seçiminin kalkması.
import type { EpisodeState } from "@ys/pipeline/light";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("../../src/app/episodes/[id]/voice-audit-card", () => ({ VoiceAuditCard: () => null }));

import { ScriptStop } from "../../src/app/videos/[id]/script-stop.tsx";
import { StopStatus } from "../../src/app/videos/[id]/stop-status.tsx";
import { AltyaziKelimeleri } from "../../src/app/videos/[id]/subtitle-words.tsx";
import { VersionPanel } from "../../src/app/videos/[id]/version-panel.tsx";
import { Facts } from "../../src/app/videos/[id]/video-facts.tsx";
import { offersVoice } from "../../src/app/videos/[id]/voice-change.tsx";
import { json, makeData, makeState, renderIn, tr } from "./fixtures.tsx";

const speakers = [
  { id: "sp1", name: "Ada", voice: { providerId: "tts:fake", voiceId: "ada-tr" } },
  { id: "sp2", name: "Bo", voice: { providerId: "tts:other" } },
];
const dialogue = { speakers, scenes: [] };
const lines = [
  { id: "l1", speaker: "sp1", text: "Merhaba herkese." },
  { id: "l2", speaker: "sp2", text: "Selam." },
];
const script = { title: "Sohbet", scenes: [{ id: "s1", beatId: "b1", narration: "Merhaba herkese. Selam.", visualIntent: "x", emotion: "calm", location: "oda", lines }, { id: "s2", beatId: "b2", narration: "Peki.", visualIntent: "x", emotion: "calm", location: "oda", lines: [{ id: "l3", speaker: "sp9", text: "Peki." }] }] };
const story = { title: "Sohbet", logline: "x", premise: "", hook: "Merhaba.", beats: [] };

const make = (over: Partial<EpisodeState> = {}, extra = {}) => makeData(makeState({ script, story, done: { style: "x", story: "x", script: "x" } as EpisodeState["done"], ...over }, { dialogue } as never), extra);
const box = (n: number, speaker: string) => screen.getByRole("textbox", { name: tr("video-stops.script.line", { n, speaker }) }) as HTMLTextAreaElement;
const type = (el: HTMLTextAreaElement, value: string) => act(async () => void fireEvent.change(el, { target: { value } }));
const click = (el: Element) => act(async () => void fireEvent.click(el));
type Send = (action: Record<string, unknown>, onBody?: (body: Record<string, unknown>) => void) => Promise<boolean>;

beforeEach(() => {
  window.confirm = vi.fn(() => true);
  vi.stubGlobal("fetch", vi.fn(async () => json({ error: "yok" }, 404)));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("diyaloglu videoda senaryo durağı", () => {
  it("replikleri konuşanıyla gösterir; anlatım notu, dil ve tek ses seçimi yoktur", async () => {
    renderIn(<ScriptStop data={make()} busy={false} act={vi.fn(async () => true)} />);
    await act(async () => {});
    expect([box(1, "Ada").value, box(1, "Bo").value]).toEqual(["Merhaba herkese.", "Selam."]);
    // Kaydı silinmiş konuşan kimliğiyle görünür.
    expect(box(2, "sp9").value).toBe("Peki.");
    expect(box(1, "Ada").id).toBe("sahne0");
    expect(box(1, "Bo").id).toBe("replik-l2");
    expect(box(2, "sp9").id).toBe("sahne1");
    expect(document.querySelectorAll('[data-part="replik"]')).toHaveLength(3);
    const card = document.querySelector('[data-part="konusanlar"]') as HTMLElement;
    expect(within(card).getAllByRole("listitem").map((li) => li.querySelector("p")!.textContent)).toEqual(["Ada", "Bo"]);
    expect(document.querySelector('[data-part="ses-ve-dil"]')).toBeNull();
    expect(document.querySelector('[data-part="not-alani"]')).toBeNull();
  });

  it("replikte seçilen kelime için okunuş düzeltmesi önerilir", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ lang: "tr", revision: 1, overrides: {}, shared: [], lines: { s1: [] }, outdated: [] })));
    renderIn(<ScriptStop data={make()} busy={false} act={vi.fn(async () => true)} />);
    await act(async () => {});
    expect(screen.queryByRole("button", { name: tr("video-stops.reads.fix") })).toBeNull();
    const line = box(1, "Bo");
    line.setSelectionRange(0, 5);
    await act(async () => void fireEvent.select(line));
    expect(screen.getByRole("button", { name: tr("video-stops.reads.fix") })).toBeTruthy();
  });

  it("bir replik tek başına kaydedilir; kaydedilmemiş replikler onaydan önce kaydedilir ve özet ilerler", async () => {
    const send = vi.fn<Send>(async (action, onBody) => {
      if (action.type === "edit-line") onBody?.({ seen: `ozet-${action.lineId}` });
      return true;
    });
    renderIn(<ScriptStop data={make({}, { gateDigests: { script: "ozet-0" } })} busy={false} act={send} />);
    await act(async () => {});
    await type(box(1, "Bo"), "Selam sana.");
    expect(screen.getByText(tr("video-stops.script.unsavedLines", { n: 1 }))).toBeTruthy();
    await click(screen.getByRole("button", { name: tr("common.save") }));
    expect(send).toHaveBeenLastCalledWith({ type: "edit-line", sceneId: "s1", lineId: "l2", text: "Selam sana.", before: "Selam." }, expect.any(Function));

    await type(box(1, "Ada"), "Merhaba dostlar.");
    await type(box(2, "sp9"), "Olur.");
    await click(screen.getByRole("button", { name: tr("video-stops.script.approve") }));
    expect(send.mock.calls.slice(1).map(([a]) => [a.type, a.lineId, a.seen])).toEqual([
      ["edit-line", "l1", "ozet-0"],
      ["edit-line", "l3", "ozet-l1"],
      ["approve-script", undefined, "ozet-l3"],
    ]);
  });

  it("kaydedilemeyen replik onayı durdurur; cevapta özet yoksa eldeki kullanılır", async () => {
    const send = vi.fn<Send>(async () => false);
    renderIn(<ScriptStop data={make()} busy={false} act={send} />);
    await act(async () => {});
    await type(box(1, "Ada"), "Yeni.");
    await click(screen.getByRole("button", { name: tr("video-stops.script.approve") }));
    // Ses servisleri okunamadığı için duraktaki öteki uyarı konuşan kartınındır.
    expect(screen.getAllByRole("alert").map((el) => el.textContent).join(" ")).toContain(tr("video-stops.script.saveFailed"));
    expect(send).toHaveBeenCalledOnce();
    cleanup();
    const quiet = vi.fn<Send>(async (_action, onBody) => (onBody?.({}), true));
    renderIn(<ScriptStop data={make()} busy={false} act={quiet} />);
    await act(async () => {});
    await type(box(1, "Ada"), "Yeni.");
    await click(screen.getByRole("button", { name: tr("video-stops.script.approve") }));
    expect(quiet).toHaveBeenLastCalledWith({ type: "approve-script", seen: undefined });
  });
});

describe("diyaloglu videoda ses", () => {
  it("tek ses seçimi, başka ses düğmesi ve okunuş için kopya önerilmez", async () => {
    expect(offersVoice(make().state)).toBe(false);
    const lastError = { stage: "voice", message: "ElevenLabs kota doldu", at: "2026-10-31T10:01:00Z" };
    renderIn(<StopStatus data={make({ lastError } as Partial<EpisodeState>, { status: { status: "error", stage: "voice" } })} busy={false} act={vi.fn(async () => true)} detailsHref="/videos/e/details" onSeeShots={vi.fn()} />);
    await act(async () => {});
    expect(screen.queryByRole("button", { name: tr("video-stops.live.otherVoice") })).toBeNull();
    cleanup();

    const fetcher = vi.fn(async (url: string) => (url.includes("/pronunciations") ? json({ language: "tr", stamp: "s", rows: [], outdated: ["s1"], voiced: true }) : json({})));
    vi.stubGlobal("fetch", fetcher);
    renderIn(<AltyaziKelimeleri data={make({ done: { concept: "t" } as EpisodeState["done"] })} words={[{ text: "Merhaba", startMs: 0, endMs: 300 }]} ms={0} pause={vi.fn()} busy={false} act={vi.fn(async () => true)} finished={false} />);
    await act(async () => {});
    expect(screen.queryByRole("button", { name: /kopya/i })).toBeNull();
  });

  it("sürümlerde ve künyede ses konuşan konuşan yazılır", async () => {
    const speakersOf = (b: string) => [{ speaker: "sp1", providerId: "tts:fake", voiceId: "ada-tr" }, { speaker: b, providerId: "tts:other" }];
    vi.stubGlobal("fetch", vi.fn(async () => json({ versions: [], voices: [{ version: 1, at: "today", current: true, speakers: speakersOf("sp2") }, { version: 2, at: "today", current: false, speakers: speakersOf("sp7") }], renders: [] })));
    renderIn(<VersionPanel data={make()} busy={false} act={vi.fn(async () => true)} onWatch={vi.fn()} onWatchVersion={vi.fn()} onListenVoice={vi.fn()} onRestored={vi.fn()} />);
    await act(async () => {});
    expect(screen.getByText("Ada: ada-tr, Bo: tts:other")).toBeTruthy();
    expect(screen.getByText("Ada: ada-tr, sp7: tts:other")).toBeTruthy();
    cleanup();
    const { container } = renderIn(<Facts data={make()} />);
    expect(container.textContent).toContain("Ada: ada-tr, Bo: tts:other");
  });
});
