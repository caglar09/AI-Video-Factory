// @vitest-environment happy-dom
import { cleanup, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MediaReuseActions } from "../../src/app/gallery/media-reuse-actions.tsx";
import { renderIn, tr } from "./fixtures.tsx";

afterEach(cleanup);

describe("gallery reuse actions", () => {
  it("opens photo, video, and 3D tools with the project's photo preselected", () => {
    renderIn(<MediaReuseActions item={{ id: "img-1", media: "image", source: { kind: "photo", projectId: "portrait-1" }, characterIds: [], tags: [] }} />);
    expect(screen.getByRole("link", { name: tr("gallery.useInPhoto") }).getAttribute("href")).toBe("/tools/photo?project=portrait-1&referenceItemId=img-1");
    expect(screen.getByRole("link", { name: tr("gallery.useInVideo") }).getAttribute("href")).toBe("/episodes/new?kind=footage&project=portrait-1&galleryItemId=img-1");
    expect(screen.getByRole("link", { name: tr("gallery.useInModel3d") }).getAttribute("href")).toBe("/tools/model3d?project=portrait-1&referenceItemId=img-1");
  });

  it("offers game asset reuse only for character identity-card output", () => {
    renderIn(<MediaReuseActions item={{ id: "card-front", media: "image", source: { kind: "character", projectId: "portrait-1" }, characterIds: ["mina", "ari"], tags: ["identity-card"] }} />);
    expect(screen.getByRole("link", { name: tr("gallery.useInGameAsset") }).getAttribute("href")).toBe("/tools/game-asset?project=portrait-1&characterId=mina&characterId=ari");
    cleanup();
    renderIn(<MediaReuseActions item={{ id: "other", media: "image", source: { kind: "game-asset", projectId: "portrait-1" }, characterIds: ["mina"], tags: [] }} />);
    expect(screen.queryByRole("link")).toBeNull();
    cleanup();
    renderIn(<MediaReuseActions item={{ id: "no-character", media: "image", source: { kind: "character", projectId: "portrait-1" }, characterIds: [], tags: ["identity-card"] }} />);
    expect(screen.queryByRole("link")).toBeNull();
  });
});
