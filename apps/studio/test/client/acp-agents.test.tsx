// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AGY_BACKEND, CODEX_BACKEND, OPENCODE_BACKEND, type AcpBackend } from "@ys/core/models";
import { modelIdFromDraft } from "../../src/app/models/acp-agents.tsx";
import { ModelsForm } from "../../src/app/models/models-form.tsx";
import { en, json, renderIn, tr } from "./fixtures.tsx";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const found: AcpBackend = { ...AGY_BACKEND, images: true, efforts: ["low"], models: [{ id: "gemini-4-neon", name: "Gemini 4 Neon" }] };

type Call = { url: string; method?: string; body: Record<string, unknown> };
function mockApi(reply: (c: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const c = { url, method: init?.method, body: JSON.parse(String(init?.body)) as Record<string, unknown> };
      calls.push(c);
      return reply(c);
    }),
  );
  return calls;
}

describe("ACP ajanları (Modeller)", () => {
  it("Antigravity tek tıkla eklenir, modelleri bulunur ve ajan listelerinde ajan adıyla seçilebilir", async () => {
    const calls = mockApi((c) => {
      if (c.url === "/api/settings/acp") return json({ acp: c.body, models: {} });
      if (c.url === "/api/settings/acp/discover") return json({ acp: { backends: [found] }, models: {} });
      return json(c.body);
    });
    renderIn(<ModelsForm initial={{}} />);
    expect(screen.getByText(tr("models.acp.none"))).toBeTruthy();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: tr("models.acp.add.agy") })));
    expect(calls.slice(0, 2)).toEqual([
      { url: "/api/settings/acp", method: "PUT", body: { backends: [AGY_BACKEND] } },
      { url: "/api/settings/acp/discover", method: "POST", body: { id: "agy" } },
    ]);
    expect(screen.getAllByText(found.label).length).toBeGreaterThan(0);
    expect(screen.getByText(`${tr("models.acp.count", { n: 1 })}`, { exact: false })).toBeTruthy();
    expect(screen.queryByRole("button", { name: tr("models.acp.add.agy") })).toBeNull();
    const box = within(screen.getByText("youtube-analyst").closest("div.flex") as HTMLElement).getByRole("combobox");
    await act(async () => void fireEvent.click(box));
    expect(within(box.parentElement!).getByText(found.label)).toBeTruthy();
    await act(async () => void fireEvent.mouseDown(within(box.parentElement!).getByRole("option", { name: "Gemini 4 Neon" })));
    expect(calls.at(-1)).toEqual({ url: "/api/settings/models", method: "PUT", body: { "youtube-analyst": "acp:agy:gemini-4-neon" } });
  });

  it("ajan yeniden keşfedilir ya da kaldırılır; sunucunun model seçimi geri yazılır", async () => {
    const calls = mockApi((c) => (c.url === "/api/settings/acp" ? json({ acp: c.body, models: {} }) : json({ acp: { backends: [found] }, models: { packager: "acp:agy:gemini-4-neon" } })));
    renderIn(<ModelsForm initial={{}} acp={[{ ...found, models: [], images: false }]} />, "en");
    expect(screen.getByText(en("models.acp.noImages"), { exact: false })).toBeTruthy();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: en("models.acp.discover") })));
    expect(calls[0]).toEqual({ url: "/api/settings/acp/discover", method: "POST", body: { id: "agy" } });
    expect(screen.getByText(en("models.acp.images"), { exact: false })).toBeTruthy();
    expect(within(screen.getByText("packager").closest("div.flex") as HTMLElement).getByRole("combobox").textContent).toContain("Gemini 4 Neon");
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: en("models.acp.remove") })));
    expect(calls.at(-1)).toEqual({ url: "/api/settings/acp", method: "PUT", body: { backends: [] } });
    expect(screen.getByText(en("models.acp.none"))).toBeTruthy();
  });

  it("başka bir ajan komutuyla eklenir; geçersiz kayıt ve sunucu hatası gösterilir", async () => {
    let accept = false;
    const calls = mockApi((c) => {
      if (c.url === "/api/settings/acp/discover") return json({ error: "Could not list the models of Claude: boom" }, 400);
      return json({ acp: accept ? c.body : { backends: [] }, models: {} });
    });
    renderIn(<ModelsForm initial={{}} />);
    const add = screen.getByRole("button", { name: tr("models.acp.add") }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    const field = (key: string) => screen.getByText(tr(`models.acp.field.${key}` as never)).querySelector("input")!;
    fireEvent.change(field("id"), { target: { value: "claude" } });
    fireEvent.change(field("command"), { target: { value: "claude-code-acp.cmd" } });
    fireEvent.change(field("args"), { target: { value: " --x   --y " } });
    expect(add.disabled).toBe(false);
    // Sunucu ajanı süzdü (geçersiz): uyarı, keşif yok
    await act(async () => void fireEvent.click(add));
    expect(screen.getByText(tr("models.acp.failed", { error: tr("models.acp.invalid") }))).toBeTruthy();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.body).toEqual({ backends: [{ id: "claude", label: "claude", command: "claude-code-acp.cmd", args: ["--x", "--y"], models: [], custom: [], efforts: [], images: false }] });
    // Kabul edildi ama keşif başarısız: sunucunun iletisi
    accept = true;
    fireEvent.change(field("label"), { target: { value: "Claude" } });
    await act(async () => void fireEvent.click(add));
    expect(screen.getByText(tr("models.acp.failed", { error: "Could not list the models of Claude: boom" }))).toBeTruthy();
    expect(field("id").value).toBe("");
  });

  it("gövdesi okunamayan hata durum koduyla bildirilir", async () => {
    mockApi(() => new Response("<html>", { status: 502 }));
    renderIn(<ModelsForm initial={{}} acp={[found]} />);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: tr("models.acp.remove") })));
    expect(screen.getByText(tr("models.acp.failed", { error: "502" }))).toBeTruthy();
  });
});

describe("ACP hazır tanımları", () => {
  it("Codex tek tıkla eklenir; eklenen tanımın düğmesi kalkar", async () => {
    const codex: AcpBackend = { ...CODEX_BACKEND, models: [{ id: "gpt-5-codex", name: "GPT-5 Codex" }] };
    const calls = mockApi((c) => (c.url === "/api/settings/acp" ? json({ acp: c.body, models: {} }) : json({ acp: { backends: [codex] }, models: {} })));
    renderIn(<ModelsForm initial={{}} />);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: tr("models.acp.add.codex") })));
    expect(calls.slice(0, 2)).toEqual([
      { url: "/api/settings/acp", method: "PUT", body: { backends: [CODEX_BACKEND] } },
      { url: "/api/settings/acp/discover", method: "POST", body: { id: "codex" } },
    ]);
    expect(screen.queryByRole("button", { name: tr("models.acp.add.codex") })).toBeNull();
    expect(screen.getByRole("button", { name: tr("models.acp.add.agy") })).toBeTruthy();
  });
});

describe("OpenCode hazır tanımı", () => {
  it("tek tıkla eklenir ve sağlayıcı/model kimlikleri seçilebilir", async () => {
    const oc: AcpBackend = { ...OPENCODE_BACKEND, models: [{ id: "anthropic/claude-sonnet-4-5", name: "Claude Sonnet 4.5" }, { id: "openrouter/x-ai/grok:free", name: "Grok" }] };
    const calls = mockApi((c) => (c.url === "/api/settings/acp" ? json({ acp: c.body, models: {} }) : json({ acp: { backends: [oc] }, models: {} })));
    renderIn(<ModelsForm initial={{}} />);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: tr("models.acp.add.opencode") })));
    expect(calls.slice(0, 2)).toEqual([
      { url: "/api/settings/acp", method: "PUT", body: { backends: [OPENCODE_BACKEND] } },
      { url: "/api/settings/acp/discover", method: "POST", body: { id: "opencode" } },
    ]);
    expect(screen.queryByRole("button", { name: tr("models.acp.add.opencode") })).toBeNull();
    fireEvent.change(screen.getByPlaceholderText(tr("models.acp.modelId")), { target: { value: "openrouter/foo:free" } });
    expect((screen.getByRole("button", { name: tr("models.acp.addModel") }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe("Elle model ekleme", () => {
  it("boş veya eksik taslaktan boş model kimliği üretir", () => {
    expect(modelIdFromDraft({}, "agy")).toBe("");
    expect(modelIdFromDraft({ agy: "  gpt-6.2-sol  " }, "agy")).toBe("gpt-6.2-sol");
  });

  it("listede olmayan model kimliği ajana eklenir ve seçilebilir", async () => {
    const calls = mockApi((c) => json({ acp: c.body, models: {} }));
    renderIn(<ModelsForm initial={{}} acp={[found]} />);
    const add = screen.getByRole("button", { name: tr("models.acp.addModel") }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    fireEvent.change(screen.getByPlaceholderText(tr("models.acp.modelId")), { target: { value: "gpt-6.2-sol-astra" } });
    await act(async () => void fireEvent.click(add));
    const m = { id: "gpt-6.2-sol-astra", name: "gpt-6.2-sol-astra" };
    expect(calls[0]!.body).toEqual({ backends: [{ ...found, custom: [m], models: [...found.models, m] }] });
  });

  it("yinelenen kimliği değiştirir ve diğer ajan kaydını korur", async () => {
    const old = { id: "gemini-4-neon", name: "Old name" };
    const codex = { ...CODEX_BACKEND, models: [{ id: "gpt-6.2-sol", name: "GPT-6.2-Sol" }] };
    const calls = mockApi((c) => json({ acp: c.body, models: {} }));
    renderIn(<ModelsForm initial={{}} acp={[{ ...found, custom: [old] }, codex]} />);
    fireEvent.change(screen.getAllByPlaceholderText(tr("models.acp.modelId"))[0]!, { target: { value: old.id } });
    await act(async () => void fireEvent.click(screen.getAllByRole("button", { name: tr("models.acp.addModel") })[0]!));
    const saved = calls[0]!.body.backends as AcpBackend[];
    expect(saved[0]!.custom).toEqual([{ id: old.id, name: old.id }]);
    expect(saved[0]!.models.filter((model) => model.id === old.id)).toEqual([{ id: old.id, name: old.id }]);
    expect(saved[1]).toEqual(codex);
  });

});
