// İş listesinden türeyen sıralamalar dosya sisteminin verdiği sıraya bağlı değildir.
import { describe, expect, it, vi } from "vitest";

const scan = vi.fn();
const jobLog = vi.fn(async (_store: unknown, _id: string, _projectId?: string, _errors?: boolean) => ({ attempts: [], activity: [] }));
vi.mock("server-only", () => ({}));
vi.mock("../../src/lib/jobs-hub", () => ({ scanJobsCached: scan }));
vi.mock("../../src/lib/server", () => ({ store: () => ({}) }));
vi.mock("@ys/pipeline/light", async (orig) => ({ ...(await orig<object>()), jobLog }));

const { allLogs } = await import("../../src/lib/job-logs.ts");
const { todaysHealth } = await import("../../src/lib/connection-health.ts");

const NOW = new Date(2026, 11, 22, 18);
const at = (hour: number) => new Date(2026, 11, 22, hour).toISOString();
const old = { id: "eski", title: "Eski", at: at(9) };
const linked = { id: "yeni", title: "Yeni", at: at(10), projectId: "p1" };
const last = { id: "son", title: "Son", at: at(11), projectId: "p1" };

describe("iş sıralaması", () => {
  it.each([[[old, linked, last]], [[last, linked, old]], [[linked, last, old]]])("en yeni önce; projesiz işte proje alanı yoktur", async (items) => {
    scan.mockResolvedValue({ items });
    jobLog.mockClear();
    const logs = await allLogs("tr", { limit: 10, errors: false });
    expect(logs.items.map((entry) => entry.id)).toEqual(["son", "yeni", "eski"]);
    expect(logs.items[2]).toMatchObject({ key: `${old.at}|/eski` });
    expect(logs.items[2]).not.toHaveProperty("projectId");
    jobLog.mockClear();
    await todaysHealth({ openaiProviders: { items: [] } } as never, "tr", NOW);
    expect(jobLog.mock.calls.map((call) => call[1])).toEqual(["son", "yeni", "eski"]);
  });
});
