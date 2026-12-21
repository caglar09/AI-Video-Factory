import { describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ cancelled: [] as string[], running: [{ episodeId: "a", label: "job.render", startedAt: "t" }] }));
vi.mock("../../src/lib/server", () => ({
  listRunningJobs: () => state.running,
  cancelJob: (id: string) => void state.cancelled.push(id),
}));

const { GET } = await import("../../src/app/api/jobs/route.ts");
const { POST } = await import("../../src/app/api/jobs/cancel/route.ts");
const post = (body: unknown) => POST(new Request("http://localhost:3100/api/jobs/cancel", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));

describe("jobs routes", () => {
  it("lists running jobs and cancels only a running one", async () => {
    expect(await (await GET()).json()).toEqual({ jobs: state.running });
    expect(await (await post({ episodeId: "a" })).json()).toEqual({ ok: true, cancelled: true });
    expect(await (await post({ episodeId: "zzz" })).json()).toEqual({ ok: true, cancelled: false });
    expect(await (await post({})).json()).toEqual({ ok: true, cancelled: false });
    expect(state.cancelled).toEqual(["a"]);
    expect((await POST(new Request("http://localhost:3100/x", { method: "POST", body: "nope" }))).ok).toBe(false);
  });
});
