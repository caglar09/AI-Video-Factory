// @vitest-environment happy-dom
import type { EpisodeState } from "@ys/pipeline/light";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ScriptTab } from "../../src/app/episodes/[id]/steps.tsx";
import { fmtTr, makeData, makeState, okAct, renderIn, tr } from "./fixtures.tsx";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const story = { title: "Kahve Yasağı", logline: "Bir sultan kahveyi yasaklar.", premise: "", hook: "Gece baskını", beats: [] };
const script = {
  scenes: [
    { id: "s1", beatId: "b1", narration: "Bir zamanlar İstanbul'da kahve vardı.", visualIntent: "", emotion: "merak", location: "Kahvehane" },
    { id: "s2", beatId: "b2", narration: "Sonra yasak geldi.", visualIntent: "", emotion: "korku", location: "Saray" },
  ],
};

// ---------------- senaryo ----------------

describe("ScriptTab", () => {
  it("focuses the requested scene after lazy data arrives, without refocusing it on polling", () => {
    const scroll = vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {}), state = makeState({ script });
    const focus = { id: "s2", seq: 1 }, view = renderIn(<ScriptTab data={makeData(makeState())} busy={false} act={okAct()} focusScene={focus} />);
    view.rerender(<ScriptTab data={makeData(state)} busy={false} act={okAct()} focusScene={focus} />);
    expect(document.activeElement?.id).toBe(`scene-${state.id}-s2`); expect(scroll).toHaveBeenCalledTimes(1);
    view.rerender(<ScriptTab data={makeData({ ...state, script: { scenes: [...script.scenes] } })} busy={false} act={okAct()} focusScene={focus} />);
    expect(scroll).toHaveBeenCalledTimes(1); scroll.mockRestore();
  });
  it("keeps approval blocked for repeated dirty edits and exposes grounded rewrite and revision undo", async () => {
    const act = okAct(), state = makeState({ script, story, narrationEdit: { id: "revision", at: "t" } });
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ revision: 0, sources: [{ id: "source", title: "Lab", url: "https://example.org/", excerpt: "Evidence" }], claims: [], unresolved: 0 })));
    renderIn(<ScriptTab data={makeData(state)} busy={false} act={act} />);
    const text = screen.getAllByRole("textbox")[0]!; fireEvent.change(text, { target: { value: "New draft" } }); fireEvent.change(text, { target: { value: "New draft " } });
    expect(screen.getByRole("button", { name: new RegExp(tr("script.approve")) })).toHaveProperty("disabled", true);
    fireEvent.change(text, { target: { value: script.scenes[0]!.narration } }); expect(screen.getByRole("button", { name: new RegExp(tr("script.approve")) })).toHaveProperty("disabled", false);
    expect(screen.getByRole("button", { name: tr("edit.undoPreview") })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: tr("research.title") })); fireEvent.click(await screen.findByRole("button", { name: tr("research.rewrite") }));
    expect(act).toHaveBeenCalledWith({ type: "rewrite-script" });
  });
  it("senaryo yokken üret düğmesi eylemi gönderir; iş sürerken yazılıyor mesajı", () => {
    const act = okAct();
    const { rerender } = renderIn(<ScriptTab data={makeData(makeState())} busy={false} act={act} />);
    expect(screen.getByText(tr("script.none"))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: tr("script.generate") }));
    expect(act).toHaveBeenCalledWith({ type: "generate-script" });
    rerender(<ScriptTab data={makeData(makeState())} busy act={act} />);
    expect(screen.getByText(tr("script.writing"))).toBeTruthy();
    expect(screen.queryByRole("button", { name: tr("script.generate") })).toBeNull();
    expect(screen.getByRole("button", { name: tr("research.title") })).toBeTruthy();
  });

  it("onaysız senaryo: istatistik, onay düğmesi maliyetle, anlatım düzenlemesi açık etki incelemesi bekler", () => {
    const act = okAct();
    const state = makeState({
      story,
      script,
      voice: { s1: { key: "v1", mimeType: "audio/mpeg", durationMs: 4000, words: [], estimatedTiming: false } },
    });
    renderIn(<ScriptTab data={makeData(state)} busy={false} act={act} />);
    expect(screen.getByText(story.logline)).toBeTruthy();
    expect(screen.getByText(story.hook)).toBeTruthy();
    const words = script.scenes.reduce((n, sc) => n + sc.narration.split(/\s+/).length, 0);
    const chars = script.scenes.reduce((n, sc) => n + sc.narration.length, 0);
    expect(words).toBe(8);
    expect(screen.getByText(tr("script.stats", { scenes: 2, words: fmtTr.number(words), chars: fmtTr.number(chars) }))).toBeTruthy();
    expect(screen.getByText(fmtTr.duration(4))).toBeTruthy();
    // Hareket modu yok, klip oranı 0 → "still" tahmini; senaryodan sonra cast + concept.
    const approve = screen.getByRole("button", { name: new RegExp(tr("script.approve")) });
    expect(approve.textContent).toContain(`~${fmtTr.usd(0.5)} · ~${fmtTr.duration(90)}`);
    fireEvent.click(approve);
    expect(act).toHaveBeenCalledWith({ type: "approve-script" });

    const [first] = screen.getAllByRole("textbox") as HTMLTextAreaElement[];
    // Değişmeyen metin eylem göndermez.
    fireEvent.blur(first!, { target: { value: `  ${script.scenes[0]!.narration}  ` } });
    expect(act).toHaveBeenCalledTimes(1);
    fireEvent.change(first!, { target: { value: "Yeni anlatım" } });
    fireEvent.blur(first!);
    expect(act).toHaveBeenCalledTimes(1);
    expect(screen.getAllByRole("button", { name: tr("edit.preview") })[0]!.hasAttribute("disabled")).toBe(false);
    expect(approve.hasAttribute("disabled")).toBe(true);
    expect(screen.getByText(tr("edit.unsaved"))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: tr("edit.reset") }));
    expect(approve.hasAttribute("disabled")).toBe(false);
  });

  it("onaylı senaryo kilitli; konsept onayından önce geri alınabilir, otomatik onayda geri alma yok", () => {
    const act = okAct();
    const approvedState = makeState({ script, approvals: { script: "t" } });
    const { rerender } = renderIn(<ScriptTab data={makeData(approvedState)} busy={false} act={act} />);
    expect(screen.queryByRole("button", { name: new RegExp(tr("script.approve")) })).toBeNull();
    expect((screen.getAllByRole("textbox")[0] as HTMLTextAreaElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: tr("script.revoke") }));
    expect(act).toHaveBeenCalledWith({ type: "revoke-script" });

    rerender(<ScriptTab data={makeData(makeState({ script, approvals: { script: "t", concept: "t" } }))} busy={false} act={act} />);
    expect(screen.queryByRole("button", { name: tr("script.revoke") })).toBeNull();
    rerender(<ScriptTab data={makeData(makeState({ script, approvals: { script: "t" } }, { autoApprove: true }))} busy={false} act={act} />);
    expect(screen.queryByRole("button", { name: tr("script.revoke") })).toBeNull();
    rerender(<ScriptTab data={makeData(makeState({ script }, { autoApprove: true }))} busy={false} act={act} />);
    expect(screen.queryByRole("button", { name: tr("script.approve") })).toBeNull();
    expect(screen.queryByRole("button", { name: tr("script.revoke") })).toBeNull();
    expect(screen.getByRole("button", { name: tr("research.title") })).toBeTruthy();
  });
});
