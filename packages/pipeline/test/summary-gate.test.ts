// Kısmi çalıştırmayla (`--until script`, Stüdyo'dan açılan bölüm) kapıda duran videonun kartı kapıyı bilmeli.
import { describe, expect, it } from "vitest";
import { summaryGate, type EpisodeSummary } from "../src/summaries.ts";
import { workStatus } from "../src/works.ts";

const summary = (over: Partial<EpisodeSummary>) => ({ id: "e1", createdAt: new Date().toISOString(), status: { status: "waiting", stage: "cast" }, ...over }) as EpisodeSummary;
const work = { kind: "video" } as Parameters<typeof workStatus>[0];

describe("beklenen kapı", () => {
  it("`waitingFor` yazılmamışsa sıradaki aşamadan bulunur", () => {
    const waiting = summary({});
    expect(summaryGate(waiting, waiting.status)).toBe("script");
    expect(workStatus(work, { episode: waiting })).toEqual({ status: "waiting", stage: "cast", gate: "script" });
  });

  it("yazılan bekleme önceliklidir; beklemeyen ya da aşaması bilinmeyen bölümde kapı uydurulmaz", () => {
    const cost = summary({ waitingFor: "cost" });
    expect(summaryGate(cost, cost.status)).toBe("cost");
    for (const status of [{ status: "idle", stage: "cast" }, { status: "waiting" }] as EpisodeSummary["status"][]) expect(summaryGate(summary({}), status)).toBeUndefined();
  });
});
