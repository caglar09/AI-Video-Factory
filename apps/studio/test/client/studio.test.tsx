// @vitest-environment happy-dom
// Stüdyo (F10): ilk açılış (01), akış ve beş durumlu iş kartı (02), kart eylemleri, süzgeç ve proje seçimi.
import { costQuestion } from "@ys/core/cost";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { CostRequest } from "@ys/core";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocaleProvider } from "../../src/app/locale-provider.tsx";
import { cardOf, Feed, runLabel, type CardHandlers } from "../../src/app/studio/feed.tsx";
import { photoValuesOf } from "../../src/app/studio/prefill.ts";
import { feedUrl, StudioView } from "../../src/app/studio/studio-view.tsx";
import type { StudioCharacter, StudioProject } from "../../src/app/studio/types.ts";
import { Welcome } from "../../src/app/studio/welcome.tsx";
import type { FeedData, FeedItem } from "../../src/lib/studio-feed-types.ts";
import { IsKarti } from "../../src/ui/kit/job-card.tsx";
import { en, json, renderIn, tr } from "./fixtures.tsx";

const router = { push: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const NOW = Date.parse("2026-12-22T12:00:00.000Z");
const ago = (seconds: number) => new Date(NOW - seconds * 1000).toISOString();
const item = (over: Partial<FeedItem> = {}): FeedItem => ({
  id: "w1", kind: "photo", card: "done", title: "Demlik", projectId: "p1", projectIds: ["p1"], createdAt: ago(600), at: ago(60), outputs: [], href: "/projects/p1/works/w1?detail=1", ...over,
});
const handlers = (over: Partial<CardHandlers> = {}): CardHandlers => ({ onLink: vi.fn(), onUnlink: vi.fn(), onRename: vi.fn(), onDelete: vi.fn(), ...over });
const card = (over: Partial<FeedItem>, h = handlers(), now = NOW, locale = "tr") => cardOf(item(over), tr, locale, now, h);
const projects: StudioProject[] = [{ id: "p1", name: "Evliya" }, { id: "p2", name: "Gökyüzü" }, { id: "p3", name: "Portre" }];
const characters: StudioCharacter[] = [{ id: "mira", name: "Mira", state: "ready", usable: true, order: 0 }];
const feedData = (items: FeedItem[], over: Partial<FeedData> = {}): FeedData => ({ items, truncated: false, empty: items.length === 0, running: items.some((i) => i.card === "running"), ...over });
const request: CostRequest = { usd: 0.4, ceilingUsd: 0.5, spentUsd: 0, unknownProviders: [], at: ago(10) } as unknown as CostRequest;

let api: ReturnType<typeof vi.fn>;
let feed: FeedData;
let replies: Record<string, (init?: RequestInit) => Response | Promise<Response>>;

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, "", "/");
  feed = feedData([]);
  replies = {};
  api = vi.fn(async (url: string, init?: RequestInit) => {
    for (const [prefix, reply] of Object.entries(replies)) if (String(url).startsWith(prefix)) return reply(init);
    if (String(url).startsWith("/api/jobs/hub?")) return json(feed);
    if (url === "/api/estimate") return json({ totalUsd: null, rows: [] });
    if (String(url).startsWith("/api/model-options")) return json({ providers: [] });
    return json({});
  });
  vi.stubGlobal("fetch", api);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  router.push.mockReset();
  router.refresh.mockReset();
});

const calls = (prefix: string) => api.mock.calls.filter(([url]) => String(url).startsWith(prefix));
const bodyOf = (prefix: string, n = 0) => JSON.parse(String(calls(prefix)[n]![1]!.body));

describe("runLabel", () => {
  it("aşamanın düz adı; türün kendi adı önce; bilinmeyen aşama 'Çalışıyor'", () => {
    expect(runLabel({ kind: "photo", stage: "generate" }, tr)).toBe("Resim çiziliyor");
    expect(runLabel({ kind: "character", stage: "generate" }, tr)).toBe("Görünümler çiziliyor");
    expect(runLabel({ kind: "game-asset", stage: "generate" }, tr)).toBe("Öğeler çiziliyor");
    expect(runLabel({ kind: "video", stage: "render" }, tr)).toBe("Video çıkarılıyor");
    expect(runLabel({ kind: "video", stage: "gizli" }, tr)).toBe("Çalışıyor");
    expect(runLabel({ kind: "video" }, tr)).toBe("Çalışıyor");
  });
});

describe("cardOf: beş durum", () => {
  it("süren dışında her kartta Sil vardır: hata, duran ve onay bekleyen kart da silinir", () => {
    expect(card({ card: "running" }).menu).toBeUndefined();
    for (const over of [{ card: "error" }, { card: "stopped" }, { card: "waiting", gate: "review" }, { card: "waiting", gate: "cost" }, { kind: "game-asset", card: "stopped", unknownResult: true }] as const) {
      const h = handlers();
      const menu = card(over, h).menu!;
      expect(menu.map((m) => m.label)).toEqual(["Sil"]);
      expect(menu[0]).toMatchObject({ danger: true });
      menu[0]!.onSelect!();
      expect(h.onDelete).toHaveBeenCalledTimes(1);
    }
  });

  it("sürüyor: süre yazısı, ilerleme, Durdur ve Logu aç", () => {
    const running = card({ card: "running", stage: "generate", startedAt: ago(2), progress: { done: 1, total: 4 } });
    expect(running).toMatchObject({ state: "running", sub: "Fotoğraf, şimdi başladı", visual: { type: "progress", label: "Resim çiziliyor", value: 0.25 }, primary: { id: "stop", label: "Durdur" }, secondary: { id: "log", href: "/jobs?job=w1" } });
    expect(card({ card: "running", startedAt: ago(40) }).sub).toBe("Fotoğraf, 40 saniyedir sürüyor");
    expect(card({ card: "running", startedAt: ago(180) }).sub).toBe("Fotoğraf, 3 dakikadır sürüyor");
    expect(card({ card: "running", createdAt: ago(7300) }).sub).toBe("Fotoğraf, 2 saattir sürüyor");
    expect(card({ card: "running", startedAt: new Date(NOW + 5000).toISOString() }).sub).toBe("Fotoğraf, şimdi başladı");
    expect(card({ card: "running" }).visual).toEqual({ type: "progress", label: "Çalışıyor" });
  });

  it("onay bekliyor: videonun durağına, karakterin görünümlerine, 3D önizlemeye, tutar onayı kartın içinde", () => {
    const video = { kind: "video" as const, episodeId: "ep1", card: "waiting" as const };
    expect(card({ ...video, gate: "script", preview: ["İlk cümle.", "İkinci."] })).toMatchObject({ sub: "Video, senaryo onayını bekliyor", visual: { type: "text", lines: ["İlk cümle.", "İkinci."] }, primary: { label: "Senaryoyu oku", href: "/videos/ep1/script", look: "primary" } });
    expect(card({ ...video, gate: "concept" })).toMatchObject({ sub: "Video, kadro onayını bekliyor", primary: { label: "Kadroya bak", href: "/videos/ep1/cast" } });
    expect(card({ ...video, gate: "preview" })).toMatchObject({ sub: "Video, önizleme onayını bekliyor", primary: { label: "Önizlemeye bak", href: "/videos/ep1/preview" } });
    expect(card({ ...video, gate: "analysis" })).toMatchObject({ sub: "Video, seni bekliyor", primary: { label: "Analize bak", href: "/videos/ep1/analysis" } });
    expect(card({ kind: "character", card: "waiting", gate: "views", slots: ["a.png", null] })).toMatchObject({ primary: { label: "Görünümleri seç" }, visual: { type: "slots", images: ["/api/assets/a.png", null], name: "Demlik görünümleri" } });
    expect(card({ kind: "model3d", card: "waiting", gate: "preview" }).primary).toMatchObject({ label: "Önizlemeye bak", href: "/projects/p1/works/w1?detail=1" });
    expect(card({ card: "waiting", gate: "review" }).primary).toMatchObject({ label: "Sonuçlara bak" });
    // Tutar onayı: soru varsa kartın içinde onaylanır (düğme yok), yoksa onay sayfasına gidilir.
    const cost = card({ card: "waiting", gate: "cost", costRequest: request });
    expect(cost).toMatchObject({ sub: "Fotoğraf, tutar onayını bekliyor", secondary: { id: "log" } });
    expect(cost.primary).toBeUndefined();
    expect(card({ card: "waiting", gate: "cost" }).primary).toMatchObject({ label: "Onaya git", href: "/projects/p1/works/w1?detail=1" });
  });

  it("durdu: Devam et; hata: tek cümle, tek ana düğme, Nedenini gör", () => {
    expect(card({ card: "stopped" })).toMatchObject({ sub: "Fotoğraf, durdu", primary: { id: "resume", label: "Devam et" }, secondary: { id: "log" } });
    const failed = card({ card: "error", error: "fal servisine bağlanılamadı" });
    expect(failed).toMatchObject({ sub: "fal servisine bağlanılamadı", primary: { id: "retry", label: "Tekrar dene" }, secondary: { id: "why", label: "Nedenini gör", href: "/jobs?job=w1" } });
    expect(card({ card: "error" }).sub).toBe("Fotoğraf, durdu");
    expect(card({ card: "error", failureAction: "other-model", failureButton: "Başka modelle dene" }).primary).toEqual({ id: "open", label: "Başka modelle dene", href: "/?tool=photo&project=p1&fromWork=w1", look: "light" });
    expect(card({ kind: "game-asset", card: "error", unknownResult: true })).toMatchObject({ primary: { id: "open", href: "/projects/p1/works/w1?detail=1" } });
    expect(card({ card: "error", kind: "character", failureAction: "other-model" }).primary).toMatchObject({ href: "/projects/p1/works/w1?detail=1", label: tr("common.failure.other-model") });
    // Projesi ve videosu olmayan iş (karakter bankasına çizim) buradan yeniden başlatılmaz: kendi sayfasında açılır.
    const bank = card({ card: "error", kind: "character", id: "character-bank", projectId: undefined, episodeId: undefined, href: "/characters?new=1&kind=video" });
    expect(bank.primary).toEqual({ id: "open", label: "Aç", href: "/characters?new=1&kind=video", look: "light" });
    expect(card({ card: "error", projectId: undefined, episodeId: "ep1" }).primary).toMatchObject({ id: "retry" });
    expect(card({ card: "error", failureAction: "connections" }).primary).toMatchObject({ href: "/settings/connections" });
    expect(card({ card: "error", failureAction: "models" }).primary).toMatchObject({ href: "/settings/models" });
    expect(card({ card: "error", failureAction: "approve-cost" }).primary).toMatchObject({ href: "/projects/p1/works/w1?detail=1" });
    const waiting = card({ card: "error", failureAction: "wait" });
    expect(waiting.primary).toBeUndefined();
    expect(waiting.secondary).toMatchObject({ id: "why" });
  });

  it("reddedilen çizim: kartta boş kutu yerine resim durur, Aç çizimin sayfasına gider", () => {
    const href = "/characters/drawing/abc";
    const rejected = card({ card: "error", kind: "character", id: "drawing-abc", projectId: undefined, href, picture: "/api/assets/x.rejected.svg?v=1", title: "Evliya" });
    expect(rejected).toMatchObject({ visual: { type: "image", src: "/api/assets/x.rejected.svg?v=1", href, name: "Evliya", contain: true, paper: true }, primary: { id: "open", label: "Aç", href } });
    const { container } = renderIn(<IsKarti onAction={vi.fn()} card={rejected} />);
    expect(container.querySelector("img")!.className).toContain("bg-white");
  });

  it("bitti: resim kart görseli, Videoda kullan ve menü; video Videoyu aç; çıktısız iş Aç", () => {
    const h = handlers({ project: "p1" });
    const done = card({ outputs: [{ id: "g1", key: "gallery/blobs/a.png", media: "image" }], projectIds: ["p1", "p2"] }, h);
    expect(done).toMatchObject({ visual: { type: "image", src: "/api/assets/gallery/blobs/a.png", href: "/library/g1", drag: { id: "g1" } }, primary: { id: "use", label: "Videoda kullan", href: "/library/g1?ask=video" } });
    expect(done.menu!.map((m) => m.label)).toEqual(["İndir", "Projeye bağla", "Projeden çıkar", "Buna benzer üret", "Adını değiştir", "Sil"]);
    expect(done.menu![0]).toMatchObject({ href: "/api/assets/gallery/blobs/a.png", download: "" });
    expect(done.menu![3]).toMatchObject({ href: "/?tool=photo&project=p1&fromWork=w1" });
    for (const entry of done.menu!.filter((m) => "onSelect" in m && m.onSelect)) entry.onSelect!();
    expect([h.onLink, h.onUnlink, h.onRename, h.onDelete].map((fn) => (fn as ReturnType<typeof vi.fn>).mock.calls.length)).toEqual([1, 1, 1, 1]);
    // Başka projede gösterilen kartta "Projeden çıkar" yok; projesiz videoda bağlama da yok.
    expect(card({ outputs: [] }, handlers({ project: "p9" })).menu!.map((m) => m.label)).toEqual(["Projeye bağla", "Buna benzer üret", "Sil"]);
    const video = card({ kind: "video", episodeId: "ep1", projectId: undefined, projectIds: [], thumbnail: "ep1.jpg" });
    expect(video).toMatchObject({ primary: { id: "watch", href: "/videos/ep1" }, visual: { type: "image", src: "/api/assets/ep1.jpg", href: "/videos/ep1" } });
    expect(video.menu!.map((m) => m.label)).toEqual(["Sil"]);
    expect(card({ kind: "model3d", outputs: [{ id: "g2", key: "m.glb", media: "model3d" }] })).toMatchObject({ href: "/projects/p1/works/w1?detail=1", primary: { id: "open", label: "Aç" }, visual: { type: "image", src: "/api/gallery/thumb?key=m.glb", href: "/projects/p1/works/w1?detail=1", contain: true } });
  });

  it("biten işin zamanı: bugünse saat, değilse gün ve ay; İngilizce", () => {
    expect(card({ at: "2026-12-22T09:05:00.000Z" }).sub).toMatch(/^Fotoğraf, bugün \d\d:\d\d$/);
    expect(card({ at: "2026-11-02T09:05:00.000Z" }).sub).toBe("Fotoğraf, 2 Kasım");
    expect(cardOf(item({ at: "2026-11-02T09:05:00.000Z" }), en, "en", NOW, handlers()).sub).toBe("Photo, November 2");
  });
});

describe("IsKarti", () => {
  it("kartın tamamı detaya gider; düğmeler bağlantının içinde değildir", () => {
    const onAction = vi.fn();
    const onSelect = vi.fn();
    const { container } = renderIn(<IsKarti onAction={onAction} card={{ id: "w1", state: "done", title: "Tabure", sub: "s", href: "/library/g2", visual: { type: "image", src: "/a.png", href: "/library/g2", name: "Tabure", contain: true }, primary: { id: "resume", label: "Devam et" }, menu: [{ label: "Sil", onSelect }], extra: <button type="button">Ek</button> }} />);
    const link = screen.getByRole("link", { name: "Tabure" });
    expect(link.getAttribute("href")).toBe("/library/g2");
    expect(link.className).toContain("after:inset-0");
    expect(container.querySelector("a button, a a, button a")).toBeNull();
    // Resim bağlantısı ikinci bir sekme durağı değildir.
    expect(screen.getByRole("link", { name: tr("common.output.open", { name: "Tabure" }) }).tabIndex).toBe(-1);
    expect(container.querySelector("img")!.className).toContain("object-contain");
    const clicked = vi.fn((event: Event) => event.preventDefault());
    link.addEventListener("click", clicked);
    fireEvent.click(screen.getByRole("button", { name: "Devam et" }));
    fireEvent.click(screen.getByRole("button", { name: "Ek" }));
    fireEvent.click(screen.getByRole("button", { name: tr("common.more") }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Sil" }));
    expect(onSelect).toHaveBeenCalled();
    expect(onAction).toHaveBeenCalledWith("resume");
    expect(clicked).not.toHaveBeenCalled();
  });

  it("her durumda kartın gideceği yer vardır", () => {
    const image = { id: "g1", key: "a.png", media: "image" };
    expect(card({ outputs: [image] }).href).toBe("/library/g1");
    expect(card({ kind: "video", episodeId: "ep1", projectId: undefined, projectIds: [] }).href).toBe("/videos/ep1");
    expect(card({ outputs: [] }).href).toBe("/projects/p1/works/w1?detail=1");
    for (const state of ["running", "stopped", "error"] as const) expect(card({ card: state }).href).toBe("/projects/p1/works/w1?detail=1");
    expect(card({ card: "waiting", kind: "video", episodeId: "ep1", gate: "script" }).href).toBe("/videos/ep1/script");
  });

  it("görseller ve düğmeler; süren eylem kilitler, öteki düğme kapanır", () => {
    const onAction = vi.fn();
    const { rerender } = renderIn(<IsKarti part="is-karti" onAction={onAction} card={{ id: "w1", state: "running", title: "Demlik", sub: "s", visual: { type: "progress", label: "Resim çiziliyor", value: 1.7 }, primary: { id: "stop", label: "Durdur" }, secondary: { id: "x", label: "Başka" } }} />);
    expect(screen.getByRole("progressbar", { name: "Resim çiziliyor" }).getAttribute("aria-valuenow")).toBe("100");
    fireEvent.click(screen.getByRole("button", { name: "Durdur" }));
    expect(onAction).toHaveBeenCalledWith("stop");
    rerender(<IsKarti onAction={onAction} busy="stop" card={{ id: "w1", state: "waiting", title: "Demlik", sub: "s", visual: { type: "progress", label: "Bekliyor" }, primary: { id: "stop", label: "Durdur" }, secondary: { id: "x", label: "Başka" } }} />);
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBeNull();
    expect((screen.getByRole("button", { name: "Başka" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("article").className).toContain("border-kit-accent");
    rerender(<IsKarti onAction={onAction} card={{ id: "w1", state: "done", title: "Demlik", sub: "s", visual: { type: "image", src: "/a.png", href: "/library/g1", name: "Demlik", drag: { id: "g1", image: "/a.png" } }, primary: { id: "use", label: "Videoda kullan", href: "/library/g1?ask=video" }, menu: [{ label: "Sil", onSelect: vi.fn() }] }} />);
    const link = screen.getByRole("link", { name: /Demlik/ });
    const data = new Map<string, string>();
    fireEvent.dragStart(link, { dataTransfer: { setData: (type: string, value: string) => data.set(type, value), effectAllowed: "" } });
    expect([...data.values()].join()).toContain("g1");
    expect(screen.getByRole("link", { name: "Videoda kullan" }).getAttribute("href")).toBe("/library/g1?ask=video");
    expect(screen.getByRole("button", { name: "Diğer işlemler" })).toBeTruthy();
    rerender(<IsKarti onAction={onAction} card={{ id: "w1", state: "waiting", title: "Senaryo", sub: "s", visual: { type: "text", lines: ["Bir", "İki", "Üç", "Dört"] } }} />);
    expect(screen.getByText("Dört").className).toContain("text-kit-dim");
    rerender(<IsKarti onAction={onAction} card={{ id: "w1", state: "done", title: "Mira", sub: "s", visual: { type: "slots", images: ["/a.png", null], name: "Mira görünümleri" } }} />);
    expect(within(screen.getByRole("list", { name: "Mira görünümleri" })).getAllByRole("listitem")).toHaveLength(2);
    rerender(<IsKarti onAction={onAction} card={{ id: "w1", state: "error", title: "Boş", sub: "Hata", visual: { type: "image", src: "/b.png", href: "/library/g2", name: "Boş" }, menu: [] }} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("Hata").className).toContain("text-kit-red");
    rerender(<IsKarti onAction={onAction} card={{ id: "w1", state: "stopped", title: "Boş", sub: "s", visual: { type: "blank" } }} />);
    expect(screen.getByRole("article").querySelector("div.h-\\[220px\\]")).toBeTruthy();
  });
});

describe("Feed", () => {
  const feedOf = (items: FeedItem[], over: Partial<Parameters<typeof Feed>[0]> = {}) => {
    const onChanged = vi.fn();
    renderIn(<Feed items={items} filter="all" project="p1" projects={projects} truncated={false} onChanged={onChanged} {...over} />);
    return onChanged;
  };
  const cardEl = (title: string) => screen.getByRole("article", { name: title });

  it("boş süzgeç kendi cümlesini yazar; sınır aşıldıysa Kütüphane'ye gider", () => {
    feedOf([], { filter: "waiting" });
    expect(screen.getByText("Onay bekleyen iş yok.")).toBeTruthy();
    cleanup();
    feedOf([item()], { truncated: true });
    expect(screen.getByText(/En yeni 1 iş görünüyor/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Kütüphaneyi aç" }).getAttribute("href")).toBe("/library");
  });

  it("Durdur tıklama başına bir istek; Stüdyo'nun başlatmadığı iş için not; hata cümlesi", async () => {
    let finish!: () => void;
    const gate = new Promise<void>((resolve) => { finish = resolve; });
    replies["/api/jobs/cancel"] = async () => { await gate; return json({ cancelled: false }); };
    const onChanged = feedOf([item({ card: "running", kind: "video", episodeId: "ep1", title: "Video" })]);
    const stop = within(cardEl("Video")).getByRole("button", { name: "Durdur" });
    act(() => { stop.click(); stop.click(); });
    await act(async () => { finish(); await gate; });
    await waitFor(() => expect(screen.getByText(/Bu iş Stüdyo'dan başlatılmamış/)).toBeTruthy());
    expect(calls("/api/jobs/cancel")).toHaveLength(1);
    expect(bodyOf("/api/jobs/cancel")).toEqual({ episodeId: "ep1" });
    expect(onChanged).toHaveBeenCalledTimes(1);
    replies["/api/jobs/cancel"] = () => json({ cancelled: true });
    fireEvent.click(within(cardEl("Video")).getByRole("button", { name: "Durdur" }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(2));
    expect(bodyOf("/api/jobs/cancel", 1)).toEqual({ episodeId: "ep1" });
    replies["/api/jobs/cancel"] = () => json({ error: "Kilit okunamadı" }, 500);
    fireEvent.click(within(cardEl("Video")).getByRole("button", { name: "Durdur" }));
    await waitFor(() => expect(screen.getByText("Olmadı: Kilit okunamadı")).toBeTruthy());
    replies["/api/jobs/cancel"] = () => new Response("x", { status: 502 });
    fireEvent.click(within(cardEl("Video")).getByRole("button", { name: "Durdur" }));
    await waitFor(() => expect(screen.getByText("Olmadı: 502")).toBeTruthy());
  });

  it("fotoğraf işi kendi kimliğiyle durur; Tekrar dene ve Devam et aynı işi sürdürür, video bölümün eylemiyle", async () => {
    replies["/api/projects/"] = () => json({ work: {} });
    replies["/api/episodes/"] = () => json({ ok: true });
    replies["/api/jobs/cancel"] = () => json({ cancelled: true });
    feedOf([
      item({ id: "w1", title: "Hatalı", card: "error", error: "fal kapalı" }),
      item({ id: "w2", title: "Duran", card: "stopped", projectId: "p 2" }),
      item({ id: "w3", title: "Bölüm", card: "error", kind: "video", episodeId: "ep/3" }),
      item({ id: "w4", title: "Süren", card: "running" }),
    ]);
    fireEvent.click(within(cardEl("Hatalı")).getByRole("button", { name: "Tekrar dene" }));
    await waitFor(() => expect(calls("/api/projects/p1/works")).toHaveLength(1));
    expect(bodyOf("/api/projects/p1/works")).toEqual({ workId: "w1" });
    fireEvent.click(within(cardEl("Duran")).getByRole("button", { name: "Devam et" }));
    await waitFor(() => expect(calls("/api/projects/p%202/works")).toHaveLength(1));
    fireEvent.click(within(cardEl("Bölüm")).getByRole("button", { name: "Tekrar dene" }));
    await waitFor(() => expect(calls("/api/episodes/ep%2F3/action")).toHaveLength(1));
    expect(bodyOf("/api/episodes/ep%2F3/action")).toEqual({ type: "resume" });
    fireEvent.click(within(cardEl("Süren")).getByRole("button", { name: "Durdur" }));
    await waitFor(() => expect(calls("/api/jobs/cancel")).toHaveLength(1));
    expect(bodyOf("/api/jobs/cancel")).toEqual({ episodeId: "w4" });
    replies["/api/projects/"] = () => json({ error: "Kayıt okunamadı" }, 500);
    fireEvent.click(within(cardEl("Hatalı")).getByRole("button", { name: "Tekrar dene" }));
    await waitFor(() => expect(screen.getByText("Olmadı: Kayıt okunamadı")).toBeTruthy());
  });

  it("karttan oyun varlığı işini yalnız açıkça yeniden denenecek başarısız öğelerle sürdürür", async () => {
    replies["/api/projects/p1/works"] = () => json({ work: {} });
    feedOf([item({ kind: "game-asset", card: "error", retryItems: [1] })]);
    fireEvent.click(within(cardEl("Demlik")).getByRole("button", { name: "Tekrar dene" }));
    await waitFor(() => expect(calls("/api/projects/p1/works")).toHaveLength(1));
    expect(bodyOf("/api/projects/p1/works")).toEqual({ workId: "w1", retryItems: [1] });
  });

  it("sonucu belirsiz oyun öğesi için kart seçimi iş sayfasına bırakır", () => {
    feedOf([item({ kind: "game-asset", card: "error", retryItems: [1], unknownResult: true })]);
    expect(screen.queryByRole("button", { name: "Tekrar dene" })).toBeNull();
    expect(screen.getByRole("link", { name: "Nedenini gör" }).getAttribute("href")).toBe("/projects/p1/works/w1?detail=1");
    expect(calls("/api/projects/p1/works")).toHaveLength(0);
  });

  it("durdurulmuş ve sonucu belirsiz oyun işi karttan sürdürülmez", () => {
    feedOf([item({ kind: "game-asset", card: "stopped", unknownResult: true })]);
    expect(screen.queryByRole("button", { name: "Devam et" })).toBeNull();
    expect(screen.getByRole("link", { name: "Nedenini gör" }).getAttribute("href")).toBe("/projects/p1/works/w1?detail=1");
  });

  it("süren kartın süresi yerinde ilerler", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["setInterval", "clearInterval", "Date"] });
    feedOf([item({ card: "running", startedAt: ago(50), title: "Süren" })]);
    expect(screen.getByText("Fotoğraf, 50 saniyedir sürüyor")).toBeTruthy();
    act(() => { vi.advanceTimersByTime(15_000); });
    expect(screen.getByText("Fotoğraf, 1 dakikadır sürüyor")).toBeTruthy();
  });

  it("ilk çizimi sunucunun saatiyle yapar, açılınca tarayıcının saatine geçer", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["setInterval", "clearInterval", "Date"] });
    // Hidrasyonun gördüğü ilk çizim sunucunun anını kullanır (yoksa saat ve süre yazısı uyuşmaz).
    const html = renderToString(<LocaleProvider locale="tr"><Feed items={[item({ card: "running", startedAt: ago(50), title: "Süren" })]} filter="all" projects={projects} truncated={false} onChanged={vi.fn()} serverNow={NOW - 20_000} /></LocaleProvider>);
    expect(html).toContain("Fotoğraf, 30 saniyedir sürüyor");
    feedOf([item({ card: "running", startedAt: ago(50), title: "Süren" })], { serverNow: NOW - 20_000 });
    expect(screen.getByText("Fotoğraf, 50 saniyedir sürüyor")).toBeTruthy();
  });

  it("tutar onayı kartın içinde; onay isteği bir kez gider, hata kartta kalır", async () => {
    let answer: Response = json({ error: "Tavan aşıldı" }, 409);
    replies["/api/projects/p1/works/w1"] = () => answer;
    const onChanged = feedOf([item({ card: "waiting", gate: "cost", costRequest: request, title: "Onaylı" })]);
    const approve = within(cardEl("Onaylı")).getByRole("button", { name: tr("cost.approve.action") });
    fireEvent.click(approve);
    await waitFor(() => expect(screen.getByText("Tavan aşıldı")).toBeTruthy());
    expect(bodyOf("/api/projects/p1/works/w1")).toEqual({ action: "approve-cost", usd: 0.4, question: costQuestion(request) });
    answer = json({ ok: true });
    fireEvent.click(within(cardEl("Onaylı")).getByRole("button", { name: tr("cost.approve.action") }));
    await waitFor(() => expect(calls("/api/projects/p1/works/w1")).toHaveLength(2));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(2));
    cleanup();
    // Projesiz (bağlanmamış) iş onay sorusunu kartta göstermez.
    feedOf([item({ card: "waiting", gate: "cost", costRequest: request, projectId: undefined, title: "Kayıtsız" })]);
    expect(within(cardEl("Kayıtsız")).queryByRole("button", { name: tr("cost.approve.action") })).toBeNull();
  });

  it("oyun varlığında atlas, karakterde karakterin kaldığı söylenir; onay bekleyen `waiting` ile silinir", async () => {
    replies["/api/jobs/hub"] = () => json({ results: [{ ok: true }] });
    feedOf([
      item({ id: "g", kind: "game-asset", card: "error", title: "Simgeler" }),
      item({ id: "c", kind: "character", card: "waiting", gate: "views", title: "Seyyah" }),
    ]);
    const ask = (title: string) => {
      fireEvent.click(within(cardEl(title)).getByRole("button", { name: "Diğer işlemler" }));
      fireEvent.click(screen.getByRole("menuitem", { name: "Sil" }));
      return screen.getByRole("dialog", { name: "Silinsin mi?" });
    };
    expect(ask("Simgeler").textContent).toContain(tr("jobs.view.delete.gameFiles"));
    fireEvent.click(screen.getByRole("button", { name: tr("common.cancel") }));
    expect(calls("/api/jobs/hub")).toHaveLength(0);
    const dialog = ask("Seyyah");
    expect(dialog.textContent).toContain(tr("studio.delete.character"));
    expect(dialog.textContent).not.toContain(tr("jobs.view.delete.gameFiles"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Sil" }));
    await waitFor(() => expect(screen.getByText("Silindi.")).toBeTruthy());
    expect(bodyOf("/api/jobs/hub")).toEqual({ items: [{ id: "c", projectId: "p1" }], done: true, waiting: true });
  });

  it("menü: projeye bağla, projeden çıkar, adını değiştir ve sil; her biri bir istek ve bildirim", async () => {
    replies["/api/links"] = () => json({ ok: true });
    replies["/api/gallery/"] = () => json({ item: {} });
    replies["/api/jobs/hub"] = () => json({ results: [{ ok: true }] });
    feedOf([item({ outputs: [{ id: "g 1", key: "a.png", media: "image" }], projectIds: ["p1", "p2"] })]);
    const menu = (name: string) => {
      fireEvent.click(within(cardEl("Demlik")).getByRole("button", { name: "Diğer işlemler" }));
      fireEvent.click(screen.getByRole("menuitem", { name }));
    };
    menu("Projeye bağla");
    const dialog = screen.getByRole("dialog", { name: "Projeye bağla" });
    expect(within(dialog).getByText("Demlik, seçtiğin projede de görünür; bulunduğu yerden çıkmaz.")).toBeTruthy();
    expect(within(dialog).getAllByRole("button").map((b) => b.textContent)).toEqual(expect.arrayContaining(["Portre"]));
    expect(within(dialog).queryByRole("button", { name: "Gökyüzü" })).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Portre" }));
    await waitFor(() => expect(screen.getByText("Portre projesine bağlandı.")).toBeTruthy());
    expect(bodyOf("/api/links")).toEqual({ targets: [{ type: "work", id: "w1" }], add: ["p3"] });
    menu("Projeden çıkar");
    await waitFor(() => expect(screen.getByText("Projeden çıkarıldı.")).toBeTruthy());
    expect(bodyOf("/api/links", 1)).toEqual({ targets: [{ type: "work", id: "w1" }], remove: ["p1"] });
    menu("Adını değiştir");
    const box = screen.getByLabelText("Yeni ad") as HTMLInputElement;
    expect(box.value).toBe("Demlik");
    fireEvent.change(box, { target: { value: "  " } });
    expect((screen.getByRole("button", { name: tr("common.save") }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(box, { target: { value: "Kırmızı demlik" } });
    fireEvent.click(screen.getByRole("button", { name: tr("common.save") }));
    await waitFor(() => expect(screen.getByText("Adı değişti.")).toBeTruthy());
    expect(calls("/api/gallery/g%201")[0]![1]!.method).toBe("PATCH");
    expect(bodyOf("/api/gallery/g%201")).toEqual({ title: "Kırmızı demlik" });
    menu("Sil");
    expect(screen.getByText(`Demlik kartı silinir. Çıkan resimler Kütüphane'de kalır. ${tr("jobs.view.delete.shared")}`)).toBeTruthy();
    fireEvent.click(within(screen.getByRole("dialog", { name: "Silinsin mi?" })).getByRole("button", { name: "Sil" }));
    await waitFor(() => expect(screen.getByText("Silindi.")).toBeTruthy());
    expect(bodyOf("/api/jobs/hub")).toEqual({ items: [{ id: "w1", projectId: "p1" }], done: true });
    replies["/api/jobs/hub"] = () => json({ results: [{ ok: false, error: "Video çalışıyor" }] });
    menu("Sil");
    fireEvent.click(within(screen.getByRole("dialog", { name: "Silinsin mi?" })).getByRole("button", { name: "Sil" }));
    await waitFor(() => expect(screen.getByText("Olmadı: Video çalışıyor")).toBeTruthy());
  });

  it("menü istekleri hata verince cümleyle söyler; pencereler İptal ile kapanır; videonun silme uyarısı", async () => {
    replies["/api/links"] = () => json({ error: "Kilit" }, 409);
    replies["/api/gallery/"] = () => json({ error: "Ad boş olamaz." }, 400);
    replies["/api/jobs/hub"] = () => json({ error: "Kayıt yok" }, 404);
    feedOf([
      item({ outputs: [{ id: "g1", key: "a.png", media: "image" }], projectIds: ["p1", "p2", "p3"] }),
      item({ id: "v1", kind: "video", episodeId: "ep1", title: "Video", projectId: undefined, projectIds: [] }),
    ]);
    const menu = (title: string, name: string) => {
      fireEvent.click(within(cardEl(title)).getByRole("button", { name: "Diğer işlemler" }));
      fireEvent.click(screen.getByRole("menuitem", { name }));
    };
    menu("Demlik", "Projeye bağla");
    expect(screen.getByText("Bağlanacak başka proje yok.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Kapat" }));
    menu("Demlik", "Projeden çıkar");
    await waitFor(() => expect(screen.getByText("Olmadı: Kilit")).toBeTruthy());
    menu("Demlik", "Adını değiştir");
    fireEvent.click(screen.getByRole("button", { name: tr("common.cancel") }));
    expect(screen.queryByLabelText("Yeni ad")).toBeNull();
    menu("Demlik", "Adını değiştir");
    fireEvent.submit(screen.getByLabelText("Yeni ad").closest("form")!);
    await waitFor(() => expect(screen.getByText("Olmadı: Ad boş olamaz.")).toBeTruthy());
    menu("Video", "Sil");
    expect(screen.getByText(tr("studio.delete.video", { name: "Video" }))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: tr("common.cancel") }));
    menu("Video", "Sil");
    fireEvent.click(within(screen.getByRole("dialog", { name: "Silinsin mi?" })).getByRole("button", { name: "Sil" }));
    await waitFor(() => expect(screen.getByText("Olmadı: Kayıt yok")).toBeTruthy());
    expect(bodyOf("/api/jobs/hub")).toEqual({ items: [{ id: "v1" }], done: true });
  });
});

describe("Feed: bağlama hatası, pencereyi kapatma ve bildirimin süresi", () => {
  it("bağlama hatası cümleyle; Kapat pencereleri kapatır; bildirim 8 saniye sonra gider", async () => {
    replies["/api/links"] = () => json({ error: "Proje silinmiş" }, 404);
    renderIn(<Feed items={[item({ outputs: [{ id: "g1", key: "a.png", media: "image" }] })]} filter="all" project="p1" projects={projects} truncated={false} onChanged={vi.fn()} />);
    const menu = (name: string) => {
      fireEvent.click(screen.getByRole("button", { name: "Diğer işlemler" }));
      fireEvent.click(screen.getByRole("menuitem", { name }));
    };
    for (const name of ["Adını değiştir", "Sil"]) {
      menu(name);
      fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Kapat" }));
      expect(screen.queryByRole("dialog")).toBeNull();
    }
    menu("Projeye bağla");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Gökyüzü" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(screen.getByText("Olmadı: Proje silinmiş")).toBeTruthy();
    await act(async () => { await vi.advanceTimersByTimeAsync(8100); });
    expect(screen.queryByText("Olmadı: Proje silinmiş")).toBeNull();
  });
});

describe("photoValuesOf", () => {
  it("önceki işin girdisini panel alanlarına çevirir; bozuk değerler atlanır", () => {
    const refOf = (id: string) => (id === "r1" ? { id: "r1", image: "/r1.png" } : undefined);
    expect(photoValuesOf({ mode: "batch", batchPrompts: ["Bir", 3, "", "İki"], characterId: "mira", characterIds: ["mira", "evliya", 1], referenceItemIds: ["r1", "yok"], aspectRatio: "9:16", sizePreset: "large", stylePackId: "noir", styleLock: true, improvePrompt: true, budgetUsd: 2, providerId: "fal:flux", fallbackProviderIds: ["openai:img"], agentModels: { "art-director": "claude-haiku-5-5" } }, refOf)).toEqual({
      prompts: ["Bir", "İki"], characterIds: ["mira", "evliya"], refs: [{ id: "r1", image: "/r1.png" }], aspect: "9:16", size: "large", style: "noir", styleLock: true, improve: true, count: 1, limit: "2", model: "fal:flux", backups: ["openai:img"], improveModel: "claude-haiku-5-5", styleChosen: true, lockChosen: true,
    });
    expect(photoValuesOf({ mode: "variations", prompt: "Tek", count: 3 }, refOf)).toMatchObject({ prompts: ["Tek"], count: 3, characterIds: [], refs: [], limit: "", model: "", improveModel: "" });
    const empty = photoValuesOf({ mode: "variations", prompt: "", aspectRatio: "4:3", sizePreset: "huge", batchPrompts: "x", agentModels: { "art-director": 5 } }, refOf);
    expect(empty).not.toHaveProperty("prompts");
    expect(empty).not.toHaveProperty("aspect");
    expect(empty).not.toHaveProperty("size");
    expect(empty).toMatchObject({ count: 1, styleLock: false, improve: false, improveModel: "" });
    expect(photoValuesOf({ mode: "single", aspectRatio: "16:9", sizePreset: "small" }, refOf)).toMatchObject({ aspect: "16:9", size: "small" });
    expect(photoValuesOf({ mode: "single", aspectRatio: "1:1", sizePreset: "medium" }, refOf)).toMatchObject({ aspect: "1:1", size: "medium" });
  });
});

describe("Welcome (01)", () => {
  it("beş örnek ve üç satır; örnekler projeyi taşır; fotoğraf örneği sayfada açılır", () => {
    const onPhotoExample = vi.fn(), onVideo = vi.fn(), onTool = vi.fn();
    renderIn(<Welcome project="p1" onPhotoExample={onPhotoExample} onVideo={onVideo} onTool={onTool} />);
    expect(screen.getByRole("heading", { name: "Ne yapmak istiyorsun?" }).dataset.part).toBe("baslik");
    const links = screen.getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(links).toEqual([
      "/?tool=video&source=topic&example=1&project=p1", "/?tool=photo&example=1&project=p1", "/?tool=character&project=p1", "/?tool=game-asset&example=1&project=p1", "/?tool=model3d&example=1&project=p1",
      "/?tool=video&source=footage&project=p1", "/?tool=video&source=youtube&project=p1", "/?tool=video&source=motion&project=p1",
    ]);
    const photo = screen.getByRole("link", { name: /Fotoğraf üret/ });
    expect(fireEvent.click(photo)).toBe(false);
    expect(onPhotoExample).toHaveBeenCalledTimes(1);
    // Yeni sekmede açma tuşuyla sayfa yerinde kalmaz, bağlantı çalışır.
    photo.addEventListener("click", (event) => event.preventDefault());
    fireEvent.click(photo, { metaKey: true });
    expect(onPhotoExample).toHaveBeenCalledTimes(1);
    for (const name of [/Bir konuyu videoya çevir/, "Kendi çekimlerimden Short yap", "YouTube videosundan Short çıkar", "Yazı ve grafikle film yap"]) expect(fireEvent.click(screen.getByRole("link", { name }))).toBe(false);
    expect(onVideo.mock.calls.flat()).toEqual(["topic", "footage", "youtube", "motion"]);
    for (const name of [/Karakter kur/, /Oyun ikonları üret/, /Bir nesneyi 3D yap/]) expect(fireEvent.click(screen.getByRole("link", { name }))).toBe(false);
    expect(onTool.mock.calls.flat()).toEqual(["character", "game-asset", "model3d"]);
    cleanup();
    renderIn(<Welcome onPhotoExample={onPhotoExample} onVideo={onVideo} onTool={onTool} />);
    expect(screen.getByRole("link", { name: /Karakter kur/ }).getAttribute("href")).toBe("/?tool=character");
  });
});

describe("StudioView", () => {
  const view = (over: Partial<Parameters<typeof StudioView>[0]> = {}) => renderIn(<StudioView projects={projects} characters={characters} feed={feed} {...over} />);

  it("feedUrl: süzgeç ve proje", () => {
    expect(feedUrl(undefined, "all")).toBe("/api/jobs/hub?feed=1&filter=all");
    expect(feedUrl("p 1", "done")).toBe("/api/jobs/hub?feed=1&filter=done&project=p+1");
    expect(feedUrl(undefined, "all", "game-asset")).toBe("/api/jobs/hub?feed=1&filter=all&type=game-asset");
  });

  const typeSelect = () => screen.getByLabelText("Tür") as HTMLSelectElement;
  const asked = () => calls("/api/jobs/hub?").map(([url]) => url);

  it("tür süzgeci akışı sunucudan yeniden ister, adreste durur; boş tür kendi cümlesini yazar, ilk açılışa dönmez", async () => {
    feed = feedData([item({ title: "Biten" })]);
    view({ project: "p1" });
    expect([...typeSelect().options].map((option) => option.textContent)).toEqual(["Hepsi", "Video", "Fotoğraf", "Karakter", "Oyun varlığı", "3D model"]);
    feed = feedData([], { empty: false });
    fireEvent.change(typeSelect(), { target: { value: "model3d" } });
    await waitFor(() => expect(screen.getByText("3D model türünde henüz iş yok.")).toBeTruthy());
    expect(asked()).toContain("/api/jobs/hub?feed=1&filter=all&project=p1&type=model3d");
    expect(window.location.search).toContain("type=model3d");
    fireEvent.click(screen.getByRole("button", { name: "Süren" }));
    await waitFor(() => expect(screen.getByText("3D model türünde bu duruma uyan iş yok.")).toBeTruthy());
    expect(asked()).toContain("/api/jobs/hub?feed=1&filter=running&project=p1&type=model3d");
    fireEvent.change(typeSelect(), { target: { value: "" } });
    await waitFor(() => expect(screen.getByText("Şu an süren iş yok.")).toBeTruthy());
    expect(window.location.search).not.toContain("type=");
  });

  it("adresten gelen tür seçili açılır; hiç işi olmayan projede de ilk açılış yerine boş tür görünür", () => {
    view({ type: "video" });
    expect(typeSelect().value).toBe("video");
    expect(screen.getByText("Video türünde henüz iş yok.")).toBeTruthy();
    expect(screen.queryByText("Ne yapmak istiyorsun?")).toBeNull();
  });

  it("başka türden iş başlayınca tür süzgeci kalkar; aynı türde kalır", async () => {
    replies["/api/projects/projesiz/works"] = () => json({ work: { id: "w9", projectId: "projesiz" } }, 201);
    feed = feedData([item({ id: "old", title: "Eski" })]);
    view({ tool: "photo", type: "photo" });
    const start = async (prompt: string) => {
      fireEvent.change(screen.getByLabelText("Ne görünsün?"), { target: { value: prompt } });
      await act(async () => fireEvent.click(screen.getByRole("button", { name: "Fotoğrafı üret" })));
    };
    await start("Gök");
    expect(typeSelect().value).toBe("photo");
    fireEvent.change(typeSelect(), { target: { value: "video" } });
    // Başka türün geçici kartı süzgeçte görünmez.
    expect(screen.queryByRole("article", { name: "Fotoğraf üret" })).toBeNull();
    await start("Gök 2");
    await waitFor(() => expect(typeSelect().value).toBe(""));
  });

  it("hiç iş yokken ilk açılış; fotoğraf örneği paneli tarifle açar, adres aracı taşır; panel kapanır", async () => {
    view();
    expect(screen.getByText("Ne yapmak istiyorsun?")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "İşleri süz" })).toBeNull();
    expect(screen.getByText("Projesiz çalışıyorsun")).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: /Fotoğraf üret/ }));
    await waitFor(() => expect((screen.getByLabelText("Ne görünsün?") as HTMLTextAreaElement).value).toBe("Ahşap bir masada kırmızı bir demlik, yumuşak gün ışığı"));
    expect(window.location.search).toBe("?tool=photo");
    expect(screen.getByRole("link", { name: "Fotoğraf" }).getAttribute("aria-current")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Paneli kapat" }));
    expect(screen.queryByRole("region", { name: "Fotoğraf üret" })).toBeNull();
    await waitFor(() => expect(window.location.search).toBe(""));
  });

  it("ilk açılıştaki video örneği konuyla, öteki başlangıçlar kendi kaynağıyla açılır", async () => {
    view({ project: "p1" });
    fireEvent.click(screen.getByRole("link", { name: /Bir konuyu videoya çevir/ }));
    await waitFor(() => expect((screen.getByLabelText("Ne anlatılsın?") as HTMLTextAreaElement).value).toBe("Gökyüzü neden mavi?"));
    await waitFor(() => expect(window.location.search).toBe("?tool=video&project=p1"));
    fireEvent.click(screen.getByRole("link", { name: "YouTube videosundan Short çıkar" }));
    await waitFor(() => expect(screen.getByLabelText("Videonun adresi")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Paneli kapat" }));
    expect(screen.queryByRole("region", { name: "Video yap" })).toBeNull();
  });

  it("akış görünürken sayfanın ekran okuyucuya okunan bir başlığı vardır; ilk açılışta başlık karşılamanınkidir", () => {
    feed = feedData([item({ id: "old" })]);
    renderIn(<StudioView projects={projects} characters={characters} feed={feed} />);
    expect(screen.getByRole("heading", { level: 1, name: "Stüdyo" })).toBeTruthy();
    cleanup();
    renderIn(<StudioView projects={projects} characters={characters} feed={feedData([])} />);
    expect(screen.queryByRole("heading", { level: 1, name: "Stüdyo" })).toBeNull();
  });

  it("video başlayınca sayfa değişmeden kart eklenir; konusuz video panelin adıyla görünür", async () => {
    replies["/api/episodes"] = () => json({ id: "v9", workId: "w9", projectId: "p1" });
    feed = feedData([item({ id: "old", title: "Eski" })]);
    view({ tool: "video", project: "p1" });
    fireEvent.change(screen.getByLabelText("Ne anlatılsın?"), { target: { value: "Galata Kulesi" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Senaryoyu yaz" })));
    await waitFor(() => expect(within(screen.getByRole("article", { name: "Galata Kulesi" })).getByText("Video, şimdi başladı")).toBeTruthy());
    expect(router.push).not.toHaveBeenCalled();
    replies["/api/episodes"] = () => json({ id: "v10" });
    fireEvent.click(screen.getByRole("radio", { name: "YouTube videosu" }));
    fireEvent.change(screen.getByLabelText("Videonun adresi"), { target: { value: "https://youtu.be/x" } });
    fireEvent.click(screen.getByRole("switch", { name: "Bu videoyu kullanma hakkım var" }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Videoyu incele" })));
    await waitFor(() => expect(screen.getByRole("article", { name: "Video yap" })).toBeTruthy());
  });

  it("dil sayfa yenilenmeden değişince akışı yeniden ister", async () => {
    const page = (locale: "tr" | "en") => <LocaleProvider locale={locale}><StudioView projects={projects} characters={characters} feed={feed} /></LocaleProvider>;
    const shown = render(page("tr"));
    const asked = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes("feed=1")).length;
    const before = asked();
    await act(async () => shown.rerender(page("en")));
    expect(asked()).toBe(before + 1);
  });

  it("aynı sayfaya yeni dolguyla gelen bağlantı paneli yeniden doldurur", async () => {
    const page = (over: object) => <LocaleProvider locale="tr"><StudioView projects={projects} characters={characters} feed={feed} {...over} /></LocaleProvider>;
    const shown = render(page({}));
    shown.rerender(page({ tool: "video", project: "p1", videoPrefill: { values: { topic: "Buna benzer" } } }));
    await waitFor(() => expect((screen.getByLabelText("Ne anlatılsın?") as HTMLTextAreaElement).value).toBe("Buna benzer"));
    shown.rerender(page({ tool: "photo", project: "p1", prefill: { values: { prompts: ["Demlik gibi"] } } }));
    await waitFor(() => expect((screen.getByLabelText("Ne görünsün?") as HTMLTextAreaElement).value).toBe("Demlik gibi"));
    // Sayfa yenilenince dolgu gelmez: panel olduğu gibi kalır.
    shown.rerender(page({ tool: "photo", project: "p1" }));
    expect((screen.getByLabelText("Ne görünsün?") as HTMLTextAreaElement).value).toBe("Demlik gibi");
  });

  it("ilk açılışın oyun ve 3D örnekleri paneli dolu açar", async () => {
    view();
    fireEvent.click(screen.getByRole("link", { name: /Oyun ikonları üret/ }));
    await waitFor(() => expect(screen.getByText("3 öğe")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Paneli kapat" }));
    cleanup();
    view();
    fireEvent.click(screen.getByRole("link", { name: /Bir nesneyi 3D yap/ }));
    await waitFor(() => expect((screen.getByLabelText("Hangi nesne?") as HTMLTextAreaElement).value).toBe("Yuvarlak oturaklı, üç ayaklı ahşap tabure"));
  });

  it("raydan beş araç da panelde açılır", () => {
    view({ project: "p1" });
    fireEvent.click(screen.getByRole("link", { name: "Video" }));
    expect(screen.getByRole("region", { name: "Video yap" })).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("link", { name: "Fotoğraf" }));
    expect(screen.getByRole("region", { name: "Fotoğraf üret" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Projeyi aç" }).getAttribute("href")).toBe("/projects/p1");
    fireEvent.click(screen.getByRole("link", { name: "Karakter" }));
    expect(screen.getByRole("region", { name: "Karakter kur" })).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: "Oyun varlığı" }));
    expect(screen.getByRole("region", { name: "Oyun varlığı üret" })).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: "3D model" }));
    expect(screen.getByRole("region", { name: "3D model yap" })).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
  });

  it("Üret sayfayı değiştirmeden kart ekler; kart akış gelince onun kaydıyla, biten iş resmiyle görünür", async () => {
    replies["/api/projects/p1/works"] = () => json({ work: { id: "w9", projectId: "p1", input: { prompt: "Kırmızı demlik" } } }, 201);
    feed = feedData([item({ id: "old", title: "Eski", card: "done" })]);
    let served = feedData([item({ id: "old", title: "Eski", card: "done" })]);
    replies["/api/jobs/hub?"] = () => json(served);
    view({ tool: "photo", project: "p1" });
    fireEvent.change(screen.getByLabelText("Ne görünsün?"), { target: { value: "Kırmızı demlik" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Fotoğrafı üret" })));
    // Akış henüz getirmedi: geçici kart "şimdi başladı" yazar.
    await waitFor(() => expect(screen.getByRole("article", { name: "Kırmızı demlik" })).toBeTruthy());
    expect(within(screen.getByRole("article", { name: "Kırmızı demlik" })).getByText("Fotoğraf, şimdi başladı")).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
    served = feedData([item({ id: "w9", title: "Kırmızı demlik", card: "done", outputs: [{ id: "g9", key: "k.png", media: "image" }] }), item({ id: "old", title: "Eski" })]);
    fireEvent.click(screen.getByRole("button", { name: "Biten" }));
    await waitFor(() => expect(screen.getByRole("link", { name: tr("common.output.open", { name: "Kırmızı demlik" }) })).toBeTruthy());
    expect(screen.getAllByRole("article", { name: "Kırmızı demlik" })).toHaveLength(1);
    expect(calls("/api/jobs/hub?").map(([url]) => url)).toContain("/api/jobs/hub?feed=1&filter=done&project=p1");
  });

  it("biten ya da onay süzgecindeyken başlayan iş süzgeci Hepsi'ye çevirir; süren süzgeci kalır", async () => {
    replies["/api/projects/projesiz/works"] = () => json({ work: { id: "w9", projectId: "projesiz" } }, 201);
    feed = feedData([item({ id: "old", title: "Eski" })]);
    view({ tool: "photo" });
    fireEvent.click(screen.getByRole("button", { name: "Onay bekleyen" }));
    fireEvent.change(screen.getByLabelText("Ne görünsün?"), { target: { value: "Gök" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Fotoğrafı üret" })));
    await waitFor(() => expect(screen.getByRole("button", { name: "Hepsi" }).getAttribute("aria-pressed")).toBe("true"));
    // Tarifsiz iş örneğin adıyla görünür.
    expect(screen.getByRole("article", { name: "Fotoğraf üret" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Süren" }));
    fireEvent.change(screen.getByLabelText("Ne görünsün?"), { target: { value: "Gök 2" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Fotoğrafı üret" })));
    await waitFor(() => expect(calls("/api/projects/projesiz/works")).toHaveLength(2));
    expect(screen.getByRole("button", { name: "Süren" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("proje değişince akış o projeyle okunur; akış alınamazsa uyarı; karakter işi değişince sayfa yenilenir", async () => {
    feed = feedData([item({ id: "c1", kind: "character", card: "running", title: "Mira" })]);
    view();
    fireEvent.click(screen.getByRole("button", { name: /Projesiz çalışıyorsun/ }));
    fireEvent.click(screen.getByRole("option", { name: /Gökyüzü/ }));
    await waitFor(() => expect(calls("/api/jobs/hub?").map(([url]) => url)).toContain("/api/jobs/hub?feed=1&filter=all&project=p2"));
    await waitFor(() => expect(window.location.search).toBe("?project=p2"));
    feed = feedData([item({ id: "c1", kind: "character", card: "waiting", gate: "views", title: "Mira" })]);
    fireEvent.click(screen.getByRole("button", { name: "Süren" }));
    await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1));
    replies["/api/jobs/hub?"] = () => json({}, 500);
    fireEvent.click(screen.getByRole("button", { name: "Hepsi" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("İşler alınamadı. Birazdan yeniden denenecek."));
  });

  it("süren iş varken 2,5 saniyede bir yoklar; gizli sekmede yoklamaz, görünür olunca hemen yoklar", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    feed = feedData([item({ card: "running", title: "Süren" })]);
    view();
    expect(calls("/api/jobs/hub?")).toHaveLength(0);
    await act(async () => { vi.advanceTimersByTime(2500); });
    expect(calls("/api/jobs/hub?")).toHaveLength(1);
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    await act(async () => { vi.advanceTimersByTime(2500); });
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(calls("/api/jobs/hub?")).toHaveLength(1);
    Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(calls("/api/jobs/hub?")).toHaveLength(2);
  });

  it("bitmemiş okuma varken yeni yoklama başlamaz", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    let open!: (value: Response) => void;
    replies["/api/jobs/hub?"] = () => new Promise<Response>((resolve) => { open = resolve; });
    feed = feedData([item({ card: "running", title: "Süren" })]);
    view();
    await act(async () => { vi.advanceTimersByTime(2500); });
    await act(async () => { vi.advanceTimersByTime(2500); });
    expect(calls("/api/jobs/hub?")).toHaveLength(1);
    await act(async () => { open(json(feed)); });
    await act(async () => { vi.advanceTimersByTime(2500); });
    expect(calls("/api/jobs/hub?")).toHaveLength(2);
  });

  it("dolguyla açılan sayfa adresi dolgu uygulanınca temizler", async () => {
    window.history.replaceState(null, "", "/?tool=photo&project=p1&example=1");
    view({ tool: "photo", project: "p1", prefill: { values: { prompts: ["Örnek"] } } });
    await waitFor(() => expect((screen.getByLabelText("Ne görünsün?") as HTMLTextAreaElement).value).toBe("Örnek"));
    await waitFor(() => expect(window.location.search).toBe("?tool=photo&project=p1"));
  });

  const rail = (name: string) => fireEvent.click(screen.getByRole("link", { name }));
  const textOf = (label: string) => (screen.getByLabelText(label) as HTMLTextAreaElement).value;

  it("konusu boşaltılmış dolguda imleç konu alanındadır", async () => {
    view({ tool: "video", project: "p1", videoPrefill: { values: { topic: "", series: "Bilim" } } });
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Ne anlatılsın?")));
    expect(textOf("Ne anlatılsın?")).toBe("");
  });

  it("uygulanan dolgu panel kapanıp açılınca yazılan metnin üstüne yeniden yazılmaz", async () => {
    view({ tool: "video", project: "p1", videoPrefill: { values: { topic: "Örnek konu" } } });
    await waitFor(() => expect(textOf("Ne anlatılsın?")).toBe("Örnek konu"));
    fireEvent.change(screen.getByLabelText("Ne anlatılsın?"), { target: { value: "Benim konum" } });
    rail("Fotoğraf");
    rail("Video");
    await waitFor(() => expect(textOf("Ne anlatılsın?")).toBe("Benim konum"));
    cleanup();
    view({ tool: "photo", project: "p1", prefill: { values: { prompts: ["Örnek tarif"] } } });
    await waitFor(() => expect(textOf("Ne görünsün?")).toBe("Örnek tarif"));
    fireEvent.change(screen.getByLabelText("Ne görünsün?"), { target: { value: "Benim tarifim" } });
    rail("Video");
    rail("Fotoğraf");
    await waitFor(() => expect(textOf("Ne görünsün?")).toBe("Benim tarifim"));
  });

  it("adres null durumla yazılır (yönlendirici de güncellensin), ilk kuruluşta hiç yazılmaz", async () => {
    window.history.replaceState({ __NA: true }, "", "/?tool=photo&project=p1");
    const replace = vi.spyOn(window.history, "replaceState");
    view({ tool: "photo", project: "p1" });
    await act(async () => {});
    expect(replace).not.toHaveBeenCalled();
    rail("Video");
    cleanup();
    view({ tool: "photo", project: "p1", prefill: { values: { prompts: ["Örnek"] } } });
    await waitFor(() => expect(replace).toHaveBeenCalledTimes(2));
    cleanup();
    view({ tool: "video", project: "p1", videoPrefill: { values: { topic: "Örnek" } } });
    await waitFor(() => expect(replace).toHaveBeenCalledTimes(3));
    expect(replace.mock.calls.map(([state]) => state)).toEqual([null, null, null]);
    replace.mockRestore();
  });

  it("işi olan projede süzgeç görünür; boş süzgeç ilk açılışa dönmez", async () => {
    feed = feedData([item({ title: "Biten" })]);
    view({ project: "p1" });
    expect(screen.getByRole("group", { name: "İşleri süz" })).toBeTruthy();
    feed = feedData([], { empty: false });
    fireEvent.click(screen.getByRole("button", { name: "Süren" }));
    await waitFor(() => expect(screen.getByText("Şu an süren iş yok.")).toBeTruthy());
    expect(screen.queryByText("Ne yapmak istiyorsun?")).toBeNull();
  });

  it("kart eylemi akışı yeniden okur; kapanan sayfadaki yarım okuma hata yazmaz", async () => {
    replies["/api/projects/p1/works"] = () => json({ work: {} });
    feed = feedData([item({ card: "error", title: "Hatalı" })]);
    const { unmount } = view();
    fireEvent.click(screen.getByRole("button", { name: "Tekrar dene" }));
    await waitFor(() => expect(calls("/api/jobs/hub?")).toHaveLength(1));
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    cleanup();
    let aborted = false;
    replies["/api/jobs/hub?"] = (init) => new Promise<Response>((_, reject) => {
      init!.signal!.addEventListener("abort", () => { aborted = true; reject(new DOMException("aborted", "AbortError")); });
    });
    feed = feedData([item({ card: "running", title: "Süren" })]);
    const second = view();
    await act(async () => { vi.advanceTimersByTime(2500); });
    second.unmount();
    await act(async () => {});
    expect(aborted).toBe(true);
    unmount();
  });
});
