// @vitest-environment happy-dom
import type { EpisodeState } from "@ys/pipeline/light";
import { act as reactAct, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { KeptDraftNotice } from "../../src/app/videos/[id]/kept-draft.tsx";
import type { EpisodeResponse } from "../../src/lib/types.ts";
import { en, makeData, makeState, okAct, renderIn, tr } from "./fixtures.tsx";

afterEach(cleanup);

/** status.status ile senaryo durağına dönmüş (voice bitmemiş) ya da taslağı hazır bölüm. */
function data(status: EpisodeResponse["status"], done: Partial<EpisodeState["done"]> = {}, mark: EpisodeState["keptDraft"] = { at: "t" }): EpisodeResponse {
  return { ...makeData(makeState({ keptDraft: mark, done: { style: "t", story: "t", script: "t", ...done } as EpisodeState["done"] })), status };
}
const show = (value: EpisodeResponse, locale: "tr" | "en" = "tr", busy = false) => {
  const act = okAct();
  renderIn(<KeptDraftNotice data={value} busy={busy} act={act} />, locale);
  return act;
};
const click = async (el: Element) => reactAct(async () => void fireEvent.click(el));
const button = (name: string) => screen.queryByRole("button", { name });

describe("saklanan taslak kartı", () => {
  it.each([
    ["running", false, "preview.kept.running"], ["error", false, "preview.kept.failed"], ["waiting", false, "preview.kept.pending"],
    ["running", true, "preview.kept.videoRunning"], ["error", true, "preview.kept.videoFailed"], ["waiting", true, "preview.kept.videoPending"],
  ] as const)("%s durumunda (taslak hazır: %s) ne olduğunu söyler", (status, ready, key) => {
    show(data({ status }, ready ? { timeline: "t" } : {}));
    expect(screen.getByText(tr(key))).toBeTruthy();
  });

  it("yeniden deneme yalnız üstte durum kartı yoksa burada sunulur", async () => {
    // Sıradaki durak Önizleme: "Yeniden dene" durum kartındadır.
    show(data({ status: "error", stage: "voice" }, { cast: "t", concept: "t" }));
    expect(button(tr("common.retry"))).toBeNull();
    cleanup();
    const act = show(data({ status: "error", stage: "script" }));
    await click(button(tr("common.retry"))!);
    expect(act).toHaveBeenCalledWith({ type: "resume" });
    cleanup();
    show(data({ status: "idle", stage: "cast" }), "en");
    expect(button(en("video-stops.live.resume"))).toBeTruthy();
  });

  it("vazgeçmek önce sorar; iptal hiçbir şey yapmaz, onay taslağa döner", async () => {
    const act = show(data({ status: "waiting", stage: "voice" }));
    await click(button(tr("preview.kept.discard"))!);
    expect(screen.getByText(tr("preview.kept.askText"))).toBeTruthy();
    await click(button(tr("preview.kept.stay"))!);
    expect(screen.queryByText(tr("preview.kept.askText"))).toBeNull();
    // Pencereyi kapatmak da bir şey yapmaz.
    await click(button(tr("preview.kept.discard"))!);
    await click(button(tr("common.close"))!);
    expect(screen.queryByText(tr("preview.kept.askText"))).toBeNull();
    expect(act).not.toHaveBeenCalled();
    await click(button(tr("preview.kept.discard"))!);
    await click(button(tr("preview.kept.askConfirm"))!);
    expect(act).toHaveBeenCalledWith({ type: "discard-change" });
  });

  it("videosu saklıysa önceki videoya döndürür; iş sürerken kapalıdır", () => {
    show(data({ status: "running", stage: "render" }, { timeline: "t" }, { at: "t", rendered: true }), "en");
    expect((button(en("preview.kept.discardVideo")) as HTMLButtonElement).disabled).toBe(true);
  });
});
