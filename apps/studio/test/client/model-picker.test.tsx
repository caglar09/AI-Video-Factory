// @vitest-environment happy-dom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ModelPicker } from "../../src/ui/model-picker.tsx";
import { json, renderIn, agentLabel } from "./fixtures.tsx";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("ModelPicker", () => {
  it("lists prices, verification, billing, unavailable reasons and allows catalog role models", async () => {
    const fetch = vi.fn(async () => json({ providers: [
      { id: "free", local: true, billing: "free", price: { unit: "free" }, verified: false },
      { id: "subscription", local: false, billing: "subscription", price: { unit: "per_output", usd: 0.1 }, verified: true, priceSource: { url: "https://example.test/price" } },
      { id: "unknown-unit", local: false, billing: "paid", price: { unit: "usage" }, verified: false },
    ], unavailable: ["FAL_KEY is missing"] }));
    vi.stubGlobal("fetch", fetch);
    const onAgentModelChange = vi.fn();
    renderIn(<ModelPicker capability="t2i" providerId="subscription" onProviderChange={() => {}} roles={["art-director"]} onAgentModelChange={onAgentModelChange} />);
    const provider = await screen.findByLabelText("Medya sağlayıcısı / modeli");
    expect(screen.getByText("Kullanılamayan sağlayıcılar ve nedenleri")).toBeTruthy();
    expect(screen.getByText("FAL_KEY is missing")).toBeTruthy();
    fireEvent.change(provider, { target: { value: "subscription" } });
    expect(screen.getByRole("link", { name: "Fiyat kaynağı" }).getAttribute("href")).toBe("https://example.test/price");
    fireEvent.change(provider, { target: { value: "free" } });
    fireEvent.change(screen.getByLabelText(agentLabel("art-director")), { target: { value: "claude-haiku-5-5" } });
    expect(onAgentModelChange).toHaveBeenCalledWith("art-director", "claude-haiku-5-5");
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining("capability=t2i"));
  });

  it("keeps the automatic picker usable if options cannot be loaded", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    renderIn(<ModelPicker capability="i2v" onProviderChange={() => {}} />);
    await waitFor(() => expect(screen.getByLabelText("Medya sağlayıcısı / modeli")).toBeTruthy());
    expect((screen.getByLabelText("Medya sağlayıcısı / modeli") as HTMLSelectElement).value).toBe("");
  });

  it("shows global effective defaults and discovered ACP choices when provided", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        json({
          providers: [],
          unavailable: [],
          agentChoices: ["claude-sonnet-5-5", "acp:agy:gemini-4-neon"],
          effectiveDefaults: { "art-director": "acp:agy:gemini-4-neon" },
        }),
      ),
    );
    const onAgentModelChange = vi.fn();
    renderIn(<ModelPicker capability="t2i" roles={["art-director"]} onAgentModelChange={onAgentModelChange} />);
    await screen.findByText("Otomatik (önerilen) (acp:agy:gemini-4-neon)");
    fireEvent.change(screen.getByLabelText(agentLabel("art-director")), { target: { value: "acp:agy:gemini-4-neon" } });
    expect(onAgentModelChange).toHaveBeenCalledWith("art-director", "acp:agy:gemini-4-neon");
  });

  it("yetenek verilmese de roller varsa ajan modelleri (OpenAI uyumlu dahil) getirilir; ikisi de yoksa istek yapılmaz", async () => {
    const fetchMock = vi.fn(async () => json({ providers: [], unavailable: [], agentChoices: ["openai:omniroute:gpt-x"] }));
    vi.stubGlobal("fetch", fetchMock);
    renderIn(<ModelPicker roles={["asset-gate"]} onAgentModelChange={() => {}} />);
    await screen.findByText("openai:omniroute:gpt-x");
    expect(String((fetchMock.mock.calls as unknown as string[][])[0]![0])).toContain("/api/model-options?capability=&");
    cleanup();
    fetchMock.mockClear();
    renderIn(<ModelPicker />);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
