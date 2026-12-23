// @vitest-environment happy-dom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CatalogPanel } from "../../src/app/models/catalog-panel.tsx";
import { json, renderIn } from "./fixtures.tsx";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const catalog = {
  providers: [
    { id: "claude", label: "Claude (Claude Code)", kind: "claude", billing: "subscription", local: true, ready: true, enabled: true, capabilities: ["llm"], modelCount: 1 },
    { id: "openai:omni", label: "OmniRoute", kind: "openai", billing: "free", local: true, ready: true, enabled: true, capabilities: ["llm", "t2i", "weird"], modelCount: 1, probe: { type: "openai", instanceId: "omni" } },
    { id: "elevenlabs", label: "ElevenLabs", kind: "media", billing: "paid", local: false, ready: false, enabled: true, capabilities: ["tts"], modelCount: 1, probe: { type: "target", target: "elevenlabs" } },
    { id: "openai:off", label: "Kapalı", kind: "openai", billing: "free", local: false, ready: false, enabled: false, capabilities: [], modelCount: 0 },
  ],
  models: [
    { id: "claude-haiku-5-5", name: "claude-haiku-5-5", providerId: "claude", providerLabel: "Claude (Claude Code)", capabilities: ["llm"], billing: "subscription" },
    { id: "openai:omni:flux", name: "flux", providerId: "openai:omni", providerLabel: "OmniRoute", capabilities: ["t2i"], billing: "free" },
  ],
};

describe("CatalogPanel", () => {
  it("filters models and discovers server models", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (String(url).endsWith("/catalog") ? json(catalog) : json({ models: ["flux", "new-one", 7] }))));
    renderIn(<CatalogPanel />);
    expect(await screen.findByText("flux")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Yetenek"), { target: { value: "t2i" } });
    expect(screen.queryByText("claude-haiku-5-5")).toBeNull();
    fireEvent.change(screen.getByLabelText("Yetenek"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Sağlayıcı"), { target: { value: "claude" } });
    expect(screen.queryByText("flux")).toBeNull();
    fireEvent.change(screen.getByLabelText("Sağlayıcı"), { target: { value: "" } });
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "yokboyle" } });
    expect(screen.getByText("Eşleşen model yok")).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "" } });
    fireEvent.click(screen.getByText("Modelleri keşfet"));
    expect(await screen.findByText("new-one")).toBeTruthy();
    expect(screen.getByText("flux ✓")).toBeTruthy();
  });

  it("explains a 401 from discovery with the missing-key hint", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (String(url).endsWith("/catalog") ? json(catalog) : json({ error: "HTTP 401 (omni): Authentication required" }, 400))));
    renderIn(<CatalogPanel />);
    fireEvent.click(await screen.findByText("Modelleri keşfet"));
    expect(await screen.findByText(/Authentication required.*anahtar[ı]? kayıtlı olmayabilir/i)).toBeTruthy();
  });

  it("shows an unknown capability by its raw name, and the HTTP status or an empty result for unreadable discovery replies", async () => {
    let reply = () => new Response("<html>", { status: 502 });
    const odd = { ...catalog, models: [...catalog.models, { id: "openai:omni:x", name: "x-model", providerId: "openai:omni", providerLabel: "OmniRoute", capabilities: ["weird"], billing: "free" }] };
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (String(url).endsWith("/catalog") ? json(odd) : reply())));
    renderIn(<CatalogPanel />);
    const row = (await screen.findByText("x-model")).closest("tr")!;
    expect(row.textContent).toContain("weird");
    fireEvent.click(screen.getByText("Modelleri keşfet"));
    expect(await screen.findByText("502")).toBeTruthy();
    reply = () => new Response("not json");
    fireEvent.click(screen.getByText("Modelleri keşfet"));
    expect(await screen.findByText("Model bulunamadı.")).toBeTruthy();
    expect(screen.queryByText("502")).toBeNull();
  });

  it("reports an empty discovery, an empty catalog and a load failure", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (String(url).endsWith("/catalog") ? json({ providers: catalog.providers, models: [] }) : json({}))));
    renderIn(<CatalogPanel />);
    expect((await screen.findByRole("link", { name: "Bağlantılar'da servis ekle" })).getAttribute("href")).toBe("/settings/connections");
    fireEvent.click(screen.getByText("Modelleri keşfet"));
    expect(await screen.findByText("Model bulunamadı.")).toBeTruthy();
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    renderIn(<CatalogPanel />);
    await waitFor(() => expect(screen.getByText("Sağlayıcı listesi yüklenemedi.")).toBeTruthy());
  });
});
