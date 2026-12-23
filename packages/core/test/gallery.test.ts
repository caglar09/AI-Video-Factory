import { describe, expect, it } from "vitest";
import { GALLERY_UPLOAD_STAGE, GalleryItem, GalleryMedia, isUploadItem } from "../src/gallery.ts";
import { WORK_KINDS, WORK_KINDS_BY_ID, WORK_KINDS_REGISTRY } from "../src/work-kinds.ts";

describe("work kind and gallery contracts", () => {
  it("lists unique kinds with ready video, photo and game asset tools plus planned drafts", () => {
    expect(new Set(WORK_KINDS).size).toBe(WORK_KINDS.length);
    expect(WORK_KINDS_REGISTRY).toHaveLength(WORK_KINDS.length);
    expect(WORK_KINDS_BY_ID.video).toMatchObject({ status: "ready", legacyHref: "/create/video" });
    expect(WORK_KINDS_BY_ID.photo).toMatchObject({ status: "ready", stages: ["brief", "prompt", "generate", "review"] });
    expect(WORK_KINDS_BY_ID["game-asset"]).toMatchObject({ status: "ready", stages: ["brief", "prompt", "generate", "transparency", "review", "atlas", "export"], gates: { review: ["review", "atlas"] }, outputs: ["image"] });
    expect(WORK_KINDS_BY_ID.model3d).toMatchObject({ status: "ready", stages: ["plan", "build", "review"], gates: { preview: "review" }, outputs: ["model3d"] });
    expect(WORK_KINDS_REGISTRY.filter(({ status }) => status === "planned").map(({ id }) => id)).toEqual([]);
    expect(GalleryMedia.parse("atlas")).toBe("atlas");
    expect(GalleryMedia.parse("model3d")).toBe("model3d");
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

  it("yüklenen resmi aşama adından tanır", () => {
    const source = { kind: "photo" as const, projectId: "p1", workId: "upload-1" };
    expect(isUploadItem({ source: { ...source, stage: GALLERY_UPLOAD_STAGE } })).toBe(true);
    expect(isUploadItem({ source: { ...source, stage: "generate" } })).toBe(false);
  });
});
