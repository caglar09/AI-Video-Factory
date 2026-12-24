import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { addGalleryItem, CharacterRepository, ProjectRepo, updateGalleryItem, updateLinks, type EpisodeInput, type EpisodeState } from "@ys/pipeline/light";
import type { GalleryItem } from "@ys/core";
import { resetStudio } from "./fakes.ts";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers({ "accept-language": "tr" }) }));
vi.mock("node:child_process", async (orig) => ({ ...(await orig<object>()), spawn: (await import("./fakes.ts")).spawn }));
vi.mock("@ys/media-gateway", async (orig) => ({
  ...(await orig<object>()),
  createProvidersFromEnv: (await import("./fakes.ts")).createProvidersFromEnv,
}));

const root = await vi.hoisted(async () => {
  const { tempRoot } = await import("./fakes.ts");
  const dir = tempRoot();
  process.env.YS_ROOT = dir;
  delete process.env.STORE;
  delete process.env.LEDGER;
  return dir;
});

const server = await import("../../src/lib/server.ts");
const { loadLibrary } = await import("../../src/lib/library-data.ts");
const { resetJobsHubCache } = await import("../../src/lib/jobs-hub.ts");
const galleryRoute = await import("../../src/app/api/gallery/route.ts");
const zipRoute = await import("../../src/app/api/gallery/zip/route.ts");
import type { LibraryQuery } from "../../src/lib/library-types.ts";

const INPUT: EpisodeInput = { topic: "Konu", lang: "tr", targetSec: 60, tier: "economy", aiClipRatio: 0, budgetUsd: 5, width: 1920, height: 1080, fps: 30 };
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const all = (over: Partial<LibraryQuery> = {}) => loadLibrary("tr", { kind: "all", sort: "new", ...over });
const titles = async (over: Partial<LibraryQuery> = {}) => (await all(over)).entries.map((entry) => entry.title);

let sky: string, other: string, photoA: GalleryItem, photoB: GalleryItem, upload: GalleryItem, front: GalleryItem, atlas: GalleryItem, mira: string, bank: string;

beforeAll(async () => {
  resetStudio();
  const store = server.store();
  const projects = new ProjectRepo(store);
  sky = (await projects.create("Gökyüzü")).id;
  other = (await projects.create("Portre")).id;
  const auto = await projects.create("Otomatik");
  await store.put(`projects/${auto.id}/project.json`, new TextEncoder().encode(JSON.stringify({ ...auto, kind: "auto-video" })), "application/json");
  let tick = 0;
  const item = (title: string | undefined, over: Partial<GalleryItem> & { kind?: GalleryItem["source"]["kind"]; project?: string; work?: string } = {}) => (vi.setSystemTime(Date.now() + ++tick * 60_000), addGalleryItem(store, PNG, {
    media: "image", mimeType: "image/png", title, prompt: `${title ?? "adsız"} tarifi`, characterIds: [], tags: [],
    source: { kind: over.kind ?? "photo", projectId: over.project ?? sky, workId: over.work ?? "w-photo", stage: "generate" }, ...over,
  }));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.parse("2026-12-01T10:00:00Z"));
  photoA = await item("Kırmızı demlik", { stylePack: "ink" });
  vi.setSystemTime(Date.parse("2026-12-02T10:00:00Z"));
  photoB = await item("Mavi kupa", { project: other });
  vi.setSystemTime(Date.parse("2026-12-03T10:00:00Z"));
  upload = await item("Yüklenen", { project: "projesiz", work: "upload-abc", tags: ["upload"] });
  atlas = await item("Altın", { kind: "game-asset", media: "atlas", work: "w-game" });
  await item(undefined, { kind: "model3d", media: "model3d", mimeType: "model/gltf-binary", work: "w-model" });
  front = await item("Mira önden", { kind: "character", work: "w-char" });
  await item("Portre fotoğrafı", { characterIds: ["kayip"] });
  vi.setSystemTime(Date.parse("2026-12-04T10:00:00Z"));

  // Karakterler: kartı olan (resmi önden görünüm), çizgi çizimi olan banka karakteri.
  const characters = new CharacterRepository(store);
  mira = (await characters.create({ name: "Mira", description: "Kızıl saçlı gezgin", stylePack: "ink" })).id;
  await characters.saveIdentityCard(mira, { id: "card-mira", characterId: mira, views: { front: front.id }, expressions: [], poses: [], status: "draft", createdAt: "2026-12-04T10:00:00.000Z", updatedAt: "2026-12-04T10:00:00.000Z" });
  const bankKey = "library/vector/character/0123456789abcdef0123456789abcdef.svg";
  await store.put(bankKey, new TextEncoder().encode("<svg/>"), "image/svg+xml");
  await store.put(`${bankKey}.json`, new TextEncoder().encode(JSON.stringify({ check: { kind: "character", name: "Kâtip", recognizable: 8, passed: true }, identity: { name: "Kâtip", description: "Banka karakteri", pack: "flat-explainer", artStyle: "flat", lineStyle: "outline", episodes: [], role: "presenter", bank: true } })), "application/json");
  bank = (await characters.list()).find((character) => character.name === "Kâtip")!.id;
  // Fotoğraf A ile Mira iki projeye bağlanır.
  await updateLinks(store, { targets: [{ type: "item", id: photoA.id }, { type: "character", id: mira }], add: [other] });
  // A'daki çıktı Mira'yı anar.
  await updateGalleryItem(store, { ...photoA, characterIds: [mira] });

  // Videolar: işe bağlı bitmiş, işsiz eski bitmiş (seri), bitmemiş, otomatik projedeki bitmiş.
  const videoPath = join(root, "render.mp4");
  writeFileSync(videoPath, new Uint8Array(1000));
  const finished = (id: string, over: Partial<EpisodeState> = {}, input: Partial<EpisodeInput> = {}) => server.repo().save({
    id, createdAt: "2026-12-05T10:00:00.000Z", input: { ...INPUT, ...input }, done: { render: "t" }, agentCostUsd: 0,
    render: { at: over.render?.at ?? "2026-12-06T10:00:00.000Z", path: videoPath }, story: { title: `${id} başlık` }, ...over,
  } as EpisodeState);
  await finished("ep-gokyuzu", { story: { title: "Gökyüzü neden mor değil?" } as EpisodeState["story"], shots: [{ id: "sh1" }] as EpisodeState["shots"], stills: { sh1: { key: "assets/still.png", mimeType: "image/png" } } as unknown as EpisodeState["stills"] }, { presenter: "kayip-sunucu", stylePack: "flat-explainer" });
  await projects.createWork(sky, "video", { episodeId: "ep-gokyuzu", preset: "youtube", characterIds: [] });
  await finished("ep-eski", { render: { at: "2026-11-20T10:00:00.000Z" } as EpisodeState["render"] }, { series: "Bilim", bankCast: ["0123456789abcdef0123456789abcdef"] });
  await server.repo().save({ id: "ep-yarim", createdAt: "2026-12-05T10:00:00.000Z", input: INPUT, done: {}, agentCostUsd: 0 } as EpisodeState);
  await finished("ep-oto");
  await projects.createWork(auto.id, "video", { episodeId: "ep-oto", preset: "youtube", characterIds: [], projectCreatedForEpisode: true });
  vi.useRealTimers();
  resetJobsHubCache();
});

describe("Kütüphane birleşik listesi (§7.3)", () => {
  it("galeri, bitmiş videolar ve karakterler tek sırada; görünüm resimleri ve bitmemiş video yok", async () => {
    const page = await all();
    expect(page.entries.map((entry) => entry.title)).toEqual([
      "Gökyüzü neden mor değil?", "ep-oto başlık", "Mira", "Portre fotoğrafı", "adsız tarifi", "Altın", "Yüklenen", "Mavi kupa", "Kırmızı demlik", "ep-eski başlık", "Kâtip",
    ]);
    expect(page.entries.some((entry) => entry.title === "Mira önden")).toBe(false);
    expect(page.entries.some((entry) => entry.id === "ep-yarim")).toBe(false);
    expect(page.next).toBeNull();
    const byTitle = new Map(page.entries.map((entry) => [entry.title, entry]));
    expect(byTitle.get("Gökyüzü neden mor değil?")).toMatchObject({ type: "video", kind: "video", projects: [sky], link: { type: "work" }, image: "/api/assets/assets/still.png", href: "/videos/ep-gokyuzu", remove: { projectId: sky }, download: { name: "Gökyüzü neden mor değil?.mp4" } });
    // Eski otomatik projedeki video projesizdir; iş kaydı olmayan eski video bağlanamaz.
    expect(byTitle.get("ep-oto başlık")!.projects).toEqual([]);
    expect(byTitle.get("ep-eski başlık")).toMatchObject({ projects: [], remove: { id: "ep-eski" } });
    expect(byTitle.get("ep-eski başlık")!.link).toBeUndefined();
    expect(byTitle.get("Mira")).toMatchObject({ type: "character", projects: [other], image: `/api/assets/${front.key}`, usable: true, link: { type: "character", id: mira } });
    expect(byTitle.get("Kâtip")).toMatchObject({ contain: true, video: "0123456789abcdef0123456789abcdef", usable: true });
    expect(byTitle.get("Kırmızı demlik")).toMatchObject({ projects: expect.arrayContaining([sky, other]), usable: true, download: { href: `/api/assets/${photoA.key}`, name: "Kırmızı demlik.png" } });
    expect(byTitle.get("Altın")).toMatchObject({ contain: true, usable: false, image: `/api/assets/${atlas.key}` });
    expect(byTitle.get("adsız tarifi")).toMatchObject({ kind: "model3d", usable: false });
    expect(byTitle.get("adsız tarifi")).toMatchObject({ image: expect.stringMatching(/^\/api\/gallery\/thumb\?key=gallery%2Fblobs%2F/), contain: true });
    expect(page.options.projects).toEqual([{ id: sky, name: "Gökyüzü" }, { id: other, name: "Portre" }]);
    expect(page.options.series).toEqual(["Bilim"]);
    expect(page.options.styles).toEqual(expect.arrayContaining(["ink", "flat-explainer", "auto"]));
    expect(page.options.characters.map((character) => character.name)).toEqual(["Kâtip", "Mira"]);
  });

  it("türler, görünüm resimleri, yüklenenler ve projeler süzülür", async () => {
    expect(await titles({ kind: "video" })).toEqual(["Gökyüzü neden mor değil?", "ep-oto başlık", "ep-eski başlık"]);
    expect(await titles({ kind: "character" })).toEqual(["Mira", "Kâtip"]);
    expect(await titles({ kind: "character", views: true })).toContain("Mira önden");
    expect(await titles({ views: true })).toContain("Mira önden");
    expect(await titles({ kind: "game-asset" })).toEqual(["Altın"]);
    expect(await titles({ kind: "photo", sort: "old" })).toEqual(["Kırmızı demlik", "Mavi kupa", "Yüklenen", "Portre fotoğrafı"]);
    expect(await titles({ uploads: true })).toEqual(["Yüklenen"]);
    expect(await titles({ project: other })).toEqual(["Mira", "Mavi kupa", "Kırmızı demlik"]);
    expect(await titles({ project: "none", kind: "video" })).toEqual(["ep-oto başlık", "ep-eski başlık"]);
    expect(await titles({ project: "none", kind: "photo" })).toEqual(["Yüklenen"]);
  });

  it("arama başlık, tarif, karakter ve proje adında; stil, karakter, seri ve tarih süzgeçleri", async () => {
    expect(await titles({ q: "PORTRE", kind: "photo" })).toEqual(["Portre fotoğrafı", "Mavi kupa", "Kırmızı demlik"]);
    expect(await titles({ q: "mira", kind: "photo" })).toEqual(["Kırmızı demlik"]);
    expect(await titles({ q: "kayip", kind: "photo" })).toEqual(["Portre fotoğrafı"]);
    expect(await titles({ q: "kızıl" })).toEqual(["Mira"]);
    expect(await titles({ q: "bilim" })).toEqual(["ep-eski başlık"]);
    expect(await titles({ style: "ink" })).toEqual(["Mira", "Kırmızı demlik"]);
    expect(await titles({ style: "flat-explainer", kind: "video" })).toEqual(["Gökyüzü neden mor değil?"]);
    expect(await titles({ character: mira, kind: "photo" })).toEqual(["Kırmızı demlik"]);
    expect(await titles({ character: mira, kind: "character" })).toEqual(["Mira"]);
    expect(await titles({ character: bank, kind: "video" })).toEqual(["ep-eski başlık"]);
    expect(await titles({ character: "kayip-sunucu", kind: "video" })).toEqual(["Gökyüzü neden mor değil?"]);
    // Tarama kısa bellekteyken bölüm durumu silinir ya da bozulursa o video karakter süzgecine girmez.
    const store = server.store();
    const state = await store.get("episodes/ep-oto/state.json");
    await all({ kind: "video" });
    await store.put("episodes/ep-oto/state.json", new TextEncoder().encode("{"), "application/json");
    expect(await titles({ character: "kayip-sunucu", kind: "video" })).toEqual(["Gökyüzü neden mor değil?"]);
    await store.delete("episodes/ep-oto/state.json");
    expect(await titles({ character: "kayip-sunucu", kind: "video" })).toEqual(["Gökyüzü neden mor değil?"]);
    await store.put("episodes/ep-oto/state.json", state!, "application/json");
    expect(await titles({ series: "bilim" })).toEqual(["ep-eski başlık"]);
    expect(await titles({ series: "-" })).toEqual(["Gökyüzü neden mor değil?", "ep-oto başlık"]);
    expect(await titles({ from: "2026-12-02", to: "2026-12-02" })).toEqual(["Mavi kupa"]);
    expect(await titles({ to: "2026-11-30", kind: "video" })).toEqual(["ep-eski başlık"]);
  });

  it("ada göre sırada ve imleçle sayfa sayfa; okunamayan kayıt listeden düşer", async () => {
    expect(await titles({ kind: "photo", sort: "name" })).toEqual(["Kırmızı demlik", "Mavi kupa", "Portre fotoğrafı", "Yüklenen"]);
    const store = server.store();
    const many: GalleryItem[] = [];
    for (let i = 0; i < 26; i++) many.push(await addGalleryItem(store, PNG, { media: "image", mimeType: "image/png", title: `Seri ${String(i).padStart(2, "0")}`, characterIds: [], tags: [], source: { kind: "photo", projectId: sky, workId: "w-many", stage: "generate" } }));
    const first = await all({ kind: "photo", q: "seri", sort: "name" });
    expect(first.entries).toHaveLength(24);
    expect(first.total).toBe(26);
    const second = await all({ kind: "photo", q: "seri", sort: "name", cursor: first.next! });
    expect(second.entries.map((entry) => entry.title)).toEqual(["Seri 24", "Seri 25"]);
    const key = `gallery/items/${many[0]!.id}.json`;
    const saved = await store.get(key);
    await store.put(key, new TextEncoder().encode("{"), "application/json");
    expect((await all({ kind: "photo", q: "seri", sort: "name" })).entries[0]!.title).toBe("Seri 01");
    await store.put(key, saved!, "application/json");
  });

  it("başlıksız video konusuyla, resimsiz ve stilsiz karakter resimsiz kartla görünür", async () => {
    const characters = new CharacterRepository(server.store());
    const empty = await characters.create({ name: "Boş", description: "", referenceItemIds: [] });
    await server.repo().save({ id: "ep-basliksiz", createdAt: "2026-12-07T10:00:00.000Z", input: { ...INPUT, topic: "Yalnız konu", series: "Arkeoloji" }, done: { render: "t" }, agentCostUsd: 0, render: { at: "2026-12-07T10:00:00.000Z", path: join(root, "render.mp4") } } as EpisodeState);
    resetJobsHubCache();
    const page = await all({ q: "konu" });
    expect(page.entries.find((entry) => entry.id === "ep-basliksiz")).toMatchObject({ title: "Yalnız konu" });
    expect(page.options.series).toEqual(["Arkeoloji", "Bilim"]);
    const card = (await all({ kind: "character" })).entries.find((entry) => entry.id === empty.id)!;
    expect(card.image).toBeUndefined();
    expect(card.usable).toBe(false);
    await characters.delete(empty.id);
    await server.store().delete("episodes/ep-basliksiz/state.json");
    resetJobsHubCache();
  });

  it("GET /api/gallery?view=library aynı listeyi verir; eski sorgu biçimi değişmez", async () => {
    const response = await galleryRoute.GET(new Request("http://localhost/api/gallery?view=library&kind=photo&sort=old&project=" + other));
    expect(((await response.json()) as { entries: { title: string }[] }).entries.map((entry) => entry.title)).toEqual(["Kırmızı demlik", "Mavi kupa"]);
    const legacy = await galleryRoute.GET(new Request("http://localhost/api/gallery?kind=photo&limit=1"));
    expect(await legacy.json()).toMatchObject({ limit: 1, nextOffset: 1 });
  });
});

describe("GET /api/gallery/zip", () => {
  const zip = (query: string) => zipRoute.GET(new Request(`http://localhost/api/gallery/zip?${query}`, { headers: { "accept-language": "tr" } }));

  it("seçilenleri tek ZIP'te verir: çıktı, karakter klasörü ve video; önce denetlenebilir", async () => {
    const ids = [photoA.id, `character~${mira}`, "video~ep-gokyuzu"].join(",");
    const check = await zip(`ids=${encodeURIComponent(ids)}&check=1`);
    expect(await check.json()).toEqual({ ok: true, files: 3, bytes: PNG.byteLength * 2 + 1000 });
    const response = await zip(`ids=${encodeURIComponent(ids)}`);
    expect(response.headers.get("content-type")).toBe("application/zip");
    expect(response.headers.get("content-disposition")).toMatch(/^attachment; filename="kutuphane-\d{4}-\d{2}-\d{2}\.zip"$/);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const text = new TextDecoder().decode(bytes);
    expect(text.startsWith("PK")).toBe(true);
    expect(text).toContain("Kırmızı demlik.png");
    expect(text).toContain("Mira/Mira önden.png");
    expect(text).toContain("Gökyüzü neden mor değil.mp4");
    // Kartı olmayan karakterin örnek fotoğrafları, adı olmayan çıktının tarifi ad olur.
    const characters = new CharacterRepository(server.store());
    const plain = await characters.create({ name: "Sade", description: "", referenceItemIds: [photoB.id] });
    const second = await zip(`ids=${encodeURIComponent(`character~${plain.id},${upload.id}`)}&check=1`);
    expect(await second.json()).toMatchObject({ files: 2 });
  });

  it("boş, çok, olmayan ve 2 GB'ı aşan seçim düz cümleyle reddedilir", async () => {
    expect([await zip(""), await zip("ids=,")].map((response) => response.status)).toEqual([400, 400]);
    expect(await (await zip("ids=")).text()).toBe("İndirilecek bir şey seçilmedi");
    const tooMany = await zip(`ids=${Array.from({ length: 201 }, (_, i) => `x${i}`).join(",")}`);
    expect(tooMany.status).toBe(400);
    for (const id of ["yok-yok", "video~yok", "character~yok", "garip~x", "video~../x"]) {
      const missing = await zip(`ids=${encodeURIComponent(id)}`);
      expect(missing.status).toBe(404);
      expect(await missing.text()).toBe(`Seçilenlerden biri artık yok: ${id}`);
    }
    const store = server.store();
    const big = await addGalleryItem(store, PNG, { media: "image", mimeType: "image/png", title: "Büyük", characterIds: [], tags: [], source: { kind: "photo", projectId: sky, workId: "w-big", stage: "generate" } });
    await updateGalleryItem(store, { ...big, bytes: 3 * 1024 ** 3 });
    const large = await zip(`ids=${big.id}&check=1`);
    expect(large.status).toBe(413);
    expect(await large.text()).toBe("İndirme çok büyük: en çok 2 GB. Daha az şey seç");
    await store.delete(`gallery/items/${big.id}.json`);
  });

  it("adsız dosyalar yedek ad alır; okunamayan karakter, dosyası silinmiş video ve kaybolan resim düz hatadır", async () => {
    const store = server.store();
    const bare = await addGalleryItem(store, PNG, { media: "image", mimeType: "image/png", characterIds: [], tags: [], source: { kind: "photo", projectId: sky, workId: "w-bare", stage: "generate" } });
    const characters = new CharacterRepository(store);
    const slotted = await characters.create({ name: "Yuva", description: "", referenceItemIds: [] });
    await characters.saveIdentityCard(slotted.id, { id: "card-yuva", characterId: slotted.id, views: { front: bare.id }, expressions: [], poses: [], status: "draft", createdAt: "2026-12-04T10:00:00.000Z", updatedAt: "2026-12-04T10:00:00.000Z" });
    const loose = await characters.create({ name: "Örnekli", description: "", referenceItemIds: [bare.id] });
    await server.repo().save({ id: "ep-adsiz", createdAt: "2026-12-05T10:00:00.000Z", input: { ...INPUT, topic: "Sadece konu" }, done: { render: "t" }, agentCostUsd: 0, render: { at: "2026-12-06T10:00:00.000Z", path: join(root, "render.mp4") } } as EpisodeState);
    const response = await zip(`ids=${encodeURIComponent([bare.id, `character~${slotted.id}`, `character~${loose.id}`, "video~ep-adsiz"].join(","))}`);
    const text = new TextDecoder().decode(new Uint8Array(await response.arrayBuffer()));
    expect(text).toContain(`${bare.id}.png`);
    expect(text).toContain("Yuva/front.png");
    expect(text).toContain(`Örnekli/${bare.id}.png`);
    expect(text).toContain("Sadece konu.mp4");
    expect((await zip("ids=character~BÜYÜK")).status).toBe(404);
    expect((await zip("ids=character~Buyuk")).status).toBe(404);
    // Yalnız çizgi çizimi olan banka karakteri çizimiyle iner; bağlı çizimi olan stüdyo karakteri resimlerinin yanında onu da alır.
    expect(await (await zip(`ids=character~${bank}&check=1`)).json()).toEqual({ ok: true, files: 1, bytes: 6 });
    expect(new TextDecoder().decode(new Uint8Array(await (await zip(`ids=character~${bank}`)).arrayBuffer()))).toContain("Kâtip/Kâtip.svg");
    await characters.linkVector(slotted.id, "library/vector/character/0123456789abcdef0123456789abcdef.svg");
    expect(await (await zip(`ids=character~${slotted.id}&check=1`)).json()).toMatchObject({ files: 2 });
    // Hiç dosyası çıkmayan karakter (çizim dosyası kayıp, resim yok) düz cümleyle durur; denetim de söyler.
    const empty = await characters.create({ name: "Dosyasız", description: "", referenceItemIds: [] });
    await characters.linkVector(empty.id, "library/vector/character/ffffffffffffffffffffffffffffffff.svg");
    for (const query of [`ids=character~${empty.id}`, `ids=${bare.id},character~${empty.id}&check=1`]) {
      const refused = await zip(query);
      expect(refused.status).toBe(404);
      expect(await refused.text()).toBe("Dosyasız için indirilecek dosya yok");
    }
    await server.repo().save({ id: "ep-dosyasiz", createdAt: "2026-12-05T10:00:00.000Z", input: INPUT, done: { render: "t" }, agentCostUsd: 0, render: { at: "2026-12-06T10:00:00.000Z", path: join(root, "yok.mp4") } } as EpisodeState);
    expect((await zip("ids=video~ep-dosyasiz")).status).toBe(404);
    // Denetimden sonra resim kaybolursa akış hatayla kesilir (yarım ZIP düzgün dosya gibi görünmez).
    const gone = await addGalleryItem(store, new Uint8Array([9, 9]), { media: "image", mimeType: "image/png", title: "Giden", characterIds: [], tags: [], source: { kind: "photo", projectId: sky, workId: "w-gone", stage: "generate" } });
    const streaming = await zip(`ids=${gone.id}`);
    await store.delete(gone.key);
    await expect(streaming.arrayBuffer()).rejects.toThrow();
  });

  it("bir karakter 1000'den çok dosya getirirse reddedilir", async () => {
    const store = server.store();
    const characters = new CharacterRepository(store);
    const crowd = await characters.create({ name: "Kalabalık", description: "", referenceItemIds: [] });
    const slots = Array.from({ length: 1001 }, (_, i) => ({ slotId: `custom-${i}`, group: "custom" as const, label: `${i}`, itemId: photoB.id }));
    mkdirSync(join(root, "tmp"), { recursive: true });
    await characters.saveIdentityCard(crowd.id, { id: "card-crowd", characterId: crowd.id, views: {}, expressions: [], poses: [], slots, status: "draft", createdAt: "2026-12-04T10:00:00.000Z", updatedAt: "2026-12-04T10:00:00.000Z" });
    const response = await zip(`ids=${encodeURIComponent(`character~${crowd.id}`)}`);
    expect(response.status).toBe(400);
  });
});

it("keeps non-video jobs out of the finished videos", async () => {
  await new ProjectRepo(server.store()).createWork(sky, "photo", { prompt: "Bekleyen" });
  resetJobsHubCache();
  expect((await all({ kind: "video" })).entries.every((entry) => entry.kind === "video")).toBe(true);
  resetJobsHubCache();
});
