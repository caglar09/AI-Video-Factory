// @vitest-environment happy-dom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EmptyState, OutputCard, ToolForm, WorkShell } from "../../src/ui/work-shell.tsx";
import { RouteError, RouteLoading } from "../../src/ui/route-states.tsx";
import { StatusChip, type WorkStatus } from "../../src/ui/status-chip.tsx";
import RootLoading from "../../src/app/loading.tsx";
import RootError from "../../src/app/error.tsx";
import ProjectsLoading from "../../src/app/projects/loading.tsx";
import ProjectsError from "../../src/app/projects/error.tsx";
import LibraryLoading from "../../src/app/library/loading.tsx";
import LibraryError from "../../src/app/library/error.tsx";
import CharactersLoading from "../../src/app/characters/loading.tsx";
import CharactersError from "../../src/app/characters/error.tsx";
import VideosLoading from "../../src/app/videos/loading.tsx";
import VideosError from "../../src/app/videos/error.tsx";
import EpisodesLoading from "../../src/app/episodes/loading.tsx";
import EpisodesError from "../../src/app/episodes/error.tsx";
import SettingsLoading from "../../src/app/settings/loading.tsx";
import SettingsError from "../../src/app/settings/error.tsx";
import { json, renderIn } from "./fixtures.tsx";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("shared studio UI", () => {
  it("renders shared shell pieces without duplicating the main landmark and covers every status chip state", () => {
    renderIn(<WorkShell><ToolForm aria-label="Tool"><button>Submit</button></ToolForm><OutputCard>Output</OutputCard><EmptyState action={<button>New</button>}>Empty</EmptyState>{(["draft", "running", "waiting", "error", "stalled", "done"] as WorkStatus[]).map((status) => <StatusChip key={status} status={status} />)}</WorkShell>);
    expect(screen.queryByRole("main")).toBeNull();
    expect(screen.getByRole("form", { name: "Tool" })).toBeTruthy();
    expect(screen.getByText("Output")).toBeTruthy();
    expect(screen.getByText("Empty")).toBeTruthy();
    expect(screen.getByRole("button", { name: "New" })).toBeTruthy();
    for (const status of ["Taslak", "Çalışıyor", "Onay bekliyor", "Hata", "Durdu", "Tamamlandı"]) expect(screen.getByText(status)).toBeTruthy();
  });

  it("renders route loading boundaries with polite aria-live and error boundaries without stack traces", () => {
    renderIn(<RouteLoading />);
    const status = screen.getByRole("status");
    expect(status.getAttribute("aria-live")).toBe("polite");
    expect(screen.getByText("Yükleniyor…")).toBeTruthy();
    cleanup();

    const loadingRoutes = [RootLoading, ProjectsLoading, LibraryLoading, CharactersLoading, VideosLoading, EpisodesLoading, SettingsLoading];
    for (const Component of loadingRoutes) {
      renderIn(<Component />);
      expect(screen.getByRole("status").getAttribute("aria-live")).toBe("polite");
      cleanup();
    }

    const reset = vi.fn();
    const secretError = Object.assign(new Error("SENSITIVE_DB_PASSWORD_LEAK"), { stack: "Error: SENSITIVE_STACK\n at secret.ts:42" });
    renderIn(<RouteError error={secretError} reset={reset} />, "en");
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Something went wrong");
    expect(alert.textContent).not.toContain("SENSITIVE_DB_PASSWORD_LEAK");
    expect(alert.textContent).not.toContain("SENSITIVE_STACK");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(reset).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("link", { name: "Back to home" }).getAttribute("href")).toBe("/");
    cleanup();

    const errorRoutes: [typeof RootError, string][] = [
      [RootError, "/"],
      [ProjectsError, "/projects"],
      [LibraryError, "/library"],
      [CharactersError, "/characters"],
      [VideosError, "/videos"],
      [EpisodesError, "/videos"],
      [SettingsError, "/settings/connections"],
    ];
    for (const [Boundary, expectedBack] of errorRoutes) {
      const spy = vi.fn();
      renderIn(<Boundary error={secretError} reset={spy} />);
      expect(screen.getByRole("alert").textContent).not.toContain("SENSITIVE");
      fireEvent.click(screen.getByRole("button", { name: "Yeniden dene" }));
      expect(spy).toHaveBeenCalledTimes(1);
      expect(screen.getAllByRole("link").some((link) => link.getAttribute("href") === expectedBack)).toBe(true);
      cleanup();
    }
  });
});
