// @vitest-environment happy-dom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ModelPicker, plainRoleName, withRoleModel } from "../../src/ui/model-picker.tsx";
import { json, renderIn, agentLabel, tr } from "./fixtures.tsx";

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
    expect(await screen.findByText("Kullanılamayan sağlayıcılar ve nedenleri")).toBeTruthy();
    expect(await screen.findByText("FAL_KEY is missing")).toBeTruthy();
    fireEvent.change(provider, { target: { value: "subscription" } });
    expect(screen.getByRole("link", { name: "Fiyat kaynağı" }).getAttribute("href")).toBe("https://example.test/price");
    fireEvent.change(provider, { target: { value: "free" } });
    fireEvent.change(screen.getByLabelText(agentLabel("art-director")), { target: { value: "claude-haiku-5-5" } });
    expect(onAgentModelChange).toHaveBeenCalledWith("art-director", "claude-haiku-5-5");
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining("capability=t2i"));
  });

  it("fiyat bildirmeyen sağlayıcıyı sayı göstermeden yazar", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ providers: [{ id: "omni:flux", local: false, billing: "unknown", price: { unit: "unknown" }, verified: false }], unavailable: [] })));
    renderIn(<ModelPicker capability="t2i" providerId="omni:flux" onProviderChange={() => {}} roles={[]} onAgentModelChange={() => {}} />);
    const option = await screen.findByRole("option", { name: /omni:flux/ });
    expect(option.textContent).toContain(tr("modelPicker.unknownPrice"));
    expect(option.textContent).not.toContain("$");
  });

  it("seçili ama uygun olmayan sağlayıcıyı kapalı satır olarak gösterir, not yazar", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ providers: [{ id: "ok", local: true, billing: "free", price: { unit: "free" }, verified: true }], unavailable: [] })));
    renderIn(<ModelPicker note="Küçük not" capability="t2i" providerId="gone" onProviderChange={() => {}} />);
    const select = await screen.findByLabelText("Medya sağlayıcısı / modeli") as HTMLSelectElement;
    await waitFor(() => expect([...select.options].some((o) => o.value === "gone" && o.disabled && /kullanılamıyor/.test(o.text))).toBe(true));
    expect(screen.getByText("Küçük not")).toBeTruthy();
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

  it("groups agent models by provider when the server lists them with labels", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ providers: [], unavailable: [], agentChoices: ["claude-sonnet-5-5"], agentOptions: [{ value: "openai:o:m", label: "m-model", group: "OmniRoute" }] })));
    renderIn(<ModelPicker capability="t2i" roles={["art-director"]} onAgentModelChange={vi.fn()} />);
    const option = await screen.findByRole("option", { name: "m-model" });
    expect((option.closest("optgroup") as HTMLOptGroupElement).label).toBe("OmniRoute");
    expect(screen.queryByRole("option", { name: "claude-sonnet-5-5" })).toBeNull();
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

  it("drops a role when Otomatik is picked and keeps the others", () => {
    expect(withRoleModel({ director: "a", "art-director": "b" }, "director", "")).toEqual({ "art-director": "b" });
    expect(withRoleModel({}, "director", "claude-haiku-5-5")).toEqual({ director: "claude-haiku-5-5" });
  });

  it("names a role by the part of its description before the colon and counts choices in the closed title", () => {
    expect(plainRoleName("art-director", (key) => ({ "models.role.art-director": "Sanat yönetmeni: görsel stil" } as Record<string, string>)[key]!)).toBe("Sanat yönetmeni");
    vi.stubGlobal("fetch", vi.fn(async () => json({ providers: [], unavailable: [] })));
    renderIn(<ModelPicker capability="t2i" providerId="p" onProviderChange={() => {}} roles={["art-director"]} agentModels={{ "art-director": "claude-haiku-5-5" }} />);
    expect(screen.getByText(/Model ayarları · 2 seçim/)).toBeTruthy();
  });
});
