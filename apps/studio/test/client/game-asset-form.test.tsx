// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GameAssetForm } from "../../src/app/game-asset-form.tsx";
import { json, renderIn, tr, identityCard } from "./fixtures.tsx";

const router = { push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); router.push.mockReset(); window.history.replaceState(null, "", "/"); });

const baseWork = { id: "w1", projectId: "p1", done: {}, approved: {}, input: {}, items: [] };

describe("game asset form", () => {
  it("prefills the original game asset input and project while leaving the picker visible", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url === "/api/projects"
      ? json({ projects: [{ id: "p1", name: "Sprites" }] }) : url === "/api/characters/studio" ? json({ characters: [{ id: "mira", name: "Mira", identityCard: identityCard("ready") }] }) : json({ providers: [], unavailable: [] })));
    renderIn(<GameAssetForm initialProjectId="p1" initialInput={{ assetType: "item", count: 2, maxCostMicroUsd: 500000, atlasSize: 1024, padding: 4, extrude: 1, names: ["Potion", "Key"], description: "Inventory items", styleDescription: "Pixel art", backgroundColor: "#112233", characterIds: ["mira"] }} />);
    await screen.findByRole("option", { name: "Sprites" });
    await waitFor(() => expect((screen.getByLabelText("Proje") as HTMLSelectElement).value).toBe("p1"));
    expect((screen.getByLabelText("Varlık adları (satır başına bir tane)") as HTMLTextAreaElement).value).toBe("Potion\nKey");
    expect((screen.getByLabelText("Set açıklaması") as HTMLTextAreaElement).value).toBe("Inventory items");
    expect((screen.getByLabelText("Atlas sayfa boyutu (px)") as HTMLInputElement).value).toBe("1024");
    await waitFor(() => expect((screen.getByLabelText("Stil tarifi") as HTMLTextAreaElement).value).toBe("Pixel art"));
    expect((screen.getByLabelText("Mira") as HTMLInputElement).checked).toBe(true);
    expect(screen.getByLabelText("Medya sağlayıcısı / modeli")).toBeTruthy();
  });

  it("uses project style defaults with a legacy single character reference", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url === "/api/projects" ? json({ projects: [{ id: "p1", name: "Sprites", defaultStylePackId: "flat-explainer" }] }) : json({ characters: [{ id: "mira", name: "Mira", identityCard: identityCard("ready") }] })));
    renderIn(<GameAssetForm initialProjectId="p1" initialInput={{ characterId: "mira" }} />);
    await screen.findByRole("option", { name: "Sprites" });
    await waitFor(() => expect((screen.getByLabelText("Mira") as HTMLInputElement).checked).toBe(true));
    expect((screen.getByLabelText("Stil tarifi") as HTMLTextAreaElement).value).toContain("bold flat geometric");
  });

  it("never writes a project's own style into the style lock", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url === "/api/projects" ? json({ projects: [{ id: "p1", name: "Sprites", defaultStylePackId: `custom:${"a".repeat(32)}` }, { id: "p2", name: "Other", defaultStylePackId: "flat-explainer" }] }) : json({ characters: [] })));
    renderIn(<GameAssetForm initialProjectId="p1" />);
    await screen.findByRole("option", { name: "Other" });
    fireEvent.change(screen.getByLabelText("Stil kaynağı"), { target: { value: "lock" } });
    const lock = () => (screen.getByLabelText("Onaylı stil kilidi kimliği") as HTMLInputElement).value;
    expect(lock()).toBe("");
    fireEvent.change(screen.getByLabelText("Proje"), { target: { value: "p2" } });
    expect(lock()).toBe("flat-explainer");
    fireEvent.change(screen.getByLabelText("Proje"), { target: { value: "p1" } });
    expect(lock()).toBe("");
  });

  it("keeps the source style description when changing projects", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url === "/api/projects" ? json({ projects: [{ id: "p1", name: "Sprites" }, { id: "p2", name: "Other" }] }) : json({ characters: [] })));
    renderIn(<GameAssetForm initialProjectId="p1" initialInput={{ styleDescription: "Source style" }} />);
    await screen.findByRole("option", { name: "Other" });
    fireEvent.change(screen.getByLabelText("Proje"), { target: { value: "p2" } });
    expect((screen.getByLabelText("Stil tarifi") as HTMLTextAreaElement).value).toBe("Source style");
  });

  it("prefills the approved style lock mode", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url === "/api/projects" ? json({ projects: [{ id: "p1", name: "Sprites" }] }) : json({ characters: [] })));
    renderIn(<GameAssetForm initialInput={{ styleLockId: "flat-explainer" }} />);
    await waitFor(() => expect((screen.getByLabelText("Stil kaynağı") as HTMLSelectElement).value).toBe("lock"));
    expect((screen.getByLabelText("Onaylı stil kilidi kimliği") as HTMLInputElement).value).toBe("flat-explainer");
  });

  it("omits an empty metadata separator after a zero cost", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ projects: [], characters: [] })));
    renderIn(<GameAssetForm initialWork={{ ...baseWork, items: [{ index: 0, status: "done", providerId: "fake:image", paidImageCostMicroUsd: 0 }] }} />);
    expect(screen.getByText(/\$0\.0000 · Kullanılan: fake:image/)).toBeTruthy();
  });

  it("fiyatı bilinmeyen öğede tutar yazmaz", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ projects: [], characters: [] })));
    renderIn(<GameAssetForm initialWork={{ ...baseWork, items: [{ index: 0, status: "done", providerId: "omni:x", paidImageCostMicroUsd: 0, priceKnown: false }] }} />);
    expect(screen.getByText(new RegExp(`${tr("limit.unpriced")} · Kullanılan: omni:x`))).toBeTruthy();
    // Başlıktaki toplam da tutar yazmaz.
    expect(screen.getByText(`${tr("gameAsset.cost")}: ${tr("limit.unpriced")}`)).toBeTruthy();
    expect(document.body.textContent).not.toContain("$0");
  });

  it("shows localized load failures and handles empty project and character lists", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url === "/api/projects" ? json({ error: "offline" }, 500) : json({ characters: [] })));
    renderIn(<GameAssetForm />);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Oyun varlığı işi yüklenemedi."));
    cleanup();

    vi.stubGlobal("fetch", vi.fn(async () => { throw "offline"; }));
    renderIn(<GameAssetForm />);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Oyun varlığı işi yüklenemedi."));
    cleanup();

    vi.stubGlobal("fetch", vi.fn(async () => json({})));
    renderIn(<GameAssetForm />);
    await screen.findByRole("option", { name: "Projesiz" });
    await waitFor(() => expect((screen.getByRole("button", { name: "Oluştur" }) as HTMLButtonElement).disabled).toBe(false));
    expect(screen.queryByRole("alert")).toBeNull();
    cleanup();

    vi.stubGlobal("fetch", vi.fn(async (url: string) => url === "/api/projects" ? json({ projects: [] }) : json({ error: "offline" }, 500)));
    renderIn(<GameAssetForm />);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Oyun varlığı işi yüklenemedi."));
  });

  it("creates a project inline and sends a game asset work, then shows the shared draft status", async () => {
    const created = { ...baseWork, projectId: "p2" };
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects" && init?.method === "POST") return json({ project: { id: "p2", name: "New project" } }, 201);
      if (url === "/api/projects") return json({ projects: [] });
      if (url === "/api/characters/studio") return json({ characters: [] });
      if (url.startsWith("/api/model-options")) return json({ providers: [{ id: "fake:image", local: false, billing: "paid", price: { unit: "per_output", usd: 0.02 }, verified: true }], unavailable: [] });
      if (url === "/api/projects/p2/works" && init?.method === "POST") return json({ work: created, job: { status: "done" } }, 201);
      return json({});
    });
    vi.stubGlobal("fetch", api);
    renderIn(<GameAssetForm />);
    fireEvent.click(await screen.findByRole("button", { name: "Yeni proje" }));
    await screen.findByLabelText("Proje adı");
    fireEvent.change(screen.getByLabelText("Proje adı"), { target: { value: "New project" } });
    fireEvent.click(screen.getByRole("button", { name: "Proje oluştur" }));
    await screen.findByLabelText("Proje");
    fireEvent.change(await screen.findByLabelText("Medya sağlayıcısı / modeli"), { target: { value: "fake:image" } });
    await act(async () => fireEvent.submit(document.querySelector("form")!));
    expect(await screen.findByText("Taslak")).toBeTruthy();
    expect(api.mock.calls.some(([url]) => url === "/api/projects/p2/works")).toBe(true);
    const sent = JSON.parse(String(api.mock.calls.find(([url, init]) => url === "/api/projects/p2/works" && init?.method === "POST")?.[1]?.body));
    expect(sent.input.providerId).toBe("fake:image");
  });

  it.each(["projesiz", "silinmis-1"])("starts a game asset work without a project when the address says %s", async (wanted) => {
    window.history.replaceState(null, "", `/?project=${wanted}`);
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects/projesiz/works" && init?.method === "POST") return json({ work: { ...baseWork, projectId: "projesiz" }, job: { status: "done" } }, 201);
      return json({ projects: [{ id: "p1", name: "Icons" }], characters: [] });
    });
    vi.stubGlobal("fetch", api);
    renderIn(<GameAssetForm />);
    await screen.findByRole("option", { name: "Icons" });
    await act(async () => fireEvent.submit(document.querySelector("form")!));
    const sent = api.mock.calls.find(([url, init]) => url === "/api/projects/projesiz/works" && init?.method === "POST");
    expect(JSON.parse(String(sent?.[1]?.body)).input.projectId).toBe("projesiz");
    expect(router.push).toHaveBeenCalledWith("/projects/projesiz/works/w1?detail=1");
  });

  it("does not update state after its pending project request is unmounted", async () => {
    let resolveProjects!: (response: Response) => void;
    vi.stubGlobal("fetch", vi.fn((url: string) => url === "/api/projects" ? new Promise<Response>((resolve) => { resolveProjects = resolve; }) : Promise.resolve(json({ characters: [] }))));
    const rendered = renderIn(<GameAssetForm />);
    rendered.unmount();
    await act(async () => { resolveProjects(json({ projects: [] })); await Promise.resolve(); });
  });

  it("ignores a rejected project request after unmount", async () => {
    let rejectProjects!: (error: unknown) => void;
    vi.stubGlobal("fetch", vi.fn((url: string) => url === "/api/projects" ? new Promise<Response>((_resolve, reject) => { rejectProjects = reject; }) : Promise.resolve(json({ characters: [] }))));
    const rendered = renderIn(<GameAssetForm />);
    rendered.unmount();
    await act(async () => { rejectProjects("offline"); await Promise.resolve(); });
  });

  it("does not update project state when loading fails after unmount", async () => {
    let rejectProjects!: (error: unknown) => void;
    vi.stubGlobal("fetch", vi.fn((url: string) => url === "/api/projects" ? new Promise<Response>((_resolve, reject) => { rejectProjects = reject; }) : Promise.resolve(json({ characters: [] }))));
    const rendered = renderIn(<GameAssetForm />);
    rendered.unmount();
    await act(async () => { rejectProjects(new Error("offline")); await Promise.resolve(); });
  });

  it("shows saved work errors and handles retry responses without a work form", async () => {
    const saved = { ...baseWork, waitingFor: "review", lastError: { message: "provider stopped" }, items: [{ index: 0, status: "failed" as const, paidImageCostMicroUsd: 1 }] };
    let attempts = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [] });
      if (url === "/api/characters/studio") return json({ characters: [] });
      if (init?.method === "POST" && attempts++ > 0) throw "retry offline";
      return json({ error: "retry rejected" }, 409);
    }));
    renderIn(<GameAssetForm initialWork={saved} />);
    await waitFor(() => expect(screen.getByText("Son hata: provider stopped")).toBeTruthy());
    expect(screen.queryByRole("button", { name: "Oluştur" })).toBeNull();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Seçilenleri açıkça yeniden dene" })));
    await waitFor(() => expect(screen.getByText("retry rejected")).toBeTruthy());
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Seçilenleri açıkça yeniden dene" })));
    await waitFor(() => expect(screen.getByText("İş tamamlanamadı.")).toBeTruthy());
  });

  it("harcama onayı bekleyen iş tutarı sorar; onay görülen tutarla gider", async () => {
    const costRequest = { usd: 0.4, at: "x", spentUsd: 0, providerId: "fal:x", ceilingUsd: 0.5, unknownProviders: [] };
    const saved = { ...baseWork, waitingFor: "cost", costRequest };
    const api = vi.fn(async (_url: string, init?: RequestInit) => init?.method === "POST" ? json({ work: saved }) : json({ projects: [], characters: [] }));
    vi.stubGlobal("fetch", api);
    renderIn(<GameAssetForm initialWork={saved} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: tr("cost.approve.action") })));
    const sent = api.mock.calls.find(([, init]) => init?.method === "POST")!;
    expect(sent[0]).toBe("/api/projects/p1/works/w1");
    expect(JSON.parse(String(sent[1]!.body))).toEqual({ action: "approve-cost", usd: 0.4 });
    expect(screen.queryByRole("button", { name: tr("cost.approve.action") })).toBeNull();
  });

  it("shows approval failures and saved work pages without item records", async () => {
    const saved = { ...baseWork, waitingFor: "review", items: undefined };
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => init?.method === "POST" ? json({ error: "approval rejected" }, 409) : json({ projects: [], characters: [] })));
    renderIn(<GameAssetForm initialWork={saved} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Onayla" })));
    await waitFor(() => expect(screen.getByText("approval rejected")).toBeTruthy());
  });

  it("PR 63 incelemesi: iş başlığı tek adı olduğu gibi, hiç ad yoksa varsayılan başlığı gösterir", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ projects: [], characters: [] })));
    const one = renderIn(<GameAssetForm initialWork={{ ...baseWork, id: "w-one", input: { names: ["Tek"] } }} />);
    expect(screen.getByRole("heading", { name: "Tek" })).toBeTruthy();
    one.unmount();
    renderIn(<GameAssetForm initialWork={{ ...baseWork, id: "w-none", input: { names: [] } }} />);
    expect(screen.getByRole("heading", { name: tr("gameAsset.workTitle") })).toBeTruthy();
  });

  it("onay kaydedilince kırmızı hata değil durum notu gösterir; onay düğmesi öğelerin üstünde; başlıkta ham kimlik yok", async () => {
    const items = Array.from({ length: 3 }, (_, index) => ({ index, status: "review" as const, paidImageCostMicroUsd: 0 }));
    const saved = { ...baseWork, id: "w-raw-id-123", waitingFor: "review", items, input: { names: ["Kılıç", "Kalkan"] } };
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => init?.method === "POST" ? json({ work: saved }) : json({ projects: [], characters: [] })));
    renderIn(<GameAssetForm initialWork={saved} />);
    expect(screen.getByRole("heading", { name: "Kılıç +1" }).getAttribute("title")).toBe("w-raw-id-123");
    expect(screen.queryByText("w-raw-id-123")).toBeNull();
    const approve = screen.getByRole("button", { name: "Onayla" });
    const firstItem = screen.getAllByRole("heading", { level: 3 })[0]!;
    expect(approve.compareDocumentPosition(firstItem) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await act(async () => fireEvent.click(approve));
    const note = await screen.findByText("Onay kaydedildi; iş sürdürülüyor.");
    expect(note.getAttribute("role")).toBe("status");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("uses the localized approval fallback for non-Error failures", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") throw "offline";
      return json({ projects: [], characters: [] });
    }));
    renderIn(<GameAssetForm initialWork={{ ...baseWork, waitingFor: "review" }} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Onayla" })));
    await waitFor(() => expect(screen.getByText("İş tamamlanamadı.")).toBeTruthy());
  });

  it("continues polling a running job then displays a localized status failure", async () => {
    let polls = 0;
    const created = { ...baseWork, items: [] };
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Game" }] });
      if (url === "/api/settings/routing") return json({ tasks: [] });
      if (url === "/api/characters/studio") return json({ characters: [] });
      if (init?.method === "POST") return json({ work: created, job: { status: "running" } }, 201);
      polls++;
      return polls === 1 ? json({ work: created, job: { status: "running" } }) : json({}, 500);
    }));
    renderIn(<GameAssetForm />);
    await waitFor(() => expect(screen.getByLabelText("Proje")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Varlık adları (satır başına bir tane)"), { target: { value: "Potion" } });
    fireEvent.change(screen.getByLabelText("Stil tarifi"), { target: { value: "pixel" } });
    (screen.getByLabelText("Ücretli görsel tavanı (USD)") as HTMLInputElement).value = "1";
    await act(async () => fireEvent.submit(document.querySelector("form")!));
    await waitFor(() => expect(screen.getByText("Oyun varlığı işi yüklenemedi.")).toBeTruthy(), { timeout: 4000 });
    expect(polls).toBe(2);
  });

  it("converts non-Error polling failures to the localized fallback", async () => {
    const created = { ...baseWork, items: [] };
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Game" }] });
      if (url === "/api/characters/studio") return json({ characters: [] });
      if (init?.method === "POST") return json({ work: created, job: { status: "running" } }, 201);
      throw "status offline";
    }));
    renderIn(<GameAssetForm />);
    await waitFor(() => expect(screen.getByLabelText("Proje")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Varlık adları (satır başına bir tane)"), { target: { value: "Potion" } });
    fireEvent.change(screen.getByLabelText("Stil tarifi"), { target: { value: "pixel" } });
    (screen.getByLabelText("Ücretli görsel tavanı (USD)") as HTMLInputElement).value = "1";
    await act(async () => fireEvent.submit(document.querySelector("form")!));
    await waitFor(() => expect(screen.getByText("Oyun varlığı işi yüklenemedi.")).toBeTruthy());
  });

  it("shows the fallback when an accepted create response has no saved work", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Game" }] });
      if (url === "/api/characters/studio") return json({ characters: [] });
      return json({}, 201);
    }));
    renderIn(<GameAssetForm />);
    await waitFor(() => expect(screen.getByLabelText("Proje")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Varlık adları (satır başına bir tane)"), { target: { value: "Potion" } });
    fireEvent.change(screen.getByLabelText("Stil tarifi"), { target: { value: "pixel" } });
    (screen.getByLabelText("Ücretli görsel tavanı (USD)") as HTMLInputElement).value = "1";
    await act(async () => fireEvent.submit(document.querySelector("form")!));
    await waitFor(() => expect(screen.getByText("İş tamamlanamadı.")).toBeTruthy());
  });

  it("uses the localized fallback when create rejects with a non-Error value", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Game" }] });
      if (url === "/api/characters/studio") return json({ characters: [] });
      if (init?.method === "POST") throw "offline";
      return json({ error: "unexpected" }, 500);
    }));
    renderIn(<GameAssetForm />);
    await waitFor(() => expect(screen.getByLabelText("Proje")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Varlık adları (satır başına bir tane)"), { target: { value: "Potion" } });
    fireEvent.change(screen.getByLabelText("Stil tarifi"), { target: { value: "pixel" } });
    (screen.getByLabelText("Ücretli görsel tavanı (USD)") as HTMLInputElement).value = "1";
    await act(async () => fireEvent.submit(document.querySelector("form")!));
    await waitFor(() => expect(screen.getByText("İş tamamlanamadı.")).toBeTruthy());
  });

  it("stops the poll without updating state when the work page is unmounted", async () => {
    const created = { ...baseWork, items: [] };
    let resolvePoll!: (response: Response) => void;
    let pollStarted = false;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
      if (url === "/api/projects") return Promise.resolve(json({ projects: [{ id: "p1", name: "Game" }] }));
      if (url === "/api/characters/studio") return Promise.resolve(json({ characters: [] }));
      if (init?.method === "POST") return Promise.resolve(json({ work: created, job: { status: "running" } }, 201));
      pollStarted = true;
      return new Promise<Response>((resolve) => { resolvePoll = resolve; });
    }));
    const rendered = renderIn(<GameAssetForm />);
    await waitFor(() => expect(screen.getByLabelText("Proje")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Varlık adları (satır başına bir tane)"), { target: { value: "Potion" } });
    fireEvent.change(screen.getByLabelText("Stil tarifi"), { target: { value: "pixel" } });
    (screen.getByLabelText("Ücretli görsel tavanı (USD)") as HTMLInputElement).value = "1";
    await act(async () => fireEvent.submit(document.querySelector("form")!));
    await waitFor(() => expect(pollStarted).toBe(true), { timeout: 2000 });
    rendered.unmount();
    await act(async () => { resolvePoll(json({ work: created, job: { status: "running" } })); await Promise.resolve(); });
  });

  it("does not report a rejected poll after the work page is unmounted", async () => {
    const created = { ...baseWork, items: [] };
    let rejectPoll!: (error: unknown) => void;
    let pollStarted = false;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
      if (url === "/api/projects") return Promise.resolve(json({ projects: [{ id: "p1", name: "Game" }] }));
      if (url === "/api/characters/studio") return Promise.resolve(json({ characters: [] }));
      if (init?.method === "POST") return Promise.resolve(json({ work: created, job: { status: "running" } }, 201));
      pollStarted = true;
      return new Promise<Response>((_resolve, reject) => { rejectPoll = reject; });
    }));
    const rendered = renderIn(<GameAssetForm />);
    await waitFor(() => expect(screen.getByLabelText("Proje")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Varlık adları (satır başına bir tane)"), { target: { value: "Potion" } });
    fireEvent.change(screen.getByLabelText("Stil tarifi"), { target: { value: "pixel" } });
    (screen.getByLabelText("Ücretli görsel tavanı (USD)") as HTMLInputElement).value = "1";
    await act(async () => fireEvent.submit(document.querySelector("form")!));
    await waitFor(() => expect(pollStarted).toBe(true), { timeout: 2000 });
    rendered.unmount();
    await act(async () => { rejectPoll(new Error("offline")); await Promise.resolve(); });
  });

  it("PR 64 incelemesi: çift tık tek iş açar; hata olursa form yeniden gönderilebilir", async () => {
    let posts = 0;
    let fail = true;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Game" }] });
      if (url === "/api/characters/studio") return json({ characters: [] });
      if (url === "/api/projects/p1/works" && init?.method === "POST") { posts += 1; return fail ? json({ error: "kapalı" }, 500) : new Promise<Response>(() => undefined); }
      return json({});
    }));
    renderIn(<GameAssetForm />);
    await waitFor(() => expect((screen.getByLabelText("Proje") as HTMLSelectElement).value).toBe("p1"));
    fireEvent.change(screen.getByLabelText("Varlık adları (satır başına bir tane)"), { target: { value: "Potion" } });
    fireEvent.change(screen.getByLabelText("Stil tarifi"), { target: { value: "pixel" } });
    (screen.getByLabelText("Ücretli görsel tavanı (USD)") as HTMLInputElement).value = "1";
    await act(async () => fireEvent.submit(document.querySelector("form")!));
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    fail = false;
    const form = document.querySelector("form")!;
    await act(async () => { fireEvent.submit(form); fireEvent.submit(form); });
    expect(posts).toBe(2);
  });

  it("submits style-locked assets and asks for human approval after transparency review", async () => {
    const waiting = { ...baseWork, projectId: "p2", waitingFor: "review", items: [{ index: 0, status: "review", outputKey: "gallery/blobs/source.png", transparencyKey: "gallery/blobs/clean.png", transparencyIssues: ["halo"], paidImageCostMicroUsd: 2000 }] };
    const calls: [string, RequestInit?][] = [];
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push([url, init]);
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Other" }, { id: "p2", name: "Game", defaultStylePackId: "flat-explainer" }] });
      if (url === "/api/characters/studio") return json({ characters: [{ id: "hero", name: "Hero", identityCard: identityCard("ready") }] });
      if (url === "/api/projects/p2/works/w1" && init?.method === "POST") return json({ work: { ...waiting, waitingFor: undefined, approved: { review: "now" } } });
      if (url === "/api/projects/p2/works/w1") return json({ work: waiting, job: { status: "running" } });
      if (url === "/api/projects/p2/works" && init?.method === "POST") return json({ work: waiting, job: { status: "running" } }, 201);
      return json({ error: "unexpected" }, 500);
    });
    vi.stubGlobal("fetch", api);
    renderIn(<GameAssetForm />);
    await waitFor(() => expect(screen.getByLabelText("Proje")).toBeTruthy());
    await waitFor(() => expect(screen.getByRole("option", { name: "Game" })).toBeTruthy());
    expect((screen.getByLabelText("Atlas sayfa boyutu (px)") as HTMLInputElement).max).toBe("4096");
    await act(async () => fireEvent.change(screen.getByLabelText("Proje"), { target: { value: "p2" } }));
    await waitFor(() => expect((screen.getByLabelText("Proje") as HTMLSelectElement).value).toBe("p2"));
    fireEvent.change(screen.getByLabelText("Stil kaynağı"), { target: { value: "lock" } });
    expect((screen.getByLabelText("Onaylı stil kilidi kimliği") as HTMLInputElement).value).toBe("flat-explainer");
    fireEvent.change(screen.getByLabelText("Onaylı stil kilidi kimliği"), { target: { value: "clay-warm" } });
    fireEvent.change(screen.getByLabelText("Varlık adları (satır başına bir tane)"), { target: { value: "Potion" } });
    fireEvent.click(screen.getByLabelText("Hero"));
    (screen.getByLabelText("Ücretli görsel tavanı (USD)") as HTMLInputElement).value = "2";
    await act(async () => fireEvent.submit(document.querySelector("form")!));
    await waitFor(() => expect(screen.getByRole("button", { name: "Onayla" })).toBeTruthy());
    const create = calls.find(([url, init]) => url === "/api/projects/p2/works" && init?.method === "POST");
    expect(JSON.parse(String(create?.[1]?.body))).toMatchObject({ kind: "game-asset", input: { projectId: "p2", styleLockId: "clay-warm", characterId: "hero", names: ["Potion"], maxCostMicroUsd: 2_000_000 } });
    expect(screen.getByAltText("Beyaz zemin")).toBeTruthy();
    expect(screen.getByAltText("Koyu zemin")).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Onayla" })));
    await waitFor(() => expect(calls.some(([url, init]) => url === "/api/projects/p2/works" && init?.method === "POST" && JSON.parse(String(init.body)).workId === "w1")).toBe(true));
  });

  it("preselects multiple approved identity cards", async () => {
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Game" }] });
      if (url === "/api/characters/studio") return json({ characters: [{ id: "mina", name: "Mina", identityCard: identityCard("ready") }, { id: "ari", name: "Ari", identityCard: identityCard("ready") }, { id: "ali", name: "Ali", identityCard: identityCard("ready") }, { id: "eda", name: "Eda", identityCard: identityCard("ready") }, { id: "sena", name: "Sena", identityCard: identityCard("ready") }] });
      return json({ work: { ...baseWork, id: "w2" }, job: { status: "done" } }, 201);
    });
    window.history.replaceState(null, "", "/?project=p1&characterId=mina&characterId=ari&characterId=ali&characterId=eda");
    vi.stubGlobal("fetch", api);
    renderIn(<GameAssetForm />);
    expect(screen.getByText("Karakterler (önden görünümü olanlar, en çok 4)")).toBeTruthy();
    await waitFor(() => expect(screen.getByLabelText("Mina")).toBeTruthy());
    const mina = screen.getByLabelText("Mina") as HTMLInputElement;
    const sena = screen.getByLabelText("Sena") as HTMLInputElement;
    await waitFor(() => expect(mina.checked).toBe(true));
    expect((screen.getByLabelText("Ari") as HTMLInputElement).checked).toBe(true);
    expect(sena.disabled).toBe(true);
    fireEvent.click(mina);
    expect(mina.checked).toBe(false);
    expect(sena.disabled).toBe(false);
    expect(api.mock.calls.some(([url, init]) => url === "/api/projects/p1/works" && init?.method === "POST")).toBe(false);
  });

  it("preselects a character reference from the create route", async () => {
    window.history.replaceState(null, "", "/create/game-asset?project=p1&ref=mina");
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url === "/api/projects"
      ? json({ projects: [{ id: "p1", name: "Game" }] })
      : json({ characters: [{ id: "mina", name: "Mina", identityCard: identityCard("ready") }] })));
    renderIn(<GameAssetForm />);
    await waitFor(() => expect((screen.getByLabelText("Mina") as HTMLInputElement).checked).toBe(true));
  });

  it("requires explicit selection before retrying unknown items", async () => {
    const unknown = { ...baseWork, items: [{ index: 0, status: "unknown", paidImageCostMicroUsd: 0 }] };
    const calls: [string, RequestInit?][] = [];
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push([url, init]);
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Game" }] });
      if (url === "/api/characters/studio") return json({ characters: [] });
      if (url === "/api/projects/p1/works" && init?.method === "POST") return json({ work: unknown, job: { status: "running" } }, 201);
      if (url.endsWith("/w1")) return json({ work: unknown, job: { status: "error" } });
      return json({ work: unknown, job: { status: "running" } });
    });
    vi.stubGlobal("fetch", api);
    renderIn(<GameAssetForm />);
    await waitFor(() => expect(screen.getByLabelText("Proje")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Stil tarifi"), { target: { value: "pixel art" } });
    fireEvent.change(screen.getByLabelText("Varlık adları (satır başına bir tane)"), { target: { value: "Potion" } });
    (screen.getByLabelText("Ücretli görsel tavanı (USD)") as HTMLInputElement).value = "1";
    await act(async () => fireEvent.submit(document.querySelector("form")!));
    await waitFor(() => expect(screen.getByRole("button", { name: "Seçilenleri açıkça yeniden dene" })).toBeTruthy());
    await waitFor(() => expect((screen.getByRole("button", { name: "Seçilenleri açıkça yeniden dene" }) as HTMLButtonElement).disabled).toBe(false));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Seçilenleri açıkça yeniden dene" })));
    await waitFor(() => expect(calls.filter(([url, init]) => url === "/api/projects/p1/works" && init?.method === "POST").map(([, init]) => JSON.parse(String(init?.body)).retryItems)).toEqual([undefined, [0]]));
  });

  it("shows the approved atlas preview and separate download links", async () => {
    const saved = { ...baseWork, done: { export: "now" }, input: { atlasId: "stable-atlas" } };
    vi.stubGlobal("fetch", vi.fn(async () => json({ projects: [], characters: [] })));
    renderIn(<GameAssetForm initialWork={saved} />);
    expect(screen.getByAltText("Sprite atlası önizlemesi").getAttribute("src")).toBe("/api/projects/p1/works/w1/atlas/preview");
    expect(screen.getByRole("link", { name: "Manifesti indir" }).getAttribute("href")).toBe("/api/projects/p1/works/w1/atlas/manifest");
    expect(screen.getByRole("link", { name: "Sprite sheet indir" }).getAttribute("href")).toBe("/api/projects/p1/works/w1/atlas/sheet");
    expect(screen.getByRole("link", { name: "Önizlemeyi indir" }).getAttribute("href")).toBe("/api/projects/p1/works/w1/atlas/preview");
  });

  it("polls in-progress initialWork until it reaches review and renders unclipped cleaned previews", async () => {
    let polls = 0;
    const running = { ...baseWork, done: {}, items: [], lastError: { stage: "generate", message: "old failure", at: "t" } };
    const ready = {
      ...baseWork,
      done: { brief: "now", prompt: "now", generate: "now", transparency: "now" },
      waitingFor: "review",
      items: [{ index: 0, status: "review" as const, outputKey: "a/orig.png", transparencyKey: "a/clean.png", paidImageCostMicroUsd: 100 }],
    };
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url === "/api/projects") return json({ projects: [] });
      if (url === "/api/characters/studio") return json({ characters: [] });
      if (url === "/api/projects/p1/works/w1") {
        polls++;
        return json({ work: polls === 1 ? running : ready, job: polls === 1 ? { status: "running" } : null });
      }
      return json({}, 404);
    }));
    renderIn(<GameAssetForm initialWork={running} initialJob={{ status: "running", label: "job.gameAsset", log: [], startedAt: "2026-12-04T10:00:00.000Z" }} initialStatus={{ status: "error", stage: "generate" }} />);
    expect(screen.getByText("İş çalışıyor")).toBeTruthy();
    expect(screen.queryByText("Son hata: old failure")).toBeNull();
    await waitFor(() => expect(screen.getByRole("button", { name: "Onayla" })).toBeTruthy(), { timeout: 4000 });
    expect(polls).toBe(2);
    const white = screen.getByAltText("Beyaz zemin");
    const dark = screen.getByAltText("Koyu zemin");
    expect(white.className).toContain("h-28");
    expect(white.className).toContain("min-h-0");
    expect(white.className).toContain("object-contain");
    expect(dark.className).toContain("h-28");
    expect(dark.className).toContain("object-contain");
  });

  it("ignores a completed poll after the work page unmounts", async () => {
    vi.useFakeTimers();
    let resolveWork!: (response: Response) => void;
    vi.stubGlobal("fetch", vi.fn((url: string) => url === "/api/projects/p1/works/w1"
      ? new Promise<Response>((resolve) => { resolveWork = resolve; })
      : Promise.resolve(json({ projects: [], characters: [] }))));
    const view = renderIn(<GameAssetForm initialWork={{ ...baseWork, done: {}, items: [] }} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(700); });
    view.unmount();
    await act(async () => { resolveWork(json({ work: { ...baseWork, done: { export: "now" } }, job: null })); await Promise.resolve(); });
  });

  it("ignores a rejected poll after the work page unmounts", async () => {
    vi.useFakeTimers();
    let rejectWork!: (error: unknown) => void;
    vi.stubGlobal("fetch", vi.fn((url: string) => url === "/api/projects/p1/works/w1"
      ? new Promise<Response>((_, reject) => { rejectWork = reject; })
      : Promise.resolve(json({ projects: [], characters: [] }))));
    const view = renderIn(<GameAssetForm initialWork={{ ...baseWork, done: {}, items: [] }} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(700); });
    view.unmount();
    await act(async () => { rejectWork("offline"); await Promise.resolve(); });
  });

  it("shows stalled status when heartbeat expired and triggers onStarted via WorkFailureSummary retry", async () => {
    const stalled = { ...baseWork, done: {}, activeStage: "generate", heartbeatAt: "2020-01-01T00:00:00.000Z", items: [] };
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [] });
      if (url === "/api/characters/studio") return json({ characters: [] });
      if (url.endsWith("/works") && init?.method === "POST") return json({ work: { ...stalled, heartbeatAt: new Date().toISOString() }, job: { status: "running" } }, 200);
      return json({ work: stalled });
    });
    vi.stubGlobal("fetch", api);
    renderIn(<GameAssetForm initialWork={stalled} />);
    expect(screen.getAllByText(/takılmış olabilir/).length).toBeGreaterThan(0);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Yeniden dene" })); });
    await waitFor(() => expect(api.mock.calls.some(([u, init]) => String(u).endsWith("/works") && init?.method === "POST")).toBe(true));
  });

  it("PR 59 incelemesi: onaysız karakter listede nedeniyle durur, seçili kalmaz; proje değişince varsayılanlardan da elenir", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url === "/api/projects" ? json({ projects: [{ id: "p1", name: "Sprites", defaultCharacterIds: ["draft"] }, { id: "p2", name: "Other", defaultCharacterIds: ["draft", "mira"] }] }) : json({ characters: [{ id: "draft", name: "Taslak", identityCard: identityCard("draft") }, { id: "mira", name: "Mira", identityCard: identityCard("ready") }] })));
    renderIn(<GameAssetForm initialProjectId="p1" />);
    await screen.findByRole("option", { name: "Other" });
    await waitFor(() => expect(screen.getByRole("checkbox", { name: /Taslak/ })).toBeTruthy());
    expect((screen.getByRole("checkbox", { name: /Taslak/ }) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole("checkbox", { name: /Taslak/ }) as HTMLInputElement).checked).toBe(false);
    fireEvent.change(screen.getByLabelText("Proje"), { target: { value: "p2" } });
    expect((screen.getByLabelText("Mira") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole("checkbox", { name: /Taslak/ }) as HTMLInputElement).checked).toBe(false);
  });
});

describe("game asset form with an incomplete identity card", () => {
  it("allows a front-only draft character and shows the drift warning inline", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url === "/api/projects" ? json({ projects: [{ id: "p1", name: "Sprites" }] }) : url === "/api/characters/studio" ? json({ characters: [{ id: "evliya", name: "Evliya", identityCard: identityCard("draft", { front: "f" }) }, { id: "bos", name: "Boş", identityCard: null }] }) : json({ providers: [], unavailable: [] })));
    renderIn(<GameAssetForm initialProjectId="p1" />);
    const evliya = await screen.findByRole("checkbox", { name: "Evliya" }) as HTMLInputElement;
    expect((screen.getByRole("checkbox", { name: /Boş/ }) as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByText(tr("characters.card.shaky", { names: "Evliya" }))).toBeNull();
    fireEvent.click(evliya);
    expect(screen.getByText(tr("characters.card.shaky", { names: "Evliya" }))).toBeTruthy();
  });
});
