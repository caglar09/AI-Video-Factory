// @vitest-environment happy-dom
// Yeni arayüzün ortak bileşenleri: klavye, ekran okuyucu adı ve durumları.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocaleProvider } from "../../src/app/locale-provider.tsx";
import { OnayKarti } from "../../src/ui/kit/approve-card.tsx";
import { buttonClass, Dugme, EylemDugmesi } from "../../src/ui/kit/button.tsx";
import { Kart } from "../../src/ui/kit/card.tsx";
import { KarakterKutulari, type CharacterBox } from "../../src/ui/kit/character-boxes.tsx";
import { Secenek } from "../../src/ui/kit/choice-group.tsx";
import { costText, money, TutarSatiri, type Estimate } from "../../src/ui/kit/cost-line.tsx";
import { Pencere } from "../../src/ui/kit/dialog.tsx";
import { BosDurum } from "../../src/ui/kit/empty.tsx";
import { HataSatiri } from "../../src/ui/kit/failure-line.tsx";
import { YerindeMetin } from "../../src/ui/kit/inline-text.tsx";
import { nextIndex } from "../../src/ui/kit/list-keys.ts";
import { Menu } from "../../src/ui/kit/menu.tsx";
import { GorunumKutusu } from "../../src/ui/kit/look-cards.tsx";
import { HareketSecici, type MotionChoice } from "../../src/ui/kit/motion-choice.tsx";
import { ModelSecici, type ModelValue } from "../../src/ui/kit/model-select.tsx";
import { NotAlani } from "../../src/ui/kit/note-box.tsx";
import { CiktiKarti } from "../../src/ui/kit/output-card.tsx";
import { ProjeSecici } from "../../src/ui/kit/project-switch.tsx";
import { DurakCizgisi } from "../../src/ui/kit/stop-rail.tsx";
import { Anahtar } from "../../src/ui/kit/switch.tsx";
import { Bildirim } from "../../src/ui/kit/toast.tsx";
import { AracRayi } from "../../src/ui/kit/tool-rail.tsx";
import { MetinKutusu } from "../../src/ui/kit/text-field.tsx";
import { UstMenu } from "../../src/ui/kit/top-nav.tsx";
import { en, json, renderIn, tr } from "./fixtures.tsx";

const router = { refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const focused = () => document.activeElement as HTMLElement;
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const key = (name: string, over = {}) => fireEvent.keyDown(focused(), { key: name, ...over });

beforeEach(() => router.refresh.mockClear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("nextIndex", () => {
  it("uçlarda döner, ilgisiz tuşu bırakır", () => {
    expect([nextIndex("ArrowDown", 2, 3), nextIndex("ArrowUp", 0, 3), nextIndex("ArrowLeft", 2, 3), nextIndex("ArrowRight", 0, 3)]).toEqual([0, 2, 1, 1]);
    expect([nextIndex("Home", 2, 3), nextIndex("End", 0, 3), nextIndex("a", 0, 3), nextIndex("End", 0, 0)]).toEqual([0, 2, undefined, undefined]);
  });
});

describe("Dugme ve Kart", () => {
  it("adres verilince bağlantı, kapalı ya da meşgulken düğmedir", () => {
    renderIn(<><Dugme label="Claude: dene" onClick={() => {}}>Dene</Dugme><Dugme href="/a" part="x">Git</Dugme><Dugme href="/a" disabled>Kapalı</Dugme><Dugme href="/a" busy>Meşgul</Dugme></>);
    expect(screen.getByRole("link", { name: "Git" })).toMatchObject({ pathname: "/a", dataset: { part: "x" } });
    expect(button("Claude: dene").textContent).toBe("Dene");
    expect(button("Kapalı").disabled).toBe(true);
    expect(button("Meşgul").disabled).toBe(true);
    expect(button("Meşgul").getAttribute("aria-busy")).toBe("true");
  });
  it("eylemi çalıştırır; form dışında gönderme düğmesi değildir", () => {
    const onClick = vi.fn();
    renderIn(<EylemDugmesi action={{ label: "Yap", onClick }} look="light" size={36} />);
    fireEvent.click(button("Yap"));
    expect(onClick).toHaveBeenCalledOnce();
    expect(button("Yap").type).toBe("button");
    expect(buttonClass("primary", 48, true)).toContain("w-full");
  });
  it("kart çatısı iki ölçüde", () => {
    const { container } = renderIn(<><Kart part="a">1</Kart><Kart radius={16} tone="error">2</Kart></>);
    expect(container.querySelector('[data-part="a"]')!.className).toContain("rounded-[18px]");
    expect(container.lastElementChild!.className).toContain("border-kit-red");
  });
});

describe("UstMenu", () => {
  it("dar ekranda yana kaymaz; bağlantılar alt satıra sarılır", () => {
    renderIn(<UstMenu />);
    const header = document.querySelector<HTMLElement>('[data-part="ust-menu"]')!;
    expect(header.className).toContain("flex-wrap");
    expect(header.className).not.toContain("overflow-x-auto");
    const nav = screen.getByRole("navigation", { name: tr("common.nav") });
    expect(nav.className).toContain("max-[999px]:flex-wrap");
  });

  it("etkin sayfayı ve yalnız sıfırdan büyük rozetleri gösterir", () => {
    renderIn(<UstMenu active="jobs" counts={{ running: 1, waiting: 0, failed: 2 }} />);
    const nav = screen.getByRole("navigation", { name: tr("common.nav") });
    expect(within(nav).getAllByRole("link").map((a) => a.getAttribute("aria-label") ?? a.textContent)).toEqual(["Stüdyo", "Projeler", "Karakterler", "Kütüphane", "İşler", "1 iş sürüyor", "2 iş hata verdi"]);
    expect(within(nav).getByRole("link", { name: "İşler" }).getAttribute("aria-current")).toBe("page");
    expect(within(nav).getByRole("link", { name: "2 iş hata verdi" }).getAttribute("href")).toBe("/jobs?group=failed");
  });
  it("sayı gelmeden rozetsiz çizilir; dil düğmesi çerezi yazar ve sayfayı yeniler", () => {
    renderIn(<UstMenu active="settings" />, "en");
    expect(screen.getByRole("link", { name: "Jobs" }).getAttribute("aria-current")).toBeNull();
    expect(screen.getByRole("link", { name: "Settings" }).getAttribute("aria-current")).toBe("page");
    // Etkin Ayarlar düğmesi tasarımdaki gibi 14 px yan boşlukla çizilir (etkin değilken 12 px, kenarlık dahil).
    expect(screen.getByRole("link", { name: "Settings" }).className).toContain("px-3.5");
    expect(button("en").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button("tr"));
    expect(document.cookie).toContain("ys-lang=tr");
    expect(router.refresh).toHaveBeenCalledOnce();
  });
  it("yeni sürüm varken Ayarlar'da nokta ve okunan adı değişir", () => {
    renderIn(<UstMenu active="settings" update />);
    const link = screen.getByRole("link", { name: "Ayarlar, yeni sürüm var" });
    expect([link.getAttribute("href"), link.querySelector("[data-part=yeni-surum]") !== null]).toEqual(["/settings/connections", true]);
  });
  it("etkin sayfa verilmeden de çizilir", () => {
    renderIn(<UstMenu counts={{ running: 0, waiting: 3, failed: 0 }} />);
    expect(screen.getByRole("link", { name: "3 iş onay bekliyor" }).textContent).toBe("3");
    expect(document.querySelector("[aria-current]")).toBeNull();
  });
});

describe("AracRayi", () => {
  it("beş aracı sayar, etkin olanı işaretler; onPick yoksa düz bağlantıdır", () => {
    renderIn(<AracRayi active="photo" />);
    const links = within(screen.getByRole("navigation", { name: "Araçlar" })).getAllByRole("link");
    expect(links.map((a) => a.textContent)).toEqual(["Video", "Fotoğraf", "Karakter", "Oyun varlığı", "3D model"]);
    expect(links.map((a) => a.getAttribute("aria-current"))).toEqual([null, "true", null, null, null]);
    expect(links[3]!.getAttribute("href")).toBe("/?tool=game-asset");
    links[0]!.addEventListener("click", (event) => event.preventDefault());
    fireEvent.click(links[0]!);
  });
  it("onPick sayfa değiştirmeden seçer, yeni sekme tuşlarına karışmaz", () => {
    const onPick = vi.fn();
    renderIn(<AracRayi onPick={onPick} />, "en");
    const link = screen.getByRole("link", { name: "3D model" });
    expect(fireEvent.click(link)).toBe(false);
    expect(onPick).toHaveBeenCalledWith("model3d");
    link.addEventListener("click", (event) => event.preventDefault());
    for (const over of [{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }]) fireEvent.click(link, over);
    expect(onPick).toHaveBeenCalledOnce();
  });
});

describe("Secenek", () => {
  const options = [{ value: "a", label: "Bir" }, { value: "b", label: "İki", disabled: true }, { value: "c", label: "Üç", hint: "açıklama" }] as const;
  function Deneme({ first }: { first?: "a" | "c" }) {
    const [value, setValue] = useState<"a" | "b" | "c" | undefined>(first);
    return <Secenek label="Kaç" options={options} value={value} onChange={setValue} columns={2} part="kac" />;
  }
  it("ok tuşları kapalıyı atlayarak seçer ve odağı taşır", () => {
    renderIn(<Deneme first="a" />);
    const radio = (name: string) => screen.getByRole("radio", { name });
    expect(screen.getByRole("radiogroup", { name: "Kaç" }).style.gridTemplateColumns).toContain("repeat(2");
    radio("Bir").focus();
    key("ArrowRight");
    expect(focused().textContent).toBe("Üçaçıklama");
    expect(focused().getAttribute("aria-checked")).toBe("true");
    key("ArrowRight");
    expect(focused()).toBe(radio("Bir"));
    key("End");
    expect(focused().textContent).toContain("Üç");
    key("x");
    expect(focused().tabIndex).toBe(0);
    expect(radio("Bir").tabIndex).toBe(-1);
    fireEvent.click(radio("Bir"));
    expect(radio("Bir").getAttribute("aria-checked")).toBe("true");
  });
  it("seçim yokken Tab ilk açık seçeneğe gelir; simgeli seçenek ve boş liste", () => {
    renderIn(<><Deneme /><Secenek label="Tek" options={[{ value: "z", label: "Zil", icon: <i data-testid="simge" /> }]} value={undefined} onChange={() => {}} /><Secenek label="Boş" options={[]} value={undefined} onChange={() => {}} /></>);
    expect(screen.getByRole("radio", { name: "Bir" }).tabIndex).toBe(0);
    expect(screen.getByTestId("simge")).toBeTruthy();
    expect(within(screen.getByRole("radiogroup", { name: "Boş" })).queryAllByRole("radio")).toEqual([]);
  });
});

describe("GorunumKutusu", () => {
  it("üç görünüm; Gerçekçi'ye geçince gerçekçi stili, dönünce önceki stili önerir", () => {
    const looks: string[] = [];
    function Deneme({ first }: { first: string }) {
      const [look, setLook] = useState<"animation" | "drawing" | "realistic">("animation");
      const [style, setStyle] = useState(first);
      return <><GorunumKutusu part="gorunum" value={look} style={style} onChange={(next) => { looks.push(next); setLook(next); }} onStyleSuggest={setStyle} /><output>{style}</output></>;
    }
    renderIn(<Deneme first="manga-screentone" />);
    const box = (name: string) => screen.getByRole("radio", { name: new RegExp(`^${name}`) });
    const style = () => screen.getByRole("status").textContent;
    expect(screen.getByRole("radiogroup", { name: tr("look.title") }).dataset.part).toBe("gorunum");
    expect(screen.getAllByRole("radio").map((r) => r.getAttribute("aria-checked"))).toEqual(["true", "false", "false"]);
    fireEvent.click(box("Animasyon"));
    expect(looks).toEqual([]);
    fireEvent.click(box("Çizgi"));
    expect(style()).toBe("manga-screentone");
    fireEvent.click(box("Gerçekçi"));
    expect(style()).toBe("photoreal-cinematic");
    fireEvent.click(box("Çizgi"));
    expect(style()).toBe("manga-screentone");
    expect(looks).toEqual(["drawing", "realistic", "drawing"]);
  });
  it("stil verilmezse ya da öneri dinlenmiyorsa yalnız görünümü bildirir; İngilizce adlar", () => {
    const onChange = vi.fn();
    renderIn(<><GorunumKutusu value="drawing" onChange={onChange} /><GorunumKutusu value="drawing" style="auto" onChange={onChange} /></>, "en");
    for (const box of screen.getAllByRole("radio", { name: /^Realistic/ })) fireEvent.click(box);
    expect(onChange.mock.calls).toEqual([["realistic"], ["realistic"]]);
    expect(en("look.title")).toBe("How should it look?");
  });
});

describe("HareketSecici", () => {
  const usd = (amount: number): Estimate => ({ usd: amount, priceKnown: true, unknownProviders: [] });
  function Deneme({ look = "realistic", first = "animated", note = "", ...rest }: { look?: "animation" | "drawing" | "realistic"; first?: MotionChoice; note?: string; estimates?: Partial<Record<MotionChoice, Estimate>>; noService?: boolean }) {
    const [state, setState] = useState({ value: first, brief: note });
    return <HareketSecici part="hareket" look={look} {...state} onChange={setState} {...rest} />;
  }
  const row = () => screen.getByRole("button", { name: new RegExp(tr("look.motion")) });
  const field = () => screen.queryByRole("textbox", { name: tr("look.motion.brief") });
  const hint = () => document.getElementById(field()!.getAttribute("aria-describedby")!)!.textContent;

  it("satır kapalı açılır; seçim tutarıyla değişir, not doluyken tutar en çoktur", () => {
    renderIn(<Deneme estimates={{ animated: usd(6), mixed: usd(2) }} />);
    expect(row().getAttribute("aria-expanded")).toBe("false");
    expect(hint()).toBe(tr("look.motion.empty.animated"));
    fireEvent.click(row());
    expect(row().getAttribute("aria-expanded")).toBe("true");
    const group = screen.getByRole("radiogroup", { name: tr("look.motion") });
    expect(within(group).getAllByRole("radio").map((r) => r.textContent)).toEqual([expect.stringContaining("6,00"), expect.stringContaining("2,00"), tr("look.motion.still")]);
    fireEvent.click(within(group).getByRole("radio", { name: new RegExp(`^${tr("look.motion.mixed")}`) }));
    expect(row().textContent).toContain(tr("look.motion.mixed"));
    expect(hint()).toBe(tr("look.motion.empty.mixed"));
    fireEvent.change(field()!, { target: { value: "yalnız yolculuk" } });
    expect(hint()).toBe(tr("look.motion.upTo", { amount: money(2, "tr") }));
    fireEvent.click(within(group).getByRole("radio", { name: tr("look.motion.still") }));
    expect(hint()).toBe(tr("look.motion.off"));
    expect((field() as HTMLTextAreaElement).value).toBe("yalnız yolculuk");
  });

  it("tutar bilinmiyorsa uydurulmaz: listenin sonra çıkacağı yazar", () => {
    for (const estimates of [undefined, { animated: usd(0) }, { animated: { ...usd(3), priceKnown: false } }]) {
      renderIn(<Deneme note="yavaş" estimates={estimates} />);
      expect(hint()).toBe(tr("look.motion.later"));
      cleanup();
    }
  });

  it("Animasyon'da not alanı satırla açılır, yazılmış not hep görünür; Çizgi'de hiçbiri yok", () => {
    renderIn(<Deneme look="animation" first="mixed" />);
    expect(field()).toBeNull();
    fireEvent.click(row());
    expect(field()).not.toBeNull();
    cleanup();
    renderIn(<Deneme look="animation" note="yavaş" />);
    expect(field()).not.toBeNull();
    cleanup();
    expect(renderIn(<Deneme look="drawing" note="yavaş" />).container.textContent).toBe("");
  });

  it("servis bağlı değilse söyler; Hiçbiri seçiliyken gerek yoktur", () => {
    renderIn(<Deneme noService />);
    expect(screen.getByText(tr("look.motion.noService"))).toBeTruthy();
    cleanup();
    renderIn(<Deneme noService first="still" />);
    expect(screen.queryByText(tr("look.motion.noService"))).toBeNull();
  });
});

describe("Anahtar", () => {
  it("adı etiket, açıklaması ipucudur; basınca tersini bildirir", () => {
    const onChange = vi.fn();
    renderIn(<><Anahtar checked label="Altyazı" hint="Videonun altında" onChange={onChange} /><Anahtar checked={false} label="Müzik" onChange={onChange} disabled /></>);
    const on = screen.getByRole("switch", { name: "Altyazı" });
    expect(on.getAttribute("aria-checked")).toBe("true");
    expect(document.getElementById(on.getAttribute("aria-describedby")!)!.textContent).toBe("Videonun altında");
    fireEvent.click(on);
    expect(onChange).toHaveBeenCalledWith(false);
    const off = screen.getByRole("switch", { name: "Müzik" });
    expect(off).toMatchObject({ disabled: true });
    expect(off.getAttribute("aria-describedby")).toBeNull();
  });
});

describe("MetinKutusu", () => {
  it("etiketli alan; ipucu açıklama olarak okunur, sayı klavyesi ve gizli yazım", () => {
    const onChange = vi.fn();
    renderIn(<><MetinKutusu label="Adres" value="a" hint="Yalnız bu bilgisayar" onChange={onChange} part="adres" /><MetinKutusu label="Anahtar" type="password" value="" placeholder="Yapıştır" onChange={onChange} /><MetinKutusu label="Fiyat" type="number" value="" disabled onChange={onChange} /></>);
    const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
    fireEvent.change(field("Adres"), { target: { value: "b" } });
    expect(onChange).toHaveBeenCalledWith("b");
    expect(document.getElementById(field("Adres").getAttribute("aria-describedby")!)!.textContent).toBe("Yalnız bu bilgisayar");
    expect([field("Anahtar").type, field("Anahtar").placeholder, field("Anahtar").getAttribute("aria-describedby")]).toEqual(["password", "Yapıştır", null]);
    expect([field("Fiyat").type, field("Fiyat").inputMode, field("Fiyat").disabled]).toEqual(["text", "decimal", true]);
  });
});

describe("KarakterKutulari", () => {
  it("yalnız çizimi olan karakter hata değildir, nedenini söyler", () => {
    renderIn(<KarakterKutulari characters={[{ id: "j", name: "John", state: "drawn" }]} value={["j"]} max={2} use="photo" onChange={() => {}} onNew={() => {}} onComplete={() => {}} />);
    expect(screen.getByText("Yalnız çizgi videoda")).toBeTruthy();
    expect(screen.getByText("John yalnız çizgi videoda kullanılabiliyor.")).toBeTruthy();
    expect(screen.queryByText("Hata")).toBeNull();
  });

  const people: CharacterBox[] = [
    { id: "e", name: "Evliya", image: "/e.jpg", state: "incomplete" },
    { id: "m", name: "Mira", state: "ready" },
    { id: "p", name: "Piri", image: "/p.jpg", state: "preparing" },
    { id: "f", name: "Fatma", state: "failed" },
  ];
  function Deneme({ max, use = "video", first = [], onNew = () => {}, onComplete = () => {} }: { max: number; use?: "video" | "photo"; first?: string[]; onNew?: () => void; onComplete?: (id: string) => void }) {
    const [value, setValue] = useState(first);
    return <KarakterKutulari characters={people} value={value} max={max} use={use} onChange={setValue} onNew={onNew} onComplete={onComplete} />;
  }
  const picked = () => screen.getAllByRole("button", { pressed: true }).map((b) => b.textContent);
  it("sınır dolunca kalanlar kapanır ve nedeni yazar", () => {
    renderIn(<Deneme max={2} />);
    fireEvent.click(button(/^Mira/));
    fireEvent.click(button(/^Piri/));
    expect(picked()).toEqual(["MMira", "PiriHazırlanıyor"]);
    const group = screen.getByRole("group", { name: "Karakterler" });
    expect(document.getElementById(group.getAttribute("aria-describedby")!)!.textContent).toBe("En çok 2 karakter seçebilirsin");
    expect(button(/^Evliya/).getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(button(/^Evliya/));
    expect(picked()).toHaveLength(2);
    fireEvent.click(button(/^Mira/));
    expect(picked()).toEqual(["PiriHazırlanıyor"]);
  });
  it("tek seçimde yenisi eskisinin yerine geçer", () => {
    renderIn(<Deneme max={1} first={["m"]} />);
    fireEvent.click(button(/^Piri/));
    expect(picked()).toEqual(["PiriHazırlanıyor"]);
  });
  it("eksik ve hatalı seçili karakteri söyler, kurma ekranına götürür", () => {
    const onNew = vi.fn(), onComplete = vi.fn();
    renderIn(<Deneme max={4} first={["e", "f"]} onNew={onNew} onComplete={onComplete} />);
    expect(screen.getByText(/yandan ve arkadan çekimler kayabilir/i)).toBeTruthy();
    fireEvent.click(button("Görünümleri tamamla"));
    fireEvent.click(button("Nedenini gör"));
    expect(onComplete.mock.calls).toEqual([["e"], ["f"]]);
    fireEvent.click(button("Yeni"));
    expect(onNew).toHaveBeenCalledOnce();
  });
  it("videonun dışında resimlerden söz eder", () => {
    renderIn(<Deneme max={4} use="photo" first={["e"]} />, "en");
    expect(screen.getByText(/Pictures from the side/)).toBeTruthy();
  });
});

describe("ModelSecici", () => {
  const answer = {
    providers: [{ id: "omni:x", name: "Seedream", group: "OmniRoute" }, { id: "codex" }],
    agentOptions: [{ value: "opus", label: "Opus", group: "Claude" }, { value: "gpt", label: "GPT", group: "OmniRoute" }],
    effectiveDefaults: { "art-director": "opus", screenwriter: "yerel-model" },
  };
  const texts = (name: string) => within(screen.getByRole("combobox", { name })).getAllByRole("option").map((o) => o.textContent);
  function Deneme({ first = { model: "", backups: [] }, seen }: { first?: ModelValue; seen?: (v: ModelValue) => void }) {
    const [value, setValue] = useState(first);
    return <ModelSecici capability="t2i" value={value} onChange={(next) => { seen?.(next); setValue(next); }} label="Resmi çizen model" />;
  }
  it("yedek modelle aynı olamaz, model otomatikken kapalıdır", async () => {
    const fetcher = vi.fn(async (_url: string) => json(answer));
    vi.stubGlobal("fetch", fetcher);
    const seen = vi.fn();
    renderIn(<Deneme seen={seen} />);
    await waitFor(() => expect(texts("Resmi çizen model")).toEqual(["Otomatik", "Seedream", "codex"]));
    expect(fetcher.mock.calls[0]![0]).toBe("/api/model-options?capability=t2i&locale=tr");
    const model = screen.getByRole("combobox", { name: "Resmi çizen model" });
    const backup = screen.getByRole<HTMLSelectElement>("combobox", { name: "Olmazsa denenecek" });
    expect(backup.disabled).toBe(true);
    fireEvent.change(model, { target: { value: "omni:x" } });
    expect(texts("Olmazsa denenecek")).toEqual(["Otomatik", "codex"]);
    fireEvent.change(backup, { target: { value: "codex" } });
    fireEvent.change(model, { target: { value: "codex" } });
    fireEvent.change(model, { target: { value: "" } });
    expect(seen.mock.calls.map(([v]) => v)).toEqual([{ model: "omni:x", backups: [] }, { model: "omni:x", backups: ["codex"] }, { model: "codex", backups: [] }, { model: "", backups: [] }]);
  });
  it("model değişince farklı yedek durur; kayıtlı ama bağlı olmayan seçim görünür kalır", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(answer)));
    const seen = vi.fn();
    renderIn(<Deneme first={{ model: "eski", backups: ["codex"] }} seen={seen} />);
    expect(texts("Resmi çizen model")).toContain("eski");
    await waitFor(() => expect(texts("Resmi çizen model")).toContain("eski, bağlı değil"));
    fireEvent.change(screen.getByRole("combobox", { name: "Resmi çizen model" }), { target: { value: "omni:x" } });
    expect(seen).toHaveBeenCalledWith({ model: "omni:x", backups: ["codex"] });
  });
  it("yazı işinde listede olmayan kayıtlı Claude modeli seçilebilir kalır", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(answer)));
    renderIn(<ModelSecici role="art-director" value={{ model: "claude-opus-5-5", backups: [] }} onChange={() => {}} label="Yazı" />);
    await waitFor(() => expect(texts("Yazı")[0]).toBe("Otomatik, Opus"));
    expect(within(screen.getByRole("combobox", { name: "Yazı" })).getByRole<HTMLOptionElement>("option", { name: "claude-opus-5-5" }).disabled).toBe(false);
  });
  it("tek yedek görünür; sıranın kalanı korunur, Otomatik hepsini siler", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ providers: ["a", "b", "c", "d"].map((id) => ({ id })) })));
    const seen = vi.fn();
    renderIn(<Deneme first={{ model: "a", backups: ["b", "c", "d"] }} seen={seen} />);
    await waitFor(() => expect(texts("Olmazsa denenecek")).toEqual(["Otomatik", "b", "c", "d"]));
    const pick = (name: string, value: string) => fireEvent.change(screen.getByRole("combobox", { name }), { target: { value } });
    expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "Olmazsa denenecek" }).value).toBe("b");
    pick("Olmazsa denenecek", "c");
    pick("Resmi çizen model", "d");
    pick("Olmazsa denenecek", "");
    expect(seen.mock.calls.map(([v]) => v)).toEqual([{ model: "a", backups: ["c", "d"] }, { model: "d", backups: ["c"] }, { model: "d", backups: [] }]);
  });
  it("yazı işinde modelleri ve otomatik seçimin adını gösterir", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(answer)));
    const { rerender } = renderIn(<ModelSecici role="art-director" value={{ model: "", backups: [] }} onChange={() => {}} />);
    await waitFor(() => expect(texts("Model")).toEqual(["Otomatik, Opus", "Opus", "GPT"]));
    rerender(<LocaleProvider locale="tr"><ModelSecici role="screenwriter" value={{ model: "", backups: [] }} onChange={() => {}} /></LocaleProvider>);
    await waitFor(() => expect(texts("Model")[0]).toBe("Otomatik, yerel-model"));
  });
  it("cevap boşsa Claude modelleri, servis yoksa yalnız Otomatik kalır", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({})));
    renderIn(<><ModelSecici role="art-director" value={{ model: "", backups: [] }} onChange={() => {}} label="Yazı" /><ModelSecici capability="tts" value={{ model: "", backups: [] }} onChange={() => {}} label="Ses" /></>);
    await waitFor(() => expect(texts("Yazı").length).toBeGreaterThan(1));
    expect(texts("Ses")).toEqual(["Otomatik"]);
  });
  it("liste alınamazsa söyler; kapanan bileşene yazmaz", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({}, 500)));
    const { unmount } = renderIn(<Deneme />);
    await screen.findByText("Model listesi alınamadı.");
    unmount();
    for (const response of [json(answer), json({}, 500)]) {
      let release = (_: Response) => {};
      vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => { release = resolve; })));
      renderIn(<Deneme />).unmount();
      await act(async () => release(response));
    }
    expect(document.body.textContent).toBe("");
  });
});

describe("ProjeSecici", () => {
  const projects = [{ id: "e", name: "Evliya Çelebi", image: "/e.jpg" }, { id: "g", name: "Gökyüzü" }];
  function Deneme({ first, seen }: { first?: string; seen?: (id: string | undefined) => void }) {
    const [value, setValue] = useState(first);
    return <><ProjeSecici projects={projects} value={value} onChange={(id) => { seen?.(id); setValue(id); }} /><p>dışarısı</p></>;
  }
  const trigger = () => document.querySelector<HTMLButtonElement>('[data-part="proje-secici"]')!;
  it("klavyeyle açılır, gezilir, seçer ve odağı geri verir", () => {
    const seen = vi.fn();
    renderIn(<Deneme seen={seen} />);
    expect(trigger().textContent).toBe("Projesiz çalışıyorsun");
    trigger().focus();
    key("a");
    key("ArrowDown");
    expect(screen.getByRole("listbox", { name: "Projeler" })).toBeTruthy();
    expect(focused().textContent).toBe("Projesiz");
    key("ArrowDown");
    key("b");
    key("Enter");
    expect(seen).toHaveBeenLastCalledWith("e");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(focused()).toBe(trigger());
    expect(trigger().textContent).toBe("Çalıştığın projeEvliya Çelebi");
    fireEvent.click(trigger());
    expect(focused().getAttribute("aria-selected")).toBe("true");
    key("End");
    key(" ");
    expect(seen).toHaveBeenLastCalledWith("g");
    expect(trigger().querySelector("img")).toBeNull();
  });
  it("aynı seçim haber vermez; Esc, dışarı basma ve düğme kapatır", () => {
    const seen = vi.fn();
    renderIn(<Deneme first="e" seen={seen} />);
    fireEvent.click(trigger());
    fireEvent.click(screen.getByRole("option", { name: "Evliya Çelebi" }));
    expect(seen).not.toHaveBeenCalled();
    fireEvent.click(trigger());
    key("Escape");
    expect(focused()).toBe(trigger());
    expect(trigger().getAttribute("aria-expanded")).toBe("false");
    key("Escape");
    fireEvent.click(trigger());
    fireEvent.pointerDown(screen.getByRole("listbox"));
    expect(screen.getByRole("listbox")).toBeTruthy();
    fireEvent.pointerDown(screen.getByText("dışarısı"));
    expect(screen.queryByRole("listbox")).toBeNull();
    fireEvent.click(trigger());
    fireEvent.click(trigger());
    expect(screen.queryByRole("listbox")).toBeNull();
    fireEvent.click(trigger());
    fireEvent.click(screen.getByRole("option", { name: "Projesiz" }));
    expect(seen).toHaveBeenLastCalledWith(undefined);
  });
  it("seçili proje listede yokken Projesiz seçimi haber verir", () => {
    const seen = vi.fn();
    renderIn(<Deneme first="silinmis" seen={seen} />);
    fireEvent.click(trigger());
    fireEvent.click(screen.getByRole("option", { name: "Projesiz" }));
    expect(seen.mock.calls).toEqual([[undefined]]);
  });
  it("liste ekrana sabitlenir: sığmazsa yukarı açılır, kaydırınca düğmeyi izler", () => {
    let at = { top: 100, bottom: 152, left: 900, right: 1100 };
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return (this === trigger() ? at : { height: 340, width: 288 }) as unknown as DOMRect;
    });
    vi.stubGlobal("innerHeight", 768);
    vi.stubGlobal("innerWidth", 1100);
    renderIn(<Deneme />);
    fireEvent.click(trigger());
    const popup = screen.getByRole("listbox").parentElement!;
    expect(popup.className).toMatch(/(^| )fixed /);
    expect(popup.style).toMatchObject({ top: "158px", bottom: "auto", left: "806px", maxHeight: "604px" });
    at = { top: 600, bottom: 652, left: 40, right: 240 };
    fireEvent.scroll(window);
    expect(popup.style).toMatchObject({ top: "auto", bottom: "174px", left: "40px", maxHeight: "588px" });
    fireEvent.scroll(screen.getByRole("listbox"));
    expect(screen.getByRole("listbox")).toBeTruthy();
    rect.mockRestore();
  });
  it("odak dışarı gidince kapanır, içeride gezinince açık kalır", () => {
    renderIn(<><Deneme /><button type="button">sonraki</button></>);
    fireEvent.click(trigger());
    act(() => button("Yeni proje").focus());
    expect(screen.getByRole("listbox")).toBeTruthy();
    act(() => button("sonraki").focus());
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(focused()).toBe(button("sonraki"));
  });
  it("yeni proje açar, hatayı söyler ve yeni projeyi seçer", async () => {
    const answers = [json({ error: "Ad gerekli" }, 400), json({}, 500), json({ project: { id: "y", name: "Yeni iş" } }, 201)];
    const fetcher = vi.fn(async (_url: string, _init: RequestInit) => answers.shift()!);
    vi.stubGlobal("fetch", fetcher);
    const seen = vi.fn();
    renderIn(<Deneme seen={seen} />);
    fireEvent.click(trigger());
    fireEvent.click(button("Yeni proje"));
    expect(button("Oluştur").disabled).toBe(true);
    fireEvent.change(screen.getByRole("textbox", { name: "Projenin adı" }), { target: { value: " Yeni iş " } });
    fireEvent.click(button("Oluştur"));
    expect((await screen.findByRole("alert")).textContent).toBe("Ad gerekli");
    fireEvent.click(button("Oluştur"));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(tr("common.failed")));
    fireEvent.click(button("Oluştur"));
    await waitFor(() => expect(seen).toHaveBeenCalledWith("y"));
    expect(JSON.parse(fetcher.mock.calls[2]![1].body as string)).toEqual({ name: "Yeni iş" });
    expect(trigger().textContent).toContain("Yeni iş");
  });
});

describe("Menu", () => {
  const items = (onSelect = vi.fn(), onDelete = vi.fn()) => [
    { label: "Aç", href: "/ac" },
    { label: "Kapalı", onSelect, disabled: true },
    { label: "Kopyala", onSelect },
    { label: "Sil", danger: true, onSelect: onDelete },
  ];
  it("ok tuşlarıyla açılır, kapalı öğeyi atlar, Esc odağı düğmeye döndürür", () => {
    renderIn(<Menu items={items()} />);
    const more = button("Diğer işlemler");
    more.focus();
    key("a");
    expect(screen.queryByRole("menu")).toBeNull();
    key("ArrowDown");
    expect(focused().textContent).toBe("Aç");
    key("ArrowDown");
    expect(focused().textContent).toBe("Kopyala");
    key("z");
    key("End");
    expect(focused().textContent).toBe("Sil");
    key("Escape");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(focused()).toBe(more);
    key("ArrowUp");
    expect(focused().textContent).toBe("Sil");
    key("Tab");
    expect(screen.queryByRole("menu")).toBeNull();
  });
  it("indirme öğesi düz bağlantıdır, basınca menü kapanır; kapalı indirme düğme olarak durur", () => {
    renderIn(<Menu items={[{ label: "İndir", href: "/api/assets/a.png", download: "" }, { label: "İndir kapalı", href: "/api/assets/b.png", download: "b.png", disabled: true }]} />);
    fireEvent.click(button("Diğer işlemler"));
    const link = screen.getByRole("menuitem", { name: "İndir" });
    expect([link.tagName, link.getAttribute("href"), link.getAttribute("download")]).toEqual(["A", "/api/assets/a.png", ""]);
    expect(screen.getByRole("menuitem", { name: "İndir kapalı" }).tagName).toBe("BUTTON");
    link.addEventListener("click", (event) => event.preventDefault());
    fireEvent.click(link);
    expect(screen.queryByRole("menu")).toBeNull();
  });
  it("seçince kapanır ve çalıştırır; kapalı öğe çalışmaz, bağlantı da kapatır", () => {
    const onSelect = vi.fn(), onDelete = vi.fn();
    renderIn(<Menu items={items(onSelect, onDelete)} label="Kart menüsü" />);
    const more = button("Kart menüsü");
    fireEvent.click(more);
    expect(screen.getByRole("menu", { name: "Kart menüsü" }).id).toBe(more.getAttribute("aria-controls"));
    fireEvent.keyDown(more, { key: "ArrowDown" });
    fireEvent.click(screen.getByRole("menuitem", { name: "Kapalı" }));
    expect(onSelect).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("menuitem", { name: "Sil" }));
    expect(onDelete).toHaveBeenCalledOnce();
    expect(focused()).toBe(more);
    fireEvent.click(more);
    const link = screen.getByRole("menuitem", { name: "Aç" });
    link.addEventListener("click", (event) => event.preventDefault());
    fireEvent.click(link);
    expect(screen.queryByRole("menu")).toBeNull();
  });
  it("dışarı basınca, sayfa kayınca ve düğmeye yeniden basınca kapanır", () => {
    renderIn(<><Menu items={items()} /><p>dışarısı</p></>);
    const more = button("Diğer işlemler");
    for (const shut of [() => fireEvent.pointerDown(screen.getByText("dışarısı")), () => fireEvent.scroll(window), () => fireEvent.click(more)]) {
      fireEvent.click(more);
      expect(screen.getByRole("menu")).toBeTruthy();
      shut();
      expect(screen.queryByRole("menu")).toBeNull();
    }
  });
  it("menünün kendi içinde kaydırmak onu kapatmaz", () => {
    renderIn(<Menu items={[{ label: "Sil", onSelect: () => {} }]} />);
    fireEvent.click(button("Diğer işlemler"));
    fireEvent.scroll(screen.getByRole("menu"));
    expect(screen.getByRole("menu")).toBeTruthy();
    fireEvent.scroll(document);
    expect(screen.queryByRole("menu")).toBeNull();
  });
  it("aşağıda yer yoksa yukarı açılır; bütün öğeler kapalıyken de açılır", () => {
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return (this.getAttribute("role") === "menu" ? { height: 200, width: 150 } : { top: 700, bottom: 740, right: 300 }) as unknown as DOMRect;
    });
    vi.stubGlobal("innerHeight", 768);
    renderIn(<Menu items={[{ label: "Kapalı", onSelect: () => {}, disabled: true }]} />);
    fireEvent.click(button("Diğer işlemler"));
    expect(screen.getByRole("menu").style).toMatchObject({ bottom: "74px", left: "150px" });
    rect.mockRestore();
  });
});

describe("Pencere", () => {
  function Deneme({ onClose = () => {}, children = <button type="button">Son</button> }: { onClose?: () => void; children?: ReactNode }) {
    const [open, setOpen] = useState(false);
    return <><button type="button" onClick={() => setOpen(true)}>Aç</button><Pencere open={open} title="Stil seç" size="large" onClose={() => { onClose(); setOpen(false); }}>{children}</Pencere></>;
  }
  const openIt = () => { button("Aç").focus(); fireEvent.click(button("Aç")); return screen.getByRole<HTMLDialogElement>("dialog", { name: "Stil seç" }); };
  it("kapanınca odak açan düğmeye döner", () => {
    renderIn(<Deneme />);
    const dialog = openIt();
    expect(dialog.open).toBe(true);
    button("Kapat").focus();
    fireEvent.click(button("Kapat"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(focused()).toBe(button("Aç"));
  });
  it("Tab pencerenin içinde döner", () => {
    renderIn(<Deneme />);
    openIt();
    button("Son").focus();
    key("Tab");
    expect(focused()).toBe(button("Kapat"));
    key("Tab", { shiftKey: true });
    expect(focused()).toBe(button("Son"));
    key("Tab", { shiftKey: true });
    key("a");
    expect(focused()).toBe(button("Son"));
  });
  it("Tab odaklanamayan ve görünmeyen öğeleri saymaz", () => {
    renderIn(
      <Deneme>
        <Secenek label="Tür" value="a" onChange={() => {}} options={[{ value: "a", label: "Bir" }, { value: "b", label: "İki" }]} />
        <div style={{ display: "none" }}><button type="button">Gizli</button></div>
      </Deneme>,
    );
    openIt();
    const chosen = screen.getByRole("radio", { name: "Bir" });
    chosen.focus();
    key("Tab");
    expect(focused()).toBe(button("Kapat"));
    key("Tab", { shiftKey: true });
    expect(focused()).toBe(chosen);
  });
  it("Esc ve dışarı basma kapatır; içeri basma ve içerideki iptal kapatmaz", () => {
    const onClose = vi.fn();
    renderIn(<Deneme onClose={onClose}><input aria-label="Ara" data-autofocus /></Deneme>);
    let dialog = openIt();
    expect(focused().getAttribute("aria-label")).toBe("Ara");
    fireEvent.pointerDown(screen.getByText("Stil seç"));
    // React "cancel" olayını kabartmaz; içeriden gelen olay kabaran hâliyle denenir.
    fireEvent(screen.getByLabelText("Ara"), new Event("cancel", { bubbles: true }));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(onClose).toHaveBeenCalledTimes(1);
    dialog = openIt();
    fireEvent.pointerDown(dialog);
    expect(onClose).toHaveBeenCalledTimes(2);
  });
  it("tarayıcı kendisi kapatırsa ekran da kapanır", () => {
    const onClose = vi.fn();
    renderIn(<Deneme onClose={onClose} />);
    const dialog = openIt();
    fireEvent(dialog, new Event("close"));
    expect(onClose).not.toHaveBeenCalled();
    act(() => dialog.close());
    expect(onClose).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("CiktiKarti", () => {
  const item = { id: "1", title: "Avlu", sub: "Fotoğraf, dün", href: "/library/1", image: "/a.jpg" };
  it("resim sonucu açar, kutu seçer, Shift aralık ister", () => {
    const onSelect = vi.fn();
    const { rerender } = renderIn(<CiktiKarti item={item} selectable onSelect={onSelect} menu={[{ label: "İndir", href: "/i" }]} />);
    expect(screen.getByRole("link", { name: "Avlu sonucunu aç" }).getAttribute("href")).toBe("/library/1");
    fireEvent.click(button("Avlu seç"));
    fireEvent.click(button("Avlu seç"), { shiftKey: true });
    expect(onSelect.mock.calls).toEqual([["1", false], ["1", true]]);
    expect(button("Diğer işlemler")).toBeTruthy();
    rerender(<LocaleProvider locale="en"><CiktiKarti item={item} selectable selected /></LocaleProvider>);
    expect(button("Select Avlu").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button("Select Avlu"));
  });
  it("resimsiz ve seçimsiz hâli", () => {
    renderIn(<CiktiKarti item={{ ...item, image: undefined }} menu={[]} />);
    expect(document.querySelector("img")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("DurakCizgisi", () => {
  const stops = [{ id: "script", label: "Senaryo", done: true, href: "/v/script" }, { id: "cast", label: "Kadro", href: "/v/cast" }, { id: "preview", label: "Önizleme" }];
  it("biten durak açılır, etkin olan işaretlidir, sıradaki kapalıdır", () => {
    renderIn(<DurakCizgisi title="Rüya" sub="Video, 1 dakika" stops={stops} active="cast" detailsHref="/v/details" />);
    const nav = screen.getByRole("navigation", { name: "Video durakları" });
    expect(within(nav).getAllByRole("link").map((a) => a.textContent)).toEqual(["Senaryo, tamamlandı", "2Kadro"]);
    expect(nav.querySelector('[aria-current="step"]')!.textContent).toBe("2Kadro");
    expect(within(nav).getByText("2/3")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "Rüya" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Ayrıntı ve log" }).getAttribute("href")).toBe("/v/details");
  });
  it("karakter adımları; etkin adım bağlantı olmayabilir", () => {
    renderIn(<DurakCizgisi title="Evliya" kind="character" stops={stops} active="preview" />, "en");
    const nav = screen.getByRole("navigation", { name: "Steps" });
    expect(nav.querySelector('[aria-current="step"]')!.tagName).toBe("SPAN");
    expect(screen.queryByRole("link", { name: en("common.stops.details") })).toBeNull();
  });
});

describe("costText", () => {
  const base: Estimate = { usd: null, priceKnown: false, unknownProviders: [] };
  const say = (over: Partial<Estimate>, locale: "tr" | "en" = "tr") => costText({ ...base, ...over }, locale === "tr" ? tr : en, locale);
  it("bilinen tutar dilin yazımıyla", () => {
    expect(money(1.5, "tr")).toBe("$1,50");
    expect(money(1234.5, "en")).toBe("$1,234.50");
    expect(say({ usd: 0.4, priceKnown: true, minutes: 3.6 })).toBe("Yaklaşık 4 dakika · yaklaşık $0,40");
    expect(say({ usd: 1.34, priceKnown: true, ceiling: true }, "en")).toBe("Up to $1.34");
    expect(say({ usd: 0.004, priceKnown: true, minutes: 0.2 }, "en")).toBe("About 1 minute · under $0.01");
  });
  it("sıfırın nedenini yazar", () => {
    expect(say({ usd: 0, priceKnown: true, paidBy: "subscription" })).toBe("Aboneliğinden gider");
    expect(say({ usd: 0, priceKnown: true, paidBy: "local" }, "en")).toBe("On this computer, free");
    expect(say({ usd: 0, priceKnown: true })).toBe("Ek tutar yok");
  });
  it("bilinmeyene sayı, ücretsiz ya da en çok demez", () => {
    expect(say({ unknownProviders: ["codex"] })).toBe("codex fiyat bildirmiyor");
    expect(say({ usd: 0, unknownProviders: ["OmniRoute"], ceiling: true, paidBy: "local" })).toBe("OmniRoute fiyat bildirmiyor");
    expect(say({ usd: 1.1, unknownProviders: ["OmniRoute", "codex"], ceiling: true }, "en")).toBe("About $1.10 · OmniRoute and codex do not report prices");
    expect(say({ usd: null, priceKnown: true })).toBe("Servis fiyat bildirmiyor");
  });
  it("satır olarak", () => {
    renderIn(<TutarSatiri estimate={{ ...base, unknownProviders: ["OmniRoute"] }} part="tutar" />);
    expect(document.querySelector('[data-part="tutar"]')!.textContent).toBe("OmniRoute fiyat bildirmiyor");
  });
});

describe("OnayKarti ve BosDurum", () => {
  it("tek ana düğme, tutar ve not", () => {
    const onClick = vi.fn();
    renderIn(<OnayKarti title="Senaryo hazır" note="Çizimler başlar." action={{ label: "Kadroya geç", onClick }} cost={{ usd: 0.4, priceKnown: true, unknownProviders: [] }}>5 sahne</OnayKarti>);
    expect(screen.getByRole("heading", { name: "Senaryo hazır" })).toBeTruthy();
    expect(document.body.textContent).toBe("Senaryo hazır5 sahneKadroya geçYaklaşık $0,40Çizimler başlar.");
    fireEvent.click(button("Kadroya geç"));
    expect(onClick).toHaveBeenCalledOnce();
  });
  it("en az hâlleri", () => {
    renderIn(<><OnayKarti title="Hazır" action={{ label: "Geç", href: "/g" }} /><BosDurum text="Henüz iş yok" action={{ label: "Başla", href: "/" }} /><BosDurum text="Boş" /></>);
    expect(screen.getAllByRole("link").map((a) => a.textContent)).toEqual(["Geç", "Başla"]);
    expect(screen.getByText("Boş")).toBeTruthy();
  });
});

describe("NotAlani", () => {
  it("boşken kapalı, gönderince boşalır", async () => {
    const onSubmit = vi.fn(async () => {});
    renderIn(<NotAlani placeholder="Örneğin daha kısa" submitLabel="Notla yeniden yaz" onSubmit={onSubmit} />);
    const box = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Beğenmediysen not yaz" });
    expect(button("Notla yeniden yaz").disabled).toBe(true);
    fireEvent.change(box, { target: { value: "  Kısalt " } });
    fireEvent.click(button("Notla yeniden yaz"));
    await waitFor(() => expect(box.value).toBe(""));
    expect(onSubmit).toHaveBeenCalledWith("Kısalt");
  });
  it("allowEmpty boş notla göndermeye izin verir", async () => {
    const onSubmit = vi.fn();
    const at = (disabled: boolean) => <LocaleProvider locale="tr"><NotAlani allowEmpty disabled={disabled} submitLabel="Yeniden çiz" onSubmit={onSubmit} /></LocaleProvider>;
    const { rerender } = render(at(true));
    expect(button("Yeniden çiz").disabled).toBe(true);
    rerender(at(false));
    await act(async () => fireEvent.click(button("Yeniden çiz")));
    expect(onSubmit.mock.calls).toEqual([[""]]);
  });
  it("hata olursa yazı durur", async () => {
    const errors = [new Error("Servis kapalı"), new Error()];
    renderIn(<NotAlani label="Not" submitLabel="Gönder" onSubmit={() => { throw errors.shift(); }} />);
    const box = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Not" });
    fireEvent.change(box, { target: { value: "x" } });
    fireEvent.click(button("Gönder"));
    expect((await screen.findByRole("alert")).textContent).toBe("Servis kapalı");
    expect(box.value).toBe("x");
    fireEvent.click(button("Gönder"));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(tr("common.failed")));
  });
});

describe("YerindeMetin", () => {
  function Deneme({ save = async () => {}, impact, onUndo }: { save?: (text: string) => Promise<void>; impact?: string; onUndo?: () => void }) {
    const [value, setValue] = useState("Bir çocuk doğdu.");
    return <YerindeMetin label="Sahne 1" value={value} impact={impact} onUndo={onUndo} onSave={async (text) => { await save(text); setValue(text); }} />;
  }
  const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Sahne 1" });
  const type = (value: string) => fireEvent.change(box(), { target: { value } });
  it("değişince düğmeler çıkar, kaydedince gider ve odak metne döner", async () => {
    let release = () => {};
    renderIn(<Deneme save={() => new Promise<void>((resolve) => { release = resolve; })} />);
    expect(screen.queryByRole("button")).toBeNull();
    type("Bir çocuk doğdu. ");
    expect(screen.queryByRole("button")).toBeNull();
    type("Evliya doğdu.");
    fireEvent.click(button("Kaydet"));
    expect(button("Kaydediliyor…").disabled).toBe(true);
    expect(box().readOnly).toBe(true);
    await act(async () => release());
    expect(screen.queryByRole("button")).toBeNull();
    expect(box().value).toBe("Evliya doğdu.");
    expect(focused()).toBe(box());
  });
  it("Vazgeç ve Esc eski metne döner; boş metin kaydedilmez", () => {
    renderIn(<Deneme />);
    type("a");
    fireEvent.click(button("Vazgeç"));
    expect(box().value).toBe("Bir çocuk doğdu.");
    fireEvent.keyDown(box(), { key: "Escape" });
    type("  ");
    expect(button("Kaydet").disabled).toBe(true);
    fireEvent.keyDown(box(), { key: "b" });
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(box().value).toBe("Bir çocuk doğdu.");
  });
  it("etkisini söyler, hatayı gösterir, son kaydı geri alır", async () => {
    const errors = [new Error("Kaydedilemedi"), new Error()];
    const onUndo = vi.fn();
    renderIn(<Deneme save={async () => { throw errors.shift(); }} impact="Bu sahnenin sesi yenilenecek." onUndo={onUndo} />);
    fireEvent.click(button("Geri al"));
    expect(onUndo).toHaveBeenCalledOnce();
    type("b");
    expect(screen.getByText("Bu sahnenin sesi yenilenecek.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Geri al" })).toBeNull();
    fireEvent.click(button("Kaydet ve yenile"));
    expect((await screen.findByRole("alert")).textContent).toBe("Kaydedilemedi");
    expect(box().value).toBe("b");
    fireEvent.click(button("Kaydet ve yenile"));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(tr("common.failed")));
  });
  it("kaydedilmemiş değişikliği bildirir; kaydedince, vazgeçince ve kapanınca kalkar", async () => {
    const seen: boolean[] = [];
    const at = (value: string) => <LocaleProvider locale="tr"><YerindeMetin label="Sahne 1" value={value} onSave={() => {}} onDirtyChange={(dirty) => seen.push(dirty)} /></LocaleProvider>;
    const { rerender, unmount } = render(at("a"));
    expect(seen).toEqual([]);
    type("b");
    type("bc");
    expect(seen).toEqual([true]);
    fireEvent.click(button("Vazgeç"));
    expect(seen).toEqual([true, false]);
    type("d");
    await act(async () => fireEvent.click(button("Kaydet")));
    expect(seen).toEqual([true, false, true]);
    rerender(at("d"));
    expect(seen).toEqual([true, false, true, false]);
    type("e");
    unmount();
    expect(seen).toEqual([true, false, true, false, true, false]);
  });
  it("kayıt sırasında ekrandan kalkarsa sorun çıkmaz", async () => {
    let release = () => {};
    const { unmount } = renderIn(<Deneme save={() => new Promise<void>((resolve) => { release = resolve; })} />);
    type("c");
    fireEvent.click(button("Kaydet"));
    unmount();
    await act(async () => release());
    expect(document.body.textContent).toBe("");
  });
});

describe("Bildirim", () => {
  it("canlı bölge hep durur; süre dolunca kapanır, üstünde durulurken beklemez", () => {
    vi.useFakeTimers();
    const onClose = vi.fn(), undo = vi.fn();
    const at = (text?: string) => <Bildirim text={text} action={{ label: "Geri al", onClick: undo }} onClose={onClose} />;
    const { rerender } = renderIn(at());
    const region = screen.getByRole("status");
    expect(region.textContent).toBe("");
    rerender(<LocaleProvider locale="tr">{at("Kaydedildi")}</LocaleProvider>);
    expect(region.textContent).toBe("KaydedildiGeri al");
    const box = region.firstElementChild!;
    fireEvent.pointerEnter(box);
    act(() => vi.advanceTimersByTime(20_000));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.pointerLeave(box);
    fireEvent.focus(button("Geri al"));
    act(() => vi.advanceTimersByTime(20_000));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(button("Geri al"));
    expect(undo).toHaveBeenCalledOnce();
    fireEvent.blur(button("Geri al"));
    act(() => vi.advanceTimersByTime(8000));
    expect(onClose).toHaveBeenCalledOnce();
  });
  it("ekran arada yeniden çizilse de 8 saniyede kapanır", () => {
    vi.useFakeTimers();
    const closed = vi.fn();
    const at = (n: number) => <Bildirim text="Kaydedildi" onClose={() => closed(n)} />;
    const { rerender } = renderIn(at(1));
    act(() => vi.advanceTimersByTime(5000));
    rerender(<LocaleProvider locale="tr">{at(2)}</LocaleProvider>);
    act(() => vi.advanceTimersByTime(3000));
    expect(closed.mock.calls).toEqual([[2]]);
  });
  it("aynı metin yeniden gösterilince (id değişince) süre baştan başlar", () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    const at = (id: number) => <LocaleProvider locale="tr"><Bildirim id={id} text="Kaydedildi" onClose={onClose} /></LocaleProvider>;
    const { rerender } = render(at(1));
    const first = screen.getByText("Kaydedildi");
    act(() => vi.advanceTimersByTime(6000));
    rerender(at(2));
    // Ekran okuyucu aynı cümleyi ancak yeni öğe gelince yeniden okur.
    expect(screen.getByText("Kaydedildi")).not.toBe(first);
    act(() => vi.advanceTimersByTime(6000));
    expect(onClose).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(2000));
    expect(onClose).toHaveBeenCalledOnce();
  });
  it("pencere açıkken onun içinde görünür; pencere açılıp kapanınca yer değiştirir ve süresi dolar", () => {
    vi.useFakeTimers();
    const onClose = vi.fn(), undo = vi.fn(), shut = vi.fn();
    const at = (outer: boolean, inner: boolean) => (
      <LocaleProvider locale="tr">
        <Pencere open={outer} title="Dış" onClose={shut}><button type="button">Son</button></Pencere>
        <Pencere open={inner} title="İç" onClose={shut}>iç</Pencere>
        <Bildirim text="Kaydedildi" action={{ label: "Geri al", onClick: undo }} onClose={onClose} />
      </LocaleProvider>
    );
    const { rerender } = render(at(false, false));
    const home = () => screen.getByText("Kaydedildi").closest("dialog")?.querySelector("h2")!.textContent;
    expect(home()).toBeUndefined();
    rerender(at(true, false));
    expect(home()).toBe("Dış");
    expect(screen.getByText("Kaydedildi").closest('[role="status"]')).toBeTruthy();
    // Penceredeki Tab döngüsü "Geri al"ı da kapsar.
    button("Geri al").focus();
    key("Tab");
    expect(focused().getAttribute("aria-label")).toBe("Kapat");
    key("Tab", { shiftKey: true });
    expect(focused()).toBe(button("Geri al"));
    fireEvent.pointerDown(focused());
    fireEvent.click(focused());
    expect(undo).toHaveBeenCalledOnce();
    expect(shut).not.toHaveBeenCalled();
    rerender(at(true, true));
    expect(home()).toBe("İç");
    rerender(at(true, false));
    expect(home()).toBe("Dış");
    // Üstünde durulurken pencere kapanırsa "üstünden çekildi" olayı gelmez; bildirim takılı kalmamalı.
    fireEvent.pointerEnter(screen.getByText("Kaydedildi").parentElement!);
    rerender(at(false, false));
    expect(home()).toBeUndefined();
    act(() => vi.advanceTimersByTime(8000));
    expect(onClose).toHaveBeenCalledOnce();
  });
  it("canlı bölge sunucunun gönderdiği sayfada da vardır", () => {
    const html = renderToString(<LocaleProvider locale="tr"><Bildirim text="Kaydedildi" onClose={() => {}} /></LocaleProvider>);
    expect(html).toMatch(/^<div role="status" aria-live="polite"[^>]*><\/div>$/);
  });
  it("eylemsiz bildirim", () => {
    renderIn(<Bildirim text="Kaydedildi" onClose={() => {}} />);
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("HataSatiri", () => {
  it("tek cümle ve eylemin düğmesi", () => {
    const onAction = vi.fn();
    const { rerender } = renderIn(<HataSatiri failure={{ sentence: "OmniRoute zamanında cevap vermedi", action: "retry" }} onAction={onAction} />);
    expect(screen.getByRole("alert").textContent).toBe("OmniRoute zamanında cevap vermediTekrar dene");
    fireEvent.click(button("Tekrar dene"));
    expect(onAction).toHaveBeenCalledWith("retry");
    const show = (action: "connections" | "models" | "wait", text?: string) => rerender(<LocaleProvider locale="tr"><HataSatiri failure={{ sentence: "Olmadı", action, button: text }} onAction={onAction} /></LocaleProvider>);
    show("connections");
    expect(screen.getByRole("link", { name: "Bağlantılarda düzelt" }).getAttribute("href")).toBe("/settings/connections");
    show("models");
    expect(screen.getByRole("link", { name: "Görev modellerini aç" }).getAttribute("href")).toBe("/settings/models");
    // Cümleye özel düğme sözü, eylemin genel sözünün yerine yazılır.
    show("connections", "Sınırı düzelt");
    expect(screen.getByRole("link", { name: "Sınırı düzelt" })).toBeTruthy();
    show("wait");
    expect(screen.getByRole("alert").textContent).toBe("Olmadı");
    rerender(<LocaleProvider locale="tr"><HataSatiri failure={{ sentence: "Olmadı", action: "retry", button: "Yeniden çiz" }} onAction={onAction} /></LocaleProvider>);
    expect(button("Yeniden çiz")).toBeTruthy();
  });
});
