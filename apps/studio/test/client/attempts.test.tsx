// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { AttemptRecord } from "@ys/pipeline/light";
import { LocaleProvider } from "../../src/app/locale-provider";
import { AttemptTable, TechnicalLog } from "../../src/ui/kit/attempts";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const attempt: AttemptRecord = { id: "a", at: "2026-12-22T10:00:00Z", stage: "generate", durationMs: 713, model: "demo-model", providerId: "demo-service", httpStatus: 502, code: "bad_gateway", outcome: "failed", message: "empty response", raw: "Bearer [gizli]", fallbackTo: "backup", item: "frame-1" };

it("renders a reusable localized attempt table and filters successful rows", () => {
  const { rerender } = render(<LocaleProvider locale="en"><AttemptTable attempts={[attempt, { ...attempt, id: "b", providerId: "ok", outcome: "ok" }]} onlyErrors /></LocaleProvider>);
  expect(screen.getByRole("table")).toBeTruthy();
  expect(screen.getByText(/demo-model/)).toBeTruthy();
  expect(screen.getByText(/HTTP 502/)).toBeTruthy();
  expect(screen.getByText(/713/)).toBeTruthy();
  expect(screen.getByText(/backup/)).toBeTruthy();
  expect(screen.queryByText(/^ok ·/)).toBeNull();
  rerender(<AttemptTable attempts={[{ id: "b", at: attempt.at, stage: "voice", durationMs: 0, outcome: "cached" }]} />);
  expect(screen.getByText("Önbellekten")).toBeTruthy();
  rerender(<AttemptTable attempts={[]} />);
  expect(screen.getByText("Gösterilecek deneme yok.")).toBeTruthy();
});

it("copies technical output, reports clipboard failure and exposes the download", async () => {
  const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  render(<LocaleProvider locale="en"><TechnicalLog attempts={[attempt]} downloadHref="/api/jobs/logs?job=demo&download=1" /></LocaleProvider>);
  expect(screen.getByText(/Bearer \[gizli\]/)).toBeTruthy();
  expect(screen.getByRole("link", { name: "Download file" }).getAttribute("href")).toContain("download=1");
  fireEvent.click(screen.getByRole("button", { name: "Copy" }));
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Copied"));
  expect(write.mock.calls[0]?.[0]).toContain("HTTP 502");
  write.mockRejectedValueOnce(new Error("denied"));
  fireEvent.click(screen.getByRole("button", { name: "Copy" }));
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Could not copy"));
});

it("shows filtered activity for old jobs with no attempt file", () => {
  const info = { at: attempt.at, level: "info", stage: "generate", msg: "old info" } as const;
  const error = { ...info, level: "error", msg: "old error" } as const;
  render(<TechnicalLog attempts={null} activity={[info, error]} onlyErrors />);
  expect(screen.getByText(/Bu iş eski sürümde yapıldı/)).toBeTruthy();
  expect(screen.getByText(/old error/)).toBeTruthy();
  expect(screen.queryByText(/old info/)).toBeNull();
  cleanup();
  render(<LocaleProvider locale="en"><AttemptTable attempts={null} activity={[info, error]} /></LocaleProvider>);
  expect(screen.getByText("This job ran on an earlier version that did not record attempts.")).toBeTruthy();
  expect(screen.getByText(/old info/)).toBeTruthy();
  cleanup();
  // Henüz bir şey olmamış ya da süren iş eski sürümde yapılmış sayılmaz.
  render(<LocaleProvider locale="en"><AttemptTable attempts={null} /></LocaleProvider>);
  expect(screen.getByText("There are no attempts to show.")).toBeTruthy();
  cleanup();
  render(<LocaleProvider locale="en"><AttemptTable attempts={null} activity={[info]} running /><TechnicalLog attempts={null} activity={[info]} running /></LocaleProvider>);
  expect(screen.queryByText("This job ran on an earlier version that did not record attempts.")).toBeNull();
  cleanup();
  render(<LocaleProvider locale="en"><TechnicalLog attempts={null} /></LocaleProvider>);
  expect(screen.queryByText("This job ran on an earlier version that did not record attempts.")).toBeNull();
  expect(screen.getByText("There are no attempts to show.")).toBeTruthy();
});

it("offers nothing to copy when no attempt matches", () => {
  render(<LocaleProvider locale="en"><TechnicalLog attempts={[{ ...attempt, outcome: "ok" }]} onlyErrors /></LocaleProvider>);
  expect(screen.getByText("There are no attempts to show.")).toBeTruthy();
  expect((screen.getByRole("button", { name: "Copy" }) as HTMLButtonElement).disabled).toBe(true);
});
