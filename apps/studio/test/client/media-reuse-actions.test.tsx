// @vitest-environment happy-dom
import { cleanup, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MediaReuseActions } from "../../src/ui/media-reuse-actions.tsx";
import { renderIn, tr } from "./fixtures.tsx";

afterEach(cleanup);

describe("gallery reuse actions", () => {
  it("opens photo, video, and 3D tools with the project's photo preselected", () => {
    renderIn(<MediaReuseActions project="portrait-1" item={{ id: "img-1", media: "image", source: { kind: "photo", projectId: "portrait-1" }, characterIds: [], tags: [] }} />);
    expect(screen.getByRole("link", { name: tr("gallery.useInPhoto") }).getAttribute("href")).toBe("/create/photo?project=portrait-1&ref=img-1");
    expect(screen.getByRole("link", { name: tr("gallery.makeCharacter") }).getAttribute("href")).toBe("/characters?new=1&photo=img-1");
    expect(screen.getByRole("link", { name: tr("gallery.useInVideo") }).getAttribute("href")).toBe("/create/video?kind=footage&project=portrait-1&ref=img-1");
    expect(screen.getByRole("link", { name: tr("gallery.useInModel3d") }).getAttribute("href")).toBe("/create/model3d?project=portrait-1&ref=img-1");
  });

  it("writes the given project into the links, not the source project of the output", () => {
    renderIn(<MediaReuseActions project="projesiz" item={{ id: "kept", media: "image", source: { kind: "photo", projectId: "deleted-1" }, characterIds: [], tags: [] }} />);
    expect(screen.getByRole("link", { name: tr("gallery.useInPhoto") }).getAttribute("href")).toBe("/create/photo?project=projesiz&ref=kept");
    expect(screen.getByRole("link", { name: tr("gallery.useInVideo") }).getAttribute("href")).toBe("/create/video?kind=footage&project=projesiz&ref=kept");
    expect(screen.getByRole("link", { name: tr("gallery.useInModel3d") }).getAttribute("href")).toBe("/create/model3d?project=projesiz&ref=kept");
  });

  it("offers photo references for other project image outputs", () => {
    renderIn(<MediaReuseActions project="portrait-1" item={{ id: "still-1", media: "image", source: { kind: "video", projectId: "portrait-1" }, characterIds: [], tags: [] }} />);
    expect(screen.getByRole("link", { name: tr("gallery.useInPhoto") }).getAttribute("href")).toContain("ref=still-1");
    expect(screen.getByRole("link", { name: tr("gallery.useInVideo") }).getAttribute("href")).toContain("ref=still-1");
  });

  it("offers game asset reuse only for character identity-card output", () => {
    renderIn(<MediaReuseActions project="portrait-1" item={{ id: "card-front", media: "image", source: { kind: "character", projectId: "portrait-1" }, characterIds: ["mina", "ari"], tags: ["identity-card"] }} />);
    expect(screen.getByRole("link", { name: tr("gallery.useInGameAsset") }).getAttribute("href")).toBe("/create/game-asset?project=portrait-1&characterId=mina&characterId=ari");
    cleanup();
    renderIn(<MediaReuseActions project="portrait-1" item={{ id: "other", media: "image", source: { kind: "game-asset", projectId: "portrait-1" }, characterIds: ["mina"], tags: [] }} />);
    expect(screen.queryByRole("link", { name: tr("gallery.useInGameAsset") })).toBeNull();
    cleanup();
    renderIn(<MediaReuseActions project="portrait-1" item={{ id: "no-character", media: "image", source: { kind: "character", projectId: "portrait-1" }, characterIds: [], tags: ["identity-card"] }} />);
    expect(screen.queryByRole("link", { name: tr("gallery.useInGameAsset") })).toBeNull();
  });
});
