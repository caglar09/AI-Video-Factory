// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PhotoForm } from "../../src/app/photo-form.tsx";
import { json, renderIn, agentLabel, tr, identityCard } from "./fixtures.tsx";

const router = { push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); router.push.mockReset(); vi.useRealTimers(); window.history.replaceState(null, "", "/"); });

const work = { id: "w1", projectId: "p1", done: {} };
const submit = () => act(async () => { const budget = document.getElementById("budgetUsd") as HTMLInputElement | null; if (budget && !budget.value) budget.value = "1"; fireEvent.submit(document.querySelector("form")!); });

describe("photo studio form", () => {
  it("prefills a single prompt when the original input has one character reference", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url === "/api/projects" ? json({ projects: [{ id: "p1", name: "Photos" }] }) : url === "/api/characters/studio" ? json({ characters: [{ id: "mira", name: "Mira", identityCard: identityCard("ready") }] }) : json({ items: [] })));
    renderIn(<PhotoForm initialProjectId="p1" initialInput={{ mode: "single", prompt: "A red bicycle", count: 1, aspectRatio: "1:1", characterId: "mira", sizePreset: "medium" }} />);
    expect((await screen.findByLabelText("Görsel istemi") as HTMLTextAreaElement).value).toBe("A red bicycle");
    await waitFor(() => expect((screen.getByLabelText("Mira") as HTMLInputElement).checked).toBe(true));
  });

  it("lists a character without a front view as unavailable and never selects it", async () => {
    window.history.replaceState(null, "", "/create/photo?characterId=evliya");
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url === "/api/projects" ? json({ projects: [{ id: "p1", name: "Photos" }] }) : url === "/api/characters/studio" ? json({ characters: [{ id: "evliya", name: "Evliya", identityCard: identityCard("draft") }, { id: "mira", name: "Mira", identityCard: identityCard("ready") }] }) : json({ items: [] })));
    renderIn(<PhotoForm initialProjectId="p1" />);
    const box = await screen.findByLabelText(/Evliya/) as HTMLInputElement;
    expect(box.disabled).toBe(true);
    expect(box.checked).toBe(false);
    expect(screen.getByRole("link", { name: /Karakteri aç/ }).getAttribute("href")).toBe("/characters/evliya");
    expect((screen.getByLabelText("Mira") as HTMLInputElement).disabled).toBe(false);
  });

  it("prefills the original prompt and project with the model picker ready for another attempt", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url === "/api/projects"
      ? json({ projects: [{ id: "p1", name: "Photos" }] })
      : url === "/api/characters/studio" ? json({ characters: [{ id: "mira", name: "Mira", identityCard: identityCard("ready") }] }) : json({ items: [{ id: "ref-1", media: "image", mimeType: "image/png" }] })));
    renderIn(<PhotoForm initialProjectId="p1" initialInput={{ mode: "batch", prompt: "A red bicycle", batchPrompts: ["A red bicycle", "A blue bicycle"], count: 2, aspectRatio: "16:9", sizePreset: "large", budgetUsd: 1, stylePackId: "flat-explainer", styleLock: true, improvePrompt: true, characterIds: ["mira"], referenceItemIds: ["ref-1"] }} />);
    expect((await screen.findByLabelText("Toplu istemler") as HTMLTextAreaElement).value).toBe("A red bicycle\nA blue bicycle");
    expect((screen.getByLabelText("Proje") as HTMLSelectElement).value).toBe("p1");
    expect(screen.getByLabelText("Medya sağlayıcısı / modeli")).toBeTruthy();
    expect((screen.getByLabelText("Toplu istemler") as HTMLTextAreaElement).value).toBe("A red bicycle\nA blue bicycle");
    expect((screen.getByLabelText("En-boy oranı") as HTMLSelectElement).value).toBe("16:9");
    expect((screen.getByLabelText("İş bütçe tavanı ($)") as HTMLInputElement).value).toBe("1");
  });

  it("stores the pinned media provider and role model in the new work input", async () => {
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Photos" }] });
      if (url.startsWith("/api/model-options")) return json({ providers: [{ id: "fal:test", local: false, billing: "paid", price: { unit: "per_output", usd: 0.02 }, verified: true }], unavailable: [] });
      if (url === "/api/estimate") return json({ capability: "t2i", totalUsd: 0.02, providerId: "fal:test", agentModels: { "art-director": "claude-haiku-5-5" } });
      if (url === "/api/projects/p1/works" && init?.method === "POST") return json({ work }, 201);
      return json({ work: { ...work, done: { review: "now" } }, job: { status: "done" } });
    });
    vi.stubGlobal("fetch", api);
    renderIn(<PhotoForm />);
    await screen.findByLabelText("Medya sağlayıcısı / modeli");
    fireEvent.change(screen.getByLabelText("Medya sağlayıcısı / modeli"), { target: { value: "fal:test" } });
    fireEvent.change(screen.getByLabelText(agentLabel("art-director")), { target: { value: "claude-haiku-5-5" } });
    await waitFor(() => expect(api.mock.calls.some(([url, init]) => url === "/api/estimate" && JSON.parse(String(init?.body)).agentModels?.["art-director"] === "claude-haiku-5-5")).toBe(true));
    expect(screen.getByText(/Ajan tahmini seçilen modellerle hesaplandı/)).toBeTruthy();
    (document.getElementById("prompt") as HTMLTextAreaElement).value = "A red bicycle";
    (document.getElementById("budgetUsd") as HTMLInputElement).value = "1";
    await submit();
    const sent = JSON.parse(String(api.mock.calls.find(([url]) => url === "/api/projects/p1/works")?.[1]?.body));
    expect(sent.input).toMatchObject({ providerId: "fal:test", agentModels: { "art-director": "claude-haiku-5-5" } });
  });

  it("modeli seçip Otomatik'e dönünce istekte agentModels olmaz", async () => {
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Photos" }] });
      if (url.startsWith("/api/model-options")) return json({ providers: [], unavailable: [] });
      if (url === "/api/estimate") return json({ capability: "t2i", totalUsd: 0.02 });
      if (url === "/api/projects/p1/works" && init?.method === "POST") return json({ work }, 201);
      return json({ work: { ...work, done: { review: "now" } }, job: { status: "done" } });
    });
    vi.stubGlobal("fetch", api);
    renderIn(<PhotoForm />);
    await screen.findByLabelText("Medya sağlayıcısı / modeli");
    fireEvent.change(screen.getByLabelText(agentLabel("art-director")), { target: { value: "claude-haiku-5-5" } });
    fireEvent.change(screen.getByLabelText(agentLabel("art-director")), { target: { value: "" } });
    (document.getElementById("prompt") as HTMLTextAreaElement).value = "A red bicycle";
    (document.getElementById("budgetUsd") as HTMLInputElement).value = "1";
    await submit();
    const body = JSON.parse(String(api.mock.calls.find(([url]) => url === "/api/projects/p1/works")?.[1]?.body));
    expect(body.input).not.toHaveProperty("agentModels");
  });

  it("prefills style and character defaults when switching projects", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url === "/api/projects"
      ? json({ projects: [{ id: "p1", name: "One", defaultStylePackId: "flat-explainer", defaultCharacterIds: ["mira"] }, { id: "p2", name: "Two", defaultStylePackId: "warm-documentary", defaultCharacterIds: ["lena"] }] })
      : json({ characters: [{ id: "mira", name: "Mira", identityCard: identityCard("ready") }, { id: "lena", name: "Lena", identityCard: identityCard("ready") }] })));
    renderIn(<PhotoForm />);
    await waitFor(() => expect((screen.getByLabelText("Proje") as HTMLSelectElement).value).toBe("p1"));
    fireEvent.change(screen.getByLabelText("Proje"), { target: { value: "p2" } });
    expect((screen.getByLabelText("Stil") as HTMLSelectElement).value).toBe("warm-documentary");
    expect((screen.getByLabelText("Lena") as HTMLInputElement).checked).toBe(true);
    fireEvent.change(screen.getByLabelText("Stil"), { target: { value: "flat-explainer" } });
  });

  it("loads projects, submits a single image, and navigates after a completed job", async () => {
    const calls: string[] = [];
    const api = vi.fn(async (url: string, _init?: RequestInit) => {
      calls.push(url);
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Photos" }] });
      if (url === "/api/projects/p1/works") return json({ work }, 201);
      return json({ work: { ...work, done: { review: "now" } }, job: { status: "done" } });
    });
    vi.stubGlobal("fetch", api);
    renderIn(<PhotoForm />);
    await act(async () => Promise.resolve());
    expect(screen.getByLabelText("Proje")).toBeTruthy();
    (document.getElementById("prompt") as HTMLTextAreaElement).value = "A red bicycle";
    await submit();
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/projects/p1/works/w1?detail=1"), { timeout: 4000 });
    expect(calls).toEqual(expect.arrayContaining(["/api/projects", "/api/characters/studio", "/api/gallery?kind=photo&limit=100&projectId=p1", "/api/projects/p1/works", "/api/projects/p1/works/w1"]));
    expect(screen.getByRole("link", { name: /Galeriyi aç/ }).getAttribute("href")).toBe("/projects/p1?kind=library");
    expect(JSON.parse(String(api.mock.calls.find(([url]) => url === "/api/projects/p1/works")?.[1]?.body))).toMatchObject({ input: { mode: "single", prompt: "A red bicycle", count: 1, tier: "economy", budgetUsd: 1 } });
  });

  it("sends the selected ready character and required per-work cap", async () => {
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Photos" }] });
      if (url === "/api/characters/studio") return json({ characters: [{ id: "mina", name: "Mina", identityCard: identityCard("ready") }] });
      if (url === "/api/projects/p1/works") return json({ work }, 201);
      return json({ work: { ...work, done: { review: "now" } }, job: { status: "done" } });
    });
    vi.stubGlobal("fetch", api);
    renderIn(<PhotoForm />);
    fireEvent.click(await screen.findByLabelText("Mina"));
    (document.getElementById("prompt") as HTMLTextAreaElement).value = "Mina at a cafe";
    (document.getElementById("budgetUsd") as HTMLInputElement).value = "0.5";
    await submit();
    expect(JSON.parse(String(api.mock.calls.find(([url]) => url === "/api/projects/p1/works")?.[1]?.body))).toMatchObject({ input: { characterId: "mina", budgetUsd: 0.5 } });
  });

  it("preselects a gallery photo reference", async () => {
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Photos" }] });
      if (url === "/api/characters/studio") return json({ characters: [{ id: "mina", name: "Mina", identityCard: identityCard("ready") }, { id: "ari", name: "Ari", identityCard: identityCard("ready") }, { id: "ali", name: "Ali", identityCard: identityCard("ready") }] });
      if (url === "/api/gallery?kind=photo&limit=100&projectId=p1") return json({ items: [{ id: "reference-1", key: "gallery/blobs/old.png", title: "Old photo", media: "image", mimeType: "image/png" }, { id: "reference-2", media: "image", mimeType: "image/png" }] });
      if (url === "/api/projects/p1/works" && init?.method === "POST") return json({ work }, 201);
      return json({ work: { ...work, done: { review: "now" } }, job: { status: "done" } });
    });
    window.history.replaceState(null, "", "/?project=p1&characterId=mina&characterId=ari&characterId=ali&referenceItemId=reference-1");
    vi.stubGlobal("fetch", api);
    renderIn(<PhotoForm />);
    expect(screen.getByText("Fotoğrafta kullanılacak karakterler (en çok 4)")).toBeTruthy();
    const mina = await screen.findByLabelText("Mina") as HTMLInputElement;
    await waitFor(() => expect(mina.checked).toBe(true));
    // Referans fotoğrafı küçük resmiyle listelenir (resmi olmayanın yalnız adı).
    expect(document.querySelector('img[src="/api/assets/gallery/blobs/old.png"]')).toBeTruthy();
    expect(document.querySelectorAll('fieldset img')).toHaveLength(1);
    expect((screen.getByLabelText("Ari") as HTMLInputElement).checked).toBe(true);
    fireEvent.click(mina);
    expect(mina.checked).toBe(false);
    fireEvent.click(mina);
    expect(mina.checked).toBe(true);
    expect((screen.getByLabelText("Ali") as HTMLInputElement).checked).toBe(true);
    const photo = await screen.findByLabelText("Old photo") as HTMLInputElement;
    const secondPhoto = screen.getByLabelText("reference-2") as HTMLInputElement;
    expect(photo.checked).toBe(true);
    expect(secondPhoto.disabled).toBe(true);
    fireEvent.click(photo);
    expect(photo.checked).toBe(false);
    expect(secondPhoto.disabled).toBe(false);
    fireEvent.click(photo);
    expect(photo.checked).toBe(true);
    expect(secondPhoto.disabled).toBe(true);
    expect(api.mock.calls.some(([url, init]) => url === "/api/projects/p1/works" && init?.method === "POST")).toBe(false);
  });

  it("galeride görünmeyen ama seçili referansı da listede gösterir ve gönderir; resimler tembel yüklenir; yapay zekâ modeli notu var", async () => {
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Photos" }] });
      if (url.startsWith("/api/gallery")) return json({ items: [{ id: "ref-1", media: "image", mimeType: "image/png", key: "a/b.png" }] });
      if (url === "/api/projects/p1/works" && init?.method === "POST") return json({ work }, 201);
      return json({ work: { ...work, done: { review: "now" } }, job: { status: "done" } });
    });
    vi.stubGlobal("fetch", api);
    renderIn(<PhotoForm initialProjectId="p1" initialInput={{ prompt: "x", budgetUsd: 1, referenceItemIds: ["ref-1", "old-9"] }} />);
    await waitFor(() => expect(document.querySelector('input[name="referenceItemIds"][value="ref-1"]')).toBeTruthy());
    expect(api.mock.calls.some(([url]) => String(url).includes("limit=100"))).toBe(true);
    expect(document.querySelector("img[loading='lazy']")).toBeTruthy();
    const old = document.querySelector('input[name="referenceItemIds"][value="old-9"]') as HTMLInputElement;
    expect(old.checked).toBe(true);
    fireEvent.click(old);
    expect(document.querySelector('input[name="referenceItemIds"][value="old-9"]')).toBeNull();
    expect(screen.getByText(/yalnız .*iyileştir.* işaretliyse kullanılır/)).toBeTruthy();
  });

  it("does not preselect an unknown gallery photo reference", async () => {
    window.history.replaceState(null, "", "/?project=p1&referenceItemId=missing");
    const api = vi.fn(async (url: string) => url === "/api/projects"
      ? json({ projects: [{ id: "p1", name: "Photos" }] })
      : url === "/api/gallery?kind=photo&limit=100&projectId=p1"
        ? json({})
        : json({ characters: [] }));
    vi.stubGlobal("fetch", api);
    renderIn(<PhotoForm />);
    await screen.findByLabelText("Proje");
    await waitFor(() => expect(api.mock.calls.some(([url]) => url === "/api/gallery?kind=photo&limit=100&projectId=p1")).toBe(true));
    expect(screen.queryByLabelText("Known photo")).toBeNull();
  });

  it("redirects as soon as the persisted review stage is complete", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url === "/api/projects" ? json({ projects: [{ id: "p1", name: "Photos" }] }) : json({ work: { ...work, done: { review: "complete" } }, job: { status: "running" } }, 201)));
    renderIn(<PhotoForm />);
    await waitFor(() => expect((screen.getByLabelText("Proje") as HTMLSelectElement).value).toBe("p1"));
    (document.getElementById("prompt") as HTMLTextAreaElement).value = "A lamp";
    await submit();
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/projects/p1/works/w1?detail=1"));
  });

  it("creates a project when none exists and reports work and project API errors", async () => {
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects" && init?.method !== "POST") return json({ projects: [] });
      if (url === "/api/projects") return json({ project: { id: "p1", name: "New" } }, 201);
      return json({ work }, 201);
    });
    vi.stubGlobal("fetch", api);
    renderIn(<PhotoForm />);
    fireEvent.click(await screen.findByRole("button", { name: "Yeni proje" }));
    await waitFor(() => expect(screen.getByLabelText("Proje adı")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Proje adı"), { target: { value: "New" } });
    (document.getElementById("prompt") as HTMLTextAreaElement).value = "A lamp";
    fireEvent.click(screen.getByRole("button", { name: "Proje oluştur" }));
    await screen.findByLabelText("Proje");
    await submit();
    await waitFor(() => expect(screen.getByRole("button", { name: "İşleniyor…" })).toBeTruthy());
    cleanup();

    vi.stubGlobal("fetch", vi.fn(async (url: string) => url === "/api/projects" ? json({ projects: [{ id: "p1", name: "New" }] }) : json({ error: "Photo request rejected" }, 400)));
    renderIn(<PhotoForm />);
    await waitFor(() => expect(screen.getByLabelText("Proje")).toBeTruthy());
    (document.getElementById("prompt") as HTMLTextAreaElement).value = "A lamp";
    await submit();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Photo request rejected"));
  });

  it("shows project load and network failures", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    renderIn(<PhotoForm />);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Fotoğraf bilgileri yüklenemedi."));
  });

  it("shows a load error for a non-success projects response", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "offline" }, 500)));
    renderIn(<PhotoForm />);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Fotoğraf bilgileri yüklenemedi."));
  });

  it.each(["projesiz", "silinmis-1"])("starts a photo without a project and offers every photo when the address says %s", async (wanted) => {
    window.history.replaceState(null, "", `/?project=${wanted}`);
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Photos" }] });
      if (url === "/api/projects/projesiz/works" && init?.method === "POST") return json({ work: { ...work, projectId: "projesiz", done: { review: "now" } } }, 201);
      return json({ characters: [] });
    });
    vi.stubGlobal("fetch", api);
    renderIn(<PhotoForm />);
    await screen.findByRole("option", { name: "Projesiz" });
    await waitFor(() => expect(api.mock.calls.some(([url]) => url === "/api/gallery?kind=photo&limit=100")).toBe(true));
    (document.getElementById("prompt") as HTMLTextAreaElement).value = "A lamp";
    await submit();
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/projects/projesiz/works/w1?detail=1"));
  });

  it("ignores a gallery failure that arrives after unmount", async () => {
    let fail: (error: Error) => void = () => {};
    vi.stubGlobal("fetch", vi.fn((url: string) => url.startsWith("/api/gallery") ? new Promise<Response>((_resolve, reject) => { fail = reject; }) : Promise.resolve(json({ projects: [], characters: [] }))));
    const view = renderIn(<PhotoForm />);
    await screen.findByRole("option", { name: "Projesiz" });
    view.unmount();
    fail(new Error("offline"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.querySelector("form")).toBeNull();
  });

  it("localizes a non-Error photo submission failure", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Photos" }] });
      if (init?.method === "POST") throw "offline";
      return json({ characters: [] });
    }));
    renderIn(<PhotoForm />);
    await screen.findByLabelText("Proje");
    await submit();
    expect((await screen.findByRole("alert")).textContent).toBe("Fotoğraf işi tamamlanamadı.");
  });

  it("submits a batch for the selected project and reports project creation failures", async () => {
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "One" }, { id: "p2", name: "Two" }] });
      return json({ work: { ...work, projectId: "p2", done: { review: "now" } } }, 201);
    });
    vi.stubGlobal("fetch", api);
    renderIn(<PhotoForm />);
    await waitFor(() => expect(screen.getByLabelText("Proje")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Proje"), { target: { value: "p2" } });
    fireEvent.change(screen.getByLabelText("Üretim biçimi"), { target: { value: "batch" } });
    (document.getElementById("batchPrompts") as HTMLTextAreaElement).value = "A kite\n\n A boat ";
    await submit();
    const batchCall = api.mock.calls.find(([url]) => url === "/api/projects/p2/works");
    expect(batchCall?.[0]).toBe("/api/projects/p2/works");
    expect(JSON.parse(String(batchCall?.[1]?.body))).toMatchObject({ input: { mode: "batch", batchPrompts: ["A kite", "A boat"], budgetUsd: 1 } });
    cleanup();

    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => url === "/api/projects" && init?.method === "POST" ? json({ error: "Project rejected" }, 400) : json({ projects: [] })));
    renderIn(<PhotoForm />);
    fireEvent.click(await screen.findByRole("button", { name: "Yeni proje" }));
    await waitFor(() => expect(screen.getByLabelText("Proje adı")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Proje adı"), { target: { value: "New" } });
    fireEvent.click(screen.getByRole("button", { name: "Proje oluştur" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Project rejected"));
    cleanup();

    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => url === "/api/projects" && init?.method === "POST" ? json({}) : json({ projects: [] })));
    renderIn(<PhotoForm />);
    fireEvent.click(await screen.findByRole("button", { name: "Yeni proje" }));
    await waitFor(() => expect(screen.getByLabelText("Proje adı")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Proje adı"), { target: { value: "New" } });
    fireEvent.click(screen.getByRole("button", { name: "Proje oluştur" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Proje oluşturulamadı."));
    cleanup();

    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects" && init?.method !== "POST") return json({});
      if (url === "/api/projects") throw "offline";
      return json({});
    }));
    renderIn(<PhotoForm />);
    fireEvent.click(await screen.findByRole("button", { name: "Yeni proje" }));
    await waitFor(() => expect(screen.getByLabelText("Proje adı")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Proje adı"), { target: { value: "New" } });
    fireEvent.click(screen.getByRole("button", { name: "Proje oluştur" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Proje oluşturulamadı."));
  });

  it("shows a count only for variations and sends that count", async () => {
    const api = vi.fn(async (url: string, _init?: RequestInit) => url === "/api/projects" ? json({ projects: [{ id: "p1", name: "Photos" }] }) : json({ work: { ...work, done: { review: "now" } } }, 201));
    vi.stubGlobal("fetch", api);
    renderIn(<PhotoForm />);
    await waitFor(() => expect(screen.getByLabelText("Proje")).toBeTruthy());
    expect(screen.queryByLabelText("Görsel sayısı")).toBeNull();
    fireEvent.change(screen.getByLabelText("Üretim biçimi"), { target: { value: "variations" } });
    expect((screen.getByLabelText("Görsel sayısı") as HTMLInputElement).value).toBe("3");
    (document.getElementById("prompt") as HTMLTextAreaElement).value = "A lamp";
    await submit();
    expect(JSON.parse(String(api.mock.calls.find(([url]) => url === "/api/projects/p1/works")?.[1]?.body))).toMatchObject({ input: { mode: "variations", count: 3, budgetUsd: 1 } });
  });

  it("stops polling and re-enables retry after a failed job or status request", async () => {
    for (const status of ["error", "offline", "missing"]) {
      const api = vi.fn(async (url: string) => {
        if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Photos" }] });
        if (url.endsWith("/works")) return json({ work }, 201);
        if (status === "offline") throw new Error("offline");
        if (status === "missing") return json({});
        return json({ work, job: { status } });
      });
      vi.stubGlobal("fetch", api);
      renderIn(<PhotoForm />);
      await waitFor(() => expect((screen.getByLabelText("Proje") as HTMLSelectElement).value).toBe("p1"));
      (document.getElementById("prompt") as HTMLTextAreaElement).value = "A lamp";
      await submit();
      await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy(), { timeout: 4000 });
      expect(screen.getByRole("button", { name: "Devam et" })).toBeTruthy();
      cleanup();
    }
  });

  it("resumes a failed job with the same work ID", async () => {
    let retries = 0;
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Photos" }] });
      if (init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as { workId?: string };
        if (body.workId) {
          retries++;
          if (retries === 1) return json({}, 500);
          if (retries === 2) throw "resume offline";
        }
        return json({ work: { ...work, ...(body.workId ? { id: body.workId } : {}) }, job: { status: "running" } }, body.workId ? 200 : 201);
      }
      return json({ work, job: { status: "error" } });
    });
    vi.stubGlobal("fetch", api);
    renderIn(<PhotoForm />);
    await waitFor(() => expect(screen.getByLabelText("Proje")).toBeTruthy());
    (document.getElementById("prompt") as HTMLTextAreaElement).value = "A lamp";
    fireEvent.change(screen.getByLabelText("İş bütçe tavanı ($)"), { target: { value: "1" } });
    await submit();
    const retry = await screen.findByRole("button", { name: "Devam et" }, { timeout: 4000 });
    // Gönderim bitince yazılanlar silinmez.
    expect((document.getElementById("prompt") as HTMLTextAreaElement).value).toBe("A lamp");
    // Sınır silinince de devam edilir: gövdede sınır gitmez, ücretli tutar varsa ağ geçidi sorar.
    fireEvent.change(screen.getByLabelText("İş bütçe tavanı ($)"), { target: { value: "" } });
    fireEvent.click(retry);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Fotoğraf işi tamamlanamadı."));
    fireEvent.click(screen.getByRole("button", { name: "Devam et" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Fotoğraf işi tamamlanamadı."));
    fireEvent.click(screen.getByRole("button", { name: "Devam et" }));
    await waitFor(() => expect(api.mock.calls.filter(([url, init]) => url.includes("/works") && init?.method === "POST")).toHaveLength(4));
    expect(JSON.parse(String(api.mock.calls.filter(([url]) => url.includes("/works")).at(-1)?.[1]?.body))).toEqual({ workId: "w1" });
  });

  it("PR 63 incelemesi: Devam et yalnız bütçeyi günceller; değişiklik için 'Yeni iş olarak başlat' yeni iş açar", async () => {
    const work = { id: "w1", projectId: "p1", done: {}, input: { prompt: "A lamp", budgetUsd: 1 } };
    const posts: { workId?: string; input?: { prompt?: string } }[] = [];
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Photos" }] });
      if (init?.method === "POST") { posts.push(JSON.parse(String(init.body))); return json({ work, job: { status: "running" } }, 201); }
      return json({ work, job: { status: "error" } });
    });
    vi.stubGlobal("fetch", api);
    renderIn(<PhotoForm />);
    await waitFor(() => expect(screen.getByLabelText("Proje")).toBeTruthy());
    (document.getElementById("prompt") as HTMLTextAreaElement).value = "A lamp";
    fireEvent.change(screen.getByLabelText("İş bütçe tavanı ($)"), { target: { value: "1" } });
    await submit();
    await screen.findByRole("button", { name: "Devam et" }, { timeout: 4000 });
    expect(screen.getByText(tr("photo.retryNote"))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: tr("photo.startNew") }));
    expect(screen.queryByRole("button", { name: "Devam et" })).toBeNull();
    (document.getElementById("prompt") as HTMLTextAreaElement).value = "A red lamp";
    await submit();
    const jobPosts = posts.filter((body) => body.input);
    expect(jobPosts).toHaveLength(2);
    expect(jobPosts[1]!.workId).toBeUndefined();
    expect(jobPosts[1]!.input?.prompt).toBe("A red lamp");
  });

  it("PR 63 incelemesi: art arda iki gönderim tek iş açar", async () => {
    const posts: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Photos" }] });
      if (init?.method === "POST") { posts.push(init.body); return json({ work: { id: "w1", projectId: "p1", done: {}, input: {} }, job: { status: "running" } }, 201); }
      return json({ work: { id: "w1", projectId: "p1", done: {} }, job: { status: "running" } });
    }));
    renderIn(<PhotoForm />);
    await waitFor(() => expect((screen.getByLabelText("Proje") as HTMLSelectElement).value).toBe("p1"));
    (document.getElementById("prompt") as HTMLTextAreaElement).value = "A lamp";
    fireEvent.change(screen.getByLabelText("İş bütçe tavanı ($)"), { target: { value: "1" } });
    await act(async () => { fireEvent.submit(document.querySelector("form")!); fireEvent.submit(document.querySelector("form")!); });
    expect(posts.filter((body) => String(body).includes('"input"'))).toHaveLength(1);
  });

  it("stil kilidi stil seçilmeden işaretliyse çevrilmiş bir mesaj gösterir ve istek atmaz", async () => {
    const api = vi.fn(async (url: string, _init?: RequestInit) => (url === "/api/projects" ? json({ projects: [{ id: "p1", name: "Photos" }] }) : json({})));
    vi.stubGlobal("fetch", api);
    renderIn(<PhotoForm />);
    await waitFor(() => expect((screen.getByLabelText("Proje") as HTMLSelectElement).value).toBe("p1"));
    (document.getElementById("prompt") as HTMLTextAreaElement).value = "A lamp";
    fireEvent.click(document.querySelector('input[name="styleLock"]')!);
    await submit();
    expect((await screen.findByRole("alert")).textContent).toBe("Görünümü kilitlemek için önce bir stil seçin.");
    expect((document.getElementById("prompt") as HTMLTextAreaElement).value).toBe("A lamp");
    expect(api.mock.calls.filter(([url, init]) => url.includes("/works") && init?.method === "POST")).toHaveLength(0);
  });

  it("keeps an active photo job in the waiting state", async () => {
    const api = vi.fn(async (url: string) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Photos" }] });
      if (url.endsWith("/works")) return json({ work }, 201);
      return json({ work: { ...work }, job: { status: "running" } });
    });
    vi.stubGlobal("fetch", api);
    renderIn(<PhotoForm />);
    await waitFor(() => expect(screen.getByLabelText("Proje")).toBeTruthy());
    (document.getElementById("prompt") as HTMLTextAreaElement).value = "A lamp";
    await submit();
    await waitFor(() => expect(api.mock.calls.filter(([url]) => url.endsWith("/works/w1"))).toHaveLength(1), { timeout: 4000 });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(router.push).not.toHaveBeenCalled();
  });

  it("redirects when a poll reports a finished job before a done stage is visible", async () => {
    let polls = 0;
    const api = vi.fn(async (url: string) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Photos" }] });
      if (url === "/api/characters/studio") return json({ characters: [] });
      if (url === "/api/estimate") return json({});
      if (url.endsWith("/works")) return json({ work }, 201);
      if (url.endsWith("/works/w1")) {
        polls += 1;
        return json(polls === 1 ? { work: { ...work, done: {} } } : { work: { ...work, done: {} }, job: { status: "done" } });
      }
      return json({});
    });
    vi.stubGlobal("fetch", api);
    renderIn(<PhotoForm />);
    await waitFor(() => expect(screen.getByLabelText("Proje")).toBeTruthy());
    (document.getElementById("prompt") as HTMLTextAreaElement).value = "A lamp";
    await submit();
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/projects/p1/works/w1?detail=1"), { timeout: 4000 });
    expect(polls).toBe(2);
  });

  it("reports a successful but malformed work creation response", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url === "/api/projects" ? json({ projects: [{ id: "p1", name: "Photos" }] }) : json({}, 201)));
    renderIn(<PhotoForm />);
    await waitFor(() => expect(screen.getByLabelText("Proje")).toBeTruthy());
    (document.getElementById("prompt") as HTMLTextAreaElement).value = "A lamp";
    await submit();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Fotoğraf işi tamamlanamadı."));
  });

  it("fiyat bildirmeyen serviste tutar yerine bunu yazar; servis de yoksa tahmin yok der", async () => {
    let providerId: string | null = "omni:t2i";
    const api = vi.fn(async (url: string) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Photos" }] });
      if (url === "/api/estimate") return json({ capability: "t2i", totalUsd: null, providerId, priceKnown: false });
      return json({ characters: [], items: [] });
    });
    vi.stubGlobal("fetch", api);
    renderIn(<PhotoForm />);
    await waitFor(() => expect(screen.getByText(tr("common.cost.unknown", { service: "omni:t2i" }))).toBeTruthy());
    providerId = null;
    fireEvent.change(screen.getByLabelText("En-boy oranı"), { target: { value: "16:9" } });
    await waitFor(() => expect(screen.getByText(tr("photo.estimateNone"))).toBeTruthy());
  });

  it("updates live estimate as i2i_multiref when a reference image is selected and handles missing providers", async () => {
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Photos" }] });
      if (url === "/api/characters/studio") return json({ characters: [{ id: "mina", name: "Mina", identityCard: identityCard("ready") }] });
      if (url === "/api/gallery?kind=photo&limit=100&projectId=p1") return json({ items: [{ id: "ref-1", title: "Ref 1", media: "image", mimeType: "image/png" }] });
      if (url === "/api/estimate" && init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as { referenceItemIds?: string[]; characterIds?: string[]; mode?: string; count?: number };
        const hasRefs = Boolean(body.referenceItemIds?.length || body.characterIds?.length);
        if (body.mode === "variations") return json({ capability: hasRefs ? "i2i_multiref" : "t2i", totalUsd: null, providerId: null });
        return json({ capability: hasRefs ? "i2i_multiref" : "t2i", totalUsd: hasRefs ? 0.05 : 0.02, providerId: hasRefs ? "fake:i2i" : "fake:t2i" });
      }
      return json({});
    });
    vi.stubGlobal("fetch", api);
    renderIn(<PhotoForm />);
    await waitFor(() => expect(screen.getByText(/t2i.*fake:t2i/)).toBeTruthy());
    fireEvent.click(await screen.findByLabelText("Ref 1"));
    await waitFor(() => expect(screen.getByText(/i2i_multiref.*fake:i2i/)).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Üretim biçimi"), { target: { value: "variations" } });
    fireEvent.change(screen.getByLabelText("Görsel sayısı"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Görsel sayısı"), { target: { value: "4" } });
    fireEvent.change(screen.getByLabelText("En-boy oranı"), { target: { value: "16:9" } });
    await waitFor(() => expect(screen.getByText("Bu seçim için uygun görsel sağlayıcı bulunamadı.")).toBeTruthy());
  });
});

describe("photo form with an incomplete or unapproved identity card", () => {
  it("allows a front-only draft character and warns once, inline, without a confirm dialog", async () => {
    const confirm = vi.fn(); vi.stubGlobal("confirm", confirm);
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url === "/api/projects" ? json({ projects: [{ id: "p1", name: "Photos" }] }) : url === "/api/characters/studio" ? json({ characters: [
      { id: "evliya", name: "Evliya", identityCard: identityCard("draft", { front: "f" }) }, { id: "mira", name: "Mira", identityCard: identityCard("ready") }, { id: "lena", name: "Lena", identityCard: identityCard("ready", { front: "f" }) },
    ] }) : json({ items: [] })));
    renderIn(<PhotoForm initialProjectId="p1" />);
    const evliya = await screen.findByLabelText("Evliya") as HTMLInputElement;
    expect(evliya.disabled).toBe(false);
    const warning = (names: string) => tr("characters.card.shaky", { names });
    expect(screen.queryByText(warning("Evliya"))).toBeNull();
    fireEvent.click(screen.getByLabelText("Mira"));
    expect(screen.queryByText(warning("Mira"))).toBeNull();
    fireEvent.click(evliya);
    fireEvent.click(screen.getByLabelText("Lena"));
    expect(screen.getByText(warning("Evliya, Lena"))).toBeTruthy();
    expect(confirm).not.toHaveBeenCalled();
  });
});
