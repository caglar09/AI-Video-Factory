import { describe, expect, it } from "vitest";
import { GalleryItem, GalleryMedia } from "../src/gallery.ts";
import { WORK_KINDS, WORK_KINDS_BY_ID, WORK_KINDS_REGISTRY } from "../src/work-kinds.ts";

describe("work kind and gallery contracts", () => {
  it("lists unique kinds with ready video and photo tools plus planned drafts", () => {
    expect(new Set(WORK_KINDS).size).toBe(WORK_KINDS.length);
    expect(WORK_KINDS_REGISTRY).toHaveLength(WORK_KINDS.length);
    expect(WORK_KINDS_BY_ID.video).toMatchObject({ status: "ready", legacyHref: "/episodes/new" });
    expect(WORK_KINDS_BY_ID.photo).toMatchObject({ status: "ready", stages: ["brief", "prompt", "generate", "review"] });
    expect(WORK_KINDS_BY_ID.model3d).toMatchObject({ status: "ready", stages: ["plan", "build", "review"], gates: { preview: "review" }, outputs: ["model3d"] });
    expect(WORK_KINDS_REGISTRY.filter(({ status }) => status === "planned").map(({ id }) => id)).toEqual(["game-asset"]);
    expect(GalleryMedia.parse("atlas")).toBe("atlas");
    expect(() => GalleryMedia.parse("unknown")).toThrow();
  });

  it("validates item metadata and rejects invalid storage keys", () => {
    const item = {
      id: "i1", media: "image", key: `gallery/blobs/${"a".repeat(64)}.png`, mimeType: "image/png", bytes: 3,
      source: { kind: "photo", projectId: "p1", workId: "w1", stage: "generate" },
      characterIds: [], tags: [], createdAt: "2026-12-03T00:00:00.000Z",
    };
    expect(GalleryItem.parse(item)).toEqual(item);
    expect(() => GalleryItem.parse({ ...item, key: "assets/unsafe.png" })).toThrow();
    expect(() => GalleryItem.parse({ ...item, source: { ...item.source, kind: "invalid" } })).toThrow();
  });
});
