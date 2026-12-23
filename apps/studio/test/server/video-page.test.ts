import { beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({ load: vi.fn(), scan: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("../../src/lib/locale", () => ({ getLocale: async () => "tr" }));
vi.mock("../../src/lib/server", () => ({ repo: () => ({ load: fake.load }) }));
vi.mock("../../src/lib/jobs-hub", () => ({ scanJobsCached: fake.scan }));

const { loadVideoPage } = await import("../../src/lib/video-page");
const state = { id: "e1", input: { topic: "Konu" }, done: {}, approvals: {}, createdAt: "2026-12-23T00:00:00Z" };

describe("loadVideoPage", () => {
  beforeEach(() => {
    fake.load.mockReset().mockResolvedValue(state);
    fake.scan.mockReset();
  });

  it("gives the state, its run status and the video's project name", async () => {
    fake.scan.mockResolvedValue({ items: [{ episodeId: "e2", projectName: "Başka" }, { episodeId: "e1" }, { episodeId: "e1", projectName: "Belgeseller" }] });
    const page = await loadVideoPage("e1");
    expect(page).toMatchObject({ state, projectName: "Belgeseller" });
    expect(page?.status.status).toBeDefined();
  });

  it("draws without a project name when the video has none or the scan fails", async () => {
    fake.scan.mockResolvedValue({ items: [] });
    expect(await loadVideoPage("e1")).not.toHaveProperty("projectName");
    fake.scan.mockRejectedValue(new Error("disk"));
    expect(await loadVideoPage("e1")).not.toHaveProperty("projectName");
  });

  it("gives nothing for a video that cannot be read", async () => {
    fake.load.mockRejectedValue(new Error("yok"));
    expect(await loadVideoPage("yok")).toBeUndefined();
  });
});
