import { translator } from "../../src/lib/i18n";
// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CharacterStudio } from "../../src/app/characters/character-studio.tsx";
import { LocaleProvider } from "../../src/app/locale-provider.tsx";
import { json, renderIn, agentLabel, tr } from "./fixtures.tsx";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const cardCharacter = (status: "draft" | "ready" = "draft", includeItems = true) => {
  const ids = Array.from({ length: 11 }, (_, i) => `item-${i}`);
  const card = { id: "mina-card", status, views: { front: ids[0], side: ids[1], back: ids[2] }, expressions: ids.slice(3, 7).map((itemId, i) => ({ id: `e${i}`, label: `e${i}`, itemId })), poses: ids.slice(7).map((itemId, i) => ({ id: `p${i}`, label: `p${i}`, itemId })) };
  return { id: "mina", name: "Mina", description: "Short dark hair", distinctive: [], identityCard: card, identityItems: includeItems ? ids.map((id, i) => ({ id, key: `gallery/blobs/${String(i).padStart(64, "0")}.png`, ...(i ? { title: id } : {}) })) : [] };
};

describe("shared character studio", () => {
  it("prefills the source character project and budget while keeping model choices visible", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url === "/api/projects" ? json({ projects: [{ id: "p1", name: "Studio" }] }) : json({ characters: [cardCharacter(), { ...cardCharacter("ready"), id: "other", name: "Other" }] })));
    renderIn(<CharacterStudio initialProjectId="p1" initialInput={{ characterId: "mina", budgetUsd: 3 }} />);
    await waitFor(() => expect((screen.getByLabelText("Proje") as HTMLSelectElement).value).toBe("p1"));
    expect((screen.getByLabelText("İş bütçe tavanı ($)") as HTMLInputElement).value).toBe("3");
    expect(screen.getByLabelText("Medya sağlayıcısı / modeli")).toBeTruthy();
    await screen.findByText("Mina");
    expect(screen.queryByText("Other")).toBeNull();
  });

  it("creates a shared character without starting image generation", async () => {
    let characters: unknown[] = [];
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [] });
      if (url === "/api/characters/studio" && init?.method === "POST") {
        const body = JSON.parse(String(init.body));
        expect(body.distinctive).toEqual(["silver earrings", "blue jacket"]);
        characters = [{ id: "mina", name: body.name, description: body.description, distinctive: body.distinctive, identityCard: null, identityItems: [] }];
        return json({ character: characters[0] }, 201);
      }
      return json({ characters });
    });
    vi.stubGlobal("fetch", api);
    renderIn(<CharacterStudio />);
    await screen.findByLabelText("Ad");
    (screen.getByLabelText("Ad") as HTMLInputElement).value = "Mina";
    (screen.getByLabelText("Görünüş ve kimlik") as HTMLTextAreaElement).value = "Short dark hair";
    (screen.getByLabelText("Ayırt edici özellikler") as HTMLInputElement).value = "silver earrings, blue jacket";
    await act(async () => fireEvent.submit(screen.getByRole("button", { name: "Karakteri kaydet" }).closest("form")!));
    expect(await screen.findByText("Mina")).toBeTruthy();
    expect(api.mock.calls.some(([url]) => url === "/api/projects/undefined/works")).toBe(false);
  });

  it("starts identity-card work and exposes human approval for a complete draft", async () => {
    const character = cardCharacter();
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Studio" }] });
      if (url === "/api/characters/studio") return json({ characters: [character] });
      if (url.startsWith("/api/model-options")) return json({ providers: [{ id: "fake:image", local: false, billing: "paid", price: { unit: "per_output", usd: 0.02 }, verified: true }], unavailable: [] });
      if (url === "/api/projects/p1/works" && init?.method === "POST") return json({ work: { id: "w1" } }, 201);
      if (url === "/api/projects/p1/works/w1") return json({ work: { done: { review: "done" } }, job: { status: "done" } });
      if (url === "/api/characters/studio/mina/identity-card" && init?.method === "POST") return json({ card: { ...character.identityCard!, status: "ready" } });
      return json({});
    });
    vi.stubGlobal("fetch", api);
    renderIn(<CharacterStudio />);
    await screen.findByRole("button", { name: "Gerçekçi görünüm üret" });
    fireEvent.change(screen.getByLabelText("İş bütçe tavanı ($)"), { target: { value: "1" } });
    await screen.findByLabelText("Medya sağlayıcısı / modeli");
    fireEvent.change(screen.getByLabelText("Medya sağlayıcısı / modeli"), { target: { value: "fake:image" } });
    fireEvent.change(screen.getByLabelText(agentLabel("asset-guess", true)), { target: { value: "claude-haiku-5-5" } });
    await waitFor(() => expect((screen.getByLabelText("Proje") as HTMLSelectElement).value).toBe("p1"));
    expect((screen.getByRole("button", { name: "Gerçekçi görünüm üret" }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Gerçekçi görünüm üret" }));
    const sent = JSON.parse(String(api.mock.calls.find(([url, init]) => url === "/api/projects/p1/works" && init?.method === "POST")?.[1]?.body));
    expect(sent.input).toMatchObject({ providerId: "fake:image", agentModels: { "asset-guess": "claude-haiku-5-5" } });
    await waitFor(() => expect(api.mock.calls.some(([url]) => url.endsWith("/works/w1"))).toBe(true), { timeout: 4000 });
    expect(await screen.findByRole("button", { name: "Gerçekçi görünümü onayla" }, { timeout: 4000 })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Gerçekçi görünümü onayla" }));
    await waitFor(() => expect(api.mock.calls.some(([url, init]) => url === "/api/characters/studio/mina/identity-card" && init?.method === "POST")).toBe(true));
  });

  it("creates a project when needed and reports a failed generation start", async () => {
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects" && init?.method === "POST") return json({ project: { id: "p1", name: "Identity" } }, 201);
      if (url === "/api/projects") return json({ projects: [] });
      if (url === "/api/characters/studio") return json({ characters: [cardCharacter()] });
      if (url === "/api/projects/p1/works") return json({ error: "budget rejected" }, 400);
      return json({});
    });
    vi.stubGlobal("fetch", api);
    renderIn(<CharacterStudio />);
    fireEvent.click(await screen.findByRole("button", { name: "Yeni proje" }));
    await screen.findByLabelText("Proje adı");
    fireEvent.change(screen.getByLabelText("Proje adı"), { target: { value: "Identity" } });
    fireEvent.click(screen.getByRole("button", { name: "Proje oluştur" }));
    await screen.findByRole("button", { name: "Gerçekçi görünüm üret" });
    fireEvent.change(screen.getByLabelText("İş bütçe tavanı ($)"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Gerçekçi görünüm üret" }));
    expect((await screen.findByRole("alert")).textContent).toContain("budget rejected");
  });

  it("sınır yazılmadan başlayan iş harcama sorarsa kart çıkar; onaylayınca iş yeniden izlenir", async () => {
    const costRequest = { usd: 0.4, at: "x", spentUsd: 0, providerId: "fal:x", ceilingUsd: 0.5, unknownProviders: [] };
    let approved = false;
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Studio" }] });
      if (url === "/api/characters/studio") return json({ characters: [cardCharacter()] });
      if (url === "/api/projects/p1/works" && init?.method === "POST") return json({ work: { id: "w1" } }, 201);
      if (url === "/api/projects/p1/works/w1" && init?.method === "POST") { approved = true; return json({ work: {} }); }
      if (url === "/api/projects/p1/works/w1") return json({ work: approved ? {} : { waitingFor: "cost", costRequest }, job: { status: "done" } });
      return json({});
    });
    vi.stubGlobal("fetch", api);
    renderIn(<CharacterStudio />);
    await screen.findByRole("button", { name: "Gerçekçi görünüm üret" });
    await waitFor(() => expect((screen.getByLabelText("Proje") as HTMLSelectElement).value).toBe("p1"));
    fireEvent.click(screen.getByRole("button", { name: "Gerçekçi görünüm üret" }));
    const approve = await screen.findByRole("button", { name: tr("cost.approve.action") }, { timeout: 4000 });
    await act(async () => void fireEvent.click(approve));
    expect(approved).toBe(true);
    const start = api.mock.calls.find(([url, init]) => url === "/api/projects/p1/works" && init?.method === "POST")!;
    expect(JSON.parse(String(start[1]!.body)).input).not.toHaveProperty("budgetUsd");
    await waitFor(() => expect(screen.queryByRole("button", { name: tr("cost.approve.action") })).toBeNull());
  });

  it("keeps polling a running identity job and reports its failure", async () => {
    let polls = 0;
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Studio" }] });
      if (url === "/api/characters/studio") return json({ characters: [cardCharacter()] });
      if (url === "/api/projects/p1/works" && init?.method === "POST") return json({ work: { id: "w1" } }, 201);
      if (url === "/api/projects/p1/works/w1") return json({ work: polls === 0 ? {} : { activity: [{ at: "2026-12-22T09:33:00.000Z", level: "info", stage: "generate", msg: "Resim üretildi" }] }, job: { status: ++polls === 1 ? "running" : "error" } });
      return json({});
    });
    vi.stubGlobal("fetch", api);
    renderIn(<CharacterStudio />);
    await screen.findByRole("button", { name: "Gerçekçi görünüm üret" });
    fireEvent.change(screen.getByLabelText("İş bütçe tavanı ($)"), { target: { value: "1" } });
    await waitFor(() => expect((screen.getByLabelText("Proje") as HTMLSelectElement).value).toBe("p1"));
    expect((screen.getByRole("button", { name: "Gerçekçi görünüm üret" }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Gerçekçi görünüm üret" }));
    expect(await screen.findByRole("button", { name: "Gerçekçi görünüm üretiliyor…" })).toBeTruthy();
    expect((await screen.findByRole("alert", {}, { timeout: 4000 })).textContent).toContain("Gerçekçi görünüm işi tamamlanamadı.");
    // Günlük iş bitince de yanda kalır ve iş sayfasına bağlanır.
    expect(screen.getByRole("link", { name: "Logu aç" }).getAttribute("href")).toBe("/projects/p1/works/w1?detail=1");
    expect(screen.getByText("Resim üretildi")).toBeTruthy();
  });

  it("reports initial load and approval errors and tolerates missing card thumbnails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({}, 500)));
    renderIn(<CharacterStudio />);
    expect((await screen.findByRole("alert")).textContent).toContain("Karakter bilgileri yüklenemedi.");
    cleanup();

    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Studio" }] });
      if (url === "/api/characters/studio") return json({ characters: [cardCharacter("draft", false)] });
      if (url === "/api/characters/studio/mina/identity-card" && init?.method === "POST") return json({ error: "card incomplete" }, 400);
      return json({});
    });
    vi.stubGlobal("fetch", api);
    renderIn(<CharacterStudio />);
    expect(await screen.findByRole("button", { name: "Gerçekçi görünümü onayla" })).toBeTruthy();
    expect(screen.queryAllByRole("img")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Gerçekçi görünümü onayla" }));
    expect((await screen.findByRole("alert")).textContent).toContain("card incomplete");
  });

  it("reports invalid character and project saves and shows ready-card state", async () => {
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects" && init?.method === "POST") throw "offline";
      if (url === "/api/projects") return json({ projects: [] });
      if (url === "/api/characters/studio" && init?.method === "POST") return json({}, 400);
      if (url === "/api/characters/studio") return json({ characters: [cardCharacter("ready")] });
      return json({});
    });
    vi.stubGlobal("fetch", api);
    renderIn(<CharacterStudio />);
    fireEvent.click(await screen.findByRole("button", { name: "Yeni proje" }));
    await screen.findByLabelText("Proje adı");
    fireEvent.change(screen.getByLabelText("Proje adı"), { target: { value: "Offline" } });
    fireEvent.click(screen.getByRole("button", { name: "Proje oluştur" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Proje oluşturulamadı.");
    fireEvent.change(screen.getByLabelText("Ad"), { target: { value: "Mina" } });
    fireEvent.change(screen.getByLabelText("Görünüş ve kimlik"), { target: { value: "Blue jacket" } });
    await act(async () => fireEvent.submit(screen.getByRole("button", { name: "Karakteri kaydet" }).closest("form")!));
    await waitFor(() => expect(api.mock.calls.some(([url, init]) => url === "/api/characters/studio" && init?.method === "POST")).toBe(true));
    expect(screen.getByText("Gerçekçi görünüm işi tamamlanamadı.")).toBeTruthy();
    expect(screen.getByText("Hazır")).toBeTruthy();
  });

  it("reports non-Error project network failures and character validation failures", async () => {
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects" && init?.method === "POST") throw "offline";
      if (url === "/api/projects") return json({ projects: [] });
      if (url === "/api/characters/studio" && init?.method === "POST") return json({}, 400);
      return json({ characters: [] });
    });
    vi.stubGlobal("fetch", api);
    renderIn(<CharacterStudio />);
    fireEvent.click(await screen.findByRole("button", { name: "Yeni proje" }));
    await screen.findByLabelText("Proje adı");
    fireEvent.change(screen.getByLabelText("Proje adı"), { target: { value: "Offline" } });
    fireEvent.click(screen.getByRole("button", { name: "Proje oluştur" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Proje oluşturulamadı.");
    fireEvent.change(screen.getByLabelText("Ad"), { target: { value: "Mina" } });
    fireEvent.change(screen.getByLabelText("Görünüş ve kimlik"), { target: { value: "Blue jacket" } });
    fireEvent.submit(screen.getByRole("button", { name: "Karakteri kaydet" }).closest("form")!);
    expect((await screen.findByRole("alert")).textContent).toContain("Proje oluşturulamadı.");
  });

  it("shows a failed work lookup after the job polling request errors", async () => {
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Studio" }] });
      if (url === "/api/characters/studio") return json({ characters: [cardCharacter()] });
      if (url === "/api/projects/p1/works" && init?.method === "POST") return json({ work: { id: "w1" } }, 201);
      if (url.endsWith("/works/w1")) return json({}, 500);
      return json({});
    });
    vi.stubGlobal("fetch", api);
    renderIn(<CharacterStudio />);
    await screen.findByRole("button", { name: "Gerçekçi görünüm üret" });
    fireEvent.change(screen.getByLabelText("İş bütçe tavanı ($)"), { target: { value: "1" } });
    await waitFor(() => expect((screen.getByLabelText("Proje") as HTMLSelectElement).value).toBe("p1"));
    expect((screen.getByRole("button", { name: "Gerçekçi görünüm üret" }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Gerçekçi görünüm üret" }));
    expect((await screen.findByRole("alert", {}, { timeout: 4000 })).textContent).toContain("Gerçekçi görünüm işi tamamlanamadı.");
  });

  it("ignores a late successful poll after unmount", async () => {
    let resolvePoll!: (response: Response) => void;
    let pollStarted = false;
    const pending = new Promise<Response>((resolve) => { resolvePoll = resolve; });
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Studio" }] });
      if (url === "/api/characters/studio") return json({ characters: [cardCharacter()] });
      if (url === "/api/projects/p1/works" && init?.method === "POST") return json({ work: { id: "w1" } }, 201);
      if (url.endsWith("/works/w1")) { pollStarted = true; return pending; }
      return json({});
    });
    vi.stubGlobal("fetch", api);
    const view = renderIn(<CharacterStudio />);
    await screen.findByRole("button", { name: "Gerçekçi görünüm üret" });
    fireEvent.change(screen.getByLabelText("İş bütçe tavanı ($)"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Gerçekçi görünüm üret" }));
    await waitFor(() => expect(pollStarted).toBe(true), { timeout: 4000 });
    view.unmount();
    await act(async () => resolvePoll(json({ work: {}, job: { status: "done" } })));
  });

  it("stops following a job when unmounted while the poll body is still being read", async () => {
    let resolveBody!: (body: unknown) => void;
    let reading = false;
    let studioLoads = 0;
    const pending = new Promise<unknown>((resolve) => { resolveBody = resolve; });
    const changed = vi.fn();
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Studio" }] });
      if (url === "/api/characters/studio") { studioLoads++; return json({ characters: [cardCharacter()] }); }
      if (url !== "/api/projects/p1/works/w1") return json({});
      return { ok: true, status: 200, json: () => { reading = true; return pending; } } as unknown as Response;
    }));
    const view = renderIn(<CharacterStudio runningJob={{ projectId: "p1", workId: "w1" }} onChanged={changed} />);
    await waitFor(() => expect(reading).toBe(true), { timeout: 4000 });
    view.unmount();
    const before = studioLoads;
    await act(async () => resolveBody({ work: {}, job: { status: "done" } }));
    expect(changed).not.toHaveBeenCalled();
    expect(studioLoads).toBe(before);
  });

  it("does not set state when an unmounted poll rejects", async () => {
    let rejectPoll!: (error: unknown) => void;
    let pollStarted = false;
    const pending = new Promise<Response>((_resolve, reject) => { rejectPoll = reject; });
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Studio" }] });
      if (url === "/api/characters/studio") return json({ characters: [cardCharacter()] });
      if (url === "/api/projects/p1/works" && init?.method === "POST") return json({ work: { id: "w1" } }, 201);
      if (url.endsWith("/works/w1")) { pollStarted = true; return pending; }
      return json({});
    });
    vi.stubGlobal("fetch", api);
    const view = renderIn(<CharacterStudio />);
    await screen.findByRole("button", { name: "Gerçekçi görünüm üret" });
    fireEvent.change(screen.getByLabelText("İş bütçe tavanı ($)"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Gerçekçi görünüm üret" }));
    await waitFor(() => expect(pollStarted).toBe(true), { timeout: 4000 });
    view.unmount();
    await act(async () => rejectPoll("offline"));
  });

  it("switches between existing production projects", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url === "/api/projects" ? json({ projects: [{ id: "p1", name: "One" }, { id: "p2", name: "Two" }] }) : json({ characters: [] })));
    renderIn(<CharacterStudio />);
    await screen.findByRole("option", { name: "Two" });
    await act(async () => fireEvent.change(screen.getByLabelText("Proje"), { target: { value: "p2" } }));
    expect((screen.getByLabelText("Proje") as HTMLSelectElement).value).toBe("p2");
  });

  it("handles non-Error network failures in character, generation and approval actions", async () => {
    const character = cardCharacter();
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Studio" }] });
      if (url === "/api/characters/studio" && init?.method === "POST") throw "offline";
      if (url === "/api/characters/studio") return json({ characters: [character] });
      if (url === "/api/projects/p1/works" && init?.method === "POST") throw "offline";
      if (url === "/api/characters/studio/mina/identity-card" && init?.method === "POST") throw "offline";
      return json({});
    });
    vi.stubGlobal("fetch", api);
    renderIn(<CharacterStudio />);
    await screen.findByRole("button", { name: "Gerçekçi görünüm üret" });
    fireEvent.change(screen.getByLabelText("Ad"), { target: { value: "Mina" } });
    fireEvent.change(screen.getByLabelText("Görünüş ve kimlik"), { target: { value: "Blue jacket" } });
    screen.getByLabelText("Ayırt edici özellikler").remove();
    fireEvent.submit(screen.getByRole("button", { name: "Karakteri kaydet" }).closest("form")!);
    expect((await screen.findByRole("alert")).textContent).toContain("Gerçekçi görünüm işi tamamlanamadı.");
    fireEvent.change(screen.getByLabelText("İş bütçe tavanı ($)"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Gerçekçi görünüm üret" }));
    await waitFor(() => expect(api.mock.calls.some(([url]) => url === "/api/projects/p1/works")).toBe(true));
    expect((screen.getByRole("alert")).textContent).toContain("Gerçekçi görünüm işi tamamlanamadı.");
    fireEvent.click(screen.getByRole("button", { name: "Gerçekçi görünümü onayla" }));
    await waitFor(() => expect(api.mock.calls.some(([url, init]) => url.endsWith("identity-card") && init?.method === "POST")).toBe(true));
    expect((screen.getByRole("alert")).textContent).toContain("Gerçekçi görünüm işi tamamlanamadı.");
  });

  it("reports a successful project response without a project payload", async () => {
    const api = vi.fn(async (url: string, init?: RequestInit) => url === "/api/projects" && init?.method === "POST" ? json({}) : url === "/api/projects" ? json({ projects: [] }) : json({ characters: [] }));
    vi.stubGlobal("fetch", api);
    renderIn(<CharacterStudio />);
    fireEvent.click(await screen.findByRole("button", { name: "Yeni proje" }));
    await screen.findByLabelText("Proje adı");
    fireEvent.change(screen.getByLabelText("Proje adı"), { target: { value: "No project payload" } });
    fireEvent.click(screen.getByRole("button", { name: "Proje oluştur" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Proje oluşturulamadı.");
  });

  it("uses localized fallbacks when create, generate and approve fail without API errors", async () => {
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Studio" }] });
      if (init?.method === "POST") return json({}, 500);
      if (url === "/api/characters/studio") return json({ characters: [cardCharacter()] });
      return json({});
    });
    vi.stubGlobal("fetch", api);
    renderIn(<CharacterStudio />);
    await screen.findByRole("button", { name: "Gerçekçi görünüm üret" });
    fireEvent.change(screen.getByLabelText("Ad"), { target: { value: "Ari" } });
    fireEvent.change(screen.getByLabelText("Görünüş ve kimlik"), { target: { value: "Green hat" } });
    await act(async () => fireEvent.submit(screen.getByRole("button", { name: "Karakteri kaydet" }).closest("form")!));
    await waitFor(() => expect(api.mock.calls.some(([url, init]) => url === "/api/characters/studio" && init?.method === "POST")).toBe(true));
    expect((await screen.findByRole("alert")).textContent).toContain("Gerçekçi görünüm işi tamamlanamadı.");
    fireEvent.change(screen.getByLabelText("İş bütçe tavanı ($)"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Gerçekçi görünüm üret" }));
    await waitFor(() => expect(api.mock.calls.some(([url]) => url === "/api/projects/p1/works")).toBe(true));
    expect((screen.getByRole("alert")).textContent).toContain("Gerçekçi görünüm işi tamamlanamadı.");
    fireEvent.click(screen.getByRole("button", { name: "Gerçekçi görünümü onayla" }));
    await waitFor(() => expect(api.mock.calls.some(([url, init]) => url.endsWith("identity-card") && init?.method === "POST")).toBe(true));
    expect((screen.getByRole("alert")).textContent).toContain("Gerçekçi görünüm işi tamamlanamadı.");
  });

  it("shows only status and buttons for one character when compact, with the optional-approval note and no create form", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url === "/api/projects" ? json({ projects: [{ id: "p1", name: "Studio" }] }) : json({ characters: [cardCharacter()] })));
    renderIn(<CharacterStudio hideCreate compact initialProjectId="p1" initialInput={{ characterId: "mina" }} />);
    await screen.findByRole("button", { name: tr("character.approve") });
    expect(screen.queryByLabelText("Ad")).toBeNull();
    expect(screen.queryByText("Mina")).toBeNull();
    expect(screen.queryAllByRole("img")).toHaveLength(0);
    expect(screen.getByText(tr("character.approveOptional"))).toBeTruthy();
  });

  it("adds the chosen photo to a new character and tells the page", async () => {
    const calls: string[] = [];
    const created = vi.fn();
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? "GET"} ${url}`);
      if (url === "/api/projects") return json({ projects: [] });
      if (url === "/api/characters/studio" && init?.method === "POST") return json({ character: { id: "mina" } }, 201);
      if (url === "/api/characters/studio/mina/references") return json({}, 400);
      return json({ characters: [] });
    }));
    renderIn(<CharacterStudio photoId="img-1" onCreated={created} />);
    fireEvent.change(await screen.findByLabelText("Ad"), { target: { value: "Mina" } });
    fireEvent.change(screen.getByLabelText("Görünüş ve kimlik"), { target: { value: "Kısa saç" } });
    expect(screen.getByText(tr("characters.fromPhoto"))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: tr("character.save") }));
    await waitFor(() => expect(created).toHaveBeenCalledWith("mina", true));
    expect(calls).toContain("POST /api/characters/studio/mina/references");
    expect(screen.getByRole("alert").textContent).toContain(tr("characters.referenceFailed"));
  });

  it("PR 59 incelemesi: fotoğraf eklenirse hata yok; yanıtta karakter yoksa sayfaya haber verilmez; liste yenilenemezse hata yine gösterilir", async () => {
    const created = vi.fn();
    let noCharacter = false;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [] });
      if (url === "/api/characters/studio" && init?.method === "POST") return noCharacter ? json({}, 201) : json({ character: { id: "mina" } }, 201);
      if (url === "/api/characters/studio/mina/references") return json({}, 201);
      return json({ characters: [] });
    }));
    renderIn(<CharacterStudio photoId="img-1" onCreated={created} />);
    fireEvent.change(await screen.findByLabelText("Ad"), { target: { value: "Mina" } });
    fireEvent.change(screen.getByLabelText("Görünüş ve kimlik"), { target: { value: "Kısa saç" } });
    fireEvent.click(screen.getByRole("button", { name: tr("character.save") }));
    await waitFor(() => expect(created).toHaveBeenCalledWith("mina", false));
    expect(screen.queryByRole("alert")).toBeNull();
    noCharacter = true;
    fireEvent.change(screen.getByLabelText("Ad"), { target: { value: "Ada" } });
    fireEvent.change(screen.getByLabelText("Görünüş ve kimlik"), { target: { value: "Uzun saç" } });
    fireEvent.click(screen.getByRole("button", { name: tr("character.save") }));
    await waitFor(() => expect((screen.getByLabelText("Ad") as HTMLInputElement).value).toBe(""));
    expect(created).toHaveBeenCalledTimes(1);
    cleanup();
    let calls = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Studio" }] });
      if (url === "/api/characters/studio") { if (calls > 0) throw new Error("liste yok"); return json({ characters: [cardCharacter()] }); }
      if (url === "/api/projects/p1/works/w9") { calls += 1; return json({ job: { status: "error" }, work: { activity: [], lastError: { stage: "generate", message: "Sağlayıcı reddetti", at: "2026-01-01T00:00:00Z" } } }); }
      return json({});
    }));
    renderIn(<CharacterStudio compact initialInput={{ characterId: "mina" }} hideCreate runningJob={{ projectId: "p1", workId: "w9" }} />);
    expect((await screen.findByRole("alert", {}, { timeout: 4000 })).textContent).toContain("Sağlayıcı reddetti");
  });

  it("PR 64 incelemesi: sayfada silinen iş günlük bölümünde açıksa o bölüm kapanır", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Studio" }] });
      if (url === "/api/characters/studio") return json({ characters: [cardCharacter()] });
      if (url === "/api/projects/p1/works/w9") return json({ job: { status: "running" }, work: { activity: [], activeStage: "generate" } });
      return json({});
    }));
    const job = { projectId: "p1", workId: "w9" };
    const view = (deleted?: string) => <LocaleProvider locale="tr"><CharacterStudio compact initialInput={{ characterId: "mina" }} hideCreate runningJob={job} {...(deleted ? { deletedWorkId: deleted } : {})} /></LocaleProvider>;
    const rendered = render(view());
    await screen.findByLabelText(tr("act.title"));
    rendered.rerender(view("baska"));
    expect(screen.queryByLabelText(tr("act.title"))).toBeTruthy();
    rendered.rerender(view("w9"));
    await waitFor(() => expect(screen.queryByLabelText(tr("act.title"))).toBeNull());
  });

  it("PR 59 incelemesi: sürmekte olan iş yenilemeden sonra izlenir, bitince onChanged çağrılır", async () => {
    const changed = vi.fn();
    let polls = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Studio" }] });
      if (url === "/api/characters/studio") return json({ characters: [cardCharacter()] });
      if (url === "/api/projects/p1/works/w9") { polls += 1; return json({ job: polls < 2 ? { status: "running" } : { status: "done" }, work: { activity: [] } }); }
      return json({});
    }));
    renderIn(<CharacterStudio compact initialInput={{ characterId: "mina" }} hideCreate runningJob={{ projectId: "p1", workId: "w9" }} onChanged={changed} />);
    await waitFor(() => expect(changed).toHaveBeenCalled(), { timeout: 4000 });
    expect(polls).toBeGreaterThanOrEqual(2);
  });

  it("PR 59 incelemesi: iş kaydı yokken çalışan aşama beklenir; hata varsa gerçek hata gösterilir; silinmiş iş günlüğü kaldırır", async () => {
    let mode: "waiting" | "failed" | "gone" = "waiting";
    let calls = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Studio" }] });
      if (url === "/api/characters/studio") return json({ characters: [cardCharacter()] });
      if (url === "/api/projects/p1/works/w9") {
        calls += 1;
        if (mode === "gone") return json({}, 404);
        if (mode === "failed") return json({ job: { status: "error" }, work: { activity: [], lastError: { stage: "generate", message: "Sağlayıcı reddetti", at: "2026-01-01T00:00:00Z" } } });
        return json({ job: null, work: { activity: [], activeStage: "generate" } });
      }
      return json({});
    }));
    const first = renderIn(<CharacterStudio compact initialInput={{ characterId: "mina" }} hideCreate runningJob={{ projectId: "p1", workId: "w9" }} />);
    await waitFor(() => expect(calls).toBeGreaterThanOrEqual(2), { timeout: 4000 });
    expect(screen.queryByRole("alert")).toBeNull();
    first.unmount();
    mode = "failed";
    renderIn(<CharacterStudio compact initialInput={{ characterId: "mina" }} hideCreate runningJob={{ projectId: "p1", workId: "w9" }} />);
    expect((await screen.findByRole("alert", {}, { timeout: 4000 })).textContent).toContain("Sağlayıcı reddetti");
    cleanup();
    mode = "gone";
    renderIn(<CharacterStudio compact initialInput={{ characterId: "mina" }} hideCreate runningJob={{ projectId: "p1", workId: "w9" }} />);
    expect((await screen.findByRole("alert", {}, { timeout: 4000 })).textContent).toContain(tr("character.jobGone"));
    expect(screen.queryByText(tr("character.openLog"))).toBeNull();
  });

  it("PR 59 incelemesi: Üret kapalıyken nedeni söylenir, yalnız-oluştur formunda proje ve bütçe alanları yok, liste yüklenirken yükleniyor yazar", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url === "/api/projects" ? json({ projects: [] }) : json({ characters: [cardCharacter()] })));
    renderIn(<CharacterStudio />);
    await screen.findByText("Mina");
    // Proje ve bütçe tavanı olmadan da üretilebilir (ücretli tutar varsa ağ geçidi sorar).
    await waitFor(() => expect((screen.getByRole("button", { name: tr("character.generate") }) as HTMLButtonElement).disabled).toBe(false));
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url === "/api/projects" ? json({ projects: [{ id: "p1", name: "S" }] }) : json({ characters: [cardCharacter()] })));
    renderIn(<CharacterStudio />);
    await screen.findByText("Mina");
    // Sınır isteğe bağlı: proje varsa Üret açıktır (ücretli tutar varsa ağ geçidi sorar).
    await waitFor(() => expect((screen.getByRole("button", { name: tr("character.generate") }) as HTMLButtonElement).disabled).toBe(false));
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => json({ characters: [], projects: [] })));
    renderIn(<CharacterStudio hideList />);
    await screen.findByLabelText("Ad");
    expect(screen.queryByLabelText("İş bütçe tavanı ($)")).toBeNull();
    cleanup();
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => undefined)));
    renderIn(<CharacterStudio />);
    expect(screen.getByText(tr("character.loading"))).toBeTruthy();
  });

  it.each(["projesiz", "silinmis-1"])("starts an identity card without a project when the address says %s", async (wanted) => {
    window.history.replaceState(null, "", `/?project=${wanted}`);
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Studio" }] });
      if (url === "/api/characters/studio") return json({ characters: [cardCharacter()] });
      if (url === "/api/projects/projesiz/works" && init?.method === "POST") return json({ error: "budget rejected" }, 400);
      return json({});
    });
    vi.stubGlobal("fetch", api);
    renderIn(<CharacterStudio initialProjectId={wanted} />);
    await screen.findByRole("button", { name: "Gerçekçi görünüm üret" });
    await screen.findByRole("option", { name: "Projesiz" });
    expect((screen.getByLabelText("Proje") as HTMLSelectElement).value).toBe("");
    fireEvent.change(screen.getByLabelText("İş bütçe tavanı ($)"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Gerçekçi görünüm üret" }));
    expect((await screen.findByRole("alert")).textContent).toContain("budget rejected");
    window.history.replaceState(null, "", "/");
  });
});

describe("approving an incomplete card", () => {
  const withViews = (views: { front?: string; side?: string; back?: string }, extra: Record<string, unknown> = {}) => ({ ...cardCharacter(), identityCard: { ...cardCharacter().identityCard, views, expressions: [], poses: [], ...extra } });
  const open = (character: unknown) => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url === "/api/projects" ? json({ projects: [{ id: "p1", name: "Studio" }] }) : json({ characters: [character] })));
    renderIn(<CharacterStudio />);
    return screen.findByText("Mina");
  };

  it("offers approval for a front-only card and says what is missing, inline", async () => {
    await open(withViews({ front: "item-0" }));
    expect(screen.getByRole("button", { name: tr("character.approve") })).toBeTruthy();
    expect(screen.getByText(tr("character.approveIncomplete", { count: "10" }))).toBeTruthy();
  });

  it("offers no approval without a front view, and none once approved", async () => {
    await open(withViews({ back: "item-2" }));
    expect(screen.queryByRole("button", { name: tr("character.approve") })).toBeNull();
    cleanup();
    await open(withViews({ front: "item-0" }, { approvedAt: "2026-12-22T00:00:00.000Z" }));
    expect(screen.queryByRole("button", { name: tr("character.approve") })).toBeNull();
    expect(screen.getByText(tr("character.ready"))).toBeTruthy();
  });
});

describe("card warning texts", () => {
  it("uses the informal form in Turkish and stays correct for a single missing view in English", () => {
    const turkish = translator("tr");
    expect(turkish("character.approveIncomplete", { count: "1" })).not.toMatch(/bilirsiniz/);
    expect(turkish("form.cards.draftWarning", { names: "Ada" })).not.toMatch(/seçtiniz|bakın\./);
    expect(translator("en")("character.approveIncomplete", { count: "1" })).not.toMatch(/\b1 views\b/);
  });
});
