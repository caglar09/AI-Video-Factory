// @vitest-environment happy-dom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ProjectDetail } from "../../src/lib/projects.ts";
import { ProjectView } from "../../src/app/projects/[id]/project-view.tsx";
import { json, renderIn } from "./fixtures.tsx";

const router = { refresh: vi.fn(), push: vi.fn() };
vi.mock("../../src/app/projects/project-actions", () => ({
  ProjectCoverDialog: ({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) => open ? <div>kapak<button onClick={onClose}>kapak-kapat</button><button onClick={onSaved}>kapak-kaydet</button></div> : null,
  ProjectDeleteDialog: ({ open, onClose, onDeleted }: { open: boolean; onClose: () => void; onDeleted: () => void }) => open ? <div>silme<button onClick={onClose}>silme-kapat</button><button onClick={onDeleted}>silme-sil</button></div> : null,
}));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
const detail = {
  summary: { project: { id: "p1", name: "Deniz", createdAt: "2026-12-01" }, autoVideo: false },
  works: [{ work: { id: "v1", projectId: "p1", kind: "video", input: { episodeId: "ep1" } }, status: { status: "waiting", gate: "script" }, title: "Hikâye", href: "/videos/ep1" }],
  gallery: [{ id: "pic1", title: "Liman", key: "gallery/liman.png", media: "image", source: { kind: "photo", projectId: "p1", workId: "w1" } }], characters: [],
} as unknown as ProjectDetail;

afterEach(() => { cleanup(); vi.unstubAllGlobals(); router.refresh.mockReset(); router.push.mockReset(); });

it("filters the grid and links a waiting script to its stop", () => {
  {
    const view = renderIn(<ProjectView detail={detail} />);
    // Video kartında başlık yalnız altta yazar; bekleyen satırı durağı da söyler.
    expect(screen.getAllByText("Hikâye")).toHaveLength(1);
    expect(screen.getByText("Hikâye, senaryo hazır")).toBeTruthy();
    view.unmount();
  }
  renderIn(<ProjectView detail={detail} />);
  expect(screen.getByRole("link", { name: "Senaryoyu oku" }).getAttribute("href")).toBe("/videos/ep1/script");
  expect(screen.getByText("Liman")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Video 1/ }));
  expect(screen.queryByText("Liman")).toBeNull();
  expect(screen.getByRole("link", { name: /Hikâye/ })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Oyun varlığı 0/ }));
  expect(screen.getByText("Henüz bu türde üretim yok.")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Üretmeye başla" }).getAttribute("href")).toContain("tool=game-asset");
});

it("renames on Enter, cancels on Escape, and shows save errors", async () => {
  const api = vi.fn(async () => json({ project: {} }));
  vi.stubGlobal("fetch", api);
  renderIn(<ProjectView detail={detail} />);
  fireEvent.click(screen.getByRole("button", { name: "Yeniden adlandır" }));
  let input = screen.getByRole("textbox", { name: "Yeni proje adı" });
  fireEvent.change(input, { target: { value: "Ada" } });
  fireEvent.keyDown(input, { key: "Escape" });
  expect(screen.getByRole("heading", { name: "Deniz" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Yeniden adlandır" }));
  input = screen.getByRole("textbox", { name: "Yeni proje adı" });
  fireEvent.change(input, { target: { value: "Ada" } });
  fireEvent.submit(input.closest("form")!);
  await waitFor(() => expect(api).toHaveBeenCalledWith("/api/projects/p1", expect.objectContaining({ body: JSON.stringify({ name: "Ada" }) })));
  await waitFor(() => expect(router.refresh).toHaveBeenCalled());
  fireEvent.click(screen.getByRole("button", { name: "Yeniden adlandır" }));
  vi.stubGlobal("fetch", vi.fn(async () => json({ error: "offline" }, 500)));
  fireEvent.submit(screen.getByRole("textbox", { name: "Yeni proje adı" }).closest("form")!);
  await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("offline"));
});

it("renders English labels and an actionable next step", () => {
  renderIn(<ProjectView detail={{ ...detail, works: [], gallery: [] }} next={{ kind: "first", href: "/?tool=video&project=p1" }} />, "en");
  expect(screen.getByRole("link", { name: /Next: your first video/ }).getAttribute("href")).toBe("/?tool=video&project=p1");
  expect(screen.getByRole("button", { name: /All 0/ })).toBeTruthy();
});

it("shows one card per project character and counts characters, not their pictures", () => {
  const looks = [
    { id: "mira", name: "Mira", image: "gallery/mira.png", looks: ["gallery/a.png", "gallery/b.png"], status: "half" as const, state: "incomplete" as const, member: true },
    { id: "ali", name: "Ali", image: "gallery/ali.png", looks: [], status: "ready" as const, state: "ready" as const, member: true },
    { id: "can", name: "Can", looks: [], status: "none" as const, state: "none" as const, member: true },
    { id: "ece", name: "Ece", looks: [], status: "drawn" as const, state: "none" as const, member: false },
  ];
  const picture = { id: "c1", title: "Sol görünüm", key: "gallery/a.png", media: "image", createdAt: "2026-12-01T00:00:00Z", source: { kind: "character", projectId: "p1", workId: "w2" } };
  const data = { ...detail, gallery: [...detail.gallery, picture], works: [{ ...detail.works[0]!, status: { status: "waiting", gate: "main" } }] } as unknown as ProjectDetail;
  const { container } = renderIn(<ProjectView detail={data} characters={looks} />);
  expect(screen.queryByText("Sol görünüm")).toBeNull();
  expect(screen.getByRole("button", { name: /Karakter 3/ })).toBeTruthy();
  expect(screen.getByRole("button", { name: /Hepsi 5/ })).toBeTruthy();
  const cards = container.querySelectorAll("[data-part=karakter-karti]");
  expect([...cards].map((card) => card.getAttribute("href"))).toEqual(["/characters/mira", "/characters/ali", "/characters/can"]);
  expect(cards[0]!.querySelectorAll("img")).toHaveLength(2);
  expect(screen.getByRole("link", { name: /Hikâye/ }).textContent).toContain("Sonuçlara bakmanı bekliyor");
  fireEvent.click(screen.getByRole("button", { name: /Karakter 3/ }));
  expect(screen.queryByRole("link", { name: /Hikâye/ })).toBeNull();
});

const menu = (item: string) => { fireEvent.click(screen.getByRole("button", { name: "Deniz için diğer işlemler" })); fireEvent.click(screen.getByRole("menuitem", { name: item })); };

it("opens the cover and delete dialogs from the menu", () => {
  renderIn(<ProjectView detail={detail} />);
  menu("Kapak resmini değiştir");
  fireEvent.click(screen.getByText("kapak-kapat"));
  expect(screen.queryByText("kapak")).toBeNull();
  menu("Kapak resmini değiştir");
  fireEvent.click(screen.getByText("kapak-kaydet"));
  expect(router.refresh).toHaveBeenCalledTimes(1);
  menu("Sil");
  fireEvent.click(screen.getByText("silme-kapat"));
  expect(screen.queryByText("silme")).toBeNull();
  menu("Sil");
  fireEvent.click(screen.getByText("silme-sil"));
  expect(router.push).toHaveBeenCalledWith("/projects");
});

it("shows every kind of waiting row, keeps the tab in the address and handles missing data", async () => {
  const at = "2026-12-01T00:00:00Z";
  const work = (id: string, kind: string, status: object, extra: object = {}, title = id) => ({ work: { id, projectId: "p1", kind, input: {}, ...extra }, status, title });
  const works = [
    work("foto", "photo", { status: "error" }, { lastError: { stage: "generate", message: "x", at } }),
    work("durdu", "character", { status: "stalled" }, { stoppedAt: at }),
    work("kadro", "video", { status: "waiting", gate: "concept" }),
    work("senaryo", "video", { status: "waiting", gate: "script" }),
    { ...work("silik", "video", { status: "completed" }), episodeDeleted: true },
  ];
  const gallery = [
    { id: "m1", key: "gallery/m.glb", media: "model3d", createdAt: at, source: { kind: "model3d", projectId: "p1", workId: "yok" } },
    { id: "m2", title: "Tabure", key: "gallery/n.glb", media: "model3d", createdAt: at, source: { kind: "model3d", projectId: "p1", workId: "durdu" } },
    { id: "i1", key: "gallery/i.png", media: "image", createdAt: at, source: { kind: "photo", projectId: "p1", workId: "foto" } },
  ];
  const api = vi.fn(async () => json({}, 500));
  vi.stubGlobal("fetch", api);
  const replace = vi.spyOn(window.history, "replaceState");
  const data = { ...detail, summary: { ...detail.summary, autoVideo: true }, works, gallery } as unknown as ProjectDetail;
  renderIn(<ProjectView detail={data} />);
  expect(screen.getAllByRole("link", { name: "Devam et" })).toHaveLength(2);
  expect(screen.getByRole("link", { name: "Kadroya bak" })).toBeTruthy();
  expect(screen.getByText("Bağlı video silinmiş")).toBeTruthy();
  expect(screen.getByRole("link", { name: /Tabure/ }).getAttribute("href")).toContain("/works/durdu");
  expect(screen.getByAltText("Üretilen görsel")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Fotoğraf 1/ }));
  expect(replace).toHaveBeenLastCalledWith(null, "", expect.stringContaining("photo"));
  fireEvent.click(screen.getByRole("button", { name: /Hepsi/ }));
  expect(replace).toHaveBeenLastCalledWith(null, "", "/projects/p1");
  replace.mockRestore();
  fireEvent.click(screen.getByRole("button", { name: "Yeniden adlandır" }));
  const field = screen.getByRole("textbox", { name: "Yeni proje adı" });
  fireEvent.change(field, { target: { value: "  " } });
  fireEvent.submit(field.closest("form")!);
  expect(api).not.toHaveBeenCalled();
  fireEvent.keyDown(field, { key: "a" });
  fireEvent.change(field, { target: { value: "Ada" } });
  fireEvent.submit(field.closest("form")!);
  await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("İşlem başarısız"));
  expect(api).toHaveBeenCalledWith("/api/projects/p1", expect.objectContaining({ body: JSON.stringify({ name: "Ada", promote: true }) }));
  vi.stubGlobal("fetch", vi.fn(async () => { throw "x"; }));
  fireEvent.submit(screen.getByRole("textbox", { name: "Yeni proje adı" }).closest("form")!);
  await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("İşlem başarısız"));
});

it("shows the system project without settings or renaming", () => {
  const data = { ...detail, summary: { project: { id: "projesiz", name: "Projesiz", kind: "inbox" } }, works: [], gallery: [] } as unknown as ProjectDetail;
  renderIn(<ProjectView detail={data} initialKind="video" />);
  expect(screen.queryByRole("button", { name: "Yeniden adlandır" })).toBeNull();
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(screen.getByRole("link", { name: "Üretmeye başla" }).getAttribute("href")).toBe("/?tool=video");
  expect(screen.getByRole("link", { name: "Stüdyoda aç" }).getAttribute("href")).toBe("/");
});

it("names every waiting stop and says why a half-done character stopped", () => {
  const at = "2026-12-01T00:00:00Z";
  const work = (id: string, kind: string, status: object, extra: object = {}, input: object = {}) => ({ work: { id, projectId: "p1", kind, input, createdAt: at, ...extra }, status, title: id });
  const works = [
    work("izle", "video", { status: "waiting", gate: "preview" }),
    work("tutar", "video", { status: "waiting", gate: "cost" }),
    work("yarim", "character", { status: "error" }, { lastError: { stage: "review", message: "Kontrol servisi cevap vermedi.", at } }, { characterId: "evliya" }),
    work("tek", "character", { status: "stalled" }, {}, { characterId: "mira" }),
    work("bozuk", "video", { status: "error" }),
    work("bitti", "video", { status: "completed" }),
    work("kare", "video", { status: "completed" }),
  ];
  const person = (id: string, looks: string[]) => ({ id, name: id, image: looks[0], looks, status: "half" as const, state: "stopped" as const, member: true });
  const data = { ...detail, works, gallery: [] } as unknown as ProjectDetail;
  renderIn(<ProjectView detail={data} characters={[person("evliya", ["gallery/a.png"]), person("mira", Array.from({ length: 11 }, (_, n) => `gallery/b${n}.png`))]} videos={{ bitti: { text: "İlk cümle." }, kare: { image: "assets/stills/k.jpg", text: "x" } }} />);
  expect(screen.getByRole("link", { name: "Önizlemeyi izle" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "Tutarı gör" })).toBeTruthy();
  expect(screen.getByText("evliya karakterinin görünümleri yarım kaldı")).toBeTruthy();
  expect(screen.getByText(/^1 resim çizildi\. /)).toBeTruthy();
  expect(screen.getByText("11 resim çizildi. Kaldığı yerden devam edebilirsin.")).toBeTruthy();
  expect(screen.getAllByText("Karakter, durdu")).toHaveLength(2);
  expect(screen.getByText("Video, durdu")).toBeTruthy();
  expect(screen.getByText("İlk cümle.")).toBeTruthy();
  expect(document.querySelector('img[src="/api/assets/assets/stills/k.jpg"]')).toBeTruthy();
});

it("says when a picture was made", () => {
  vi.useFakeTimers({ now: new Date(2026, 11, 23, 12, 0), toFake: ["Date"] });
  const picture = (id: string, date: Date) => ({ id, title: id, key: `gallery/${id}.png`, media: "image", createdAt: date.toISOString(), source: { kind: "photo", projectId: "p1", workId: "w" } });
  const gallery = [picture("bugun", new Date(2026, 11, 23, 9, 1)), picture("dun", new Date(2026, 11, 22, 20, 8)), picture("eski", new Date(2026, 10, 1, 8, 0))];
  renderIn(<ProjectView detail={{ ...detail, works: [], gallery } as unknown as ProjectDetail} />);
  expect(screen.getByText("Fotoğraf, bugün 09:01")).toBeTruthy();
  expect(screen.getByText("Fotoğraf, dün 20:08")).toBeTruthy();
  expect(screen.getByText("Fotoğraf, 01.11.2026")).toBeTruthy();
  cleanup();
  renderIn(<ProjectView detail={{ ...detail, works: [], gallery } as unknown as ProjectDetail} />, "en");
  expect(screen.getByText(/Photo, today /)).toBeTruthy();
  vi.useRealTimers();
});

it("lists waiting stops before half-done ones and drops the title's last full stop", () => {
  const work = (id: string, status: object, title: string) => ({ work: { id, projectId: "p1", kind: "video", input: {}, createdAt: "2026-12-01T00:00:00Z" }, status, title });
  const works = [work("a", { status: "error" }, "Akşam ışığı."), work("b", { status: "waiting", gate: "cost" }, "Rüya")];
  renderIn(<ProjectView detail={{ ...detail, works, gallery: [] } as unknown as ProjectDetail} />);
  const rows = [...document.querySelectorAll("[data-part=bekleyenler] li p:first-child")].map((row) => row.textContent);
  expect(rows).toHaveLength(2);
  expect(rows[0]).toContain("Rüya");
  expect(rows[1]).toBe("Akşam ışığı yarım kaldı");
});

it("video kartından onayla siler; sunucunun reddi pencerede kalır", async () => {
  const api = vi.fn(async (_url: string, _init?: RequestInit) => json({ results: [{ ok: false, error: "İş sürüyor." }] }));
  vi.stubGlobal("fetch", api);
  renderIn(<ProjectView detail={detail} />);
  const open = () => {
    fireEvent.click(screen.getByRole("button", { name: "Hikâye için diğer işlemler" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Sil" }));
  };
  open();
  expect(screen.getByRole("dialog")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Vazgeç" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(api).not.toHaveBeenCalled();

  open();
  fireEvent.click(screen.getByRole("button", { name: "Kapat" }));
  expect(screen.queryByRole("dialog")).toBeNull();

  open();
  fireEvent.click(screen.getByRole("button", { name: "Videoyu sil" }));
  await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Silinemedi: İş sürüyor."));
  expect(api).toHaveBeenCalledWith("/api/jobs/hub", expect.objectContaining({ method: "DELETE", body: JSON.stringify({ items: [{ id: "v1", projectId: "p1" }], done: true }) }));
  expect(router.refresh).not.toHaveBeenCalled();

  // Sonuçsuz yanıtlar: sunucu iletisi, o da yoksa genel cümle.
  vi.stubGlobal("fetch", vi.fn(async () => json({ error: "offline" }, 500)));
  fireEvent.click(screen.getByRole("button", { name: "Videoyu sil" }));
  await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Silinemedi: offline"));
  vi.stubGlobal("fetch", vi.fn(async () => json({}, 500)));
  fireEvent.click(screen.getByRole("button", { name: "Videoyu sil" }));
  await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/^Silinemedi: (?!offline)/));

  vi.stubGlobal("fetch", vi.fn(async () => json({ results: [{ ok: true }] })));
  fireEvent.click(screen.getByRole("button", { name: "Videoyu sil" }));
  await waitFor(() => expect(router.refresh).toHaveBeenCalled());
  expect(screen.queryByRole("dialog")).toBeNull();
});
