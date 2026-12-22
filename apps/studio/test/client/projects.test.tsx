// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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

  it("renders regular counts, collapsed auto-video group, and filters by search", () => {
    const byKind = emptyByKind();
    byKind.photo = { works: 3, outputs: 2, running: 1, waiting: 1, error: 1, done: 0 };
    const regular = makeSummary({
      id: "p1", name: "Portre", totalWorks: 3, totalOutputs: 2, running: 1, waiting: 1, error: 1, byKind,
      lastOutputAt: "2026-12-04T09:00:00.000Z", cost: { mediaMicros: 40_000, agentMicros: 10_000, totalMicros: 50_000 },
    });
    const auto = makeSummary({ id: "p-auto", name: "Oto Video", autoVideo: true, totalWorks: 1 });
    const view = renderIn(<ProjectsBoard initialProjects={[regular, auto]} />);

    expect(screen.getByRole("link", { name: "Portre" }).getAttribute("href")).toBe("/projects/p1");
    expect(screen.getByText("1 çalışıyor", { exact: false })).toBeTruthy();
    expect(screen.getByText("1 onay bekliyor", { exact: false })).toBeTruthy();
    expect(screen.getByText("1 hata", { exact: false })).toBeTruthy();
    expect(screen.getByText("Videolar (otomatik) (1)")).toBeTruthy();
    expect(view.container.querySelector("details")?.open).toBe(false);

    fireEvent.change(document.getElementById("search-projects")!, { target: { value: "bulunmayan" } });
    expect(screen.getByRole("status").textContent).toBe("Aramayla eşleşen proje bulunamadı.");

    cleanup();
    renderIn(<ProjectsBoard initialProjects={[auto]} />);
    expect(screen.getByText("Şu anda yalnızca video ön ayarlarının otomatik açtığı projeler var.")).toBeTruthy();
  });
});

describe("ProjectDefaults", () => {
  it("saves the optional style and character defaults and reports errors", async () => {
    const api = vi.fn(async () => json({ project: { id: "p1" } }));
    vi.stubGlobal("fetch", api);
    renderIn(<ProjectDefaults projectId="p1" stylePackId="flat-explainer" characterIds={["mira"]} characters={[{ id: "mira", name: "Mira" }]} />);
    fireEvent.change(screen.getByLabelText("Varsayılan stil"), { target: { value: "" } });
    const characterSet = screen.getByLabelText("Varsayılan karakter seti") as HTMLSelectElement;
    characterSet.options[0]!.selected = true;
    fireEvent.change(characterSet);
    fireEvent.change(screen.getByLabelText("Varsayılan stil"), { target: { value: "flat-explainer" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Kaydet" })));
    expect(api).toHaveBeenCalledWith("/api/projects/p1", expect.objectContaining({ method: "PATCH", body: JSON.stringify({ defaultStylePackId: "flat-explainer", defaultCharacterIds: ["mira"] }) }));
    expect(screen.getByRole("status").textContent).toBe("Proje varsayılanları kaydedildi.");
    fireEvent.change(screen.getByLabelText("Varsayılan stil"), { target: { value: "" } });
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
    expect(screen.getByRole("status").textContent).toContain("Genel projesi zaten var");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Migrasyonu uygula" })));
    expect(screen.queryByRole("button", { name: "Migrasyonu geri al" })).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => json({}, 500)));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Değişiklikleri önizle" })));
    expect(screen.getByRole("alert").textContent).toBe("İşlem başarısız");
  });
});

describe("ProjectActions", () => {
  it("renames, promotes, and cancels rename", async () => {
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

    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Normal projeye taşı" })));
    expect(api).toHaveBeenCalledWith("/api/projects/p1", expect.objectContaining({
      method: "PATCH",
      body: JSON.stringify({ promote: true }),
    }));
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

  it("handles rename and promote errors", async () => {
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

    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "Taşıma reddedildi" }, 400)));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Normal projeye taşı" })));
    expect(screen.getByRole("alert").textContent).toBe("Taşıma reddedildi");

    vi.stubGlobal("fetch", vi.fn(async () => json({}, 400)));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Normal projeye taşı" })));
    expect(screen.getByRole("alert").textContent).toBe("İşlem başarısız");

    vi.stubGlobal("fetch", vi.fn(async () => { throw "offline"; }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Normal projeye taşı" })));
    expect(screen.getByRole("alert").textContent).toBe("İşlem başarısız");
  });

  it("loads impact summary on delete, confirms, redirects when requested, and handles errors", async () => {
    const impact: ProjectDeleteImpact = {
      project: { id: "p1", name: "P1", createdAt: "2026-12-01T00:00:00.000Z" },
      worksCount: 4,
      galleryItemsCount: 7,
      videoWorksCount: 1,
      episodeIds: ["e1"],
      hasRunningWork: false,
    };
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects/p1?impact=1") return json({ impact });
      if (url === "/api/projects/p1" && init?.method === "DELETE") return json({ ok: true });
      return json({});
    });
    vi.stubGlobal("fetch", api);

    renderIn(<ProjectActions projectId="p1" projectName="P1" autoVideo={false} running={false} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Sil" })));
    await waitFor(() => expect(screen.getByText("4 üretim kaydı silinecek.")).toBeTruthy());
    expect(screen.getByText("7 galeri kaydı kaldırılacak.")).toBeTruthy();
    expect(screen.getByText(/Uyarı: Bu projede 1 video üretimi var/)).toBeTruthy();

    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Evet, projeyi sil" })));
    expect(router.refresh).toHaveBeenCalledTimes(1);
    cleanup();

    // initialImpact ile direkt açılma ve silince redirect
    renderIn(<ProjectActions projectId="p1" projectName="P1" autoVideo={false} running={false} initialImpact={{ ...impact, videoWorksCount: 0, episodeIds: [] }} redirectAfterDelete="/projects" />);
    fireEvent.click(screen.getByRole("button", { name: "Sil" }));
    expect(screen.getByText("Bağlı videolar silinmez.")).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Evet, projeyi sil" })));
    expect(router.push).toHaveBeenCalledWith("/projects");
    cleanup();

    // Silme iptal ve çalışan işte devre dışı
    renderIn(<ProjectActions projectId="p1" projectName="P1" autoVideo={false} running />);
    expect((screen.getByRole("button", { name: "Sil" }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();

    // Impact hatası ve silme hatası
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "Etki alınamadı" }, 500)));
    renderIn(<ProjectActions projectId="p1" projectName="P1" autoVideo={false} running={false} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Sil" })));
    expect(screen.getByRole("alert").textContent).toBe("Etki alınamadı");
    fireEvent.click(screen.getByRole("button", { name: "İptal" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    cleanup();

    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "Silinemedi" }, 409)));
    renderIn(<ProjectActions projectId="p1" projectName="P1" autoVideo={false} running={false} initialImpact={{ ...impact, videoWorksCount: 0 }} />);
    fireEvent.click(screen.getByRole("button", { name: "Sil" }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Evet, projeyi sil" })));
    expect(screen.getByRole("alert").textContent).toBe("Silinemedi");

    vi.stubGlobal("fetch", vi.fn(async () => json({}, 500)));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Evet, projeyi sil" })));
    expect(screen.getByRole("alert").textContent).toBe("İşlem başarısız");

    vi.stubGlobal("fetch", vi.fn(async () => { throw "offline"; }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Evet, projeyi sil" })));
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
