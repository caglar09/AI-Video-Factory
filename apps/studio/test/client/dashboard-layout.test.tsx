// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { msg } from "@ys/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { dashboardErrorDetails, dashboardErrorSummary } from "../../src/lib/dashboard-error.ts";
import { characterStylePackOptions } from "../../src/lib/character-style-packs.ts";
import { DashboardAttentionList } from "../../src/ui/dashboard-attention-list.tsx";
import { DashboardAttentionPanels } from "../../src/ui/dashboard-attention-panels.tsx";
import { WorkErrorDetails } from "../../src/ui/work-error-details.tsx";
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
    }, {
      id: "w4", kind: "photo", status: "error", href: "/projects/p/works/w4", title: "Localized error text only",
      errorText: msg("gw.noProvider", { capability: "t2i", quality: "standard", tier: "economy" }), at: "2026-01-04",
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

  it("extracts provider JSON messages and redacts secrets in the extracted message", () => {
    expect(dashboardErrorSummary('HTTP 400 https://gateway.example/api {"error":{"message":"No credentials for provider: antigravity"}}'))
      .toBe("No credentials for provider: antigravity");
    const redacted = dashboardErrorSummary('{"error":{"message":"Bearer provider-secret sk-live-secret api_key=key-secret"}}');
    expect(redacted).toContain("Bearer [gizli]");
    expect(redacted).not.toContain("secret");
    expect(dashboardErrorSummary('{"message":"Top-level message"}')).toBe("Top-level message");
    expect(dashboardErrorSummary('{"detail":"Top-level detail"}')).toBe("Top-level detail");
    expect(dashboardErrorSummary('{"error":{"detail":"Nested detail"}}')).toBe("Nested detail");
    expect(dashboardErrorSummary('{"error":null}')).toBe('{"error":null}');
    expect(dashboardErrorSummary('{"error":{"message":""}}')).toBe('{"error":{"message":""}}');
    expect(dashboardErrorSummary("Provider failed {not-json")).toBe("Provider failed");
    expect(dashboardErrorSummary("42")).toBe("42");
  });

  it("shows the full redacted work error in a wrapped collapsible details block", () => {
    const fullError = `Long provider failure ${"x".repeat(240)}\nBearer bearer-secret`;
    render(<WorkErrorDetails error={fullError} label="Ayrıntılar" />);
    const details = screen.getByText("Ayrıntılar").closest("details");
    expect(details).toBeTruthy();
    const error = screen.getByRole("alert");
    expect(error.textContent).toContain("x".repeat(240));
    expect(error.textContent).toContain("Bearer [gizli]");
    expect(error.textContent).not.toContain("bearer-secret");
    expect(error.className).toContain("whitespace-pre-wrap");
    expect(error.className).toContain("break-words");
  });

  it("PR 57 incelemesi: sözlük anahtarlı başlık ve hata metni (karakter çizimi) seçili dilde görünür", () => {
    render(<DashboardAttentionList items={[{ id: "character-bank", kind: "character", status: "error", href: "/characters?new=1&kind=video", title: "", titleKey: "jobs.hub.bankFailedTitle", errorKey: "jobs.hub.bankFailed", at: "2026-01-01" }]} t={tr} />);
    expect(screen.getByText(tr("jobs.hub.bankFailedTitle"))).toBeTruthy();
    expect(screen.getByText(tr("jobs.hub.bankFailed"))).toBeTruthy();
  });

  it("keeps attention panels top-aligned and renders compact empty states", () => {
    render(<DashboardAttentionPanels waitingItems={[]} errorItems={[]} t={tr} />);
    const panels = screen.getByRole("region", { name: tr("dashboard.attentionTitle") });
    expect(panels.className).toContain("items-start");
    expect(panels.className).not.toContain("items-stretch");
    expect(panels.querySelectorAll(":scope > div")).toHaveLength(2);
    expect(screen.getByText(tr("dashboard.waitingNone")).className).toContain("text-sm");
    expect(screen.getByText(tr("dashboard.errorsNone")).className).toContain("text-sm");
  });

  it("uses the selected locale for character style pack names", () => {
    const trPacks = characterStylePackOptions("tr");
    const enPacks = characterStylePackOptions("en");
    expect(trPacks.find((item) => item.id === "flat-explainer")?.name).not.toBe(enPacks.find((item) => item.id === "flat-explainer")?.name);
    expect(enPacks.every((item) => item.name.length > 0)).toBe(true);
  });
});
