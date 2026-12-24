// Reddedilen karakter çizimi: sayfa verisi, /api/characters/drawings, İşler/akış kartları ve silme.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CHARACTER_BANK_ID } from "@ys/pipeline/light";
import { lastChild, resetStudio, spawn } from "./fakes.ts";

vi.mock("server-only", () => ({}));
vi.mock("../../src/lib/locale", () => ({ getI18n: async () => ({ locale: "tr" }), getLocale: async () => "tr" }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
vi.mock("node:child_process", async (orig) => ({ ...(await orig<object>()), spawn: (await import("./fakes.ts")).spawn }));
vi.mock("@ys/media-gateway", async (orig) => ({
  ...(await orig<object>()),
  createProvidersFromEnv: (await import("./fakes.ts")).createProvidersFromEnv,
}));

await vi.hoisted(async () => {
  const { tempRoot } = await import("./fakes.ts");
  process.env.YS_ROOT = tempRoot();
  delete process.env.STORE;
  delete process.env.LEDGER;
});

const server = await import("../../src/lib/server.ts");
const hubLib = await import("../../src/lib/jobs-hub.ts");
const hubRoute = await import("../../src/app/api/jobs/hub/route.ts");
const route = await import("../../src/app/api/characters/drawings/[id]/route.ts");
const screen = await import("../../src/lib/drawing-screen.ts");
const reasons = await import("../../src/lib/drawing-reasons.ts");
const { bankJobHref } = await import("../../src/lib/bank-job-link.ts");
const { translator } = await import("../../src/lib/i18n.ts");
const { loadStudioFeed } = await import("../../src/lib/studio-feed.ts");
const DrawingPage = (await import("../../src/app/characters/drawing/[drawingId]/page.tsx")).default;
const logsRoute = await import("../../src/app/api/jobs/logs/route.ts");
const CharactersPage = (await import("../../src/app/characters/page.tsx")).default;

const DIR = "library/vector/character/";
const hex = (c: string) => c.repeat(32);
const NOW = Date.parse("2026-12-24T12:00:00.000Z");
const t = translator("tr");

const put = (key: string, value: unknown) =>
  server.store().put(key, new TextEncoder().encode(typeof value === "string" ? value : JSON.stringify(value)), "application/json");
const check = (extra: object = {}) => ({ kind: "character", name: "x", guess: "a man", recognizable: 8, limbs: 5, passed: false, defects: ["arms"], attempts: 3, sources: [], refs: [], ...extra });
async function drawing(id: string, name: string, extra: object = {}) {
  await put(`${DIR}${id}.rejected.svg`, "<svg/>");
  await put(`${DIR}${id}.rejected.svg.json`, { realHeight: 1.7, identity: { name, description: `${name} tarifi`, pack: "flat-explainer", artStyle: "a", lineStyle: "outline", episodes: [] }, ...extra });
}
const saved = (at: string, extra: object = {}) => ({ check: check(), draw: { at, notes: ["kolları düzelt"], ...extra } });

const post = async (id: string, body: unknown) => {
  const res = await route.POST(
    new Request(`http://localhost:3100/api/characters/drawings/${id}`, { method: "POST", headers: { "content-type": "application/json", "accept-language": "tr" }, body: typeof body === "string" ? body : JSON.stringify(body) }),
    { params: Promise.resolve({ id }) },
  );
  return { status: res.status, body: await res.json() };
};
const hub = async () => {
  hubLib.resetJobsHubCache();
  return (await hubLib.loadJobsHub("tr", "all", Date.now())).items;
};

describe("reddedilen karakter çizimi", () => {
  beforeEach(async () => {
    resetStudio();
    hubLib.resetJobsHubCache();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    for (const key of await server.store().list(DIR)) await server.store().delete(key);
  });
  afterEach(() => { vi.useRealTimers(); });

  it("sayfa verisi: resim sürümlü adresle gelir, eski kayıtta neden yoktur, olmayan çizim 404'tür", async () => {
    await drawing(hex("a"), "Evliya", saved("2026-12-24T10:00:00.000Z"));
    expect(await screen.loadDrawing(hex("a"))).toMatchObject({
      name: "Evliya",
      description: "Evliya tarifi",
      picture: `/api/assets/${DIR}${hex("a")}.rejected.svg?v=2026-12-24T10%3A00%3A00.000Z`,
      accepted: false,
      characterHref: `/characters/${hex("a")}`,
      check: { limbs: 5 },
      notes: ["kolları düzelt"],
      fixing: false,
      fixFailed: false,
    });
    await drawing(hex("b"), "Eski");
    const legacy = await screen.loadDrawing(hex("b"));
    expect(legacy).toMatchObject({ check: null, notes: [] });
    expect(screen.drawingPicture({ id: hex("b"), svgKey: "k", accepted: false })).toBe("/api/assets/k?v=0");
    expect(await screen.loadDrawing("../x")).toBeNull();
    const page = await DrawingPage({ params: Promise.resolve({ drawingId: hex("a") }) });
    expect((page.props as { data: { name: string } }).data.name).toBe("Evliya");
    await expect(DrawingPage({ params: Promise.resolve({ drawingId: hex("9") }) })).rejects.toThrow("NOT_FOUND");
  });

  it("puanlar ve kart cümlesi: yalnız eşiğin altındaki ölçüler sayılır", () => {
    expect(reasons.drawingScores(check() as never).map(({ kind, score, min }) => [kind, score, min])).toEqual([["recognizable", 8, 7], ["limbs", 5, 7]]);
    expect(reasons.drawingScores(check({ fidelity: 3, limbs: undefined }) as never).map(({ kind }) => kind)).toEqual(["recognizable", "fidelity"]);
    expect(reasons.drawingSentence(t, check() as never)).toBe(t("drawing.hub.reasons", { reasons: t("drawing.reason.limbs") }));
    expect(reasons.drawingSentence(t, check({ limbs: 9 }) as never)).toBe(t("drawing.hub.rejected"));
    expect(reasons.drawingSentence(t, undefined)).toBe(t("drawing.hub.rejected"));
  });

  it("kabul: çizim bankaya girer, sayfa karaktere bağlanır", async () => {
    await drawing(hex("a"), "Evliya", saved("2026-12-24T10:00:00.000Z", { characterId: "evliya" }));
    expect(await post(hex("a"), { action: "accept" })).toEqual({ status: 200, body: { ok: true } });
    expect(await server.store().list(DIR)).toContain(`${DIR}${hex("a")}.svg`);
    expect(await screen.loadDrawing(hex("a"))).toMatchObject({ accepted: true, characterHref: "/characters/evliya", picture: expect.stringContaining(`${DIR}${hex("a")}.svg?v=`) });
    expect((await hub()).some((item) => item.id === `drawing-${hex("a")}`)).toBe(false);
  });

  it("istek doğrulaması: bozuk gövde, bilinmeyen eylem, olmayan ve bankadaki çizim", async () => {
    expect((await post(hex("a"), "{bozuk")).status).toBe(400);
    expect((await post(hex("a"), { action: "sil" })).status).toBe(400);
    expect((await post(hex("9"), { action: "accept" })).status).toBe(404);
    expect((await post(hex("9"), { action: "fix" })).status).toBe(404);
    await drawing(hex("a"), "Evliya", saved("2026-12-24T10:00:00.000Z"));
    const broken = vi.spyOn(server.store(), "put").mockRejectedValueOnce(new Error("disk dolu"));
    expect((await post(hex("a"), { action: "accept" })).status).toBe(409);
    broken.mockRestore();
    await post(hex("a"), { action: "accept" });
    expect((await post(hex("a"), { action: "fix" })).status).toBe(409);
  });

  it("notla düzelt: CLI işi başlar; sürerken kabul ve silme reddedilir, kart tek olur", async () => {
    await drawing(hex("a"), "Evliya", saved("2026-12-24T10:00:00.000Z"));
    const started = await post(hex("a"), { action: "fix", note: "kollar" });
    expect(started.status).toBe(200);
    expect(spawn.mock.calls.at(-1)![1]).toEqual(expect.arrayContaining(["bank", "fix", hex("a"), "--note=kollar"]));
    expect(screen.drawingBusy(hex("a"))).toBe(true);
    expect(screen.drawingBusy(hex("b"))).toBe(false);
    expect(await screen.loadDrawing(hex("a"))).toMatchObject({ fixing: true, fixFailed: false });
    expect((await post(hex("a"), { action: "accept" })).status).toBe(409);
    const items = await hub();
    expect(items.filter((item) => item.kind === "character")).toEqual([expect.objectContaining({ id: CHARACTER_BANK_ID, status: "running", title: "Evliya", href: `/characters/drawing/${hex("a")}` })]);
    lastChild().emit("close", 1);
    expect(await screen.loadDrawing(hex("a"))).toMatchObject({ fixing: false, fixFailed: true });
  });

  it("kalıcı kart silinir; listelendikten sonra düzeltmesi başlayan çizim silinmez", async () => {
    await drawing(hex("a"), "Evliya", saved("2026-12-24T10:00:00.000Z"));
    await drawing(hex("b"), "Öteki", saved("2026-12-24T09:00:00.000Z"));
    const original = server.store().delete.bind(server.store());
    let started = false;
    const spy = vi.spyOn(server.store(), "delete").mockImplementation(async (key: string) => {
      if (!started && key.includes(hex("b"))) {
        started = true;
        await server.startJob(CHARACTER_BANK_ID, "job.bankFix", ["bank", "fix", hex("a")]);
      }
      return original(key);
    });
    const res = await hubRoute.DELETE(new Request("http://localhost:3100/api/jobs/hub", { method: "DELETE", headers: { "content-type": "application/json", "accept-language": "tr" }, body: JSON.stringify({ items: [{ id: `drawing-${hex("b")}` }, { id: `drawing-${hex("a")}` }] }) }));
    expect((await res.json()).results).toEqual([{ id: `drawing-${hex("b")}`, ok: true }, { id: `drawing-${hex("a")}`, ok: false, error: "Önce çalışan iş bitmeli", title: "Evliya" }]);
    spy.mockRestore();
    const left = await server.store().list(DIR);
    expect(left.some((key) => key.includes(hex("b")))).toBe(false);
    expect(left.some((key) => key.includes(hex("a")))).toBe(true);
  });

  it("kalıcı kart: resim, neden cümlesi ve sayfa bağlantısı; akışta resim taşınır", async () => {
    await drawing(hex("a"), "Evliya", saved("2026-12-24T10:00:00.000Z"));
    await drawing(hex("b"), "Eski");
    const items = await hub();
    expect(items.find((item) => item.id === `drawing-${hex("a")}`)).toMatchObject({
      status: "error",
      kind: "character",
      title: "Evliya",
      error: t("drawing.hub.reasons", { reasons: t("drawing.reason.limbs") }),
      at: "2026-12-24T10:00:00.000Z",
      href: `/characters/drawing/${hex("a")}`,
      picture: expect.stringContaining(`${DIR}${hex("a")}.rejected.svg?v=`),
    });
    expect(items.find((item) => item.id === `drawing-${hex("b")}`)).toMatchObject({ error: t("drawing.hub.rejected"), at: expect.stringMatching(/^\d{4}-/) });
    // Dosya zamanını bilmeyen depoda eski kayıt en sona düşer.
    const modified = server.store().modifiedAt;
    server.store().modifiedAt = undefined;
    expect((await hub()).find((item) => item.id === `drawing-${hex("b")}`)).toMatchObject({ at: new Date(0).toISOString() });
    server.store().modifiedAt = modified;
    const feed = await loadStudioFeed("tr");
    expect(feed.items.find((item) => item.title === "Evliya")).toMatchObject({ picture: expect.stringContaining(".rejected.svg") });
  });

  it("başarısız işin kalıcı kaydı varsa genel hata kartı yinelenmez", async () => {
    server.startJob(CHARACTER_BANK_ID, "job.bankAdd", []);
    vi.setSystemTime(NOW + 1000);
    await drawing(hex("a"), "Evliya", saved(new Date(Date.now()).toISOString()));
    vi.setSystemTime(NOW + 2000);
    lastChild().emit("close", 1);
    expect((await hub()).filter((item) => item.kind === "character").map((item) => item.id)).toEqual([`drawing-${hex("a")}`]);
    // Başka bir işin eski kaydı genel kartı gizlemez.
    vi.setSystemTime(NOW + 3000);
    server.startJob(CHARACTER_BANK_ID, "job.bankAdd", []);
    lastChild().emit("close", 1);
    expect((await hub()).filter((item) => item.kind === "character").map((item) => item.id).sort()).toEqual([CHARACTER_BANK_ID, `drawing-${hex("a")}`].sort());
  });

  it("depo okunamazsa liste yine açılır", async () => {
    const original = server.store().list.bind(server.store());
    const list = vi.spyOn(server.store(), "list").mockImplementation(async (prefix: string) => {
      if (prefix.startsWith("library/vector/")) throw new Error("unreadable");
      return original(prefix);
    });
    await expect(hub()).resolves.toEqual(expect.any(Array));
    list.mockRestore();
  });

  it("reddedilen çizimin logu puanları ve kusurları yazar; iş çıktısı yoksa bunu söyler", async () => {
    await drawing(hex("a"), "Evliya", saved("2026-12-24T10:00:00.000Z"));
    await drawing(hex("b"), "Eski");
    const items = await hub();
    const line = (id: string) => items.find((item) => item.id === `drawing-${id}`)!.activity.map(({ msg }) => msg);
    expect(line(hex("a"))).toEqual([
      t("jobs.hub.drawing.gone"),
      expect.stringContaining(t("drawing.score.value", { score: 5, min: 7 })),
      t("jobs.hub.drawing.defect", { defect: "arms" }),
    ]);
    expect(line(hex("b"))).toEqual([t("jobs.hub.drawing.gone"), t("jobs.hub.drawing.legacy")]);
  });

  it("başarısız işin çıktısı ürettiği çizimin logunda durur; servis gövdesi atılır", async () => {
    server.startJob(CHARACTER_BANK_ID, "job.bankAdd", []);
    lastChild().stdout!.emit("data", Buffer.from('istek reddedildi HTTP 400 {"error":{"message":"gizli istem"}}\n'));
    vi.setSystemTime(NOW + 1000);
    await drawing(hex("a"), "Evliya", saved(new Date(Date.now()).toISOString()));
    vi.setSystemTime(NOW + 2000);
    lastChild().emit("close", 1);
    const lines = (await hub()).find((item) => item.id === `drawing-${hex("a")}`)!.activity.map(({ msg }) => msg);
    expect(lines[0]).toBe("istek reddedildi HTTP 400 …");
    expect(lines.join("\n")).not.toContain("gizli istem");
    expect(lines).not.toContain(t("jobs.hub.drawing.gone"));
  });

  it("süren çizim kartı yeni karakterin adını taşır", async () => {
    server.startJob(CHARACTER_BANK_ID, "job.bankAdd", ["bank", "add", "--name", "Mina", "--desc", "Mavi ceket", "--pack", "flat-explainer", "--line", "flat", "--role", "sunucu"]);
    expect((await hub()).find((item) => item.id === CHARACTER_BANK_ID)).toMatchObject({ title: "Mina" });
  });

  it("çizim kartının logu 404 vermez; indirilir, hata süzgeci çalışır, silinmiş kart 404", async () => {
    await drawing(hex("a"), "Evliya", saved("2026-12-24T10:00:00.000Z"));
    hubLib.resetJobsHubCache();
    const get = (query: string) => logsRoute.GET(new Request(`http://localhost:3100/api/jobs/logs${query}`, { headers: { "accept-language": "tr" } }));
    const all = await (await get(`?job=drawing-${hex("a")}`)).json();
    expect(all).toMatchObject({ id: `drawing-${hex("a")}`, attempts: null });
    expect(all.activity).toHaveLength(3);
    const errors = await (await get(`?job=drawing-${hex("a")}&errors=1`)).json();
    expect(errors.activity.map(({ level }: { level: string }) => level)).not.toContain("info");
    const file = await get(`?job=drawing-${hex("a")}&download=1&tz=UTC`);
    expect(file.headers.get("content-disposition")).toContain(`filename="job-drawing-${hex("a")}.log"`);
    expect(await file.text()).toContain("arms");
    expect((await get(`?job=drawing-${hex("9")}`)).status).toBe(404);
  });

  it("Karakterler sayfası geçemeyen çizimleri ayrı verir; depo okunamazsa boş", async () => {
    await drawing(hex("a"), "Evliya", saved("2026-12-24T10:00:00.000Z"));
    const page = () => CharactersPage({ searchParams: Promise.resolve({}) }) as Promise<{ props: { rejected: object[] } }>;
    expect((await page()).props.rejected).toEqual([
      { id: hex("a"), name: "Evliya", href: `/characters/drawing/${hex("a")}`, picture: expect.stringContaining(".rejected.svg"), reason: t("drawing.hub.reasons", { reasons: t("drawing.reason.limbs") }) },
    ]);
    // İsteği olmayan eski kayıtta dosya zamanı sorulur; depo orada hata verirse liste boş kalır, sayfa açılır.
    await drawing(hex("b"), "Eski");
    const modified = server.store().modifiedAt;
    server.store().modifiedAt = async () => {
      throw new Error("unreadable");
    };
    expect((await page()).props.rejected).toEqual([]);
    server.store().modifiedAt = modified;
  });

  it("bağlantı: düzeltme işi çizimin sayfasına gider", () => {
    expect(bankJobHref({ drawing: hex("a") })).toBe(`/characters/drawing/${hex("a")}`);
  });
});
