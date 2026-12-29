// @vitest-environment happy-dom
// Görev modelleri ekranı (F27, 18): üç bölüm, tek ücretli yedek anahtarı, yerinde değiştirme, toplu atama.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MODEL_TASKS, type ModelTask, type RoutingSettings } from "@ys/core/model-tasks";
import { RoutingView } from "../../src/app/settings/models/routing-view.tsx";
import { assignGroup, markOf, modelLabel, paidChanges, paidState, setAllPaid, setOrder, type RoutingSummary } from "../../src/lib/routing-draft.ts";
import { en, json, renderIn, tr } from "./fixtures.tsx";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const task = (id: string) => (MODEL_TASKS as readonly ModelTask[]).find((t) => t.id === id)!;
const name = (id: string) => tr(`task.${id}.name` as never);

const claude = (id: string) => ({ id, name: id, group: "Claude", billing: "subscription" as const, vision: true });
const base = (): RoutingSummary => ({
  revision: "r1",
  roleRevision: "m1",
  routing: {
    tasks: {
      story: { models: ["acp:gone:x", "openai:cloud:big", "claude-haiku-5-5"], allowPaidFallback: false },
      image: { models: ["omni:sd", "codex:gone", "fal:img"], allowPaidFallback: false },
      speech: { models: ["elevenlabs:v3", "local:say"], allowPaidFallback: true },
    },
  },
  roleModels: { screenwriter: "claude-haiku-5-5", "vector-designer:prop": "openai:gone:m" },
  llmOptions: [
    claude("claude-opus-5-5"),
    claude("claude-haiku-5-5"),
    { id: "acp:agy:g1", name: "G1", group: "Antigravity", billing: "subscription", vision: false },
    { id: "openai:omni:gpt", name: "gpt", group: "OmniRoute", billing: "unknown", vision: true },
    { id: "openai:cloud:big", name: "big", group: "Cloud", billing: "paid", vision: true },
  ],
  mediaOptions: {
    image: [
      { id: "omni:sd", name: "sd", group: "OmniRoute", billing: "unknown" },
      { id: "local:img", name: "img", group: "Yerel", billing: "free" },
      { id: "fal:img", name: "flux", group: "fal.ai", billing: "paid", usd: 0.03 },
    ],
    speech: [{ id: "elevenlabs:v3", name: "v3", group: "ElevenLabs", billing: "paid" }, { id: "local:say", name: "say", group: "Yerel", billing: "free" }],
    "image-ref": [],
    transcribe: [],
    clip: [],
  },
  tasks: [
    { id: "story", kind: "llm", model: "claude-opus-5-5", source: "default", mixed: false, billing: "subscription", fallbacks: [] },
    { id: "image", kind: "media", model: null, source: "auto", mixed: false, billing: null, fallbacks: [] },
    { id: "frame-review", kind: "llm", model: null, source: "role", mixed: true, billing: null, fallbacks: [] },
  ],
  claude: { models: [] },
  backends: [],
});

/** Sunucu yerine: yazılanı saklar ve aynısını döndürür; eski sürümle gelen yazımı gerçek uç gibi 409 ile reddeder. */
function server(data: RoutingSummary = base()) {
  const state = structuredClone(data);
  const puts: { url: string; body: unknown }[] = [];
  let reply: (() => Response | Promise<Response>) | undefined;
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/settings/catalog") return json({ providers: [], models: [] });
    if (url === "/api/settings/models/refresh") return json({ report: [], acp: { backends: [] }, models: {}, claude: { models: [] } });
    if (init?.method !== "PUT") return json(state);
    const body = JSON.parse(String(init.body)) as never;
    puts.push({ url, body });
    if (reply) return reply();
    const key = url === "/api/settings/models" ? "roleRevision" : "revision";
    if ((init.headers as Record<string, string>)["x-settings-revision"] !== state[key]) return json({ error: "eski" }, 409);
    state[key] += "+";
    if (url === "/api/settings/models") return json((state.roleModels = body), 200, { "x-settings-revision": state.roleRevision });
    state.routing = body;
    return json(state);
  });
  vi.stubGlobal("fetch", fetchMock);
  /** Başka bir sekmenin (ya da MCP'nin) araya giren yazımı. */
  const elsewhere = (change: (data: RoutingSummary) => void) => {
    change(state);
    state.revision += "x";
    state.roleRevision += "x";
  };
  return { puts, elsewhere, fetch: fetchMock, state, answer: (next?: () => Response | Promise<Response>) => { reply = next; } };
}

const row = (id: string) => document.querySelector(`tr[data-task="${id}"]`) as HTMLElement;
const detail = (id: string) => row(id).nextElementSibling as HTMLElement;
const change = async (id: string) => act(async () => void fireEvent.click(within(row(id)).getByRole("button")));
const pick = async (scope: HTMLElement, label: string, value: string) =>
  act(async () => void fireEvent.change(within(scope).getByLabelText(label), { target: { value } }));
const press = async (button: HTMLElement) => act(async () => void fireEvent.click(button));
const openMore = async () => {
  for (const button of screen.getAllByRole("button", { name: /Diğer işler/ })) await press(button);
};
const paidSwitch = () => screen.getByRole("switch", { name: tr("routing.paid") });
const routingOf = (puts: { url: string; body: unknown }[]) => puts.filter((p) => p.url === "/api/settings/routing").at(-1)!.body as RoutingSettings;

describe("Görev modelleri ekranı", () => {
  it("çıkarılan bağlı olmayan yedek sayfa yenilendikten sonra da geri eklenir", async () => {
    const initial = base();
    initial.routing.tasks.story = { models: ["claude-opus-5-5", "acp:codex:gone"], allowPaidFallback: false };
    const api = server(initial);
    const first = renderIn(<RoutingView />);
    await screen.findByRole("heading", { level: 2, name: "Yazı" });
    await change("story");
    await press(within(detail("story")).getByRole("button", { name: "Yedek 1 çıkar: gone (codex)" }));
    first.unmount();
    renderIn(<RoutingView />);
    await screen.findByRole("heading", { level: 2, name: "Yazı" });
    await change("story");
    await pick(detail("story"), tr("routing.add"), "acp:codex:gone");
    expect(routingOf(api.puts).tasks.story!.models).toEqual(["claude-opus-5-5", "acp:codex:gone"]);
  });

  it.each(["{bozuk", "null", '{"story":1}'])("bozuk ya da kapalı tarayıcı deposu (%s) ekranı bozmaz", async (stored) => {
    window.localStorage.setItem("ys.routing.models", stored);
    const write = vi.spyOn(window.localStorage, "setItem").mockImplementation(() => { throw new Error("kapalı"); });
    const initial = base();
    initial.routing.tasks.story = { models: ["claude-opus-5-5", "acp:codex:gone"], allowPaidFallback: false };
    const api = server(initial);
    renderIn(<RoutingView />);
    await screen.findByRole("heading", { level: 2, name: "Yazı" });
    await change("story");
    await press(within(detail("story")).getByRole("button", { name: "Yedek 1 çıkar: gone (codex)" }));
    expect(routingOf(api.puts).tasks.story!.models).toEqual(["claude-opus-5-5"]);
    write.mockRestore();
  });

  it("kaldırılan abonelikli bağlı olmayan yedeği kayıt sonrasında geri ekler, fiyatı bilinmeyeni sunmaz", async () => {
    const initial = base();
    initial.routing.tasks.story = { models: ["claude-opus-5-5", "acp:codex:gone", "openai:gone:unknown"], allowPaidFallback: false };
    const api = server(initial);
    renderIn(<RoutingView />);
    await screen.findByRole("heading", { level: 2, name: "Yazı" });
    await change("story");
    await press(within(detail("story")).getByRole("button", { name: "Yedek 1 çıkar: gone (codex)" }));
    await press(within(detail("story")).getByRole("button", { name: "Yedek 1 çıkar: unknown (gone)" }));
    const add = within(detail("story")).getByLabelText(tr("routing.add")) as HTMLSelectElement;
    expect(Array.from(add.options).map((o) => o.value)).not.toContain("openai:gone:unknown");
    await pick(detail("story"), tr("routing.add"), "acp:codex:gone");
    expect(routingOf(api.puts).tasks.story!.models).toEqual(["claude-opus-5-5", "acp:codex:gone"]);
  });

  it("üç bölümde 19 görevin hepsini, bağlantı ve ücret notlarıyla gösterir", async () => {
    server();
    renderIn(<RoutingView />);
    expect(screen.getByText(tr("common.loading"))).toBeTruthy();
    expect(await screen.findByRole("heading", { level: 1, name: "Görev modelleri" })).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["Yazı", "Kontrol", "Resim, ses ve video"]);
    expect([...document.querySelectorAll("tr[data-task]")].map((r) => r.getAttribute("data-task"))).toEqual(["story", "script", "cast", "asset-check", "frame-review", "image", "image-ref", "speech"]);
    // Kapalı bölümdeki ayrı seçim sayısı düğmede de yazar.
    expect(screen.getByRole("button", { name: /Diğer işler, 9 · 1 alt iş ayrı seçili/ })).toBeTruthy();
    await openMore();
    expect(document.querySelectorAll("tr[data-task]")).toHaveLength(MODEL_TASKS.length);
    expect(row("story").textContent).toContain(`x (gone) · ${tr("routing.mark.offline")}`);
    // Asıl model bağlı değil: çalışma ilk bağlı yedeği asıl yapar, ücretliyse bile ("kapalı" denemez).
    expect(row("story").textContent).toContain(`big (Cloud) · ${tr("routing.mark.blocked")}`);
    expect(row("image").textContent).toContain(`sd (OmniRoute) · ${tr("routing.mark.unknown")}`);
    expect(row("image").textContent).toContain(`gone (codex) · ${tr("routing.mark.offline")}`);
    expect(row("image").textContent).toContain(`flux (fal.ai) · ${tr("routing.mark.blocked")}`);
    expect(row("speech").textContent).toContain(`v3 (ElevenLabs) · ${tr("routing.mark.paid")}`);
    expect(row("speech").textContent).toContain("Bilgisayarın sesi");
    expect(row("script").textContent).toContain("1 alt iş ayrı seçili");
    expect(row("script").textContent).toContain(tr("routing.auto"));
    expect(row("script").textContent).toContain(tr("routing.noFallback"));
    // Sırasız medya görevinde yedekler de otomatiktir.
    expect(row("clip").querySelectorAll("td")[1]!.textContent).toBe(tr("routing.auto"));
    // Dar ekranda satır karta döner; sütun adı hücrede kalır.
    expect([...row("clip").querySelectorAll("td[data-label]")].map((td) => td.getAttribute("data-label"))).toEqual([tr("routing.col.main"), tr("routing.col.else")]);
    await openMore();
    expect(document.querySelectorAll("tr[data-task]")).toHaveLength(8);
  });

  it("satır yerinde açılır; asıl model, yedek ekleme ve çıkarma hemen kaydedilir", async () => {
    const api = server();
    renderIn(<RoutingView />);
    await screen.findByRole("heading", { level: 2, name: "Yazı" });
    const button = within(row("image")).getByRole("button", { name: "Resim: değiştir" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    await change("image");
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(detail("image").textContent).toContain(tr("routing.ordered"));
    expect(detail("image").textContent).toContain("flux · ücretli ($0.03)");
    // Bağlı olmayan yedek listede durur ve Bağlantılar'a götürür.
    expect(within(detail("image")).getByRole("link", { name: tr("routing.fix") }).getAttribute("href")).toBe("/settings/connections?service=codex%3Agone");
    await pick(detail("image"), tr("routing.main"), "local:img");
    expect(routingOf(api.puts).tasks.image).toEqual({ models: ["local:img", "codex:gone", "fal:img"], allowPaidFallback: false });
    expect(await screen.findByText(tr("routing.saved"))).toBeTruthy();
    await press(within(detail("image")).getByRole("button", { name: "Yedek 1 çıkar: gone (codex)" }));
    expect(routingOf(api.puts).tasks.image!.models).toEqual(["local:img", "fal:img"]);
    // Fiyatı bilinmeyen servis ücretli yedek kapalıyken yeniden eklenemez.
    expect(within(detail("image")).queryByLabelText(tr("routing.add"))).toBeNull();
    await pick(detail("image"), tr("routing.main"), "");
    expect(routingOf(api.puts).tasks.image).toBeUndefined();
    expect(detail("image").textContent).toContain(tr("routing.unordered.media"));
    await change("image");
    expect(detail("image").hidden).toBe(true);
    expect(within(row("image")).getByRole("button", { name: "Resim: değiştir" })).toBeTruthy();
  });

  it("ücretli yedek kapalıyken gizlenen seçenek varsa nedenini yazar", async () => {
    const note = tr("routing.add.hidden", { switch: tr("routing.paid") });
    expect(note).toContain("“Ücretli yedeklere de geç”");
    const initial = base();
    initial.routing.tasks.image = { models: ["local:img"], allowPaidFallback: false };
    initial.routing.tasks.speech = { models: ["local:say", "elevenlabs:v3"], allowPaidFallback: false };
    server(initial);
    renderIn(<RoutingView />);
    await screen.findByRole("heading", { level: 2, name: "Yazı" });
    // Kutuda başka seçenek var, biri (fiyat bildirmeyen) gizli.
    await change("story");
    expect(within(detail("story")).getByLabelText(tr("routing.add"))).toBeTruthy();
    expect(detail("story").textContent).toContain(note);
    // Hepsi gizli: kutu yok, neden yine yazar.
    await change("image");
    expect(within(detail("image")).queryByLabelText(tr("routing.add"))).toBeNull();
    expect(detail("image").textContent).toContain(note);
    // Ücretli olan zaten listede: gizlenen yok.
    await change("speech");
    expect(detail("speech").textContent).not.toContain(note);
    // Asıl model seçilmemiş görevde kutu gizleme yüzünden eksik değildir.
    await change("script");
    expect(detail("script").textContent).not.toContain(note);
    // Anahtar açılınca hepsi listelenir.
    await press(paidSwitch());
    await waitFor(() => expect(detail("story").textContent).not.toContain(note));
    expect(within(detail("image")).getByLabelText(tr("routing.add"))).toBeTruthy();
    expect(detail("image").textContent).not.toContain(note);
  });

  it("bağlı olmayan asıl model görünür kalır; uzman bölümü alt işi ayrı seçer ve eskileri kaybetmez", async () => {
    const api = server();
    renderIn(<RoutingView />);
    await screen.findByRole("heading", { level: 2, name: "Yazı" });
    await change("story");
    const main = within(detail("story")).getByLabelText(tr("routing.main")) as HTMLSelectElement;
    expect(main.value).toBe("acp:gone:x");
    expect(main.selectedOptions[0]!.textContent).toBe(`x (gone) · ${tr("routing.mark.offline")}`);
    expect(within(detail("story")).getByRole("link", { name: tr("routing.fix") }).getAttribute("href")).toBe("/settings/connections?service=acp%3Agone%3Ax");
    await change("script");
    expect(detail("script").textContent).toContain(tr("routing.unordered.llm"));
    await press(within(detail("script")).getByRole("button", { name: tr("routing.expert") }));
    const role = within(detail("script")).getByLabelText(tr("models.role.script-doctor" as never)) as HTMLSelectElement;
    expect(role.options[0]!.textContent).toBe(tr("routing.role.default", { model: "claude-opus-5-5" }));
    await pick(detail("script"), tr("models.role.script-doctor" as never), "claude-opus-5-5");
    expect(api.puts.at(-1)).toEqual({ url: "/api/settings/models", body: { screenwriter: "claude-haiku-5-5", "vector-designer:prop": "openai:gone:m", "script-doctor": "claude-opus-5-5" } });
    await pick(detail("script"), tr("models.role.screenwriter" as never), "");
    expect(api.puts.at(-1)!.body).toEqual({ "vector-designer:prop": "openai:gone:m", "script-doctor": "claude-opus-5-5" });
    // Ayrı seçim bağlı olmayan servisinse o da listede adıyla durur.
    await openMore();
    await change("drawing");
    const prop = within(detail("drawing")).getByLabelText(tr("models.role.vector-designer:prop" as never)) as HTMLSelectElement;
    expect(prop.selectedOptions[0]!.textContent).toBe(`m (gone) · ${tr("routing.mark.offline")}`);
    // Sırası yazılmış görevde "boş" seçim görevin modelidir ve not eklenir.
    await change("script");
    await change("script");
    await pick(detail("script"), tr("routing.main"), "claude-opus-5-5");
    expect(detail("script").textContent).toContain(tr("routing.ordered.roles"));
    expect(within(detail("script")).getAllByRole("option", { name: tr("routing.role.task"), hidden: true })).toHaveLength(3);
  });

  it("listede olmayan Claude modeli bağlı sayılır; bağlı servisi olmayan medya görevi Bağlantılar'a götürür", async () => {
    const data = base();
    data.routing = { tasks: { script: { models: ["claude-old-1"], allowPaidFallback: false } } };
    server(data);
    renderIn(<RoutingView />);
    await screen.findByRole("heading", { level: 2, name: "Yazı" });
    expect(row("script").textContent).not.toContain(tr("routing.mark.offline"));
    await change("script");
    expect((within(detail("script")).getByLabelText(tr("routing.main")) as HTMLSelectElement).selectedOptions[0]!.textContent).toBe("claude-old-1");
    expect(within(detail("script")).queryByRole("link", { name: tr("routing.fix") })).toBeNull();
    await change("image-ref");
    expect(detail("image-ref").textContent).toContain(tr("routing.none"));
    expect(within(detail("image-ref")).getByRole("link", { name: tr("cat.goProviders") }).getAttribute("href")).toBe("/settings/connections");
  });

  it("tek anahtar karışık durumu söyler, her yere yazar ve geri alınabilir", async () => {
    const api = server();
    renderIn(<RoutingView />);
    await screen.findByRole("heading", { level: 2, name: "Yazı" });
    expect(paidSwitch().getAttribute("aria-checked")).toBe("false");
    expect(screen.getByText(tr("routing.paid.mixed"))).toBeTruthy();
    await press(paidSwitch());
    expect(Object.values(routingOf(api.puts).tasks).every((r) => !r.allowPaidFallback)).toBe(true);
    expect(screen.getByText(tr("routing.paid.done.off", { n: 1 }))).toBeTruthy();
    expect(screen.getByText(tr("routing.paid.hint"))).toBeTruthy();
    await press(screen.getByRole("button", { name: tr("routing.undo") }));
    expect(routingOf(api.puts)).toEqual(base().routing);
    expect(api.puts.every((p) => p.url === "/api/settings/routing")).toBe(true);
    expect(screen.getByText(tr("routing.undone"))).toBeTruthy();
    await press(paidSwitch());
    await press(paidSwitch());
    expect(paidSwitch().getAttribute("aria-checked")).toBe("true");
    expect(routingOf(api.puts).tasks.clip).toEqual({ models: [], allowPaidFallback: false, autoPaidFallback: true });
    expect(row("story").textContent).toContain(`big (Cloud) · ${tr("routing.mark.paid")}`);
    expect(screen.getByText(/Ücretli yedekler açıldı/)).toBeTruthy();
  });

  it("toplu atama önce etkiyi sayar, alamayan işleri söyler, uygular ve geri alır", async () => {
    const api = server();
    renderIn(<RoutingView />);
    await screen.findByRole("heading", { level: 2, name: "Yazı" });
    await press(screen.getByRole("button", { name: "Yazı: hepsine aynı modeli ver" }));
    const dialog = () => screen.getByRole("dialog", { name: "Yazı: hepsine aynı modeli ver" });
    const apply = () => within(dialog()).getByRole("button", { name: tr("routing.assign.apply") }) as HTMLButtonElement;
    expect(apply().disabled).toBe(true);
    await pick(dialog(), tr("routing.assign.model"), "acp:agy:g1");
    expect(dialog().textContent).toContain(tr("routing.assign.orders", { n: 1 }));
    expect(dialog().textContent).toContain(tr("routing.assign.roles", { n: 1 }));
    // Resim okuyamayan model görüntü isteyen işlere verilmez.
    expect(dialog().textContent).toContain(name("cast"));
    await press(apply());
    expect(api.puts.map((p) => p.url)).toEqual(["/api/settings/routing", "/api/settings/models"]);
    expect(routingOf(api.puts).tasks.story!.models).toEqual(["acp:agy:g1", "openai:cloud:big", "claude-haiku-5-5"]);
    expect(routingOf(api.puts).tasks.cast).toBeUndefined();
    expect(api.puts[1]!.body).toEqual({ "vector-designer:prop": "openai:gone:m" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText(/İşler güncellendi/)).toBeTruthy();
    await press(screen.getByRole("button", { name: tr("routing.undo") }));
    expect(api.puts.slice(2)).toEqual([{ url: "/api/settings/routing", body: base().routing }, { url: "/api/settings/models", body: base().roleModels }]);
  });

  it("toplu atamada otomatik sıraları ve ayrı seçimleri sıfırlar; vazgeçince bir şey yazılmaz", async () => {
    const api = server();
    renderIn(<RoutingView />);
    await screen.findByRole("heading", { level: 2, name: "Yazı" });
    const open = async () => press(screen.getByRole("button", { name: "Kontrol: hepsine aynı modeli ver" }));
    await open();
    await press(within(screen.getByRole("dialog")).getByRole("button", { name: tr("routing.cancel") }));
    await open();
    await press(within(screen.getByRole("dialog")).getByRole("button", { name: tr("common.close") }));
    expect(api.puts).toEqual([]);
    await open();
    await pick(screen.getByRole("dialog"), tr("routing.assign.model"), "");
    expect(screen.getByRole("dialog").textContent).not.toContain("alamayan");
    await press(within(screen.getByRole("dialog")).getByRole("button", { name: tr("routing.assign.apply") }));
    expect(routingOf(api.puts)).toEqual(base().routing);
  });

  it("bütün modeller penceresi açılır; liste yenilenince ekran ve katalog yeniden okunur", async () => {
    const api = server();
    renderIn(<RoutingView />);
    await screen.findByRole("heading", { level: 2, name: "Yazı" });
    await press(screen.getByRole("button", { name: tr("routing.all") }));
    const dialog = screen.getByRole("dialog", { name: tr("routing.all.title") });
    await within(dialog).findByText("Katalog boş.", { exact: false });
    const count = (url: string) => api.fetch.mock.calls.filter((c) => c[0] === url).length;
    const before = [count("/api/settings/routing"), count("/api/settings/catalog")];
    await press(within(dialog).getByRole("button", { name: tr("models.refresh.button") }));
    await waitFor(() => expect([count("/api/settings/routing"), count("/api/settings/catalog")]).toEqual(before.map((n) => n + 1)));
    await press(within(dialog).getByRole("button", { name: tr("common.close") }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("yüklenemezse yeniden denenir", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    renderIn(<RoutingView />);
    expect((await screen.findByRole("alert")).textContent).toContain(tr("routing.loadFailed"));
    server();
    await press(screen.getByRole("button", { name: tr("common.retry") }));
    expect(screen.getByRole("heading", { level: 2, name: "Yazı" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("kayıt sürerken kilitlenir; reddedilen ya da ulaşmayan yazma söylenir ve ekran değişmez", async () => {
    const api = server();
    renderIn(<RoutingView initial={base()} />);
    let finish: (r: Response) => void = () => {};
    api.answer(() => new Promise<Response>((r) => (finish = r)));
    await press(paidSwitch());
    expect((paidSwitch() as HTMLButtonElement).disabled).toBe(true);
    await act(async () => finish(json({ error: "bozuk" }, 400)));
    expect(screen.getByRole("alert").textContent).toBe(tr("routing.saveFailed", { error: "bozuk" }));
    expect(screen.queryByRole("button", { name: tr("routing.undo") })).toBeNull();
    expect(screen.getByText(tr("routing.paid.mixed"))).toBeTruthy();
    api.answer(() => new Response("x", { status: 502 }));
    await change("image");
    await pick(detail("image"), tr("routing.main"), "local:img");
    expect(screen.getByRole("alert").textContent).toContain("502");
    expect(screen.queryByText(tr("routing.saved"))).toBeNull();
    // Geri alma da başarısız olursa "geri alındı" denmez; eski hâl kaybolmaz, yeniden denenebilir.
    api.answer();
    await press(paidSwitch());
    api.answer(() => json({}, 500));
    await press(screen.getByRole("button", { name: tr("routing.undo") }));
    expect(screen.queryByText(tr("routing.undone"))).toBeNull();
    api.answer();
    await press(screen.getByRole("button", { name: tr("routing.undo") }));
    expect(routingOf(api.puts)).toEqual(base().routing);
    expect(screen.getByText(tr("routing.undone"))).toBeTruthy();
  });

  it("toplu atamanın yalnız yarısı yazılırsa söyler ve eskisine döndürmeyi önerir", async () => {
    const api = server();
    renderIn(<RoutingView initial={base()} />);
    await press(screen.getByRole("button", { name: "Yazı: hepsine aynı modeli ver" }));
    await pick(screen.getByRole("dialog"), tr("routing.assign.model"), "claude-opus-5-5");
    api.answer(() => {
      // İlk yazma (sıra) geçer, ikincisi (alt iş seçimleri) düşer.
      api.answer(() => json({}, 500));
      return json({ ...api.state, routing: api.puts.at(-1)!.body });
    });
    await press(within(screen.getByRole("dialog")).getByRole("button", { name: tr("routing.assign.apply") }));
    expect(screen.getByRole("alert").textContent).toContain("500");
    expect(screen.getByText(tr("routing.partial"))).toBeTruthy();
    api.answer();
    await press(screen.getByRole("button", { name: tr("routing.undo") }));
    expect(api.puts.slice(-2)).toEqual([{ url: "/api/settings/routing", body: base().routing }, { url: "/api/settings/models", body: base().roleModels }]);
  });

  it("başka yerde değişen ayarın üstüne yazmaz: güncel ayarı yükler ve değişikliğin kaydedilmediğini söyler", async () => {
    const api = server();
    renderIn(<RoutingView />);
    await screen.findByRole("heading", { level: 2, name: "Yazı" });
    api.elsewhere((data) => { data.routing = setAllPaid(data.routing, false); });
    const saved = structuredClone(api.state.routing);
    await change("image");
    await pick(detail("image"), tr("routing.main"), "local:img");
    expect(screen.getByRole("alert").textContent).toBe(tr("routing.stale"));
    expect(screen.queryByText(tr("routing.saved"))).toBeNull();
    expect(screen.queryByRole("button", { name: tr("routing.undo") })).toBeNull();
    expect(api.state.routing).toEqual(saved);
    // Ekran güncel ayardadır: yeniden yapılan değişiklik yazılır.
    expect(paidSwitch().getAttribute("aria-checked")).toBe("false");
    expect(screen.queryByText(tr("routing.paid.mixed"))).toBeNull();
    await pick(detail("image"), tr("routing.main"), "local:img");
    expect(screen.getByText(tr("routing.saved"))).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(api.state.routing.tasks.speech!.allowPaidFallback).toBe(false);
  });

  it("geri alma, yazdığı sürümü taşır: ekran sonradan yenilense de başkasının yazdığını geri almaz", async () => {
    const api = server();
    renderIn(<RoutingView />);
    await screen.findByRole("heading", { level: 2, name: "Yazı" });
    await press(paidSwitch());
    api.elsewhere((data) => { data.routing = setAllPaid(data.routing, true); });
    const saved = structuredClone(api.state.routing);
    // Liste yenilemesi ekranı güncel sürüme getirir; bildirimdeki geri alma eski yazımın sürümünü taşır.
    await press(screen.getByRole("button", { name: tr("routing.all") }));
    const dialog = screen.getByRole("dialog", { name: tr("routing.all.title") });
    await press(within(dialog).getByRole("button", { name: tr("models.refresh.button") }));
    await waitFor(() => expect(paidSwitch().getAttribute("aria-checked")).toBe("true"));
    await press(within(dialog).getByRole("button", { name: tr("common.close") }));
    await press(screen.getByRole("button", { name: tr("routing.undo") }));
    expect(api.state.routing).toEqual(saved);
    expect(screen.getByRole("alert").textContent).toBe(tr("routing.stale"));
    expect(screen.queryByText(tr("routing.undone"))).toBeNull();
    expect(screen.queryByRole("button", { name: tr("routing.undo") })).toBeNull();
  });

  it("toplu atamanın ikinci yarısı başka yerde değişmişse onu yazmaz; yalnız yazılan sıra geri alınır", async () => {
    const api = server();
    renderIn(<RoutingView initial={base()} />);
    await press(screen.getByRole("button", { name: "Yazı: hepsine aynı modeli ver" }));
    await pick(screen.getByRole("dialog"), tr("routing.assign.model"), "claude-opus-5-5");
    api.answer(() => {
      // Sıra yazıldı; alt iş seçimleri bu arada başka yerde değişti.
      api.answer();
      api.state.revision = "r2";
      api.state.routing = api.puts.at(-1)!.body as RoutingSettings;
      api.state.roleModels = { "scene-critic": "claude-haiku-5-5" };
      api.state.roleRevision = "m2";
      return json(api.state);
    });
    await press(within(screen.getByRole("dialog")).getByRole("button", { name: tr("routing.assign.apply") }));
    expect(screen.getByRole("alert").textContent).toBe(tr("routing.stale.partial"));
    expect(screen.getByText(tr("routing.partial"))).toBeTruthy();
    await press(screen.getByRole("button", { name: tr("routing.undo") }));
    expect(api.puts.at(-1)).toEqual({ url: "/api/settings/routing", body: base().routing });
    expect(api.state.roleModels).toEqual({ "scene-critic": "claude-haiku-5-5" });
  });

  it("çakışmadan sonra güncel ayar yüklenemezse yüklendi demez", async () => {
    const api = server();
    renderIn(<RoutingView initial={base()} />);
    api.answer(() => {
      api.fetch.mockImplementation(async () => { throw new Error("offline"); });
      return json({ error: "eski" }, 409);
    });
    await press(paidSwitch());
    expect(screen.getAllByRole("alert").map((a) => a.textContent)).toEqual([expect.stringContaining(tr("routing.loadFailed")), tr("routing.stale.unloaded")]);
  });

  it("İngilizce arayüzde aynı ekran; bildirim süresi dolunca kalkar", async () => {
    server();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderIn(<RoutingView initial={base()} />, "en");
    expect(screen.getByRole("heading", { level: 1, name: "Task models" })).toBeTruthy();
    expect(screen.getByRole("switch", { name: en("routing.paid") })).toBeTruthy();
    await press(screen.getByRole("switch"));
    expect(screen.getByRole("button", { name: en("routing.undo") })).toBeTruthy();
    await act(async () => void vi.advanceTimersByTime(9000));
    expect(screen.queryByRole("button", { name: en("routing.undo") })).toBeNull();
    vi.useRealTimers();
  });
});

describe("Görev modelleri hesapları", () => {
  it("anahtar durumu ve sıra yazma: izin eskisinden, yeni sırada anahtardan gelir", () => {
    const off: RoutingSettings = { tasks: {} };
    expect(paidState(off)).toBe("off");
    const on = setAllPaid(off, true);
    expect(paidState(on)).toBe("on");
    expect(paidChanges(off, true)).toBe(5);
    expect(setAllPaid(on, false)).toEqual(off);
    // Anahtar açıkken yazılan yeni sıra ücretli yedeğe izinlidir; medya sırası kaldırılınca izin otomatikte kalır.
    expect(setOrder(on, task("story"), ["a"]).tasks.story).toEqual({ models: ["a"], allowPaidFallback: true });
    const ordered = setOrder(on, task("image"), ["a"]);
    expect(ordered.tasks.image).toEqual({ models: ["a"], allowPaidFallback: true });
    expect(setOrder(ordered, task("image"), []).tasks.image).toEqual({ models: [], allowPaidFallback: false, autoPaidFallback: true });
    expect(setOrder(off, task("image"), ["a"]).tasks.image).toEqual({ models: ["a"], allowPaidFallback: false });
    expect(setOrder(on, task("story"), []).tasks.story).toBeUndefined();
  });

  it("toplu atama aynı modeli ikinci kez yedekte bırakmaz; sırası değişmeyene dokunmaz", () => {
    const data = base();
    data.roleModels = {};
    const out = assignGroup(data, "text", "claude-haiku-5-5");
    expect(out.routing.tasks.story!.models).toEqual(["claude-haiku-5-5", "openai:cloud:big"]);
    expect(out.skipped).toEqual([]);
    expect(out.orders).toBe(1);
    expect(assignGroup({ ...data, routing: out.routing }, "text", "claude-haiku-5-5").orders).toBe(0);
    expect(assignGroup(data, "media", "fal:img").skipped).toEqual(["image-ref", "speech", "transcribe", "clip"]);
  });

  it("listede olmayan kayıtların adı kimliğinden okunur", () => {
    const data = base();
    const own = { "local:say": "Ses" };
    expect(modelLabel(data, task("story"), "openai:gone:m", own)).toBe("m (gone)");
    expect(modelLabel(data, task("story"), "claude-old-1", own)).toBe("claude-old-1");
    expect(modelLabel(data, task("story"), "bozuk", own)).toBe("bozuk");
    expect(modelLabel(data, task("speech"), "local:say", own)).toBe("Ses");
    expect(modelLabel(data, task("clip"), "fal:kling", own)).toBe("kling (fal.ai)");
    // Adı bir şey söylemeyen model servisiyle anılır.
    expect(modelLabel(data, task("speech"), "elevenlabs:tts", own)).toBe("ElevenLabs");
    expect(modelLabel(data, task("image"), "cli-image:codex", own)).toBe("Codex CLI");
    expect(markOf(data, task("clip"), "fal:kling", true, ["a"])).toBe("offline");
    expect(markOf(data, task("image"), "local:img", false, ["a"])).toBeUndefined();
    delete data.mediaOptions.clip;
    expect(markOf(data, task("clip"), "fal:kling", false)).toBe("offline");
    // Bağlı olmayan ana model ücretli veya fiyatı bilinmeyen yedeği etkinleştirmez.
    const paid = "openai:cloud:big";
    expect(markOf(data, task("story"), paid, false, ["acp:gone:x", "claude-old-1"])).toBe("blocked");
    expect(markOf(data, task("story"), paid, false, ["acp:gone:x"])).toBe("blocked");
    expect(markOf(data, task("story"), paid, true, ["acp:gone:x"])).toBe("paid");
    expect(markOf(data, task("story"), "openai:omni:gpt", false, ["acp:gone:x"])).toBe("unknownBlocked");
    expect(markOf(data, task("story"), "openai:omni:gpt", true, ["acp:gone:x"])).toBe("unknown");
    // Resim okuyamayan bağlı model çalışmada listeden düşmez: ardındaki yedek hâlâ yedektir.
    expect(markOf(data, task("cast"), paid, false, ["acp:agy:g1"])).toBe("blocked");
    expect(markOf(data, task("image"), "fal:img", false, ["codex:gone"])).toBe("blocked");
    const unknown = data.mediaOptions.image!.find((o) => o.billing === "unknown")!.id;
    expect(markOf(data, task("image"), unknown, false, ["codex:gone"])).toBe("unknownBlocked");
    expect(markOf(data, task("image"), unknown, false)).toBe("unknown");
    expect(markOf(data, task("image"), unknown, true, ["codex:gone"])).toBe("unknown");
  });
});
