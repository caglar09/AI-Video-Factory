import { describe, expect, it } from "vitest";
import type { QueryFn } from "../src/runner.ts";
import { improvePhotoPrompt } from "../src/photo.ts";

function fakeQuery(prompt: string, seen: { options?: unknown }): QueryFn {
  return ((params: { options?: unknown }) => {
    seen.options = params.options;
    return (async function* () {
      yield { type: "result", subtype: "success", duration_ms: 12, total_cost_usd: 0, structured_output: { prompt } };
    })();
  }) as unknown as QueryFn;
}

describe("photo prompt improvement", () => {
  it("uses the existing art director role and returns a validated prompt", async () => {
    const seen: { options?: unknown } = {};
    const improved = await improvePhotoPrompt("A red bicycle beside a cafe", { queryFn: fakeQuery("Editorial bicycle photo, morning light", seen) });
    expect(improved).toBe("Editorial bicycle photo, morning light");
    expect(seen.options).toMatchObject({ outputFormat: { type: "json_schema" } });
  });

  it("rejects malformed agent output", async () => {
    const invalid = ((() => (async function* () {
      yield { type: "result", subtype: "success", duration_ms: 1, total_cost_usd: 0, structured_output: { prompt: " " } };
    })()) as unknown) as QueryFn;
    await expect(improvePhotoPrompt("A red bicycle", { queryFn: invalid })).rejects.toThrow();
  });
});
