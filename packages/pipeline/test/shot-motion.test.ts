import { describe, expect, it } from "vitest";
import { applyShotMotion, readMotionBrief } from "../src/shot-motion.ts";
import type { MotionMode } from "../src/state.ts";

const shots = [{ kind: "still_motion" }, { kind: "ai_clip" }, { kind: "ai_clip" }, { kind: "still_motion" }] as const;
const moving = (mode: MotionMode, motionScope?: "all" | "chosen", motionBrief = motionScope ? "journey" : undefined) =>
  applyShotMotion(shots, { motionMode: mode, aiClipRatio: 0.25, motionBrief, motionScope }).map(({ kind }, i) => kind === "ai_clip" ? i : -1).filter((i) => i >= 0);

describe("shot motion", () => {
  it.each([
    ["animated", undefined, [0, 1, 2, 3]], ["animated", "chosen", [1, 2]], ["animated", "all", [0, 1, 2, 3]],
    ["mixed", undefined, [1, 2]], ["mixed", "chosen", [1, 2]], ["mixed", "all", [1]],
    ["still", undefined, []], ["still", "chosen", []], ["still", "all", []],
  ] as const)("%s with scope %s", (mode, scope, expected) => {
    expect(moving(mode, scope)).toEqual(expected);
  });

  it("treats absent scope as all when a brief exists and preserves no-match selections", () => {
    expect(moving("mixed", undefined, "pan")).toEqual([1]);
    expect(applyShotMotion([shots[0]], { motionMode: "animated", aiClipRatio: 1, motionBrief: "journey", motionScope: "chosen" })).toEqual([shots[0]]);
    expect(applyShotMotion([shots[0]], { motionMode: "mixed", aiClipRatio: 1, motionBrief: "pan" })).toEqual([{ kind: "ai_clip" }]);
  });

  it("trims the optional note and rejects invalid or unsupported notes", () => {
    expect(readMotionBrief(" pan ", true)).toBe("pan");
    expect(readMotionBrief(" ", false)).toBeUndefined();
    expect(readMotionBrief(undefined, false)).toBeUndefined();
    expect(() => readMotionBrief("x".repeat(301), true)).toThrow();
    expect(() => readMotionBrief(5, true)).toThrow();
    expect(() => readMotionBrief("pan", false)).toThrow();
  });
});
