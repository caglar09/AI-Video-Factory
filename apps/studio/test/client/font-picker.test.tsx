// @vitest-environment happy-dom
// Yazı tipi satırı ve penceresi: arama, tür, başlık/altyazı ayrı seçim, kalın görünüm, yalnız görünen örneğin yüklenmesi.
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FONT_SENTENCE, forgetFonts, YaziTipiSatiri, type FontValue } from "../../src/ui/kit/font-picker.tsx";
import { renderIn } from "./fixtures.tsx";

const FONTS = [
  { id: "inter", family: "Inter", category: "sans-serif", bold: true },
  { id: "lora", family: "Lora", category: "serif", bold: true },
  { id: "thin", family: "Thin One", category: "display", bold: false },
  ...Array.from({ length: 30 }, (_, i) => ({ id: `more-${i}`, family: `More ${i}`, category: "monospace", bold: true })),
];
let listFails = 0;
const loaded: string[] = [];
const posted: { id: string; role: string; look: string; lang: string }[] = [];
/** Görünürlük elle tetiklenir: görünmeyen satır dosya istemez. */
const watchers: { element: Element; show: (seen: boolean) => void }[] = [];
const show = (id: string, seen = true) => watchers.filter((w) => w.element.closest("[data-font]")?.getAttribute("data-font") === id).forEach((w) => w.show(seen));

beforeEach(() => {
  forgetFonts();
  listFails = 0;
  loaded.length = posted.length = watchers.length = 0;
  vi.stubGlobal("IntersectionObserver", class {
    constructor(private readonly run: (entries: { isIntersecting: boolean }[]) => void) {}
    observe(element: Element) { watchers.push({ element, show: (seen) => this.run([{ isIntersecting: seen }]) }); }
    disconnect() {}
  });
  vi.stubGlobal("FontFace", class {
    constructor(readonly family: string, readonly source: string) {}
    async load() { loaded.push(this.source); return this; }
  });
  Object.defineProperty(document, "fonts", { configurable: true, value: { add: vi.fn() } });
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    if (!init) return listFails-- > 0 ? new Response("", { status: 500 }) : Response.json({ fonts: FONTS });
    const body = JSON.parse(String(init.body)) as (typeof posted)[number];
    posted.push(body);
    if (body.id === "lora") return new Response("", { status: 404 });
    return Response.json({ weight: body.role === "body" && body.look === "plain" ? 600 : 700, files: { latin: `library/fonts/${body.id}/latin.woff`, "latin-ext": `library/fonts/${body.id}/latin-ext.woff` } });
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const AUTO: FontValue = { heading: "", body: "", captionLook: "" };
const seen: FontValue[] = [];
function Harness({ initial = AUTO, ...rest }: { initial?: FontValue; names?: { heading?: string; body?: string }; reasons?: { heading: string; body: string }; disabled?: boolean }) {
  const [value, setValue] = useState(initial);
  return <YaziTipiSatiri value={value} lang="tr" onChange={(next) => { seen.push(next); setValue(next); }} {...rest} />;
}
const row = () => document.querySelector("[data-part=yazi-satiri]")!.textContent;
const open = () => fireEvent.click(screen.getByRole("button", { name: "Yazı tipini değiştir" }));
const rows = () => [...document.querySelectorAll("[data-font]")].map((el) => el.getAttribute("data-font"));

describe("Yazı tipi satırı", () => {
  it("otomatik başlar; seçim yalnız onaylanınca uygulanır; örnek yalnız görünen satırda kendi sunucumuzdan yüklenir", async () => {
    renderIn(<Harness />);
    expect(row()).toContain("Otomatik (stile göre)");
    open();
    await waitFor(() => expect(rows()).toHaveLength(24));
    expect(posted).toEqual([]);
    show("inter", false);
    expect(posted).toEqual([]);
    show("inter");
    await waitFor(() => expect(loaded).toHaveLength(2));
    expect(posted[0]).toEqual({ id: "inter", role: "heading", look: "plain", lang: "tr" });
    expect(loaded[0]).toContain("/api/assets/library/fonts/inter/latin.woff");
    const sample = () => document.querySelector("[data-font=inter] [data-part=yazi-ornegi]") as HTMLElement;
    await waitFor(() => expect(sample().style.fontFamily).toContain("YSP-inter-700-latin"));
    expect(sample().textContent).toBe(FONT_SENTENCE);
    show("lora");
    await waitFor(() => expect(document.querySelector("[data-font=lora]")!.textContent).toContain("Bu dil için kullanılamıyor"));

    fireEvent.click(screen.getByRole("button", { name: "Daha fazla göster" }));
    expect(rows()).toHaveLength(33);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "inter" } });
    expect(rows()).toEqual(["inter"]);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "yok böyle" } });
    expect(screen.getByText("Aramaya uyan yazı tipi yok")).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "" } });
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "serif" } });
    expect(rows()).toEqual(["lora"]);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "all" } });

    fireEvent.click(document.querySelector("[data-font=inter]")!);
    fireEvent.click(screen.getByRole("radio", { name: "Altyazı" }));
    fireEvent.click(screen.getByRole("radio", { name: "Kalın" }));
    // Kalın altyazıda 700 ağırlığı olmayan yüz listelenmez.
    expect(rows()).not.toContain("thin");
    fireEvent.click(document.querySelector("[data-font=lora]")!);
    expect(document.querySelector("[data-part=yazi-secimi]")!.textContent).toBe("Başlık: Inter · Altyazı: Lora");
    fireEvent.click(screen.getByRole("button", { name: "Bu seçimi kullan" }));
    expect(seen.at(-1)).toEqual({ heading: "inter", body: "lora", captionLook: "bold" });
    await waitFor(() => expect(row()).toContain("Başlık: Inter · Altyazı: Lora"));
    expect(row()).toContain("Kalın altyazı");
  });

  it("kapatmak seçimi değiştirmez; otomatiğe dönülür; liste hatasında yeniden denenir", async () => {
    // Satır ve pencere aynı bekleyen isteği paylaşır: tek hata ikisini de düşürür.
    listFails = 1;
    seen.length = 0;
    renderIn(<Harness initial={{ heading: "inter", body: "", captionLook: "plain" }} />);
    // Liste gelmediyse satır kimliği gösterir.
    expect(row()).toContain("Başlık: inter · Altyazı: Otomatik");
    expect(row()).toContain("Düz altyazı");
    open();
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: "Tekrar dene" }));
    await waitFor(() => expect(rows().length).toBeGreaterThan(0));
    fireEvent.click(screen.getByRole("button", { name: "Kapat" }));
    expect(seen).toEqual([]);
    open();
    await waitFor(() => expect(rows().length).toBeGreaterThan(0));
    fireEvent.click(screen.getByRole("button", { name: "Otomatik (stile göre)" }));
    fireEvent.click(screen.getByRole("button", { name: "Bu seçimi kullan" }));
    expect(seen.at(-1)).toEqual({ heading: "", body: "", captionLook: "plain" });
  });

  it("inmiş örnek yeniden istenmez; altyazı örneği düz ağırlıktadır; yer değişince eski yanıt işlenmez", async () => {
    renderIn(<Harness />);
    open();
    await waitFor(() => expect(rows()).toHaveLength(24));
    // Yanıt gelmeden yer değişir: başlığın (inen ve inmeyen) örneği altyazı satırına yazılmaz.
    show("inter");
    show("lora");
    fireEvent.click(screen.getByRole("radio", { name: "Altyazı" }));
    await waitFor(() => expect(loaded).toHaveLength(2));
    await new Promise((done) => setTimeout(done, 0));
    const sample = () => document.querySelector("[data-font=inter] [data-part=yazi-ornegi]") as HTMLElement;
    expect(sample().style.fontFamily).toBe("");
    expect(document.querySelector("[data-font=lora]")!.textContent).not.toContain("kullanılamıyor");
    watchers.length = 0;
    fireEvent.click(screen.getByRole("radio", { name: "Başlık" }));
    show("inter");
    await waitFor(() => expect(sample().style.fontFamily).toContain("YSP-inter"));
    expect(posted.filter((p) => p.id === "inter" && p.role === "heading")).toHaveLength(1);
    watchers.length = 0;
    fireEvent.click(screen.getByRole("radio", { name: "Altyazı" }));
    show("inter");
    await waitFor(() => expect(sample().style.fontWeight).toBe("600"));
  });

  it("liste gelmeden kaldırılan satır güncellenmez", async () => {
    const view = renderIn(<Harness initial={{ heading: "inter", body: "", captionLook: "" }} />);
    view.unmount();
    await new Promise((done) => setTimeout(done, 0));
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("indirilmiş yüz adları verilince katalog sorulmaz; kapalıyken değiştirilemez", () => {
    renderIn(<Harness names={{ heading: "Oswald" }} reasons={{ heading: "Konuya uyuyor.", body: "Okunaklı." }} disabled />);
    expect(row()).toContain("Neden: Konuya uyuyor.");
    expect(row()).toContain("Neden: Okunaklı.");
    expect(row()).toContain("Başlık: Oswald · Altyazı: Otomatik (stile göre)");
    expect(fetch).not.toHaveBeenCalled();
    expect((screen.getByRole("button", { name: "Yazı tipini değiştir" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
