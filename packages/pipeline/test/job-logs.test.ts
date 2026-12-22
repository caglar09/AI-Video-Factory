import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FsAssetStore, putJson } from "@ys/storage";
import { afterEach, beforeEach, expect, it } from "vitest";
import { attemptsKey, attemptSummary, jobLog, jobLogs, safeLogActivity, type AttemptRecord } from "../src/light.ts";
import { msg } from "@ys/core";

let dir: string;
let store: FsAssetStore;
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), "ys-job-logs-")); store = new FsAssetStore(dir); });
afterEach(() => rm(dir, { recursive: true, force: true }));

const attempt = (id: string, over: Partial<AttemptRecord> = {}): AttemptRecord => ({ id, at: "2026-12-22T10:00:00.000Z", stage: "generate", durationMs: 1, outcome: "ok", ...over });
const work = (project: string, id: string, state: object = {}) => putJson(store, `projects/${project}/works/${id}/state.json`, { id, projectId: project, ...state });

it("finds a work without its project, refuses unsafe ids and returns null for unknown jobs", async () => {
  await work("p", "w", { activity: [{ at: "t", stage: "generate", level: "error", msg: "failed" }, { at: "t", stage: "generate", level: "info", msg: "started" }] });
  expect(await jobLog(store, "w")).toMatchObject({ id: "w", projectId: "p", attempts: null, activity: [{ msg: "failed" }, { msg: "started" }] });
  expect((await jobLog(store, "w", "p", true))?.activity).toHaveLength(1);
  expect(await jobLog(store, "missing")).toBeNull();
  expect(await jobLog(store, "w", "other")).toBeNull();
  expect(await jobLog(store, "../w")).toBeNull();
  expect(await jobLog(store, "w", "../p")).toBeNull();
});

it("reads the linked episode for a video work and the work itself when the video is gone", async () => {
  await work("p", "v", { input: { episodeId: "ep" } });
  await work("p", "gone", { input: { episodeId: "deleted" }, activity: [{ at: "t", stage: "s", level: "info", msg: "own" }] });
  await putJson(store, "episodes/ep/state.json", { id: "ep" });
  await putJson(store, attemptsKey({ id: "ep" }), [attempt("1")]);
  expect(await jobLog(store, "v", "p")).toMatchObject({ id: "v", attempts: [{ id: "1" }], activity: [] });
  expect(await jobLog(store, "gone", "p")).toMatchObject({ attempts: null, activity: [{ msg: "own" }] });
});

it("masks every free-text field again when reading", async () => {
  await work("p", "w");
  await putJson(store, attemptsKey({ id: "w", projectId: "p" }), [
    attempt("1", { message: "token=fake-a", raw: "Bearer fake-b", providerId: "sk-fake-c", model: "sk-fake-d", item: "sk-fake-e", fallbackTo: "sk-fake-f" }),
    attempt("2"),
  ]);
  const log = await jobLog(store, "w", "p");
  expect(JSON.stringify(log)).not.toContain("fake-");
  expect(log?.attempts?.[1]).toMatchObject({ id: "2", outcome: "ok" });
  const [line] = safeLogActivity([{ at: "t", stage: "s", level: "info", msg: "token=fake-g", text: msg("gw.text", { text: "Bearer fake-h /Users/fake-user/a" }), model: "sk-fake-i", provider: "sk-fake-j" }]);
  expect(JSON.stringify(line)).not.toContain("fake-");
});

it("treats a damaged attempts file as missing and skips a record deleted while listing", async () => {
  await work("p", "w");
  await store.put(attemptsKey({ id: "w", projectId: "p" }), new TextEncoder().encode('[{"id":'));
  expect((await jobLog(store, "w", "p"))?.attempts).toBeNull();
  await putJson(store, "episodes/ep/state.json", null);
  expect(await jobLogs(store, { limit: 10, errors: false })).toMatchObject({ items: [{ id: "w" }], nextCursor: undefined });
});

it("keeps listing when one job cannot be read, and reports the failure when that job is asked for", async () => {
  await work("p", "bad", { activity: [{ at: "t", stage: "s", level: "info", msg: "started" }] });
  await work("p", "good");
  // Okunamayan dosya: aynı adda bir klasör her kullanıcıda okuma hatası verir.
  await mkdir(join(dir, attemptsKey({ id: "bad", projectId: "p" })), { recursive: true });
  expect(await jobLogs(store, { limit: 10, errors: false })).toMatchObject({ items: [{ id: "bad", attempts: null, activity: [] }, { id: "good" }] });
  await expect(jobLog(store, "bad", "p")).rejects.toThrow();
});

it("summarizes attempts by count, errors and the latest call", () => {
  expect(attemptSummary(null)).toBeNull();
  expect(attemptSummary([])).toEqual({ count: 0, errors: 0, latest: null });
  expect(attemptSummary([attempt("1", { outcome: "failed" }), attempt("2", { outcome: "budget" }), attempt("3", { providerId: "b", raw: "never in a summary" })])).toMatchObject({ count: 3, errors: 2, latest: { providerId: "b", outcome: "ok" } });
  expect(JSON.stringify(attemptSummary([attempt("3", { raw: "never in a summary" })]))).not.toContain("never");
});
