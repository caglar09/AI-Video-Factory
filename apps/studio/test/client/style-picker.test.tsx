// @vitest-environment happy-dom
// Stil penceresi (14. ekran, F9): arama iki dilde, süzgeçler, klavye, odak dönüşü, stilsiz devam, kendi stilin.
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { STYLE_GROUPS, STYLE_PACKS, type StylePack } from "@ys/core/styles";
import { foldText, NO_STYLE, PaletteScene, StilPenceresi, StilSatiri, stylePicture, type StylePick } from "../../src/ui/kit/style-picker.tsx";
import { en, renderIn, tr } from "./fixtures.tsx";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const dialog = () => screen.getByRole("dialog");
const gridItems = () => within(screen.getByRole("group", { name: /^(Stiller|Styles)$/ })).queryAllByRole("button").filter((button) => button.hasAttribute("data-grid-item"));
const headings = () => [...document.querySelectorAll("[data-part=stil-grubu]")].map((heading) => heading.textContent);
const cards = () => gridItems().filter((button) => button.hasAttribute("data-style-option"));
const names = () => cards().map((card) => card.textContent);
const search = (text: string) => fireEvent.change(screen.getByRole("searchbox"), { target: { value: text } });
const filter = (name: string) => fireEvent.click(within(screen.getByRole("group", { name: /^(Stil grupları|Style groups)$/ })).getByRole("button", { name }));

function Harness({ initial = { stylePack: "ottoman-miniature" } as StylePick, onPick = vi.fn(), ...rest }: Partial<Parameters<typeof StilSatiri>[0]> & { initial?: StylePick; onPick?: (pick: StylePick) => void }) {
  const [value, setValue] = useState(initial);
  return <StilSatiri value={value} onChange={(pick) => { onPick(pick); setValue(pick); }} {...rest} />;
}

describe("StilPenceresi", () => {
  it("76 stil, sekiz süzgeç, dört kolon; seçili stil işaretli ve altta yazılı", () => {
    renderIn(<StilPenceresi open value={{ stylePack: "ottoman-miniature" }} onPick={vi.fn()} onClose={vi.fn()} title="Projenin stilini seç" sub="Bundan sonra üretilenleri etkiler, eskiler değişmez." />);
    expect(dialog().getAttribute("aria-labelledby")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Projenin stilini seç" })).toBeTruthy();
    expect(screen.getByText("Bundan sonra üretilenleri etkiler, eskiler değişmez.")).toBeTruthy();
    expect(cards()).toHaveLength(STYLE_PACKS.length);
    expect(screen.getByRole("searchbox").getAttribute("placeholder")).toBe(`${STYLE_PACKS.length} stil içinde ara`);
    expect(within(screen.getByRole("group", { name: "Stil grupları" })).getAllByRole("button").map((b) => b.textContent)).toEqual(["Hepsi", "Tarihî", "Çizgi", "Boya", "Gerçekçi", "Baskı", "3D ve malzeme", "Gelecek"]);
    const selected = cards().filter((card) => card.getAttribute("aria-pressed") === "true");
    expect(selected.map((card) => card.textContent)).toEqual(["Osmanlı minyatürü"]);
    expect(selected[0]!.tabIndex).toBe(0);
    expect(within(dialog()).getByText("Tarih anlatımları için uygun")).toBeTruthy();
    // Arama alanı ilk odaktır.
    expect(document.activeElement).toBe(screen.getByRole("searchbox"));
  });

  it("arama ad ve açıklamada, iki dilde, aksan ve ı/i farkı olmadan; boş sonuçta düz cümle", () => {
    renderIn(<StilPenceresi open value={NO_STYLE} onPick={vi.fn()} onClose={vi.fn()} />);
    search("gravur");
    expect(names()).toEqual(["Eski gravür"]);
    search("engraving");
    expect(names()).toContain("Eski gravür");
    search("SULUBOYA");
    expect(names()).toEqual(["Suluboya"]);
    search("watercolour");
    expect(names()).toContain("Suluboya");
    // Açıklama: paketin İngilizce "suits" metni ve grubun iki dildeki adı.
    search("biography");
    expect(names()).toContain("Sıcak belgesel");
    search("tarih anlatımları");
    expect(cards().length).toBe(STYLE_PACKS.filter((p) => p.group === "historical").length);
    search("böyle bir stil yok");
    expect(cards()).toHaveLength(0);
    expect(screen.getByText("Bu aramaya uygun stil yok.")).toBeTruthy();
    expect(screen.getByText("0 stil")).toBeTruthy();
    expect(foldText("İstanbul ışığı Çini")).toBe("istanbul isigi cini");
  });

  it("İngilizce ekranda adlar İngilizce, Türkçe aramayla da bulunur", () => {
    renderIn(<StilPenceresi open value={NO_STYLE} onPick={vi.fn()} onClose={vi.fn()} />, "en");
    expect(screen.getByRole("searchbox").getAttribute("placeholder")).toBe(`Search ${STYLE_PACKS.length} styles`);
    search("suluboya");
    expect(names()).toEqual(["Watercolour"]);
    filter("All");
    expect(screen.getByText("No style picked")).toBeTruthy();
  });

  it("süzgeç grubu daraltır, aramayla birlikte çalışır", () => {
    renderIn(<StilPenceresi open value={NO_STYLE} onPick={vi.fn()} onClose={vi.fn()} />);
    filter("Gelecek");
    expect(names().sort()).toEqual(STYLE_PACKS.filter((p) => p.group === "future").map((p) => p.name.tr).sort());
    filter("Gerçekçi");
    expect(names()).toEqual(["Gerçekçi sinematik"]);
    search("piksel");
    expect(cards()).toHaveLength(0);
    filter("Hepsi");
    expect(names()).toEqual(["Piksel (8-bit)"]);
  });

  it("76 stili 200 ms içinde süzer (sahte resimlerle)", () => {
    // CPU süresi başka testlerin işlemciyi bekletmesinden etkilenmez; tarayıcı ölçümü kanıt klasöründe.
    renderIn(<StilPenceresi open value={NO_STYLE} onPick={vi.fn()} onClose={vi.fn()} />);
    for (const text of ["s", "su", "sul", "", "ta", "tarih", ""]) {
      const start = process.cpuUsage();
      act(() => search(text));
      const elapsed = process.cpuUsage(start);
      expect((elapsed.user + elapsed.system) / 1000).toBeLessThan(200);
    }
    expect(cards()).toHaveLength(STYLE_PACKS.length);
  });

  it("390 px'te ızgara iki kolon: Aşağı ve Yukarı ok bir satır gider", () => {
    renderIn(<StilPenceresi open value={{ stylePack: STYLE_PACKS[0]!.id }} onPick={vi.fn()} onClose={vi.fn()} />);
    const grid = document.querySelector<HTMLElement>("[data-part=stil-kartlari]")!;
    grid.style.gridTemplateColumns = "171px 171px";
    const list = gridItems();
    list[0]!.focus();
    // "Kendi stilin" tek başına bir satırdır; altında ilk grubun ilk satırı.
    fireEvent.keyDown(list[0]!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(list[1]);
    fireEvent.keyDown(list[1]!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(list[3]);
    fireEvent.keyDown(list[3]!, { key: "ArrowUp" });
    expect(document.activeElement).toBe(list[1]);
    fireEvent.keyDown(list[1]!, { key: "ArrowUp" });
    expect(document.activeElement).toBe(list[0]);
    fireEvent.keyDown(list[0]!, { key: "ArrowUp" });
    expect(document.activeElement).toBe(list[0]);
    // Çizilmemiş ızgara ("none"): dört kolon kabul edilir.
    grid.style.gridTemplateColumns = "none";
    fireEvent.keyDown(list[1]!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(list[5]);
  });

  it("Aşağı ve Yukarı ok grup sınırını geçer; kısa satırda sonuncuya gider", () => {
    renderIn(<StilPenceresi open canCreate={false} value={NO_STYLE} onPick={vi.fn()} onClose={vi.fn()} />);
    const list = gridItems();
    const historical = STYLE_PACKS.filter((p) => p.group === "historical").length;
    const lastRow = historical - ((historical - 1) % 4) - 1;
    // Tarihî'nin son satırının dördüncü kolonu olmayabilir: bir sonraki grubun aynı kolonuna inilir.
    list[lastRow]!.focus();
    fireEvent.keyDown(list[lastRow]!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(list[historical]);
    fireEvent.keyDown(list[historical]!, { key: "ArrowUp" });
    expect(document.activeElement).toBe(list[lastRow]);
    // Dördüncü kolondan kısa satıra: satırın sonu.
    const above = lastRow - 4 + 3;
    fireEvent.keyDown(list[above]!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(list[Math.min(lastRow + 3, historical - 1)]);
    // Son satırın altı son karttır.
    fireEvent.keyDown(list.at(-1)!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(list.at(-1));
  });

  it("klavye: ızgara tek durak, oklar dört kolonda gezer, Home/End, Enter ön seçer", () => {
    renderIn(<StilPenceresi open value={{ stylePack: STYLE_PACKS[0]!.id }} onPick={vi.fn()} onClose={vi.fn()} />);
    const list = gridItems();
    expect(list.filter((card) => card.tabIndex === 0)).toHaveLength(1);
    list[0]!.focus();
    fireEvent.keyDown(list[0]!, { key: "ArrowRight" });
    expect(document.activeElement).toBe(list[1]);
    fireEvent.keyDown(list[1]!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(list[5]);
    fireEvent.keyDown(list[5]!, { key: "ArrowUp" });
    fireEvent.keyDown(list[1]!, { key: "ArrowLeft" });
    fireEvent.keyDown(list[0]!, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(list[0]);
    fireEvent.keyDown(list[0]!, { key: "End" });
    expect(document.activeElement).toBe(list.at(-1));
    fireEvent.keyDown(list.at(-1)!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(list.at(-1));
    fireEvent.keyDown(list.at(-1)!, { key: "Home" });
    expect(document.activeElement).toBe(list[0]);
    fireEvent.keyDown(list[0]!, { key: "a" });
    expect(list[0]!.tabIndex).toBe(0);
    fireEvent.click(list[3]!);
    expect(list[3]!.getAttribute("aria-pressed")).toBe("true");
    expect(list[3]!.tabIndex).toBe(0);
  });

  it("'Bu stili kullan' seçer ve kapatır; çift tık da; Kapat ve Esc seçimi değiştirmez", () => {
    const onPick = vi.fn();
    const onClose = vi.fn();
    renderIn(<StilPenceresi open value={{ stylePack: "noir" }} onPick={onPick} onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "Suluboya" }));
    expect(within(dialog()).getAllByText("Suluboya").length).toBeGreaterThan(1);
    fireEvent.click(screen.getByRole("button", { name: "Kapat" }));
    expect(onPick).not.toHaveBeenCalled();
    fireEvent(dialog(), new Event("cancel", { cancelable: true }));
    expect(onClose).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("button", { name: "Bu stili kullan" }));
    expect(onPick).toHaveBeenLastCalledWith({ stylePack: "watercolor" });
    fireEvent.doubleClick(screen.getByRole("button", { name: "Kara film (noir)" }));
    expect(onPick).toHaveBeenLastCalledWith({ stylePack: "noir" });
    expect(onClose).toHaveBeenCalledTimes(4);
    // Stilsiz devam izin verilmediyse düğme yok.
    expect(screen.queryByRole("button", { name: "Stilsiz devam et" })).toBeNull();
  });

  it("stilsiz devam: fotoğrafta 'Stilsiz devam et', videoda 'Stili konuya göre sen seç'; stil yokken 'Bu stili kullan' kapalı", () => {
    const onPick = vi.fn();
    const { rerender } = renderIn(<StilPenceresi open allowNone value={NO_STYLE} onPick={onPick} onClose={vi.fn()} />);
    expect(screen.getByText("Stil yok")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Bu stili kullan" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Stilsiz devam et" }));
    expect(onPick).toHaveBeenLastCalledWith({ stylePack: "auto" });
    cleanup();
    renderIn(<StilPenceresi open allowNone noneKind="auto" value={NO_STYLE} onPick={onPick} onClose={vi.fn()} />);
    expect(screen.getByText("Konuya göre seçilecek")).toBeTruthy();
    expect(screen.getByText("Uygun stil konuya göre seçilir")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Stili konuya göre sen seç" }));
    expect(onPick).toHaveBeenCalledTimes(2);
    void rerender;
  });

  it("görünüme göre liste: Gerçekçi'de yalnız gerçekçi stiller; sahte yeni gerçekçi paket kendiliğinden çıkar", () => {
    const extra: StylePack = { ...STYLE_PACKS.find((p) => p.id === "photoreal-cinematic")!, id: "belgesel-gercekci", name: { tr: "Belgesel gerçekçi", en: "Documentary realistic" } };
    renderIn(<StilPenceresi open look="realistic" packs={[...STYLE_PACKS, extra]} value={NO_STYLE} onPick={vi.fn()} onClose={vi.fn()} />);
    expect(names()).toEqual(["Gerçekçi sinematik", "Belgesel gerçekçi"]);
    filter("Gerçekçi");
    expect(names()).toEqual(["Gerçekçi sinematik", "Belgesel gerçekçi"]);
    cleanup();
    renderIn(<StilPenceresi open look="animation" packs={[...STYLE_PACKS, extra]} value={NO_STYLE} onPick={vi.fn()} onClose={vi.fn()} />);
    expect(names()).not.toContain("Belgesel gerçekçi");
    expect(cards()).toHaveLength(STYLE_PACKS.length - 1);
  });

  it("kayıtlı kendi stilleri önde; gerçekçi işaretli olan Gerçekçi süzgecinde de çıkar", () => {
    const onPick = vi.fn();
    const customs = [{ id: "a".repeat(32), name: "Kâğıt poster", palette: ["#F3F0E6", "#111410", "#68725F"] }, { id: "b".repeat(32), name: "Belgesel ışığı", palette: ["#111111", "#eeeeee", "#888888"], realistic: true }];
    renderIn(<StilPenceresi open customs={customs} value={{ stylePack: "custom", customStyleId: "a".repeat(32) }} onPick={onPick} onClose={vi.fn()} />);
    expect(names().slice(0, 2)).toEqual(["Kâğıt poster", "Belgesel ışığı"]);
    expect(within(dialog()).getByText("Kaydettiğin stil")).toBeTruthy();
    filter("Gerçekçi");
    expect(names()).toEqual(["Belgesel ışığı", "Gerçekçi sinematik"]);
    fireEvent.click(screen.getByRole("button", { name: "Belgesel ışığı" }));
    fireEvent.click(screen.getByRole("button", { name: "Bu stili kullan" }));
    expect(onPick).toHaveBeenCalledWith({ stylePack: "custom", customStyleId: "b".repeat(32) });
    filter("Hepsi");
    search("kendi stilin");
    expect(names()).toEqual(["Kâğıt poster", "Belgesel ışığı"]);
  });

  it("her hazır stil kartı resmini ve ekran dilindeki adını gösterir; kendi stilin paletten çizilir", () => {
    const own = { id: "a".repeat(32), name: "Benim", palette: ["#000000", "#ffffff", "#888888"] };
    for (const locale of ["tr", "en"] as const) {
      renderIn(<StilPenceresi open customs={[own]} value={NO_STYLE} onPick={vi.fn()} onClose={vi.fn()} />, locale);
      for (const pack of STYLE_PACKS) {
        const card = screen.getByRole("button", { name: pack.name[locale] });
        const img = card.querySelector("img")!;
        expect(img.getAttribute("src"), pack.id).toBe(stylePicture(pack.id));
        expect(img.getAttribute("src")).toMatch(new RegExp(`^/style-previews/${pack.id}\\.jpg\\?v=[0-9a-f]{12}$`));
        // Geç yüklenir ve yeri baştan ayrılır: resim gelince kartlar kaymaz.
        expect([img.getAttribute("loading"), img.getAttribute("width"), img.getAttribute("height")]).toEqual(["lazy", "640", "360"]);
      }
      const custom = screen.getByRole("button", { name: "Benim" });
      expect(custom.querySelector("img")).toBeNull();
      expect(custom.querySelector("svg rect")).toBeTruthy();
      expect(custom.getAttribute("aria-describedby")).toBeNull();
      cleanup();
    }
  });

  it("'Hepsi'de kartlar grup başlıklarıyla ayrılır; grup seçiliyken başlık yok, aramada yalnız dolu gruplar", () => {
    const own = { id: "a".repeat(32), name: "Benim", palette: [] };
    renderIn(<StilPenceresi open customs={[own]} value={NO_STYLE} onPick={vi.fn()} onClose={vi.fn()} />);
    expect(headings()).toEqual([tr("tools.style.yours"), ...STYLE_GROUPS.map((g) => tr(`tools.style.group.${g}`))]);
    // Kartlar kendi grubunun başlığı altındadır.
    expect(names()).toEqual(["Benim", ...STYLE_GROUPS.flatMap((g) => STYLE_PACKS.filter((p) => p.group === g).map((p) => p.name.tr))]);
    search("piksel");
    expect(headings()).toEqual([tr("tools.style.group.future")]);
    search("");
    filter("Baskı");
    expect(headings()).toEqual([]);
    expect(cards()).toHaveLength(STYLE_PACKS.filter((p) => p.group === "print").length);
  });

  it("açıklama kartta yazılıdır (üstüne gelince ve odakta görünür); 'i' düğmesi seçmeden açar ve kapatır", () => {
    const onPick = vi.fn();
    renderIn(<StilPenceresi open value={{ stylePack: "noir" }} onPick={onPick} onClose={vi.fn()} />, "en");
    const card = screen.getByRole("button", { name: "Watercolour" });
    const text = document.getElementById(card.getAttribute("aria-describedby")!)!;
    expect(text.textContent).toBe(en("style-about.watercolor"));
    // Görünürlük sınıflarla: fareyle üstüne gelince ve klavye odağında.
    expect(text.className).toContain("group-hover:opacity-100");
    expect(text.className).toContain("peer-focus-visible:opacity-100");
    expect(text.hasAttribute("data-open")).toBe(false);
    const info = screen.getByRole("button", { name: en("tools.style.info", { name: "Watercolour" }) });
    expect(info.getAttribute("aria-controls")).toBe(text.id);
    expect(info.tabIndex).toBe(-1);
    fireEvent.click(info);
    expect(info.getAttribute("aria-expanded")).toBe("true");
    expect(text.hasAttribute("data-open")).toBe(true);
    expect(card.getAttribute("aria-pressed")).toBe("false");
    expect(onPick).not.toHaveBeenCalled();
    fireEvent.click(info);
    expect(text.hasAttribute("data-open")).toBe(false);
    // Bir kart seçilince açık açıklama kapanır.
    fireEvent.click(info);
    fireEvent.click(card);
    expect(text.hasAttribute("data-open")).toBe(false);
  });

  it("açılınca seçili kart kaydırma alanının ortasına gelir; seçim yoksa kaymaz", () => {
    const places = { offsetTop: 900, offsetHeight: 180, clientHeight: 400 };
    const kept = Object.entries(places).map(([name]) => [name, Object.getOwnPropertyDescriptor(HTMLElement.prototype, name)] as const);
    for (const [name, value] of Object.entries(places)) Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get: () => value });
    try {
      renderIn(<StilPenceresi open value={{ stylePack: "origami" }} onPick={vi.fn()} onClose={vi.fn()} />);
      expect(document.querySelector<HTMLElement>("[data-part=stil-kartlari]")!.scrollTop).toBe(900 - (400 - 180) / 2);
      cleanup();
      renderIn(<StilPenceresi open value={NO_STYLE} onPick={vi.fn()} onClose={vi.fn()} />);
      expect(document.querySelector<HTMLElement>("[data-part=stil-kartlari]")!.scrollTop).toBe(0);
      // Grup değişince liste başa döner.
      cleanup();
      renderIn(<StilPenceresi open value={{ stylePack: "origami" }} onPick={vi.fn()} onClose={vi.fn()} />);
      filter("Baskı");
      expect(document.querySelector<HTMLElement>("[data-part=stil-kartlari]")!.scrollTop).toBe(0);
    } finally {
      for (const [name, descriptor] of kept) {
        if (descriptor) Object.defineProperty(HTMLElement.prototype, name, descriptor);
        else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name];
      }
    }
  });

  it("süzgeçte: paket olmayan kayıtlı değer seçilir, kendi stilin kurulmaz, 'Stil süzgecini kaldır' boş seçim verir", () => {
    const onPick = vi.fn();
    const others = [{ stylePack: "auto", name: "Otomatik" }, { stylePack: "custom", name: "Kendi stilin" }];
    renderIn(<StilPenceresi open allowNone canCreate={false} noneKind="any" others={others} packs={STYLE_PACKS.filter((p) => p.id === "noir")} value={{ stylePack: "" }} onPick={onPick} onClose={vi.fn()} />);
    expect(names()).toEqual(["Otomatik", "Kendi stilin", "Kara film (noir)"]);
    expect(screen.queryByRole("button", { name: /\+ Kendi stilin/ })).toBeNull();
    expect(screen.getByText(tr("tools.style.any"))).toBeTruthy();
    expect(screen.getByText(tr("tools.style.anyHint"))).toBeTruthy();
    expect((screen.getByRole("button", { name: "Bu stili kullan" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(cards()[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Bu stili kullan" }));
    expect(onPick).toHaveBeenLastCalledWith({ stylePack: "auto" });
    fireEvent.click(cards()[1]!);
    fireEvent.click(screen.getByRole("button", { name: "Bu stili kullan" }));
    expect(onPick).toHaveBeenLastCalledWith({ stylePack: "custom" });
    fireEvent.click(screen.getByRole("button", { name: tr("tools.style.useAny") }));
    expect(onPick).toHaveBeenLastCalledWith({ stylePack: "" });
    search("otomatik");
    expect(names()).toEqual(["Otomatik"]);
  });

  it("paletten çizim: renksiz ya da tek renkli palette de çizer", () => {
    const { container } = renderIn(<><PaletteScene palette={[]} /><PaletteScene palette={["#ffffff"]} /><PaletteScene palette={["#ff0000", "#00ff00", "#0000ff", "bozuk"]} /></>);
    const svgs = container.querySelectorAll("svg");
    expect(svgs).toHaveLength(3);
    expect(svgs[1]!.querySelector("circle")!.getAttribute("fill")).toBe("#ffffff");
    expect(svgs[2]!.querySelector("rect")!.getAttribute("fill")).toBe("#00ff00");
  });
});

describe("StilSatiri", () => {
  it("seçili stil, alt satır ve 'Değiştir'; pencere kapanınca odak düğmeye döner", () => {
    const onPick = vi.fn();
    renderIn(<Harness onPick={onPick} hint="Stil projeden geldi" allowNone />);
    expect(screen.getByText("Osmanlı minyatürü")).toBeTruthy();
    expect(screen.getByText("Stil projeden geldi")).toBeTruthy();
    const change = screen.getByRole("button", { name: "Değiştir" });
    change.focus();
    fireEvent.click(change);
    expect(screen.getByRole("dialog", { name: "Stil seç" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Kâğıt kesik" }));
    fireEvent.click(screen.getByRole("button", { name: "Bu stili kullan" }));
    expect(onPick).toHaveBeenCalledWith({ stylePack: "paper-cutout" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(change);
    expect(screen.getByText("Kâğıt kesik")).toBeTruthy();
    expect(document.querySelector("[data-part=stil-satiri] img")!.getAttribute("src")).toBe(stylePicture("paper-cutout"));
  });

  it("alt satır verilmezse grubun cümlesi; stil yok, konuya göre ve kendi stilin", () => {
    const { unmount } = renderIn(<Harness initial={{ stylePack: "pixel" }} />);
    expect(screen.getByText("Bilim kurgu ve teknoloji konuları için uygun")).toBeTruthy();
    expect(document.querySelector("[data-part=stil-satiri] img")!.getAttribute("src")).toBe(stylePicture("pixel"));
    unmount();
    renderIn(<Harness initial={NO_STYLE} part="ozel" />);
    expect(screen.getByText("Stil yok")).toBeTruthy();
    expect(document.querySelector("[data-part=ozel] svg")).toBeNull();
    cleanup();
    renderIn(<Harness initial={NO_STYLE} noneKind="auto" />);
    expect(screen.getByText("Konuya göre seçilecek")).toBeTruthy();
    cleanup();
    renderIn(<Harness initial={{ stylePack: "custom", customStyleId: "c".repeat(32) }} />);
    expect(screen.getByText("Kendi stilin")).toBeTruthy();
    cleanup();
    renderIn(<Harness initial={{ stylePack: "custom", customStyleId: "c".repeat(32) }} customs={[{ id: "c".repeat(32), name: "Benim", palette: ["#000000", "#ffffff", "#888888"] }]} />);
    expect(screen.getByText("Benim")).toBeTruthy();
  });
});

it("creates an own style by measuring an image without a generation call", async () => {
  const key = "library/style-references/" + "a".repeat(64) + ".jpg";
  const profile = { version: 1, sha256: "a".repeat(64), width: 3, height: 1, sampledPixels: 3, palette: [{ color: "#ffffff", share: .4 }, { color: "#111111", share: .3 }, { color: "#ff0000", share: .3 }], tone: { p10: .2, median: .5, p90: .9, darkShare: .3, lightShare: .4 }, contrastSpan: .7, edgeDensity: .1 };
  const api = vi.fn(async (url: string, init: RequestInit) => {
    if (url === "/api/styles/measure") return new Response(JSON.stringify({ referenceKey: key, profile }), { status: 200 });
    const body = JSON.parse(String(init.body));
    return new Response(JSON.stringify({ id: "a".repeat(32), createdAt: "2026-12-23", ...body }), { status: 200 });
  });
  vi.stubGlobal("fetch", api);
  const picked = vi.fn();
  renderIn(<Harness onPick={picked} />);
  fireEvent.click(screen.getByRole("button", { name: "Değiştir" }));
  fireEvent.click(screen.getByRole("button", { name: /Kendi stilin/ }));
  const file = new File([new Uint8Array([1, 2, 3])], "sample.png", { type: "image/png" });
  fireEvent.change(screen.getByLabelText("Resmi buraya bırak veya seç"), { target: { files: [file] } });
  await screen.findByTitle("#ff0000");
  expect(api.mock.calls[0]![0]).toBe("/api/styles/measure");
  fireEvent.change(screen.getByLabelText("Stil adı"), { target: { value: "Benim stilim" } });
  fireEvent.click(screen.getByRole("button", { name: "Kaydet ve kullan" }));
  await screen.findByText("Benim stilim");
  expect(picked).toHaveBeenCalledWith({ stylePack: "custom", customStyleId: "a".repeat(32) });
  expect(api.mock.calls.map(([url]) => url)).toEqual(["/api/styles/measure", "/api/styles/custom"]);
});

describe("StilSatiri kapak görünümü (proje paneli)", () => {
  const cover = { note: "Bu projede her araç bu stille açılır.", action: "Stili değiştir" };
  const picture = () => document.querySelector("[data-part=stil-kapagi] img")?.getAttribute("src");

  it("hazır stili resmiyle, kendi stilini paletiyle büyük çizer", () => {
    renderIn(<StilSatiri cover={cover} value={{ stylePack: "noir" }} onChange={() => {}} />);
    expect(picture()).toBe(stylePicture("noir"));
    cleanup();
    renderIn(<StilSatiri cover={cover} value={{ stylePack: "custom", customStyleId: "c".repeat(32) }} customs={[{ id: "c".repeat(32), name: "Benim", palette: ["#000000", "#ffffff"] }]} onChange={() => {}} />);
    expect(picture()).toBeUndefined();
    expect(document.querySelector("[data-part=stil-kapagi] svg rect")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Benim" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Stili değiştir" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
  });
});

describe("karakter için stil seçimi", () => {
  const open = (characterUse: "photo" | "drawing" | undefined, value: StylePick = NO_STYLE, locale: "tr" | "en" = "tr") =>
    renderIn(<StilPenceresi open value={value} characterUse={characterUse} onPick={vi.fn()} onClose={vi.fn()} />, locale);
  const weak = STYLE_PACKS.filter((p) => p.character.fit === "weak").map((p) => p.name.tr);
  const tail = (count: number) => names().slice(-count).sort();

  it("uyanlar gruplarında önde, uymayanlar en sonda Diğerleri'nde; hiçbiri gizlenmez", () => {
    open("photo");
    expect(cards()).toHaveLength(STYLE_PACKS.length);
    expect(headings().at(-1)).toBe("Diğerleri");
    expect(tail(weak.length)).toEqual([...weak].sort());
    // Fotoğraf görünümünde gerçekçi paket kendi grubundadır.
    expect(headings()).toContain("Gerçekçi");
  });

  it("çizgi çizimde gerçekçi paket de Diğerleri'ne geçer", () => {
    open("drawing");
    expect(headings()).not.toContain("Gerçekçi");
    const photo = STYLE_PACKS.filter((p) => p.character.fit === "photo").map((p) => p.name.tr);
    expect(tail(weak.length + photo.length)).toEqual([...weak, ...photo].sort());
  });

  it("aramada ve grup süzgecinde de sona ayrılır; seçili zayıf stil işaretli kalır ve seçilebilir", () => {
    const onPick = vi.fn();
    renderIn(<StilPenceresi open value={{ stylePack: "pictogram" }} characterUse="photo" onPick={onPick} onClose={vi.fn()} />, "en");
    expect(cards().filter((card) => card.getAttribute("aria-pressed") === "true").map((card) => card.textContent)).toEqual(["Pictogram"]);
    fireEvent.click(screen.getByRole("button", { name: "Use this style" }));
    expect(onPick).toHaveBeenCalledWith({ stylePack: "pictogram" });
    search("pictogram");
    expect(headings()).toEqual(["Others"]);
    expect(names()).toEqual(["Pictogram"]);
    search("");
    filter("Line");
    expect(headings()).toEqual(["Others"]);
    expect(names().at(-1)).toBeTruthy();
    expect(cards()).toHaveLength(STYLE_PACKS.filter((p) => p.group === "line").length);
  });

  it("ok tuşları Diğerleri bölümüne iner", () => {
    open("photo");
    const items = gridItems();
    act(() => { items.at(-1 - weak.length)!.focus(); });
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
    expect(document.activeElement).toBe(gridItems().at(-weak.length));
  });

  it("karakter dışındaki ekranlarda düzen aynıdır", () => {
    open(undefined);
    expect(headings()).not.toContain("Diğerleri");
    const order = STYLE_GROUPS.flatMap((group) => STYLE_PACKS.filter((p) => p.group === group).map((p) => p.name.tr));
    expect(names()).toEqual(order);
  });
});
