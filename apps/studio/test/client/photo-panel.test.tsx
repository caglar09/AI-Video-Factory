// @vitest-environment happy-dom
// Stüdyo'nun fotoğraf paneli (F10): eski foto formunun davranışları yeni yerlerinde (§5.3, §6.12, §7.8).
import { isProjectStyle } from "../../src/app/studio/panel-common.tsx";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PhotoPanel, photoCount, photoInput, type PhotoPanelProps } from "../../src/app/studio/photo-panel.tsx";
import type { PhotoValues, StudioCharacter, StudioProject } from "../../src/app/studio/types.ts";
import { json, renderIn } from "./fixtures.tsx";

const router = { push: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const ID = (n: number) => `0000000${n}-0000-4000-8000-000000000000`;
const blob = (n: number) => `/api/assets/gallery/blobs/${String(n).repeat(64).slice(0, 64)}.png`;

const base: PhotoValues = { prompts: [""], characterIds: [], refs: [], aspect: "1:1", style: "auto", count: 1, size: "medium", improve: false, styleLock: false, limit: "", model: "", backups: [], improveModel: "" };
const char = (id: string, name: string, state: StudioCharacter["state"] = "ready", order = 0): StudioCharacter => ({ id, name, state, usable: state === "ready" || state === "incomplete", order, image: `/c/${id}.png` });
const projects: StudioProject[] = [
  { id: "p1", name: "Evliya", defaultStylePackId: "flat-explainer", defaultCharacterIds: ["evliya"], aspect: "16:9" },
  { id: "p2", name: "Boş" },
];

type Answer = { status?: number; body?: unknown } | Error;
let works: Answer[];
let estimate: Record<string, unknown>;
/** Son gönderilen tutar tahmini isteğinin gövdesi. */
const lastEstimate = () => JSON.parse(String(api.mock.calls.filter(([url]) => url === "/api/estimate").at(-1)![1].body)) as Record<string, unknown>;
let api: ReturnType<typeof vi.fn>;

beforeEach(() => {
  localStorage.clear();
  works = [];
  estimate = { totalUsd: 0.04, providerId: "fal:flux", priceKnown: true };
  api = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/estimate") return json(estimate);
    if (url.startsWith("/api/model-options")) return json({ providers: [{ id: "fal:flux", name: "Flux" }, { id: "openai:img", name: "OpenAI" }], agentOptions: [{ value: "claude-haiku-5-5", label: "Haiku", group: "Claude" }] });
    if (url.startsWith("/api/gallery?")) return json({ items: [] });
    if (url.endsWith("/works") && init?.method === "POST") {
      const next = works.shift() ?? { body: { work: { id: "w1", projectId: "p1" } } };
      if (next instanceof Error) throw next;
      return json(next.body, next.status ?? 201);
    }
    return json({});
  });
  vi.stubGlobal("fetch", api);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  router.push.mockReset();
});

const panel = (props: Partial<PhotoPanelProps> = {}) => renderIn(<PhotoPanel project="p1" projects={projects} characters={[char("evliya", "Evliya"), char("mira", "Mira")]} onStarted={vi.fn()} {...props} />);
const button = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;
const prompt = () => screen.getByLabelText("Ne görünsün?") as HTMLTextAreaElement;
const posted = () => api.mock.calls.filter(([url, init]) => String(url).endsWith("/works") && init?.method === "POST").map(([url, init]) => ({ url, input: JSON.parse(String(init.body)).input }));
const openAdvanced = () => fireEvent.click(screen.getByRole("button", { name: /Gelişmiş/ }));

describe("isProjectStyle", () => {
  it("kendi stillerde paket kimliği aynıdır; kayıt kimliği de tutmalı", () => {
    const own = { defaultStylePackId: "custom", defaultCustomStyleId: "a" };
    expect(isProjectStyle(own, "custom", "a")).toBe(true);
    expect(isProjectStyle(own, "custom", "b")).toBe(false);
    expect(isProjectStyle(own, "custom")).toBe(false);
    expect(isProjectStyle({ defaultStylePackId: "flat-explainer" }, "flat-explainer")).toBe(true);
    expect(isProjectStyle({}, "auto")).toBe(false);
    expect(isProjectStyle(undefined, "auto")).toBe(false);
  });
});

describe("photoInput ve photoCount", () => {
  it("kip tarif ve sayıdan çıkar; stil, sınır, model ve yedek yalnız seçilince gider", () => {
    expect(photoInput({ ...base, prompts: ["  Demlik  "] })).toEqual({ mode: "single", prompt: "Demlik", batchPrompts: [], count: 1, aspectRatio: "1:1", sizePreset: "medium", styleLock: false, improvePrompt: false, tier: "economy", characterIds: [], referenceItemIds: [] });
    const many = photoInput({ ...base, prompts: ["Bir", "", "İki"], count: 4, style: "flat-explainer", styleLock: true, limit: "0.5", characterIds: ["mira", "evliya"], refs: [{ id: ID(1), image: blob(1) }], model: "fal:flux", backups: ["openai:img"], improveModel: "claude-haiku-5-5" });
    expect(many).toMatchObject({ mode: "batch", prompt: "", batchPrompts: ["Bir", "İki"], count: 1, stylePackId: "flat-explainer", styleLock: true, budgetUsd: 0.5, characterId: "mira", characterIds: ["mira", "evliya"], referenceItemIds: [ID(1)], providerId: "fal:flux", fallbackProviderIds: ["openai:img"], agentModels: { "art-director": "claude-haiku-5-5" } });
    expect(photoInput({ ...base, prompts: ["Tek"], count: 3, style: "yok-boyle-stil", styleLock: true, backups: ["openai:img"] })).toMatchObject({ mode: "variations", count: 3, styleLock: false });
    expect(photoInput({ ...base, prompts: ["Tek"], backups: ["openai:img"] })).not.toHaveProperty("fallbackProviderIds");
    expect(photoInput({ ...base, prompts: ["Tek"], style: "custom", customStyleId: "a".repeat(32) })).toMatchObject({ customStyleId: "a".repeat(32) });
    expect(photoInput({ ...base, prompts: [] }).prompt).toBe("");
    // Bozuk örnek resim kaydı gönderilmez.
    expect(photoInput({ ...base, prompts: ["a"], refs: [{ id: "bozuk" } as never] }).referenceItemIds).toEqual([]);
    expect(photoCount({ ...base, prompts: ["a", "b", " "], count: 6 })).toBe(2);
    expect(photoCount({ ...base, prompts: ["a"], count: 6 })).toBe(6);
  });
});

describe("Fotoğraf paneli", () => {
  it("projenin biçimi, stili ve karakteri dolar; tutar satırı servis varken yazılır, yokken not", async () => {
    panel();
    expect(screen.getByRole("region", { name: "Fotoğraf üret" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Yatay" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText("Stil projeden geldi")).toBeTruthy();
    expect(button(/^Evliya/).getAttribute("aria-pressed")).toBe("true");
    expect(button(/^Mira/).getAttribute("aria-pressed")).toBe("false");
    // Tarif yokken ana düğme kapalı, nedeni yazılı.
    expect(button("Fotoğrafı üret").disabled).toBe(true);
    expect(screen.getByText("Önce ne görünsün, onu yaz.")).toBeTruthy();
    await waitFor(() => expect(screen.getByText(/^Yaklaşık \$0[.,]04$/)).toBeTruthy());
    const sent = JSON.parse(String(api.mock.calls.find(([url]) => url === "/api/estimate")![1].body));
    expect(sent).toMatchObject({ kind: "photo", aspectRatio: "16:9", characterIds: ["evliya"], mode: "single" });
    cleanup();
    estimate = { totalUsd: null };
    panel({ project: "p2" });
    await waitFor(() => expect(screen.getByText("Resim çizebilen bağlı servis yok.")).toBeTruthy());
    expect(screen.getByRole("radio", { name: "Kare" }).getAttribute("aria-checked")).toBe("true");
  });

  it("fiyatı bilinmeyen servis sayıyla ya da $0 diye görünmez", async () => {
    estimate = { totalUsd: 0, providerId: "omniroute:img", priceKnown: false, unknownProviders: ["OmniRoute"] };
    panel();
    await waitFor(() => expect(screen.getByText("OmniRoute fiyat bildirmiyor")).toBeTruthy());
    expect(screen.queryByText(/\$0/)).toBeNull();
    cleanup();
    estimate = { totalUsd: null, providerId: "omniroute:img" };
    panel();
    await waitFor(() => expect(api.mock.calls.filter(([url]) => url === "/api/estimate").length).toBeGreaterThan(1));
    await waitFor(() => expect(screen.getByRole("region").querySelector("[data-part=panel-alti]")!.textContent).not.toMatch(/\$/));
  });

  it("girdi değişip tahmin alınamazsa eski tutar kalmaz", async () => {
    panel();
    await waitFor(() => expect(screen.getByText(/^Yaklaşık \$0[.,]04$/)).toBeTruthy());
    api.mockImplementation(async (url: string) => (url === "/api/estimate" ? json({}, 500) : json({ providers: [], items: [] })));
    fireEvent.click(screen.getByRole("radio", { name: "Kare" }));
    await waitFor(() => expect(screen.getByText("Tutar hesaplanamadı.")).toBeTruthy());
    expect(screen.queryByText(/Yaklaşık/)).toBeNull();
  });

  it("model gereken referansı almıyorsa başlatmadan söylenir", async () => {
    estimate = { totalUsd: null, providerId: null, tooManyRefs: { needed: 3, max: 1 } };
    panel();
    fireEvent.change(prompt(), { target: { value: "Demlik" } });
    await waitFor(() => expect(screen.getByText(/en çok 1 alıyor/)).toBeTruthy());
    expect(button("Fotoğrafı üret").disabled).toBe(true);
  });

  it("tahmin hatası paneli bozmaz", async () => {
    api.mockImplementation(async (url: string) => {
      if (url === "/api/estimate") throw new Error("kapalı");
      return json({ providers: [] });
    });
    panel();
    await waitFor(() => expect(api.mock.calls.some(([url]) => url === "/api/estimate")).toBe(true));
    expect(screen.getByRole("region").querySelector("[data-part=panel-alti]")!.textContent).not.toMatch(/\$/);
    cleanup();
    api.mockImplementation(async () => json({ error: "yok" }, 500));
    panel();
    await waitFor(() => expect(api.mock.calls.filter(([url]) => url === "/api/estimate").length).toBeGreaterThan(1));
    expect(screen.queryByText("Resim çizebilen bağlı servis yok.")).toBeNull();
  });

  it("Üret işi bir kez başlatır, çift tık ikinci iş açmaz; açılan iş akışa verilir", async () => {
    let finish!: () => void;
    const gate = new Promise<void>((resolve) => { finish = resolve; });
    const onStarted = vi.fn();
    api.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/works") && init?.method === "POST") {
        await gate;
        return json({ work: { id: "w1", projectId: "p1" } }, 201);
      }
      return json({ providers: [] });
    });
    panel({ onStarted });
    fireEvent.change(prompt(), { target: { value: "Ahşap masada kırmızı demlik" } });
    fireEvent.click(button("Fotoğrafı üret"));
    fireEvent.click(button("Fotoğrafı üret"));
    await act(async () => { finish(); await gate; });
    await waitFor(() => expect(onStarted).toHaveBeenCalledTimes(1));
    expect(onStarted).toHaveBeenCalledWith({ id: "w1", projectId: "p1" });
    expect(posted()).toHaveLength(1);
    expect(posted()[0]).toMatchObject({ url: "/api/projects/p1/works", input: { mode: "single", prompt: "Ahşap masada kırmızı demlik", aspectRatio: "16:9", stylePackId: "flat-explainer", characterIds: ["evliya"] } });
  });

  it("projesiz panel işi projesiz kayda açar", async () => {
    const onStarted = vi.fn();
    panel({ project: undefined, onStarted });
    fireEvent.change(prompt(), { target: { value: "Gökyüzü" } });
    await act(async () => fireEvent.click(button("Fotoğrafı üret")));
    await waitFor(() => expect(onStarted).toHaveBeenCalled());
    expect(posted()[0]!.url).toBe("/api/projects/projesiz/works");
    expect(localStorage.getItem("ys.draft.photo.none")).toContain("Gökyüzü");
  });

  it("yanıtı alınamayan gönderimin tekrarı aynı istek kimliğiyle gider; girdi değişince ya da iş açılınca yenisi verilir", async () => {
    works = [new Error("ağ yok"), { status: 500, body: {} }, { status: 409, body: { error: "Meşgul" } }, { body: { work: { id: "w1", projectId: "p1" } } }, new Error("ağ yok"), new Error("ağ yok")];
    panel();
    const ids = () => api.mock.calls.filter(([url, init]) => String(url).endsWith("/works") && init?.method === "POST").map(([, init]) => JSON.parse(String(init.body)).request as string);
    const submit = () => act(async () => fireEvent.click(document.querySelector("[data-part=ana-dugme]") ?? button("Fotoğrafı üret")));
    fireEvent.change(prompt(), { target: { value: "Demlik" } });
    await submit();
    await act(async () => fireEvent.click(button("Tekrar dene")));
    await act(async () => fireEvent.click(button("Tekrar dene")));
    await submit();
    await waitFor(() => expect(ids()).toHaveLength(4));
    expect(ids()[0]).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(new Set(ids()).size).toBe(1);
    // İş açıldı: aynı girdiyle yeni tık yeni gönderimdir.
    await submit();
    await waitFor(() => expect(ids()).toHaveLength(5));
    expect(ids()[4]).not.toBe(ids()[0]);
    // Sonuç yine belirsiz ama girdi değişti: yeni kimlik.
    fireEvent.change(prompt(), { target: { value: "Fincan" } });
    await submit();
    await waitFor(() => expect(ids()).toHaveLength(6));
    expect(ids()[5]).not.toBe(ids()[4]);
  });

  it("sunucu hatası tek cümle ve 'Tekrar dene'; tekrar her tıkta bir istek gönderir; istek hatası düğmesiz kalır", async () => {
    works = [{ status: 503, body: { error: "fal servisine bağlanılamadı" } }, { status: 503, body: {} }, new Error("ağ yok"), { body: { work: { id: "w2", projectId: "p1" } } }];
    const onStarted = vi.fn();
    panel({ onStarted });
    fireEvent.change(prompt(), { target: { value: "Demlik" } });
    await act(async () => fireEvent.click(button("Fotoğrafı üret")));
    await waitFor(() => expect(screen.getByText("fal servisine bağlanılamadı")).toBeTruthy());
    await act(async () => fireEvent.click(button("Tekrar dene")));
    await waitFor(() => expect(screen.getByText("Fotoğraf başlatılamadı.")).toBeTruthy());
    expect(posted()).toHaveLength(2);
    await act(async () => fireEvent.click(button("Tekrar dene")));
    await waitFor(() => expect(posted()).toHaveLength(3));
    await waitFor(() => expect(screen.getByText("Fotoğraf başlatılamadı.")).toBeTruthy());
    await act(async () => fireEvent.click(button("Tekrar dene")));
    await waitFor(() => expect(onStarted).toHaveBeenCalledWith({ id: "w2", projectId: "p1" }));
    expect(posted()).toHaveLength(4);
    cleanup();
    works = [{ status: 400, body: { error: "Tarif çok uzun" } }];
    panel();
    fireEvent.change(prompt(), { target: { value: "Demlik" } });
    await act(async () => fireEvent.click(button("Fotoğrafı üret")));
    await waitFor(() => expect(screen.getByText("Tarif çok uzun")).toBeTruthy());
    expect(screen.queryByRole("button", { name: "Tekrar dene" })).toBeNull();
  });

  it("§7.8: önden görünümü çizilen karakter seçiliyken düğme kapalı; çıkarınca açılır", () => {
    panel({ characters: [char("evliya", "Evliya", "preparing"), char("mira", "Mira")] });
    fireEvent.change(prompt(), { target: { value: "Galata kulesi" } });
    expect(button("Fotoğrafı üret").disabled).toBe(true);
    expect(screen.getByText("Evliya için ana resim çiziliyor.")).toBeTruthy();
    expect(screen.getAllByText("Hazırlanıyor").length).toBeGreaterThan(0);
    fireEvent.click(button(/^Evliya/));
    expect(button("Fotoğrafı üret").disabled).toBe(false);
    expect(screen.queryByText("Evliya için ana resim çiziliyor.")).toBeNull();
  });

  it("§7.8: hata veren karakter kırmızı, 'Nedenini gör' kurma ekranını dönüş adresiyle açar", () => {
    panel({ characters: [char("evliya", "Evliya", "failed"), char("mira", "Mira", "incomplete")] });
    fireEvent.change(prompt(), { target: { value: "Galata kulesi" } });
    expect(screen.getByText("Hata").className).toContain("text-kit-red");
    expect(screen.getByText("Evliya şu an kullanılamıyor; çıkar ya da tamamla.")).toBeTruthy();
    fireEvent.click(button("Nedenini gör"));
    expect(router.push).toHaveBeenCalledWith("/characters/evliya/build?return=photo&project=p1&pick=evliya");
    fireEvent.click(button(/^Evliya/));
    fireEvent.click(button(/^Mira/));
    // Eksik görünümlü karakter uyarıyla seçilir, düğme açık kalır.
    expect(screen.getByText(/Mira: yalnız önden görünümü var/)).toBeTruthy();
    expect(button("Fotoğrafı üret").disabled).toBe(false);
    fireEvent.click(button("Yeni"));
    expect(router.push).toHaveBeenLastCalledWith("/?tool=character&return=photo&project=p1");
  });

  it("4'ten fazla karakter 'Bütün karakterler' penceresinde; seçilen oradan da gelir", () => {
    const many = ["a", "b", "c", "d", "e", "f"].map((id, i) => char(id, id.toUpperCase(), "ready", i));
    panel({ project: "p2", characters: many });
    expect(within(screen.getByRole("group", { name: "Karakterler" })).getAllByRole("button")).toHaveLength(5);
    fireEvent.click(button("Bütün karakterler (6)"));
    const dialog = screen.getByRole("dialog", { name: "Karakter seç" });
    fireEvent.click(within(dialog).getByRole("button", { name: /^F/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Yeni" }));
    expect(router.push).toHaveBeenCalledWith("/?tool=character&return=photo&project=p2");
    fireEvent.click(within(dialog).getByRole("button", { name: "Kapat" }));
    // Seçilen karakter ön kutularda görünür.
    expect(within(screen.getByRole("group", { name: "Karakterler" })).getByRole("button", { name: /^F/ }).getAttribute("aria-pressed")).toBe("true");
  });

  it("satır satır yapıştırılan tarif ayrı fotoğraflara bölünür; en çok 8 tarif; sayı birden çok tarifte kapalı", async () => {
    panel({ project: "p2" });
    fireEvent.paste(prompt(), { clipboardData: { getData: () => "Bir\n\nİki\r\nÜç" } });
    expect(screen.getByText("3 satır var, 3 ayrı fotoğraf olsun mu?")).toBeTruthy();
    fireEvent.click(button("Tek tarif kalsın"));
    expect(screen.queryByText(/ayrı fotoğraf olsun mu/)).toBeNull();
    fireEvent.paste(prompt(), { clipboardData: { getData: () => "Tek satır" } });
    expect(screen.queryByText(/ayrı fotoğraf olsun mu/)).toBeNull();
    fireEvent.paste(prompt(), { clipboardData: { getData: () => "Bir\nİki\nÜç" } });
    fireEvent.click(button("Evet, ayır"));
    expect(prompt().value).toBe("Bir");
    expect((screen.getByLabelText("3. tarif") as HTMLTextAreaElement).value).toBe("Üç");
    expect(button("3 fotoğrafı üret").disabled).toBe(false);
    // Bir tarif çokken bir daha bölme sorulmaz.
    fireEvent.paste(prompt(), { clipboardData: { getData: () => "x\ny" } });
    expect(screen.queryByText(/ayrı fotoğraf olsun mu/)).toBeNull();
    openAdvanced();
    expect(screen.getByText("Birden çok tarif yazınca her tariften bir fotoğraf çıkar.")).toBeTruthy();
    expect((screen.getByRole("radio", { name: "2" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByLabelText("Başka sayı") as HTMLSelectElement).disabled).toBe(true);
    // Tutar tahmini toplu işin her tarifini sayar: "3 fotoğrafı üret" altında üç fotoğrafın tutarı.
    await waitFor(() => expect(lastEstimate()).toMatchObject({ mode: "batch", batchPrompts: [expect.any(String), expect.any(String), expect.any(String)] }));
    fireEvent.change(screen.getByLabelText("2. tarif"), { target: { value: "İki yeni" } });
    fireEvent.click(button("2. tarifi çıkar"));
    expect((screen.getByLabelText("2. tarif") as HTMLTextAreaElement).value).toBe("Üç");
    for (let i = 0; i < 6; i++) fireEvent.click(button("Tarif ekle"));
    expect(screen.getByLabelText("8. tarif")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Tarif ekle" })).toBeNull();
    for (let i = 8; i > 1; i--) fireEvent.click(button(`${i}. tarifi çıkar`));
    fireEvent.paste(prompt(), { clipboardData: { getData: () => Array.from({ length: 9 }, (_, i) => `Satır ${i}`).join("\n") } });
    fireEvent.click(button("Evet, ayır"));
    expect(screen.getByRole("alert").textContent).toBe("En çok 8 tarif yazabilirsin; fazlası eklenmedi.");
    expect(screen.getByLabelText("8. tarif")).toBeTruthy();
  });

  it("Gelişmiş: model ve yedek, iyileştiren model, sayı, boy, anahtarlar ve harcama sınırı isteğe girer", async () => {
    panel({ project: "p2" });
    expect(screen.getByText("Model otomatik")).toBeTruthy();
    openAdvanced();
    fireEvent.change(prompt(), { target: { value: "Kupa" } });
    const draw = screen.getByLabelText("Resmi çizen model") as HTMLSelectElement;
    await waitFor(() => expect(draw.querySelectorAll("option").length).toBeGreaterThan(1));
    fireEvent.change(draw, { target: { value: "fal:flux" } });
    expect(screen.getByText(/Seçtiğin yedek, ücretli yedek kapalı olsa da denenir/)).toBeTruthy();
    fireEvent.change(screen.getAllByLabelText("Olmazsa denenecek")[0]!, { target: { value: "openai:img" } });
    // Tutar tahmini de yedekle sorulur.
    await waitFor(() => expect(lastEstimate()).toMatchObject({ providerId: "fal:flux", fallbackProviderIds: ["openai:img"] }));
    const improver = screen.getByLabelText("Tarifi iyileştiren model") as HTMLSelectElement;
    await waitFor(() => expect(improver.querySelectorAll("option").length).toBeGreaterThan(1));
    fireEvent.change(improver, { target: { value: "claude-haiku-5-5" } });
    fireEvent.click(screen.getByRole("radio", { name: "3" }));
    expect(button("3 fotoğrafı üret")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Başka sayı"), { target: { value: "7" } });
    expect(button("7 fotoğrafı üret")).toBeTruthy();
    expect(screen.getByRole("radio", { name: "3" }).getAttribute("aria-checked")).toBe("false");
    fireEvent.change(screen.getByLabelText("Başka sayı"), { target: { value: "" } });
    expect(button("Fotoğrafı üret")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Boy"), { target: { value: "large" } });
    const lock = screen.getByRole("switch", { name: /Stile sıkı bağlı kal/ });
    expect(lock.getAttribute("aria-checked")).toBe("false");
    expect(screen.getByText("Önce bir stil seç.")).toBeTruthy();
    fireEvent.click(screen.getByRole("switch", { name: /Tarifi önce iyileştir/ }));
    fireEvent.change(screen.getByLabelText("Harcama sınırı ($)"), { target: { value: "2" } });
    await act(async () => fireEvent.click(button("Fotoğrafı üret")));
    await waitFor(() => expect(posted()).toHaveLength(1));
    expect(posted()[0]!.input).toMatchObject({ mode: "single", sizePreset: "large", improvePrompt: true, styleLock: false, budgetUsd: 2, providerId: "fal:flux", fallbackProviderIds: ["openai:img"], agentModels: { "art-director": "claude-haiku-5-5" } });
    expect(posted()[0]!.input).not.toHaveProperty("stylePackId");
  });

  it("harcama sınırıyla fiyat bildirmeyen servis uyarısı çıkar; stil kilidi stille açılır", async () => {
    estimate = { totalUsd: null, providerId: "omniroute:img", priceKnown: false, unknownProviders: ["OmniRoute"] };
    panel();
    openAdvanced();
    fireEvent.change(screen.getByLabelText("Harcama sınırı ($)"), { target: { value: "1" } });
    await waitFor(() => expect(screen.getByText(/OmniRoute/, { selector: "p.text-warn" })).toBeTruthy());
    const lock = screen.getByRole("switch", { name: /Stile sıkı bağlı kal/ });
    fireEvent.click(lock);
    expect(lock.getAttribute("aria-checked")).toBe("true");
  });

  it("adresten gelen dolgu bir kez yazılır; silinmiş karakter seçimden düşer ve söylenir", async () => {
    const onPrefilled = vi.fn();
    panel({ project: "p2", onPrefilled, prefill: { values: { prompts: ["Mor gökyüzü"], aspect: "9:16", refs: [{ id: ID(2), image: blob(2), title: "Gök" }] }, picks: ["mira", "silinen"] } });
    await waitFor(() => expect(prompt().value).toBe("Mor gökyüzü"));
    expect(onPrefilled).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("radio", { name: "Dikey" }).getAttribute("aria-checked")).toBe("true");
    expect(button(/^Mira/).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("silinen artık yok, seçimden çıkarıldı.")).toBeTruthy();
    expect(JSON.parse(localStorage.getItem("ys.draft.photo.p2")!).refs).toEqual([ID(2)]);
  });

  it("taslaktaki silinmiş karakter gönderilmez; dolgu yoksa taslak olduğu gibi kalır", async () => {
    localStorage.setItem("ys.draft.photo.p2", JSON.stringify({ v: 1, at: new Date().toISOString(), values: { prompts: ["Eski tarif"], characterIds: ["gitti", "mira"] }, refs: [] }));
    const onPrefilled = vi.fn();
    panel({ project: "p2", onPrefilled });
    await waitFor(() => expect(prompt().value).toBe("Eski tarif"));
    expect(onPrefilled).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(button("Fotoğrafı üret")));
    await waitFor(() => expect(posted()).toHaveLength(1));
    expect(posted()[0]!.input.characterIds).toEqual(["mira"]);
  });

  it("karakter ve örnek resim birlikte 4'ü geçemez", async () => {
    localStorage.setItem("ys.draft.photo.p2", JSON.stringify({ v: 1, at: new Date().toISOString(), values: { prompts: ["Kalabalık"], characterIds: ["a", "b"], refs: [{ id: ID(1), image: blob(1) }, { id: ID(2), image: blob(2) }, { id: ID(3), image: blob(3) }] }, refs: [ID(1), ID(2), ID(3)] }));
    panel({ project: "p2", characters: [char("a", "A"), char("b", "B")] });
    await waitFor(() => expect(prompt().value).toBe("Kalabalık"));
    expect(button("Fotoğrafı üret").disabled).toBe(true);
    expect(screen.getAllByText("En çok 4 resim eklenebilir.").length).toBeGreaterThan(0);
  });

  it("dar ekranda Kapat paneli kapatır; İngilizce metinler", () => {
    const onClose = vi.fn();
    renderIn(<PhotoPanel project="p2" projects={projects} characters={[]} onStarted={vi.fn()} onClose={onClose} />, "en");
    expect(screen.getByRole("region", { name: "Make a photo" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close the panel" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("'Tekrar dene' iki kez basılsa da tek iş açar; JSON olmayan hata cevabı", async () => {
    let finish!: () => void;
    const gate = new Promise<void>((resolve) => { finish = resolve; });
    let calls = 0;
    api.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/works") && init?.method === "POST") {
        calls += 1;
        if (calls === 1) return new Response("kapalı", { status: 502 });
        await gate;
        return json({ work: { id: "w3", projectId: "p1" } }, 201);
      }
      return json({ providers: [] });
    });
    const onStarted = vi.fn();
    panel({ onStarted });
    fireEvent.change(prompt(), { target: { value: "Demlik" } });
    await act(async () => fireEvent.click(button("Fotoğrafı üret")));
    await waitFor(() => expect(screen.getByText("Fotoğraf başlatılamadı.")).toBeTruthy());
    // İki tık aynı karede: ikincisi gönderim kilidine takılır.
    const again = button("Tekrar dene");
    act(() => { again.click(); again.click(); });
    await act(async () => { finish(); await gate; });
    await waitFor(() => expect(onStarted).toHaveBeenCalledTimes(1));
    expect(calls).toBe(2);
  });

  it("tarif silinince 'Tekrar dene' iş açmaz", async () => {
    works = [{ status: 503, body: {} }];
    panel();
    fireEvent.change(prompt(), { target: { value: "Demlik" } });
    await act(async () => fireEvent.click(button("Fotoğrafı üret")));
    await waitFor(() => expect(button("Tekrar dene")).toBeTruthy());
    fireEvent.change(prompt(), { target: { value: "" } });
    await act(async () => fireEvent.click(button("Tekrar dene")));
    expect(posted()).toHaveLength(1);
  });

  it("biçim, stil ve örnek resim değişir; stil kalkınca kilit de kalkar", async () => {
    localStorage.setItem("ys.draft.photo.p2", JSON.stringify({ v: 1, at: new Date().toISOString(), values: { prompts: [], refs: [{ id: ID(4), image: blob(4), title: "Masa" }, { id: "bozuk" }] }, refs: [ID(4)] }));
    panel({ project: "p2" });
    await waitFor(() => expect(button("Masa resmini çıkar")).toBeTruthy());
    expect(prompt().value).toBe("");
    fireEvent.click(button("Masa resmini çıkar"));
    expect(screen.queryByRole("button", { name: "Masa resmini çıkar" })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Dikey" }));
    expect(JSON.parse(localStorage.getItem("ys.draft.photo.p2")!).values.aspect).toBe("9:16");
    fireEvent.click(button("Değiştir"));
    fireEvent.click(button("Kâğıt kesik"));
    fireEvent.click(button("Bu stili kullan"));
    openAdvanced();
    fireEvent.click(screen.getByRole("switch", { name: /Stile sıkı bağlı kal/ }));
    expect(JSON.parse(localStorage.getItem("ys.draft.photo.p2")!).values).toMatchObject({ style: "paper-cutout", styleLock: true });
    fireEvent.click(button("Değiştir"));
    fireEvent.click(button("Stilsiz devam et"));
    expect(JSON.parse(localStorage.getItem("ys.draft.photo.p2")!).values).toMatchObject({ style: "auto", styleLock: false });
  });

  it("projenin karakterleri projedeki sırayla önde; taslak başka sekmede değişince uyarı ve yeniden yükleme", async () => {
    const own: StudioProject[] = [{ id: "p3", name: "İkili", defaultCharacterIds: ["mira", "evliya"] }];
    panel({ project: "p3", projects: own, characters: [char("zed", "Zed", "ready", 0), char("evliya", "Evliya", "ready", 1), char("mira", "Mira", "ready", 2)] });
    const names = within(screen.getByRole("group", { name: "Karakterler" })).getAllByRole("button").map((b) => b.textContent);
    expect(names).toEqual(["Mira", "Evliya", "Zed", "+Yeni"]);
    const key = "ys.draft.photo.p3";
    const raw = JSON.stringify({ v: 1, at: new Date().toISOString(), values: { prompts: ["Başka sekmeden"] }, refs: [] });
    localStorage.setItem(key, raw);
    act(() => { window.dispatchEvent(new StorageEvent("storage", { key, newValue: raw })); });
    fireEvent.click(button("Oradakini getir"));
    await waitFor(() => expect(prompt().value).toBe("Başka sekmeden"));
  });

  it("iyileştiren model Otomatik'e dönünce istekte agentModels olmaz; karakter ya da örnek resimle model listesi i2i'dir", async () => {
    panel();
    await waitFor(() => expect(api.mock.calls.some(([url]) => String(url).startsWith("/api/model-options?capability=i2i_multiref"))).toBe(true));
    openAdvanced();
    fireEvent.click(button(/^Evliya/));
    await waitFor(() => expect(api.mock.calls.some(([url]) => String(url).startsWith("/api/model-options?capability=t2i"))).toBe(true));
    const improver = screen.getByLabelText("Tarifi iyileştiren model") as HTMLSelectElement;
    await waitFor(() => expect(improver.querySelectorAll("option").length).toBeGreaterThan(1));
    fireEvent.change(improver, { target: { value: "claude-haiku-5-5" } });
    fireEvent.change(improver, { target: { value: "" } });
    fireEvent.change(prompt(), { target: { value: "Kupa" } });
    await act(async () => fireEvent.click(button("Fotoğrafı üret")));
    await waitFor(() => expect(posted()).toHaveLength(1));
    expect(posted()[0]!.input).not.toHaveProperty("agentModels");
  });

  it("işi açtı deyip kayıt dönmeyen cevap hata satırına düşer", async () => {
    works = [{ status: 201, body: {} }];
    const onStarted = vi.fn();
    panel({ onStarted });
    fireEvent.change(prompt(), { target: { value: "Kupa" } });
    await act(async () => fireEvent.click(button("Fotoğrafı üret")));
    await waitFor(() => expect(screen.getByText("Fotoğraf başlatılamadı.")).toBeTruthy());
    expect(onStarted).not.toHaveBeenCalled();
  });
});

it("passes a selected custom style id to photo work", async () => {
  const id = "a".repeat(32);
  panel({ customs: [{ id, name: "Kendi paletim", palette: ["#ffffff", "#000000", "#ff0000"] }] });
  fireEvent.change(prompt(), { target: { value: "Deniz" } });
  fireEvent.click(button("Değiştir"));
  fireEvent.click(button("Kendi paletim"));
  fireEvent.click(button("Bu stili kullan"));
  await act(async () => fireEvent.click(button(/Fotoğrafı üret/)));
  expect(posted()[0]!.input.customStyleId).toBe(id);
});

describe("süren yükleme (S4)", () => {
  const REASON = "Resim yükleniyor; bitince gönderebilirsin.";
  /** Yüklemeler elle bitirilir: sıra testte. */
  const held = () => {
    const uploads: ((response: Response) => void)[] = [];
    const rest = api.getMockImplementation() as (url: string, init?: RequestInit) => Promise<Response>;
    api.mockImplementation(async (url: string, init?: RequestInit) => (url.startsWith("/api/gallery/upload") ? new Promise<Response>((resolve) => uploads.push(resolve)) : rest(url, init)));
    return uploads;
  };
  const pick = (container: HTMLElement, name: string) => act(async () => fireEvent.change(container.querySelector("input[type=file]")!, { target: { files: [new File(["x"], name, { type: "image/png" })] } }));
  const uploaded = (n: number) => json({ item: { id: ID(n), key: `gallery/blobs/${String(n).repeat(64)}.png`, title: `r${n}` } });
  const submit = () => button(/Fotoğrafı üret/);

  it("iki örtüşen yükleme bitene kadar düğme kapalı ve neden yazılı; ikisi de isteğe girer", async () => {
    const uploads = held();
    const { container } = panel();
    fireEvent.change(prompt(), { target: { value: "Demlik" } });
    await waitFor(() => expect(submit().disabled).toBe(false));
    await pick(container, "a.png");
    await pick(container, "b.png");
    expect(submit().disabled).toBe(true);
    expect(screen.getByText(REASON)).toBeTruthy();
    await act(async () => uploads[1]!(uploaded(2)));
    expect(submit().disabled).toBe(true);
    await act(async () => uploads[0]!(uploaded(1)));
    expect(submit().disabled).toBe(false);
    expect(screen.queryByText(REASON)).toBeNull();
    await act(async () => fireEvent.click(submit()));
    expect(posted()[0]!.input.referenceItemIds).toEqual([ID(2), ID(1)]);
  });

  it("hata satırındaki 'Tekrar dene' de yüklemeyi bekler; başarısız yükleme kilidi bırakır", async () => {
    const uploads = held();
    works = [{ status: 500, body: { error: "Sunucu hatası" } }];
    const { container } = panel();
    fireEvent.change(prompt(), { target: { value: "Demlik" } });
    await waitFor(() => expect(submit().disabled).toBe(false));
    await act(async () => fireEvent.click(submit()));
    await pick(container, "a.png");
    expect(button("Tekrar dene").disabled).toBe(true);
    await act(async () => fireEvent.click(button("Tekrar dene")));
    expect(posted()).toHaveLength(1);
    await act(async () => uploads[0]!(json({ error: "bozuk" }, 400)));
    expect(submit().disabled).toBe(false);
    expect(button("Tekrar dene").disabled).toBe(false);
  });

  it("panel yüklerken kapanırsa yeni panel kilitli açılmaz ve geç yanıt yeni yazılanı ezmez", async () => {
    const uploads = held();
    const first = panel();
    fireEvent.change(prompt(), { target: { value: "Eski" } });
    await pick(first.container, "a.png");
    first.unmount();
    panel();
    fireEvent.change(prompt(), { target: { value: "Yeni" } });
    await waitFor(() => expect(submit().disabled).toBe(false));
    await act(async () => uploads[0]!(uploaded(1)));
    expect(prompt().value).toBe("Yeni");
    expect(JSON.parse(localStorage.getItem("ys.draft.photo.p1")!).values.prompts).toEqual(["Yeni"]);
  });
});
