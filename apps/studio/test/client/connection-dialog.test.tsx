// @vitest-environment happy-dom
// "Servis ekle" ve "Düzenle" pencereleri (§6.20): türler, "Kaydet ve dene", fiyat, kilit, programlar, ComfyUI dosyaları (F26).
import { AGY_BACKEND, CODEX_BACKEND, type AcpBackend } from "@ys/core/models";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConnectionsView } from "../../src/app/settings/connections/connections-view.tsx";
import { programId } from "../../src/app/settings/connections/service-dialog.tsx";
import type { StudioConfigSnapshot } from "../../src/lib/config-types.ts";
import { agy, openAi, snapshot, withOpenAi } from "../connection-fixtures.ts";
import { json, renderIn } from "./fixtures.tsx";

type Call = { url: string; method?: string; body: Record<string, unknown> };
function api(reply: (call: Call) => Response): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const call = { url, method: init?.method, body: JSON.parse(String(init?.body ?? "null")) as Record<string, unknown> };
    calls.push(call);
    return reply(call);
  }));
  return calls;
}
const PROVIDERS = "/api/settings/openai-providers";
const PROBE = `${PROVIDERS}/probe`;
const CONFIG = "/api/settings/config";
const ACP = "/api/settings/acp";
const passed = { status: "ok", detail: "Bağlandı" };

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const show = (config: StudioConfigSnapshot, acp: AcpBackend[] = []) => renderIn(<ConnectionsView initialConfig={config} initialAcp={acp} initialHealth={{}} />);
const box = () => within(screen.getByRole("dialog"));
const press = async (name: string | RegExp) => { await act(async () => { fireEvent.click(box().getByRole("button", { name })); }); };
const type = (label: string, value: string) => fireEvent.change(box().getByLabelText(label), { target: { value } });
const flip = (name: string) => fireEvent.click(box().getByRole("switch", { name }));
const model = (label: string, value: string) => {
  const field = box().getByRole("combobox", { name: label });
  fireEvent.change(field, { target: { value } });
  fireEvent.keyDown(field, { key: "Enter" });
};
const edit = (name: string) => fireEvent.click(screen.getByRole("button", { name: `${name}: düzenle` }));
const add = async (kind: RegExp) => { fireEvent.click(screen.getByRole("button", { name: "Servis ekle" })); await press(kind); };
/** Denemenin sonucu; pencerenin kendi bildirim bölgesi de "status" rolündedir. */
const result = () => screen.getByRole("dialog").querySelector("[data-part=deneme-sonucu]")!.textContent;
const alertText = () => box().getByRole("alert").textContent;

describe("servis ekle", () => {
  it("gives the Details disclosure an accessible name in English", async () => {
    renderIn(<ConnectionsView initialConfig={snapshot()} initialAcp={[]} initialHealth={{}} />, "en");
    fireEvent.click(screen.getByRole("button", { name: "Add a service" }));
    await press(/^OpenAI/);
    expect(box().getByRole("button", { name: "Details" }).getAttribute("aria-expanded")).toBe("false");
  });

  it("kurulu yerleşik servis ve başka sistemin sesi önerilmez", () => {
    show(snapshot({ flags: { ...snapshot().flags, platform: "linux" }, secrets: { ...snapshot().secrets, FAL_KEY: { configured: true, source: "panel" } } }));
    fireEvent.click(screen.getByRole("button", { name: "Servis ekle" }));
    expect(box().queryByRole("button", { name: /^fal\.ai/ })).toBeNull();
    expect(box().queryByRole("button", { name: /^Bilgisayarın sesi/ })).toBeNull();
    expect(document.activeElement).toBe(box().getByRole("button", { name: /^OmniRoute/ }));
    cleanup();
    show(snapshot());
    fireEvent.click(screen.getByRole("button", { name: "Servis ekle" }));
    expect(box().getByRole("button", { name: /^Bilgisayarın sesi/ })).toBeTruthy();
  });

  it("OmniRoute: anahtar yazılır, modeller gelir, seçilir ve kaydedilir; seçilmeyen işler kapanır", async () => {
    const saved = openAi({ id: "omniroute", capabilities: { t2i: true }, models: { t2i: "seedream" } });
    const calls = api(({ url }) => (url === PROBE ? json({ models: ["seedream", "wan"] }) : json({ config: withOpenAi([saved]), models: {} })));
    show(snapshot());
    await add(/^OmniRoute/);
    expect(document.activeElement).toBe(box().getByLabelText("Anahtar"));
    type("Anahtar", " sk-1 ");
    await press("Kaydet ve dene");
    expect(box().getByText(/^2 model bulundu/)).toBeTruthy();
    expect(calls).toEqual([{ url: PROBE, method: "POST", body: { draft: { id: "omniroute", baseUrl: "http://localhost:20128", apiKey: "sk-1" } } }]);
    fireEvent.focus(box().getByRole("combobox", { name: "Resim modelleri" }));
    fireEvent.click(box().getByRole("option", { name: "seedream" }));
    await press("Kaydet ve dene");
    const put = calls[1]!;
    expect([put.url, put.method]).toEqual([PROVIDERS, "PUT"]);
    expect(put.body).toEqual({
      providers: [{ id: "omniroute", label: "OmniRoute", baseUrl: "http://localhost:20128", enabled: true, capabilities: { chat: false, t2i: true, tts: false, video: false }, models: { t2i: "seedream" }, billing: { kind: "unknown" }, qualityPrior: 0.8 }],
      secrets: { OPENAI_COMPAT_KEY__OMNIROUTE: "sk-1" },
    });
    expect(calls[2]).toEqual({ url: PROBE, method: "POST", body: { instanceId: "omniroute" } });
    // Kaydedilince aynı pencere servisin düzenlemesi olur ve sonucu gösterir.
    expect(screen.getByRole("dialog", { name: "OmniRoute" })).toBeTruthy();
    expect(result()).toBe("Bağlandı, 2 model");
    expect((box().getByLabelText("Anahtar") as HTMLInputElement).value).toBe("");
  });

  it("adres cevap vermezse kaydetmez ve nedenini söyler", async () => {
    const calls = api(() => json({ error: "Adres cevap vermedi" }, 502));
    show(snapshot());
    await add(/^OpenAI/);
    await press("Kaydet ve dene");
    expect(box().getByText("Adres cevap vermedi")).toBeTruthy();
    expect(calls.map((call) => call.url)).toEqual([PROBE]);
    await press("Başka servis seç");
    expect(screen.getByRole("dialog", { name: "Servis ekle" })).toBeTruthy();
  });

  it("başka adres: hazır adres doldurulur ya da elle yazılır; ad boşsa adresi ad olur", async () => {
    const calls = api(() => json({ error: "olmadı" }, 400));
    show(withOpenAi([openAi({ id: "ollama", label: "Ollama" })]));
    await add(/^Başka adres/);
    expect(document.activeElement).toBe(box().getByLabelText("Adres"));
    fireEvent.change(box().getByLabelText("Hazır adres"), { target: { value: "ollama" } });
    expect((box().getByLabelText("Adres") as HTMLInputElement).value).toBe("http://localhost:11434");
    await press("Ayrıntı");
    // Aynı ad alınmış: ikincisi kendiliğinden ayrılır.
    expect((box().getByLabelText("Kısa ad") as HTMLInputElement).value).toBe("ollama-2");
    fireEvent.change(box().getByLabelText("Hazır adres"), { target: { value: "" } });
    type("Adres", "http://127.0.0.1:9000");
    await press("Ayrıntı");
    type("Kısa ad", "benim");
    model("Yazı modelleri", "m");
    await press("Kaydet ve dene");
    expect((calls[0]!.body.providers as { id: string; label: string }[])[1]).toMatchObject({ id: "benim", label: "127.0.0.1" });
    expect(alertText()).toBe("olmadı");
    type("Adres", "adres değil");
    await press("Kaydet ve dene");
    expect((calls[1]!.body.providers as { label: string }[])[1]!.label).toBe("benim");
  });

  it("yerleşik servis: anahtar kaydedilir, denenir ve servisin penceresi açılır", async () => {
    const next = snapshot({ secrets: { ...snapshot().secrets, FAL_KEY: { configured: true, source: "panel" } } });
    const calls = api(({ url }) => json(url === CONFIG ? next : passed));
    show(snapshot());
    await add(/^fal\.ai/);
    type("Anahtar", "fal-1");
    await press("Kaydet ve dene");
    expect(calls).toEqual([
      { url: CONFIG, method: "PUT", body: { secrets: { FAL_KEY: "fal-1" } } },
      { url: "/api/settings/test", method: "POST", body: { target: "fal" } },
    ]);
    expect(box().getByText("Bağlandı")).toBeTruthy();
    expect(box().getByLabelText("Anahtar").getAttribute("placeholder")).toBe("Kayıtlı. Değiştirmek için yenisini yaz.");
  });

  it("açma anahtarı olan servis eklenirken açık gelir", async () => {
    const calls = api(({ url }) => json(url === CONFIG ? snapshot({ effectiveValues: { YS_IMAGE_CLI: "codex" } }) : passed));
    show(snapshot());
    await add(/^Codex/);
    expect(box().getByRole("switch", { name: "Resim üretiminde kullan" }).getAttribute("aria-checked")).toBe("true");
    await press("Kaydet ve dene");
    expect(calls[0]!.body).toEqual({ values: { YS_IMAGE_CLI: "codex" } });
  });
});

describe("OpenAI uyumlu servisin düzenlemesi", () => {
  const paid = openAi({ capabilities: { chat: true, t2i: true }, models: { chat: ["gpt"], t2i: "s" }, billing: { kind: "free" } });

  it("bütün alanlar tek kayıtta gider, öteki servisler korunur", async () => {
    const other = openAi({ id: "oteki", label: "Öteki" });
    const calls = api(({ url }) => (url === PROBE ? json({ models: ["wan"] }) : json({ config: withOpenAi([paid, other]) })));
    show(withOpenAi([paid, other]));
    edit("OmniRoute");
    await press("Ayrıntı");
    expect((box().getByLabelText("Kısa ad") as HTMLInputElement).disabled).toBe(true);
    await press("Modelleri getir");
    flip("Video");
    model("Video modelleri", "wan");
    flip("Ses");
    model("Ses modelleri", "kokoro");
    type("Ses adı", "alloy");
    flip("Örnek resme bakarak resim");
    type("Bir istekte en çok kaç örnek resim", "2");
    fireEvent.change(box().getByLabelText("Ücret"), { target: { value: "paid" } });
    type("Yazı, 1 milyon giriş jetonu ($)", "1.5");
    type("Yazı, 1 milyon çıkış jetonu ($)", "2.5");
    type("Bir resim ($)", "0.04");
    type("Videonun bir saniyesi ($)", "0.1");
    type("Ses, 1000 harf ($)", "0.015");
    type("Görünen ad", "Benim OmniRoute");
    type("Kalite puanı (0 ile 1 arası)", "0.9");
    flip("Bu servisi kullan");
    await press("Kaydet ve dene");
    const [first, second] = calls.find((call) => call.url === PROVIDERS)!.body.providers as Record<string, unknown>[];
    expect(first).toEqual({
      id: "omni", label: "Benim OmniRoute", baseUrl: "http://localhost:20128", enabled: false,
      capabilities: { chat: true, t2i: true, tts: true, video: true, i2i: true, i2iMaxRefs: 2 },
      models: { chat: ["gpt"], t2i: "s", tts: "kokoro", ttsVoice: "alloy", video: "wan" },
      billing: { kind: "paid", chatInputPer1M: 1_500_000, chatOutputPer1M: 2_500_000, t2iPerImage: 40_000, ttsPer1kChars: 15_000, videoPerSec: 100_000 }, qualityPrior: 0.9,
    });
    expect(second!.id).toBe("oteki");
  });

  it("fiyat bildirmeyen serviste fiyat yazmak onu ücretli yapar; silmek değiştirmez", async () => {
    show(withOpenAi([openAi({ capabilities: { t2i: true } })]));
    edit("OmniRoute");
    await press("Ayrıntı");
    const billing = box().getByLabelText("Ücret") as HTMLSelectElement;
    type("Bir resim ($)", " ");
    expect(billing.value).toBe("unknown");
    type("Bir resim ($)", "0.05");
    expect(billing.value).toBe("paid");
    fireEvent.change(billing, { target: { value: "free" } });
    expect(box().queryByLabelText("Bir resim ($)")).toBeNull();
  });

  it("eksik fiyat ve eklenmemiş model adı kaydı durdurur; kapatılan işin yazısı durdurmaz", async () => {
    const calls = api(({ url }) => json(url === PROBE ? { models: [] } : {}));
    show(withOpenAi([paid]));
    edit("OmniRoute");
    await press("Ayrıntı");
    fireEvent.change(box().getByLabelText("Ücret"), { target: { value: "paid" } });
    await press("Kaydet ve dene");
    expect(alertText()).toContain("geçerli bir fiyat yaz");
    fireEvent.change(box().getByLabelText("Ücret"), { target: { value: "unknown" } });
    fireEvent.change(box().getByRole("combobox", { name: "Yazı modelleri" }), { target: { value: "bekleyen" } });
    await press("Kaydet ve dene");
    expect(alertText()).toContain("\"bekleyen\" adı \"Yazı modelleri\" kutusuna yazıldı");
    expect(calls).toHaveLength(0);
    flip("Yazı");
    await press("Kaydet ve dene");
    expect(calls.map((call) => call.url)).toEqual([PROVIDERS, PROBE]);
    expect(box().queryByRole("alert")).toBeNull();
  });

  it("kayıtlı anahtar kaldırılır ya da vazgeçilir", async () => {
    const calls = api(({ url }) => json(url === PROBE ? { models: [] } : {}));
    show(withOpenAi([paid]));
    edit("OmniRoute");
    await press("Anahtarı kaldır");
    expect(box().getByText("Kaydedince anahtar silinir.")).toBeTruthy();
    await press("Geri al");
    expect((box().getByLabelText("Anahtar") as HTMLInputElement).disabled).toBe(false);
    await press("Anahtarı kaldır");
    await press("Kaydet ve dene");
    expect(calls[0]!.body.secrets).toEqual({ OPENAI_COMPAT_KEY__OMNI: null });
  });

  it("kaldırma aynı yerde sorulur; onaylanınca satır gider", async () => {
    const calls = api(() => json({ config: snapshot() }));
    show(withOpenAi([openAi({ label: "" })]));
    edit("omni");
    await press("Servisi kaldır");
    expect(box().getByText(/^omni kaldırılsın mı\?/)).toBeTruthy();
    await press("Vazgeç");
    expect(calls).toHaveLength(0);
    await press("Servisi kaldır");
    await press("Evet, kaldır");
    expect(calls).toEqual([{ url: PROVIDERS, method: "PUT", body: { providers: [] } }]);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("omni kaldırıldı.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "omni: düzenle" })).toBeNull();
  });

  it("terminalden ayarlı liste kilitlidir, yalnız denenir", async () => {
    const calls = api(() => json({ models: ["a"] }));
    const config = withOpenAi([{ ...paid, secretSource: "shell" }]);
    show({ ...config, openaiProviders: { ...config.openaiProviders, source: "shell" }, flags: { ...config.flags, allowRemoteUrls: true } });
    edit("OmniRoute");
    expect(box().getByRole("note").textContent).toBe("Bu servisler terminalden ayarlı, buradan değişmez.");
    expect((box().getByLabelText("Adres") as HTMLInputElement).disabled).toBe(true);
    expect((box().getByLabelText("Anahtar") as HTMLInputElement).disabled).toBe(true);
    expect(box().queryByRole("button", { name: "Servisi kaldır" })).toBeNull();
    await press("Kaydet ve dene");
    expect(calls.map((call) => call.url)).toEqual([PROBE]);
  });

  it("anahtar girişi kapatılmışsa söyler", () => {
    const config = withOpenAi([paid]);
    show({ ...config, flags: { ...config.flags, allowSecrets: false } });
    edit("OmniRoute");
    expect(box().getByText("Anahtar girişi bu bilgisayarda kapatılmış.")).toBeTruthy();
    expect(box().queryByRole("button", { name: "Anahtarı kaldır" })).toBeNull();
  });
});

describe("yerleşik servisin düzenlemesi", () => {
  it("terminalden gelen alan kilitli; Stüdyo'dan yazılan eski değerine döner", async () => {
    const calls = api(({ url }) => json(url === CONFIG ? snapshot() : passed));
    show(snapshot({ effectiveValues: { YS_MODEL_FAST: "hizli", YS_MODEL_CHEAP: "ucuz" }, sources: { YS_MODEL_FAST: "shell", YS_MODEL_CHEAP: "panel" } }));
    edit("Claude");
    await press("Ayrıntı");
    const fast = box().getByLabelText("Günlük işlerin modeli") as HTMLInputElement;
    expect([fast.value, fast.disabled]).toEqual(["hizli", true]);
    expect(box().getByText("Terminalden ayarlı, buradan değişmez")).toBeTruthy();
    const cheap = () => (box().getByLabelText("Basit işlerin modeli") as HTMLInputElement).value;
    await press("Eski değere dön");
    expect([cheap(), box().getByText("Kaydedince ilk değerine döner.") !== null]).toEqual(["", true]);
    await press("Geri al");
    expect(cheap()).toBe("ucuz");
    await press("Eski değere dön");
    type("Yaratıcı işlerin modeli", "usta");
    await press("Kaydet ve dene");
    expect(calls[0]!.body).toEqual({ values: { YS_MODEL_CHEAP: null, YS_MODEL_CREATIVE: "usta" } });
  });

  it("değişiklik yoksa yalnız dener; kayıt reddedilirse nedenini yazar ve denemez", async () => {
    const calls = api(({ url }) => (url === CONFIG ? json({ error: "Değer geçersiz" }, 400) : json(passed)));
    show(snapshot());
    edit("Claude");
    await press("Kaydet ve dene");
    expect(calls.map((call) => call.url)).toEqual(["/api/settings/test"]);
    type("Anahtar (boşsa aboneliğin kullanılır)", "x");
    await press("Kaydet ve dene");
    expect(alertText()).toBe("Değer geçersiz");
    expect(calls).toHaveLength(2);
  });

  it("program bulunanlardan seçilir; izin varsa yolu yazılır, biri ötekini siler", async () => {
    const found = { ...snapshot().execCandidates, YS_WHISPER: [{ id: "w-0", label: "Homebrew", path: "/opt/w" }] };
    const calls = api(({ url }) => json(url === CONFIG ? snapshot({ execCandidates: found, effectiveValues: { YS_WHISPER: "/opt/w" } }) : passed));
    const start = snapshot({ execCandidates: found, effectiveValues: { YS_WHISPER: "/baska/w" }, flags: { ...snapshot().flags, allowExecPaths: true } });
    show(start);
    edit("whisper.cpp");
    const choice = box().getByLabelText("whisper.cpp programı") as HTMLSelectElement;
    expect(choice.options[0]!.textContent).toBe("/baska/w");
    expect((box().getByLabelText("whisper model dosyası") as HTMLSelectElement).options[0]!.textContent).toBe("Bu bilgisayarda bulunamadı");
    type("whisper.cpp programı, dosya yolu", "/elle/w");
    expect(choice.value).toBe("");
    fireEvent.change(choice, { target: { value: "w-0" } });
    await press("Kaydet ve dene");
    expect(calls[0]!.body).toEqual({ execCandidateIds: { YS_WHISPER: "w-0" } });
    // Yol yazma izni kapalı: nedeni yazar, kayıtlı aday seçili görünür.
    cleanup();
    show(snapshot({ execCandidates: found, effectiveValues: { YS_WHISPER: "/opt/w" } }));
    edit("whisper.cpp");
    expect((box().getByLabelText("whisper.cpp programı") as HTMLSelectElement).value).toBe("w-0");
    expect(box().queryByLabelText("whisper.cpp programı, dosya yolu")).toBeNull();
    expect(box().getAllByText("Güvenlik için yalnız bu bilgisayarda bulunanlar seçilir.")).toHaveLength(2);
  });

  it("ComfyUI: iş dosyası yüklenir, kaldırılır; eksik alan ve hata görünür", async () => {
    const job = { id: "t2i", file: "t2i.json", capabilities: [], expectedPlaceholders: ["prompt", "width"], missingPlaceholders: ["width"], installed: true, source: "user" as const };
    const comfy = (list: StudioConfigSnapshot["comfyWorkflows"]) => snapshot({ effectiveValues: { COMFYUI_URL: "http://127.0.0.1:8188" }, comfyWorkflows: list });
    let refuse = false;
    const calls = api(({ method }) => (refuse ? json({ error: "JSON okunamadı" }, 400) : method === "DELETE" ? json({ config: comfy([{ ...job, source: "bundled" }]) }) : json({})));
    show(comfy([job, { ...job, id: "i2v", installed: false, source: "missing", missingPlaceholders: [] }]));
    edit("ComfyUI");
    expect(box().getByText("Dosyada bulunamayan alanlar: {{width}}")).toBeTruthy();
    expect(box().getByText("Dosya yok")).toBeTruthy();
    const upload = async (files: File[]) => act(async () => { fireEvent.change(box().getByLabelText("t2i: dosya seç"), { target: { files } }); });
    await upload([]);
    expect(calls).toHaveLength(0);
    const file = new File(["{\"1\":{}}"], "a.json", { type: "application/json" });
    await upload([file]);
    await waitFor(() => expect(calls).toEqual([{ url: "/api/settings/comfy-workflows/t2i", method: "POST", body: { json: "{\"1\":{}}" } }]));
    refuse = true;
    await upload([file]);
    await waitFor(() => expect(alertText()).toBe("JSON okunamadı"));
    refuse = false;
    await press("t2i: dosyayı kaldır");
    expect(calls.at(-1)).toMatchObject({ url: "/api/settings/comfy-workflows/t2i", method: "DELETE" });
    expect(box().getByText("Hazır dosya")).toBeTruthy();
    expect(box().queryByRole("button", { name: "t2i: dosyayı kaldır" })).toBeNull();
  });
});

describe("komut satırı programları", () => {
  it("hazır program eklenir, modelleri sorulur ve penceresi açılır", async () => {
    const calls = api(({ url, body }) => (url === ACP ? json({ acp: body, models: {} }) : json({ acp: { backends: [agy] }, models: {} })));
    show(snapshot());
    await add(/^Komut satırı programı/);
    await press(AGY_BACKEND.label);
    expect(calls).toEqual([{ url: ACP, method: "PUT", body: { backends: [AGY_BACKEND] } }, { url: `${ACP}/discover`, method: "POST", body: { id: "agy" } }]);
    expect(screen.getByRole("dialog", { name: agy.label })).toBeTruthy();
    expect(box().getByText(/Resim okuyabiliyor/)).toBeTruthy();
  });

  it("izinli komut tek basışla, kendi komutu yazılarak eklenir; sunucu almazsa söylenir", async () => {
    const calls = api(({ url, body }) => (url === ACP ? json({ acp: (body.backends as AcpBackend[]).some((b) => b.id === "red") ? { backends: [] } : body }) : json({ error: "Modeller alınamadı" }, 400)));
    show(snapshot({ allowedAcpCommands: ["gemini  --experimental-acp", "agy acp", ""] }), [agy]);
    await add(/^Komut satırı programı/);
    expect(box().queryByRole("button", { name: agy.label })).toBeNull();
    // Zaten kurulu programın komutu yeniden önerilmez.
    expect(box().queryByRole("button", { name: "agy acp" })).toBeNull();
    await press("gemini --experimental-acp");
    expect((calls[0]!.body.backends as AcpBackend[])[1]).toMatchObject({ id: "gemini", label: "gemini", command: "gemini", args: ["--experimental-acp"] });
    expect(alertText()).toBe("Modeller alınamadı");
    await press("Kendi komutun");
    expect((box().getByRole("button", { name: "Ekle ve dene" }) as HTMLButtonElement).disabled).toBe(true);
    type("Kısa ad", "red");
    type("Komut", "yasak");
    type("Komutun ekleri", " --x   --y ");
    await press("Ekle ve dene");
    const sent = (calls.at(-1)!.body.backends as AcpBackend[]).at(-1);
    expect(sent).toEqual({ id: "red", label: "red", command: "yasak", args: ["--x", "--y"], models: [], custom: [], efforts: [], images: false });
    expect(alertText()).toBe("Program eklenmedi: komutu izinli değil ya da kısa adı uygun değil.");
    expect(programId("/opt/bin/Gemini CLI", ["gemini-cli"])).toBe("gemini-cli-2");
    expect(programId("---", [])).toBe("acp");
  });

  it("listede olmayan model eklenir, modeller yenilenir, program kaldırılır", async () => {
    let broken = true;
    const calls = api(({ url, body }) => (broken ? new Response("<html>", { status: 502 }) : url === ACP ? json({ acp: body }) : json({ acp: { backends: [] } })));
    show(snapshot(), [agy, { ...agy, id: "oteki", label: "Öteki" }]);
    edit(agy.label);
    expect((box().getByRole("button", { name: "Modeli ekle" }) as HTMLButtonElement).disabled).toBe(true);
    type("Listede olmayan modelin adı", "yeni-model");
    await press("Modeli ekle");
    expect(alertText()).toBe("502");
    await press("Modelleri getir");
    expect(result()).toBe("502");
    broken = false;
    await press("Modeli ekle");
    const added = { id: "yeni-model", name: "yeni-model" };
    const [mine, other] = calls.at(-1)!.body.backends as AcpBackend[];
    expect([mine!.custom, mine!.models]).toEqual([[added], [...agy.models, added]]);
    expect(other!.models).toEqual(agy.models);
    await press("Servisi kaldır");
    await press("Evet, kaldır");
    expect((calls.at(-1)!.body.backends as AcpBackend[]).map((b) => b.id)).toEqual(["oteki"]);
    expect(screen.getByText(`${agy.label} kaldırıldı.`)).toBeTruthy();
  });

  it("Modelleri getir bulunan sayıyı yazar", async () => {
    api(() => json({ acp: { backends: [agy] } }));
    show(snapshot(), [{ ...agy, models: [], images: false }]);
    edit(agy.label);
    expect(box().getByText(/Resim okuyamıyor/)).toBeTruthy();
    await press("Modelleri getir");
    expect(result()).toBe("Bağlandı, 1 model");
  });

  it("Codex penceresinden yazı yarısı da açılıp kapatılır", async () => {
    let fail = true;
    const codex = { ...CODEX_BACKEND, models: [{ id: "g", name: "G" }] };
    const calls = api(({ url, body }) => (fail ? json({ error: "olmadı" }, 400) : url === ACP ? json({ acp: body }) : json({ acp: { backends: [codex] } })));
    show(snapshot({ effectiveValues: { YS_IMAGE_CLI: "codex" } }));
    edit("Codex");
    await press("Yazı işlerinde de kullan");
    expect(alertText()).toBe("olmadı");
    fail = false;
    await press("Yazı işlerinde de kullan");
    expect(calls.at(-1)).toEqual({ url: `${ACP}/discover`, method: "POST", body: { id: "codex" } });
    await press("Yazı işlerinde kullanma");
    expect(calls.at(-1)!.body).toEqual({ backends: [] });
    expect(screen.getByRole("dialog", { name: "Codex" })).toBeTruthy();
    expect(box().getByRole("button", { name: "Yazı işlerinde de kullan" })).toBeTruthy();
  });
});
