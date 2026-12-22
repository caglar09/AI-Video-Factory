// @vitest-environment happy-dom
import type { SeriesSummary } from "@ys/pipeline/light";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const router = { refresh: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { msg } from "@ys/core/messages";
import { MODEL_CHOICES } from "@ys/core/models";
import { ModelsForm } from "../../src/app/models/models-form.tsx";
import { STYLE_PACKS } from "@ys/core/styles";
import { NewEpisodeForm } from "../../src/app/new-episode-form.tsx";
import { VOICES } from "../../src/lib/voices.ts";
import { en, fmtTr, json, makeEstimate, makeEstimates, renderIn, row, tr, agentLabel } from "./fixtures.tsx";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  router.push.mockReset();
});

// ---------------- yeni bölüm formu ----------------

type Handler = (body: Record<string, unknown>) => Response | Promise<Response>;

function mockApi({ estimate = () => json(makeEstimates()), create = () => json({ id: "yeni-bolum" }) }: { estimate?: Handler; create?: Handler } = {}) {
  const estimates: Record<string, unknown>[] = [];
  const creates: Record<string, unknown>[] = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith("/api/model-options")) return json({ providers: [{ id: "fake:video", local: false, billing: "paid", price: { unit: "per_second", usd: 0.01 }, verified: true }], unavailable: [] });
    if (url === "/api/styles/custom") return json([]);
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    if (url === "/api/estimate") {
      estimates.push(body);
      return estimate(body);
    }
    expect(url).toBe("/api/episodes");
    creates.push(body);
    return create(body);
  });
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, estimates, creates };
}

const tick = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const field = <T extends HTMLElement = HTMLInputElement>(id: string) => document.getElementById(id) as T;
/** Seçili hareket modu (kartlar radyo düğmesi). */
const mode = () => (document.querySelector('input[name="motionMode"]:checked') as HTMLInputElement).value;
const pickMode = (m: string) => fireEvent.click(field(`motionMode-${m}`));
/** Özet adımına gelip (konu yoksa yazarak) formu gönderir: görülmeyen özetle video başlamaz. */
const submit = async () => {
  const topic = document.getElementById("topic") as HTMLTextAreaElement;
  if (!topic.value) topic.value = "Konu";
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: /5\. / })));
  await act(async () => void fireEvent.submit(document.querySelector("form")!));
};

const series: SeriesSummary[] = [
  {
    name: "Osmanlı Sırları",
    episodes: 3,
    videos: 2,
    lastAt: "2026-10-30T00:00:00Z",
    defaults: { lang: "en", minutes: 5, tier: "premium", look: "drawing", aspect: "16:9", motionMode: "vector", stylePack: "flat-explainer", voiceId: "", budgetUsd: 7 },
  },
  { name: "Bilim Kısa", episodes: 1, videos: 0, lastAt: "2026-10-29T00:00:00Z", defaults: { lang: "de", minutes: 2, tier: "economy", look: "animation", aspect: "16:9", budgetUsd: 4 } },
];

describe("NewEpisodeForm", () => {
  beforeEach(() => vi.useFakeTimers());

  it("video modunda vektör karakter bankasını açar ve platform ön ayarını episode girdisine yollar", async () => {
    const api = mockApi();
    renderIn(<NewEpisodeForm video projectId="project-1" />);
    expect(mode()).toBe("animated");
    pickMode("vector");
    fireEvent.change(field<HTMLSelectElement>("videoPreset"), { target: { value: "tiktok" } });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    fireEvent.change(screen.getByLabelText("Medya sağlayıcısı / modeli"), { target: { value: "fake:video" } });
    fireEvent.change(screen.getByLabelText(agentLabel("director", true)), { target: { value: "claude-haiku-5-5" } });
    await tick(400);
    expect(api.estimates.at(-1)?.agentModels).toMatchObject({ director: "claude-haiku-5-5" });
    expect((document.querySelector('input[name="vertical"]') as HTMLInputElement).checked).toBe(true);
    expect((document.querySelector('input[name="captions"]') as HTMLInputElement).checked).toBe(true);
    expect((document.querySelector('input[name="short"]') as HTMLInputElement).checked).toBe(false);
    await submit();
    expect(api.creates[0]).toMatchObject({ videoPreset: "tiktok", projectId: "project-1", motionMode: "vector", vertical: true, captions: true, short: false, providerId: "fake:video", agentModels: { director: "claude-haiku-5-5" } });
  });

  it("PR 61 incelemesi: video formunda modeli seçip Otomatik'e dönünce istekte agentModels olmaz", async () => {
    const api = mockApi();
    renderIn(<NewEpisodeForm video projectId="project-1" />);
    pickMode("vector");
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    fireEvent.change(screen.getByLabelText(agentLabel("director", true)), { target: { value: "claude-haiku-5-5" } });
    fireEvent.change(screen.getByLabelText(agentLabel("director", true)), { target: { value: "" } });
    await tick(400);
    await submit();
    expect(api.creates[0]).not.toHaveProperty("agentModels");
  });

  it("gerçekçi modda kimlik kartı hazır karakterleri seçtirir (en çok 4) ve cardCharacters olarak yollar; vektörde gizlenir", async () => {
    const api = mockApi();
    const cards = ["a", "b", "c", "d", "e"].map((id) => ({ id, name: `Kişi ${id}` }));
    renderIn(<NewEpisodeForm cardOptions={cards} />);
    expect(screen.getByTestId("card-picker")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: new RegExp(tr("form.chars.ready")) }));
    for (const id of ["a", "b", "c", "d"]) fireEvent.click(screen.getByLabelText(`Kişi ${id}`));
    expect((screen.getByLabelText("Kişi e") as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(screen.getByLabelText("Kişi d"));
    expect((screen.getByLabelText("Kişi e") as HTMLInputElement).disabled).toBe(false);
    fireEvent.change(field<HTMLTextAreaElement>("topic"), { target: { value: "Kişiler" } });
    await submit();
    expect(api.creates[0]).toMatchObject({ cardCharacters: ["a", "b", "c"] });
    pickMode("vector");
    expect(screen.queryByTestId("card-picker")).toBeNull();
  });

  it("beş adımlı akış: konu boşken ilerlemez, özet seçimleri gösterir, gönder düğmesi yalnız son adımda görünür", async () => {
    mockApi();
    renderIn(<NewEpisodeForm />);
    const step = (id: string) => document.querySelector(`[data-step="${id}"]`)!;
    const next = () => fireEvent.click(screen.getByRole("button", { name: tr("form.step.next") }));
    expect(step("topic").className).not.toContain("hidden");
    expect(step("look").className).toContain("hidden");
    expect((screen.getByRole("button", { name: tr("form.step.back") }) as HTMLButtonElement).disabled).toBe(true);
    // Konu yazılmadan ilerlenmez (tarayıcı doğrulaması).
    next();
    expect(step("topic").className).not.toContain("hidden");
    fireEvent.change(field<HTMLTextAreaElement>("topic"), { target: { value: "Lale Devri" } });
    next(); next(); next();
    expect(step("voice").className).not.toContain("hidden");
    expect(screen.getByText(tr("form.step.of", { n: 4, total: 5 }))).toBeTruthy();
    next();
    expect(step("summary").className).not.toContain("hidden");
    const summary = screen.getByTestId("summary");
    expect(summary.textContent).toContain("Lale Devri");
    expect(summary.textContent).toContain(tr("form.chars.summary.auto"));
    expect(summary.textContent).toContain(tr("form.summary.minutes", { n: "2" }));
    expect(screen.queryByRole("button", { name: tr("form.step.next") })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: tr("form.step.back") }));
    expect(step("voice").className).not.toContain("hidden");
    // Üstteki adım düğmesi geri döner; ileri sıçrayınca da konu denetlenir.
    fireEvent.click(screen.getByRole("button", { name: new RegExp(tr("form.step.topic")) }));
    expect(step("topic").className).not.toContain("hidden");
    fireEvent.change(field<HTMLTextAreaElement>("topic"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: new RegExp(tr("form.step.summary")) }));
    expect(step("topic").className).not.toContain("hidden");
  });

  it("karakter yolları: yeni karakter bağlantısı, taslak görünüm uyarısı, otomatik yolda seçim gönderilmez", async () => {
    const api = mockApi();
    const cards = [{ id: "a", name: "Ada" }, { id: "b", name: "Bora", draft: true }];
    renderIn(<NewEpisodeForm cardOptions={cards} />);
    pickMode("animated");
    const radio = (id: string) => screen.getByRole("radio", { name: new RegExp(tr(`form.chars.${id}` as never)) });
    expect(screen.queryByText(tr("form.chars.newLink"))).toBeNull();
    fireEvent.change(field<HTMLTextAreaElement>("topic"), { target: { value: "Yarım kalan" } });
    fireEvent.click(radio("new"));
    expect(screen.getByText(tr("form.chars.newLink")).getAttribute("href")).toBe("/characters?new=1");
    fireEvent.click(screen.getByText(tr("form.chars.newLink")));
    expect(JSON.parse(sessionStorage.getItem("avf.videoDraft")!)).toMatchObject({ mode: "animated", step: 0, text: { topic: "Yarım kalan" }, checks: { qa: true, short: true, vertical: false, captions: false } });
    fireEvent.click(radio("ready"));
    expect(screen.getByText(/taslak/)).toBeTruthy();
    fireEvent.click(screen.getByLabelText(/Bora/));
    expect(screen.getByRole("status").textContent).toContain("Bora");
    // Otomatik yola dönünce seçili kart gönderilmez.
    fireEvent.click(radio("auto"));
    fireEvent.change(field<HTMLTextAreaElement>("topic"), { target: { value: "Konu" } });
    await submit();
    expect(api.creates[0]).not.toHaveProperty("cardCharacters");
  });

  it("onaylı ama eksik kart etiketlenir ve seçilince uyarılır", async () => {
    mockApi();
    renderIn(<NewEpisodeForm cardOptions={[{ id: "a", name: "Ada" }, { id: "c", name: "Cem", partial: true }]} />);
    pickMode("animated");
    fireEvent.click(screen.getByRole("radio", { name: new RegExp(tr("form.chars.ready")) }));
    expect(screen.getByLabelText(new RegExp(`Cem.*${tr("form.cards.partialTag")}`))).toBeTruthy();
    expect(screen.queryByText(new RegExp(tr("form.cards.draftTag")))).toBeNull();
    fireEvent.click(screen.getByLabelText("Ada"));
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.click(screen.getByLabelText(/Cem/));
    expect(screen.getByRole("status").textContent).toBe(tr("form.cards.draftWarning", { names: "Cem" }));
  });

  it("karakter sayfasından dönünce saklanan taslak forma geri yazılır (tek seferlik)", async () => {
    mockApi();
    sessionStorage.setItem("avf.videoDraft", JSON.stringify({ at: Date.now(), path: window.location.pathname, step: 2, mode: "still", pack: "custom", text: { topic: "Geri geldi", lang: "en" }, checks: {} }));
    renderIn(<NewEpisodeForm />);
    expect(field<HTMLTextAreaElement>("topic").value).toBe("Geri geldi");
    expect(field<HTMLSelectElement>("lang").value).toBe("en");
    expect((field("motionMode-still") as HTMLInputElement).checked).toBe(true);
    expect(sessionStorage.getItem("avf.videoDraft")).toBeNull();
  });

  it("PR 64 incelemesi: taslak çizgi modu anahtarlarını, model seçimlerini ve seçili kartları da saklar ve geri getirir", async () => {
    const api = mockApi();
    const cards = [{ id: "a", name: "Ada" }, { id: "b", name: "Bora" }];
    sessionStorage.setItem("avf.videoDraft", JSON.stringify({ at: Date.now(), path: window.location.pathname, step: 0, mode: "vector", pack: "auto", providerId: "fake:video", agentModels: { director: "claude-haiku-5-5" }, cardIds: ["a", "yok"], text: { topic: "Geri" }, checks: { sfx: false, reverseViews: false, setDressing: false, world: true } }));
    renderIn(<NewEpisodeForm video projectId="project-1" cardOptions={cards} />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const checked = (name: string) => (document.querySelector(`input[name="${name}"]`) as HTMLInputElement).checked;
    expect([checked("sfx"), checked("reverseViews"), checked("setDressing"), checked("world")]).toEqual([false, false, false, true]);
    await tick(400);
    await submit();
    expect(api.creates[0]).toMatchObject({ providerId: "fake:video", agentModels: { director: "claude-haiku-5-5" }, sfx: false, world: true });
    cleanup();
    // Gerçekçi modda seçili kart (silinmiş olan atlanır) geri gelir ve karakter bağlantısı yeniden kaydeder.
    mockApi();
    sessionStorage.setItem("avf.videoDraft", JSON.stringify({ at: Date.now(), path: window.location.pathname, step: 0, mode: "animated", pack: "auto", cardIds: ["b", "yok"], presenter: "mira", bankCast: ["x"], customStyleId: "cs1", text: { topic: "Kartlı" }, checks: {} }));
    renderIn(<NewEpisodeForm cardOptions={cards} />);
    expect((screen.getByLabelText(/Bora/) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText(/Ada/) as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByRole("radio", { name: new RegExp(tr("form.chars.new" as never)) }));
    fireEvent.click(screen.getByText(tr("form.chars.newLink")));
    expect(JSON.parse(sessionStorage.getItem("avf.videoDraft")!)).toMatchObject({ cardIds: ["b"], presenter: "mira", bankCast: ["x"], customStyleId: "cs1" });
    // Çizgi dışı modda ekranda olmayan anahtarlar taslağa yazılmaz (varsayılanı ezmesin).
    expect(JSON.parse(sessionStorage.getItem("avf.videoDraft")!).checks).not.toHaveProperty("sfx");
  });

  it("taslaktaki çizgi modu anahtarı, mod henüz çizgi değilken bekler ve moda geçince uygulanır", async () => {
    mockApi();
    sessionStorage.setItem("avf.videoDraft", JSON.stringify({ at: Date.now(), path: window.location.pathname, step: 0, mode: "still", pack: "auto", text: { topic: "Bekler" }, checks: { sfx: false } }));
    renderIn(<NewEpisodeForm />);
    expect(document.querySelector('input[name="sfx"]')).toBeNull();
    pickMode("vector");
    await act(async () => { await Promise.resolve(); });
    expect((document.querySelector('input[name="sfx"]') as HTMLInputElement).checked).toBe(false);
  });

  it("PR 60 incelemesi: video formunda yeni karakter bağlantısı ön ayarı da taslağa yazar; eksik alanlı taslak yine geri yüklenir", async () => {
    mockApi();
    renderIn(<NewEpisodeForm video projectId="project-1" cardOptions={[{ id: "a", name: "Ada" }]} />);
    pickMode("animated");
    fireEvent.click(screen.getByRole("radio", { name: new RegExp(tr("form.chars.new" as never)) }));
    fireEvent.click(screen.getByText(tr("form.chars.newLink")));
    expect(JSON.parse(sessionStorage.getItem("avf.videoDraft")!)).toMatchObject({ preset: expect.any(String) });
    cleanup();
    // Bilinmeyen alan adı, eksik "checks", boş stil ve sayı olmayan adım sorun çıkarmaz.
    sessionStorage.setItem("avf.videoDraft", JSON.stringify({ at: Date.now(), path: window.location.pathname, mode: "still", pack: "", text: { topic: "Eksik", yok: "x" } }));
    renderIn(<NewEpisodeForm />);
    expect(field<HTMLTextAreaElement>("topic").value).toBe("Eksik");
  });

  it("özet adımı seçilen karakter sayısını ve özel stil adını gösterir; sunucudan gelen karakter yolu 'hazır' açılır", async () => {
    mockApi();
    const bank = [{ id: "v1", key: "library/vector/character/v1.svg", name: "Ada", description: "Ada look", pack: "flat-explainer", artStyle: "a", lineStyle: "outline", episodes: [], mascotOf: [] }];
    renderIn(<NewEpisodeForm initialPresenter="v1" bank={bank} />);
    expect(mode()).toBe("vector");
    expect((screen.getByRole("radio", { name: new RegExp(tr("form.chars.ready")) }) as HTMLInputElement).checked).toBe(true);
    fireEvent.change(field<HTMLTextAreaElement>("topic"), { target: { value: "Konu" } });
    fireEvent.change(field("stylePack"), { target: { value: "custom" } });
    fireEvent.click(screen.getByRole("button", { name: new RegExp(tr("form.step.summary")) }));
    expect(screen.getByTestId("summary").textContent).toContain(tr("form.chars.summary.count", { n: 1 }));
    expect(screen.getByTestId("summary").textContent).toContain(tr("form.stylePack.custom"));
  });

  it("kimlik kartı seçeneği yoksa seçici görünmez ve cardCharacters yollanmaz", async () => {
    const api = mockApi();
    renderIn(<NewEpisodeForm />);
    expect(screen.queryByTestId("card-picker")).toBeNull();
    fireEvent.change(field<HTMLTextAreaElement>("topic"), { target: { value: "Konu" } });
    await submit();
    expect(api.creates[0]).not.toHaveProperty("cardCharacters");
  });

  it("prefills a video work's preset, cast, project and selected models for another attempt", async () => {
    const api = mockApi();
    const presenterId = "a".repeat(32), castId = "b".repeat(32);
    const bank = [presenterId, castId].map((id, index) => ({
      id, name: index ? "Cast" : "Presenter", key: `library/${id}.svg`, pack: "flat-explainer", artStyle: "flat", lineStyle: "flat" as const,
      description: "A character", mascotOf: [], role: "", episodes: [],
    }));
    renderIn(<NewEpisodeForm
      video
      projectId="project-1"
      initialTopic="A paper city"
      initialVideoInput={{ episodeId: "episode-1", preset: "tiktok", characterIds: [presenterId, castId], providerId: "fake:video", agentModels: { director: "claude-haiku-5-5" }, stylePack: "flat-explainer", lineStyle: "flat" }}
      bank={bank}
    />);
    expect(field<HTMLSelectElement>("videoPreset").value).toBe("tiktok");
    expect(field<HTMLTextAreaElement>("topic").value).toBe("A paper city");
    await tick(400);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect((screen.getByLabelText("Medya sağlayıcısı / modeli") as HTMLSelectElement).value).toBe("fake:video");
    expect((screen.getByLabelText(agentLabel("director", true)) as HTMLSelectElement).value).toBe("claude-haiku-5-5");
    expect(screen.getByText(/Presenter ·/)).toBeTruthy();
    await submit();
    expect(api.creates[0]).toMatchObject({ topic: "A paper city", videoPreset: "tiktok", projectId: "project-1", providerId: "fake:video", agentModels: { director: "claude-haiku-5-5" }, presenter: presenterId, bankCast: [castId] });
  });

  it("fiyat bildirmeyen serviste $0 yazılmaz; sınırsız seri ön ayarı sınırsız görünür", async () => {
    const unpriced = makeEstimates();
    for (const key of Object.keys(unpriced) as (keyof typeof unpriced)[]) unpriced[key] = makeEstimate(key, { totalUsd: 0, priceKnown: false, rows: [row({ stage: "voice", providerId: "omni:tts", costUsd: 0, seconds: 40, priceKnown: false }), row({ stage: "clips", providerId: undefined, costUsd: 0, seconds: 0, priceKnown: false, reason: "Sağlayıcı yok" })] });
    mockApi({ estimate: () => json(unpriced) });
    renderIn(<NewEpisodeForm series={[{ ...series[0]!, defaults: { ...series[0]!.defaults, budgetUsd: undefined } }]} />);
    expect(screen.getByRole("button", { name: tr("form.preset", { name: series[0]!.name }) }).getAttribute("title")).toContain(tr("limit.none"));
    await tick(400);
    expect(screen.getAllByText(tr("limit.unpriced")).length).toBeGreaterThan(1);
    expect(document.body.textContent).not.toContain("$0,00");
    // Servisi olmayan adımda tutar yerine çizgi.
    expect(screen.getByText("—")).toBeTruthy();
  });

  it("keeps advanced options mounted and applies a series preset without creating an episode", async () => {
    const api = mockApi();
    renderIn(<NewEpisodeForm series={[{ ...series[0]!, defaults: { ...series[0]!.defaults, lineStyle: "ink" } }]} />);
    const details = [...document.querySelectorAll("details")];
    expect(details.filter(d => !d.open).length).toBeGreaterThanOrEqual(2);
    expect(field<HTMLSelectElement>("stylePack").querySelectorAll("option")).toHaveLength(STYLE_PACKS.length + 2);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: tr("form.preset", { name: series[0]!.name }) })));
    await tick(400);
    expect(field("series").value).toBe(series[0]!.name);
    expect(field("minutes").value).toBe("5");
    expect(field<HTMLSelectElement>("lang").value).toBe("en");
    expect(mode()).toBe("vector");
    expect(field<HTMLSelectElement>("stylePack").value).toBe("flat-explainer");
    expect(field<HTMLSelectElement>("lineStyle").value).toBe("ink");
    expect(field("budgetUsd").value).toBe("7");
    expect(api.creates).toEqual([]);
    expect(api.estimates).toHaveLength(1);
    await submit();
    expect(api.creates[0]).toMatchObject({ series: series[0]!.name, motionMode: "vector", lineStyle: "ink", minutes: 5, budgetUsd: 7 });
  });

  it("açılışta 400 ms sonra tahmin ister; tahmin, mod karşılaştırması ve uyarılar görünür", async () => {
    const estimates = makeEstimates();
    estimates.animated = makeEstimate("animated", {
      totalUsd: 9,
      rows: [
        row({ stage: "script", costUsd: 0 }),
        row({ stage: "keyframes", providerId: "fal:flux", costUsd: 6 }),
        row({ stage: "clips", costUsd: 3 }),
        row({ stage: "shots", providerId: "claude", via: msg("cost.via.vision"), costUsd: 1 }),
      ],
      warnings: ["Klip sağlayıcısı yavaş", msg("cost.overBudget", { total: "9.00", cap: 5 })],
    });
    const api = mockApi({ estimate: () => json(estimates) });
    renderIn(<NewEpisodeForm />);
    pickMode("animated");
    expect(screen.getByText(tr("series.hint"))).toBeTruthy();
    expect(screen.getByText(tr("form.stylePack.autoHint", { n: STYLE_PACKS.length }))).toBeTruthy();
    await tick(399);
    expect(api.estimates).toHaveLength(0);
    await tick(1);
    expect(api.estimates).toEqual([
      { lang: "tr", minutes: 2, tier: "standard", motionMode: "animated", voiceId: VOICES[0]!.id, vertical: false, qa: true, realism: true, sideViews: false, reverseViews: true, setDressing: true },
    ]);
    expect(screen.getAllByText(fmtTr.usd(9))).toHaveLength(2); // özet + seçili kart
    expect(screen.getByText(`~${fmtTr.duration(estimates.animated.totalSeconds)}`)).toBeTruthy();
    // Ücretsiz satırlar listelenmez; sağlayıcısız satırda tire.
    expect(screen.queryByText(`${tr("stage.script")} · —`)).toBeNull();
    expect(screen.getByText(`${tr("stage.keyframes")} · fal:flux`)).toBeTruthy();
    expect(screen.getByText(`${tr("stage.clips")} · —`)).toBeTruthy();
    // Mod kartları kendi tahminini gösterir; seçili kart vurgulu.
    const card = (m: string) => field(`motionMode-${m}`).closest("label")!;
    expect(card("animated").textContent).toContain(fmtTr.usd(9));
    expect(card("vector").textContent).toContain(fmtTr.usd(0.8));
    expect(card("animated").className).toContain("border-accent");
    expect(card("vector").className).not.toContain("border-accent");
    expect(screen.getByText("⚠ Klip sağlayıcısı yavaş")).toBeTruthy();
    expect(screen.getByText("⚠ Tahmini toplam ($9.00) bütçe tavanını ($5) aşıyor")).toBeTruthy();
    expect(screen.getByText(`${tr("stage.shots")} · claude (görsel)`)).toBeTruthy();
    expect(screen.queryByText(tr("form.overBudget"))).toBeNull();
  });

  it("form değişince tahmin yenilenir: vektör modunda çizgi stili, bütçe aşımı uyarısı", async () => {
    const api = mockApi();
    renderIn(<NewEpisodeForm />);
    pickMode("animated");
    await tick(400);
    expect(field("lineStyle")).toBeNull();
    pickMode("vector");
    fireEvent.change(field("budgetUsd"), { target: { value: "0.5" } });
    fireEvent.click(document.querySelector('input[name="vertical"]')!);
    await tick(400);
    // Arka arkaya değişiklikler tek istekte toplanır.
    expect(api.estimates).toHaveLength(2);
    expect(api.estimates[1]).toMatchObject({ motionMode: "vector", budgetUsd: 0.5, vertical: true });
    expect(field("lineStyle")).toBeTruthy();
    expect(screen.getByText(tr("form.overBudget"))).toBeTruthy();
  });

  it("tahmin isteği başarısızsa tahmin kutusu çizilmez", async () => {
    mockApi({ estimate: () => json({ error: "x" }, 500) });
    renderIn(<NewEpisodeForm />);
    expect(screen.getByText(tr("form.estPending"))).toBeTruthy();
    await tick(400);
    expect(screen.queryByText(tr("form.estCost"))).toBeNull();
    // Tahmin gelmezse sonsuza dek "hesaplanıyor" yazmaz: nedenini söyler.
    expect(screen.getByText(tr("form.estFailed"))).toBeTruthy();
  });

  it("tahmin yokken yazılan sınır için fiyatsız servis notu çıkmaz", async () => {
    mockApi({ estimate: () => json({ error: "x" }, 500) });
    renderIn(<NewEpisodeForm />);
    fireEvent.change(field("budgetUsd"), { target: { value: "3" } });
    await tick(400);
    expect(document.body.textContent).not.toContain(tr("limit.unknown", { service: "" }).trim());
    expect(screen.getByText(tr("form.estFailed"))).toBeTruthy();
  });

  it("ağ hatasında da tahmin yapılamadı yazar", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    renderIn(<NewEpisodeForm />);
    await tick(400);
    expect(screen.getByText(tr("form.estFailed"))).toBeTruthy();
  });

  it("stil paketi: hazır paket paleti ve çizgi stili, özel paket ipucu (İngilizce)", async () => {
    mockApi();
    renderIn(<NewEpisodeForm />, "en");
    const pack = field<HTMLSelectElement>("stylePack");
    fireEvent.change(pack, { target: { value: "flat-explainer" } });
    expect(screen.getByText(en("form.stylePack.line", { line: en("line.flat") }))).toBeTruthy();
    expect(document.querySelectorAll('[title="#1d2b53"]')).toHaveLength(1);
    expect(screen.getByRole("option", { name: "Flat explainer" })).toBeTruthy();
    fireEvent.change(pack, { target: { value: "custom" } });
    expect(screen.getByText(en("form.stylePack.customHint"))).toBeTruthy();
    expect(document.querySelectorAll('[title="#1d2b53"]')).toHaveLength(0);
    // Yerleşik hareket örnekleri kütüphane çizimi olmadan da var.
    expect(screen.getByText(en("form.gallery"))).toBeTruthy();
  });

  it("selects every registered style pack with its palette and line style", () => {
    mockApi();
    renderIn(<NewEpisodeForm />, "en");
    const select = field<HTMLSelectElement>("stylePack");
    // Seçenek doğrudan aranır: getByRole erişilebilirlik ağacını her pakette yeniden kuruyor, 64 pakette tam test
    // turunun yükü altında 39 sn sürüp zaman aşımına düşüyordu (tek başına 1 sn).
    const options = new Map([...select.options].map((o) => [o.value, o.textContent]));
    for (const pack of STYLE_PACKS) {
      expect(options.get(pack.id)).toBe(pack.name.en);
      fireEvent.change(select, { target: { value: pack.id } });
      expect(select.value).toBe(pack.id);
      expect(screen.getByText(en("form.stylePack.line", { line: en(`line.${pack.lineStyle}`) }))).toBeTruthy();
      for (const colour of pack.palette) {
        expect(document.querySelector(`[title="${colour}"]`), pack.id).not.toBeNull();
      }
    }
  });

  it("stil galerisi: örneği olan paketler küçük resim; tıklayınca seçilir, seçilinin örneği büyük görünür", async () => {
    mockApi();
    const samples = {
      noir: { character: "library/vector/character/n.svg", background: "library/vector/background/n.svg" },
      pixel: { background: "library/vector/background/p.svg" },
      "ukiyo-e": { character: "library/vector/character/u.svg" },
      // 3D paket: karakter yerine figür önizlemesi.
      clay: { character: "library/vector/character/c.svg", figure: "library/vector/character/c.figure.png" },
    };
    renderIn(<NewEpisodeForm samples={samples} />);
    expect(screen.getByText(tr("form.gallery"))).toBeTruthy();
    expect(screen.getByText(tr("form.gallery.hint", { n: 7, total: STYLE_PACKS.length }))).toBeTruthy();
    const thumbs = screen.getAllByRole("button", { pressed: false }).filter((b) => b.querySelector("img"));
    expect(thumbs).toHaveLength(7);
    expect(document.querySelector('img[src="/api/assets/library/vector/character/c.figure.png"]')).toBeTruthy();
    expect(document.querySelector('img[src^="/api/styles/clay/sample?kind=character"]')).toBeNull();
    // "Otomatik" seçiliyken büyük önizleme yok: her resim bir küçük resimde.
    expect(document.querySelectorAll('img[src="/api/styles/noir/sample?kind=background&v=library%2Fvector%2Fbackground%2Fn.svg"]')).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: /Kara film/ }));
    expect(field<HTMLSelectElement>("stylePack").value).toBe("noir");
    expect(screen.getByRole("button", { pressed: true }).textContent).toContain("Kara film (noir)");
    expect(document.querySelectorAll('img[src="/api/styles/noir/sample?kind=background&v=library%2Fvector%2Fbackground%2Fn.svg"]')).toHaveLength(2);
    expect(document.querySelector('img[alt="Kara film (noir)"][src="/api/styles/noir/sample?kind=character&v=library%2Fvector%2Fcharacter%2Fn.svg"]')).toBeTruthy();
    // Yalnız mekânı ya da yalnız karakteri olan örnek de gösterilir.
    expect(document.querySelector('img[src="/api/styles/pixel/sample?kind=background&v=library%2Fvector%2Fbackground%2Fp.svg"]')).toBeTruthy();
    expect(document.querySelector('img[src="/api/styles/ukiyo-e/sample?kind=character&v=library%2Fvector%2Fcharacter%2Fu.svg"]')).toBeTruthy();
    // Önizlemeye paketin dokusu biner (kara film: film greni); dokusuz pakette katman yok.
    expect(document.querySelectorAll('img[data-texture="grain"]').length).toBeGreaterThanOrEqual(2);
    expect(document.querySelector('img[data-texture="none"]')).toBeNull();
    // Örneği olmayan paket seçilince büyük önizleme kalkar.
    fireEvent.change(field<HTMLSelectElement>("stylePack"), { target: { value: "flat-explainer" } });
    expect(document.querySelectorAll('img[src="/api/styles/noir/sample?kind=background&v=library%2Fvector%2Fbackground%2Fn.svg"]')).toHaveLength(1);
  });

  it("var olan seri seçilince ayarlar son bölümden dolar; bilinmeyen seri ipucu gösterir", async () => {
    const api = mockApi();
    renderIn(<NewEpisodeForm series={series} />);
    await tick(400);
    const name = field("series");
    expect(document.querySelectorAll("#series-list option")).toHaveLength(2);
    fireEvent.change(name, { target: { value: "  osmanlı sırları " } });
    expect(screen.getByText(tr("series.inherit", { n: 3 }))).toBeTruthy();
    expect(field<HTMLSelectElement>("lang").value).toBe("en");
    expect(field("minutes").value).toBe("5");
    expect(field<HTMLSelectElement>("tier").value).toBe("premium");
    expect(mode()).toBe("vector");
    expect(field<HTMLSelectElement>("voiceId").value).toBe("");
    expect(field("budgetUsd").value).toBe("7");
    expect(field<HTMLSelectElement>("stylePack").value).toBe("flat-explainer");
    expect(field("lineStyle")).toBeTruthy();
    await tick(400);
    expect(api.estimates.at(-1)).toMatchObject({ lang: "en", minutes: 5, tier: "premium", motionMode: "vector", voiceId: "", budgetUsd: 7 });
    // Modu ve paketi olmayan seri: mod ve paket değişmez, ses alanı korunur.
    fireEvent.change(name, { target: { value: "Bilim Kısa" } });
    expect(field<HTMLSelectElement>("lang").value).toBe("de");
    expect(mode()).toBe("vector");
    expect(field<HTMLSelectElement>("stylePack").value).toBe("flat-explainer");
    expect(field<HTMLSelectElement>("voiceId").value).toBe("");
    fireEvent.change(name, { target: { value: "Yepyeni" } });
    expect(screen.getByText(tr("series.hint"))).toBeTruthy();
  });

  it("seri sayfasından açılınca ayarlar baştan doldurulur", async () => {
    mockApi();
    renderIn(<NewEpisodeForm series={series} initialSeries="Bilim Kısa" />);
    expect(field("series").value).toBe("Bilim Kısa");
    expect(screen.getByText(tr("series.inherit", { n: 1 }))).toBeTruthy();
    expect(field<HTMLSelectElement>("lang").value).toBe("de");
    expect(field("budgetUsd").value).toBe("4");
  });

  it("gönderince bölüm oluşturulur ve sayfasına gidilir", async () => {
    const api = mockApi();
    renderIn(<NewEpisodeForm />);
    pickMode("animated");
    fireEvent.change(field<HTMLTextAreaElement>("topic"), { target: { value: "Lale Devri" } });
    fireEvent.change(field("styleHint"), { target: { value: "minyatür" } });
    fireEvent.change(field("series"), { target: { value: "Seri A" } });
    await submit();
    expect(api.creates).toEqual([
      {
        topic: "Lale Devri",
        lang: "tr",
        minutes: 2,
        tier: "standard",
        motionMode: "animated",
        voiceId: VOICES[0]!.id,
        styleHint: "minyatür",
        series: "Seri A",
        vertical: false,
        qa: true,
        realism: true,
        sideViews: false,
        captions: false,
        music: true,
        short: true,
        stylePack: "auto",
      },
    ]);
    expect(router.push).toHaveBeenCalledWith("/episodes/yeni-bolum");
  });

  it("vektör modunda seçilen çizgi stili gönderilir; gönderim sürerken düğme kilitli", async () => {
    let finish: (r: Response) => void = () => {};
    const api = mockApi({ create: () => new Promise<Response>((r) => (finish = r)) });
    renderIn(<NewEpisodeForm />);
    pickMode("vector");
    await tick(400);
    fireEvent.change(field<HTMLSelectElement>("lineStyle"), { target: { value: "ink" } });
    fireEvent.click(document.querySelector('input[name="qa"]')!);
    fireEvent.click(document.querySelector('input[name="captions"]')!);
    // Efekt sesi anahtarı yalnız vektör modunda, varsayılan açık.
    fireEvent.click(document.querySelector('input[name="sfx"]')!);
    // Ters açı da yalnız vektör modunda, varsayılan açık.
    fireEvent.click(document.querySelector('input[name="reverseViews"]')!);
    // Set eşyası da yalnız vektör modunda, varsayılan açık.
    fireEvent.click(document.querySelector('input[name="setDressing"]')!);
    // 3D sahne yalnız vektör modunda, varsayılan kapalı.
    fireEvent.click(document.querySelector('input[name="world"]')!);
    // Müzik her modda, varsayılan açık.
    fireEvent.click(document.querySelector('input[name="music"]')!);
    fireEvent.click(document.querySelector('input[name="short"]')!);
    await submit();
    const button = screen.getByRole("button", { name: tr("form.submitting") }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(api.creates[0]).toMatchObject({ motionMode: "vector", lineStyle: "ink", qa: false, captions: true, sfx: false, reverseViews: false, setDressing: false, world: true, music: false, short: false });
    await act(async () => finish(json({ id: "v1" })));
    expect(router.push).toHaveBeenCalledWith("/episodes/v1");
  });

  it("sunucu hataları: bilinen çevrilir, bilinmeyen aynen, gövdesiz/kimliksiz genel mesaj, ağ hatası", async () => {
    let reply: () => Response | Promise<Response> = () => json({ error: "Konu gerekli" }, 400);
    mockApi({ create: () => reply() });
    renderIn(<NewEpisodeForm />);
    await submit();
    expect(screen.getByText(tr("err.topic"))).toBeTruthy();
    expect((screen.getByRole("button", { name: tr("form.submit") }) as HTMLButtonElement).disabled).toBe(false);
    reply = () => json({ error: "Depo dolu" }, 500);
    await submit();
    expect(screen.getByText("Depo dolu")).toBeTruthy();
    reply = () => new Response("<html>", { status: 502 });
    await submit();
    expect(screen.getByText(tr("form.failed"))).toBeTruthy();
    reply = () => json({});
    await submit();
    expect(screen.getByText(tr("form.failed"))).toBeTruthy();
    reply = () => Promise.reject(new Error("ağ yok"));
    await submit();
    expect(screen.getByText(tr("form.failed"))).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
  });

  it("kaldırılınca bekleyen tahmin isteği iptal edilir", async () => {
    const api = mockApi();
    const view = renderIn(<NewEpisodeForm />);
    view.unmount();
    await tick(1000);
    expect(api.estimates).toHaveLength(0);
  });
});

// ---------------- modeller ----------------

describe("ModelsForm", () => {
  function mockPut(reply: (body: Record<string, unknown>) => Response | Promise<Response> = (b) => json(b)) {
    const bodies: Record<string, unknown>[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        expect(url).toBe("/api/settings/models");
        expect(init?.method).toBe("PUT");
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        bodies.push(body);
        return reply(body);
      }),
    );
    return bodies;
  }
  const rowOf = (role: string) => screen.getByText(role).closest("div.flex")! as HTMLElement;
  const boxOf = (role: string) => within(rowOf(role)).getByRole("combobox") as HTMLButtonElement;
  const choose = async (box: HTMLElement, label: string) => {
    await act(async () => void fireEvent.click(box));
    const list = within(box.parentElement!);
    await act(async () => void fireEvent.mouseDown(list.getByRole("option", { name: label })));
  };

  it("gruplar ve ajanlar varsayılanlarıyla listelenir; seçim kaydedilir", async () => {
    const bodies = mockPut();
    renderIn(<ModelsForm initial={{}} />);
    expect(screen.getByText(tr("models.hint"))).toBeTruthy();
    expect(screen.getByText(tr("models.group.vector"))).toBeTruthy();
    expect(screen.queryByRole("button", { name: tr("models.reset") })).toBeNull();
    expect(boxOf("screenwriter").textContent).toContain(tr("models.useDefault", { model: "claude-opus-5-5" }));
    await choose(boxOf("screenwriter"), "claude-haiku-5-5");
    expect(bodies).toEqual([{ screenwriter: "claude-haiku-5-5" }]);
    expect(screen.getByText(tr("models.saved"))).toBeTruthy();
    expect(boxOf("screenwriter").className).toContain("border-accent");
    // Varsayılanla aynı model seçmek vurgulanmaz; varsayılan satırı kaydı siler.
    await choose(boxOf("director"), "claude-sonnet-5-5");
    expect(boxOf("director").className).not.toContain("border-accent");
    await choose(boxOf("screenwriter"), tr("models.useDefault", { model: "claude-opus-5-5" }));
    expect(bodies.at(-1)).toEqual({ director: "claude-sonnet-5-5" });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: tr("models.reset") })));
    expect(bodies.at(-1)).toEqual({});
    expect(screen.queryByRole("button", { name: tr("models.reset") })).toBeNull();
  });

  it("canlı çekilen Claude listesini sunar; yenileyince yeni listeye ve ayarlara geçer", async () => {
    const refreshed = { report: [], acp: { backends: [] }, models: { screenwriter: "claude-new-2" }, claude: { models: [{ id: "claude-new-2", name: "claude-new-2" }], refreshedAt: "2026-12-22T10:00:00Z" } };
    vi.stubGlobal("fetch", vi.fn(async () => json(refreshed)));
    renderIn(<ModelsForm initial={{}} claude={{ models: [{ id: "claude-live-1", name: "claude-live-1" }] }} />);
    fireEvent.click(boxOf("screenwriter"));
    expect(screen.getByRole("option", { name: /claude-live-1/ })).toBeTruthy();
    fireEvent.click(boxOf("screenwriter"));
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: tr("models.refresh.button") })));
    expect(boxOf("screenwriter").textContent).toContain("claude-new-2");
    fireEvent.click(boxOf("screenwriter"));
    expect(screen.queryByRole("option", { name: /claude-live-1/ })).toBeNull();
  });

  it("arama tüm sağlayıcılarda süzer, klavye ile seçilir, dışarı tıklayınca kapanır", async () => {
    const bodies = mockPut();
    const acp = [{ id: "opencode", label: "OpenCode", command: "opencode", args: ["acp"], models: [{ id: "anthropic/claude-x", name: "Anthropic Claude X" }, { id: "openai/gpt-9", name: "OpenAI GPT 9" }] }];
    renderIn(<ModelsForm initial={{}} acp={acp as never} />);
    const box = boxOf("screenwriter");
    await act(async () => void fireEvent.click(box));
    const search = screen.getByRole("searchbox");
    expect(within(box.parentElement!).getByText("OpenCode")).toBeTruthy();
    await act(async () => void fireEvent.change(search, { target: { value: "opencode gpt" } }));
    expect(within(box.parentElement!).getAllByRole("option")).toHaveLength(1);
    await act(async () => void fireEvent.change(search, { target: { value: "zzz" } }));
    expect(screen.getByText(tr("models.noMatch"))).toBeTruthy();
    await act(async () => void fireEvent.keyDown(search, { key: "Enter" }));
    expect(bodies).toEqual([]);
    await act(async () => void fireEvent.change(search, { target: { value: "claude" } }));
    await act(async () => void fireEvent.keyDown(search, { key: "ArrowDown" }));
    await act(async () => void fireEvent.keyDown(search, { key: "ArrowDown" }));
    await act(async () => void fireEvent.keyDown(search, { key: "ArrowUp" }));
    await act(async () => void fireEvent.mouseEnter(within(box.parentElement!).getAllByRole("option")[1]!));
    await act(async () => void fireEvent.keyDown(search, { key: "Enter" }));
    expect(Object.keys(bodies[0]!)).toEqual(["screenwriter"]);
    expect(boxOf("screenwriter").textContent).toBeTruthy();
    // Escape ve dışarı tıklama kapatır; kapalıyken tekrar tıklamak açar/kapatır.
    await act(async () => void fireEvent.click(box));
    await act(async () => void fireEvent.keyDown(screen.getByRole("searchbox"), { key: "Escape" }));
    expect(screen.queryByRole("searchbox")).toBeNull();
    await act(async () => void fireEvent.click(box));
    await act(async () => void fireEvent.mouseDown(document.body));
    expect(screen.queryByRole("searchbox")).toBeNull();
    await act(async () => void fireEvent.click(box));
    await act(async () => void fireEvent.click(box));
    expect(screen.queryByRole("searchbox")).toBeNull();
  });

  it("listede olmayan kayıtlı model ham adıyla gösterilir", async () => {
    mockPut();
    renderIn(<ModelsForm initial={{ packager: "acp:gone:model-1" }} />);
    expect(boxOf("packager").textContent).toContain("acp:gone:model-1");
    await act(async () => void fireEvent.click(boxOf("packager")));
    await act(async () => void fireEvent.keyDown(screen.getByRole("searchbox"), { key: "a" }));
    expect(screen.getByRole("searchbox")).toBeTruthy();
  });

  it("toplu uygulama: tüm ajanlara ve tek bölüme model yazar, varsayılana döndürür", async () => {
    const bodies = mockPut();
    renderIn(<ModelsForm initial={{ packager: "claude-opus-5-5" }} />);
    const bulk = screen.getByText(tr("models.bulk.title")).closest("section")!;
    await choose(within(bulk).getByRole("combobox"), "claude-haiku-5-5");
    const all = bodies.at(-1)!;
    expect(all.screenwriter).toBe("claude-haiku-5-5");
    expect(all.packager).toBe("claude-haiku-5-5");
    const group = screen.getByText(tr("models.group.publish")).closest("section")!;
    await choose(within(group).getAllByRole("combobox")[0]!, tr("models.bulk.resetGroup"));
    expect(bodies.at(-1)!.packager).toBeUndefined();
    expect(bodies.at(-1)!.screenwriter).toBe("claude-haiku-5-5");
    await choose(within(bulk).getByRole("combobox"), tr("models.bulk.resetAll"));
    expect(bodies.at(-1)).toEqual({});
  });

  it("kaydederken seçimler kilitli; sunucunun temizlediği ayar geri yazılır", async () => {
    let finish: (r: Response) => void = () => {};
    mockPut(() => new Promise<Response>((r) => (finish = r)));
    renderIn(<ModelsForm initial={{ "asset-gate": "claude-opus-5-5" }} />, "en");
    await choose(boxOf("asset-gate"), "claude-fable-5-1");
    expect(screen.getByText(en("models.saving"))).toBeTruthy();
    expect(boxOf("asset-gate").disabled).toBe(true);
    await act(async () => finish(json({})));
    expect(boxOf("asset-gate").className).not.toContain("border-accent");
    expect(screen.getByText(en("models.saved"))).toBeTruthy();
  });

  it("sunucu reddederse ya da ağ düşerse hata gösterilir", async () => {
    let reply: () => Response | Promise<Response> = () => json({ error: "x" }, 500);
    mockPut(() => reply());
    renderIn(<ModelsForm initial={{}} />);
    await choose(boxOf("director"), "claude-opus-5-5");
    expect(screen.getByText(tr("models.error")).className).toContain("text-bad");
    reply = () => Promise.reject(new Error("ağ yok"));
    await choose(boxOf("director"), "claude-haiku-5-5");
    expect(screen.getByText(tr("models.error"))).toBeTruthy();
  });

  describe("PR 60 incelemesi", () => {
    const goSummary = async () => {
      await act(async () => void fireEvent.click(screen.getByRole("button", { name: /5\. / })));
    };

    it("PR 64 incelemesi: özet adımında bütçe değişince özetteki bütçe de güncellenir", async () => {
      mockApi();
      renderIn(<NewEpisodeForm />);
      fireEvent.change(field<HTMLTextAreaElement>("topic"), { target: { value: "Konu" } });
      await goSummary();
      expect(screen.getByTestId("summary").textContent).toContain(tr("limit.none"));
      fireEvent.change(field<HTMLInputElement>("budgetUsd"), { target: { value: "37" } });
      expect(screen.getByTestId("summary").textContent).toContain("37");
      expect(screen.getByTestId("summary").textContent).not.toContain("20.00");
    });

    it("sunucu isteği reddedince formdaki değerler korunur, ikinci basış yeniden gönderir; çift tık tek istek atar", async () => {
      let attempt = 0;
      const api = mockApi({ create: () => (++attempt === 1 ? json({ error: "reddedildi" }, 400) : json({ id: "ep-1" })) });
      renderIn(<NewEpisodeForm />);
      fireEvent.change(field<HTMLTextAreaElement>("topic"), { target: { value: "Korunan konu" } });
      await goSummary();
      await act(async () => void fireEvent.submit(document.querySelector("form")!));
      expect(screen.getByText("reddedildi")).toBeTruthy();
      expect(field<HTMLTextAreaElement>("topic").value).toBe("Korunan konu");
      expect(screen.getByTestId("summary").textContent).toContain("Korunan konu");
      await act(async () => { fireEvent.submit(document.querySelector("form")!); fireEvent.submit(document.querySelector("form")!); });
      expect(api.creates).toHaveLength(2);
    });

    it("Enter ile son adımdan önce gönderilmez, bir sonraki adıma geçer", async () => {
      const api = mockApi();
      renderIn(<NewEpisodeForm />);
      fireEvent.change(field<HTMLTextAreaElement>("topic"), { target: { value: "Konu" } });
      await act(async () => void fireEvent.submit(document.querySelector("form")!));
      expect(api.creates).toHaveLength(0);
      expect(document.querySelector('[data-step="look"]')!.className).not.toContain("hidden");
    });

    it("geçersiz süre ilk geçersiz alanın adımını açar ve uyarır; Özet'e geçmez", async () => {
      mockApi();
      renderIn(<NewEpisodeForm />);
      fireEvent.change(field<HTMLTextAreaElement>("topic"), { target: { value: "Konu" } });
      fireEvent.change(field("minutes"), { target: { value: "25" } });
      const report = vi.spyOn(field("minutes"), "reportValidity");
      await goSummary();
      expect(document.querySelector('[data-step="voice"]')!.className).not.toContain("hidden");
      expect(report).toHaveBeenCalled();
      expect(document.querySelector('[data-step="summary"]')!.className).toContain("hidden");
      // Bulunulan adımdaki geçersiz alan doğrudan uyarılır.
      fireEvent.click(screen.getByRole("button", { name: tr("form.step.next") }));
      expect(report.mock.calls.length).toBeGreaterThan(1);
    });

    it("kapalı Bütçe bölümündeki geçersiz alan bölümü ve adımı açar", async () => {
      mockApi();
      renderIn(<NewEpisodeForm />);
      const budget = field<HTMLInputElement>("budgetUsd");
      const details = budget.closest("details")!;
      expect(details.open).toBe(false);
      fireEvent.change(budget, { target: { value: "0" } });
      await act(async () => void budget.dispatchEvent(new Event("invalid", { bubbles: false, cancelable: true })));
      expect(details.open).toBe(true);
      expect(document.querySelector('[data-step="summary"]')!.className).not.toContain("hidden");
    });

    it("özet platform, seri, dilin adı, anlatıcı sesi ve bütçeyi gösterir", async () => {
      mockApi();
      renderIn(<NewEpisodeForm video series={series} initialSeries="Osmanlı Sırları" />);
      fireEvent.change(field<HTMLTextAreaElement>("topic"), { target: { value: "Konu" } });
      await goSummary();
      const text = screen.getByTestId("summary").textContent!;
      expect(text).toContain(tr("form.summary.platform"));
      expect(text).toContain("Osmanlı Sırları");
      expect(text).toMatch(/Türkçe|İngilizce/);
      expect(text).toContain(tr("form.summary.voiceName"));
      expect(text).toContain("$");
      expect(text).not.toMatch(/\btr\b ·/);
    });

    it("bilinmeyen dil kodu ve ses kimliği özette olduğu gibi yazılır", async () => {
      mockApi();
      renderIn(<NewEpisodeForm />);
      fireEvent.change(field<HTMLTextAreaElement>("topic"), { target: { value: "Konu" } });
      const lang = field<HTMLSelectElement>("lang");
      const bad = document.createElement("option"); bad.value = bad.text = "xx-invalid-code-"; lang.add(bad);
      fireEvent.change(lang, { target: { value: "xx-invalid-code-" } });
      const voice = field<HTMLSelectElement>("voiceId");
      const custom = document.createElement("option"); custom.value = "custom-voice"; custom.text = "özel"; voice.add(custom);
      fireEvent.change(voice, { target: { value: "custom-voice" } });
      await goSummary();
      const text = screen.getByTestId("summary").textContent!;
      expect(text).toContain("xx-invalid-code-");
      expect(text).toContain("custom-voice");
    });

    it("?characterId ile gelinirse taslağın modu çizgi modunu bozmaz; taslaktaki öteki seçimler geri gelir", async () => {
      mockApi();
      const bank = [{ id: "v1", key: "library/vector/character/v1.svg", name: "Ada", description: "Ada look", pack: "flat-explainer", artStyle: "a", lineStyle: "outline", episodes: [], mascotOf: [] }];
      sessionStorage.setItem("avf.videoDraft", JSON.stringify({ at: Date.now(), path: window.location.pathname, step: 3, mode: "still", pack: "flat-explainer", lineStyle: "flat", preset: "tiktok", text: { topic: "Taslak", minutes: "7", budgetUsd: "8" }, checks: { vertical: true, short: false, qa: false } }));
      renderIn(<NewEpisodeForm video initialPresenter="v1" bank={bank} />);
      expect(mode()).toBe("vector");
      expect(field<HTMLSelectElement>("videoPreset").value).toBe("tiktok");
      expect(field("minutes").value).toBe("7");
      expect(field("budgetUsd").value).toBe("8");
      expect((document.querySelector('input[name="short"]') as HTMLInputElement).checked).toBe(false);
      expect((document.querySelector('input[name="vertical"]') as HTMLInputElement).checked).toBe(true);
      expect(document.querySelector('[data-step="voice"]')!.className).not.toContain("hidden");
      expect(screen.getByRole("status").textContent).toContain(tr("form.draft.restored"));
    });

    it("eski, bozuk ya da başka sayfaya ait taslak geri yüklenmez", async () => {
      mockApi();
      for (const raw of ["{bozuk", JSON.stringify({ at: Date.now() - 31 * 60 * 1000, path: window.location.pathname, text: { topic: "Eski" } }), JSON.stringify({ at: Date.now(), path: "/baska", text: { topic: "Başka" } }), JSON.stringify({ at: Date.now(), path: window.location.pathname, text: null })]) {
        sessionStorage.setItem("avf.videoDraft", raw);
        const view = renderIn(<NewEpisodeForm />);
        expect(field<HTMLTextAreaElement>("topic").value).toBe("");
        expect(sessionStorage.getItem("avf.videoDraft")).toBeNull();
        view.unmount();
      }
    });

    it("geri yüklenen taslakta 'Baştan başla' sayfayı yeniler ve yenileme istenir", async () => {
      mockApi();
      const reload = vi.fn();
      vi.stubGlobal("location", { ...window.location, pathname: window.location.pathname, reload });
      sessionStorage.setItem("avf.videoDraft", JSON.stringify({ at: Date.now(), path: window.location.pathname, step: 2, mode: "still", pack: "auto", text: { topic: "Geri" }, checks: {} }));
      renderIn(<NewEpisodeForm />);
      fireEvent.click(screen.getByRole("button", { name: tr("form.draft.startOver") }));
      expect(reload).toHaveBeenCalled();
      vi.unstubAllGlobals();
    });

    it("hazır karakter yolu seçilip karakter yoksa boş durum metni görünür", async () => {
      mockApi();
      renderIn(<NewEpisodeForm />);
      fireEvent.click(screen.getByRole("radio", { name: new RegExp(tr("form.chars.ready")) }));
      expect(screen.getByText(tr("form.chars.none"))).toBeTruthy();
    });

    it("yeni adım açılınca başlığa odaklanır", async () => {
      mockApi();
      renderIn(<NewEpisodeForm />);
      fireEvent.change(field<HTMLTextAreaElement>("topic"), { target: { value: "Konu" } });
      fireEvent.click(screen.getByRole("button", { name: tr("form.step.next") }));
      expect(document.activeElement).toBe(document.querySelector('[data-step="look"] h2'));
    });

    it("eski karaktersiz çizgi video yeniden açılırken kendi modunu korur", async () => {
      mockApi();
      renderIn(<NewEpisodeForm video initialMotionMode="vector" />);
      expect(mode()).toBe("vector");
    });
  });
});
