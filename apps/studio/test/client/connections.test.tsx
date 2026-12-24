// @vitest-environment happy-dom
// Bağlantılar ekranı (17): satırlar, uyarılar ve tek düğmeleri, "Dene" ve "Hepsini dene", adresle gelinen satır (F26).
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConnectionsView } from "../../src/app/settings/connections/connections-view.tsx";
import { LocaleProvider } from "../../src/app/locale-provider.tsx";
import type { StudioConfigSnapshot } from "../../src/lib/config-types.ts";
import type { HealthMap } from "../../src/lib/connections.ts";
import type { Locale } from "../../src/lib/i18n.ts";
import { agy, openAi, snapshot, withOpenAi } from "../connection-fixtures.ts";
import { json, renderIn } from "./fixtures.tsx";

type Call = { url: string; method?: string; body: Record<string, unknown> };
type Reply = (call: Call) => Response | Promise<Response>;
const ok = () => json({ target: "x", status: "ok", latencyMs: 1, detail: "Bağlandı" });

function api(reply: Reply = ok): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const call = { url, method: init?.method, body: JSON.parse(String(init?.body ?? "null")) as Record<string, unknown> };
    calls.push(call);
    return reply(call);
  }));
  return calls;
}

const scroll = vi.fn();
const original = Element.prototype.scrollIntoView;
beforeEach(() => { Element.prototype.scrollIntoView = scroll; });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Element.prototype.scrollIntoView = original;
  scroll.mockReset();
});

const show = (config: StudioConfigSnapshot, over: { acp?: typeof agy[]; health?: HealthMap; service?: string; locale?: Locale } = {}) =>
  renderIn(<ConnectionsView initialConfig={config} initialAcp={over.acp ?? []} initialHealth={over.health ?? {}} service={over.service} />, over.locale);
const list = (name = "Servisler") => screen.getByRole("list", { name });
const service = (name: string) => within(list()).getByRole("heading", { name }).closest("li")!;
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const at = "2026-12-23T09:00:00.000Z";
const failure = (kind: "key" | "network" | "quota" | "other", sentence = "Bir şey oldu") => ({ error: { at, kind, sentence } });

describe("servis listesi", () => {
  it("her satırda ad, ne işe yaradığı, durum ve ücret yazar", () => {
    show(withOpenAi([openAi(), openAi({ id: "bos", label: "Boş", capabilities: {}, enabled: false })]), { acp: [agy], health: { "openai:omni": { ok: at }, claude: failure("other") } });
    expect(within(list()).getAllByRole("listitem")).toHaveLength(4);
    expect(service("OmniRoute").textContent).toContain("Resim, video ve yazı modelleri");
    expect(service("OmniRoute").textContent).toContain("Çalışıyor");
    expect(service("OmniRoute").textContent).toContain("Fiyat bildirmiyor");
    expect(service("Boş").textContent).toContain("Ne için kullanılacağı seçilmedi");
    expect(service("Boş").textContent).toContain("Kapalı");
    expect(service("Claude").textContent).toContain("Bugün hata verdi");
    expect(service("Claude").textContent).toContain("Abonelik");
    expect(service(agy.label).textContent).toContain("Yazı modelleri");
    expect(screen.queryByRole("list", { name: "Düzeltilecekler" })).toBeNull();
  });

  it("Codex'in açıklaması açık olan yarılarını söyler", () => {
    const codexImages = { id: "cli-image:codex", local: false, billing: "subscription" as const, capabilities: [] };
    show(snapshot({ effectiveValues: { YS_IMAGE_CLI: "codex" }, catalog: { providers: [codexImages], skipped: [] } }));
    expect(service("Codex").textContent).toContain("Yedek resim");
    cleanup();
    show(snapshot(), { acp: [{ ...agy, id: "codex", label: "Codex" }] });
    expect(service("Codex").textContent).toContain("Yedek yazı");
    cleanup();
    show(snapshot({ effectiveValues: { YS_IMAGE_CLI: "codex" } }), { acp: [{ ...agy, id: "codex", label: "Codex" }], locale: "en" });
    expect(screen.getByRole("list", { name: "Services" }).textContent).toContain("Backup for text and pictures");
  });
});

describe("Dene", () => {
  it("Codex denemesi yalnız bağlantının sınandığını söyler", async () => {
    api();
    show(snapshot(), { acp: [{ ...agy, id: "codex", label: "Codex" }] });
    press("Codex: dene");
    await within(service("Codex")).findByText("Yalnız bağlantı sınandı");
  });

  it("dil değişince önceki sunucu notunu açıkça yeniletir", async () => {
    const config = snapshot();
    api(() => json({ status: "fail", detail: "Komut bulunamadı veya çalıştırılamadı" }));
    const view = show(config);
    press("Claude: dene");
    expect(await within(service("Claude")).findByText("Komut bulunamadı veya çalıştırılamadı")).toBeTruthy();
    view.rerender(<LocaleProvider locale="en"><ConnectionsView initialConfig={config} initialAcp={[]} initialHealth={{}} /></LocaleProvider>);
    expect(await screen.findByText("Language changed. Test the connection again to see the result in this language.")).toBeTruthy();
  });

  it("yerleşik servis, OpenAI uyumlu servis ve program kendi ücretsiz ucuyla denenir", async () => {
    const calls = api(({ url }) => (url.endsWith("/probe") ? json({ models: ["a", "b"] }) : url.endsWith("/discover") ? json({ acp: { backends: [agy] }, models: {} }) : ok()));
    show(withOpenAi([openAi()]), { acp: [{ ...agy, models: [] }] });
    expect(service(agy.label).textContent).toContain("Eksik");
    press("Claude: dene");
    expect(await within(service("Claude")).findByText("Bağlandı")).toBeTruthy();
    press("OmniRoute: dene");
    expect(await within(service("OmniRoute")).findByText("Bağlandı, 2 model")).toBeTruthy();
    press(`${agy.label}: dene`);
    expect(await within(service(agy.label)).findByText("Bağlandı, 1 model")).toBeTruthy();
    expect(service("OmniRoute").textContent).toContain("Çalışıyor");
    expect(calls.map(({ url, method, body }) => [url, method, body])).toEqual([
      ["/api/settings/test", "POST", { target: "anthropic" }],
      ["/api/settings/openai-providers/probe", "POST", { instanceId: "omni" }],
      ["/api/settings/acp/discover", "POST", { id: "agy" }],
    ]);
  });

  it("olmayan bağlantı kırmızı ve nedeniyle yazar; sunucu susarsa düz cümle", async () => {
    api(() => json({ error: "Adres cevap vermedi" }, 502));
    show(withOpenAi([openAi()]));
    press("OmniRoute: dene");
    expect(await within(service("OmniRoute")).findByText("Adres cevap vermedi")).toBeTruthy();
    expect(service("OmniRoute").textContent).toContain("Bağlanamadı");
    api(() => { throw new TypeError("Failed to fetch"); });
    press("Claude: dene");
    expect(await within(service("Claude")).findByText("Stüdyo cevap vermedi. Çalıştığından emin olup tekrar dene.")).toBeTruthy();
    api(() => json({}));
    press("Claude: dene");
    await waitFor(() => expect(within(service("Claude")).getByRole("status").textContent).toBe(""));
  });

  it("Hepsini dene kapalı olanı atlar, sırayla ve yalnız deneme uçlarıyla çalışır, özeti söyler", async () => {
    const calls = api(({ url, body }) => (body.target === "fal" ? json({ status: "fail", detail: "olmadı" }) : url.endsWith("/probe") ? json({}) : json({ status: "warn", detail: "uyarı" })));
    const on = { configured: true, source: "panel" } as const;
    show(withOpenAi([openAi(), openAi({ id: "kapali", label: "Kapalı servis", enabled: false })], { secrets: { ...snapshot().secrets, FAL_KEY: on } }));
    await act(async () => press("Hepsini dene"));
    expect(await screen.findByText("3 servis denendi, 2 tanesi çalışıyor.")).toBeTruthy();
    expect(calls.map((call) => call.url)).toEqual(["/api/settings/test", "/api/settings/openai-providers/probe", "/api/settings/test"]);
    expect(calls.every((call) => ["/api/settings/test", "/api/settings/openai-providers/probe", "/api/settings/acp/discover"].includes(call.url))).toBe(true);
  });
});

describe("uyarılar", () => {
  const card = (text: string) => within(screen.getByRole("list", { name: "Düzeltilecekler" })).getByRole("heading", { name: text }).closest("li")!;

  it("Sınırı 1 yap yalnız o servisin sınırını yazar ve uyarıyı kaldırır", async () => {
    const other = openAi({ id: "oteki", label: "Öteki", baseUrl: "http://localhost:9" });
    const fixed = openAi({ capabilities: { ...openAi().capabilities, i2iMaxRefs: 1 } });
    const calls = api(() => json({ config: withOpenAi([fixed, other]), models: {} }));
    show(withOpenAi([openAi(), other]), { health: { "openai:omni": { refs: at } } });
    expect(card("OmniRoute tek örnek resim kabul ediyor").textContent).toContain("örnekler tek resimde birleşsin");
    press("Sınırı 1 yap");
    expect(await screen.findByText("Sınır 1 yapıldı. Örnek resimler artık tek resimde birleşir.")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Düzeltilecekler" })).toBeNull();
    const [put] = calls;
    const providers = put!.body.providers as { id: string; capabilities: Record<string, unknown> }[];
    expect([put!.url, put!.method, Object.keys(put!.body)]).toEqual(["/api/settings/openai-providers", "PUT", ["providers"]]);
    expect(providers.map((p) => [p.id, p.capabilities.i2iMaxRefs])).toEqual([["omni", 1], ["oteki", undefined]]);
  });

  it("eski OmniRoute ayarı ötekiler korunarak taşınır; kaydedilmezse neden yazar ve uyarı kalır", async () => {
    const values = { OMNIROUTE_URL: "http://localhost:20128", OMNIROUTE_IMAGE_MODEL: "ag/img" };
    const other = openAi({ id: "oteki", label: "Öteki", baseUrl: "http://localhost:9" });
    let step = 0;
    const calls = api(() => (++step === 1 ? json({ error: "reddedildi" }, 400) : step === 2 ? new Response("<html>", { status: 502 }) : json({})));
    show(withOpenAi([other], { effectiveValues: values }));
    press("Taşı");
    expect((await screen.findByRole("alert")).textContent).toBe("reddedildi");
    press("Taşı");
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("502"));
    press("Taşı");
    expect(await screen.findByText("OmniRoute yeni düzene taşındı.")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect((calls[0]!.body.providers as { id: string }[]).map((p) => p.id)).toEqual(["oteki", "omniroute"]);
    expect(calls[0]!.body.migrateLegacyKeyTo).toBe("omniroute");
  });

  it("oturumu kapanan programda Giriş yaptım yeniden dener", async () => {
    const calls = api();
    show(snapshot(), { health: { claude: failure("key") } });
    expect(card("Claude oturumu kapanmış")).toBeTruthy();
    press("Giriş yaptım");
    await waitFor(() => expect(screen.queryByRole("list", { name: "Düzeltilecekler" })).toBeNull());
    expect(calls.map((call) => call.body)).toEqual([{ target: "anthropic" }]);
    expect(await within(service("Claude")).findByText("Çalışıyor")).toBeTruthy();
  });

  it("bağlantı hatasında Tekrar dene başarılı olunca uyarı kalkar", async () => {
    api();
    show(snapshot(), { health: { claude: failure("network") } });
    press("Tekrar dene");
    await waitFor(() => expect(screen.queryByRole("list", { name: "Düzeltilecekler" })).toBeNull());
  });

  it("anahtar, adres ve fiyat uyarıları pencereyi doğru alanda açar", () => {
    show(withOpenAi([openAi()]), { health: { "openai:omni": failure("key") } });
    press("Anahtarı değiştir");
    let dialog = screen.getByRole("dialog", { name: "OmniRoute" });
    expect(document.activeElement).toBe(within(dialog).getByLabelText("Anahtar"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Kapat" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    cleanup();
    show(withOpenAi([openAi()]), { health: { "openai:omni": failure("network") } });
    press("Adrese bak");
    dialog = screen.getByRole("dialog", { name: "OmniRoute" });
    expect(document.activeElement).toBe(within(dialog).getByLabelText("Adres"));
    cleanup();
    show(withOpenAi([openAi({ capabilities: { t2i: true }, billing: { kind: "paid" } })]));
    press("Fiyatını yaz");
    dialog = screen.getByRole("dialog", { name: "OmniRoute" });
    expect(document.activeElement).toBe(within(dialog).getByLabelText("Bir resim ($)"));
    expect(within(dialog).getByRole("note").textContent).toBe("Fiyatı yazılmadığı için kullanılmıyor.");
  });

  it("dışarı açık Stüdyo uyarısı Bu bilgisayar bölümünü açar", () => {
    show(snapshot({ flags: { ...snapshot().flags, studioHostsConfigured: true }, bootstrap: [{ key: "YS_STUDIO_HOSTS", configured: true, value: "stu.local" }] }));
    const computer = screen.getByRole("button", { name: /Bu bilgisayar/, expanded: false });
    press("Bu bilgisayarı aç");
    expect(computer.getAttribute("aria-expanded")).toBe("true");
    expect(scroll).toHaveBeenCalledWith({ block: "start" });
    expect(screen.getByText("stu.local")).toBeTruthy();
  });
});

describe("?service= ile gelince", () => {
  it("satır vurgulu, odakta ve bugünkü hatanın cümlesiyle açılır", () => {
    show(withOpenAi([openAi()]), { service: "openai:omni:seedream", health: { "openai:omni": failure("quota", "OmniRoute'ta kullanım hakkın doldu") } });
    const line = service("OmniRoute");
    expect(line.getAttribute("aria-current")).toBe("true");
    expect(document.activeElement).toBe(line);
    expect(scroll).toHaveBeenCalledWith({ block: "center" });
    expect(line.textContent).toContain("OmniRoute'ta kullanım hakkın doldu");
    expect(service("Claude").getAttribute("aria-current")).toBeNull();
  });

  it("kurulmamış yerleşik servis yine satır olur; silinmiş servis açıkça söylenir", () => {
    show(snapshot(), { service: "fal:flux" });
    expect(service("fal.ai").textContent).toContain("Eksik");
    cleanup();
    show(snapshot(), { service: "openai:gitti" });
    expect(screen.getByRole("note").textContent).toContain("Aradığın servis listede yok");
    expect(scroll).toHaveBeenCalledTimes(1);
  });
});
