import { describe, expect, it, vi } from "vitest";
import { AGY_BACKEND } from "@ys/core";
import type { QueryFn } from "../src/runner.ts";
import { improvePhotoPrompt } from "../src/photo.ts";
import { fakeAcp } from "./acp-fake.ts";

function fakeQuery(prompt: string, seen: { options?: unknown }, cost = 0): QueryFn {
  return ((params: { options?: unknown }) => {
    seen.options = params.options;
    return (async function* () {
      yield { type: "result", subtype: "success", duration_ms: 12, total_cost_usd: cost, structured_output: { prompt } };
    })();
  }) as unknown as QueryFn;
}

describe("photo prompt improvement", () => {
  it("uses the existing art director role and returns a validated prompt", async () => {
    const seen: { options?: unknown } = {};
    const onResult = vi.fn();
    const improved = await improvePhotoPrompt("A red bicycle beside a cafe", {
      queryFn: fakeQuery("Editorial bicycle photo, morning light", seen, 0.012),
      models: { "art-director": "claude-haiku-5-5" },
      log: vi.fn(),
    }, { onResult });
    expect(improved).toBe("Editorial bicycle photo, morning light");
    expect(seen.options).toMatchObject({ outputFormat: { type: "json_schema" } });
    expect(seen.options).toMatchObject({ model: "claude-haiku-5-5" });
    expect(onResult).toHaveBeenCalledWith(expect.objectContaining({ costUsd: 0.012, model: "claude-haiku-5-5" }));
  });

  it("rejects malformed agent output", async () => {
    const invalid = ((() => (async function* () {
      yield { type: "result", subtype: "success", duration_ms: 1, total_cost_usd: 0, structured_output: { prompt: " " } };
    })()) as unknown) as QueryFn;
    await expect(improvePhotoPrompt("A red bicycle", { queryFn: invalid })).rejects.toThrow();
  });

  it("forwards cancellation to the underlying query and preserves paid failure cost", async () => {
    let abortController!: AbortController;
    const queryFn = ((params: { options?: { abortController?: AbortController } }) => {
      abortController = params.options!.abortController!;
      return (async function* () {
        await new Promise<void>((resolve) => abortController.signal.addEventListener("abort", () => resolve(), { once: true }));
      })();
    }) as unknown as QueryFn;
    const controller = new AbortController();
    const cancelled = improvePhotoPrompt("A kite", { queryFn }, { signal: controller.signal });
    await Promise.resolve();
    controller.abort(new Error("caller cancelled"));
    await expect(cancelled).rejects.toThrow("caller cancelled");
    expect(abortController.signal.aborted).toBe(true);

    const withoutReason = { aborted: true } as AbortSignal;
    await expect(improvePhotoPrompt("A kite", { queryFn: vi.fn() as unknown as QueryFn }, { signal: withoutReason })).rejects.toThrow();

    const thrownQuery = ((params: { options?: { abortController?: AbortController } }) => {
      abortController = params.options!.abortController!;
      return (async function* () {
        await new Promise<void>((resolve) => abortController.signal.addEventListener("abort", () => resolve(), { once: true }));
        throw new Error("query aborted");
      })();
    }) as unknown as QueryFn;
    const thrownController = new AbortController();
    const thrown = improvePhotoPrompt("A kite", { queryFn: thrownQuery }, { signal: thrownController.signal });
    await Promise.resolve();
    thrownController.abort(new Error("cancel from catch"));
    await expect(thrown).rejects.toThrow("cancel from catch");

    const failure = ((() => (async function* () {
      yield { type: "result", subtype: "error_during_execution", duration_ms: 15, total_cost_usd: 0.03, errors: ["failed"] };
    })()) as unknown) as QueryFn;
    const onFailure = vi.fn();
    await expect(improvePhotoPrompt("A boat", { queryFn: failure }, { onFailure })).rejects.toThrow();
    expect(onFailure).toHaveBeenCalledWith(expect.objectContaining({ costUsd: 0.03, model: "claude-sonnet-5-5" }));
  });

  it("forwards cancellation to an ACP-backed model", async () => {
    const agent = fakeAcp({ turns: [{ hang: true }] });
    const controller = new AbortController();
    const pending = improvePhotoPrompt("A kite", {
      models: { "art-director": "acp:agy:m1" },
      acp: [{ ...AGY_BACKEND, models: [{ id: "m1", name: "Model 1" }] }],
      acpSpawn: agent.spawn,
    }, { signal: controller.signal });
    await vi.waitFor(() => expect(agent.spawned).toHaveLength(1));
    controller.abort(new Error("cancel ACP"));
    await expect(pending).rejects.toThrow("cancel ACP");
    expect(agent.killed).toBe(1);
  });

  it("uses cancellation fallback reasons when an underlying query or ACP session fails after abort", async () => {
    const changingSignal = (abortAt: number) => {
      let reads = 0;
      return {
        get aborted() { return ++reads >= abortAt; },
        reason: undefined,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      } as unknown as AbortSignal;
    };
    const failedQuery = ((() => (async function* () { throw new Error("query failed"); })()) as unknown) as QueryFn;
    await expect(improvePhotoPrompt("A kite", { queryFn: failedQuery }, { signal: changingSignal(2) })).rejects.toThrow();
    const emptyQuery = ((() => (async function* () {})()) as unknown) as QueryFn;
    await expect(improvePhotoPrompt("A kite", { queryFn: emptyQuery }, { signal: changingSignal(2) })).rejects.toThrow();

    const agent = fakeAcp({ turns: [{ error: { code: -1, message: "fake ACP failure" } }] });
    await expect(improvePhotoPrompt("A kite", {
      models: { "art-director": "acp:agy:m1" }, acp: [AGY_BACKEND], acpSpawn: agent.spawn,
    }, { signal: changingSignal(2) })).rejects.toThrow();
  });
});
