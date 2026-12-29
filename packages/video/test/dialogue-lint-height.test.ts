import { VectorAsset, VectorShot } from "@ys/core";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { lintShot } from "../src/lint.ts";
import { shotModel } from "../src/Vector.tsx";

vi.mock("../src/Vector.tsx", async (orig) => {
  const real = await orig<typeof import("../src/Vector.tsx")>();
  return { ...real, shotModel: vi.fn(real.shotModel) };
});

const actor = (id: string, realHeight: number) =>
  VectorAsset.parse({ id, kind: "character", svg: readFileSync("packages/video/test/fixtures/office-comedy/editor.svg", "utf8"), width: 400, height: 800, meta: { proportion: "bigHead", realHeight } });

describe("bölünmüş ekran denetiminde boy", () => {
  it("iki panel de çekimin en uzun kişisiyle kurulur", () => {
    const assets = { a: actor("a", 1.4), b: actor("b", 1.72) };
    const vector = VectorShot.parse({ dialogueLayout: "split", layers: [{ asset: "a", x: 700 }, { asset: "b", x: 1200 }] });
    lintShot({ shotId: "s", kind: "motion_graphic", assetUrl: "", fromFrame: 0, durationInFrames: 30, ambience: "none", playbackRate: 1, vector }, assets);
    expect(vi.mocked(shotModel).mock.calls.map((call) => call[10])).toEqual([assets.b, assets.b]);
  });
});
