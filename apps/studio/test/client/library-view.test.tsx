// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LibraryView, videoHrefFor } from "../../src/app/library/library-view.tsx";
import type { LibraryData, LibraryEntry, LibraryQuery } from "../../src/lib/library-types.ts";
import { LocaleProvider } from "../../src/app/locale-provider.tsx";
import { en, json, renderIn, tr } from "./fixtures.tsx";

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const photo = (id: string, over: Partial<LibraryEntry> = {}): LibraryEntry => ({
  uid: id, type: "item", kind: "photo", id, title: `Foto ${id}`, at: "2026-12-20T10:00:00Z", image: `/api/assets/gallery/blobs/${id}.png`,
  href: `/library/${id}`, projects: [], link: { type: "item", id }, download: { href: `/api/assets/gallery/blobs/${id}.png`, name: `Foto ${id}.png` },
  media: "image", usable: true, ...over,
});
const video = (id: string, over: Partial<LibraryEntry> = {}): LibraryEntry => ({
  uid: `video~${id}`, type: "video", kind: "video", id, title: `Video ${id}`, at: "2026-12-21T10:00:00Z", href: `/videos/${id}`, projects: ["p1"],
  link: { type: "work", id: `w-${id}` }, download: { href: `/api/episodes/${id}/video?download`, name: `Video ${id}.mp4` }, usable: false,
  remove: { id: `w-${id}`, projectId: "p1" }, ...over,
});
const character = (id: string, over: Partial<LibraryEntry> = {}): LibraryEntry => ({
  uid: `character~${id}`, type: "character", kind: "character", id, title: id, at: "2026-12-19T10:00:00Z", href: `/characters/${id}`,
  projects: ["p1", "p2"], link: { type: "character", id }, usable: true, video: `lib-${id}`, ...over,
});
const options = { projects: [{ id: "p1", name: "Gökyüzü" }, { id: "p2", name: "Portre" }], characters: [{ id: "mira", name: "Mira" }], styles: ["ink"], series: ["Bilim"] };
const data = (entries: LibraryEntry[], over: Partial<LibraryData> = {}): LibraryData => ({ entries, next: null, total: entries.length, options, ...over });
const base: LibraryQuery = { kind: "all", sort: "new" };

const pick = (name: string, extra: { shiftKey?: boolean } = {}) => fireEvent.click(screen.getByRole("button", { name: tr("common.output.pick", { name }) }), extra);
const bar = () => screen.getByText((_, node) => node?.getAttribute("data-part") === "secim-cubugu");

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn(async () => json({}));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  router.push.mockClear();
  router.replace.mockClear();
});

describe("Kütüphane (15)", () => {
  it("başlık, altı çip, proje ve sıralama; kartlarda tür ve proje satırı; çip ve seçimler adresi değiştirir", () => {
    renderIn(<LibraryView data={data([video("a"), photo("b", { projects: ["p1", "p2"] }), character("mira", { projects: ["gizli"] }), photo("c", { title: "", projects: ["p1"], contain: true })])} query={base} />);
    expect(screen.getByRole("heading", { name: tr("library-view.title") })).toBeTruthy();
    expect(screen.getByText("Video a").nextSibling?.textContent).toBe("Video, Gökyüzü");
    expect(screen.getByText("Foto b").nextSibling?.textContent).toBe("Fotoğraf, 2 projede");
    // Listede adı olmayan (gizli) proje sayılmaz.
    expect(screen.getByText("mira").nextSibling?.textContent).toBe("Karakter, projesiz");
    expect(screen.getByText(tr("library-view.untitled"))).toBeTruthy();
    const kinds = within(screen.getByRole("group", { name: tr("library-view.kinds") })).getAllByRole("button");
    expect(kinds.map((button) => button.textContent)).toEqual(["Hepsi", "Video", "Fotoğraf", "Karakter", "Oyun varlığı", "3D model"]);
    expect(kinds[0]!.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(kinds[1]!);
    expect(router.push).toHaveBeenLastCalledWith("/library?kind=video", { scroll: false });
    fireEvent.change(screen.getByLabelText(tr("library-view.project")), { target: { value: "none" } });
    expect(router.push).toHaveBeenLastCalledWith("/library?project=none", { scroll: false });
    fireEvent.change(screen.getByLabelText(tr("library-view.project")), { target: { value: "" } });
    expect(router.push).toHaveBeenLastCalledWith("/library", { scroll: false });
    fireEvent.change(screen.getByLabelText(tr("library-view.sort")), { target: { value: "name" } });
    expect(router.push).toHaveBeenLastCalledWith("/library?sort=name", { scroll: false });
    // Video kartının menüsü: indir ve sil.
    fireEvent.click(screen.getAllByRole("button", { name: tr("common.more") })[0]!);
    expect(screen.getByRole("menuitem", { name: tr("library-view.download") }).getAttribute("href")).toBe("/api/episodes/a/video?download");
  });

  it("arama yazmayı bekleyip adresi değiştirir; aynı arama adrese yazılmaz", () => {
    vi.useFakeTimers();
    renderIn(<LibraryView data={data([photo("a")])} query={{ ...base, q: "demlik" }} />);
    const box = screen.getByRole("searchbox", { name: tr("library-view.search") });
    act(() => { vi.advanceTimersByTime(400); });
    expect(router.replace).not.toHaveBeenCalled();
    fireEvent.change(box, { target: { value: " kupa " } });
    act(() => { vi.advanceTimersByTime(400); });
    expect(router.replace).toHaveBeenLastCalledWith("/library?q=kupa", { scroll: false });
    fireEvent.change(box, { target: { value: "" } });
    act(() => { vi.advanceTimersByTime(400); });
    expect(router.replace).toHaveBeenLastCalledWith("/library", { scroll: false });
  });

  it("boş kütüphane Stüdyo'yu önerir; süzgeçte sonuç yoksa süzgeçleri temizletir", () => {
    const view = renderIn(<LibraryView data={data([])} query={base} />);
    expect(screen.getByText(tr("library-view.empty"))).toBeTruthy();
    expect(screen.getByRole("link", { name: tr("library-view.emptyAction") }).getAttribute("href")).toBe("/");
    view.unmount();
    renderIn(<LibraryView data={data([])} query={{ ...base, kind: "photo" }} />);
    expect(screen.getByRole("link", { name: tr("library-view.filter.clear") }).getAttribute("href")).toBe("/library");
  });

  it("seçim: kutu, Shift ile aralık seçme ve bırakma, Vazgeç; seçim süzgeç değişince kalır", () => {
    const entries = [photo("a"), photo("b"), photo("c"), photo("d")];
    const view = renderIn(<LibraryView data={data(entries)} query={base} />);
    expect(screen.queryByText(tr("library-view.selected", { n: 1 }))).toBeNull();
    pick("Foto a");
    pick("Foto c", { shiftKey: true });
    expect(screen.getByText(tr("library-view.selected", { n: 3 }))).toBeTruthy();
    pick("Foto b");
    expect(screen.getByText(tr("library-view.selected", { n: 2 }))).toBeTruthy();
    // Son tıklanan (b) bırakıldı: Shift ile d'ye kadar hepsi bırakılır.
    pick("Foto d", { shiftKey: true });
    expect(screen.getByText(tr("library-view.selected", { n: 1 }))).toBeTruthy();
    view.rerender(<LocaleProvider locale="tr"><LibraryView data={data([photo("x")])} query={{ ...base, kind: "photo" }} /></LocaleProvider>);
    expect(screen.getByText(tr("library-view.selected", { n: 1 }))).toBeTruthy();
    fireEvent.click(within(bar()).getByRole("button", { name: tr("library-view.cancel") }));
    expect(screen.queryByText((_, node) => node?.getAttribute("data-part") === "secim-cubugu")).toBeNull();
  });

  it("kaydırınca sonraki sayfayı imleçle ekler; aynı kart iki kez gelmez; hata bildirimde", async () => {
    let seen: ((entries: { isIntersecting: boolean }[]) => void) | undefined;
    const observe = vi.fn();
    vi.stubGlobal("IntersectionObserver", class { constructor(callback: typeof seen) { seen = callback; } observe = observe; unobserve = vi.fn(); disconnect = vi.fn(); });
    fetchMock.mockResolvedValueOnce(json(data([photo("b"), photo("c")], { next: "2026:c" })));
    renderIn(<LibraryView data={data([photo("a"), photo("b")], { next: "2026:b" })} query={{ ...base, kind: "photo" }} />);
    expect(observe).toHaveBeenCalled();
    act(() => seen!([{ isIntersecting: false }]));
    expect(fetchMock).not.toHaveBeenCalled();
    act(() => { seen!([{ isIntersecting: true }]); seen!([{ isIntersecting: true }]); });
    await waitFor(() => expect(screen.getByText("Foto c")).toBeTruthy());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith("/api/gallery?kind=photo&view=library&cursor=2026%3Ab");
    expect(screen.getAllByText("Foto b")).toHaveLength(1);
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: "kapalı" }), { status: 500 }));
    fireEvent.click(screen.getByRole("button", { name: tr("library-view.more") }));
    await waitFor(() => expect(screen.getByText(tr("library-view.loadFailed", { reason: "kapalı" }))).toBeTruthy());
  });

  it("'Daha fazla göster' klavyeyle de yükler; yüklenirken ikinci istek gitmez", async () => {
    let finish: (value: Response) => void = () => {};
    fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => { finish = resolve; }));
    renderIn(<LibraryView data={data([photo("a")], { next: "x:a" })} query={base} />);
    const more = screen.getByRole("button", { name: tr("library-view.more") });
    fireEvent.click(more);
    fireEvent.click(screen.getByRole("button", { name: tr("library-view.loading") }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    finish(json(data([photo("b")])));
    await waitFor(() => expect(screen.getByText("Foto b")).toBeTruthy());
    expect(screen.queryByRole("button", { name: tr("library-view.more") })).toBeNull();
  });

  it("projeye bağla: kısmî bağ, yeni proje, kaydet, kartı yerinde güncelleme ve geri al", async () => {
    renderIn(<LibraryView data={data([photo("a", { projects: ["p1"] }), photo("b"), video("old", { link: undefined, projects: [] })])} query={base} />);
    pick("Foto a");
    pick("Foto b");
    pick("Video old");
    fireEvent.click(within(bar()).getByRole("button", { name: tr("library-view.link") }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(tr("library-view.link.cannot", { n: 1 }))).toBeTruthy();
    const sky = within(dialog).getByRole("checkbox", { name: /Gökyüzü/ });
    const portrait = within(dialog).getByRole("checkbox", { name: /Portre/ });
    expect(sky.getAttribute("aria-checked")).toBe("mixed");
    expect(within(dialog).getByText(tr("library-view.link.partial", { k: 1, n: 2 }))).toBeTruthy();
    expect(portrait.getAttribute("aria-checked")).toBe("false");
    const save = within(dialog).getByRole("button", { name: tr("library-view.link.save") });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(portrait);
    expect(portrait.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(portrait);
    expect(portrait.getAttribute("aria-checked")).toBe("false");
    expect((save as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(sky);
    expect(sky.getAttribute("aria-checked")).toBe("true");
    // Yeni proje: açılır, listeye eklenir ve seçili gelir; boş ad gönderilmez.
    fetchMock.mockResolvedValueOnce(json({ project: { id: "p3", name: "Kupa" } }, 201));
    const name = within(dialog).getByRole("textbox", { name: tr("library-view.link.newName") });
    fireEvent.keyDown(name, { key: "Enter" });
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.change(name, { target: { value: " Kupa " } });
    fireEvent.keyDown(name, { key: "a" });
    fireEvent.keyDown(name, { key: "Enter" });
    await waitFor(() => expect(within(dialog).getByRole("checkbox", { name: /Kupa/ }).getAttribute("aria-checked")).toBe("true"));
    expect(fetchMock).toHaveBeenLastCalledWith("/api/projects", expect.objectContaining({ method: "POST", body: JSON.stringify({ name: "Kupa" }) }));
    fetchMock.mockResolvedValueOnce(json({ ok: true, projects: [{ type: "item", id: "a", projects: ["p1", "p3"] }, { type: "item", id: "b", projects: ["p1", "p3"] }] }));
    fireEvent.click(save);
    await waitFor(() => expect(screen.getByText(tr("library-view.link.done"))).toBeTruthy());
    expect(JSON.parse(fetchMock.mock.calls.at(-1)![1].body)).toEqual({ targets: [{ type: "item", id: "a" }, { type: "item", id: "b" }], add: ["p1", "p3"] });
    expect(screen.getByText("Foto a").nextSibling?.textContent).toBe("Fotoğraf, 2 projede");
    // Geri al: önceden p1'de olmayan b'den p1, ikisinden p3 kalkar.
    fetchMock.mockImplementation(async () => json({ ok: true, projects: [{ type: "item", id: "a", projects: ["p1"] }, { type: "item", id: "b", projects: [] }] }));
    fireEvent.click(screen.getByRole("button", { name: tr("library-view.link.undo") }));
    await waitFor(() => expect(document.body.textContent).toContain(tr("library-view.link.undone")));
    const undo = fetchMock.mock.calls.slice(-2).map((call) => JSON.parse(call[1].body));
    expect(undo).toEqual(expect.arrayContaining([{ targets: [{ type: "item", id: "a" }], remove: ["p3"] }, { targets: [{ type: "item", id: "b" }], remove: ["p1", "p3"] }]));
    expect(screen.getByText("Foto b").nextSibling?.textContent).toBe("Fotoğraf, projesiz");
  });

  it("bağlama ve geri alma hataları; proje açılamazsa; hiç proje yoksa; çıkarma geri alınca eklenir", async () => {
    renderIn(<LibraryView data={data([photo("a", { projects: ["p1"] })], { options: { ...options, projects: [] } })} query={base} />);
    pick("Foto a");
    fireEvent.click(within(bar()).getByRole("button", { name: tr("library-view.link") }));
    expect(screen.getByText(tr("library-view.link.none"))).toBeTruthy();
    fetchMock.mockResolvedValueOnce(new Response("ad gerekli", { status: 400 }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "X" } });
    fireEvent.click(screen.getByRole("button", { name: tr("library-view.link.create") }));
    await waitFor(() => expect(screen.getByText(tr("library-view.link.createFailed", { reason: "ad gerekli" }))).toBeTruthy());
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: tr("library-view.cancel") }));
    cleanup();

    renderIn(<LibraryView data={data([photo("a", { projects: ["p1"] })])} query={base} />);
    pick("Foto a");
    fireEvent.click(within(bar()).getByRole("button", { name: tr("library-view.link") }));
    const sky = screen.getByRole("checkbox", { name: /Gökyüzü/ });
    expect(sky.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(sky);
    fetchMock.mockResolvedValueOnce(new Response("", { status: 409 }));
    fireEvent.click(screen.getByRole("button", { name: tr("library-view.link.save") }));
    await waitFor(() => expect(screen.getByText(tr("library-view.link.failed", { reason: "409" }))).toBeTruthy());
    fetchMock.mockResolvedValueOnce(json({ ok: true, projects: [{ type: "item", id: "a", projects: [] }] }));
    fireEvent.click(screen.getByRole("button", { name: tr("library-view.link.save") }));
    await waitFor(() => expect(screen.getByText(tr("library-view.link.done"))).toBeTruthy());
    expect(JSON.parse(fetchMock.mock.calls.at(-1)![1].body)).toEqual({ targets: [{ type: "item", id: "a" }], remove: ["p1"] });
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: "meşgul" }), { status: 409 }));
    fireEvent.click(screen.getByRole("button", { name: tr("library-view.link.undo") }));
    await waitFor(() => expect(screen.getByText(tr("library-view.link.failed", { reason: "meşgul" }))).toBeTruthy());
    expect(JSON.parse(fetchMock.mock.calls.at(-1)![1].body)).toEqual({ targets: [{ type: "item", id: "a" }], add: ["p1"] });
  });

  it("indir: tek dosya doğrudan iner, çok seçim önce denetlenip ZIP olur; hata ve sınır bildirimde", async () => {
    const clicks: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { clicks.push(`${this.getAttribute("href")}|${this.download}`); });
    renderIn(<LibraryView data={data([photo("a"), character("mira")])} query={base} />);
    pick("Foto a");
    fireEvent.click(within(bar()).getByRole("button", { name: tr("library-view.download") }));
    await waitFor(() => expect(clicks).toEqual(["/api/assets/gallery/blobs/a.png|Foto a.png"]));
    pick("mira");
    fetchMock.mockResolvedValueOnce(new Response("İndirme çok büyük", { status: 413 }));
    fireEvent.click(within(bar()).getByRole("button", { name: tr("library-view.download") }));
    await waitFor(() => expect(screen.getByText(tr("library-view.download.failed", { reason: "İndirme çok büyük" }))).toBeTruthy());
    expect(fetchMock).toHaveBeenLastCalledWith("/api/gallery/zip?ids=a%2Ccharacter~mira&check=1");
    fetchMock.mockResolvedValueOnce(json({ ok: true }));
    fireEvent.click(within(bar()).getByRole("button", { name: tr("library-view.download") }));
    await waitFor(() => expect(clicks.at(-1)).toBe("/api/gallery/zip?ids=a%2Ccharacter~mira|"));
    cleanup();
    const many = Array.from({ length: 201 }, (_, i) => photo(`p${i}`));
    renderIn(<LibraryView data={data(many)} query={base} />);
    pick("Foto p0");
    pick("Foto p200", { shiftKey: true });
    fireEvent.click(within(bar()).getByRole("button", { name: tr("library-view.download") }));
    expect(screen.getByText(tr("library-view.download.tooMany", { n: 200 }))).toBeTruthy();
  });

  it("videoda kullan: kullanılamayanı söyleyip dışarıda bırakır; hiç uygun yoksa söyler", () => {
    renderIn(<LibraryView data={data([photo("a"), video("v"), character("mira")])} query={{ ...base, project: "p1" }} />);
    pick("Video v");
    fireEvent.click(within(bar()).getByRole("button", { name: tr("library-view.useInVideo") }));
    expect(screen.getByText(tr("library-view.video.none"))).toBeTruthy();
    pick("Foto a");
    fireEvent.click(within(bar()).getByRole("button", { name: tr("library-view.useInVideo") }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(tr("library-view.video.skipped", { n: 1 }))).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: tr("library-view.cancel") }));
    pick("Video v");
    fireEvent.click(within(bar()).getByRole("button", { name: tr("library-view.useInVideo") }));
    expect(router.push).toHaveBeenLastCalledWith("/?tool=video&project=p1&refs=a");
    pick("Video v");
    fireEvent.click(within(bar()).getByRole("button", { name: tr("library-view.useInVideo") }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: tr("library-view.video.go") }));
    expect(router.push).toHaveBeenLastCalledWith("/?tool=video&project=p1&refs=a");
  });

  it("videoHrefFor: karakter varsa konulu video, yoksa resimle; proje yalnız gerçek projede", () => {
    expect(videoHrefFor([video("v")], undefined)).toBeUndefined();
    expect(videoHrefFor([photo("a"), character("mira"), character("eski", { video: undefined })], undefined)).toBe("/?tool=video&refs=a&characters=mira%2Ceski");
    expect(videoHrefFor([character("eski", { video: undefined })], "p1")).toBe("/?tool=video&project=p1&characters=eski");
  });

  it("video silme: sorar, siler ve karttan kaldırır; hata bildirimde", async () => {
    renderIn(<LibraryView data={data([video("v", { title: "" }), photo("a")])} query={base} />);
    pick(tr("library-view.untitled"));
    const open = () => {
      fireEvent.click(screen.getAllByRole("button", { name: tr("common.more") })[0]!);
      fireEvent.click(screen.getByRole("menuitem", { name: tr("library-view.delete") }));
    };
    open();
    expect(screen.getByText(tr("library-view.delete.sub", { name: tr("library-view.untitled") }))).toBeTruthy();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: tr("library-view.cancel") }));
    open();
    fetchMock.mockResolvedValueOnce(new Response("", { status: 500 }));
    fireEvent.click(screen.getByRole("button", { name: tr("library-view.delete.confirm") }));
    await waitFor(() => expect(screen.getByText(tr("library-view.delete.failed", { reason: "500" }))).toBeTruthy());
    fetchMock.mockResolvedValueOnce(json({ results: [{ ok: false, error: "çalışıyor" }] }));
    fireEvent.click(screen.getByRole("button", { name: tr("library-view.delete.confirm") }));
    await waitFor(() => expect(screen.getByText(tr("library-view.delete.failed", { reason: "çalışıyor" }))).toBeTruthy());
    fetchMock.mockResolvedValueOnce(json({ results: [{ ok: true }] }));
    fireEvent.click(screen.getByRole("button", { name: tr("library-view.delete.confirm") }));
    await waitFor(() => expect(screen.getByText(tr("library-view.delete.done"))).toBeTruthy());
    expect(JSON.parse(fetchMock.mock.calls.at(-1)![1].body)).toEqual({ items: [{ id: "w-v", projectId: "p1" }], done: true });
    expect(screen.queryByText(tr("library-view.untitled"))).toBeNull();
    expect(screen.queryByText((_, node) => node?.getAttribute("data-part") === "secim-cubugu")).toBeNull();
  });

  it("Süz: stil penceresinde yalnız Kütüphane'de geçen stiller; paket olmayan kayıtlı değerler de seçilir", () => {
    const styles = ["auto", "custom", "eski-stil", "noir"];
    renderIn(<LibraryView data={data([photo("a")], { options: { ...options, styles } })} query={{ ...base, style: "pixel" }} />);
    fireEvent.click(screen.getByRole("button", { name: tr("library-view.filterCount", { n: 1 }) }));
    const style = () => screen.getByRole("group", { name: tr("library-view.filter.style") });
    const open = () => fireEvent.click(within(style()).getByRole("button", { name: tr("tools.style.change") }));
    // Adresteki stil listede olmasa da görünür.
    expect(within(style()).getByText("Piksel (8-bit)")).toBeTruthy();
    open();
    const cards = () => [...document.querySelectorAll("[data-style-option]")].map((card) => card.textContent);
    expect(cards()).toEqual([tr("common.auto"), tr("tools.style.custom"), "eski-stil", "Kara film (noir)", "Piksel (8-bit)"]);
    // İçinde stil olmayan grubun düğmesi gösterilmez.
    const chips = [...document.querySelectorAll('[data-part="stil-suzgeci"] button')].map((chip) => chip.textContent);
    expect(chips).toEqual([tr("tools.style.all"), tr("tools.style.group.line"), tr("tools.style.group.future")]);
    fireEvent.doubleClick(screen.getByRole("button", { name: "Kara film (noir)" }));
    expect(within(style()).getByText("Kara film (noir)")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: tr("library-view.filter.apply") }));
    expect(router.push).toHaveBeenLastCalledWith("/library?style=noir", { scroll: false });
  });

  it("Süz: karakter, stil, seri, tarih, yüklenenler ve görünümler adrese yazılır; temizle hepsini kaldırır; İngilizce", () => {
    const view = renderIn(<LibraryView data={data([photo("a")])} query={{ ...base, style: "ink" }} />);
    fireEvent.click(screen.getByRole("button", { name: tr("library-view.filterCount", { n: 1 }) }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(tr("library-view.filter.character")), { target: { value: "mira" } });
    // Stil, aynı stil penceresinden: süzgeç kaldırılır.
    fireEvent.click(within(within(dialog).getByRole("group", { name: tr("library-view.filter.style") })).getByRole("button", { name: tr("tools.style.change") }));
    fireEvent.click(screen.getByRole("button", { name: tr("tools.style.useAny") }));
    expect(within(dialog).getByText(tr("tools.style.any"))).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText(tr("library-view.filter.series")), { target: { value: "-" } });
    fireEvent.change(within(dialog).getByLabelText(tr("library-view.filter.from")), { target: { value: "2026-12-01" } });
    fireEvent.change(within(dialog).getByLabelText(tr("library-view.filter.to")), { target: { value: "2026-12-31" } });
    fireEvent.click(within(dialog).getByLabelText(tr("library-view.filter.uploads")));
    fireEvent.click(within(dialog).getByLabelText(tr("library-view.filter.uploads")));
    fireEvent.click(within(dialog).getByLabelText(tr("library-view.filter.uploads")));
    fireEvent.click(within(dialog).getByLabelText(tr("library-view.filter.views")));
    fireEvent.click(within(dialog).getByLabelText(tr("library-view.filter.views")));
    fireEvent.click(within(dialog).getByRole("button", { name: tr("library-view.filter.apply") }));
    expect(router.push).toHaveBeenLastCalledWith("/library?character=mira&series=-&from=2026-12-01&to=2026-12-31&uploads=1", { scroll: false });
    view.rerender(<LocaleProvider locale="tr"><LibraryView data={data([photo("a")], { options: { ...options, series: [] } })} query={{ ...base, uploads: true, views: true }} /></LocaleProvider>);
    fireEvent.click(screen.getByRole("button", { name: tr("library-view.filterCount", { n: 2 }) }));
    expect(screen.queryByLabelText(tr("library-view.filter.series"))).toBeNull();
    fireEvent.change(screen.getByLabelText(tr("library-view.filter.from")), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: tr("library-view.filter.clear") }));
    expect(router.push).toHaveBeenLastCalledWith("/library", { scroll: false });
    fireEvent.click(screen.getByRole("button", { name: tr("library-view.filterCount", { n: 2 }) }));
    fireEvent.click(screen.getByRole("button", { name: tr("common.close") }));
    expect(screen.queryByRole("dialog")).toBeNull();
    cleanup();
    renderIn(<LibraryView data={data([photo("a")])} query={{ ...base, series: "Bilim" }} />, "en");
    expect(screen.getByRole("heading", { name: en("library-view.title") })).toBeTruthy();
    expect(screen.getByText("Photo, no project")).toBeTruthy();
  });

  it("3D modelde resim yerine yazı; bildirim kendiliğinden kapanır; pencereler Kapat ile kapanır", () => {
    vi.useFakeTimers();
    renderIn(<LibraryView data={data([photo("m", { kind: "model3d", image: undefined, title: "Tabure" }), video("v"), photo("a")])} query={base} />);
    expect(screen.getAllByText(tr("library-view.model3d")).length).toBeGreaterThan(1);
    pick("Video v");
    fireEvent.click(within(bar()).getByRole("button", { name: tr("library-view.useInVideo") }));
    expect(screen.getByText(tr("library-view.video.none"))).toBeTruthy();
    act(() => { vi.advanceTimersByTime(9000); });
    expect(screen.queryByText(tr("library-view.video.none"))).toBeNull();
    pick("Foto a");
    fireEvent.click(within(bar()).getByRole("button", { name: tr("library-view.useInVideo") }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: tr("common.close") }));
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: tr("common.more") })[0]!);
    fireEvent.click(screen.getByRole("menuitem", { name: tr("library-view.delete") }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: tr("common.close") }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("zaten bağlı öğe geri almaya girmez; hata gövdesinde neden yoksa durum kodu yazılır", async () => {
    renderIn(<LibraryView data={data([photo("a", { projects: ["p1"] }), photo("b")])} query={base} />);
    pick("Foto a");
    pick("Foto b");
    fireEvent.click(within(bar()).getByRole("button", { name: tr("library-view.link") }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Gökyüzü/ }));
    fetchMock.mockResolvedValueOnce(json({ ok: true, projects: [{ type: "item", id: "b", projects: ["p1"] }] }));
    fireEvent.click(screen.getByRole("button", { name: tr("library-view.link.save") }));
    await waitFor(() => expect(screen.getByText(tr("library-view.link.done"))).toBeTruthy());
    fetchMock.mockResolvedValueOnce(json({}, 502));
    fireEvent.click(screen.getByRole("button", { name: tr("library-view.link.undo") }));
    await waitFor(() => expect(screen.getByText(tr("library-view.link.failed", { reason: "502" }))).toBeTruthy());
    expect(JSON.parse(fetchMock.mock.calls.at(-1)![1].body)).toEqual({ targets: [{ type: "item", id: "b" }], remove: ["p1"] });
  });

  it("yeni ilk sayfa gelince liste baştan kurulur", () => {
    const view = renderIn(<LibraryView data={data([photo("a")])} query={base} />);
    view.rerender(<LocaleProvider locale="tr"><LibraryView data={data([photo("z")])} query={base} /></LocaleProvider>);
    expect(screen.queryByText("Foto a")).toBeNull();
    expect(screen.getByText("Foto z")).toBeTruthy();
  });
});
