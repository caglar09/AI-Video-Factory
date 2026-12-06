// @vitest-environment happy-dom
// Yapılandırma merkezi (ConfigCenter), ACP izinli komut listesi ve ModelsForm kapsam testleri.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfigCenter } from "../../src/app/models/config-center.tsx";
import { AcpAgents } from "../../src/app/models/acp-agents.tsx";
import { ModelsForm } from "../../src/app/models/models-form.tsx";
import type { StudioConfigSnapshot } from "../../src/lib/config-types.ts";
import { json, renderIn, tr } from "./fixtures.tsx";

function baseSnapshot(over: Partial<StudioConfigSnapshot> = {}): StudioConfigSnapshot {
  return {
    values: { YS_IMAGE_CLI: "codex" },
    effectiveValues: {
      YS_IMAGE_CLI: "codex",
      YS_RENDER_GL: "angle",
      OMNIROUTE_URL: "http://localhost:20128",
      OMNIROUTE_I2I_ENABLED: "0",
      FAL_ENABLE_UNVERIFIED: "1",
      YS_WHISPER: "/usr/local/bin/whisper-cli",
    },
    sources: {
      YS_IMAGE_CLI: "panel",
      YS_RENDER_GL: "panel",
      OMNIROUTE_URL: "dotenv",
      OMNIROUTE_I2I_ENABLED: "panel",
      FAL_ENABLE_UNVERIFIED: "default",
      YS_WHISPER: "panel",
      YS_TTS_LOCAL: "default",
      YS_MANIM: "shell",
    },
    secrets: {
      GEMINI_API_KEY: { configured: true, source: "panel" },
      FAL_KEY: { configured: false, source: "none" },
      ELEVENLABS_API_KEY: { configured: true, source: "shell" },
      ANTHROPIC_API_KEY: { configured: false, source: "none" },
      OMNIROUTE_KEY: { configured: false, source: "none" },
    },
    bootstrap: [
      { key: "STORE", configured: true, value: "fs" },
      { key: "DATABASE_URL", configured: true },
      { key: "S3_BUCKET", configured: false },
    ],
    flags: {
      allowSecrets: true,
      allowExecPaths: false,
      allowRemoteUrls: false,
      studioHostsConfigured: false,
      platform: "darwin",
    },
    execCandidates: {
      YS_WHISPER: [{ id: "whisper-0", label: "whisper-cli (/usr/local/bin/whisper-cli)", path: "/usr/local/bin/whisper-cli" }],
      YS_WHISPER_MODEL: [],
      YS_BROWSER_EXECUTABLE: [{ id: "chrome-0", label: "Chrome (/Applications/Chrome)", path: "/Applications/Chrome" }],
      YS_MANIM: [],
      YS_LATEX_BIN: [],
      YS_YTDLP: [],
    },
    allowedAcpCommands: ["codex-acp", "gemini --experimental-acp"],
    comfyWorkflows: [
      {
        id: "t2i",
        file: "t2i.json",
        capabilities: ["t2i"],
        installed: true,
        source: "user",
        expectedPlaceholders: ["prompt", "width"],
        missingPlaceholders: ["width"],
      },
      {
        id: "i2i",
        file: "i2i.json",
        capabilities: ["i2i_multiref"],
        installed: false,
        source: "missing",
        expectedPlaceholders: ["prompt", "image"],
        missingPlaceholders: [],
      },
    ],
    catalog: {
      providers: [{ id: "cli-image:codex", local: true, billing: "subscription", capabilities: ["t2i"] }],
      skipped: ["FAL_KEY tanımlı değil"],
    },
    openaiProviders: {
      items: [],
      source: "none",
      warnings: [],
      allowedRemoteHosts: [],
    },
    ...over,
  };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("ConfigCenter", () => {
  it("renders banner, quick actions, tabs, probes, secrets, exec candidates, comfy upload and error handling", async () => {
    const updated = baseSnapshot({
      values: { YS_TTS_LOCAL: "say" },
      effectiveValues: { ...baseSnapshot().effectiveValues, YS_IMAGE_CLI: "", YS_TTS_LOCAL: "say" },
      sources: { ...baseSnapshot().sources, YS_IMAGE_CLI: "default", YS_TTS_LOCAL: "panel" },
      flags: { allowSecrets: true, allowExecPaths: false, allowRemoteUrls: false, studioHostsConfigured: true, platform: "darwin" },
    });
    let callCount = 0;
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      callCount++;
      if (url === "/api/settings/config" && init?.method === "PUT") {
        const body = JSON.parse(String(init.body));
        if (body.values?.GEMINI_IMAGE_MODEL === "bad-err") return json({ error: "Kayıt reddedildi" }, 400);
        if (body.values?.GEMINI_IMAGE_MODEL === "bad-empty") return new Response("nope", { status: 500 });
        return json(updated);
      }
      if (url === "/api/settings/test") {
        const { target } = JSON.parse(String(init?.body));
        if (target === "gemini") return new Response("down", { status: 503 });
        if (target === "omniroute") return json({ target, ok: false, status: "warn", detail: "Yerel sunucu kapalı" });
        if (target === "fal") return json({ target, ok: false, status: "fail", detail: "Anahtar yok" });
        if (target === "manim") return json({ target, ok: true, status: "ok", detail: "Manim 0.18" });
        if (target === "latex") return json({ target, ok: false, status: "fail", detail: "Bulunamadı" });
        return json({ target, ok: true, status: "ok", detail: target === "codex" ? "Codex CLI hazır" : `${target} hazır` });
      }
      if (url.startsWith("/api/settings/comfy-workflows/")) {
        if (init?.method === "DELETE") {
          if (url.endsWith("/fail")) return new Response("err", { status: 400 });
          return json({ config: updated });
        }
        return json({ config: updated });
      }
      return json({});
    });
    vi.stubGlobal("fetch", fetchMock);

    const onConfigChange = vi.fn();
    const initial = baseSnapshot({
      values: {},
      effectiveValues: { ...baseSnapshot().effectiveValues, YS_IMAGE_CLI: "", YS_TTS_LOCAL: "", OMNIROUTE_I2I_ENABLED: "1" },
      sources: { ...baseSnapshot().sources, YS_IMAGE_CLI: "default", YS_TTS_LOCAL: "default" },
      flags: { allowSecrets: true, allowExecPaths: false, allowRemoteUrls: false, studioHostsConfigured: true, platform: "darwin" },
    });

    const { rerender } = renderIn(<ConfigCenter config={initial} onConfigChange={onConfigChange} agentsSlot={<div data-testid="agents-slot" />} />);

    // YS_STUDIO_HOSTS uyarısı ve katalog özeti görünür
    expect(screen.getByRole("alert").textContent).toContain(tr("config.warn.studioHosts"));
    expect(screen.getByText(tr("config.summary.warnings", { n: 1 }))).toBeTruthy();

    // Hızlı başlatma düğmeleri: Codex & macOS say
    fireEvent.click(screen.getByText(tr("config.summary.enableCodex")));
    await waitFor(() => expect(onConfigChange).toHaveBeenCalled());
    fireEvent.click(screen.getByText(tr("config.summary.enableSay")));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/settings/config", expect.objectContaining({ method: "PUT" })));

    // Codex provider kartı toggle (kapalı->açık ve açık->kapalı)
    rerender(<ConfigCenter config={baseSnapshot({ effectiveValues: { ...baseSnapshot().effectiveValues, OMNIROUTE_I2I_ENABLED: "1" } })} onConfigChange={onConfigChange} agentsSlot={<div data-testid="agents-slot" />} />);
    const codexSection = screen.getByText(tr("config.provider.codex.title")).closest("section")!;
    fireEvent.click(within(codexSection).getByText(tr("config.action.disable")));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());

    // Probe ok / warn / fail / network-http error
    fireEvent.click(within(codexSection).getByText(tr("config.action.test")));
    await waitFor(() => expect(screen.getByText("Codex CLI hazır")).toBeTruthy());

    const omniSection = screen.getByText(tr("config.provider.omniroute.title")).closest("section")!;
    fireEvent.click(within(omniSection).getByText(tr("config.action.test")));
    await waitFor(() => expect(screen.getByText("Yerel sunucu kapalı")).toBeTruthy());

    const falSection = screen.getByText(tr("config.provider.fal.title")).closest("section")!;
    fireEvent.click(within(falSection).getByText(tr("config.action.test")));
    await waitFor(() => expect(screen.getByText("Anahtar yok")).toBeTruthy());

    // Probe HTTP hatası
    const geminiSection = screen.getByText(tr("config.provider.gemini.title")).closest("section")!;
    fireEvent.click(within(geminiSection).getByText(tr("config.action.test")));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("503"));

    // Metin alanı düzenleme + kaydet + hata + panel sıfırlama + toggle alanı
    const gemModelInput = document.getElementById("cfg-GEMINI_IMAGE_MODEL") as HTMLInputElement;
    fireEvent.change(gemModelInput, { target: { value: "bad-err" } });
    fireEvent.click(within(gemModelInput.closest("div")!).getByText(tr("config.action.save")));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Kayıt reddedildi"));

    fireEvent.change(gemModelInput, { target: { value: "bad-empty" } });
    fireEvent.click(within(gemModelInput.closest("div")!).getByText(tr("config.action.save")));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("500"));

    // Panel source olan OMNIROUTE_I2I_ENABLED toggle (1->0 ve 0->1) + reset
    const i2iRow = screen.getByText("OMNIROUTE_I2I_ENABLED").closest("div")!.parentElement!;
    fireEvent.click(within(i2iRow).getByText(tr("config.action.disable")));
    await waitFor(() => expect(within(i2iRow).getByText(tr("config.action.reset")).hasAttribute("disabled")).toBe(false));
    rerender(<ConfigCenter config={baseSnapshot()} onConfigChange={onConfigChange} agentsSlot={<div data-testid="agents-slot" />} />);
    const i2iRowOff = screen.getByText("OMNIROUTE_I2I_ENABLED").closest("div")!.parentElement!;
    fireEvent.click(within(i2iRowOff).getByText(tr("config.action.enable")));
    await waitFor(() => expect(within(i2iRowOff).getByText(tr("config.action.reset")).hasAttribute("disabled")).toBe(false));
    fireEvent.click(within(i2iRowOff).getByText(tr("config.action.reset")));
    await waitFor(() => expect(within(i2iRowOff).getByText(tr("config.action.enable")).hasAttribute("disabled")).toBe(false));

    // Secret kaydet & sil
    const falKeyInput = document.getElementById("sec-FAL_KEY") as HTMLInputElement;
    fireEvent.change(falKeyInput, { target: { value: "fal-secret-123" } });
    fireEvent.click(within(falKeyInput.closest("div")!).getByText(tr("config.action.save")));
    await waitFor(() => expect((document.getElementById("sec-FAL_KEY") as HTMLInputElement).value).toBe(""));

    const gemSecretBlock = document.getElementById("sec-GEMINI_API_KEY")!.closest("div")!.parentElement!;
    fireEvent.click(within(gemSecretBlock).getByText(tr("config.action.remove")));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());

    // ComfyUI probe + upload + remove (başarı)
    const comfyCard = screen.getByText(tr("config.provider.comfyui.title")).closest("section")!;
    fireEvent.click(within(comfyCard).getByText(tr("config.action.test")));
    await waitFor(() => expect(within(comfyCard).getByRole("status")).toBeTruthy());

    expect(screen.getByText(tr("config.comfy.missingPlaceholders", { list: "{{width}}" }))).toBeTruthy();
    const uploadInput = screen.getByLabelText(`t2i ${tr("config.action.upload")}`) as HTMLInputElement;
    // Dosya seçilmeden change tetikleme (f yok)
    fireEvent.change(uploadInput, { target: { files: [] } });
    const file = new File(['{"1":{"class_type":"KSampler"}}'], "t2i.json", { type: "application/json" });
    Object.defineProperty(file, "text", { value: async () => '{"1":{"class_type":"KSampler"}}' });
    fireEvent.change(uploadInput, { target: { files: [file] } });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/settings/comfy-workflows/t2i", expect.objectContaining({ method: "POST" })));

    await waitFor(() => expect(within(comfyCard).getByText(tr("config.action.remove")).hasAttribute("disabled")).toBe(false));
    fireEvent.click(within(comfyCard).getByText(tr("config.action.remove")));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/settings/comfy-workflows/t2i", expect.objectContaining({ method: "DELETE" })));

    // Diğer sekmeler: video, audio, agents, tools, infra
    fireEvent.click(screen.getByRole("tab", { name: tr("config.tab.video") }));
    expect(screen.getByText("FAL_ENABLE_UNVERIFIED")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: tr("config.tab.audio") }));
    const saySection = screen.getByText(tr("config.provider.say.title")).closest("section")!;
    fireEvent.click(within(saySection).getByText(tr("config.action.enable")));
    await waitFor(() => expect(within(saySection).getByText(tr("config.action.test")).hasAttribute("disabled")).toBe(false));
    // sayEnabled=true -> disable tıkla
    rerender(<ConfigCenter config={updated} onConfigChange={onConfigChange} agentsSlot={<div data-testid="agents-slot" />} />);
    const saySectionAfter = screen.getByText(tr("config.provider.say.title")).closest("section")!;
    fireEvent.click(within(saySectionAfter).getByText(tr("config.action.disable")));
    await waitFor(() => expect(within(saySectionAfter).getByText(tr("config.action.test")).hasAttribute("disabled")).toBe(false));
    fireEvent.click(within(saySectionAfter).getByText(tr("config.action.test")));
    await waitFor(() => expect(within(saySectionAfter).getByRole("status")).toBeTruthy());

    const whisperSection = screen.getByText(tr("config.provider.whisper.title")).closest("section")!;
    fireEvent.click(within(whisperSection).getByText(tr("config.action.test")));
    await waitFor(() => expect(within(whisperSection).getByRole("status")).toBeTruthy());

    const elSection = screen.getByText(tr("config.provider.elevenlabs.title")).closest("section")!;
    fireEvent.click(within(elSection).getByText(tr("config.action.test")));
    await waitFor(() => expect(within(elSection).getByRole("status")).toBeTruthy());

    const whisperSelect = document.getElementById("exec-YS_WHISPER") as HTMLSelectElement;
    fireEvent.change(whisperSelect, { target: { value: "whisper-0" } });
    await waitFor(() => expect(whisperSelect.hasAttribute("disabled")).toBe(false));
    fireEvent.change(whisperSelect, { target: { value: "" } });
    await waitFor(() => expect(whisperSelect.hasAttribute("disabled")).toBe(false));
    const whisperExecBlock = whisperSelect.closest("div")!;
    fireEvent.click(within(whisperExecBlock).getByText(tr("config.action.reset")));
    await waitFor(() => expect(whisperSelect.hasAttribute("disabled")).toBe(false));

    fireEvent.click(screen.getByRole("tab", { name: tr("config.tab.agents") }));
    expect(screen.getByTestId("agents-slot")).toBeTruthy();
    const antSection = screen.getByText(tr("config.provider.anthropic.title")).closest("section")!;
    fireEvent.click(within(antSection).getByText(tr("config.action.test")));
    await waitFor(() => expect(within(antSection).getByRole("status")).toBeTruthy());

    fireEvent.click(screen.getByRole("tab", { name: tr("config.tab.tools") }));
    const renderSection = screen.getByText(tr("config.provider.render.title")).closest("section")!;
    fireEvent.click(within(renderSection).getByText(tr("config.action.test")));
    await waitFor(() => expect(within(renderSection).getByRole("status")).toBeTruthy());

    const glSelect = document.getElementById("cfg-YS_RENDER_GL") as HTMLSelectElement;
    fireEvent.change(glSelect, { target: { value: "swiftshader" } });
    await waitFor(() => expect(glSelect.hasAttribute("disabled")).toBe(false));
    fireEvent.click(within(glSelect.closest("div")!).getByText(tr("config.action.reset")));
    await waitFor(() => expect(glSelect.hasAttribute("disabled")).toBe(false));
    fireEvent.click(screen.getByText(`manim: ${tr("config.action.test")}`));
    await waitFor(() => expect(screen.getByText("manim: Manim 0.18")).toBeTruthy());
    fireEvent.click(screen.getByText(`latex: ${tr("config.action.test")}`));
    await waitFor(() => expect(screen.getByText("latex: Bulunamadı")).toBeTruthy());

    fireEvent.click(screen.getByRole("tab", { name: tr("config.tab.infra") }));
    expect(screen.getByText("fs")).toBeTruthy();
    expect(screen.getByText(tr("config.infra.set"))).toBeTruthy();
    expect(screen.getByText(tr("config.infra.unset"))).toBeTruthy();
    expect(callCount).toBeGreaterThan(5);
  });

  it("renders disabled secrets, remote URLs enabled, free-text exec paths when flags allow, and ModelsForm wrapper", async () => {
    const cfg = baseSnapshot({
      values: { OMNIROUTE_URL: "https://remote.example:20128" },
      effectiveValues: { OMNIROUTE_URL: "https://remote.example:20128" },
      sources: { OMNIROUTE_URL: "panel", YS_WHISPER: "none" },
      execCandidates: {} as StudioConfigSnapshot["execCandidates"],
      flags: { allowSecrets: false, allowExecPaths: true, allowRemoteUrls: true, studioHostsConfigured: false, platform: "linux" },
      catalog: { providers: [], skipped: [] },
    });
    let uploadStep = 0;
    let removeStep = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/settings/comfy-workflows/")) {
        if (init?.method === "DELETE") {
          removeStep++;
          if (removeStep === 1) return new Response("nope", { status: 410 });
          if (removeStep === 2) return json({ error: "silinemedi" }, 400);
          return json({});
        }
        uploadStep++;
        if (uploadStep === 1) return new Response("too large", { status: 413 });
        if (uploadStep === 2) return json({ error: "geçersiz şema" }, 400);
        return json({});
      }
      return json(cfg);
    }));

    renderIn(<ModelsForm initial={{}} acp={[]} initialConfig={cfg} />);
    expect(screen.getAllByText(tr("config.secret.disabled")).length).toBeGreaterThan(0);
    expect(screen.queryByRole("alert")).toBeNull();

    // Codex kapalıyken ProviderCard Enable düğmesi (477)
    const codexCard = screen.getByText(tr("config.provider.codex.title")).closest("section")!;
    fireEvent.click(within(codexCard).getByText(tr("config.action.enable")));
    await waitFor(() => expect(within(codexCard).getByText(tr("config.action.enable")).hasAttribute("disabled")).toBe(false));

    // Panel kaynaklı text alanı reset
    const omniInput = document.getElementById("cfg-OMNIROUTE_URL") as HTMLInputElement;
    fireEvent.click(within(omniInput.closest("div")!.parentElement!).getByText(tr("config.action.reset")));
    await waitFor(() => expect(omniInput.hasAttribute("disabled")).toBe(false));

    // Comfy upload: HTTP non-JSON hata (413), JSON hata (400) ve config'siz 200
    const uploadInput = screen.getByLabelText(`i2i ${tr("config.action.upload")}`) as HTMLInputElement;
    const f = new File(["{}"], "i2i.json");
    Object.defineProperty(f, "text", { value: async () => "{}" });
    fireEvent.change(uploadInput, { target: { files: [f] } });
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("413"));
    fireEvent.change(uploadInput, { target: { files: [f] } });
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("geçersiz şema"));
    fireEvent.change(uploadInput, { target: { files: [f] } });
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());

    // Comfy remove: HTTP non-JSON hata (410), JSON hata (400) ve config'siz 200
    const comfyCard = screen.getByText(tr("config.provider.comfyui.title")).closest("section")!;
    const removeBtn = within(comfyCard).getByText(tr("config.action.remove"));
    fireEvent.click(removeBtn);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("410"));
    fireEvent.click(removeBtn);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("silinemedi"));
    fireEvent.click(removeBtn);
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());

    // allowExecPaths=true iken Audio sekmesinde YS_WHISPER serbest metin alanı görünür
    fireEvent.click(screen.getByRole("tab", { name: tr("config.tab.audio") }));
    expect(document.getElementById("cfg-YS_WHISPER")).toBeTruthy();

    // Tools sekmesinde YS_RENDER_GL varsayılan fallback "angle" (718)
    fireEvent.click(screen.getByRole("tab", { name: tr("config.tab.tools") }));
    expect((document.getElementById("cfg-YS_RENDER_GL") as HTMLSelectElement).value).toBe("angle");

    // Agents sekmesinde ModelsForm üzerinden AcpAgents allowedCommands görünür
    fireEvent.click(screen.getByRole("tab", { name: tr("config.tab.agents") }));
    expect(screen.getByText("codex-acp")).toBeTruthy();
  });

  it("AcpAgents lists allowed commands read-only and adds one via PUT + POST discover", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === "/api/settings/acp") {
        return json({
          acp: {
            backends: [
              { id: "codex-acp", label: "codex-acp", command: "codex-acp", args: [], models: [], custom: [], efforts: [], images: false },
            ],
          },
          models: {},
        });
      }
      if (url === "/api/settings/acp/discover") {
        return json({
          acp: {
            backends: [
              { id: "codex-acp", label: "codex-acp", command: "codex-acp", args: [], models: [{ id: "gpt-5", name: "GPT-5" }], custom: [], efforts: [], images: false },
            ],
          },
          models: {},
        });
      }
      return json({});
    });
    vi.stubGlobal("fetch", fetchMock);
    const onSaved = vi.fn();

    renderIn(
      <AcpAgents
        backends={[
          { id: "gemini", label: "Gemini", command: "gemini", args: ["--experimental-acp"], models: [], custom: [], efforts: [], images: false },
          { id: "codex-acp", label: "Codex", command: "other", args: [], models: [], custom: [], efforts: [], images: false },
        ]}
        allowedCommands={["gemini --experimental-acp", "codex-acp", "---"]}
        onSaved={onSaved}
      />,
    );

    expect(screen.getByText(tr("models.acp.allowedAdded"))).toBeTruthy();
    const addButtons = screen.getAllByText(tr("models.acp.allowedAdd"));
    fireEvent.click(addButtons[0]!);
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    fireEvent.click(addButtons[1]!);
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(2));
    expect(fetchMock).toHaveBeenCalledWith("/api/settings/acp", expect.objectContaining({ method: "PUT" }));
    expect(fetchMock).toHaveBeenCalledWith("/api/settings/acp/discover", expect.objectContaining({ method: "POST" }));
  });
});
