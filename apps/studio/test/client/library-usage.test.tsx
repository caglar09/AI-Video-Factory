// @vitest-environment happy-dom
import { act, cleanup, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UsagePanel } from "../../src/app/library/[itemId]/usage-panel.tsx";
import { en, renderIn, tr } from "./fixtures.tsx";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("gallery usage panel", () => {
  it("loads usage lazily for an episode and reports truncation", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      expect(url).toBe("/api/usage?episodeId=episode%2F1");
      return Response.json({ uses: [{ key: "p-w", href: "/projects/p/works/w", title: "Project · Episode", kind: "video" }], truncated: true });
    }));
    renderIn(<UsagePanel episodeId="episode/1" />, "en");
    expect(await screen.findByRole("link", { name: "Project · Episode · Video" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: / · video$/ })).toBeNull();
    expect(screen.getByText(en("gallery.usageTruncated"))).toBeTruthy();
  });

  it("uses the localized work kind in Turkish", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ uses: [{ key: "p-w", href: "/projects/p/works/w", title: "Project · Asset", kind: "model3d" }], truncated: false })));
    renderIn(<UsagePanel itemId="asset-1" />, "tr");
    expect(await screen.findByRole("link", { name: `Project · Asset · ${tr("work.kind.model3d.title")}` })).toBeTruthy();
  });

  it("renders as an info row inside a list on the result screen", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ uses: [], truncated: false })));
    const { container } = renderIn(<dl><UsagePanel itemId="asset-row" row /></dl>, "tr");
    expect(await screen.findByText(tr("gallery.usageEmpty"))).toBeTruthy();
    expect(container.querySelector("dt")?.textContent).toBe(tr("gallery.usageTitle"));
    expect(screen.queryByRole("heading")).toBeNull();
  });

  it("announces a failed request", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    renderIn(<UsagePanel itemId="asset-1" />, "en");
    expect((await screen.findByRole("alert")).textContent).toBe(en("gallery.usageFailed"));
  });

  it("reports a non-success response with no target id", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      expect(url).toBe("/api/usage?episodeId=");
      return Response.json({}, { status: 503 });
    }));
    renderIn(<UsagePanel />, "en");
    expect((await screen.findByRole("alert")).textContent).toBe(en("gallery.usageFailed"));
  });

  it("shows an empty result when the endpoint has no references", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ uses: [], truncated: false })));
    renderIn(<UsagePanel itemId="asset-2" />, "en");
    expect(await screen.findByText(en("gallery.usageEmpty"))).toBeTruthy();
  });

  it.each(["success", "failure"])("ignores a late %s after unmount", async (outcome) => {
    let resolve!: (response: Response) => void;
    let reject!: (error: Error) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((yes, no) => { resolve = yes; reject = no; })));
    const view = renderIn(<UsagePanel itemId="asset-late" />, "en");
    view.unmount();
    await act(async () => {
      if (outcome === "success") resolve(Response.json({ uses: [], truncated: false }));
      else reject(new Error("offline"));
    });
  });
});
