// Seri sayfalarının sunucu verisi ve sayfaları; Stüdyo'nun diyalog seçimleri ve `seriesId` dolgusu.
import { createSeries, newEpisodeState, summarizeEpisode, type EpisodeState } from "@ys/pipeline/light";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemStore } from "../../../../packages/pipeline/test/pipeline-harness.ts";

const deps = vi.hoisted(() => ({ store: undefined as unknown, episodes: [] as unknown[], providers: undefined as unknown[] | undefined }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => ({ get: () => null }) }));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: unknown }) => <a href={href}>{children as never}</a> }));
vi.mock("next/navigation", () => ({ useRouter: () => ({}), notFound: () => { throw new Error("NEXT_NOT_FOUND"); } }));
vi.mock("../../src/lib/server", () => ({
  store: () => deps.store,
  repo: () => ({ summaries: async () => ({ episodes: (deps.episodes as EpisodeState[]).map(summarizeEpisode), notices: [] }), load: async () => null }),
  catalog: () => { if (!deps.providers) throw new Error("katalog yok"); return { providers: deps.providers, skipped: [] }; },
}));
vi.mock("../../src/lib/jobs-hub", () => ({ scanJobsCached: async () => ({ items: [{ id: "e2", createdAt: "2026-02-01", cardState: "waiting" }, { id: "is-1", episodeId: "e5", createdAt: "2026-03-01", cardState: "running" }], sources: new Map(), projects: [] }) }));
vi.mock("../../src/lib/studio-feed", () => ({ loadStudioFeed: async () => ({}) }));
vi.mock("../../src/app/studio/studio-view", () => ({ StudioView: () => null }));

const { LocaleProvider } = await import("../../src/app/locale-provider.tsx");
const { loadCastCharacters, loadSeriesEpisodes, loadSeriesList } = await import("../../src/lib/series-screen.ts");
const { loadStudioData } = await import("../../src/lib/studio-data.ts");
const SeriesPage = (await import("../../src/app/series/page.tsx")).default;
const NewPage = (await import("../../src/app/series/new/page.tsx")).default;
const DetailPage = (await import("../../src/app/series/[id]/page.tsx")).default;
const EditPage = (await import("../../src/app/series/[id]/edit/page.tsx")).default;
const Home = (await import("../../src/app/page.tsx")).default;

type Props = Record<string, any>;
const WALT = "a".repeat(32);
const html = async (page: Promise<ReactElement>) => renderToStaticMarkup(<LocaleProvider locale="tr">{await page}</LocaleProvider>);
const params = (id: string) => ({ params: Promise.resolve({ id }) });

async function character(store: MemStore, id: string, name: string, pack = "office-comedy") {
  const meta = { realHeight: 1.7, grounded: true, check: { kind: "character", name, passed: true, recognizable: 9, fidelity: 9, guess: "x", defects: [] }, identity: { name, description: "d", artStyle: "flat", lineStyle: "outline", pack, episodes: [], bank: true, mascotOf: [], ...(name === "Walt" ? { voices: { tr: { providerId: "say:tts" } }, figure: undefined } : {}) } };
  await store.put(`library/vector/character/${id}.svg.json`, new TextEncoder().encode(JSON.stringify(meta)));
  await store.put(`library/vector/character/${id}.svg`, new TextEncoder().encode("<svg/>"));
}

const episode = (id: string, createdAt: string, input: Props, script?: string): EpisodeState => ({
  ...newEpisodeState({ topic: "Konu " + id, lang: "tr", targetSec: 10, tier: "standard", aiClipRatio: 0, width: 1080, height: 1920, fps: 30, ...input }),
  id, createdAt, ...(script ? { story: { title: script } } as object : {}),
}) as EpisodeState;

let store: MemStore;
beforeEach(async () => {
  store = new MemStore();
  deps.store = store;
  deps.providers = [];
  deps.episodes = [];
  await character(store, WALT, "Walt");
  await character(store, "b".repeat(32), "Ada");
  await character(store, "c".repeat(32), "Eski", "yok-boyle-paket");
});

describe("seri sayfaları", () => {
  it("kütüphaneden oynayabilen karakterler ada göre gelir", async () => {
    const cast = await loadCastCharacters();
    expect(cast.map((c) => [c.name, Object.keys(c.voices)])).toEqual([["Ada", []], ["Walt", ["tr"]]]);
    expect(cast[1]!.image).toBe(`/api/assets/library/vector/character/${WALT}.svg`);
    deps.store = { list: async () => { throw new Error("disk"); } };
    expect(await loadCastCharacters()).toEqual([]);
  });

  it("boş liste; kayıtlı ve yalnız adı olan seriler", async () => {
    expect(await html(SeriesPage())).toContain("No series yet");
    const record = await createSeries({ name: "Masa", cast: [{ characterId: WALT }] }, { store, providers: [] });
    deps.episodes = [
      episode("e1", "2026-01-01", { series: "Masa" }),
      episode("e2", "2026-02-01", { series: "Masa", seriesSetup: { id: record.id, version: 1 } }, "İkinci"),
      episode("e3", "2026-02-02", { series: "Eski Ad" }),
      episode("e4", "2026-02-03", { series: "Deneme", topic: "render demo" }),
      episode("e5", "2026-03-01", { series: "Masa" }),
    ];
    const list = await loadSeriesList();
    expect(list.series.map((s) => [s.record.name, s.episodes])).toEqual([["Masa", 3]]);
    expect(list.nameOnly).toEqual([{ name: "Eski Ad", episodes: 1 }]);
    const page = await html(SeriesPage());
    expect(page).toContain(`href="/series/${record.id}"`);
    expect(page).toContain(`/api/assets/library/vector/character/${WALT}.svg`);
    expect(page).toContain("Eski Ad");
    // Kütüphaneden silinen oyuncu resimsiz görünür.
    await store.delete(`library/vector/character/${WALT}.svg.json`);
    expect(await html(SeriesPage())).not.toContain(`${WALT}.svg`);

    // Bölümler en yenisi önce; durum İşler taramasından (işe bağlı bölüm kendi kimliğiyle), taranmayan "durdu".
    expect(await loadSeriesEpisodes(record, "tr")).toEqual([
      { id: "e5", number: 3, title: "Konu e5", status: "running" },
      { id: "e2", number: 2, title: expect.any(String), status: "waiting", version: 1 },
      { id: "e1", number: 1, title: "Konu e1", status: "stopped" },
    ]);
  });

  it("yeni, ayrıntı ve düzenleme sayfaları; olmayan seri 404, bozuk kayıt hata", async () => {
    const record = await createSeries({ name: "Masa", cast: [{ characterId: WALT }] }, { store, providers: [] });
    const other = await createSeries({ name: "Öbür", cast: [{ characterId: WALT }] }, { store, providers: [] });
    const fresh = (await NewPage({ searchParams: Promise.resolve({ name: "Eski" }) })) as ReactElement<Props>;
    expect(fresh.props).toMatchObject({ name: "Eski", services: [] });
    expect(fresh.props.characters).toHaveLength(2);
    expect(((await NewPage({ searchParams: Promise.resolve({}) })) as ReactElement<Props>).props.name).toBeUndefined();
    const detail = (await DetailPage(params(record.id))) as ReactElement<Props>;
    expect(detail.props).toMatchObject({ record: { id: record.id }, others: [{ id: other.id, name: "Öbür" }] });
    expect(((await EditPage(params(record.id))) as ReactElement<Props>).props.record.name).toBe("Masa");
    for (const page of [DetailPage, EditPage]) {
      await expect(page(params("yokyokyok"))).rejects.toThrow("NEXT_NOT_FOUND");
    }
    await store.put("series/bozukkayit.json", new TextEncoder().encode("{"));
    for (const page of [DetailPage, EditPage]) await expect(page(params("bozukkayit"))).rejects.toThrow(/bozukkayit/);
  });
});

describe("Stüdyo'nun diyalog seçimleri", () => {
  it("seriler, çizimler ve ses servisleri; okunamazsa boş", async () => {
    const record = await createSeries({ name: "Masa", cast: [{ characterId: WALT }] }, { store, providers: [] });
    deps.providers = [{ id: "say:tts", local: true, capabilities: ["tts"], limits: {}, qualityPrior: 0.5, price: { unit: "free" } }];
    const loaded = (await loadStudioData("tr")).video.dialogue!;
    expect(loaded.series.map((s) => s.id)).toEqual([record.id]);
    expect(loaded.cast).toHaveLength(2);
    expect(loaded.services.map((s) => s.id)).toEqual(["say:tts"]);
    deps.providers = undefined;
    await store.put("series/bozukkayit.json", new TextEncoder().encode("{"));
    expect((await loadStudioData("tr")).video.dialogue).toMatchObject({ series: [], services: [] });
  });

  it("`seriesId` adresi diyalog kaynağını o seriyle açar", async () => {
    const props = async (query: Props) => ((await Home({ searchParams: Promise.resolve(query) })) as ReactElement<Props>).props.videoPrefill;
    expect(await props({ tool: "video", source: "dialogue", seriesId: "abc" })).toEqual({ values: { source: "dialogue" }, seriesId: "abc" });
    expect(await props({ tool: "video", seriesId: "abc" })).toEqual({ seriesId: "abc" });
  });
});
