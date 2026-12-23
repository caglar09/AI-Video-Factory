import { describe, expect, it } from "vitest";
import { jobHref, legacyVideoStopHref, projectHref, resultHref, toolHref, toolsHref, videoHref } from "../../src/lib/routes";

describe("Studio routes", () => {
  it("encodes path segments and keeps a video tab", () => {
    expect(videoHref("a/b")).toBe("/videos/a%2Fb");
    expect(videoHref("a", "activity")).toBe("/videos/a#activity");
    expect(resultHref("a/b")).toBe("/library/a%2Fb");
  });

  it("preserves tool context and repeated character IDs", () => {
    expect(toolHref("video")).toBe("/?tool=video");
    expect(toolHref("video", { project: undefined, source: "footage", ref: "a+b" })).toBe("/?tool=video&source=footage&ref=a%2Bb");
    expect(toolHref("model3d", { project: undefined, ref: "a+b" })).toBe("/?tool=model3d&ref=a%2Bb");
    expect(toolHref("game-asset", new URLSearchParams("characterId=a&characterId=b"))).toBe("/?tool=game-asset&characterId=a&characterId=b");
    // Bilinmeyen tür eski adresine gider; yönlendirme yoktur.
    expect(toolHref("x y")).toBe("/create/x%20y");
  });

  it("opens the Studio, where the tools are picked, with or without a project", () => {
    expect(toolsHref()).toBe("/");
    expect(toolsHref({ project: "a/b" })).toBe("/?project=a%2Fb");
  });

  it("uses the same project gallery address as the legacy redirect", () => {
    expect(projectHref("a")).toBe("/projects/a");
    expect(projectHref("a", "photos")).toBe("/projects/a?kind=photo");
    expect(projectHref("a", "library")).toBe("/projects/a?view=library");
  });

  it("opens the jobs list or the requested group and work", () => {
    expect(jobHref()).toBe("/jobs");
    expect(jobHref({ job: "a/b", group: "failed", tab: "logs" })).toBe("/jobs?job=a%2Fb&group=failed&tab=logs");
  });
});

it("keeps every configured legacy redirect permanent and single-step", async () => {
  const { default: config } = await import("../../next.config");
  const redirects = await config.redirects!();
  const destinations = new Map(redirects.filter((rule) => !rule.has && !rule.missing).map((rule) => [rule.source, rule.destination]));
  expect(Object.fromEntries(destinations)).toEqual({
    "/create/character": "/?tool=character",
    "/tools/character": "/?tool=character",
    "/create/game-asset": "/?tool=game-asset",
    "/tools/game-asset": "/?tool=game-asset",
    "/create/model3d": "/?tool=model3d",
    "/tools/model3d": "/?tool=model3d",
    "/create": "/",
    "/tools": "/",
    "/tools/model3d/:projectId/:workId": "/projects/:projectId/works/:workId?detail=1",
    "/videos": "/library?kind=video",
    "/create/photo": "/?tool=photo",
    "/tools/photo": "/?tool=photo",
    "/create/video": "/?tool=video",
    "/tools/video": "/?tool=video",
    "/episodes/new": "/?tool=video",
    "/episodes/:id": "/videos/:id",
    "/projects/:id/videos": "/projects/:id?kind=video",
    "/projects/:id/photos": "/projects/:id?kind=photo",
    "/projects/:id/characters": "/projects/:id?kind=character",
    "/projects/:id/game-assets": "/projects/:id?kind=game-asset",
    "/projects/:id/models": "/projects/:id?kind=model3d",
    "/projects/:id/library": "/projects/:id?view=library",
    "/gallery": "/library",
    "/models": "/settings/models",
    "/pricing": "/settings/pricing",
    "/prices": "/settings/pricing",
    "/rules": "/settings/rules",
    "/lessons": "/settings/lessons",
    "/costs": "/settings/costs",
    "/dev-tools": "/settings/dev-tools",
    "/settings/agents": "/settings/connections",
    "/settings": "/settings/connections",
  });
  expect(redirects.filter((rule) => rule.source === "/").flatMap((rule) => rule.has?.map(({ key }) => key))).toEqual(["series", "q", "queue", "page", "status", "stylePack"]);
  expect(redirects.filter((rule) => rule.source === "/").every((rule) => rule.destination === "/library?kind=video")).toBe(true);
  // Video panelinin `series` sorgusu eski liste süzgeciyle karışmaz.
  expect(redirects.filter((rule) => rule.source === "/").every((rule) => rule.missing?.[0]?.key === "tool")).toBe(true);
  expect(redirects.filter((rule) => rule.source === "/episodes/new").map((rule) => rule.destination)).toEqual(["/?tool=video&source=topic", "/?tool=video"]);
  // Eski sekme adresi (`?kind=footage`) aynı kaynağı açar, tanınmayan sekme paneli konuyla açar.
  for (const source of ["/create/video", "/tools/video"]) {
    const [tab, plain] = redirects.filter((rule) => rule.source === source);
    expect(tab).toMatchObject({ destination: "/?tool=video&source=:kind", has: [{ type: "query", key: "kind" }] });
    const pattern = new RegExp(`^${tab!.has![0]!.value}$`);
    expect(["topic", "footage", "youtube", "motion"].map((kind) => pattern.exec(kind)?.groups?.kind)).toEqual(["topic", "footage", "youtube", "motion"]);
    expect(pattern.test("//evil")).toBe(false);
    expect(plain).toMatchObject({ destination: "/?tool=video" });
  }
  const rewrites = await config.rewrites!();
  expect(rewrites).toMatchObject({ beforeFiles: [{ destination: "/projects/:id/works/:workId/resolve", missing: [{ key: "detail", value: "1" }] }] });
  for (const rule of redirects) {
    expect(rule.permanent).toBe(true);
    expect(destinations.has(rule.destination.split("?")[0]!)).toBe(false);
  }
});

it("centralizes old tool addresses and keeps direct episode links out of Studio source", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const src = join(import.meta.dirname, "../../src");
  const handwritten = readdirSync(src, { recursive: true, encoding: "utf8" })
    .filter((name) => /\.tsx?$/.test(name) && name !== "lib/routes.ts")
    .filter((name) => /^(?!\s*(?:\/\/|\/\*|\*)).*["`']\/(?:episodes|create)(?:[/?]|["`'])/m.test(readFileSync(join(src, name), "utf8")));
  expect(handwritten).toEqual([]);
});

it.each([["script", "script"], ["concept", "cast"], ["shots", "preview"], ["overview", "done"], ["costs", "details"], ["activity", "details"], ["youtube", "analysis"]])(
  "maps #%s to the %s stop from either video address",
  (hash, stop) => {
    for (const pathname of ["/episodes/a", "/videos/a"]) {
      expect(legacyVideoStopHref({ pathname, hash: `#${hash}`, search: "?return=%2F" }, "a")).toBe(`/videos/a/${stop}?return=%2F`);
    }
  },
);

it("preserves unsupported hashes and local tabs already on a stop", () => {
  expect(legacyVideoStopHref({ pathname: "/videos/a", hash: "#settings", search: "" }, "a")).toBeUndefined();
  expect(legacyVideoStopHref({ pathname: "/videos/a/cast", hash: "#script", search: "" }, "a")).toBeUndefined();
});
