// @vitest-environment happy-dom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ProjectDetail } from "../../src/lib/projects.ts";
import { ProjectView } from "../../src/app/projects/[id]/project-view.tsx";
import { json, renderIn } from "./fixtures.tsx";

const router = { refresh: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));
const detail = {
  summary: { project: { id: "p1", name: "Deniz", createdAt: "2026-12-01" }, autoVideo: false },
  works: [{ work: { id: "v1", projectId: "p1", kind: "video", input: { episodeId: "ep1" } }, status: { status: "waiting", gate: "script" }, title: "Hikâye", href: "/videos/ep1" }],
  gallery: [{ id: "pic1", title: "Liman", key: "gallery/liman.png", media: "image", source: { kind: "photo", projectId: "p1", workId: "w1" } }], characters: [],
} as unknown as ProjectDetail;

afterEach(() => { cleanup(); vi.unstubAllGlobals(); router.refresh.mockReset(); router.push.mockReset(); });

it("filters the grid and links a waiting script to its stop", () => {
  renderIn(<ProjectView detail={detail} />);
  expect(screen.getByRole("link", { name: "Oku" }).getAttribute("href")).toBe("/videos/ep1/script");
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
  expect(screen.getByRole("link", { name: /Write your first video/ }).getAttribute("href")).toBe("/?tool=video&project=p1");
  expect(screen.getByRole("button", { name: /All 0/ })).toBeTruthy();
});
