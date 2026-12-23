// Önizleme'nin `fixes` ucu: tek liste ve hareket işaretleri; yalnız okur.
import { describe, expect, it, vi } from "vitest";
import { MemStore, makeState } from "../../../../packages/pipeline/test/pipeline-harness.ts";

const deps = vi.hoisted(() => ({ store: undefined as unknown, state: undefined as unknown }));
vi.mock("../../src/lib/server.ts", () => ({
  store: () => deps.store,
  repo: () => ({ load: async () => { if (!deps.state) throw new Error("yok"); return deps.state; } }),
  estimateContext: async () => ({ providers: [], latency: {}, models: {} }),
}));
const route = await import("../../src/app/api/episodes/[id]/fixes/route.ts");
const get = (id = "e") => route.GET(new Request("http://localhost/"), { params: Promise.resolve({ id }) });

const shots = [{ id: "s1-sh1", sceneId: "s1", kind: "still_motion", startMs: 0, endMs: 2000, description: "d", imagePrompt: "p", motionPrompt: "m" }];

describe("GET /api/episodes/<id>/fixes", () => {
  it("düzeltilecekleri ve animasyon videoda hareket işaretlerini verir; çizgide hareket yoktur", async () => {
    deps.store = new MemStore();
    deps.state = makeState({ motionMode: "mixed" }, { shots, keyframes: { "s1-sh1": { key: "k", mimeType: "image/png" } } } as never);
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = await res.json();
    expect(body).toMatchObject({ fixes: [], accepted: 0, voiceAudit: "none", motion: { shots: { "s1-sh1": { moving: false } } } });
    deps.state = makeState({ motionMode: "vector" }, { shots } as never);
    expect(await (await get()).json()).not.toHaveProperty("motion");
  });

  it("geçersiz kimliği ve okunamayan bölümü reddeder", async () => {
    deps.state = undefined;
    expect((await get("..")).status).toBe(400);
    expect((await get()).status).toBeGreaterThanOrEqual(400);
  });
});
