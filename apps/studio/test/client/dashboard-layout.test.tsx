// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { dashboardErrorSummary } from "../../src/lib/dashboard-error.ts";
import { characterStylePackOptions } from "../../src/lib/character-style-packs.ts";
import { DashboardAttentionList } from "../../src/ui/dashboard-attention-list.tsx";
import { tr } from "./fixtures.tsx";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("dashboard overflow and summaries", () => {
  it("keeps long dashboard rows shrinkable and error text wrap-safe", () => {
    render(<DashboardAttentionList items={[{
      id: "w1", kind: "game-asset", status: "error", href: "/projects/p/works/w1", title: "Long title ".repeat(20),
      projectName: "Project", error: "Tüm sağlayıcılar başarısız: HTTP 400 https://localhost/very/long/path {\"error\":\"bad\"}", at: "2026-01-01",
    }, {
      id: "w2", kind: "photo", status: "stalled", href: "/projects/p/works/w2", title: "No details", stage: "generate",
      error: "https://localhost/secret {\"error\":\"secret\"}", at: "2026-01-02",
    }, {
      id: "w3", kind: "video", status: "draft", href: "/episodes/w3", title: "No metadata", at: "2026-01-03",
    }]} t={tr} />);
    const row = screen.getAllByRole("listitem")[0]!;
    expect(row.className).toContain("min-w-0");
    expect(row.className).toContain("grid-cols-[minmax(0,1fr)_auto]");
    const title = screen.getByTitle(/Long title/);
    expect(title.className).toContain("truncate");
    const error = screen.getByText(/Tüm sağlayıcılar/);
    expect(error.className).toContain("break-words");
    expect(error.className).toContain("line-clamp-3");
    expect(error.textContent).not.toContain("https://");
    expect(error.textContent).not.toContain("{\"error\"");
    expect(screen.getByText(tr("dashboard.errorFallback"))).toBeTruthy();
    expect(screen.getByText(tr("work.stage.generate"))).toBeTruthy();
  });

  it("redacts credentials, strips URLs and JSON bodies, and bounds the summary", () => {
    const summary = dashboardErrorSummary('Failed Bearer bearer-secret sk-live-secret api_key=key-secret https://localhost/path {"token":"json-secret"}');
    expect(summary).toContain("Bearer [gizli]");
    expect(summary).toContain("[gizli]");
    expect(summary).not.toContain("secret");
    expect(summary).not.toContain("https://");
    expect(summary).not.toContain("json-secret");
    expect(dashboardErrorSummary("x".repeat(300))).toHaveLength(180);
  });

  it("uses the selected locale for character style pack names", () => {
    const trPacks = characterStylePackOptions("tr");
    const enPacks = characterStylePackOptions("en");
    expect(trPacks.find((item) => item.id === "flat-explainer")?.name).not.toBe(enPacks.find((item) => item.id === "flat-explainer")?.name);
    expect(enPacks.every((item) => item.name.length > 0)).toBe(true);
  });
});
