// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { dashboardErrorDetails, dashboardErrorSummary } from "../../src/lib/dashboard-error.ts";
import { characterStylePackOptions } from "../../src/lib/character-style-packs.ts";
import { WorkErrorDetails } from "../../src/ui/work-error-details.tsx";

afterEach(cleanup);

describe("hata özetleri ve ayrıntıları", () => {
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

  it("uses the selected locale for character style pack names", () => {
    const trPacks = characterStylePackOptions("tr");
    const enPacks = characterStylePackOptions("en");
    expect(trPacks.find((item) => item.id === "flat-explainer")?.name).not.toBe(enPacks.find((item) => item.id === "flat-explainer")?.name);
    expect(enPacks.every((item) => item.name.length > 0)).toBe(true);
  });
});
