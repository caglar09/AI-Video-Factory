import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FsAssetStore, putJson } from "@ys/storage";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ cancelled: [] as string[], running: [{ episodeId: "a", label: "job.render", startedAt: "t" }], store: undefined as unknown, job: undefined as unknown }));
vi.mock("server-only", () => ({}));
vi.mock("../../src/lib/locale", () => ({ getI18n: async () => ({ locale: "tr" }) }));
vi.mock("../../src/lib/server", () => ({
  listRunningJobs: () => state.running,
  cancelJob: (id: string) => void state.cancelled.push(id),
  store: () => state.store,
  getJob: (id: string) => id === "ep-1" ? state.job : undefined,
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

describe("GET /api/jobs/logs", () => {
  let dir: string;
  const attempt = (id: string, over: object = {}) => ({ id, at: "2026-12-22T10:00:00.000Z", stage: "voice", durationMs: 5, outcome: "ok", ...over });
  const get = async (query = "") => {
    const { GET: logs } = await import("../../src/app/api/jobs/logs/route.ts");
    return logs(new Request(`http://127.0.0.1:3203/api/jobs/logs${query}`, { headers: { "accept-language": "tr" } }));
  };
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "ys-logs-route-"));
    const store = state.store = new FsAssetStore(dir);
    for (const id of ["ep-1", "ep-2", "ep-3"]) await putJson(store, `episodes/${id}/state.json`, { id, input: {}, activity: [] });
    await putJson(store, "episodes/ep-1/attempts.json", [
      attempt("1"),
      attempt("2", { outcome: "failed", httpStatus: 401, message: "Bearer fake-token-1", raw: '{"api_key":"fake-key-2"} https://x/v1?key=fake-key-3' }),
      attempt("3", { outcome: "budget", costMicros: 10 }),
    ]);
  });
  afterEach(async () => { state.job = undefined; await rm(dir, { recursive: true, force: true }); });

  it("returns one job, only its errors, and masks fake keys in the answer and in the download", async () => {
    const all = await (await get("?job=ep-1")).json();
    expect(all.attempts.map(({ id }: { id: string }) => id)).toEqual(["1", "2", "3"]);
    const errors = await get("?job=ep-1&errors=1");
    expect(errors.headers.get("cache-control")).toBe("no-store");
    const text = await errors.text();
    expect(JSON.parse(text).attempts.map(({ id }: { id: string }) => id)).toEqual(["2", "3"]);
    const file = await get("?job=ep-1&download=1&tz=UTC");
    expect(file.headers.get("content-disposition")).toContain('filename="job-ep-1.log"');
    expect(file.headers.get("content-type")).toContain("text/plain");
    for (const body of [text, await file.text()]) {
      expect(body).toContain("[gizli]");
      expect(body).not.toMatch(/fake-token-1|fake-key-2|fake-key-3/);
    }
  });

  it("indirilecek kayıt yoksa boş dosya verir", async () => {
    const file = await get("?job=ep-3&download=1&errors=1&tz=UTC");
    expect(file.status).toBe(200);
    expect(await file.text()).toBe("");
  });

  it("accepts the process id of a running job, and pages through every log without a job", async () => {
    state.job = { jobId: "ep-1-0123abcd" };
    expect((await (await get("?job=ep-1-0123abcd")).json()).id).toBe("ep-1");
    expect((await get("?job=ep-2-0123abcd")).status).toBe(404);
    const seen: string[] = [];
    for (let cursor: string | undefined = ""; cursor !== undefined;) {
      const page: { items: { id: string }[]; nextCursor?: string } = await (await get(`?limit=2&cursor=${encodeURIComponent(cursor)}`)).json();
      seen.push(...page.items.map(({ id }) => id));
      cursor = page.nextCursor;
    }
    expect(seen).toEqual(["ep-1", "ep-2", "ep-3"]);
    expect((await (await get("?limit=0")).json()).items).toHaveLength(3);
  });

  it("answers 404 for an unknown job and a safe 500 when the store fails", async () => {
    expect((await get("?job=missing")).status).toBe(404);
    expect((await get("?job=..%2Fsecrets")).status).toBe(404);
    state.store = { list: async () => { throw new Error("disk failed Bearer fake-token-9"); } };
    const res = await get();
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain("fake-token-9");
  });
});
