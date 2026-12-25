import { describe, expect, it } from "vitest";
import { REVIEW_RUBRIC, VIDEO_PROJECT_LANGS } from "@ys/core";
import { GATES, langLocked as pipelineLangLocked, STAGES, type EpisodeState, type Stage } from "@ys/pipeline/light";
import { currentStop, isStopId, langLocked, SCRIPT_LANGS, STOP_IDS, STOP_LABELS, STOPS, stopOfStage, stopStatus, stopsOf, videoKindOf, type VideoKind } from "../../src/lib/stops";

type Sample = Parameters<typeof currentStop>[0];
const INPUTS: Record<VideoKind, Sample["input"]> = {
  topic: { topic: "Konu" } as Sample["input"],
  footage: { topic: "Çekim", footage: { sources: [] } } as unknown as Sample["input"],
  film: { topic: "Film", motion: {} } as unknown as Sample["input"],
  youtube: { topic: "YouTube", youtube: { url: "https://youtu.be/x" } } as unknown as Sample["input"],
};
const doneUntil = (last?: Stage) => Object.fromEntries(STAGES.slice(0, last ? STAGES.indexOf(last) + 1 : 0).map((s) => [s, "2026-12-23T00:00:00Z"])) as EpisodeState["done"];
const sample = (kind: VideoKind, done: Partial<EpisodeState["done"]> = {}, approvals: EpisodeState["approvals"] = {}, extra: Partial<Sample> = {}): Sample => ({ input: INPUTS[kind], done, approvals, ...extra }) as Sample;

describe("video stops", () => {
  it.each(Object.keys(STOPS) as VideoKind[])("puts every stage in exactly one %s stop and every gate after its stage", (kind) => {
    for (const stage of STAGES) expect(STOPS[kind].filter((stop) => stop.stages.includes(stage)), stage).toHaveLength(1);
    expect(STOPS[kind].flatMap((stop) => stop.stages)).toEqual([...STAGES]);
    for (const stop of STOPS[kind]) {
      if (!stop.gate) continue;
      // Kapı, kendinden sonraki aşamadan önce durur: durağın son aşaması kapının hemen öncesindeki aşamadır.
      expect(STAGES.indexOf(GATES[stop.gate])).toBe(STAGES.indexOf(stop.stages.at(-1)!) + 1);
    }
  });

  it("knows the stop ids, labels and the language list", () => {
    expect([...SCRIPT_LANGS]).toEqual([...VIDEO_PROJECT_LANGS]);
    expect(new Set(Object.values(STOPS).flatMap((stops) => stops.map((s) => s.id)))).toEqual(new Set(STOP_IDS));
    expect(Object.keys(STOP_LABELS).sort()).toEqual([...STOP_IDS].sort());
    expect(isStopId("cast")).toBe(true);
    expect(isStopId("details")).toBe(false);
    expect(isStopId("constructor")).toBe(false);
  });

  it("locks the language after the script like the pipeline does", () => {
    const cases = [{ done: {} }, { done: {}, approvals: { script: "t" } }, { done: {}, approvals: {} }, ...STAGES.map((stage) => ({ done: { [stage]: "t" } }))] as Pick<EpisodeState, "approvals" | "done">[];
    for (const state of cases) expect(langLocked(state), JSON.stringify(state)).toBe(pipelineLangLocked(state));
    expect(langLocked({ done: { style: "t", story: "t", script: "t" } })).toBe(false);
    expect(langLocked({ done: { cast: "t" } })).toBe(true);
    expect(langLocked({ done: {}, approvals: { script: "t" } })).toBe(true);
  });

  it("names the kind and the stop of a stage", () => {
    expect(videoKindOf(INPUTS.topic)).toBe("topic");
    expect(videoKindOf(INPUTS.footage)).toBe("footage");
    expect(videoKindOf(INPUTS.film)).toBe("film");
    expect(videoKindOf(INPUTS.youtube)).toBe("youtube");
    expect(stopsOf(sample("film")).map((s) => s.id)).toEqual(["script", "preview", "done"]);
    expect(stopOfStage(sample("topic"), "concept")).toBe("cast");
    expect(stopOfStage(sample("footage"), "concept")).toBe("preview");
    expect(stopOfStage(sample("youtube"), "render")).toBe("analysis");
  });

  it("follows the next unfinished stage and the next unapproved gate", () => {
    expect(currentStop(sample("topic"))).toBe("script");
    expect(currentStop(sample("topic", doneUntil("script")))).toBe("script");
    expect(currentStop(sample("topic", doneUntil("script"), { script: "x" }))).toBe("cast");
    expect(currentStop(sample("topic", doneUntil("concept"), { script: "x", concept: "x" }))).toBe("preview");
    expect(currentStop(sample("topic", doneUntil("timeline"), { script: "x", concept: "x", preview: "x" }))).toBe("done");
    expect(currentStop(sample("topic", doneUntil("review"), { script: "x", concept: "x", preview: "x" }))).toBe("done");
    // Otomatik onaylı bölüm kapıda durmaz.
    expect(currentStop(sample("topic", doneUntil("concept"), {}, { input: { ...INPUTS.topic, autoApprove: true } }))).toBe("preview");
    expect(currentStop(sample("footage", doneUntil("script"), { script: "x" }))).toBe("preview");
  });

  it("puts a running, failed, stalled or cost-waiting stage before the stored progress", () => {
    const state = sample("topic", doneUntil("concept"), { script: "x", concept: "x" });
    expect(currentStop(state, { status: "running", stage: "voice" })).toBe("preview");
    expect(currentStop(state, { status: "error", stage: "script" })).toBe("script");
    expect(currentStop(state, { status: "stalled", stage: "cast" })).toBe("cast");
    expect(currentStop(state, { status: "waiting", stage: "clips", cost: true })).toBe("preview");
    // Durum aşamasız gelirse kayıttaki ilerleme geçerli.
    expect(currentStop(state, { status: "running" })).toBe("preview");
    expect(currentStop(state, { status: "idle", stage: "voice" })).toBe("preview");
  });

  it("opens the gate's stop while a gate waits", () => {
    const state = sample("topic", doneUntil("timeline"), { script: "x" });
    expect(currentStop(state, { status: "waiting", stage: "render" })).toBe("preview");
    expect(currentStop(state, { status: "waiting", stage: "voice" })).toBe("cast");
    expect(currentStop(state, { status: "waiting", stage: "cast" })).toBe("script");
    // Çekimde kadro kapısı yok: kayıttaki ilerleme karar verir.
    expect(currentStop(sample("footage", doneUntil("concept"), { script: "x" }), { status: "waiting", stage: "voice" })).toBe("preview");
    // Aşamasız durumda kayıt karar verir: ses okunduysa kadro geçilmiştir, sıradaki önizleme onayıdır.
    expect(currentStop(state, { status: "waiting" })).toBe("preview");
  });

  it("keeps a preview with weak scenes at the preview stop until it is approved", () => {
    const shots = [{ id: "s1-sh1", sceneId: "s1" }] as Sample["shots"];
    const state = sample("topic", doneUntil("timeline"), { script: "x", concept: "x" }, { input: { ...INPUTS.topic, autoApprove: true }, shots, draftReview: { rubric: REVIEW_RUBRIC, shots: {} } as Sample["draftReview"] });
    expect(currentStop(state)).toBe("preview");
  });

  it("opens Done for a finished video even without approval records", () => {
    // Kapılar sonradan eklendi: eski videoda onay kaydı yok.
    for (const kind of ["topic", "footage", "film"] as const) {
      const state = sample(kind, doneUntil("review"));
      expect(currentStop(state)).toBe("done");
      expect(stopStatus(state, "done", { status: "done" })).toBe("current");
    }
    // Paket, Short ve inceleme aşamaları olmayan daha eski video da bitmiştir.
    const old = sample("topic", doneUntil("render"), { script: "x" });
    expect(currentStop(old)).toBe("done");
    expect(currentStop({ ...old, done: { render: "t" } } as Sample, { status: "done" })).toBe("done");
  });

  it("keeps Preview open while a previous draft is kept", () => {
    const state = sample("topic", doneUntil("script"), { script: "x" });
    expect(stopStatus(state, "preview")).toBe("locked");
    expect(stopStatus({ ...state, keptDraft: { at: "t" } } as Sample, "preview")).toBe("open");
    expect(stopStatus({ ...state, keptDraft: { at: "t" } } as Sample, "done")).toBe("locked");
  });

  it("keeps Done open while an earlier video exists", () => {
    // Müzik değişti: kurgu ve video yeniden açıldı, eski video duruyor.
    const { timeline: _timeline, render: _render, short: _short, ...done } = doneUntil("review");
    const state = { ...sample("topic", done, { script: "x", concept: "x", preview: "x" }), render: { path: "a.mp4", at: "t" } } as Sample;
    expect(currentStop(state)).toBe("preview");
    expect(stopStatus(state, "done")).toBe("open");
    expect(stopStatus(state, "done", { status: "running", stage: "timeline" })).toBe("open");
    expect(stopStatus({ ...state, render: undefined } as Sample, "done")).toBe("locked");
    // Panel yükünde render yoksa cevaptaki hasVideo geçerlidir.
    expect(stopStatus({ ...state, render: undefined } as Sample, "done", undefined, true)).toBe("open");
    // Yalnız Bitti açılır; türde olmayan durak kapalı kalır.
    expect(stopStatus({ ...sample("topic", doneUntil("script")), render: { path: "a.mp4", at: "t" } } as Sample, "preview")).toBe("locked");
    expect(stopStatus({ ...sample("youtube"), render: { path: "a.mp4", at: "t" } } as Sample, "done")).toBe("locked");
  });

  it("splits a YouTube analysis into analysis and Shorts", () => {
    expect(currentStop(sample("youtube"), { status: "running", stage: "story" })).toBe("analysis");
    expect(currentStop(sample("youtube", doneUntil("review")))).toBe("shorts");
  });

  it("opens passed and current stops and locks the rest", () => {
    const state = sample("topic", doneUntil("concept"), { script: "x", concept: "x" });
    expect(stopStatus(state, "script")).toBe("done");
    expect(stopStatus(state, "preview")).toBe("current");
    expect(stopStatus(state, "done")).toBe("locked");
    expect(stopStatus(state, "edit")).toBe("locked");
    expect(stopStatus(state, "script", { status: "running", stage: "story" })).toBe("current");
  });
});
