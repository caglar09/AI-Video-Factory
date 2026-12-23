// @vitest-environment happy-dom
// Araç panelinin çatısı, Gelişmiş bölümü ve örnek resim alanı (F9).
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GelismisBolum } from "../../src/ui/kit/advanced.tsx";
import { CiktiKarti } from "../../src/ui/kit/output-card.tsx";
import { GALLERY_DRAG_TYPE, REF_MAX_MB, ReferansAlani, refItemOf, setGalleryDrag, type RefItem } from "../../src/ui/kit/reference-drop.tsx";
import { AracPaneli } from "../../src/ui/kit/tool-panel.tsx";
import { json, renderIn } from "./fixtures.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const ID = (n: number) => `0000000${n}-0000-4000-8000-000000000000`;
const blob = (n: number) => `/api/assets/gallery/blobs/${String(n).repeat(64).slice(0, 64)}.png`;
const ref = (n: number, title?: string): RefItem => ({ id: ID(n), image: blob(n), ...(title ? { title } : {}) });

describe("AracPaneli", () => {
  it("başlık, alanlar, altta ana düğme, not ve tutar; Enter göndermez, yalnız düğme gönderir", () => {
    const onSubmit = vi.fn(async () => {});
    renderIn(<AracPaneli title="Fotoğraf üret" submitLabel="Fotoğrafı üret" note="Önce tarifi iyileştirir" cost={{ usd: null, priceKnown: false, unknownProviders: ["OmniRoute"] }} onSubmit={onSubmit}><label>Ne görünsün?<input /></label></AracPaneli>);
    const panel = screen.getByRole("region", { name: "Fotoğraf üret" });
    expect(panel.dataset.part).toBe("arac-paneli");
    expect(within(panel).getByRole("heading", { name: "Fotoğraf üret" }).dataset.part).toBe("panel-basligi");
    expect(panel.querySelector("[data-part=panel-alanlari] fieldset input")).toBeTruthy();
    expect(within(panel).getByText("Önce tarifi iyileştirir")).toBeTruthy();
    expect(within(panel).getByText("OmniRoute fiyat bildirmiyor")).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Fotoğrafı üret" }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    // Kapatma yalnız dar ekran için verilir.
    expect(screen.queryByRole("button", { name: "Paneli kapat" })).toBeNull();
  });

  it("gönderim sırasında alanlar ve düğme kilitli; kapalı düğmenin nedeni yazılı", () => {
    const { rerender } = renderIn(<AracPaneli title="Video yap" submitLabel="Senaryoyu yaz" busy onSubmit={vi.fn(async () => {})}><input aria-label="Konu" /></AracPaneli>);
    expect(screen.getByRole("region").getAttribute("aria-busy")).toBe("true");
    expect((screen.getByRole("group") as HTMLFieldSetElement).disabled).toBe(true);
    const submit = screen.getByRole("button", { name: "Senaryoyu yaz" }) as HTMLButtonElement;
    expect([submit.disabled, submit.getAttribute("aria-busy")]).toEqual([true, "true"]);
    rerender(<AracPaneli title="Video yap" submitLabel="Senaryoyu yaz" disabled blocked="Evliya'nın ana resmi çiziliyor" onSubmit={vi.fn(async () => {})}><input aria-label="Konu" /></AracPaneli>);
    expect(screen.getByRole("region").getAttribute("aria-busy")).toBeNull();
    expect((screen.getByRole("button", { name: "Senaryoyu yaz" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Evliya'nın ana resmi çiziliyor")).toBeTruthy();
    rerender(<AracPaneli title="Video yap" submitLabel="Senaryoyu yaz" blocked="Gizli" onSubmit={vi.fn(async () => {})}><input aria-label="Konu" /></AracPaneli>);
    expect(screen.queryByText("Gizli")).toBeNull();
  });

  it("hata satırı tek cümle ve tek düğme; taslak başka sekmede değişince uyarı ve 'Oradakini getir'; dar ekranda Kapat", () => {
    const onAction = vi.fn();
    const onReload = vi.fn();
    const onClose = vi.fn();
    renderIn(<AracPaneli title="Fotoğraf üret" submitLabel="Fotoğrafı üret" failure={{ sentence: "fal servisine bağlanılamadı", action: "retry" }} onFailureAction={onAction} staleDraft={{ onReload }} onClose={onClose} onSubmit={vi.fn(async () => {})}><input aria-label="Tarif" /></AracPaneli>);
    expect(screen.getByRole("alert").textContent).toContain("fal servisine bağlanılamadı");
    fireEvent.click(screen.getByRole("button", { name: "Tekrar dene" }));
    expect(onAction).toHaveBeenCalledWith("retry");
    expect(screen.getByRole("status").textContent).toContain("başka bir sekmede");
    fireEvent.click(screen.getByRole("button", { name: "Oradakini getir" }));
    expect(onReload).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Paneli kapat" }));
    expect(onClose).toHaveBeenCalled();
    expect(screen.getByRole("region").className).toContain("max-[1100px]:fixed");
  });

  it("çift tıklama tek gönderim: Promise bitene kadar panel kilitli; reddedilince kilit kalkar, odak düğmeye döner", async () => {
    let finish!: (ok: boolean) => void;
    const onSubmit = vi.fn(() => new Promise<void>((resolve, reject) => { finish = (ok) => (ok ? resolve() : reject(new Error("x"))); }));
    renderIn(<AracPaneli title="Fotoğraf üret" submitLabel="Fotoğrafı üret" onSubmit={onSubmit}><input aria-label="Tarif" /></AracPaneli>);
    const submit = screen.getByRole("button", { name: "Fotoğrafı üret" }) as HTMLButtonElement;
    // Aynı karede iki tık (çağıran busy'yi henüz açmadı).
    act(() => { fireEvent.click(submit); fireEvent.click(submit); });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect([submit.disabled, (screen.getByRole("group") as HTMLFieldSetElement).disabled, screen.getByRole("region").getAttribute("aria-busy")]).toEqual([true, true, "true"]);
    (document.activeElement as HTMLElement | null)?.blur();
    await act(async () => finish(false));
    expect(submit.disabled).toBe(false);
    expect(document.activeElement).toBe(submit);
    fireEvent.click(submit);
    expect(onSubmit).toHaveBeenCalledTimes(2);
    // Başka bir alana geçilmişse odak oradan alınmaz.
    screen.getByRole("textbox").focus();
    await act(async () => finish(true));
    expect([submit.disabled, document.activeElement]).toEqual([false, screen.getByRole("textbox")]);
  });

  it("eylemi verilmeyen hata düğmesiz görünür; Bağlantılar bağlantısı kalır; taslak saklanamıyorsa söylenir", () => {
    const { rerender } = renderIn(<AracPaneli title="Fotoğraf üret" submitLabel="Fotoğrafı üret" draftUnsaved failure={{ sentence: "Bir şey ters gitti", action: "retry" }} onSubmit={vi.fn(async () => {})}><span /></AracPaneli>);
    expect(screen.getByRole("alert").textContent).toBe("Bir şey ters gitti");
    expect(screen.queryByRole("button", { name: "Tekrar dene" })).toBeNull();
    expect(screen.getByText(/Taslak bu tarayıcıda saklanamıyor/)).toBeTruthy();
    rerender(<AracPaneli title="Fotoğraf üret" submitLabel="Fotoğrafı üret" failure={{ sentence: "Anahtar yok", action: "connections" }} onSubmit={vi.fn(async () => {})}><span /></AracPaneli>);
    expect(within(screen.getByRole("alert")).getByRole("link")).toBeTruthy();
    expect(screen.queryByText(/Taslak bu tarayıcıda saklanamıyor/)).toBeNull();
  });

  it("İngilizce metinler", () => {
    renderIn(<AracPaneli title="Make a photo" submitLabel="Make the photo" staleDraft={{ onReload: vi.fn() }} onClose={vi.fn()} onSubmit={vi.fn(async () => {})}><span /></AracPaneli>, "en");
    expect(screen.getByRole("button", { name: "Bring that one here" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Close the panel" })).toBeTruthy();
  });
});

describe("GelismisBolum", () => {
  it("kapalıyken özet, açınca alanlar; açıklık dışarıdan da tutulabilir", () => {
    renderIn(<GelismisBolum summary="Model otomatik" part="gelismis"><label>Model<input /></label></GelismisBolum>);
    const toggle = screen.getByRole("button", { name: /Gelişmiş/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.textContent).toContain("Model otomatik");
    expect(document.getElementById(toggle.getAttribute("aria-controls")!)!.hidden).toBe(true);
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(toggle.textContent).not.toContain("Model otomatik");
    expect(screen.getByRole("textbox")).toBeTruthy();
    cleanup();
    function Controlled() {
      const [open, setOpen] = useState(true);
      return <GelismisBolum open={open} onToggle={setOpen}><span>İç</span></GelismisBolum>;
    }
    renderIn(<Controlled />, "en");
    const button = screen.getByRole("button", { name: "Advanced" });
    expect(button.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("false");
    cleanup();
    renderIn(<GelismisBolum label="Ayrıntı" defaultOpen><span>Açık</span></GelismisBolum>);
    expect(screen.getByRole("button").getAttribute("aria-expanded")).toBe("true");
  });
});

function Refs({ initial = [] as RefItem[], max = 4, project, optional, onChange = vi.fn() }: { initial?: RefItem[]; max?: number; project?: string; optional?: boolean; onChange?: (next: RefItem[]) => void }) {
  const [value, setValue] = useState(initial);
  return <ReferansAlani value={value} max={max} project={project} optional={optional} part="referans" onChange={(next) => { onChange(next); setValue(next); }} />;
}

const file = (name: string, type: string, body = "x") => new File([body], name, { type });
const drop = (target: Element, data: { files?: File[]; types?: string[]; payload?: string }) => {
  const dataTransfer = { files: data.files ?? [], types: data.types ?? (data.files ? ["Files"] : []), getData: (type: string) => (type === GALLERY_DRAG_TYPE ? data.payload ?? "" : ""), effectAllowed: "", setData: vi.fn() };
  fireEvent.dragOver(target, { dataTransfer });
  fireEvent.drop(target, { dataTransfer });
};

describe("ReferansAlani", () => {
  it("dosya seç: resim galeriye yüklenir (projeye), küçük resmi çıkar; çıkar düğmesi siler", async () => {
    const api = vi.fn(async (_url: string, _init?: RequestInit) => json({ item: { id: ID(1), key: `gallery/blobs/${"1".repeat(64)}.png`, title: "kule" } }));
    vi.stubGlobal("fetch", api);
    const onChange = vi.fn();
    const { container } = renderIn(<Refs project="ornek-evliya" onChange={onChange} />);
    expect(screen.getByText("Buna benzesin")).toBeTruthy();
    expect(screen.getByText("İsteğe bağlı")).toBeTruthy();
    const picker = container.querySelector<HTMLInputElement>("input[type=file]")!;
    expect(picker.accept).toBe("image/png,image/jpeg,image/webp");
    const click = vi.spyOn(picker, "click");
    fireEvent.click(screen.getByRole("button", { name: "Resim bırak ya da sağdaki çıktılardan sürükle" }));
    expect(click).toHaveBeenCalled();
    await act(async () => fireEvent.change(picker, { target: { files: [file("kule.png", "image/png")] } }));
    expect(api.mock.calls[0]![0]).toBe("/api/gallery/upload?project=ornek-evliya");
    expect(api.mock.calls[0]![1]).toMatchObject({ method: "POST", headers: { "content-type": "image/png", "x-file-name": "kule.png" } });
    expect(onChange).toHaveBeenLastCalledWith([{ id: ID(1), image: blob(1), title: "kule" }]);
    expect(screen.getByRole("img", { name: "kule" })).toBeTruthy();
    expect(screen.getByText("1 / 4")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "kule resmini çıkar" }));
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it("resim olmayan dosya ve yükleme hatası tek cümleyle söylenir; uzantıdan tür; projesiz yükleme", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(json({ error: "Bu dosya resim değil ya da bozuk: a.jpg (PNG, JPEG, WebP)" }, 400))
      .mockResolvedValueOnce(new Response("bozuk", { status: 500 }))
      .mockResolvedValueOnce(json({ item: { id: ID(2), key: `gallery/blobs/${"2".repeat(64)}.png` } })));
    const { container } = renderIn(<Refs />);
    const picker = container.querySelector<HTMLInputElement>("input[type=file]")!;
    await act(async () => fireEvent.change(picker, { target: { files: [file("not.txt", "text/plain"), file("anim.gif", ""), file("a.jpg", ""), file("b.webp", "image/webp")] } }));
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("not.txt eklenmedi: yalnız PNG, JPEG ve WebP.");
    expect(alert.textContent).toContain("anim.gif eklenmedi");
    expect(alert.textContent).toContain("a.jpg yüklenemedi: Bu dosya resim değil");
    expect(alert.textContent).toContain("b.webp yüklenemedi: 500");
    await act(async () => fireEvent.change(picker, { target: { files: [file("c.png", "image/png")] } }));
    expect((vi.mocked(fetch).mock.calls[0]![1] as RequestInit).headers).toMatchObject({ "content-type": "image/jpeg" });
    expect(vi.mocked(fetch).mock.calls[2]![0]).toBe("/api/gallery/upload");
    expect(screen.getByRole("img", { name: "c.png" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("20 MB'tan büyük resim göndermeden reddedilir; sınır sunucununkiyle aynı", async () => {
    vi.stubGlobal("fetch", vi.fn());
    const { container } = renderIn(<Refs />);
    const big = file("dev.png", "image/png");
    Object.defineProperty(big, "size", { value: REF_MAX_MB * 1024 * 1024 + 1 });
    await act(async () => fireEvent.change(container.querySelector("input[type=file]")!, { target: { files: [big] } }));
    expect(fetch).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe("Resim çok büyük: dev.png (en çok 20 MB)");
  });

  it("yükleme sürerken çıkarılan resim geri gelmez, eklenen düşmez; taslaktan gelen geçersiz kayıt gösterilmez", async () => {
    let respond!: () => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => { respond = () => resolve(json({ item: { id: ID(9), key: `gallery/blobs/${"9".repeat(64)}.png`, title: "dokuz" } })); })));
    const onChange = vi.fn();
    const broken = [{ id: "x", image: "https://evil.example/a.png" }, ref(1, "bir"), ref(2, "iki")] as RefItem[];
    const { container } = renderIn(<Refs initial={broken} onChange={onChange} />);
    expect(screen.getAllByRole("img").map((img) => img.getAttribute("alt"))).toEqual(["bir", "iki"]);
    expect(screen.getByText("2 / 4")).toBeTruthy();
    await act(async () => fireEvent.change(container.querySelector("input[type=file]")!, { target: { files: [file("d.png", "image/png")] } }));
    fireEvent.click(screen.getByRole("button", { name: "bir resmini çıkar" }));
    expect(onChange).toHaveBeenLastCalledWith([ref(2, "iki")]);
    await act(async () => respond());
    expect(onChange).toHaveBeenLastCalledWith([ref(2, "iki"), { id: ID(9), image: blob(9), title: "dokuz" }]);
  });

  it("sınırdan fazlası eklenmez, söylenir; sınır doluysa bırakma alanı ve kütüphane düğmesi gizlenir", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ item: { id: ID(3), key: `gallery/blobs/${"3".repeat(64)}.png`, title: "üç" } })));
    const { container } = renderIn(<Refs initial={[ref(1, "bir")]} max={2} />);
    await act(async () => fireEvent.change(container.querySelector("input[type=file]")!, { target: { files: [file("a.png", "image/png"), file("b.png", "image/png")] } }));
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("alert").textContent).toContain("En çok 2 resim eklenebilir.");
    expect(screen.queryByRole("button", { name: /Resim bırak/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Kütüphaneden seç" })).toBeNull();
  });

  it("bırakma: dosya yüklenir; sağdaki çıktı kartı eklenir; tanınmayan ya da geçersiz sürükleme yok sayılır", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ item: { id: ID(4), key: `gallery/blobs/${"4".repeat(64)}.png`, title: "dört" } })));
    const onChange = vi.fn();
    renderIn(<Refs onChange={onChange} />);
    const zone = screen.getByRole("button", { name: /Resim bırak/ });
    const dataTransfer = { types: ["Files"], files: [] };
    fireEvent.dragOver(zone, { dataTransfer });
    expect(zone.textContent).toBe("Bırak, eklensin");
    fireEvent.dragLeave(zone);
    fireEvent.dragOver(zone, { dataTransfer: { types: ["text/plain"], files: [] } });
    expect(zone.textContent).toBe("Resim bırak ya da sağdaki çıktılardan sürükle");
    await act(async () => drop(zone, { files: [file("d.png", "image/png")] }));
    expect(onChange).toHaveBeenLastCalledWith([{ id: ID(4), image: blob(4), title: "dört" }]);
    drop(screen.getByRole("button", { name: /Resim bırak/ }), { types: [GALLERY_DRAG_TYPE], payload: JSON.stringify(ref(5, "beş")) });
    expect(onChange).toHaveBeenLastCalledWith([{ id: ID(4), image: blob(4), title: "dört" }, ref(5, "beş")]);
    // Aynısı ikinci kez eklenmez; bozuk veri, dış adresli resim ve yazı sürüklemesi yok sayılır.
    const calls = onChange.mock.calls.length;
    for (const payload of [JSON.stringify(ref(5)), "{", JSON.stringify({ id: ID(6), image: "https://evil.example/x.png" }), ""]) {
      drop(screen.getByRole("button", { name: /Resim bırak/ }), { types: [GALLERY_DRAG_TYPE], payload });
    }
    expect(onChange).toHaveBeenCalledTimes(calls);
  });

  it("kayıttan gelen ama silinmiş resim 'Resim bulunamadı' olur; adı yoksa 'Adsız resim'; zorunlu alanda 'İsteğe bağlı' yazmaz", () => {
    const { unmount } = renderIn(<Refs optional={false} />);
    expect(screen.queryByText("İsteğe bağlı")).toBeNull();
    unmount();
    renderIn(<Refs initial={[ref(7)]} />);
    const img = screen.getByRole("img", { name: "Adsız resim" });
    fireEvent.error(img);
    expect(screen.getByText("Resim bulunamadı")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Adsız resim resmini çıkar" })).toBeTruthy();
  });

  it("kütüphaneden seç: pencere resimleri listeler, seçilenleri ekler; zaten ekli olan listelenmez; daha fazla göster", async () => {
    const rows = (from: number, n: number) => Array.from({ length: n }, (_, i) => ({ id: ID(from + i), key: `gallery/blobs/${String(from + i).repeat(64).slice(0, 64)}.png`, media: "image", title: i === 1 ? undefined : `r${from + i}`, prompt: i === 1 ? "istemden ad" : undefined }));
    const api = vi.fn()
      .mockResolvedValueOnce(json({ items: [...rows(1, 3), { id: ID(9), key: "gallery/blobs/x.glb", media: "model3d" }, { id: ID(8), key: `gallery/blobs/${"8".repeat(64)}.png`, media: "image" }], nextOffset: 4 }))
      .mockResolvedValueOnce(json({ items: rows(5, 1), nextOffset: null }));
    vi.stubGlobal("fetch", api);
    const onChange = vi.fn();
    renderIn(<Refs initial={[ref(1, "r1")]} max={3} project="ornek-evliya" onChange={onChange} />);
    const opener = screen.getByRole("button", { name: "Kütüphaneden seç" });
    opener.focus();
    fireEvent.click(opener);
    const dialog = await screen.findByRole("dialog", { name: "Kütüphaneden resim seç" });
    await waitFor(() => expect(within(dialog).getAllByRole("button", { name: /resmini seç/ })).toHaveLength(3));
    expect(within(dialog).getByRole("button", { name: "Adsız resim resmini seç" })).toBeTruthy();
    expect(api.mock.calls[0]![0]).toBe("/api/gallery?kind=all&limit=48&offset=0&project=ornek-evliya");
    expect(within(dialog).getByRole("button", { name: "istemden ad resmini seç" })).toBeTruthy();
    const add = within(dialog).getByRole("button", { name: "Seçilenleri ekle" }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    // Yüklenirken ikinci basış yeni istek açmaz.
    await act(async () => { const more = within(dialog).getByRole("button", { name: "Daha fazla göster" }); fireEvent.click(more); fireEvent.click(more); });
    expect(api).toHaveBeenCalledTimes(2);
    expect(api.mock.calls[1]![0]).toContain("offset=4");
    expect(within(dialog).queryByRole("button", { name: "Daha fazla göster" })).toBeNull();
    const pick = (name: string) => within(dialog).getByRole("button", { name: `${name} resmini seç` });
    fireEvent.click(pick("r3"));
    fireEvent.click(pick("r5"));
    // Yer kalmadı: kalan kapalı; seçileni kaldırınca açılır.
    expect((pick("istemden ad") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(pick("r5"));
    fireEvent.click(pick("r5"));
    expect(pick("r5").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(add);
    expect(onChange).toHaveBeenLastCalledWith([ref(1, "r1"), { id: ID(3), image: blob(3), title: "r3" }, { id: ID(5), image: blob(5), title: "r5" }]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("kütüphane açılamazsa ya da boşsa düz cümle; ikinci sayfa düşerse eldekiler kalır", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response("", { status: 500 })));
    renderIn(<Refs />);
    fireEvent.click(screen.getByRole("button", { name: "Kütüphaneden seç" }));
    expect(await screen.findByText("Kütüphane açılamadı.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Kapat" }));
    cleanup();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(json({ items: [], nextOffset: null })));
    renderIn(<Refs />);
    fireEvent.click(screen.getByRole("button", { name: "Kütüphaneden seç" }));
    expect(await screen.findByText("Kütüphanede henüz resim yok.")).toBeTruthy();
    cleanup();
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(json({ items: [{ id: ID(1), key: `gallery/blobs/${"1".repeat(64)}.png`, media: "image", title: "bir" }], nextOffset: 1 }))
      .mockRejectedValueOnce(new Error("ağ yok")));
    renderIn(<Refs />, "en");
    fireEvent.click(screen.getByRole("button", { name: "Pick from the library" }));
    await screen.findByRole("button", { name: "Pick bir" });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Show more" })));
    expect(screen.getByRole("alert").textContent).toBe("Could not open the library.");
    expect(screen.getByRole("button", { name: "Pick bir" })).toBeTruthy();
  });

  it("sürükleme verisi: geçerli galeri öğesi; çıktı kartı sürüklenince taşınır", () => {
    expect(refItemOf(ref(1, "x".repeat(200)))!.title).toHaveLength(120);
    expect(refItemOf({ id: ID(1), image: blob(1), title: "" })).toEqual({ id: ID(1), image: blob(1) });
    for (const bad of [null, "x", { id: "kötü", image: blob(1) }, { id: ID(1) }, { id: ID(1), image: "/api/assets/gallery/blobs/../../.env" }]) expect(refItemOf(bad)).toBeUndefined();
    const dataTransfer = { setData: vi.fn(), effectAllowed: "" };
    setGalleryDrag({ dataTransfer } as never, ref(2));
    expect(dataTransfer).toMatchObject({ effectAllowed: "copy" });
    expect(dataTransfer.setData).toHaveBeenCalledWith(GALLERY_DRAG_TYPE, JSON.stringify(ref(2)));
    renderIn(<><CiktiKarti item={{ id: ID(3), title: "Kule", sub: "Fotoğraf", href: "/library/x", image: blob(3) }} drag={ref(3, "Kule")} /><CiktiKarti item={{ id: ID(4), title: "Boş", sub: "", href: "/library/y" }} /></>);
    const transfer = { setData: vi.fn(), effectAllowed: "" };
    fireEvent.dragStart(screen.getByRole("link", { name: "Kule sonucunu aç" }), { dataTransfer: transfer });
    expect(transfer.setData).toHaveBeenCalledWith(GALLERY_DRAG_TYPE, JSON.stringify(ref(3, "Kule")));
  });
});
