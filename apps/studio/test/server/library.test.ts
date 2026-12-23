import { describe, expect, it } from "vitest";
import { summarizeEpisode, STAGES, type EpisodeState } from "@ys/pipeline/light";
import { episodeStyle, filterLibrary, libraryCosts, libraryFilters, libraryHref, libraryQueue } from "../../src/lib/library.ts";

const episode = (id: string, over: Partial<EpisodeState> = {}, input: Partial<EpisodeState["input"]> = {}) => summarizeEpisode({
  id, createdAt: "2026-11-16T12:00:00Z", input: { topic: id, lang: "tr", targetSec: 60, width: 1920, height: 1080, fps: 30, tier: "economy", aiClipRatio: 0, budgetUsd: 5, ...input }, done: {}, agentCostUsd: 0, ...over,
});

describe("library discovery and recorded-state queues", () => {
  it("normalizes shareable filters, ignores ambiguous/invalid values and resets page on filter changes", () => {
    const filters = libraryFilters({ q: " Space ", series: " Science ", queue: "failed", status: "error", style: "ink", sort: "oldest", page: "99" });
    expect(filters).toEqual({ q: "Space", series: "Science", queue: "failed", status: "error", style: "ink", sort: "oldest" });
    const url = new URL(libraryHref(filters, { page: 2 }), "http://local");
    expect(Object.fromEntries(url.searchParams)).toEqual({ ...filters, page: "2" });
    expect(new URL(libraryHref(filters, { queue: "script" }), "http://local").searchParams.has("page")).toBe(false);
    expect(libraryHref({})).toBe("/");
    expect(libraryHref({ q: undefined, style: "ink" })).toBe("/?style=ink");
    expect(libraryFilters({ q: ["x", "y"], status: "wrong", queue: "wrong", sort: "newest", series: " " })).toEqual({ q: undefined, series: undefined, style: undefined, status: undefined, queue: undefined, sort: undefined });
    expect(libraryFilters({ q: "x".repeat(600) }).q).toHaveLength(500);
  });

  it("distinguishes actual gates, active work, failures, missing records and completed exports", () => {
    const doneThrough = (last: string) => Object.fromEntries(STAGES.slice(0, STAGES.indexOf(last as typeof STAGES[number]) + 1).map(s => [s, "t"]));
    expect(libraryQueue(episode("script", { done: doneThrough("script") }))).toBe("script");
    expect(libraryQueue(episode("concept", { done: doneThrough("concept"), approvals: { script: "t" } }))).toBe("concept");
    expect(libraryQueue(episode("preview", { done: doneThrough("timeline"), approvals: { script: "t", concept: "t" } }))).toBe("preview");
    expect(libraryQueue(episode("active", { stats: { style: { startedAt: new Date().toISOString() } } }))).toBeUndefined();
    expect(libraryQueue(episode("stalled", { stats: { style: { startedAt: "2000-01-01" } } }))).toBe("failed");
    expect(libraryQueue(episode("failed", { lastError: { stage: "script", message: "failed", at: "t" } }))).toBe("failed");
    expect(libraryQueue(episode("missing", { done: doneThrough("review") }))).toBe("missing");
    expect(libraryQueue(episode("timeline", { done: { timeline: "t" } }))).toBe("missing");
    expect(libraryQueue(episode("render", { done: { render: "t" } }))).toBe("missing");
    expect(libraryQueue(episode("ready", { done: { render: "t" }, render: { at: "t", path: "file.mp4" } }))).toBe("ready");
    expect(libraryQueue(episode("old-output", { render: { at: "t", path: "file.mp4" } }))).toBeUndefined();
    expect(libraryQueue(episode("idle"))).toBeUndefined();
  });

  it("combines Turkish search, series, style, status and queue without truncating a large matching set", () => {
    const failed = { lastError: { stage: "style" as const, message: "failed", at: "t" } };
    const rows = Array.from({ length: 120 }, (_, i) => episode(`item-${String(i).padStart(3, "0")}`, failed, { topic: "İcat", series: "Bilim", stylePack: "ink" }));
    rows.push(episode("other", failed, { topic: "Other", stylePack: "different" }));
    const filters = libraryFilters({ q: "icat", series: " BİLİM ", style: "ink", status: "error", queue: "failed" });
    expect(filterLibrary(rows, filters)).toHaveLength(120);
    expect(filterLibrary(rows, filters)[0]!.id).toBe("item-119");
    expect(filterLibrary(rows, { ...filters, sort: "oldest" })[0]!.id).toBe("item-000");
    expect(filterLibrary(rows, { series: "-" }).map(e => e.id)).toEqual(["other"]);
    expect(filterLibrary(rows, { queue: "ready" })).toEqual([]);
    expect(filterLibrary(rows, { status: "running" })).toEqual([]);
    expect(filterLibrary(rows, { series: "absent" })).toEqual([]);
    expect(episodeStyle(episode("auto"))).toBe("auto");
    expect(episodeStyle(episode("resolved", { style: { pack: "resolved" } as EpisodeState["style"] }, { stylePack: "requested" }))).toBe("resolved");
  });

  it("counts billed failures, separates agents from media caps and excludes cached/orphan costs", () => {
    const entries = [
      { episodeId: "a", capability: "t2i" as const, estimateMicros: 2_000_000, failed: true },
      { episodeId: "a", capability: "llm" as const, estimateMicros: 500_000 },
      { episodeId: "a", capability: "llm" as const, estimateMicros: 8_000_000, cacheHit: true },
      { episodeId: "other", capability: "t2i" as const, estimateMicros: 9_000_000 },
      { episodeId: "a", capability: "t2i" as const, estimateMicros: 0, priceKnown: false as const },
    ].map(e => ({ at: "t", providerId: "provider", requestHash: "hash", cacheHit: false, ...e }));
    const costs = libraryCosts([episode("a"), episode("b")], entries);
    expect(costs.byId.get("a")).toEqual({ unpriced: 1, media: 2_000_000, agents: 500_000, total: 2_500_000 });
    expect(costs.byId.get("b")?.total).toBe(0);
    expect([costs.media, costs.agents, costs.total, costs.budget]).toEqual([2_000_000, 500_000, 2_500_000, 10]);
    expect(libraryCosts([], entries).total).toBe(0);
    // Sınır yazılmamış bölüm toplam sınıra bir şey eklemez.
    expect(libraryCosts([episode("a"), episode("c", {}, { budgetUsd: undefined })], entries).budget).toBe(5);
  });
});

import { compareRows, cursorOf, libraryParams, libraryQuery, pageRows, searchText, legacyJobsGroup } from "../../src/lib/library-query.ts";

describe("Kütüphane 15 süzgeçleri ve birleşik sıra", () => {
  it("eski kuyruk ve durum süzgeçlerini İşler grubuna çevirir; bitmişler Kütüphane'de kalır", () => {
    for (const [params, group] of [
      [{ queue: "script" }, "waiting"], [{ queue: "concept" }, "waiting"], [{ queue: "preview" }, "waiting"], [{ status: "waiting" }, "waiting"],
      [{ queue: "failed" }, "error"], [{ status: "error" }, "error"], [{ status: "stalled" }, "error"],
      [{ status: "running" }, "running"], [{ status: "idle" }, "draft"], [{ queue: "missing" }, ""],
    ] as const) expect(legacyJobsGroup(params), JSON.stringify(params)).toBe(group);
    for (const params of [{ queue: "ready" }, { status: "completed" }, { status: "done" }, { series: "Bilim" }]) expect(legacyJobsGroup(params)).toBeUndefined();
  });

  it("adresi okur: yeni adlar, eski videolar ve galeri adları, geçersiz değerler atılır", () => {
    expect(libraryQuery({})).toEqual({ kind: "all", sort: "new" });
    expect(libraryQuery({ kind: "photo", q: " ay ", project: "p1", character: "c1", style: "ink", series: "Bilim", from: "2026-12-01", to: "2026-12-02", cursor: "x:y", uploads: "1", views: "1", sort: "name" }))
      .toEqual({ kind: "photo", q: "ay", project: "p1", character: "c1", style: "ink", series: "Bilim", from: "2026-12-01", to: "2026-12-02", cursor: "x:y", uploads: true, views: true, sort: "name" });
    // Eski /videos ve galeri adresleri.
    expect(libraryQuery({ kind: "video", find: "Güneş", projectId: "p2", characterId: "c2", stylePack: "flat", sort: "oldest" }))
      .toEqual({ kind: "video", q: "Güneş", project: "p2", character: "c2", style: "flat", sort: "old" });
    expect(libraryQuery({ sort: "newest" }).sort).toBe("new");
    expect(libraryQuery({ kind: "weird", sort: "weird", from: "dün", to: "2026-1-1", uploads: "0", q: ["a", "b"], series: " " })).toEqual({ kind: "all", sort: "new" });
    expect(libraryQuery({ q: "x".repeat(900) }).q).toHaveLength(500);
  });

  it("adres sorgusu varsayılanları ve imleci yazmaz", () => {
    expect(libraryParams({ kind: "all", sort: "new", cursor: "x" }).toString()).toBe("");
    expect(Object.fromEntries(libraryParams({ kind: "video", q: "ay", project: "none", character: "c", style: "ink", series: "-", from: "2026-12-01", to: "2026-12-02", sort: "old", uploads: true, views: true })))
      .toEqual({ kind: "video", q: "ay", project: "none", character: "c", style: "ink", series: "-", from: "2026-12-01", to: "2026-12-02", sort: "old", uploads: "1", views: "1" });
    expect(libraryParams({}).toString()).toBe("");
  });

  const rows = [
    { uid: "b", at: "2026-12-02", title: "Çay" },
    { uid: "a", at: "2026-12-02", title: "ayva" },
    { uid: "c", at: "2026-12-01", title: "Ayva" },
    { uid: "d", at: "2026-12-03", title: "Zeytin" },
  ];

  it("yeni, eski ve ada göre sıralar; eşitlikte kimlik", () => {
    const order = (sort: "new" | "old" | "name") => [...rows].sort((a, b) => compareRows(sort, a, b)).map((row) => row.uid);
    expect(order("new")).toEqual(["d", "a", "b", "c"]);
    expect(order("old")).toEqual(["c", "a", "b", "d"]);
    expect(order("name")).toEqual(["a", "c", "b", "d"]);
    expect(cursorOf("name", rows[0]!)).toBe("Çay:b");
    expect(cursorOf("new", rows[0]!)).toBe("2026-12-02:b");
  });

  it("imleçle sayfalar; bozuk ya da kaybolmuş imleç baştan ya da sonraki addan sürer", () => {
    const first = pageRows(rows, "new", undefined, 2);
    expect(first).toEqual({ rows: [rows[3], rows[1]], next: "2026-12-02:a", total: 4 });
    expect(pageRows(rows, "new", first.next!, 2)).toEqual({ rows: [rows[0], rows[2]], next: null, total: 4 });
    expect(pageRows(rows, "new", "bozuk", 2).rows[0]).toBe(rows[3]);
    expect(pageRows(rows, "new", "2000-01-01:z", 2).rows).toEqual([]);
    const byName = pageRows(rows, "name", undefined, 1);
    expect(byName.next).toBe("ayva:a");
    expect(pageRows(rows, "name", byName.next!, 1).rows).toEqual([rows[2]]);
    // Silinmiş satırın imleci: aynı addan sonrakine geçilir.
    expect(pageRows(rows, "name", "Ayva:yok", 5).rows.map((row) => row.uid)).toEqual(["b", "d"]);
    expect(pageRows(rows, "name", "Zzz:yok", 5).rows).toEqual([]);
    expect(pageRows(rows, "old", undefined).rows).toHaveLength(4);
  });

  it("tarihsiz ve adsız satırlarla da imleç ilerler (eski banka karakteri: tarih yok)", () => {
    const loose = [
      ...Array.from({ length: 5 }, (_, i) => ({ uid: `character~b${i}`, at: "", title: "" })),
      ...Array.from({ length: 3 }, (_, i) => ({ uid: `item${i}`, at: `2026-12-0${i + 1}`, title: `Çıktı ${i}` })),
    ];
    for (const sort of ["new", "old", "name"] as const) {
      const seen: string[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < 10; page++) {
        const result = pageRows(loose, sort, cursor, 3);
        seen.push(...result.rows.map((row) => row.uid));
        if (!result.next) break;
        cursor = result.next;
      }
      expect(seen.toSorted()).toEqual(loose.map((row) => row.uid).toSorted());
    }
    expect(cursorOf("new", { uid: "character~b0", at: "", title: "" })).toBe(":character~b0");
  });

  it("Türkçe harfleri aramada eşler", () => {
    expect(searchText("IŞIK Işık")).toBe("işik işik");
  });
});

describe("bölüm türü adı", () => {
  it("hareket kipi yazılmamış eski bölümde klip oranına bakar", async () => {
    const { kindLabel } = await import("../../src/lib/episode-kind.ts");
    expect(kindLabel({ aiClipRatio: 0.2 } as never)).toBe("motion.mixed");
    expect(kindLabel({ aiClipRatio: 0 } as never)).toBe("motion.still");
  });
});
