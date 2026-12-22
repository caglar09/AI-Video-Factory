import { describe, expect, it } from "vitest";
import { jobHref, resultHref, toolHref, videoHref } from "../../src/lib/routes";

describe("Studio routes", () => {
  it("encodes path segments and keeps a video tab", () => {
    expect(videoHref("a/b")).toBe("/episodes/a%2Fb");
    expect(videoHref("a", "activity")).toBe("/episodes/a#activity");
    expect(resultHref("a/b")).toBe("/library/a%2Fb");
  });

  it("preserves tool context and repeated character IDs", () => {
    expect(toolHref("video")).toBe("/create/video");
    expect(toolHref("video", { project: undefined, kind: "footage", ref: "a+b" })).toBe("/create/video?kind=footage&ref=a%2Bb");
    expect(toolHref("game-asset", new URLSearchParams("characterId=a&characterId=b"))).toBe("/create/game-asset?characterId=a&characterId=b");
  });

  it("opens the jobs list or the requested group and work", () => {
    expect(jobHref()).toBe("/jobs");
    expect(jobHref({ job: "a/b", group: "failed", tab: "logs" })).toBe("/jobs?job=a%2Fb&group=failed&tab=logs");
  });
});
