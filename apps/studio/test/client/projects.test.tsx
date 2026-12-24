// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProjectDeleteImpact, ProjectSummary } from "@ys/pipeline/light";
import { en, json, renderIn, tr } from "./fixtures.tsx";
import type { FeedItem } from "../../src/lib/studio-feed-types.ts";

const router = { refresh: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { Collage, countsLine, pendingRow, ProjectsView, statusLine } from "../../src/app/projects/projects-view.tsx";
import { ProjectActions, ProjectDeleteDialog } from "../../src/app/projects/project-actions.tsx";
import { PhotoRetryButton } from "../../src/app/projects/[id]/photo-retry-button.tsx";
import { ProjectDefaults } from "../../src/app/projects/[id]/project-defaults.tsx";
import { OldVideos } from "../../src/app/projects/project-migration.tsx";
import { LocaleProvider } from "../../src/app/locale-provider.tsx";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  router.refresh.mockReset();
  router.push.mockReset();
});

const emptyByKind = (): ProjectSummary["byKind"] => ({
  video: { works: 0, outputs: 0, running: 0, waiting: 0, error: 0, done: 0 },
  photo: { works: 0, outputs: 0, running: 0, waiting: 0, error: 0, done: 0 },
  character: { works: 0, outputs: 0, running: 0, waiting: 0, error: 0, done: 0 },
  "game-asset": { works: 0, outputs: 0, running: 0, waiting: 0, error: 0, done: 0 },
  model3d: { works: 0, outputs: 0, running: 0, waiting: 0, error: 0, done: 0 },
});

const makeSummary = (over: Partial<ProjectSummary> & { id: string; name: string }): ProjectSummary => ({
  project: { id: over.id, name: over.name, createdAt: "2026-12-03T10:00:00.000Z", ...(over.id === "projesiz" ? { kind: "inbox" as const } : {}) },
  images: over.images ?? [],
  ...(over.cover ? { cover: over.cover } : {}),
  autoVideo: false,
  totalWorks: over.totalWorks ?? 0,
  totalOutputs: over.totalOutputs ?? 0,
  running: over.running ?? 0,
  waiting: over.waiting ?? 0,
  error: over.error ?? 0,
  done: over.done ?? 0,
  byKind: over.byKind ?? emptyByKind(),
  lastActivityAt: over.lastActivityAt ?? "2026-12-03T10:00:00.000Z",
  cost: { mediaMicros: 0, agentMicros: 0, totalMicros: 0 },
});

const feed = (over: Partial<FeedItem> & { id: string }): FeedItem => ({
  kind: "video", card: "waiting", title: "Evliya'nın rüyası", projectIds: ["p1"], createdAt: "2026-12-03T10:00:00.000Z", at: "2026-12-03T10:00:00.000Z",
  outputs: [], href: "/jobs?job=" + over.id, ...over,
});

const impact: ProjectDeleteImpact = {
  project: { id: "p1", name: "Osmanlı", createdAt: "2026-12-01T00:00:00.000Z" },
  worksCount: 4, galleryItemsCount: 7, videoWorksCount: 1, episodeIds: ["e1"], hasRunningWork: false,
  keep: { moved: 12 }, withWorks: { deleted: 9, shared: 3 },
};

const view = (over: Partial<Parameters<typeof ProjectsView>[0]> = {}) => ({ projects: [], inbox: null, pending: [], morePending: 0, oldVideos: 0, ...over });
const link = (name: string | RegExp) => screen.getByRole("link", { name });
const button = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;

describe("Projeler ekranının saf yardımcıları", () => {
  it("türlere göre çıktı sayısı, yoksa tek cümle; İngilizcede tekil ve çoğul", () => {
    const byKind = emptyByKind();
    byKind.video.outputs = 1;
    byKind.photo.outputs = 2;
    byKind["game-asset"].outputs = 3;
    const summary = makeSummary({ id: "p", name: "P", byKind });
    expect(countsLine(summary, tr)).toBe("1 video, 2 fotoğraf, 3 oyun öğesi");
    expect(countsLine(summary, en)).toBe("1 video, 2 photos, 3 game items");
    expect(countsLine(makeSummary({ id: "p", name: "P" }), tr)).toBe("Henüz bitmiş üretim yok");
  });

  it("durum satırı: hata, sonra onay, sonra süren iş; yoksa satır yok", () => {
    const byKind = emptyByKind();
    byKind.photo.error = 3;
    expect(statusLine(makeSummary({ id: "p", name: "P", error: 3, waiting: 1, byKind }), tr)).toEqual({ tone: "red", text: "3 fotoğraf denemesi hata verdi" });
    expect(statusLine(makeSummary({ id: "p", name: "P", error: 1, byKind }), en)!.text).toBe("1 photo attempt failed");
    byKind.video.error = 1;
    expect(statusLine(makeSummary({ id: "p", name: "P", error: 4, byKind }), tr)!.text).toBe("4 deneme hata verdi");
    expect(statusLine(makeSummary({ id: "p", name: "P", waiting: 2, running: 1 }), en)).toEqual({ tone: "accent", text: "2 jobs need you" });
    expect(statusLine(makeSummary({ id: "p", name: "P", running: 1 }), tr)).toEqual({ tone: "blue", text: "1 iş sürüyor" });
    expect(statusLine(makeSummary({ id: "p", name: "P" }), tr)).toBeUndefined();
  });

  it("bekleyen satırı onaya göre düğme ve adres alır; hata satırı İşler'e gider", () => {
    const row = (item: Partial<FeedItem>) => pendingRow(feed({ id: "w", ...item }), tr);
    expect(row({ episodeId: "e1", gate: "script" })).toEqual({ tone: "accent", title: "Senaryo onayını bekliyor", sub: "Evliya'nın rüyası, video", label: "Oku", href: "/videos/e1/script" });
    expect(row({ episodeId: "e1", gate: "concept" })).toMatchObject({ title: "Kadro onayını bekliyor", label: "Bak", href: "/videos/e1/cast" });
    expect(row({ episodeId: "e1", gate: "preview" })).toMatchObject({ title: "Önizleme onayını bekliyor", href: "/videos/e1/preview" });
    expect(row({ episodeId: "e1", gate: "analysis" })).toMatchObject({ title: "Sonuçlara bakmanı bekliyor", href: "/videos/e1/analysis" });
    expect(row({ kind: "photo", gate: "cost", href: "/onay" })).toMatchObject({ title: "Tutar onayını bekliyor", href: "/onay", sub: "Evliya'nın rüyası, fotoğraf" });
    expect(row({ kind: "character", gate: "views" })).toMatchObject({ title: "Görünümleri seçmeni bekliyor", href: "/jobs?job=w" });
    expect(row({ kind: "model3d", gate: "preview" })).toMatchObject({ title: "Önizleme onayını bekliyor" });
    expect(row({ kind: "game-asset", gate: "review" })).toMatchObject({ title: "Sonuçlara bakmanı bekliyor" });
    expect(row({ kind: "character", card: "error", error: "Kontrol servisi cevap vermedi" })).toEqual({ tone: "red", title: "Karakter görünümü yarıda kaldı", sub: "Kontrol servisi cevap vermedi", label: "Düzelt", href: "/jobs?job=w" });
    expect(row({ kind: "photo", card: "error" })).toMatchObject({ title: "Fotoğraf yarıda kaldı", sub: "Evliya'nın rüyası" });
    // Duran iş: "… durdu", alt satırda iş, düğme "Düzelt" iş sayfasına.
    expect(row({ kind: "character", card: "stopped" })).toEqual({ tone: "red", title: "Karakter görünümü durdu", sub: "Evliya'nın rüyası, karakter", label: "Düzelt", href: "/jobs?job=w" });
    expect(row({ kind: "video", card: "stopped", error: "Bağlantı koptu" })).toMatchObject({ title: "Video durdu", sub: "Bağlantı koptu" });
  });

  it("kolaj: kapak tek başına, iki ve üç resim, resimsiz boş zemin", () => {
    const images = [{ key: "gallery/blobs/a.png", id: "a" }, { key: "gallery/blobs/b.png", id: "b" }, { key: "assets/t.jpg", episodeId: "e" }, { key: "gallery/blobs/d.png", id: "d" }];
    const imgs = () => [...document.querySelectorAll("img")].map((img) => img.getAttribute("src"));
    const { rerender } = render(<Collage images={images} height={210} />);
    expect(imgs()).toEqual(["/api/assets/gallery/blobs/a.png", "/api/assets/gallery/blobs/b.png", "/api/assets/assets/t.jpg"]);
    expect(document.querySelector(".row-span-2")).toBeTruthy();
    rerender(<Collage images={images} cover={{ key: "gallery/blobs/k.png", id: "k" }} height={210} />);
    expect(imgs()).toEqual(["/api/assets/gallery/blobs/k.png"]);
    rerender(<Collage images={images.slice(0, 2)} height={210} />);
    expect(imgs()).toHaveLength(2);
    expect(document.querySelector(".row-span-2")).toBeNull();
    expect((document.querySelector(".grid") as HTMLElement).style.height).toBe("210px");
    // 3D modelin kapaktaki resmi çizilmiş PNG'sidir ve kırpılmaz.
    rerender(<Collage images={[{ key: "gallery/blobs/m.glb", id: "m" }]} height={210} />);
    const model = document.querySelector("img")!;
    expect(model.getAttribute("src")).toBe("/api/gallery/thumb?key=gallery%2Fblobs%2Fm.glb");
    expect(model.className).toContain("object-contain");
    rerender(<Collage images={[]} height={340} />);
    expect(imgs()).toEqual([]);
    expect(document.querySelector("svg")).toBeTruthy();
    // Kaldığın yer kartında kolaj en az verilen yükseklikte, kalan yeri doldurur.
    rerender(<Collage images={[]} height={340} fill />);
    expect((document.querySelector(".flex-1") as HTMLElement).style.minHeight).toBe("340px");
    rerender(<Collage images={images} height={340} fill />);
    const grid = document.querySelector(".grid") as HTMLElement;
    expect(grid.className).toContain("absolute inset-0");
    const box = grid.parentElement!;
    expect(box.style.minHeight).toBe("340px");
    expect(box.style.height).toBe("");
    expect(box.className).toContain("flex-1");
    expect(imgs()).toHaveLength(3);
  });
});

describe("ProjectsView", () => {
  it("hiç proje yokken tek öneri görünür; projesiz kart da kaldığın yer de çizilmez", () => {
    renderIn(<ProjectsView {...view()} />);
    expect(screen.getByText(/Henüz proje yok/)).toBeTruthy();
    expect(screen.queryByText("Kaldığın yer")).toBeNull();
    expect(screen.queryByText("Projesiz üretimler")).toBeNull();
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Yeni proje"]);
  });

  it("proje yokken projesizde üretim ya da eski video varsa yalnız o kart görünür", () => {
    const inbox = makeSummary({ id: "projesiz", name: "Projesiz", totalWorks: 2, totalOutputs: 14 });
    const { unmount } = renderIn(<ProjectsView {...view({ inbox })} />);
    expect(screen.getByText("Projesiz üretimler")).toBeTruthy();
    expect(screen.getByText("14 üretim")).toBeTruthy();
    expect(link("projelere yerleştir").getAttribute("href")).toBe("/library?project=none&select=1");
    expect(link("Kütüphanede gör").getAttribute("href")).toBe("/library?project=none");
    unmount();
    renderIn(<ProjectsView {...view({ oldVideos: 3 })} />);
    expect(screen.getByText("Eski 3 videon burada görünmüyor.")).toBeTruthy();
    expect(screen.getByText("İstediğini sonradan projeye bağlarsın.")).toBeTruthy();
  });

  it("kaldığın yer en üstte: kolaj, bekleyenler, düğmeler; öteki projeler altta, projesiz kart en sonda", () => {
    const byKind = emptyByKind();
    byKind.photo = { works: 3, outputs: 1, running: 0, waiting: 0, error: 3, done: 0 };
    const hero = makeSummary({ id: "p1", name: "Evliya Çelebi", waiting: 1, error: 3, images: [{ key: "gallery/blobs/a.png", id: "a" }] });
    const sky = makeSummary({ id: "p2", name: "Gökyüzü neden mavi?", error: 3, byKind });
    const pending = [feed({ id: "w1", episodeId: "e1", gate: "script" }), feed({ id: "w2", kind: "character", card: "error", error: "Kontrol servisi cevap vermedi" })];
    renderIn(<ProjectsView {...view({ projects: [hero, sky], inbox: makeSummary({ id: "projesiz", name: "Projesiz" }), pending, morePending: 2 })} />);

    const top = within(document.querySelector('[data-part="kaldigin-yer"]') as HTMLElement);
    expect(top.getByText("Kaldığın yer")).toBeTruthy();
    // Dar ekranda sütun, kırpılan uzun satır kadar genişlemez; yoksa düğmeler kartın dışında kalır.
    expect(top.getByText("Kaldığın yer").closest('[data-part="kaldigin-yer"] > div')!.className).toContain("min-w-0");
    expect(top.getByRole("link", { name: "Evliya Çelebi" }).getAttribute("href")).toBe("/projects/p1");
    expect(top.getByText("Senaryo onayını bekliyor")).toBeTruthy();
    expect(top.getByRole("link", { name: "Oku" }).getAttribute("href")).toBe("/videos/e1/script");
    expect(top.getByText("Karakter görünümü yarıda kaldı")).toBeTruthy();
    expect(top.getByRole("link", { name: "Düzelt" }).getAttribute("href")).toBe("/jobs?job=w2");
    expect(top.getByText("2 bekleyen daha var, projede görürsün.")).toBeTruthy();
    expect(top.getByRole("link", { name: "Stüdyoda aç" }).getAttribute("href")).toBe("/?project=p1");
    expect(top.getByRole("link", { name: "Projeye bak" }).getAttribute("href")).toBe("/projects/p1");

    const cards = within(document.querySelector('[data-part="proje-kartlari"]') as HTMLElement);
    const titles = cards.getAllByRole("heading").map((h) => h.textContent);
    expect(titles).toEqual(["Gökyüzü neden mavi?", "Projesiz üretimler"]);
    expect(cards.getByText("1 fotoğraf")).toBeTruthy();
    expect(cards.getByText("3 fotoğraf denemesi hata verdi")).toBeTruthy();
    expect(cards.getByRole("link", { name: "Stüdyoda aç" }).getAttribute("href")).toBe("/?project=p2");
    expect(cards.getByText("İstediğini sonradan projeye bağlarsın.")).toBeTruthy();
    // Projesiz kartın menüsünde yalnız "Kütüphanede aç" var: adı değişmez, silinmez.
    fireEvent.click(cards.getByRole("button", { name: "Projesiz üretimler için diğer işlemler" }));
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Kütüphanede aç"]);
    expect(screen.getByRole("menuitem").getAttribute("href")).toBe("/library?project=none");
  });

  it("bekleyen yoksa sayılar ve tek cümle görünür", () => {
    const byKind = emptyByKind();
    byKind.video.outputs = 2;
    renderIn(<ProjectsView {...view({ projects: [makeSummary({ id: "p1", name: "Portre", byKind })] })} />, "en");
    expect(screen.getByText("Where you left off")).toBeTruthy();
    expect(screen.getByText("2 videos")).toBeTruthy();
    expect(screen.getByText("Nothing is waiting for you.")).toBeTruthy();
    expect(screen.queryByText(/more (is|are) waiting/)).toBeNull();
  });

  it("arama ada göre süzer; ararken kaldığın yer ve projesiz kart gizlenir", () => {
    const projects = [makeSummary({ id: "p1", name: "Evliya Çelebi" }), makeSummary({ id: "p2", name: "Portre" }), makeSummary({ id: "p3", name: "İstanbul" })];
    renderIn(<ProjectsView {...view({ projects })} />);
    const search = screen.getByRole("searchbox", { name: "Proje ara" });
    fireEvent.change(search, { target: { value: "evliya" } });
    expect(screen.queryByText("Kaldığın yer")).toBeNull();
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["Evliya Çelebi"]);
    fireEvent.change(search, { target: { value: "istanbul" } });
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["İstanbul"]);
    fireEvent.change(search, { target: { value: " yok " } });
    expect(screen.getByText("“yok” adında proje yok.").getAttribute("role")).toBe("status");
    expect(document.querySelector('[data-part="proje-kartlari"]')).toBeNull();
  });

  it("Yeni proje adı sorar, oluşturur ve projenin sayfasını açar; hatada cümleyi gösterir", async () => {
    const api = vi.fn(async (_url: string, _init?: RequestInit) => json({ project: { id: "p9", name: "Kampanya" } }, 201));
    vi.stubGlobal("fetch", api);
    renderIn(<ProjectsView {...view()} />);
    fireEvent.click(button("Yeni proje"));
    const dialog = within(screen.getByRole("dialog", { name: "Yeni proje" }));
    const name = dialog.getByLabelText("Proje adı");
    expect(document.activeElement).toBe(name);
    expect((dialog.getByRole("button", { name: "Oluştur" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(name, { target: { value: "Kampanya" } });
    await act(async () => fireEvent.click(dialog.getByRole("button", { name: "Oluştur" })));
    expect(api).toHaveBeenCalledWith("/api/projects", expect.objectContaining({ method: "POST", body: JSON.stringify({ name: "Kampanya" }) }));
    expect(router.push).toHaveBeenCalledWith("/projects/p9");
    cleanup();

    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "Proje adı gerekli." }, 400)));
    renderIn(<ProjectsView {...view()} />);
    fireEvent.click(button("Yeni proje"));
    fireEvent.change(screen.getByLabelText("Proje adı"), { target: { value: "x" } });
    await act(async () => fireEvent.submit(screen.getByLabelText("Proje adı").closest("form")!));
    expect(screen.getByRole("alert").textContent).toBe("Proje adı gerekli.");
    vi.stubGlobal("fetch", vi.fn(async () => { throw "offline"; }));
    await act(async () => fireEvent.submit(screen.getByLabelText("Proje adı").closest("form")!));
    expect(screen.getByRole("alert").textContent).toBe("Proje oluşturulamadı.");
    fireEvent.click(button("Vazgeç"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("⋯ menüsü: adını değiştir, kapak resmi ve sil; kaydedince bildirim ve yenileme", async () => {
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/gallery")) return json({ items: [
        { id: "11111111-1111-1111-1111-111111111111", media: "image", key: "gallery/blobs/a.png", title: "Avlu" },
        { id: "22222222-2222-2222-2222-222222222222", media: "video", key: "gallery/blobs/v.mp4" },
        { id: "33333333-3333-3333-3333-333333333333", media: "svg", key: "gallery/blobs/s.svg", title: " " },
        { id: "44444444-4444-4444-4444-444444444444", media: "model3d", key: "gallery/blobs/m.glb", title: "Tabure" },
      ] });
      if (url.endsWith("?impact=1")) return json({ impact });
      if (init?.method === "DELETE") return json({ ok: true });
      return json({ project: {} });
    });
    vi.stubGlobal("fetch", api);
    const hero = makeSummary({ id: "p1", name: "Osmanlı", cover: { key: "gallery/blobs/a.png", id: "11111111-1111-1111-1111-111111111111" } });
    renderIn(<ProjectsView {...view({ projects: [hero] })} />);
    const menu = () => fireEvent.click(button("Osmanlı için diğer işlemler"));
    expect(menu).toBeTruthy();

    menu();
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Adını değiştir", "Kapak resmini değiştir", "Sil"]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Adını değiştir" }));
    const save = () => button("Kaydet");
    expect(save().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Yeni ad"), { target: { value: "Osmanlı 2" } });
    await act(async () => fireEvent.click(save()));
    expect(api).toHaveBeenLastCalledWith("/api/projects/p1", expect.objectContaining({ method: "PATCH", body: JSON.stringify({ name: "Osmanlı 2" }) }));
    expect(screen.getByText("Adı değişti.")).toBeTruthy();
    expect(router.refresh).toHaveBeenCalledTimes(1);

    menu();
    await act(async () => fireEvent.click(screen.getByRole("menuitem", { name: "Kapak resmini değiştir" })));
    const cover = within(screen.getByRole("dialog", { name: "Kapak resmi" }));
    expect(cover.getByRole("button", { name: "Avlu kapak olsun" }).getAttribute("aria-pressed")).toBe("true");
    expect(cover.getByRole("button", { name: "Adsız resim kapak olsun" }).getAttribute("aria-pressed")).toBe("false");
    expect(cover.queryAllByRole("img")).toHaveLength(0);
    expect(cover.getByRole("button", { name: "Tabure kapak olsun" }).querySelector("img")!.getAttribute("src")).toBe("/api/gallery/thumb?key=gallery%2Fblobs%2Fm.glb");
    await act(async () => fireEvent.click(cover.getByRole("button", { name: "Adsız resim kapak olsun" })));
    expect(api).toHaveBeenLastCalledWith("/api/projects/p1", expect.objectContaining({ body: JSON.stringify({ cover: "33333333-3333-3333-3333-333333333333" }) }));
    expect(screen.getByText("Kapak değişti.")).toBeTruthy();

    menu();
    await act(async () => fireEvent.click(screen.getByRole("menuitem", { name: "Kapak resmini değiştir" })));
    await act(async () => fireEvent.click(button("Son resimleri kullan")));
    expect(api).toHaveBeenLastCalledWith("/api/projects/p1", expect.objectContaining({ body: JSON.stringify({ cover: null }) }));

    menu();
    await act(async () => fireEvent.click(screen.getByRole("menuitem", { name: "Sil" })));
    await act(async () => fireEvent.click(button(/Üretimleri projesize taşı/)));
    expect(api).toHaveBeenLastCalledWith("/api/projects/p1?mode=keep", expect.objectContaining({ method: "DELETE" }));
    expect(screen.getByText("“Osmanlı” silindi.")).toBeTruthy();
    expect(router.refresh).toHaveBeenCalledTimes(4);
  });

  it("ad ve kapak pencerelerinde hata; kapaksız projede kolaja dönme düğmesi yok; resimsiz projede tek cümle", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (url.startsWith("/api/gallery") ? json({ items: [] }) : json({ error: "Ad reddedildi" }, 400))));
    renderIn(<ProjectsView {...view({ projects: [makeSummary({ id: "p1", name: "Osmanlı" })] })} />);
    fireEvent.click(button("Osmanlı için diğer işlemler"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Adını değiştir" }));
    fireEvent.change(screen.getByLabelText("Yeni ad"), { target: { value: "Yeni" } });
    await act(async () => fireEvent.submit(screen.getByLabelText("Yeni ad").closest("form")!));
    expect(screen.getByRole("alert").textContent).toBe("Ad reddedildi");
    vi.stubGlobal("fetch", vi.fn(async () => { throw "offline"; }));
    await act(async () => fireEvent.submit(screen.getByLabelText("Yeni ad").closest("form")!));
    expect(screen.getByRole("alert").textContent).toBe("İşlem başarısız");
    fireEvent.click(button("Vazgeç"));

    vi.stubGlobal("fetch", vi.fn(async () => json({ items: [] })));
    fireEvent.click(button("Osmanlı için diğer işlemler"));
    await act(async () => fireEvent.click(screen.getByRole("menuitem", { name: "Kapak resmini değiştir" })));
    expect(screen.getByText("Bu projede henüz resim yok.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Son resimleri kullan" })).toBeNull();
    fireEvent.click(button("Vazgeç"));

    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "Galeri okunamadı" }, 500)));
    fireEvent.click(button("Osmanlı için diğer işlemler"));
    await act(async () => fireEvent.click(screen.getByRole("menuitem", { name: "Kapak resmini değiştir" })));
    expect(screen.getByRole("alert").textContent).toBe("Galeri okunamadı");
    fireEvent.click(button("Vazgeç"));

    vi.stubGlobal("fetch", vi.fn(async () => new Response("bozuk", { status: 500 })));
    fireEvent.click(button("Osmanlı için diğer işlemler"));
    await act(async () => fireEvent.click(screen.getByRole("menuitem", { name: "Kapak resmini değiştir" })));
    expect(screen.getByRole("alert").textContent).toBe("İşlem başarısız");
    fireEvent.click(button("Vazgeç"));

    vi.stubGlobal("fetch", vi.fn(async () => { throw "offline"; }));
    fireEvent.click(button("Osmanlı için diğer işlemler"));
    await act(async () => fireEvent.click(screen.getByRole("menuitem", { name: "Kapak resmini değiştir" })));
    expect(screen.getByRole("alert").textContent).toBe("İşlem başarısız");
    fireEvent.click(button("Kapat"));
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(button("Osmanlı için diğer işlemler"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Adını değiştir" }));
    fireEvent.click(button("Kapat"));
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(button("Yeni proje"));
    fireEvent.click(button("Kapat"));
    expect(screen.queryByRole("dialog")).toBeNull();

    let call = 0;
    vi.stubGlobal("fetch", vi.fn(async () => (call++ === 0 ? json({ items: [{ id: "a", media: "image", key: "gallery/blobs/a.png" }] }) : json({ error: "Kapak bu projedeki resimlerden biri olmalı." }, 400))));
    fireEvent.click(button("Osmanlı için diğer işlemler"));
    await act(async () => fireEvent.click(screen.getByRole("menuitem", { name: "Kapak resmini değiştir" })));
    await act(async () => fireEvent.click(button("Adsız resim kapak olsun")));
    expect(screen.getByRole("alert").textContent).toBe("Kapak bu projedeki resimlerden biri olmalı.");
    vi.stubGlobal("fetch", vi.fn(async () => { throw "offline"; }));
    await act(async () => fireEvent.click(button("Adsız resim kapak olsun")));
    expect(screen.getByRole("alert").textContent).toBe("İşlem başarısız");
  });

  it("açık pencere kapanınca yükleme yarıda kalırsa hata yazılmaz", async () => {
    let fail!: (reason: unknown) => void;
    vi.stubGlobal("fetch", vi.fn((_url: string, init?: RequestInit) => new Promise((_resolve, reject) => {
      fail = reject;
      init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
    })));
    renderIn(<ProjectsView {...view({ projects: [makeSummary({ id: "p1", name: "Osmanlı" })] })} />);
    fireEvent.click(button("Osmanlı için diğer işlemler"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Kapak resmini değiştir" }));
    expect(screen.getByText("Resimler alınıyor…")).toBeTruthy();
    await act(async () => fireEvent.click(button("Vazgeç")));
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(button("Osmanlı için diğer işlemler"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Sil" }));
    expect(screen.getByText("Sayılar hesaplanıyor…")).toBeTruthy();
    await act(async () => fireEvent.click(button("Vazgeç")));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(fail).toBeTypeOf("function");
  });

  it("istek sürerken pencereler kapanmaz; bildirim bir süre sonra kalkar", async () => {
    let finish!: (res: Response) => void;
    vi.stubGlobal("fetch", vi.fn((url: string) => (url.startsWith("/api/gallery") ? Promise.resolve(json({ items: [{ id: "a", media: "image", key: "gallery/blobs/a.png" }] })) : new Promise<Response>((resolve) => { finish = resolve; }))));
    renderIn(<ProjectsView {...view({ projects: [makeSummary({ id: "p1", name: "Osmanlı" })] })} />);
    const cancel = () => fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));

    fireEvent.click(button("Yeni proje"));
    fireEvent.change(screen.getByLabelText("Proje adı"), { target: { value: "Yeni" } });
    fireEvent.click(button("Oluştur"));
    cancel();
    expect(screen.getByRole("dialog")).toBeTruthy();
    await act(async () => finish(json({ project: { id: "p2" } }, 201)));
    expect(router.push).toHaveBeenCalledWith("/projects/p2");
    cleanup();

    renderIn(<ProjectsView {...view({ projects: [makeSummary({ id: "p1", name: "Osmanlı" })] })} />);
    fireEvent.click(button("Osmanlı için diğer işlemler"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Adını değiştir" }));
    fireEvent.change(screen.getByLabelText("Yeni ad"), { target: { value: "Osmanlı 2" } });
    fireEvent.click(button("Kaydet"));
    cancel();
    expect(screen.getByRole("dialog")).toBeTruthy();
    await act(async () => finish(json({ project: {} })));
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(button("Osmanlı için diğer işlemler"));
    await act(async () => fireEvent.click(screen.getByRole("menuitem", { name: "Kapak resmini değiştir" })));
    fireEvent.click(button("Adsız resim kapak olsun"));
    cancel();
    expect(screen.getByRole("dialog")).toBeTruthy();
    vi.useFakeTimers();
    await act(async () => finish(json({ project: {} })));
    expect(screen.getByText("Kapak değişti.")).toBeTruthy();
    act(() => vi.advanceTimersByTime(8100));
    expect(screen.queryByText("Kapak değişti.")).toBeNull();
  });

  it("süren iş varken ekranı 2,5 saniyede bir yeniler, yokken 15 saniyede", () => {
    vi.useFakeTimers();
    const { unmount } = renderIn(<ProjectsView {...view({ projects: [makeSummary({ id: "p1", name: "P", running: 1 })] })} />);
    act(() => vi.advanceTimersByTime(2600));
    expect(router.refresh).toHaveBeenCalledTimes(1);
    unmount();
    router.refresh.mockReset();
    renderIn(<ProjectsView {...view({ inbox: makeSummary({ id: "projesiz", name: "Projesiz", totalWorks: 1, running: 1 }) })} />);
    act(() => vi.advanceTimersByTime(2600));
    expect(router.refresh).toHaveBeenCalledTimes(1);
    cleanup();
    router.refresh.mockReset();
    renderIn(<ProjectsView {...view({ projects: [makeSummary({ id: "p1", name: "P" })] })} />);
    act(() => vi.advanceTimersByTime(2600));
    expect(router.refresh).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(15_000));
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });
});

describe("Proje silme penceresi", () => {
  const renderDialog = (over: Partial<Parameters<typeof ProjectDeleteDialog>[0]> = {}) => {
    const onClose = vi.fn();
    const onDeleted = vi.fn();
    renderIn(<ProjectDeleteDialog open projectId="p1" projectName="Osmanlı" initialImpact={impact} onClose={onClose} onDeleted={onDeleted} {...over} />);
    return { onClose, onDeleted };
  };
  const keep = () => button(/Üretimleri projesize taşı/);
  const withWorks = () => button(/Üretimleriyle birlikte sil/);

  it("her seferinde sorar: iki seçenek ve sayıları, hiçbiri seçili değil, odak Vazgeç'te", () => {
    const api = vi.fn();
    vi.stubGlobal("fetch", api);
    renderDialog();
    expect(screen.getByRole("dialog", { name: "“Osmanlı” projesi silinsin mi?" })).toBeTruthy();
    expect(document.activeElement).toBe(button("Vazgeç"));
    expect(keep().textContent).toContain("12 üretim silinmez, Projesiz üretimler'e geçer");
    expect(withWorks().textContent).toContain("9 üretim kalıcı olarak silinir");
    expect(withWorks().textContent).toContain("3 üretim başka projede ya da bir karakterde kullanıldığı için kalır");
    expect(keep().getAttribute("aria-pressed")).toBeNull();
    expect(api).not.toHaveBeenCalled();
  });

  it("Enter, Esc ve Vazgeç hiçbir şey silmez", () => {
    const api = vi.fn();
    vi.stubGlobal("fetch", api);
    const { onClose } = renderDialog();
    fireEvent.keyDown(document.activeElement!, { key: "Enter" });
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Enter" });
    fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
    fireEvent.click(button("Vazgeç"));
    fireEvent.click(button("Kapat"));
    expect(onClose).toHaveBeenCalledTimes(3);
    expect(api).not.toHaveBeenCalled();
  });

  it("iki kip ayrı istek gönderir; birlikte silme kırmızıdır", async () => {
    const api = vi.fn(async () => json({ ok: true }));
    vi.stubGlobal("fetch", api);
    const first = renderDialog();
    await act(async () => fireEvent.click(keep()));
    expect(api).toHaveBeenLastCalledWith("/api/projects/p1?mode=keep", expect.objectContaining({ method: "DELETE" }));
    expect(first.onDeleted).toHaveBeenCalledTimes(1);
    cleanup();
    const second = renderDialog();
    expect(withWorks().className).toContain("text-kit-red");
    await act(async () => fireEvent.click(withWorks()));
    expect(api).toHaveBeenLastCalledWith("/api/projects/p1?mode=with-works", expect.objectContaining({ method: "DELETE" }));
    expect(second.onDeleted).toHaveBeenCalledTimes(1);
  });

  it("üretimsiz projede de aynı pencere sıfırlarla çıkar; İngilizcede tekil cümleler", () => {
    renderDialog({ initialImpact: { ...impact, keep: { moved: 0 }, withWorks: { deleted: 0, shared: 0 } } });
    expect(keep().textContent).toContain("0 üretim silinmez");
    expect(withWorks().textContent).toContain("0 üretim kalıcı olarak silinir");
    expect(withWorks().textContent).toContain("0 üretim başka projede");
    cleanup();
    renderIn(<ProjectDeleteDialog open projectId="p1" projectName="Osmanlı" initialImpact={{ ...impact, keep: { moved: 1 }, withWorks: { deleted: 1, shared: 1 } }} onClose={() => {}} onDeleted={() => {}} />, "en");
    expect(screen.getByText("1 item is not deleted, it moves to No project")).toBeTruthy();
    expect(screen.getByText("1 item is deleted for good")).toBeTruthy();
    expect(screen.getByText("1 stays because another project or a character uses it")).toBeTruthy();
  });

  it("süren iş varken iki seçenek kapalı ve nedeni yazılı", () => {
    renderDialog({ initialImpact: { ...impact, hasRunningWork: true } });
    expect(keep().disabled).toBe(true);
    expect(withWorks().disabled).toBe(true);
    expect(screen.getByText("Bu projede süren bir iş var. Önce onu durdur, sonra sil.")).toBeTruthy();
  });

  it("sayıları kendisi ister; gelmezse seçenek çizilmez; silme hatası pencereyi açık bırakır", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ impact })));
    renderDialog({ initialImpact: undefined });
    expect(screen.getByText("Sayılar hesaplanıyor…").getAttribute("role")).toBe("status");
    await waitFor(() => expect(keep()).toBeTruthy());
    cleanup();

    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "Proje yok" }, 404)));
    renderDialog({ initialImpact: undefined });
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Proje yok"));
    expect(screen.queryByRole("button", { name: /Üretimleri/ })).toBeNull();
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => json({})));
    renderDialog({ initialImpact: undefined });
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("İşlem başarısız"));
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => { throw "offline"; }));
    renderDialog({ initialImpact: undefined });
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("İşlem başarısız"));
    cleanup();

    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "Çalışan iş var" }, 409)));
    const { onDeleted, onClose } = renderDialog();
    await act(async () => fireEvent.click(keep()));
    expect(screen.getByRole("alert").textContent).toBe("Çalışan iş var");
    expect(onDeleted).not.toHaveBeenCalled();
    vi.stubGlobal("fetch", vi.fn(async () => { throw "offline"; }));
    await act(async () => fireEvent.click(withWorks()));
    expect(screen.getByRole("alert").textContent).toBe("İşlem başarısız");
    // İstek sürerken pencere kapanmaz.
    let finish!: (res: Response) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => { finish = resolve; })));
    fireEvent.click(keep());
    fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => finish(json({ ok: true })));
    expect(onDeleted).toHaveBeenCalledTimes(1);
  });

  it("kapalıyken hiçbir şey çizmez", () => {
    renderIn(<ProjectDeleteDialog open={false} projectId="p1" projectName="Osmanlı" onClose={() => {}} onDeleted={() => {}} />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("Eski videolar (OldVideos)", () => {
  it("bağsız video yokken hiçbir satır çizmez", () => {
    const { container } = renderIn(<OldVideos count={0} />);
    expect(container.textContent).toBe("");
  });

  it("Ekle videoları bağlar, sonucu söyler; Geri al yalnız eklenenleri kaldırır", async () => {
    const api = vi.fn(async (_url: string, init?: RequestInit) => {
      const action = (JSON.parse(String(init?.body)) as { action: string }).action;
      return json(action === "apply" ? { linkedEpisodes: 3, skippedEpisodes: 1, markedProjects: 0, skippedEpisodeIds: ["e9"] } : { removedWorks: 3, restoredProjects: 0 });
    });
    vi.stubGlobal("fetch", api);
    renderIn(<OldVideos count={4} />);
    expect(screen.getByText("Eski 4 videon burada görünmüyor.")).toBeTruthy();
    await act(async () => fireEvent.click(button("Ekle")));
    expect(api).toHaveBeenLastCalledWith("/api/projects/migrate", expect.objectContaining({ method: "POST", body: JSON.stringify({ action: "apply" }) }));
    expect(screen.getByText("3 video eklendi.")).toBeTruthy();
    expect(screen.getByText("1 video şu an çalıştığı için eklenmedi.")).toBeTruthy();
    expect(router.refresh).toHaveBeenCalledTimes(1);
    await act(async () => fireEvent.click(button("Geri al")));
    expect(api).toHaveBeenLastCalledWith("/api/projects/migrate", expect.objectContaining({ body: JSON.stringify({ action: "rollback" }) }));
    expect(screen.getByText("Geri alındı. Videolar yerinde duruyor.")).toBeTruthy();
    expect(button("Ekle")).toBeTruthy();
  });

  it("hiçbiri eklenmediyse Geri al yok; geri alındıktan sonra sayı 0 ise yalnız cümle kalır; hatalar", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ linkedEpisodes: 0, skippedEpisodes: 0, markedProjects: 0 })));
    renderIn(<OldVideos count={2} />);
    await act(async () => fireEvent.click(button("Ekle")));
    expect(screen.getByText("0 video eklendi.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Geri al" })).toBeNull();
    cleanup();

    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => json((JSON.parse(String(init?.body)) as { action: string }).action === "apply" ? { linkedEpisodes: 1, skippedEpisodes: 0 } : {})));
    const second = renderIn(<OldVideos count={1} />);
    await act(async () => fireEvent.click(button("Ekle")));
    second.rerender(<LocaleProvider locale="tr"><OldVideos count={0} /></LocaleProvider>);
    await act(async () => fireEvent.click(button("Geri al")));
    expect(screen.getByText("Geri alındı. Videolar yerinde duruyor.").parentElement!.textContent).toBe("Geri alındı. Videolar yerinde duruyor.");
    cleanup();

    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "Çalışan video var" }, 409)));
    renderIn(<OldVideos count={1} />);
    await act(async () => fireEvent.click(button("Ekle")));
    expect(screen.getByRole("alert").textContent).toBe("Çalışan video var");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("bozuk", { status: 500 })));
    await act(async () => fireEvent.click(button("Ekle")));
    expect(screen.getByRole("alert").textContent).toBe("İşlem başarısız");
    vi.stubGlobal("fetch", vi.fn(async () => { throw "offline"; }));
    await act(async () => fireEvent.click(button("Ekle")));
    expect(screen.getByRole("alert").textContent).toBe("İşlem başarısız");
  });
});

describe("ProjectActions (proje sayfası)", () => {
  it("renames and cancels rename; an old auto project is promoted by renaming", async () => {
    const api = vi.fn(async () => json({ project: { id: "p1", name: "Yeni Ad" } }));
    vi.stubGlobal("fetch", api);
    renderIn(<ProjectActions projectId="p1" projectName="Eski Ad" autoVideo running={false} />);

    fireEvent.click(screen.getByRole("button", { name: "Yeniden adlandır" }));
    fireEvent.change(screen.getByLabelText("Yeni proje adı"), { target: { value: "Yeni Ad" } });
    await act(async () => fireEvent.submit(document.querySelector("form")!));
    expect(api).toHaveBeenCalledWith("/api/projects/p1", expect.objectContaining({
      method: "PATCH",
      body: JSON.stringify({ name: "Yeni Ad", promote: true }),
    }));
    expect(router.refresh).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Yeniden adlandır" }));
    fireEvent.click(screen.getByRole("button", { name: "İptal" }));
    expect(screen.queryByLabelText("Yeni proje adı")).toBeNull();
    cleanup();

    // autoVideo=false iken yeniden adlandırma promote içermez
    renderIn(<ProjectActions projectId="p2" projectName="Düz" autoVideo={false} running={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Yeniden adlandır" }));
    fireEvent.change(screen.getByLabelText("Yeni proje adı"), { target: { value: "Düz 2" } });
    await act(async () => fireEvent.submit(document.querySelector("form")!));
    expect(api).toHaveBeenLastCalledWith("/api/projects/p2", expect.objectContaining({
      method: "PATCH",
      body: JSON.stringify({ name: "Düz 2" }),
    }));
  });

  it("handles rename errors", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "Ad geçersiz" }, 400)));
    renderIn(<ProjectActions projectId="p1" projectName="Ad" autoVideo running={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Yeniden adlandır" }));
    await act(async () => fireEvent.submit(document.querySelector("form")!));
    expect(screen.getByRole("alert").textContent).toBe("Ad geçersiz");

    vi.stubGlobal("fetch", vi.fn(async () => { throw "offline"; }));
    await act(async () => fireEvent.submit(document.querySelector("form")!));
    expect(screen.getByRole("alert").textContent).toBe("İşlem başarısız");

    vi.stubGlobal("fetch", vi.fn(async () => json({}, 400)));
    await act(async () => fireEvent.submit(document.querySelector("form")!));
    expect(screen.getByRole("alert").textContent).toBe("İşlem başarısız");
  });

  it("Sil Projeler ekranının penceresini açar; silince yönlendirir; süren işte kapalı", async () => {
    const api = vi.fn(async (url: string) => (url.endsWith("?impact=1") ? json({ impact }) : json({ ok: true })));
    vi.stubGlobal("fetch", api);
    renderIn(<ProjectActions projectId="p1" projectName="Osmanlı" autoVideo={false} running={false} redirectAfterDelete="/projects" />);
    fireEvent.click(screen.getByRole("button", { name: "Yeniden adlandır" }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Sil" })));
    expect(screen.queryByLabelText("Yeni proje adı")).toBeNull();
    expect(screen.getByRole("dialog", { name: "“Osmanlı” projesi silinsin mi?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Vazgeç" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Sil" })));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /Üretimleriyle birlikte sil/ })));
    expect(api).toHaveBeenLastCalledWith("/api/projects/p1?mode=with-works", expect.objectContaining({ method: "DELETE" }));
    expect(router.push).toHaveBeenCalledWith("/projects");
    expect(router.refresh).toHaveBeenCalledTimes(1);
    cleanup();

    renderIn(<ProjectActions projectId="p1" projectName="Osmanlı" autoVideo={false} running={false} initialImpact={impact} />);
    fireEvent.click(screen.getByRole("button", { name: "Sil" }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /Üretimleri projesize taşı/ })));
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(router.refresh).toHaveBeenCalledTimes(2);
    cleanup();

    renderIn(<ProjectActions projectId="p1" projectName="Osmanlı" autoVideo={false} running />);
    expect((screen.getByRole("button", { name: "Sil" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("ProjectDefaults", () => {
  it("saves each change immediately and restores the previous value on error", async () => {
    const api = vi.fn(async () => json({ project: { id: "p1" } }));
    vi.stubGlobal("fetch", api);
    renderIn(<ProjectDefaults projectId="p1" stylePackId="flat-explainer" characterIds={["mira"]} characters={[{ id: "mira", name: "Mira", status: "ready", image: "gallery/mira.png" }]} />);
    const styleRow = within(screen.getByRole("group", { name: "Varsayılan stil" }));
    fireEvent.click(styleRow.getByRole("button", { name: "Stili değiştir" }));
    fireEvent.click(screen.getByRole("button", { name: "Stilsiz devam et" }));
    await waitFor(() => expect(api).toHaveBeenCalledWith("/api/projects/p1", expect.objectContaining({ body: JSON.stringify({ defaultStylePackId: null }) })));
    expect(styleRow.getByText("Stil yok")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Kaydet" })).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("Proje varsayılanları kaydedildi.");
    fireEvent.click(screen.getByRole("checkbox", { name: "Mira" }));
    await waitFor(() => expect(api).toHaveBeenLastCalledWith("/api/projects/p1", expect.objectContaining({ body: JSON.stringify({ defaultCharacterIds: [] }) })));
    fireEvent.change(screen.getByLabelText("Dil"), { target: { value: "en" } });
    await waitFor(() => expect(api).toHaveBeenLastCalledWith("/api/projects/p1", expect.objectContaining({ body: JSON.stringify({ defaults: { lang: "en" } }) })));
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "offline" }, 500)));
    fireEvent.change(screen.getByLabelText("Dil"), { target: { value: "tr" } });
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("offline"));
    expect((screen.getByLabelText("Dil") as HTMLSelectElement).value).toBe("en");
    vi.stubGlobal("fetch", vi.fn(async () => json({}, 500)));
    fireEvent.change(screen.getByLabelText("Dil"), { target: { value: "tr" } });
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("İşlem başarısız"));
    vi.stubGlobal("fetch", vi.fn(async () => { throw "offline"; }));
    fireEvent.change(screen.getByLabelText("Dil"), { target: { value: "tr" } });
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("İşlem başarısız"));
  });

  it("selects the character the user just built and drops it from the address", async () => {
    const api = vi.fn(async () => json({}));
    vi.stubGlobal("fetch", api);
    const replace = vi.spyOn(window.history, "replaceState");
    const characters = [{ id: "mira", name: "Mira", status: "half" as const }, { id: "ali", name: "Ali", status: "drawn" as const }];
    renderIn(<ProjectDefaults projectId="p1" characterIds={["ali"]} picked="mira" characters={characters} />);
    await waitFor(() => expect(api).toHaveBeenCalledWith("/api/projects/p1", expect.objectContaining({ body: JSON.stringify({ defaultCharacterIds: ["ali", "mira"] }) })));
    expect(replace).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("checkbox", { name: "Ali" }));
    await waitFor(() => expect(api).toHaveBeenLastCalledWith("/api/projects/p1", expect.objectContaining({ body: JSON.stringify({ defaultCharacterIds: ["mira"] }) })));
    cleanup();
    api.mockClear();
    renderIn(<ProjectDefaults projectId="p1" characterIds={["mira"]} picked="mira" characters={characters} />);
    renderIn(<ProjectDefaults projectId="p1" picked="ghost" characters={characters} />);
    expect(api).not.toHaveBeenCalled();
    replace.mockRestore();
  });

  it("saves voice, format and look, and a custom style", async () => {
    const api = vi.fn(async () => json({}));
    vi.stubGlobal("fetch", api);
    const id = "a".repeat(32);
    renderIn(<ProjectDefaults projectId="p1" stylePackId={`custom:${id}`} characters={[]} customs={[{ id, name: "Benim", palette: ["#000000"] }]} />);
    const last = (body: object) => waitFor(() => expect(api).toHaveBeenLastCalledWith("/api/projects/p1", expect.objectContaining({ body: JSON.stringify(body) })));
    fireEvent.change(screen.getByLabelText("Ses"), { target: { value: "JBFqnCBsd6RMkjVDRZzb" } });
    await last({ defaults: { voiceId: "JBFqnCBsd6RMkjVDRZzb" } });
    fireEvent.change(screen.getByLabelText("Biçim"), { target: { value: "9:16" } });
    await last({ defaults: { aspect: "9:16" } });
    fireEvent.change(screen.getByLabelText("Görünüm"), { target: { value: "drawing" } });
    await last({ defaults: { look: "drawing" } });
    const styleRow = within(screen.getByRole("group", { name: "Varsayılan stil" }));
    fireEvent.click(styleRow.getByRole("button", { name: "Stili değiştir" }));
    fireEvent.click(screen.getByRole("button", { name: "Bu stili kullan" }));
    await last({ defaultStylePackId: `custom:${id}` });
    fireEvent.click(styleRow.getByRole("button", { name: "Stili değiştir" }));
    fireEvent.click(screen.getByRole("button", { name: "Osmanlı minyatürü" }));
    fireEvent.click(screen.getByRole("button", { name: "Bu stili kullan" }));
    await last({ defaultStylePackId: "ottoman-miniature" });
  });

  it("clears a choice back to the app default and toggles characters", async () => {
    const api = vi.fn(async () => json({}));
    vi.stubGlobal("fetch", api);
    const characters = [{ id: "mira", name: "Mira", status: "none" as const }, { id: "ali", name: "Ali", status: "none" as const }];
    renderIn(<ProjectDefaults projectId="p1" characters={characters} defaults={{ lang: "en", voiceId: "JBFqnCBsd6RMkjVDRZzb" }} />);
    const last = (body: object) => waitFor(() => expect(api).toHaveBeenLastCalledWith("/api/projects/p1", expect.objectContaining({ body: JSON.stringify(body) })));
    fireEvent.change(screen.getByLabelText("Dil"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Ses"), { target: { value: "__unset" } });
    await last({ defaults: { voiceId: null } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Mira" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Ali" }));
    await last({ defaultCharacterIds: ["mira", "ali"] });
    fireEvent.click(screen.getByRole("checkbox", { name: "Ali" }));
    await last({ defaultCharacterIds: ["mira"] });
  });

  it("serializes rapid changes and keeps the latest choice when an earlier save fails", async () => {
    let finish!: (response: Response) => void;
    const api = vi.fn().mockImplementationOnce(() => new Promise<Response>((resolve) => { finish = resolve; })).mockImplementationOnce(async () => json({}));
    vi.stubGlobal("fetch", api);
    renderIn(<ProjectDefaults projectId="p1" characters={[]} />);
    const lang = screen.getByLabelText("Dil") as HTMLSelectElement;
    fireEvent.change(lang, { target: { value: "tr" } });
    await waitFor(() => expect(api).toHaveBeenCalledTimes(1));
    fireEvent.change(lang, { target: { value: "en" } });
    expect(api).toHaveBeenCalledTimes(1);
    await act(async () => finish(json({ error: "offline" }, 500)));
    await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
    expect(lang.value).toBe("en");
    expect(api.mock.calls[1]![1].body).toBe(JSON.stringify({ defaults: { lang: "en" } }));
  });
});

describe("PhotoRetryButton", () => {
  it("retries with the typed budget, or without one when left blank", async () => {
    const api = vi.fn(async () => json({ work: { id: "w1" } }));
    vi.stubGlobal("fetch", api);
    renderIn(<PhotoRetryButton projectId="p1" workId="w1" initialBudgetUsd={1.5} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Yeniden dene" })));
    expect(api).toHaveBeenCalledWith("/api/projects/p1/works", expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ workId: "w1", budgetUsd: 1.5 }),
    }));
    expect(router.refresh).toHaveBeenCalledTimes(1);
    cleanup();

    // Sınır yazılmadan da denenir: gövdede sınır gitmez, ücretli tutar varsa ağ geçidi sorar.
    renderIn(<PhotoRetryButton projectId="p1" workId="w2" />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Yeniden dene" })));
    expect(api).toHaveBeenLastCalledWith("/api/projects/p1/works", expect.objectContaining({ body: JSON.stringify({ workId: "w2" }) }));

    fireEvent.change(screen.getByLabelText("İş bütçe tavanı ($)"), { target: { value: "2" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Yeniden dene" })));
    expect(api).toHaveBeenLastCalledWith("/api/projects/p1/works", expect.objectContaining({
      body: JSON.stringify({ workId: "w2", budgetUsd: 2 }),
    }));
    cleanup();

    // API hatası ve non-Error
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "İş zaten çalışıyor" }, 409)));
    renderIn(<PhotoRetryButton projectId="p1" workId="w3" initialBudgetUsd={1} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Yeniden dene" })));
    expect(screen.getByRole("alert").textContent).toBe("İş zaten çalışıyor");

    vi.stubGlobal("fetch", vi.fn(async () => new Response("bad", { status: 500 })));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Yeniden dene" })));
    expect(screen.getByRole("alert").textContent).toBe("Fotoğraf işi tamamlanamadı.");

    vi.stubGlobal("fetch", vi.fn(async () => { throw "offline"; }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Yeniden dene" })));
    expect(screen.getByRole("alert").textContent).toBe("Fotoğraf işi tamamlanamadı.");
  });
});
