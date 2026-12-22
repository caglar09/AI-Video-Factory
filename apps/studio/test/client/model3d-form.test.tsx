// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Model3dForm } from "../../src/app/model3d-form.tsx";
import { json, renderIn, agentLabel } from "./fixtures.tsx";

const router = { push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); router.push.mockReset(); window.history.replaceState(null, "", "/"); });

const submit = () => act(async () => { fireEvent.submit(document.querySelector("form")!); });

describe("Model3dForm", () => {
  it("prefills a 3D work prompt, project and its role picker", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url === "/api/projects" ? json({ projects: [{ id: "p1", name: "Props" }] }) : json({ works: [], characters: [], items: [] })));
    renderIn(<Model3dForm initialProjectId="p1" initialInput={{ prompt: "A brass compass", stylePackId: "flat-explainer", characterId: "mira", referenceItemId: "ref-1" }} />);
    await waitFor(() => expect((screen.getByLabelText("Proje") as HTMLSelectElement).value).toBe("p1"));
    expect((screen.getByLabelText("Nesne istemi") as HTMLTextAreaElement).value).toBe("A brass compass");
    expect(screen.getByLabelText(agentLabel("model3d-designer"))).toBeTruthy();
  });

  it("projeleri ve son 3D işlerini yükler, stil paketiyle yeni iş başlatır ve iş sayfasına yönlendirir", async () => {
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Props" }, { id: "p2", name: "Furniture" }] });
      if (url === "/api/projects/p1/works" && !init?.method) {
        return json({
          works: [
            { id: "w0", projectId: "p1", kind: "photo", input: {}, done: {}, approved: {}, stats: {} },
            { id: "w-done", projectId: "p1", kind: "model3d", input: { prompt: "Chair", model3dRecipe: { title: "Oak Chair" } }, done: { review: "t" }, approved: {}, stats: {} },
            { id: "w-agent", projectId: "p1", kind: "model3d", input: { prompt: "Table", model3dRecipe: { title: "Table" }, actualAgentModel: "claude-sonnet-5-5" }, done: { review: "t" }, approved: {}, stats: {} },
            { id: "w-wait", projectId: "p1", kind: "model3d", input: { prompt: "Chest" }, done: { build: "t" }, waitingFor: "preview", approved: {}, stats: {} },
            { id: "w-pend", projectId: "p1", kind: "model3d", input: {}, done: {}, approved: {}, stats: {} },
          ],
        });
      }
      if (url === "/api/projects/p2/works" && !init?.method) return json({}, 500);
      if (url === "/api/projects/p2/works" && init?.method === "POST") return json({ work: { id: "w-new", projectId: "p2" } }, 201);
      return json({});
    });
    vi.stubGlobal("fetch", api);
    renderIn(<Model3dForm />);
    await waitFor(() => expect(screen.getByText("Oak Chair")).toBeTruthy());
    expect(screen.getByText(/Kullanılan: claude-sonnet-5-5/)).toBeTruthy();
    expect(screen.getByText("Chest")).toBeTruthy();
    expect(screen.getByText("w-pend")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Proje"), { target: { value: "p2" } });
    (document.getElementById("prompt") as HTMLTextAreaElement).value = "A wooden chest";
    fireEvent.change(screen.getByLabelText("Stil ya da karakterin stili (isteğe bağlı)"), { target: { value: "flat-explainer" } });
    fireEvent.change(screen.getByLabelText(agentLabel("model3d-designer")), { target: { value: "claude-haiku-5-5" } });
    await submit();
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/projects/p2/works/w-new?detail=1"));
    const postCall = api.mock.calls.find(([url, init]) => url === "/api/projects/p2/works" && init?.method === "POST");
    expect(JSON.parse(String(postCall?.[1]?.body))).toEqual({ kind: "model3d", input: { prompt: "A wooden chest", stylePackId: "flat-explainer", agentModels: { "model3d-designer": "claude-haiku-5-5" } } });
  });

  it("modeli seçip Otomatik'e dönünce istekte agentModels olmaz", async () => {
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p2", name: "Props" }] });
      if (url === "/api/projects/p2/works" && !init?.method) return json({ works: [] });
      if (url === "/api/projects/p2/works" && init?.method === "POST") return json({ work: { id: "w-new", projectId: "p2" } }, 201);
      return json({});
    });
    vi.stubGlobal("fetch", api);
    renderIn(<Model3dForm />);
    await waitFor(() => expect(screen.getByLabelText("Proje")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Proje"), { target: { value: "p2" } });
    (document.getElementById("prompt") as HTMLTextAreaElement).value = "A chest";
    fireEvent.change(screen.getByLabelText(agentLabel("model3d-designer")), { target: { value: "claude-haiku-5-5" } });
    fireEvent.change(screen.getByLabelText(agentLabel("model3d-designer")), { target: { value: "" } });
    await submit();
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/projects/p2/works/w-new?detail=1"));
    const post = api.mock.calls.find(([url, init]) => url === "/api/projects/p2/works" && init?.method === "POST");
    expect(JSON.parse(String(post?.[1]?.body)).input).not.toHaveProperty("agentModels");
  });

  it("preselects and submits a character style plus photo palette reference", async () => {
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Props" }] });
      if (url === "/api/characters/studio") return json({ characters: [{ id: "mina", name: "Mina", stylePack: "flat-explainer" }, { id: "plain", name: "Plain" }] });
      if (url === "/api/gallery?kind=photo&projectId=p1") return json({ items: [{ id: "photo-1", media: "image", mimeType: "image/png", title: "Photo", stylePack: "warm-documentary" }, { id: "photo-2", media: "image", mimeType: "image/png" }] });
      if (url === "/api/projects/p1/works" && init?.method === "POST") return json({ work: { id: "w-ref", projectId: "p1" } }, 201);
      return json({ works: [] });
    });
    window.history.replaceState(null, "", "/?project=p1&characterId=mina&referenceItemId=photo-1");
    vi.stubGlobal("fetch", api);
    renderIn(<Model3dForm />);
    const character = await screen.findByLabelText("Karakter stili referansı") as HTMLSelectElement;
    const photo = await screen.findByLabelText("Fotoğraftan renk paleti çıkar") as HTMLSelectElement;
    await waitFor(() => expect(character.value).toBe("mina"));
    await waitFor(() => expect(photo.value).toBe("photo-1"));
    expect([...photo.options].map((option) => option.value)).toContain("photo-2");
    expect([...photo.options].map((option) => option.value)).toContain("photo-2");
    fireEvent.change(character, { target: { value: "plain" } });
    fireEvent.change(photo, { target: { value: "photo-2" } });
    fireEvent.change(character, { target: { value: "mina" } });
    fireEvent.change(photo, { target: { value: "photo-1" } });
    (document.getElementById("prompt") as HTMLTextAreaElement).value = "Mina's chair";
    await submit();
    const creation = api.mock.calls.find(([url, init]) => url === "/api/projects/p1/works" && init?.method === "POST");
    expect(JSON.parse(String(creation?.[1]?.body))).toMatchObject({ input: { prompt: "Mina's chair", characterId: "mina", referenceItemId: "photo-1", stylePackId: "warm-documentary" } });
  });

  it("ignores optional character and gallery lookup failures", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Props" }] });
      throw new Error("optional lookup failed");
    }));
    renderIn(<Model3dForm />);
    await waitFor(() => expect((screen.getByLabelText("Proje") as HTMLSelectElement).value).toBe("p1"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("does not update the selected project's work list after the form unmounts", async () => {
    let resolveWorks!: (response: Response) => void;
    vi.stubGlobal("fetch", vi.fn((url: string) => url === "/api/projects" ? Promise.resolve(json({ projects: [{ id: "p1", name: "Props" }] })) : url === "/api/characters/studio" ? Promise.resolve(json({ characters: [] })) : url.includes("/works") ? new Promise<Response>((resolve) => { resolveWorks = resolve; }) : Promise.resolve(json({ items: [] }))));
    const view = renderIn(<Model3dForm />);
    await waitFor(() => expect(resolveWorks).toBeTypeOf("function"));
    view.unmount();
    await act(async () => { resolveWorks(json({ works: [] })); await Promise.resolve(); });
  });

  it("proje yoksa yeni proje oluşturur, stil seçmeden gönderir ve iptal/ağ/API hatalarını yönetir", async () => {
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects" && !init?.method) return json({ projects: [] });
      if (url === "/api/projects" && init?.method === "POST") return json({ project: { id: "p-created", name: "New 3D" } }, 201);
      if (url === "/api/projects/p-created/works" && !init?.method) return new Promise(() => {});
      if (url === "/api/projects/p-created/works" && init?.method === "POST") return json({ work: { id: "w9", projectId: "p-created" } }, 201);
      return json({});
    });
    vi.stubGlobal("fetch", api);
    renderIn(<Model3dForm />);
    fireEvent.click(await screen.findByRole("button", { name: "Yeni proje" }));
    await waitFor(() => expect(screen.getByLabelText("Proje adı")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Proje adı"), { target: { value: "New 3D" } });
    (document.getElementById("prompt") as HTMLTextAreaElement).value = "Simple chair";
    fireEvent.click(screen.getByRole("button", { name: "Proje oluştur" }));
    await screen.findByLabelText("Proje");
    await submit();
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/projects/p-created/works/w9?detail=1"));
    const postCall = api.mock.calls.find(([url, init]) => url === "/api/projects/p-created/works" && init?.method === "POST");
    expect(JSON.parse(String(postCall?.[1]?.body))).toEqual({ kind: "model3d", input: { prompt: "Simple chair" } });
    cleanup();

    // Proje oluşturma ve iş gönderme hata yanıtları + non-Error throw.
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects" && init?.method === "POST") return json({ error: "Proje reddedildi" }, 400);
      return json({ projects: [] });
    }));
    renderIn(<Model3dForm />);
    fireEvent.click(await screen.findByRole("button", { name: "Yeni proje" }));
    await waitFor(() => expect(screen.getByLabelText("Proje adı")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Proje adı"), { target: { value: "Bad" } });
    fireEvent.click(screen.getByRole("button", { name: "Proje oluştur" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Proje reddedildi"));
    cleanup();

    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "One" }] });
      if (init?.method === "POST") throw "raw-error";
      return json({ works: [] });
    }));
    renderIn(<Model3dForm />);
    await waitFor(() => expect(screen.getByLabelText("Proje")).toBeTruthy());
    (document.getElementById("prompt") as HTMLTextAreaElement).value = "Chair";
    await submit();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("3D model işi tamamlanamadı."));
    cleanup();

    // Proje listesi yükleme hatası ve iş listesi ağ hatası.
    vi.stubGlobal("fetch", vi.fn(async () => json({}, 500)));
    renderIn(<Model3dForm />);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("3D model bilgileri yüklenemedi."));
    cleanup();

    let rejectWorks!: (e: Error) => void;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
      if (url === "/api/projects") return Promise.resolve(json({ projects: [{ id: "p1", name: "One" }] }));
      if (init?.method === "POST") return Promise.resolve(json({ error: "İş başarısız" }, 400));
      return new Promise<Response>((_, rej) => { rejectWorks = rej; });
    }));
    const view = renderIn(<Model3dForm />);
    await waitFor(() => expect(screen.getByLabelText("Proje")).toBeTruthy());
    (document.getElementById("prompt") as HTMLTextAreaElement).value = "Chair";
    await submit();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("İş başarısız"));
    view.unmount();
    rejectWorks(new Error("aborted"));

    // Proje oluşturma JSON hatasız başarısız dönerse yedek mesaj kullanılır.
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects" && init?.method === "POST") return json({}, 400);
      return json({ projects: [] });
    }));
    renderIn(<Model3dForm />);
    fireEvent.click(await screen.findByRole("button", { name: "Yeni proje" }));
    await waitFor(() => expect(screen.getByLabelText("Proje adı")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Proje adı"), { target: { value: "X" } });
    fireEvent.click(screen.getByRole("button", { name: "Proje oluştur" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Proje oluşturulamadı."));
  });

  it("eksik yanıt alanları ve unmount durumlarını yönetir", async () => {
    // Proje ve iş yanıtları boş obje dönerse dizi varsayılanları kullanılır; iş gönderme hatasız 400 dönerse yedek mesaj.
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({});
      return json({}, 400);
    }));
    renderIn(<Model3dForm />);
    fireEvent.click(await screen.findByRole("button", { name: "Yeni proje" }));
    await waitFor(() => expect(screen.getByLabelText("Proje adı")).toBeTruthy());
    cleanup();

    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "One" }] });
      if (init?.method === "POST") return json({}, 400);
      return json({});
    }));
    renderIn(<Model3dForm />);
    await waitFor(() => expect(screen.getByLabelText("Proje")).toBeTruthy());
    (document.getElementById("prompt") as HTMLTextAreaElement).value = "Chair";
    await submit();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("3D model işi tamamlanamadı."));
    cleanup();

    // İş listesi unmount sonrası yanıt gelirse durumu güncellemez.
    let resolveWorks!: (r: Response) => void;
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      if (url === "/api/projects") return Promise.resolve(json({ projects: [{ id: "p1", name: "One" }] }));
      return new Promise<Response>((res) => { resolveWorks = res; });
    }));
    const view = renderIn(<Model3dForm />);
    await waitFor(() => expect(screen.getByLabelText("Proje")).toBeTruthy());
    view.unmount();
    await act(async () => { resolveWorks(json({ works: [] })); });
  });

  it.each(["projesiz", "silinmis-1"])("starts a model without a project when the address says %s", async (wanted) => {
    window.history.replaceState(null, "", `/?project=${wanted}`);
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects/projesiz/works" && init?.method === "POST") return json({ work: { id: "w9", projectId: "projesiz", kind: "model3d", createdAt: "2026-12-22T00:00:00.000Z", done: {}, approved: {}, stats: {}, input: {} } }, 201);
      return json({ projects: [{ id: "p1", name: "Models" }] });
    });
    vi.stubGlobal("fetch", api);
    renderIn(<Model3dForm />);
    await screen.findByRole("option", { name: "Models" });
    (document.getElementById("prompt") as HTMLTextAreaElement).value = "Simple chair";
    await submit();
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/projects/projesiz/works/w9?detail=1"));
  });

  it("PR 63 incelemesi: reddedilen (400) ve ağda düşen istekte yazılan istem korunur; art arda iki gönderim tek iş açar", async () => {
    let mode: "bad" | "offline" | "ok" = "bad";
    let posts = 0;
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Props" }] });
      if (url === "/api/projects/p1/works" && init?.method === "POST") {
        posts += 1;
        if (mode === "bad") return json({ error: "Geçersiz istem" }, 400);
        if (mode === "offline") throw new Error("ağ yok");
        return json({ work: { id: "w1", projectId: "p1" } }, 201);
      }
      return json({ works: [], characters: [], items: [] });
    });
    vi.stubGlobal("fetch", api);
    renderIn(<Model3dForm initialProjectId="p1" />);
    await waitFor(() => expect((screen.getByLabelText("Proje") as HTMLSelectElement).value).toBe("p1"));
    fireEvent.change(screen.getByLabelText("Nesne istemi"), { target: { value: "Pirinç pusula" } });
    await submit();
    expect((await screen.findByRole("alert")).textContent).toContain("Geçersiz istem");
    expect((screen.getByLabelText("Nesne istemi") as HTMLTextAreaElement).value).toBe("Pirinç pusula");
    mode = "offline";
    await submit();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("ağ yok"));
    expect((screen.getByLabelText("Nesne istemi") as HTMLTextAreaElement).value).toBe("Pirinç pusula");
    mode = "ok";
    posts = 0;
    await act(async () => { fireEvent.submit(document.querySelector("form")!); fireEvent.submit(document.querySelector("form")!); });
    expect(posts).toBe(1);
  });
});
