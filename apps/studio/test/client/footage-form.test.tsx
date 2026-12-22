// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../src/app/locale-provider.tsx";
import { afterEach, describe, expect, it, vi } from "vitest";

const router = { refresh: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { FootageForm, FOOTAGE_ACCEPT } from "../../src/app/footage-form.tsx";
import { json, renderIn, tr } from "./fixtures.tsx";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  router.push.mockReset();
  window.history.replaceState(null, "", "/");
});

type Upload = (headers: Record<string, string>, body: unknown) => Response | Promise<Response>;

function mockApi({ upload = () => json({ key: "uploads/footage/k.mp4" }), create = () => json({ id: "yeni" }) }: { upload?: Upload; create?: (body: Record<string, unknown>) => Response | Promise<Response> } = {}) {
  const uploads: Record<string, string>[] = [];
  const creates: Record<string, unknown>[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      if (url === "/api/footage") {
        const headers = init.headers as Record<string, string>;
        uploads.push(headers);
        return upload(headers, init.body);
      }
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      creates.push(body);
      return create(body);
    }),
  );
  return { uploads, creates };
}

const pick = (...files: File[]) => act(async () => void fireEvent.change(screen.getByTestId("footage-input"), { target: { files } }));
const submit = () => act(async () => void fireEvent.submit(document.querySelector("form")!));
const button = () => document.querySelector("button.btn-primary") as HTMLButtonElement;

describe("kendi görüntünden Short formu", () => {
  it("seçilen dosyalar sırayla yüklenir; bölüm yüklenenlerle açılır", async () => {
    const api = mockApi();
    renderIn(<FootageForm projectId="project-1" />);
    expect(screen.getByTestId("footage-input").getAttribute("accept")).toBe(FOOTAGE_ACCEPT);
    expect(button().disabled).toBe(true);
    await pick(new File([new Uint8Array([1])], "yol.mp4", { type: "video/mp4" }), new File([new Uint8Array([2])], "eski.mkv"));
    expect(api.uploads).toEqual([
      { "content-type": "video/mp4", "x-file-name": "yol.mp4" },
      { "content-type": "application/octet-stream", "x-file-name": "eski.mkv" },
    ]);
    expect(screen.getAllByText(tr("footage.uploaded"))).toHaveLength(2);
    expect(screen.getByText(tr("footage.summary", { n: 2 }))).toBeTruthy();
    (document.getElementById("texts") as HTMLTextAreaElement).value = "Bir\nİki";
    (document.getElementById("sec") as HTMLInputElement).value = "45";
    fireEvent.click(document.querySelector('input[name="narration"]')!);
    await submit();
    expect(api.creates[0]).toMatchObject({
      projectId: "project-1",
      lang: "tr",
      budgetUsd: 5,
      captions: true,
      music: true,
      sfx: true,
      footage: { uploads: [{ key: "uploads/footage/k.mp4", name: "yol.mp4" }, { key: "uploads/footage/k.mp4", name: "eski.mkv" }], sec: 45, narration: false, transcribe: true, texts: ["Bir", "İki"] },
    });
    expect(router.push).toHaveBeenCalledWith("/episodes/yeni");
  });

  it("loads a project photo from the gallery through the existing footage upload route", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      calls.push(url);
      if (url.startsWith("/api/gallery?")) return json({ items: [{ id: "photo-1", key: "gallery/blobs/aabb.png", media: "image", mimeType: "image/png" }, { id: "photo-2", key: "gallery/blobs/bbcc.png", title: "Cover.png", media: "image", mimeType: "image/png" }, { id: "audio-1", key: "gallery/blobs/audio.wav", media: "audio", mimeType: "audio/wav" }] });
      if (url.startsWith("/api/assets/")) return new Response(new Blob([new Uint8Array([1, 2])], { type: "image/png" }));
      if (url === "/api/footage") return json({ key: "uploads/footage/cafe.png" });
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      expect(body.footage).toMatchObject({ uploads: [{ key: "uploads/footage/cafe.png", name: "photo-1.png" }, { key: "uploads/footage/cafe.png", name: "Cover.png" }] });
      return json({ id: "episode-1" });
    }));
    window.history.replaceState(null, "", "/?galleryItemId=photo-1");
    renderIn(<FootageForm projectId="project-1" />);
    await screen.findByText(tr("footage.uploaded"));
    expect(calls).toContain("/api/assets/gallery/blobs/aabb.png");
    expect(calls).toContain("/api/footage");
    fireEvent.change(await screen.findByLabelText(tr("footage.gallery")), { target: { value: "photo-2" } });
    await waitFor(() => expect(screen.getAllByText(tr("footage.uploaded"))).toHaveLength(2));
    expect(calls).toContain("/api/assets/gallery/blobs/bbcc.png");
    await submit();
    expect(router.push).toHaveBeenCalledWith("/episodes/episode-1");
  });

  it("adds the preselected gallery photo only once even when the effect runs again", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      calls.push(url);
      if (url.startsWith("/api/gallery?")) return json({ items: [{ id: "photo-1", key: "gallery/blobs/aabb.png", title: "Photo 1", media: "image", mimeType: "image/png" }] });
      if (url.startsWith("/api/assets/")) return new Response(new Blob(["png"], { type: "image/png" }));
      return json({ key: "uploads/footage/cafe.png" });
    }));
    window.history.replaceState(null, "", "/?ref=photo-1");
    const view = renderIn(<FootageForm projectId="project-1" />);
    await screen.findByText(tr("footage.uploaded"));
    view.rerender(<LocaleProvider locale="tr"><FootageForm projectId="project-1" /></LocaleProvider>);
    view.rerender(<LocaleProvider locale="tr"><FootageForm projectId="project-1b" /></LocaleProvider>);
    await waitFor(() => expect(calls.filter((url) => url.startsWith("/api/gallery?")).length).toBe(2));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(calls.filter((url) => url === "/api/footage")).toHaveLength(1);
    expect(screen.getAllByText(tr("footage.uploaded"))).toHaveLength(1);
  });

  it("lets a gallery photo be added again after it was removed from the list or failed to upload, but not twice at once", async () => {
    let uploads = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.startsWith("/api/gallery?")) return json({ items: [{ id: "photo-1", key: "gallery/blobs/aabb.png", title: "Photo 1", media: "image", mimeType: "image/png" }] });
      if (url.startsWith("/api/assets/")) return new Response(new Blob(["png"], { type: "image/png" }));
      if (url !== "/api/footage") return json({});
      uploads += 1;
      return uploads === 1 ? json({ error: "boom" }, 500) : json({ key: "uploads/footage/cafe.png" });
    }));
    window.history.replaceState(null, "", "/");
    renderIn(<FootageForm projectId="project-1" />);
    const picker = await screen.findByLabelText(tr("footage.gallery"));
    fireEvent.change(picker, { target: { value: "photo-1" } });
    await waitFor(() => expect(uploads).toBe(1));
    await screen.findByText("boom");
    fireEvent.change(picker, { target: { value: "photo-1" } });
    await screen.findByText(tr("footage.uploaded"));
    fireEvent.change(picker, { target: { value: "photo-1" } });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(uploads).toBe(2);
    fireEvent.click(screen.getAllByLabelText(tr("footage.remove")).at(-1)!);
    fireEvent.change(picker, { target: { value: "photo-1" } });
    await waitFor(() => expect(uploads).toBe(3));
  });

  it("shows gallery fetch, image fetch, and missing image errors without uploading", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.startsWith("/api/gallery?")) return json({ items: [{ id: "photo-2", key: "gallery/blobs/bbcc.png", media: "image", mimeType: "image/png" }] });
      if (url === "/api/assets/gallery/blobs/bbcc.png") return new Response("missing", { status: 404 });
      throw "offline";
    }));
    renderIn(<FootageForm projectId="project-1" />);
    const picker = await screen.findByLabelText(tr("footage.gallery"));
    fireEvent.change(picker, { target: { value: "" } });
    fireEvent.change(picker, { target: { value: "photo-2" } });
    expect(await screen.findByText(tr("footage.galleryFailed"))).toBeTruthy();
    cleanup();

    vi.stubGlobal("fetch", vi.fn(async (url: string) => url.startsWith("/api/gallery?") ? json({ items: [{ id: "photo-3", key: "gallery/blobs/ccdd.png", media: "image", mimeType: "image/png" }] }) : Promise.reject("offline")));
    renderIn(<FootageForm projectId="project-1" />);
    fireEvent.change(await screen.findByLabelText(tr("footage.gallery")), { target: { value: "photo-3" } });
    expect(await screen.findByText(tr("footage.galleryFailed"))).toBeTruthy();

    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("gallery offline"); }));
    renderIn(<FootageForm projectId="project-1" />);
    await waitFor(() => expect(screen.queryByLabelText(tr("footage.gallery"))).toBeNull());

    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => json({})));
    renderIn(<FootageForm projectId="project-1" />);
    await waitFor(() => expect(screen.queryByLabelText(tr("footage.gallery"))).toBeNull());
  });

  it("reddedilen ve ağda düşen yükleme hatayla görünür, kaldırılabilir; yüklenen yoksa gönderilemez", async () => {
    let n = 0;
    mockApi({
      upload: () => {
        n++;
        if (n === 1) return json({ error: "Desteklenmeyen ya da bozuk dosya: a.gif" }, 400);
        if (n === 2) return new Response("x", { status: 413, statusText: "Too Large" });
        throw new Error("ağ yok");
      },
    });
    renderIn(<FootageForm />);
    await pick(new File([], "a.gif"), new File([], "b.mp4"), new File([], "c.mp4"));
    expect(screen.getByText("Desteklenmeyen ya da bozuk dosya: a.gif")).toBeTruthy();
    expect(screen.getByText("Too Large")).toBeTruthy();
    expect(screen.getByText("ağ yok")).toBeTruthy();
    expect(button().disabled).toBe(true);
    for (const b of screen.getAllByLabelText(tr("footage.remove"))) fireEvent.click(b);
    expect(document.querySelectorAll("ul li")).toHaveLength(0);
    // Boş seçim bir şey eklemez.
    await pick();
    await act(async () => void fireEvent.change(screen.getByTestId("footage-input"), { target: { files: null } }));
    expect(document.querySelectorAll("ul li")).toHaveLength(0);
  });

  it("yükleme sürerken düğme bekler; düz hata metni olarak atılan değer de gösterilir", async () => {
    let release!: () => void;
    mockApi({ upload: () => new Promise<Response>((r) => (release = () => r(json({ key: "uploads/footage/k.jpg" })))) });
    renderIn(<FootageForm />);
    await pick(new File([], "a.jpg", { type: "image/jpeg" }));
    expect(button().textContent).toContain(tr("footage.waitUploads"));
    expect(button().disabled).toBe(true);
    await act(async () => release());
    expect(button().disabled).toBe(false);

    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject("düz")));
    renderIn(<FootageForm />);
    await pick(new File([], "a.jpg"));
    expect(screen.getByText("düz")).toBeTruthy();
  });

  it("sunucu hatası ya da ağ hatası gösterilir, form yeniden gönderilebilir", async () => {
    let mode = 0;
    mockApi({
      create: () => {
        mode++;
        if (mode === 1) return json({ error: "Short süresi 15–180 sn olmalı" }, 400);
        if (mode === 2) return new Response("bozuk", { status: 500 });
        throw new Error("ağ");
      },
    });
    renderIn(<FootageForm />);
    await pick(new File([], "a.jpg"));
    await submit();
    expect(screen.getByText("Short süresi 15–180 sn olmalı")).toBeTruthy();
    await submit();
    expect(screen.getByText(tr("form.failed"))).toBeTruthy();
    await submit();
    expect(screen.getByText(tr("form.failed"))).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
    expect(button().disabled).toBe(false);
  });

  it("PR 63 incelemesi: art arda iki gönderim tek bölüm açar", async () => {
    const api = mockApi();
    renderIn(<FootageForm />);
    await pick(new File([new Uint8Array([1])], "yol.mp4", { type: "video/mp4" }));
    await act(async () => { fireEvent.submit(document.querySelector("form")!); fireEvent.submit(document.querySelector("form")!); });
    expect(api.creates).toHaveLength(1);
  });
});
