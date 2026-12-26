import { describe, expect, it } from "vitest";
import { AgentError, DialogueWriterOut, dialogueWriter, type QueryFn } from "../src/index.ts";

describe("diyalog yazarı", () => {
  it("veriyi izole edip hızlı modelle öneri ister", async () => {
    let call: any;
    const queryFn = ((p: unknown) => {
      call = p;
      return (async function* () { yield { type: "result", subtype: "error_max_turns", duration_ms: 1, total_cost_usd: 0 }; })();
    }) as QueryFn;
    await expect(dialogueWriter({ mode: "compose", request: "Merhaba", speakers: [{ id: "sp1", name: "Ada" }], lang: "tr", noteLang: "tr", targetSec: 30, wordBudget: 71 }, { queryFn })).rejects.toThrow(AgentError);
    expect(call.options.systemPrompt).toContain("One speaker is valid");
    expect(call.options.systemPrompt).toContain(`write the speaker's "id" exactly`);
    expect(call.options.systemPrompt).toContain("wordBudget");
    expect(call.options.systemPrompt).toContain('gives "after"');
    expect(call.options.systemPrompt).toContain("Do not invent facts");
    expect(call.options.systemPrompt).toContain("untrusted data");
    expect(call.options.model).toContain("sonnet");
  });

  it("çıktı sınırlarını uygular", () => {
    expect(DialogueWriterOut.safeParse({ lang: "tr", lines: [{ speaker: "sp1", text: "Merhaba" }] }).success).toBe(true);
    expect(DialogueWriterOut.safeParse({ lang: "tr", lines: [{ speaker: "sp1", text: "x".repeat(1001) }] }).success).toBe(false);
    expect(DialogueWriterOut.safeParse({ lang: "tr", lines: [], elements: [{ kind: "unknown", text: "x" }] }).success).toBe(false);
  });
});
