// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const router = { refresh: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { DeleteWorkButton } from "../../src/ui/delete-work-button.tsx";
import { renderIn, tr } from "./fixtures.tsx";

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => { fetchMock.mockReset(); router.refresh.mockReset(); router.push.mockReset(); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const ask = () => fireEvent.click(screen.getByRole("button", { name: tr("work.delete") }));
const yes = async () => { await act(async () => void fireEvent.click(screen.getByRole("button", { name: tr("home.delete.yes") }))); };

describe("DeleteWorkButton", () => {
  it("asks first and sends nothing when cancelled", () => {
    renderIn(<DeleteWorkButton projectId="p" workId="w" title="Bardak" running={false} />);
    ask();
    expect(screen.getByRole("alertdialog").textContent).toContain("Bardak");
    fireEvent.click(screen.getByRole("button", { name: tr("home.delete.no") }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("deletes through the work route and refreshes the list", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ ok: true }));
    renderIn(<DeleteWorkButton projectId="p 1" workId="w" title="Bardak" running={false} />);
    ask();
    await yes();
    expect(fetchMock).toHaveBeenCalledWith("/api/projects/p%201/works/w", expect.objectContaining({ method: "DELETE" }));
    expect(router.refresh).toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });

  it("goes to the redirect target from a work page", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ ok: true }));
    renderIn(<DeleteWorkButton projectId="p" workId="w" title="Bardak" running={false} redirectTo="/projects/p" />);
    ask();
    await yes();
    expect(router.push).toHaveBeenCalledWith("/projects/p");
  });

  it("goes to the project list when the project vanished with its last job, and asks about atlas files for game assets", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ ok: true, projectGone: true }));
    renderIn(<DeleteWorkButton projectId="p" workId="w" title="Kılıç" running={false} redirectTo="/projects/p" kind="game-asset" />);
    ask();
    expect(screen.getByRole("alertdialog").textContent).toContain("manifest.json");
    await yes();
    expect(router.push).toHaveBeenCalledWith("/projects");
  });

  it("PR 58 incelemesi: proje de silindiyse yönlendirme olmasa da projeler sayfasına gider; üst bileşen kendi işini yapıyorsa gitmez", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ ok: true, projectGone: true }));
    renderIn(<DeleteWorkButton projectId="p" workId="w" title="Bardak" running={false} />);
    ask();
    await yes();
    expect(router.push).toHaveBeenCalledWith("/projects");
    cleanup(); router.push.mockReset(); router.refresh.mockReset();
    const onDeleted = vi.fn();
    fetchMock.mockResolvedValueOnce(Response.json({ ok: true, projectGone: true }));
    renderIn(<DeleteWorkButton projectId="p" workId="w" title="Bardak" running={false} onDeleted={onDeleted} />);
    ask();
    await yes();
    expect(onDeleted).toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
    expect(router.refresh).toHaveBeenCalled();
  });

  it("shows the server's reason, a generic one for unreadable bodies and for network errors", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ error: "Önce çalışan iş bitmeli" }, { status: 409 }));
    renderIn(<DeleteWorkButton projectId="p" workId="w" title="Bardak" running={false} />);
    ask();
    await yes();
    expect(screen.getByRole("alert").textContent).toBe("Önce çalışan iş bitmeli");
    fetchMock.mockResolvedValueOnce(new Response("x", { status: 500 }));
    await yes();
    expect(screen.getByRole("alert").textContent).toBe(tr("common.actionFailed"));
    fetchMock.mockRejectedValueOnce(new Error("net"));
    await yes();
    expect(screen.getByRole("alert").textContent).toBe(tr("common.actionFailed"));
    fireEvent.click(screen.getByRole("button", { name: tr("home.delete.no") }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("treats an unreadable success reply as deleted with the project still there", async () => {
    fetchMock.mockResolvedValueOnce(new Response("ok"));
    renderIn(<DeleteWorkButton projectId="p" workId="w" title="Bardak" running={false} />);
    ask();
    await yes();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(router.refresh).toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });

  it("is disabled while the job runs", () => {
    renderIn(<DeleteWorkButton projectId="p" workId="w" title="Bardak" running />);
    expect((screen.getByRole("button", { name: tr("work.delete") }) as HTMLButtonElement).disabled).toBe(true);
  });
});
