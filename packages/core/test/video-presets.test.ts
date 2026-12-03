import { describe, expect, it } from "vitest";
import { VIDEO_PRESETS, videoPresetOf } from "../src/video-presets.ts";

describe("video presets", () => {
  it("maps the supported platforms to existing episode controls", () => {
    expect(VIDEO_PRESETS.youtube).toEqual({ aspectRatio: "16:9", vertical: false, captions: true, short: false });
    expect(VIDEO_PRESETS["youtube-shorts"]).toEqual({ aspectRatio: "9:16", vertical: true, captions: true, short: false });
    expect(VIDEO_PRESETS["instagram-reels"]).toEqual(VIDEO_PRESETS["youtube-shorts"]);
    expect(VIDEO_PRESETS.tiktok).toEqual(VIDEO_PRESETS["youtube-shorts"]);
  });

  it("rejects unknown and non-string preset ids", () => {
    expect(videoPresetOf("youtube")).toBe("youtube");
    expect(videoPresetOf("instagram-feed-4-5")).toBeUndefined();
    expect(videoPresetOf(null)).toBeUndefined();
  });
});
