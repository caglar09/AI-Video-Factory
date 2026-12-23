import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { REVIEW_RUBRIC } from "@ys/core/rules";
import type { ProviderAdapter } from "@ys/media-gateway";
import { putJson } from "@ys/storage";
import { acceptWeak, redrawShots, replanShots, setShotImage } from "../src/actions.ts";
import { fixesView, motionView } from "../src/fixes.ts";
import { mutateResearch } from "../src/research.ts";
import { decideQuality, qualityView } from "../src/quality.ts";
import { draftBelow, type EpisodeState, type PlannedShotState, type SceneVoice } from "../src/state.ts";
import { collectVoiceAudit } from "../src/voice-audit.ts";
import { makeState, MemStore } from "./pipeline-harness.ts";

const dirs: string[] = [];
afterEach(async () => { for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true }); });

const shot = (id: string, startMs: number, extra: Partial<PlannedShotState> = {}): PlannedShotState => ({
  id, sceneId: id.split("-")[0]!, kind: "still_motion", startMs, endMs: startMs + 4000, camera: "static", description: id, imagePrompt: "", motionPrompt: "", ...extra,
});
const scene = (id: string) => ({ id, beatId: "b", narration: "Anlatım", visualIntent: "", location: "oda", emotion: "calm" });
const record = (score: number, fails: string[] = []) => ({
  score, issues: fails.map((type) => ({ type, detail: `${type} kanıtı` })),
  checks: { off_story: { verdict: "pass" as const, evidence: "yerinde" }, ...Object.fromEntries(fails.map((type) => [type, { verdict: "fail" as const, evidence: `${type} kanıtı` }])) },
});
const draft = (shots: Record<string, ReturnType<typeof record>>) => ({ at: "d", rubric: REVIEW_RUBRIC, shots, lessons: [], avg: 0, revisedScenes: [] });
const state = (extra: Partial<EpisodeState> = {}): EpisodeState => makeState({ motionMode: "mixed" }, {
  script: { scenes: [scene("s1"), scene("s2"), scene("s3")] },
  shots: [shot("s1-sh1", 0), shot("s1-sh2", 4000), shot("s2-sh1", 8000), shot("s3-sh1", 12000)],
  ...extra,
});
const ids = async (s: EpisodeState, store = new MemStore()) => (await fixesView(s, store)).fixes.map((f) => f.id);

describe("fixesView", () => {
  it("boş bölümde liste de boştur", async () => {
    expect(await fixesView(makeState(), new MemStore())).toEqual({ fixes: [], accepted: 0, voiceAudit: "none" });
  });

  it("aynı çekimi bir kez gösterir, ağır olanı öne ve zamana göre sıralar", async () => {
    const s = state({
      draftReview: draft({ "s1-sh1": record(9, ["cluttered"]), "s1-sh2": record(10), "s2-sh1": record(7, ["off_story"]), "s3-sh1": record(4, ["empty", "other"]) }),
      lint: { found: 2, revisedScenes: [], issues: [{ code: "face_cut", shotId: "s2-sh1", detail: "yüz", replan: true }, { code: "face_cut", shotId: "s2-sh1", detail: "ikinci yüz", replan: true }, { code: "gesture_clash", shotId: "s1-sh2", detail: "kod düzeltti", replan: false }] },
    });
    const view = await fixesView(s, new MemStore());
    expect(view.fixes.map((f) => [f.id, f.severity, f.reasons.map((r) => r.code)])).toEqual([
      ["s2-sh1", "major", ["off_story", "face_cut"]],
      ["s3-sh1", "major", ["empty", "other"]],
      ["s1-sh1", "minor", ["cluttered"]],
    ]);
    expect(view.fixes[0]).toMatchObject({ shotId: "s2-sh1", sceneId: "s2", atMs: 8000, score: 7, action: "redraw" });
    expect(view.fixes[0]!.reasons[0]).toEqual({ code: "off_story", source: "draft", detail: "off_story kanıtı" });
  });

  it("barajın altındaki sahnede hiç bakılmamış çekimi de listeler", async () => {
    const s = state({ draftReview: draft({ "s1-sh1": record(10), "s2-sh1": record(10), "s3-sh1": record(10) }) });
    expect(draftBelow(s).map((b) => b.sceneId)).toEqual(["s1"]);
    expect((await fixesView(s, new MemStore())).fixes).toMatchObject([{ id: "s1-sh2", severity: "major", reasons: [{ code: "unreviewed", source: "bar" }] }]);
  });

  it("render sonrası inceleme geçse de baraj kaydı kalan çekimi listede tutar; bulgusuz geçemeyene genel neden yazar", async () => {
    const s = state({
      draftReview: draft({ "s1-sh1": record(7, ["off_story"]), "s1-sh2": record(10), "s2-sh1": record(10), "s3-sh1": record(5) }),
      review: { at: "r", shots: { "s1-sh1": record(10), "s1-sh2": record(6, ["empty"]) }, lessons: [] },
      done: { review: "r" },
    });
    const view = await fixesView(s, new MemStore());
    expect(view.fixes.map((f) => [f.id, f.score, f.reasons.map((r) => `${r.source}:${r.code}`)])).toEqual([
      ["s1-sh1", 7, ["draft:off_story"]],
      ["s1-sh2", 6, ["review:empty"]],
      ["s3-sh1", 5, ["bar:other"]],
    ]);
  });

  it("eski (kontrol listesiz) kayıtları da okur ve hazır resimli çekimde taslağı saymaz", async () => {
    const s = state({
      draftReview: { at: "d", shots: { "s1-sh1": { score: 3, issues: [{ type: "wrong_scale", detail: "küçük" }] }, "s2-sh1": { score: 3, issues: [{ type: "empty", detail: "boş" }] } }, lessons: [], avg: 3, revisedScenes: [] },
      shotImages: { "s2-sh1": { itemId: "i", key: "k", mimeType: "image/png", fit: "cover" } },
    });
    expect((await fixesView(s, new MemStore())).fixes).toMatchObject([{ id: "s1-sh1", severity: "major", reasons: [{ code: "wrong_scale", detail: "küçük" }] }]);
  });

  it("kullanıcının resmini koyduğu çekimi eski taslak bulgusuyla barajda tutmaz", async () => {
    const low = { score: 3, issues: [{ type: "empty" as const, detail: "boş" }], checks: { empty: { verdict: "fail" as const, evidence: "boş" } } };
    const s = state({
      draftReview: { at: "d", rubric: REVIEW_RUBRIC, shots: { "s1-sh1": low, "s2-sh1": low }, lessons: [], avg: 3, revisedScenes: [] },
      shots: [shot("s1-sh1", 0), shot("s2-sh1", 4000)],
      shotImages: { "s2-sh1": { itemId: "i", key: "k", mimeType: "image/png", fit: "cover" } },
    });
    expect((await fixesView(s, new MemStore())).fixes.map((f) => f.id)).toEqual(["s1-sh1"]);
  });

  it("geçemeyen kare denetimini kimlik puanıyla ekler", async () => {
    const identity = (score: number, present = true) => ({ name: "Ada", present, score, differences: [] });
    const s = state({
      qa: {
        "s1-sh1": { score: 4, issues: [{ type: "wrong_character", detail: "saç farklı" }], attempts: 3, passed: false, identity: [identity(8), identity(4), identity(0, false)] },
        "s1-sh2": { score: 9, issues: [], attempts: 1, passed: true, identity: [identity(9)] },
        "s2-sh1": { score: 2, issues: [], attempts: 3, passed: false, fix: "yeniden çiz" },
        "s3-sh1": { score: 0, issues: [], attempts: 1, passed: false, skipped: "kota" },
      },
    });
    const view = await fixesView(s, new MemStore());
    expect(view.fixes).toMatchObject([
      { id: "s1-sh1", score: 4, identity: 4, severity: "major", reasons: [{ code: "wrong_character", source: "frame" }] },
      { id: "s2-sh1", score: 2, reasons: [{ code: "other", detail: "yeniden çiz" }] },
    ]);
    expect(view.fixes).toHaveLength(2);
    s.qa!["s2-sh1"]!.fix = undefined;
    expect((await fixesView(s, new MemStore())).fixes[1]!.reasons[0]!.detail).toBe("");
  });

  it("render ölçümlerini zamana göre çekime bağlar; çekime bağlanamayan video satırı olur ve kabul edilen karar listeden düşer", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ys-fixes-")); dirs.push(dir);
    const path = join(dir, "main.mp4"); await writeFile(path, "fixture");
    const file = await stat(path), store = new MemStore(), reportKey = "episodes/e/render-audits/report.json";
    const source = { bytes: file.size, modifiedAt: file.mtime.toISOString() };
    const s = state({ render: { path, at: "at", exportId: "v1", audit: { status: "complete", at: "a", renderedAt: "at", exportId: "v1", source, reportKey, findingsCount: 3, findings: [], checks: [] } } });
    s.id = "e";
    await putJson(store, reportKey, { renderedAt: "at", exportId: "v1", target: "main", findings: [
      { id: "freeze-0", kind: "freeze", startSec: 9, endSec: 10, detail: "donuk" },
      { id: "audio-loudness", kind: "loudness", startSec: 100, endSec: 120, detail: "ses" },
      { id: "s3-sh1", kind: "audio_gap", startSec: 12, endSec: 13, detail: "boşluk" },
    ] });
    expect((await fixesView(s, store)).fixes).toMatchObject([
      { id: "s2-sh1", severity: "minor", action: "redraw", reasons: [{ code: "freeze", source: "audit" }] },
      { id: "s3-sh1", reasons: [{ code: "audio_gap" }] },
      { id: "video", atMs: 100000, action: "none", reasons: [{ code: "loudness" }] },
    ]);
    const first = (await qualityView(s, store)).issues[0]!;
    await decideQuality({ id: "e", store, load: async () => s, issueKey: first.key, exportId: "v1", status: "accepted" });
    expect(await ids(s, store)).toEqual(["s3-sh1", "video"]);
  });

  it("Short ölçümünü ana videonun zamanına çevirmez", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ys-fixes-")); dirs.push(dir);
    const path = join(dir, "short.mp4"); await writeFile(path, "fixture");
    const file = await stat(path), store = new MemStore(), reportKey = "episodes/e/render-audits/short.json";
    const s = state({ short: { path, title: "k", scenes: ["s1"], sec: 4, at: "at", exportId: "s1", audit: { status: "complete", at: "a", renderedAt: "at", exportId: "s1", source: { bytes: file.size, modifiedAt: file.mtime.toISOString() }, reportKey, findingsCount: 1, findings: [], checks: [] } } });
    s.id = "e";
    await putJson(store, reportKey, { renderedAt: "at", exportId: "s1", target: "short", findings: [{ id: "black-0", kind: "black", startSec: 1, endSec: 2, detail: "siyah" }] });
    expect((await fixesView(s, store)).fixes).toMatchObject([{ id: "video", atMs: 0 }]);
  });

  it("ses bulgusunu sahneye, iddiayı senaryoya bağlar ve ses denetiminin durumunu söyler", async () => {
    const voice: SceneVoice = { key: "v.wav", mimeType: "audio/wav", durationMs: 2000, words: [{ text: "Anlatım", startMs: 0, endMs: 400 }], text: "Anlatım", spoken: "Anlatım", estimatedTiming: false };
    const store = new MemStore();
    await store.put(voice.key, new Uint8Array([1]));
    const s = state({ voice: { s2: voice }, script: { scenes: [scene("s2")] }, shots: undefined });
    expect((await fixesView(s, store)).voiceAudit).toBe("missing");
    s.voiceAudit = await collectVoiceAudit(s, store, async () => ({ durationMs: 2000, sampleRate: 16000, channels: 1, blocks: [{ startSec: 0, endSec: 2, rmsDbfs: null, sampledPeakDbfs: null }] }));
    await putJson(store, "episodes/x/research/book.json", "bozuk");
    const view = await fixesView(s, store);
    expect(view.voiceAudit).toBe("current");
    expect(view.fixes[0]).toMatchObject({ id: "s2", sceneId: "s2", action: "voice", severity: "major", atMs: 0 });
    await store.put(voice.key, new Uint8Array([2]));
    expect((await fixesView(s, store)).voiceAudit).toBe("stale");
    const report = s.voiceAudit.reportKey!;
    await store.delete(report);
    expect((await fixesView(s, store)).voiceAudit).toBe("stale");
    s.voiceAudit = { ...s.voiceAudit, reportKey: undefined };
    expect((await fixesView(s, store)).voiceAudit).toBe("missing");
    s.voiceAudit = { ...s.voiceAudit, status: "failed" };
    expect((await fixesView(s, store)).voiceAudit).toBe("failed");
  });

  it("kaynaksız ya da tartışmalı iddiayı senaryo satırı yapar; ses satırından ayrı kabul edilir", async () => {
    const store = new MemStore();
    const s = state({ shots: [shot("s2-sh1", 3400)], draftReview: draft({ "s2-sh1": record(9, ["cluttered"]) }), script: { scenes: [scene("s1"), scene("s2")] }, voice: { s1: { durationMs: 3000, words: [] } as unknown as SceneVoice } });
    let revision = 0;
    for (const sceneId of ["s1", "s2"]) {
      await mutateResearch({ id: s.id, store, load: async () => s, expectedRevision: revision++, mutation: { type: "put-claim", claim: { sceneId, quote: "Anlatım", statement: "İddia", kind: "fact", links: [] } } });
    }
    const view = await fixesView(s, store);
    expect(view.fixes).toMatchObject([
      { id: "claim:s1", sceneId: "s1", action: "script", severity: "minor", atMs: 0, reasons: [{ code: "claim_unreviewed", source: "research" }] },
      { id: "claim:s2", atMs: 3400 },
      { id: "s2-sh1", atMs: 3400 },
    ]);
    acceptWeak(s, "claim:s1");
    expect(await ids(s, store)).toEqual(["claim:s2", "s2-sh1"]);
    // Senaryodan silinen sahnenin eski iddiası başa konur.
    s.script = { scenes: [scene("s2")] };
    s.acceptedWeak = [];
    expect((await fixesView(s, store)).fixes.find((f) => f.id === "claim:s1")).toMatchObject({ atMs: 0 });
  });

  it("\"Böyle kalsın\" yalnız listeyi kısaltır, barajı değiştirmez; yeniden çizim kararı kaldırır", async () => {
    const s = state({ draftReview: draft({ "s1-sh1": record(4, ["empty"]), "s1-sh2": record(10), "s2-sh1": record(4, ["empty"]), "s3-sh1": record(10) }) });
    s.input.motionMode = "vector";
    const bar = draftBelow(s);
    acceptWeak(s, "s1-sh1"); acceptWeak(s, "s1-sh1"); acceptWeak(s, "s2"); acceptWeak(s, "video");
    expect(s.acceptedWeak).toEqual(["s1-sh1", "s2", "video"]);
    expect(await fixesView(s, new MemStore())).toMatchObject({ accepted: 1, fixes: [{ id: "s2-sh1" }] });
    expect(draftBelow(s)).toEqual(bar);
    expect(() => acceptWeak(s, "yok")).toThrow(); expect(() => acceptWeak(s, 3)).toThrow();
    expect(() => acceptWeak(makeState(), "s1-sh1")).toThrow();

    const redrawn = structuredClone(s); redrawShots(redrawn, ["s1-sh1"]);
    expect(redrawn.acceptedWeak).toEqual(["s2", "video"]);
    const pictured = structuredClone(s); setShotImage(pictured, "s1-sh1", { itemId: "i", key: "k", mimeType: "image/png", fit: "cover" });
    expect(pictured.acceptedWeak).toEqual(["s2", "video"]);
    const replanned = structuredClone(s); replanShots(replanned, ["s1-sh2"], "not");
    expect(replanned.acceptedWeak).toEqual(["s2", "video"]);
  });
});

describe("motionView", () => {
  const adapter: ProviderAdapter = { id: "kling", local: false, capabilities: ["i2v"], limits: {}, qualityPrior: 0.8, price: { unit: "per_second", usd: 0.05, stepSec: 5, minSec: 5 }, generate: async () => ({ files: [] }) };
  const ctx = { providers: [adapter], latency: {} };
  const frames = { "s1-sh1": { key: "a.png", mimeType: "image/png" }, "s1-sh2": { key: "b.png", mimeType: "image/png" } };

  it("her çekimin hareketini, kapalıysa nedenini ve hareketliye çevirmenin tutarını verir", () => {
    const s = state({ keyframes: frames, shots: [shot("s1-sh1", 0), shot("s1-sh2", 4000, { kind: "ai_clip" }), shot("s2-sh1", 8000), shot("s3-sh1", 12000)], shotImages: { "s3-sh1": { itemId: "i", key: "k", mimeType: "image/png", fit: "cover" } } });
    expect(motionView(s, ctx)).toEqual({ shots: {
      "s1-sh1": { moving: false, usd: 0.25 },
      "s1-sh2": { moving: true },
      "s2-sh1": { moving: false, blocked: "noFrame" },
      "s3-sh1": { moving: false, blocked: "picture" },
    } });
  });

  it("yönetmenin notunu taşır ve bilinmeyen fiyatı yazmaz", () => {
    const s = state({ keyframes: frames, shotPlan: { scenes: [], motionReason: "Yalnız açılış hareketli" } });
    const view = motionView(s, { providers: [{ ...adapter, price: { unit: "unknown" } }], latency: {} })!;
    expect(view.reason).toBe("Yalnız açılış hareketli");
    expect(view.shots["s1-sh1"]).toEqual({ moving: false });
  });

  it("çizgi, kendi çekimleri, film ve YouTube videosunda yoktur", () => {
    for (const input of [{ motionMode: "vector" as const }, { footage: {} as never }, { motion: {} as never }, { youtube: {} as never }]) {
      const s = state(); Object.assign(s.input, input);
      expect(motionView(s, ctx)).toBeUndefined();
    }
    expect(motionView(makeState({ motionMode: "mixed" }), ctx)).toBeUndefined();
  });
});
