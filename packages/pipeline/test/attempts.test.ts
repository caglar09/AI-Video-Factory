import { ProjectRepo, runWork } from "../src/works.ts";

import { HttpError, InMemoryLedger, MediaGateway } from "@ys/media-gateway";
import { observeAttempts } from "../src/attempt-events.ts";

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FsAssetStore } from "@ys/storage";
import { afterEach, expect, it, vi } from "vitest";
import { attemptsKey, openAttempts, readAttempts } from "../src/attempts.ts";

let dir: string;
afterEach(async () => {
  vi.useRealTimers();
  await rm(dir, { recursive: true, force: true });
});

async function setup() {
  dir = await mkdtemp(join(tmpdir(), "ys-attempts-"));
  return new FsAssetStore(dir);
}

it("keeps the latest 500 attempts in sequence and reads old jobs without a file", async () => {
  const store = await setup();
  const key = attemptsKey({ id: "work", projectId: "project" });
  expect(key).toBe("projects/project/works/work/attempts.json");
  expect(await readAttempts(store, key)).toBeNull();
  const writer = await openAttempts(store, key);
  for (let i = 0; i < 501; i++) writer.add({ stage: "generate", outcome: "ok", durationMs: i });
  await writer.flush();
  const entries = await readAttempts(store, key);
  expect(entries?.map((entry) => entry.durationMs)).toEqual(Array.from({ length: 500 }, (_, i) => i + 1));
  expect(new Set(entries?.map((entry) => entry.id)).size).toBe(500);
});

it("leaves an empty record for a step without model calls, so only old jobs have no file", async () => {
  const store = await setup();
  const key = attemptsKey({ id: "episode" });
  const writer = await openAttempts(store, key);
  await writer.flush();
  expect(await readAttempts(store, key)).toBeNull();
  await writer.settle();
  expect(await readAttempts(store, key)).toEqual([]);
  const put = vi.spyOn(store, "put");
  await writer.settle();
  await (await openAttempts(store, key)).settle();
  expect(put).not.toHaveBeenCalled();
});

it("batches 200 attempts into one write after two seconds and flushes at a stage boundary", async () => {
  const store = await setup();
  vi.useFakeTimers();
  const put = vi.spyOn(store, "put").mockResolvedValue("");
  const writer = await openAttempts(store, attemptsKey({ id: "episode" }));
  for (let i = 0; i < 200; i++) writer.add({ stage: "voice", outcome: "ok", durationMs: i });
  await vi.advanceTimersByTimeAsync(1999);
  expect(put).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  await writer.flush();
  expect(put).toHaveBeenCalledTimes(1);
  expect(JSON.parse(Buffer.from(put.mock.calls[0]![1]).toString())).toHaveLength(200);
  writer.add({ stage: "voice", outcome: "ok", durationMs: 1 });
  await writer.flush();
  expect(put).toHaveBeenCalledTimes(2);
});

it("keeps the previous snapshot on an interrupted write and retries buffered records", async () => {
  const store = await setup();
  const key = attemptsKey({ id: "episode" });
  expect(key).toBe("episodes/episode/attempts.json");
  const first = await openAttempts(store, key);
  first.add({ stage: "script", outcome: "ok", durationMs: 1 });
  await first.flush();
  const next = await openAttempts(store, key);
  next.add({ stage: "voice", outcome: "failed", durationMs: 2 });
  const put = vi.spyOn(store, "put").mockRejectedValueOnce(new Error("interrupted"));
  await expect(next.flush()).rejects.toThrow("interrupted");
  expect((await readAttempts(store, key))?.map(({ stage }) => stage)).toEqual(["script"]);
  await next.flush();
  expect((await readAttempts(store, key))?.map(({ stage }) => stage)).toEqual(["script", "voice"]);
  expect(put).toHaveBeenCalledTimes(2);
});

it("handles a background write failure and preserves records for the next flush", async () => {
  const store = await setup();
  vi.useFakeTimers();
  const key = attemptsKey({ id: "episode" });
  const put = vi.spyOn(store, "put").mockRejectedValueOnce(new Error("interrupted")).mockResolvedValue("");
  const writer = await openAttempts(store, key);
  writer.add({ stage: "script", outcome: "ok", durationMs: 1 });
  await vi.advanceTimersByTimeAsync(2000);
  await writer.flush();
  expect(put).toHaveBeenCalledTimes(2);
});

it("records two providers on fallback without copying the prompt into technical activity", async () => {
  const store = await setup();
  const key = attemptsKey({ id: "episode" });
  const writer = await openAttempts(store, key);
  const request = { capability: "t2i", quality: "standard", prompt: "private scene" } as const;
  const base = { local: true, price: { unit: "free" }, qualityPrior: 0.8, limits: {}, capabilities: ["t2i"] } as const;
  const gateway = new MediaGateway({
    store, ledger: new InMemoryLedger(),
    providers: [
      { ...base, id: "a", generate: async () => { throw new HttpError(502, "https://x?key=fake", "Bearer fake-token private scene"); } },
      { ...base, id: "b", generate: async () => ({ files: [{ mimeType: "image/png", bytes: new Uint8Array([1]) }] }) },
    ],
  });
  await observeAttempts(writer, "generate", () => gateway.generate(request, { policy: { tier: "standard", order: ["a", "b"] } }));
  await writer.flush();
  const entries = await readAttempts(store, key);
  expect(entries).toMatchObject([
    { outcome: "failed", providerId: "a", httpStatus: 502, fallbackTo: "b", stage: "generate" },
    { outcome: "ok", providerId: "b", stage: "generate" },
  ]);
  expect(JSON.stringify(entries)).not.toMatch(/fake-token|private scene|key=fake/);
});

it("persists a stopped work across reads and clears the marker when it resumes", async () => {
  const store = await setup();
  const projects = new ProjectRepo(store);
  const project = await projects.create("Example");
  const work = await projects.createWork(project.id, "photo", { prompt: "example" });
  const controller = new AbortController();
  const cancel = { kind: "photo", stages: { brief: async () => controller.abort(new Error("cancelled")) } } as const;
  await expect(runWork(store, work, cancel, { only: "brief", signal: controller.signal })).rejects.toThrow("cancelled");
  const reloaded = await new ProjectRepo(new FsAssetStore(dir)).getWork(project.id, work.id);
  expect(reloaded).toMatchObject({ stoppedAt: expect.any(String) });
  expect(reloaded?.lastError).toBeUndefined();
  expect((await readAttempts(store, attemptsKey(work)))?.at(-1)).toMatchObject({ outcome: "stopped" });
  await runWork(store, work, { kind: "photo", stages: { brief: async () => {} } }, { only: "brief" });
  expect((await projects.getWork(project.id, work.id))?.stoppedAt).toBeUndefined();
});

it("does not fail finished work when its log cannot be written, and starts a new log over a damaged one", async () => {
  const store = await setup();
  const projects = new ProjectRepo(store);
  const project = await projects.create("Example");
  const work = await projects.createWork(project.id, "photo", { prompt: "example" });
  await store.put(attemptsKey(work), new TextEncoder().encode("[{"));
  const put = store.put.bind(store);
  let blocked = true;
  vi.spyOn(store, "put").mockImplementation(async (key, ...rest) => {
    if (blocked && key.endsWith("attempts.json")) throw new Error("disk full");
    return put(key, ...rest);
  });
  const gateway = new MediaGateway({ store, ledger: new InMemoryLedger(), providers: [
    { id: "svc", local: true, price: { unit: "free" }, qualityPrior: 0.8, limits: {}, capabilities: ["t2i"], generate: async () => ({ files: [{ mimeType: "image/png", bytes: new Uint8Array([1]) }] }) },
  ] });
  const draw = async () => { await gateway.generate({ capability: "t2i", quality: "standard", prompt: "x" }, { policy: { tier: "standard" }, noCache: true }); };
  await runWork(store, work, { kind: "photo", stages: { brief: draw, prompt: async () => { blocked = false; await draw(); } } }, { until: "prompt" });
  expect((await projects.getWork(project.id, work.id))?.done).toMatchObject({ brief: expect.any(String), prompt: expect.any(String) });
  expect((await readAttempts(store, attemptsKey(work)))?.map(({ stage }) => stage)).toEqual(["brief", "prompt"]);
});

it("marks the work stopped when the cancel arrives between two stages", async () => {
  const store = await setup();
  const projects = new ProjectRepo(store);
  const project = await projects.create("Example");
  const work = await projects.createWork(project.id, "photo", { prompt: "example" });
  const controller = new AbortController();
  const save = store.put.bind(store);
  vi.spyOn(store, "put").mockImplementation(async (key, bytes) => {
    if (key.endsWith("state.json") && JSON.parse(new TextDecoder().decode(bytes)).done?.brief) controller.abort(new Error("cancelled"));
    return save(key, bytes);
  });
  const second = vi.fn(async () => {});
  await expect(runWork(store, work, { kind: "photo", stages: { brief: async () => {}, prompt: second } }, { until: "prompt", signal: controller.signal })).rejects.toThrow("cancelled");
  expect(second).not.toHaveBeenCalled();
  expect(await projects.getWork(project.id, work.id)).toMatchObject({ done: { brief: expect.any(String) }, stoppedAt: expect.any(String) });
});

it("rethrows a store failure while reading attempts", async () => {
  const store = await setup();
  vi.spyOn(store, "get").mockRejectedValueOnce(new Error("offline"));
  await expect(readAttempts(store, "episodes/e/attempts.json")).rejects.toThrow("offline");
});

it("records cached, over-budget and agent calls with their own outcome, engine and cost", async () => {
  const store = await setup();
  const { gatewayAttemptObserver } = await import("@ys/media-gateway");
  const { agentAttemptObserver } = await import("@ys/agents/attempt-events");
  const key = attemptsKey({ id: "episode" });
  const writer = await openAttempts(store, key);
  observeAttempts(writer, "voice", () => {
    const gateway = gatewayAttemptObserver.getStore()!;
    const agent = agentAttemptObserver.getStore()!;
    const call = { providerId: "svc", capability: "t2i" } as const;
    gateway({ type: "attempt", ...call, estimateMicros: 1, attempt: 1, total: 1 });
    gateway({ type: "cache_hit", ...call });
    gateway({ type: "budget_skip", ...call, estimateMicros: 400_000, stage: "keyframes" });
    agent({ type: "start", agent: "screenwriter", model: "claude-x", attempt: 1 });
    agent({ type: "done", agent: "screenwriter:s1", model: "claude-x", costUsd: 0.5, durationMs: 7 });
    agent({ type: "retry", agent: "unknown-role", model: "openai:lab:gpt", attempt: 1, delayMs: 1, error: "HTTP 503", httpStatus: 503, fallbackTo: "openai:lab:gpt" });
    agent({ type: "failed", agent: "screenwriter", model: "acp:agy:gemini", costUsd: 0, durationMs: 9, error: "cut", raw: "Bearer fake-agent", stopped: true });
  });
  await writer.flush();
  const entries = await readAttempts(store, key);
  expect(entries).toMatchObject([
    { outcome: "cached", stage: "voice", durationMs: 0 },
    { outcome: "budget", stage: "keyframes", costMicros: 400_000 },
    { outcome: "ok", agent: "screenwriter", item: "s1", providerId: "claude", billing: "subscription", costMicros: 500_000, durationMs: 7, capability: "llm" },
    { outcome: "failed", providerId: "openai:lab", billing: "unknown", httpStatus: 503, durationMs: 0, costMicros: 0 },
    { outcome: "stopped", providerId: "acp:agy", raw: "Bearer [gizli]" },
  ]);
  expect(entries![3]).not.toHaveProperty("agent");
});

it("reads a file that is not a list as no record, and never overwrites a file it could not read", async () => {
  const store = await setup();
  const key = attemptsKey({ id: "episode" });
  await store.put(key, Buffer.from('{"not":"a list"}'));
  expect(await readAttempts(store, key)).toBeNull();
  vi.spyOn(store, "get").mockRejectedValueOnce(new Error("EACCES"));
  const put = vi.spyOn(store, "put");
  const writer = await openAttempts(store, key);
  writer.add({ stage: "voice", outcome: "ok", durationMs: 1 });
  await writer.flush();
  expect(put).not.toHaveBeenCalled();
});
