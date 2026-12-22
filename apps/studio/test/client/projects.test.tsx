// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProjectDeleteImpact, ProjectSummary } from "@ys/pipeline/light";
import { json, renderIn } from "./fixtures.tsx";

const router = { refresh: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { ProjectsBoard } from "../../src/app/projects/projects-board.tsx";
import { ProjectActions } from "../../src/app/projects/project-actions.tsx";
import { PhotoRetryButton } from "../../src/app/projects/[id]/photo-retry-button.tsx";
import { ProjectDefaults } from "../../src/app/projects/[id]/project-defaults.tsx";
import { ProjectMigration } from "../../src/app/projects/project-migration.tsx";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  router.refresh.mockReset();
  router.push.mockReset();
});

const emptyByKind = (): ProjectSummary["byKind"] => ({
  video: { works: 0, outputs: 0, running: 0, waiting: 0, error: 0, done: 0 },
  photo: { works: 0, outputs: 0, running: 0, waiting: 0, error: 0, done: 0 },
  character: { works: 0, outputs: 0, running: 0, waiting: 0, error: 0, done: 0 },
  "game-asset": { works: 0, outputs: 0, running: 0, waiting: 0, error: 0, done: 0 },
  model3d: { works: 0, outputs: 0, running: 0, waiting: 0, error: 0, done: 0 },
});

const makeSummary = (over: Partial<ProjectSummary> & { id: string; name: string }): ProjectSummary => ({
  project: { id: over.id, name: over.name, createdAt: "2026-12-03T10:00:00.000Z", ...(over.autoVideo ? { kind: "auto-video" } : {}) },
  autoVideo: over.autoVideo ?? false,
  totalWorks: over.totalWorks ?? 0,
  totalOutputs: over.totalOutputs ?? 0,
  running: over.running ?? 0,
  waiting: over.waiting ?? 0,
  error: over.error ?? 0,
  done: over.done ?? 0,
  byKind: over.byKind ?? emptyByKind(),
  lastOutputAt: over.lastOutputAt,
  lastActivityAt: over.lastActivityAt ?? "2026-12-03T10:00:00.000Z",
  cost: over.cost ?? { mediaMicros: 0, agentMicros: 0, totalMicros: 0 },
});

describe("ProjectsBoard & ProjectCard", () => {
  it("shows empty state, creates default Genel project, and supports form creation and error handling", async () => {
    const api = vi.fn(async (_url: string, _init?: RequestInit) => json({ project: { id: "genel", name: "Genel" } }, 201));
    vi.stubGlobal("fetch", api);
    renderIn(<ProjectsBoard initialProjects={[]} />);
    expect(screen.getByText("Henüz proje yok.")).toBeTruthy();

    await act(async () => fireEvent.click(screen.getByRole("button", { name: '"Genel" projesini oluştur' })));
    expect(api).toHaveBeenCalledWith("/api/projects", expect.objectContaining({ method: "POST", body: JSON.stringify({ name: "Genel" }) }));
    expect(router.refresh).toHaveBeenCalledTimes(1);

    (document.getElementById("new-project-name") as HTMLInputElement).value = "Yeni";
    fireEvent.change(document.getElementById("new-project-name")!, { target: { value: "Yeni" } });
    await act(async () => fireEvent.submit(document.querySelector("form")!));
    expect(router.refresh).toHaveBeenCalledTimes(2);
    cleanup();

    vi.stubGlobal("fetch", vi.fn(async () => new Response("bad", { status: 500 })));
    renderIn(<ProjectsBoard initialProjects={[]} />);
    fireEvent.change(document.getElementById("new-project-name")!, { target: { value: "Hata0" } });
    await act(async () => fireEvent.submit(document.querySelector("form")!));
    expect(screen.getByRole("alert").textContent).toBe("İşlem başarısız");
    cleanup();

    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "Proje adı reddedildi" }, 400)));
    renderIn(<ProjectsBoard initialProjects={[]} />);
    fireEvent.change(document.getElementById("new-project-name")!, { target: { value: "Hata" } });
    await act(async () => fireEvent.submit(document.querySelector("form")!));
    expect(screen.getByRole("alert").textContent).toBe("Proje adı reddedildi");
    cleanup();

    vi.stubGlobal("fetch", vi.fn(async () => { throw "offline"; }));
    renderIn(<ProjectsBoard initialProjects={[]} />);
    fireEvent.change(document.getElementById("new-project-name")!, { target: { value: "Hata2" } });
    await act(async () => fireEvent.submit(document.querySelector("form")!));
    expect(screen.getByRole("alert").textContent).toBe("İşlem başarısız");
  });

  it("renders project counts and filters by search", () => {
    const byKind = emptyByKind();
    byKind.photo = { works: 3, outputs: 2, running: 1, waiting: 1, error: 1, done: 0 };
    const regular = makeSummary({
      id: "p1", name: "Portre", totalWorks: 3, totalOutputs: 2, running: 1, waiting: 1, error: 1, byKind,
      lastOutputAt: "2026-12-04T09:00:00.000Z", cost: { mediaMicros: 40_000, agentMicros: 10_000, totalMicros: 50_000 },
    });
    renderIn(<ProjectsBoard initialProjects={[regular]} />);

    expect(screen.getByRole("link", { name: "Portre" }).getAttribute("href")).toBe("/projects/p1");
    expect(screen.getByText("1 çalışıyor", { exact: false })).toBeTruthy();
    expect(screen.getByText("1 onay bekliyor", { exact: false })).toBeTruthy();
    expect(screen.getByText("1 hata", { exact: false })).toBeTruthy();

    fireEvent.change(document.getElementById("search-projects")!, { target: { value: "bulunmayan" } });
    expect(screen.getByRole("status").textContent).toBe("Aramayla eşleşen proje bulunamadı.");

  });
});

describe("Projesiz üretimler kartı", () => {
  it("yalnız üretim varken ve arama yokken görünür; yeniden adlandırma ve silme sunmaz", () => {
    const summary = makeSummary({ id: "projesiz", name: "Projesiz", totalWorks: 1, running: 1 });
    const inbox = { ...summary, project: { ...summary.project, kind: "inbox" as const } };
    const view = renderIn(<ProjectsBoard initialProjects={[makeSummary({ id: "p1", name: "Portre" })]} inbox={inbox} />);
    expect(screen.getByRole("link", { name: "Projesiz üretimler" }).getAttribute("href")).toBe("/projects/projesiz");
    expect(screen.getAllByRole("button", { name: "Yeniden adlandır" })).toHaveLength(1);
    fireEvent.change(document.getElementById("search-projects")!, { target: { value: "Portre" } });
    expect(screen.queryByRole("link", { name: "Projesiz üretimler" })).toBeNull();
    view.unmount();
    renderIn(<ProjectsBoard initialProjects={[]} inbox={{ ...inbox, totalWorks: 0 }} />);
    expect(screen.queryByRole("link", { name: "Projesiz üretimler" })).toBeNull();
  });
});

describe("ProjectDefaults", () => {
  it("saves the optional style and character defaults and reports errors", async () => {
    const api = vi.fn(async () => json({ project: { id: "p1" } }));
    vi.stubGlobal("fetch", api);
    renderIn(<ProjectDefaults projectId="p1" stylePackId="flat-explainer" characterIds={["mira"]} characters={[{ id: "mira", name: "Mira" }]} />);
    const styleRow = within(screen.getByRole("group", { name: "Varsayılan stil" }));
    expect(styleRow.getByText("Düz anlatım (explainer)")).toBeTruthy();
    // Stil penceresinden "Stilsiz devam et": varsayılan stil kalkar.
    fireEvent.click(styleRow.getByRole("button", { name: "Değiştir" }));
    expect(screen.getByRole("dialog", { name: "Projenin stilini seç" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Stilsiz devam et" }));
    expect(styleRow.getByText("Stil yok")).toBeTruthy();
    const characterSet = screen.getByLabelText("Varsayılan karakter seti") as HTMLSelectElement;
    characterSet.options[0]!.selected = true;
    fireEvent.change(characterSet);
    fireEvent.click(styleRow.getByRole("button", { name: "Değiştir" }));
    fireEvent.click(screen.getByRole("button", { name: "Düz anlatım (explainer)" }));
    fireEvent.click(screen.getByRole("button", { name: "Bu stili kullan" }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Kaydet" })));
    expect(api).toHaveBeenCalledWith("/api/projects/p1", expect.objectContaining({ method: "PATCH", body: JSON.stringify({ defaultStylePackId: "flat-explainer", defaultCharacterIds: ["mira"] }) }));
    expect(screen.getByRole("status").textContent).toBe("Proje varsayılanları kaydedildi.");
    fireEvent.click(styleRow.getByRole("button", { name: "Değiştir" }));
    fireEvent.click(screen.getByRole("button", { name: "Stilsiz devam et" }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Kaydet" })));
    expect(api).toHaveBeenLastCalledWith("/api/projects/p1", expect.objectContaining({ body: JSON.stringify({ defaultStylePackId: null, defaultCharacterIds: ["mira"] }) }));

    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "offline" }, 500)));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Kaydet" })));
    expect(screen.getByRole("status").textContent).toBe("offline");

    vi.stubGlobal("fetch", vi.fn(async () => json({}, 500)));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Kaydet" })));
    expect(screen.getByRole("status").textContent).toBe("İşlem başarısız");
    vi.stubGlobal("fetch", vi.fn(async () => { throw "offline"; }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Kaydet" })));
    expect(screen.getByRole("status").textContent).toBe("İşlem başarısız");
  });
});

describe("ProjectMigration", () => {
  it("previews before applying, reports the result, and can roll back", async () => {
    const api = vi.fn(async (_url: string, init?: RequestInit) => {
      const action = (JSON.parse(String(init?.body)) as { action: string }).action;
      return json(action === "preview"
        ? { createdDefault: true, linkedEpisodes: 2, markedProjects: 1, skippedEpisodes: 1, skippedEpisodeIds: ["e-skip"] }
        : action === "apply"
          ? { linkedEpisodes: 2, markedProjects: 1, skippedEpisodes: 1, skippedEpisodeIds: ["e-skip"] }
          : { removedWorks: 2, restoredProjects: 1 });
    });
    vi.stubGlobal("fetch", api);
    renderIn(<ProjectMigration />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Değişiklikleri önizle" })));
    expect(screen.getByRole("status").textContent).toContain("2 video bağlanacak");
    expect(screen.getByRole("status").textContent).toContain("Atlanan videolar: e-skip");
    expect(api).toHaveBeenLastCalledWith("/api/projects/migrate", expect.objectContaining({ body: JSON.stringify({ action: "preview" }) }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Migrasyonu uygula" })));
    expect(screen.getByRole("status").textContent).toContain("2 video bağlandı");
    expect(screen.getByRole("status").textContent).toContain("Atlanan videolar: e-skip");
    expect(router.refresh).toHaveBeenCalledTimes(1);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Migrasyonu geri al" })));
    expect(screen.getByRole("status").textContent).toContain("2 üretim bağlantısı kaldırıldı");
    expect(api).toHaveBeenLastCalledWith("/api/projects/migrate", expect.objectContaining({ body: JSON.stringify({ action: "rollback" }) }));
  });

  it("does not offer apply for an empty preview, and reports request errors", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ createdDefault: false, linkedEpisodes: 0, markedProjects: 0, skippedEpisodes: 0 })));
    renderIn(<ProjectMigration />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Değişiklikleri önizle" })));
    expect(screen.getByRole("status").textContent).toBe("Uygulanacak değişiklik yok.");
    expect((screen.getByRole("button", { name: "Migrasyonu uygula" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Vazgeç" }));
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "Sunucu reddetti" }, 500)));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Değişiklikleri önizle" })));
    expect(screen.getByRole("alert").textContent).toBe("Sunucu reddetti");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("bad", { status: 500 })));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Değişiklikleri önizle" })));
    expect(screen.getByRole("alert").textContent).toBe("İşlem başarısız");
    vi.stubGlobal("fetch", vi.fn(async () => { throw "offline"; }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Değişiklikleri önizle" })));
    expect(screen.getByRole("alert").textContent).toBe("İşlem başarısız");
  });

  it("handles changed previews, no-op applies, and missing API error text", async () => {
    const api = vi.fn(async (_url: string, init?: RequestInit) => {
      const action = (JSON.parse(String(init?.body)) as { action: string }).action;
      return action === "preview"
        ? json({ createdDefault: false, linkedEpisodes: 1, markedProjects: 0, skippedEpisodes: 0 })
        : json({ createdDefault: false, linkedEpisodes: 0, markedProjects: 0, skippedEpisodes: 0 });
    });
    vi.stubGlobal("fetch", api);
    renderIn(<ProjectMigration />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Değişiklikleri önizle" })));
    expect(screen.getByRole("status").textContent).toContain("Videolar \"Projesiz üretimler\"e bağlanacak");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Migrasyonu uygula" })));
    expect(screen.queryByRole("button", { name: "Migrasyonu geri al" })).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => json({}, 500)));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Değişiklikleri önizle" })));
    expect(screen.getByRole("alert").textContent).toBe("İşlem başarısız");
  });
});

describe("ProjectActions", () => {
  it("renames and cancels rename; an old auto project is promoted by renaming", async () => {
    const api = vi.fn(async () => json({ project: { id: "p1", name: "Yeni Ad" } }));
    vi.stubGlobal("fetch", api);
    renderIn(<ProjectActions projectId="p1" projectName="Eski Ad" autoVideo running={false} />);

    fireEvent.click(screen.getByRole("button", { name: "Yeniden adlandır" }));
    fireEvent.change(screen.getByLabelText("Yeni proje adı"), { target: { value: "Yeni Ad" } });
    await act(async () => fireEvent.submit(document.querySelector("form")!));
    expect(api).toHaveBeenCalledWith("/api/projects/p1", expect.objectContaining({
      method: "PATCH",
      body: JSON.stringify({ name: "Yeni Ad", promote: true }),
    }));
    expect(router.refresh).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Yeniden adlandır" }));
    fireEvent.click(screen.getByRole("button", { name: "İptal" }));
    expect(screen.queryByLabelText("Yeni proje adı")).toBeNull();

    expect(screen.queryByRole("button", { name: "Normal projeye taşı" })).toBeNull();
    cleanup();

    // autoVideo=false iken yeniden adlandırma promote içermez
    renderIn(<ProjectActions projectId="p2" projectName="Düz" autoVideo={false} running={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Yeniden adlandır" }));
    fireEvent.change(screen.getByLabelText("Yeni proje adı"), { target: { value: "Düz 2" } });
    await act(async () => fireEvent.submit(document.querySelector("form")!));
    expect(api).toHaveBeenLastCalledWith("/api/projects/p2", expect.objectContaining({
      method: "PATCH",
      body: JSON.stringify({ name: "Düz 2" }),
    }));
  });

  it("handles rename errors", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "Ad geçersiz" }, 400)));
    renderIn(<ProjectActions projectId="p1" projectName="Ad" autoVideo running={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Yeniden adlandır" }));
    await act(async () => fireEvent.submit(document.querySelector("form")!));
    expect(screen.getByRole("alert").textContent).toBe("Ad geçersiz");

    vi.stubGlobal("fetch", vi.fn(async () => { throw "offline"; }));
    await act(async () => fireEvent.submit(document.querySelector("form")!));
    expect(screen.getByRole("alert").textContent).toBe("İşlem başarısız");

    vi.stubGlobal("fetch", vi.fn(async () => json({}, 400)));
    await act(async () => fireEvent.submit(document.querySelector("form")!));
    expect(screen.getByRole("alert").textContent).toBe("İşlem başarısız");

  });

  it("asks what happens to the productions, with cancel focused and neither mode preselected", async () => {
    const impact: ProjectDeleteImpact = {
      project: { id: "p1", name: "P1", createdAt: "2026-12-01T00:00:00.000Z" },
      worksCount: 4,
      galleryItemsCount: 7,
      videoWorksCount: 1,
      episodeIds: ["e1"],
      hasRunningWork: false,
      keep: { moved: 4 },
      withWorks: { deleted: 3, shared: 1 },
    };
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects/p1?impact=1") return json({ impact });
      if (url.startsWith("/api/projects/p1?mode=") && init?.method === "DELETE") return json({ ok: true });
      return json({});
    });
    vi.stubGlobal("fetch", api);
    const open = () => screen.getByRole("button", { name: "Sil" });
    const keep = () => screen.getByRole("button", { name: /Üretimleri projesize taşı/ });
    const withWorks = () => screen.getByRole("button", { name: /Üretimleriyle birlikte sil/ });

    renderIn(<ProjectActions projectId="p1" projectName="P1" autoVideo={false} running={false} />);
    await act(async () => fireEvent.click(open()));
    expect(screen.getByText('"P1" projesi silinsin mi?')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Vazgeç" }));
    await waitFor(() => expect(screen.getByText("4 üretim silinmez, Projesiz üretimler'e geçer")).toBeTruthy());
    expect(screen.getByText("3 üretim kalıcı olarak silinir")).toBeTruthy();
    expect(screen.getByText("1 üretim başka projede ya da bir karakterde kullanıldığı için kalır")).toBeTruthy();
    // Başka tuş pencereyi kapatmaz; Esc kapatır ve odak "Sil"e döner.
    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "a" });
    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(document.activeElement).toBe(open());

    fireEvent.click(open());
    await act(async () => fireEvent.click(keep()));
    expect(api).toHaveBeenCalledWith("/api/projects/p1?mode=keep", expect.objectContaining({ method: "DELETE" }));
    expect(router.refresh).toHaveBeenCalledTimes(1);
    cleanup();

    // initialImpact ile direkt açılma ve silince redirect
    renderIn(<ProjectActions projectId="p1" projectName="P1" autoVideo={false} running={false} initialImpact={impact} redirectAfterDelete="/projects" />);
    fireEvent.click(open());
    await act(async () => fireEvent.click(withWorks()));
    expect(api).toHaveBeenCalledWith("/api/projects/p1?mode=with-works", expect.objectContaining({ method: "DELETE" }));
    expect(router.push).toHaveBeenCalledWith("/projects");
    cleanup();

    // Silme çalışan işte devre dışı; pencere açıldıktan sonra başlayan iş iki seçeneği de kapatır.
    renderIn(<ProjectActions projectId="p1" projectName="P1" autoVideo={false} running />);
    expect((open() as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    renderIn(<ProjectActions projectId="p1" projectName="P1" autoVideo={false} running={false} initialImpact={{ ...impact, hasRunningWork: true }} />);
    fireEvent.click(open());
    expect((keep() as HTMLButtonElement).disabled).toBe(true);
    expect((withWorks() as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Çalışan iş varken silinemez")).toBeTruthy();
    cleanup();

    // Impact hatası ve silme hatası
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "Etki alınamadı" }, 500)));
    renderIn(<ProjectActions projectId="p1" projectName="P1" autoVideo={false} running={false} />);
    await act(async () => fireEvent.click(open()));
    expect(screen.getByRole("alert").textContent).toBe("Etki alınamadı");
    fireEvent.click(screen.getByRole("button", { name: "Vazgeç" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    cleanup();

    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "Silinemedi" }, 409)));
    renderIn(<ProjectActions projectId="p1" projectName="P1" autoVideo={false} running={false} initialImpact={impact} />);
    fireEvent.click(open());
    await act(async () => fireEvent.click(keep()));
    expect(screen.getByRole("alert").textContent).toBe("Silinemedi");

    vi.stubGlobal("fetch", vi.fn(async () => json({}, 500)));
    await act(async () => fireEvent.click(keep()));
    expect(screen.getByRole("alert").textContent).toBe("İşlem başarısız");

    vi.stubGlobal("fetch", vi.fn(async () => { throw "offline"; }));
    await act(async () => fireEvent.click(keep()));
    expect(screen.getByRole("alert").textContent).toBe("İşlem başarısız");
    cleanup();

    vi.stubGlobal("fetch", vi.fn(async () => new Response("bad", { status: 500 })));
    renderIn(<ProjectActions projectId="p1" projectName="P1" autoVideo={false} running={false} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Sil" })));
    expect(screen.getByRole("alert").textContent).toBe("İşlem başarısız");
    cleanup();

    vi.stubGlobal("fetch", vi.fn(async () => { throw "offline"; }));
    renderIn(<ProjectActions projectId="p1" projectName="P1" autoVideo={false} running={false} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Sil" })));
    expect(screen.getByRole("alert").textContent).toBe("İşlem başarısız");
  });
});

describe("PhotoRetryButton", () => {
  it("retries with the typed budget, or without one when left blank", async () => {
    const api = vi.fn(async () => json({ work: { id: "w1" } }));
    vi.stubGlobal("fetch", api);
    renderIn(<PhotoRetryButton projectId="p1" workId="w1" initialBudgetUsd={1.5} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Yeniden dene" })));
    expect(api).toHaveBeenCalledWith("/api/projects/p1/works", expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ workId: "w1", budgetUsd: 1.5 }),
    }));
    expect(router.refresh).toHaveBeenCalledTimes(1);
    cleanup();

    // Sınır yazılmadan da denenir: gövdede sınır gitmez, ücretli tutar varsa ağ geçidi sorar.
    renderIn(<PhotoRetryButton projectId="p1" workId="w2" />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Yeniden dene" })));
    expect(api).toHaveBeenLastCalledWith("/api/projects/p1/works", expect.objectContaining({ body: JSON.stringify({ workId: "w2" }) }));

    fireEvent.change(screen.getByLabelText("İş bütçe tavanı ($)"), { target: { value: "2" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Yeniden dene" })));
    expect(api).toHaveBeenLastCalledWith("/api/projects/p1/works", expect.objectContaining({
      body: JSON.stringify({ workId: "w2", budgetUsd: 2 }),
    }));
    cleanup();

    // API hatası ve non-Error
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "İş zaten çalışıyor" }, 409)));
    renderIn(<PhotoRetryButton projectId="p1" workId="w3" initialBudgetUsd={1} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Yeniden dene" })));
    expect(screen.getByRole("alert").textContent).toBe("İş zaten çalışıyor");

    vi.stubGlobal("fetch", vi.fn(async () => new Response("bad", { status: 500 })));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Yeniden dene" })));
    expect(screen.getByRole("alert").textContent).toBe("Fotoğraf işi tamamlanamadı.");

    vi.stubGlobal("fetch", vi.fn(async () => { throw "offline"; }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Yeniden dene" })));
    expect(screen.getByRole("alert").textContent).toBe("Fotoğraf işi tamamlanamadı.");
  });
});
