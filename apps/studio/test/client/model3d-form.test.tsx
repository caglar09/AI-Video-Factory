// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Model3dForm } from "../../src/app/model3d-form.tsx";
import { json, renderIn } from "./fixtures.tsx";

const router = { push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); router.push.mockReset(); });

const submit = () => act(async () => { fireEvent.submit(document.querySelector("form")!); });

describe("Model3dForm", () => {
  it("projeleri ve son 3D işlerini yükler, stil paketiyle yeni iş başlatır ve iş sayfasına yönlendirir", async () => {
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Props" }, { id: "p2", name: "Furniture" }] });
      if (url === "/api/projects/p1/works" && !init?.method) {
        return json({
          works: [
            { id: "w0", projectId: "p1", kind: "photo", input: {}, done: {}, approved: {}, stats: {} },
            { id: "w-done", projectId: "p1", kind: "model3d", input: { prompt: "Chair", model3dRecipe: { title: "Oak Chair" } }, done: { review: "t" }, approved: {}, stats: {} },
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
    expect(screen.getByText("Chest")).toBeTruthy();
    expect(screen.getByText("w-pend")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Proje"), { target: { value: "p2" } });
    (document.getElementById("prompt") as HTMLTextAreaElement).value = "A wooden chest";
    fireEvent.change(screen.getByLabelText("Stil paketi (isteğe bağlı)"), { target: { value: "flat-explainer" } });
    await submit();
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/tools/model3d/p2/w-new"));
    const postCall = api.mock.calls.find(([url, init]) => url === "/api/projects/p2/works" && init?.method === "POST");
    expect(JSON.parse(String(postCall?.[1]?.body))).toEqual({ kind: "model3d", input: { prompt: "A wooden chest", stylePackId: "flat-explainer" } });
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
    await waitFor(() => expect(screen.getByLabelText("Proje adı")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Proje adı"), { target: { value: "New 3D" } });
    (document.getElementById("prompt") as HTMLTextAreaElement).value = "Simple chair";
    fireEvent.click(screen.getByRole("button", { name: "Proje oluştur" }));
    await screen.findByLabelText("Proje");
    await submit();
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/tools/model3d/p-created/w9"));
    const postCall = api.mock.calls.find(([url, init]) => url === "/api/projects/p-created/works" && init?.method === "POST");
    expect(JSON.parse(String(postCall?.[1]?.body))).toEqual({ kind: "model3d", input: { prompt: "Simple chair" } });
    cleanup();

    // Proje oluşturma ve iş gönderme hata yanıtları + non-Error throw.
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects" && init?.method === "POST") return json({ error: "Proje reddedildi" }, 400);
      return json({ projects: [] });
    }));
    renderIn(<Model3dForm />);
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

  it("requires a project before starting a model", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ projects: [] })));
    renderIn(<Model3dForm />);
    await screen.findByLabelText("Proje adı");
    await submit();
    expect((await screen.findByRole("alert")).textContent).toBe("Devam etmek için bir proje seçin veya oluşturun.");
  });
});
