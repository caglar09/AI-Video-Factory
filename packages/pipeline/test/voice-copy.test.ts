import { describe, expect, it } from "vitest";
import { newEpisodeState, voiceCopy, type EpisodeInput, type EpisodeState } from "../src/light.ts";

const source = (input: Partial<EpisodeInput> = {}): EpisodeState => ({
  ...newEpisodeState({ topic: "konu", targetSec: 60, voiceId: "eski", budgetUsd: 2, ...input } as EpisodeInput),
  done: { style: "t", story: "t", script: "t", cast: "t", concept: "t", voice: "t", render: "t" },
  script: { scenes: [] } as never,
  render: { path: "v.mp4", at: "t" },
  costApproval: { usd: 1 } as never,
  agentCostUsd: 3,
});

describe("yeni sesle kopya", () => {
  it("yalnız ses öncesini taşır; harcama onayı ve gideri sıfırdan başlar, sınır kalır", () => {
    const from = source();
    const copy = voiceCopy(from, "yeni");
    expect(copy.id).not.toBe(from.id);
    expect(copy.input).toMatchObject({ voiceId: "yeni", budgetUsd: 2 });
    expect(copy.script).toEqual(from.script);
    expect(copy.script).not.toBe(from.script);
    expect([copy.render, copy.costApproval, copy.agentCostUsd, copy.done.voice]).toEqual([undefined, undefined, 0, undefined]);
    expect(from.input.voiceId).toBe("eski");
    // Kaynakta bitmemiş bir aşama kopyada da bitmemiş kalır.
    expect(voiceCopy({ ...from, done: { script: "t", concept: "t" } }, "yeni").done).toEqual({ script: "t", concept: "t" });
  });

  it("ses seçilmeden, kadro hazır değilken ve başka video türünde reddedilir", () => {
    expect(() => voiceCopy(source(), undefined)).toThrow();
    // Boş kimlik varsayılan sestir.
    expect(voiceCopy(source(), "").input.voiceId).toBeUndefined();
    expect(() => voiceCopy({ ...source(), done: { script: "t" } }, "yeni")).toThrow();
    for (const input of [{ footage: {} }, { youtube: {} }, { motion: {} }]) expect(() => voiceCopy(source(input as never), "yeni")).toThrow();
  });
});
