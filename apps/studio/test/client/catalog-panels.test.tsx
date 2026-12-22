// @vitest-environment happy-dom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CatalogPanel } from "../../src/app/models/catalog-panel.tsx";
import { ProvidersPanel } from "../../src/app/models/providers-panel.tsx";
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

describe("ProvidersPanel", () => {
  it("lists providers, tests them and opens the edit area", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).endsWith("/catalog")) return json(catalog);
      if (String(url).endsWith("/test")) return json({ status: "ok", detail: "bağlandı" });
      if (JSON.parse(String(init?.body)).instanceId) return json({ models: ["a", "b"] });
      return json({});
    });
    vi.stubGlobal("fetch", fetchMock);
    renderIn(<ProvidersPanel><p>form</p></ProvidersPanel>);
    expect(await screen.findByText("OmniRoute")).toBeTruthy();
    expect(screen.getByText(/weird/)).toBeTruthy();
    fireEvent.click(screen.getAllByText("Bağlantıyı test et")[0]!);
    expect(await screen.findByText("bağlandı")).toBeTruthy();
    fireEvent.click(screen.getByText("Modelleri keşfet"));
    expect(await screen.findByText("2 model bulundu.")).toBeTruthy();
    fireEvent.click(screen.getAllByText("Düzenle")[0]!);
    const details = screen.getByText("form").closest("details") as HTMLDetailsElement;
    expect(details.open).toBe(true);
    details.open = false;
    fireEvent(details, new Event("toggle"));
    expect(details.open).toBe(false);
  });

  it("shows probe failures and load errors", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (String(url).endsWith("/catalog") ? json(catalog) : json({ error: "kapalı" }, 500))));
    renderIn(<ProvidersPanel initial={catalog as never}><p>form</p></ProvidersPanel>);
    fireEvent.click(screen.getAllByText("Bağlantıyı test et")[0]!);
    expect(await screen.findByText("kapalı")).toBeTruthy();
    expect(screen.queryByText(/anahtar kayıtlı olmayabilir/)).toBeNull();
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    renderIn(<ProvidersPanel><p>form</p></ProvidersPanel>);
    expect(await screen.findByText("Sağlayıcı listesi yüklenemedi.")).toBeTruthy();
  });
});

describe("ProvidersPanel test replies", () => {
  it("shows a load error for a failing catalog and fills in missing reply fields", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({}, 500)));
    renderIn(<ProvidersPanel><p>form</p></ProvidersPanel>);
    expect(await screen.findByText("Sağlayıcı listesi yüklenemedi.")).toBeTruthy();
    cleanup();
    let reply = () => new Response("<html>", { status: 503 });
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (String(url).endsWith("/catalog") ? json(catalog) : reply())));
    renderIn(<ProvidersPanel initial={catalog as never}><p>form</p></ProvidersPanel>);
    fireEvent.click(screen.getByText("Bağlantıyı test et"));
    expect(await screen.findByText("503")).toBeTruthy();
    reply = () => json({ status: "error" });
    fireEvent.click(await screen.findByText("Bağlantıyı test et"));
    await waitFor(() => expect(screen.queryByText("503")).toBeNull());
    expect(screen.getByRole("status").textContent).toBe("");
    expect(screen.getByRole("status").className).toContain("text-bad");
    fireEvent.click(screen.getByText("Modelleri keşfet"));
    expect(await screen.findByText("0 model bulundu.")).toBeTruthy();
  });
});

describe("CatalogPanel", () => {
  it("filters models and discovers server models", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (String(url).endsWith("/catalog") ? json(catalog) : json({ models: ["flux", "new-one", 7] }))));
    renderIn(<CatalogPanel onGoProviders={() => {}} />);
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
    renderIn(<CatalogPanel onGoProviders={() => {}} />);
    fireEvent.click(await screen.findByText("Modelleri keşfet"));
    expect(await screen.findByText(/Authentication required.*anahtar kayıtlı olmayabilir/)).toBeTruthy();
  });

  it("shows an unknown capability by its raw name, and the HTTP status or an empty result for unreadable discovery replies", async () => {
    let reply = () => new Response("<html>", { status: 502 });
    const odd = { ...catalog, models: [...catalog.models, { id: "openai:omni:x", name: "x-model", providerId: "openai:omni", providerLabel: "OmniRoute", capabilities: ["weird"], billing: "free" }] };
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (String(url).endsWith("/catalog") ? json(odd) : reply())));
    renderIn(<CatalogPanel onGoProviders={() => {}} />);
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
    const go = vi.fn();
    renderIn(<CatalogPanel onGoProviders={go} />);
    fireEvent.click(await screen.findByText("Sağlayıcı ekle"));
    expect(go).toHaveBeenCalled();
    fireEvent.click(screen.getByText("Modelleri keşfet"));
    expect(await screen.findByText("Model bulunamadı.")).toBeTruthy();
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    renderIn(<CatalogPanel onGoProviders={() => {}} />);
    await waitFor(() => expect(screen.getByText("Sağlayıcı listesi yüklenemedi.")).toBeTruthy());
  });
});
