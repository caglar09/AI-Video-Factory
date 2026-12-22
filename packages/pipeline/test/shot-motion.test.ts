import { describe, expect, it } from "vitest";
import { applyShotMotion, readMotionBrief, readShotNote } from "../src/shot-motion.ts";
import type { MotionMode } from "../src/state.ts";

const shots = [{ kind: "still_motion" }, { kind: "ai_clip" }, { kind: "ai_clip" }, { kind: "still_motion" }] as const;
const moving = (mode: MotionMode, motionScope?: "all" | "chosen", motionBrief = motionScope ? "journey" : undefined) =>
  applyShotMotion(shots, { motionMode: mode, aiClipRatio: 0.25, motionBrief, motionScope }).map(({ kind }, i) => kind === "ai_clip" ? i : -1).filter((i) => i >= 0);

describe("shot motion", () => {
  it.each([
    ["animated", undefined, [0, 1, 2, 3]], ["animated", "chosen", [1, 2]], ["animated", "all", [0, 1, 2, 3]],
    ["mixed", undefined, [1, 2]], ["mixed", "chosen", [1, 2]], ["mixed", "all", [2]],
    ["still", undefined, []], ["still", "chosen", []], ["still", "all", []],
  ] as const)("%s with scope %s", (mode, scope, expected) => {
    expect(moving(mode, scope)).toEqual(expected);
  });

  it("treats absent scope as all when a brief exists and preserves no-match selections", () => {
    expect(moving("mixed", undefined, "pan")).toEqual([2]);
    expect(applyShotMotion([shots[0]], { motionMode: "animated", aiClipRatio: 1, motionBrief: "journey", motionScope: "chosen" })).toEqual([shots[0]]);
    // Not yalnız hareketi tarif ediyorsa kod kendiliğinden hareketli çekim eklemez.
    expect(applyShotMotion([shots[0]], { motionMode: "mixed", aiClipRatio: 1, motionBrief: "pan" })).toEqual([shots[0]]);
  });

  it("spreads the kept clips over the video, keeps at least one, and none when the ratio is zero", () => {
    const ten = Array.from({ length: 10 }, (_, id) => ({ id, kind: "ai_clip" as const }));
    const kept = (aiClipRatio: number) => applyShotMotion(ten, { motionMode: "mixed", aiClipRatio, motionBrief: "slow", motionScope: "all" }).filter((shot) => shot.kind === "ai_clip").map((shot) => shot.id);
    expect(kept(0.2)).toEqual([4, 9]);
    expect(kept(0.01)).toHaveLength(1);
    expect(kept(0)).toEqual([]);
    expect(kept(1)).toHaveLength(10);
  });

  it("never touches the user's own footage or film scenes", () => {
    const own = [{ kind: "footage" }, { kind: "motion_graphic" }] as const;
    for (const motionMode of ["animated", "mixed", "still"] as const) expect(applyShotMotion(own, { motionMode, aiClipRatio: 1 })).toEqual(own);
  });

  it("reads the note for a single redraw", () => {
    expect(readShotNote(undefined)).toBeUndefined();
    expect(readShotNote("  ")).toBeUndefined();
    expect(readShotNote(" lower light ")).toBe("lower light");
    expect(() => readShotNote("x".repeat(301))).toThrow();
    expect(() => readShotNote(3)).toThrow();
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
