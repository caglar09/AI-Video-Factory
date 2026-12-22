// @vitest-environment happy-dom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfigCenter } from "../../src/app/models/config-center.tsx";
import { pickerOptions } from "../../src/app/models/model-picker.tsx";
import { ModelsForm } from "../../src/app/models/models-form.tsx";
import { buildProviderPayload, OpenAiProvidersSection } from "../../src/app/models/openai-providers.tsx";
import type { StudioConfigSnapshot } from "../../src/lib/config-types.ts";
import { json, renderIn, tr } from "./fixtures.tsx";

function baseSnapshot(over: Partial<StudioConfigSnapshot> = {}): StudioConfigSnapshot {
  return {
    values: {},
    effectiveValues: {},
    sources: {},
    secrets: {
      GEMINI_API_KEY: { configured: false, source: "none" },
      FAL_KEY: { configured: false, source: "none" },
      ELEVENLABS_API_KEY: { configured: false, source: "none" },
      ANTHROPIC_API_KEY: { configured: false, source: "none" },
      OMNIROUTE_KEY: { configured: false, source: "none" },
    },
    bootstrap: [],
    flags: {
      allowSecrets: true,
      allowExecPaths: false,
      allowRemoteUrls: false,
      studioHostsConfigured: false,
      platform: "darwin",
    },
    execCandidates: {
      YS_WHISPER: [],
      YS_WHISPER_MODEL: [],
      YS_BROWSER_EXECUTABLE: [],
      YS_MANIM: [],
      YS_LATEX_BIN: [],
      YS_YTDLP: [],
    },
    allowedAcpCommands: [],
    comfyWorkflows: [],
    catalog: { providers: [], skipped: [] },
    openaiProviders: {
      items: [],
      source: "none",
      warnings: [],
      allowedRemoteHosts: [],
    },
    ...over,
  };
}

const ollamaView = {
  id: "ollama",
  label: "Ollama",
  baseUrl: "http://localhost:11434",
  enabled: true,
  capabilities: { chat: true, t2i: false, tts: false },
  models: { chat: ["qwen:7b"] },
  billing: { kind: "free" as const },
  qualityPrior: 0.8,
  secretConfigured: true,
  secretSource: "panel" as const,
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("OpenAI-compatible providers in Studio UI and ModelPicker", () => {
  it("exposes enabled chat OpenAI models in pickerOptions grouped by instance label", () => {
    const opts = pickerOptions([], "Claude", [
      ollamaView,
      { ...ollamaView, id: "disabled", enabled: false, models: { chat: ["hidden"] } },
      { ...ollamaView, id: "nochat", capabilities: { t2i: true }, models: { t2i: "flux" } },
      { ...ollamaView, id: "empty-chat", capabilities: { chat: true }, models: {} },
    ]);
    expect(opts.filter((o) => o.value.startsWith("openai:"))).toEqual([
      { value: "openai:ollama:qwen:7b", label: "qwen:7b", group: "Ollama" },
    ]);
  });

  it("supports template addition, model probing, multi-select chat, billing USD->micros conversion, key save/unset, and delete", async () => {
    const savedSnapshot = baseSnapshot({
      openaiProviders: {
        items: [ollamaView],
        source: "panel",
        warnings: [],
        allowedRemoteHosts: [],
      },
    });
    const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
      if (url === "/api/settings/openai-providers/probe") {
        return json({ models: ["qwen:7b", "llama3.1:8b"] });
      }
      // Kayıtlı kartta fetchedList yokken t2i+tts alanları list=undefined ile render edilir ve Save key config olmadan da hata vermez.
      if (url === "/api/settings/openai-providers") {
        return json({ config: savedSnapshot, models: { director: "openai:ollama:qwen:7b" } });
      }
      return json({});
    });
    vi.stubGlobal("fetch", fetchMock);

    const onSaved = vi.fn();
    const { rerender } = renderIn(
      <OpenAiProvidersSection
        state={baseSnapshot().openaiProviders}
        allowSecrets={true}
        onSaved={onSaved}
      />,
    );

    expect(screen.getByText(tr("config.openai.none"))).toBeTruthy();

    // Şablonlardan Ollama + tekrar Ollama + 3. Ollama (ollama-3) + Özel ekle
    fireEvent.click(screen.getByText("+ Ollama"));
    expect(screen.getByDisplayValue("Ollama")).toBeTruthy();
    fireEvent.click(screen.getByText("+ Ollama"));
    expect(screen.getByDisplayValue("ollama-2")).toBeTruthy();
    fireEvent.click(screen.getByText("+ Ollama"));
    expect(screen.getByDisplayValue("ollama-3")).toBeTruthy();
    fireEvent.click(screen.getAllByText(tr("config.openai.deleteCard"))[2]!);
    // İki kart varken ilk kartta değişiklik yaparak d.uid !== uid kolunu kapsa.
    fireEvent.change(screen.getAllByLabelText(tr("config.openai.label"))[0]!, { target: { value: "Ollama Primary" } });
    fireEvent.click(screen.getByText(tr("config.openai.addCustom")));
    expect(screen.getByDisplayValue("custom-openai")).toBeTruthy();

    // İkinci ve üçüncü kartı sil (henüz kaydedilmemiş taslaklar doğrudan kaldırılır)
    const delButtons = screen.getAllByText(tr("config.openai.deleteCard"));
    fireEvent.click(delButtons[2]!);
    fireEvent.click(screen.getAllByText(tr("config.openai.deleteCard"))[1]!);

    // İlk karta key yaz ve "Modelleri getir" düğmesine tıkla
    const keyInput = screen.getByLabelText(`ollama ${tr("config.openai.apiKey")}`) as HTMLInputElement;
    fireEvent.change(keyInput, { target: { value: "sk-draft" } });
    fireEvent.click(screen.getByText(tr("config.openai.fetchModels")));
    await waitFor(() => expect(screen.getByText(tr("config.openai.fetchedCount", { n: 2 }))).toBeTruthy());

    // Chat modeli açılır listeden seç/kaldır
    const chatBox = screen.getByRole("combobox", { name: tr("config.openai.chatModels") });
    fireEvent.focus(chatBox);
    fireEvent.click(screen.getByRole("option", { name: "qwen:7b" }));
    expect(screen.getByRole("button", { name: /qwen:7b/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /qwen:7b/ }));
    expect(screen.queryByRole("button", { name: /qwen:7b/ })).toBeNull();
    fireEvent.focus(chatBox);
    fireEvent.click(screen.getByRole("option", { name: "qwen:7b" }));

    fireEvent.click(screen.getByLabelText(tr("config.openai.cap.t2i")));
    fireEvent.click(screen.getByLabelText(tr("config.openai.cap.tts")));
    fireEvent.click(screen.getByLabelText(tr("config.openai.cap.i2i")));
    fireEvent.change(screen.getByLabelText(new RegExp(tr("config.openai.i2iMaxRefs"))), { target: { value: "1" } });
    fireEvent.click(screen.getByLabelText(tr("config.openai.cap.video")));
    fireEvent.change(screen.getByRole("combobox", { name: tr("config.openai.videoModel") }), { target: { value: "wan" } });
    fireEvent.keyDown(screen.getByRole("combobox", { name: tr("config.openai.videoModel") }), { key: "Enter" });
    fireEvent.change(screen.getByRole("combobox", { name: tr("config.openai.t2iModel") }), { target: { value: "flux" } });
    fireEvent.keyDown(screen.getByRole("combobox", { name: tr("config.openai.t2iModel") }), { key: "Enter" });
    fireEvent.change(screen.getByRole("combobox", { name: tr("config.openai.ttsModel") }), { target: { value: "kokoro" } });
    fireEvent.keyDown(screen.getByRole("combobox", { name: tr("config.openai.ttsModel") }), { key: "Enter" });
    fireEvent.change(screen.getByLabelText(tr("config.openai.ttsVoice")), { target: { value: "alloy" } });
    fireEvent.change(screen.getByLabelText(tr("config.openai.billing")), { target: { value: "paid" } });
    fireEvent.change(screen.getByLabelText(tr("config.openai.priceChatInput")), { target: { value: "1.5" } });
    fireEvent.change(screen.getByLabelText(tr("config.openai.priceChatOutput")), { target: { value: "2.5" } });
    fireEvent.change(screen.getByLabelText(tr("config.openai.priceT2i")), { target: { value: "0.04" } });
    fireEvent.change(screen.getByLabelText(tr("config.openai.priceTts")), { target: { value: "0.015" } });
    fireEvent.change(screen.getByLabelText(tr("config.openai.priceVideo")), { target: { value: "0.1" } });
    fireEvent.change(screen.getByLabelText(tr("config.openai.qualityPrior")), { target: { value: "0.85" } });
    fireEvent.change(screen.getByLabelText(tr("config.openai.label")), { target: { value: "My Ollama" } });
    fireEvent.change(screen.getByLabelText(tr("config.openai.id")), { target: { value: "ollama-new" } });
    fireEvent.change(screen.getByLabelText(tr("config.openai.id")), { target: { value: "ollama" } });
    fireEvent.change(screen.getByLabelText(tr("config.openai.baseUrl")), { target: { value: "http://127.0.0.1:11434" } });
    fireEvent.click(screen.getByLabelText(tr("config.openai.enabled")));
    fireEvent.click(screen.getByLabelText(tr("config.openai.enabled")));

    fireEvent.click(screen.getByText(tr("config.openai.saveList")));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());

    const putCall = fetchMock.mock.calls.find(([u]) => u === "/api/settings/openai-providers")!;
    const sent = JSON.parse(String(putCall[1]?.body)) as {
      providers: { billing: Record<string, unknown>; qualityPrior: number; models: Record<string, unknown> }[];
      secrets: Record<string, string>;
    };
    expect(sent.providers[0]!.billing).toEqual({
      kind: "paid",
      chatInputPer1M: 1_500_000,
      chatOutputPer1M: 2_500_000,
      t2iPerImage: 40_000,
      ttsPer1kChars: 15_000,
      videoPerSec: 100_000,
    });
    expect(sent.providers[0]!.qualityPrior).toBe(0.85);
    expect((sent.providers[0] as unknown as { capabilities: Record<string, unknown> }).capabilities).toMatchObject({ i2i: true, i2iMaxRefs: 1 });
    expect(sent.secrets).toEqual({ OPENAI_COMPAT_KEY__OLLAMA: "sk-draft" });

    // Kaydedilmiş kart render edilince: Save key / Unset key ve kayıtlı kart silme (t2i + tts fetchedList yokken list=undefined)
    rerender(
      <OpenAiProvidersSection
        state={{
          ...savedSnapshot.openaiProviders,
          items: [
            {
              ...ollamaView,
              capabilities: { chat: true, t2i: true, tts: true },
              models: { chat: ["qwen:7b"], t2i: "flux", tts: "kokoro", ttsVoice: "alloy" },
              qualityPrior: undefined as unknown as number,
            },
          ],
        }}
        allowSecrets={true}
        onSaved={onSaved}
      />,
    );
    const savedKeyInput = screen.getByLabelText(`ollama ${tr("config.openai.apiKey")}`) as HTMLInputElement;
    fireEvent.change(savedKeyInput, { target: { value: "sk-rotated" } });
    fireEvent.click(screen.getByText(tr("config.openai.saveKey")));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(2));

    fireEvent.click(screen.getByText(tr("config.openai.removeKey")));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(3));

    // Kaydedilmiş anahtarlı kartta yeni anahtar girip Save List ile birlikte gönderme
    fireEvent.change(screen.getByLabelText(`ollama ${tr("config.openai.apiKey")}`), { target: { value: "sk-with-list" } });
    fireEvent.click(screen.getByText(tr("config.openai.saveList")));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(4));

    // Negatif fiyat hatası istemci tarafında yakalanır
    fireEvent.change(screen.getByLabelText(tr("config.openai.billing")), { target: { value: "paid" } });
    fireEvent.change(screen.getByLabelText(tr("config.openai.priceChatInput")), { target: { value: "-1" } });
    fireEvent.click(screen.getByText(tr("config.openai.saveList")));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain(tr("config.openai.badPrice")));
    fireEvent.change(screen.getByLabelText(tr("config.openai.billing")), { target: { value: "free" } });

    // Kayıtlı kartı silme
    fireEvent.click(screen.getByText(tr("config.openai.deleteCard")));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(5));
  });

  it("handles shell read-only mode, disabled secrets, warnings, API errors, and ModelsForm integration", async () => {
    const shellSnapshot = baseSnapshot({
      flags: {
        allowSecrets: false,
        allowExecPaths: false,
        allowRemoteUrls: false,
        studioHostsConfigured: false,
        platform: "linux",
      },
      openaiProviders: {
        items: [
          {
            ...ollamaView,
            billing: { kind: "paid", chatInputPer1M: 1_000_000, chatOutputPer1M: 2_000_000 },
            secretConfigured: false,
            secretSource: "none",
          },
          { ...ollamaView, id: "no-caps", label: "", capabilities: {}, models: {} },
        ],
        source: "shell",
        warnings: ["bad host: evil.example"],
        allowedRemoteHosts: ["openrouter.ai"],
      },
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/settings/openai-providers/probe") return json({ error: "DNS failed: evil.example" }, 400);
        if (url === "/api/settings/openai-providers") return new Response("err", { status: 403 });
        return json({});
      }),
    );

    renderIn(<ModelsForm initial={{}} acp={[]} openaiProviders={shellSnapshot.openaiProviders.items} initialConfig={shellSnapshot} />);
    fireEvent.click(screen.getByRole("tab", { name: tr("config.tab.agents") }));

    expect(screen.getByText(tr("config.openai.shellLocked"))).toBeTruthy();
    expect(screen.getByText("bad host: evil.example")).toBeTruthy();
    expect(screen.getAllByText(tr("config.secret.disabled")).length).toBeGreaterThan(0);

    // Modelleri getir hata döndürürse alarm gösterir
    fireEvent.click(screen.getAllByText(tr("config.openai.fetchModels"))[0]!);
    await waitFor(() =>
      expect(screen.getAllByRole("alert").some((el) => el.textContent?.includes("DNS failed: evil.example"))).toBe(true),
    );

    // ModelPicker içinde openai:ollama:qwen:7b seçilebilir
    const bulkSection = screen.getByText(tr("models.bulk.title")).closest("section")!;
    const agentSelect = bulkSection.querySelector('[role="combobox"]')!;
    fireEvent.click(agentSelect);
    expect(screen.getAllByText("qwen:7b").length).toBeGreaterThan(0);

    // ModelsForm + ConfigCenter içinden PUT başarılı olunca hem config hem models güncellenir (ve models olmadan da çalışır)
    cleanup();
    const updatedFromModels = baseSnapshot({
      openaiProviders: { items: [ollamaView], source: "panel", warnings: [], allowedRemoteHosts: [] },
    });
    let putNum = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/settings/openai-providers") {
          putNum++;
          if (putNum === 1) return json({ config: updatedFromModels, models: { director: "openai:ollama:qwen:7b" } });
          if (putNum === 2) return json({ config: updatedFromModels });
          return json({});
        }
        return json({});
      }),
    );
    renderIn(<ModelsForm initial={{}} acp={[]} initialConfig={updatedFromModels} />);
    fireEvent.click(screen.getByRole("tab", { name: tr("config.tab.agents") }));
    fireEvent.click(screen.getByText(tr("config.openai.saveList")));
    await waitFor(() => expect(screen.getByText("qwen:7b")).toBeTruthy());
    fireEvent.click(screen.getByText(tr("config.openai.saveList")));
    await waitFor(() => expect(putNum).toBe(2));
    fireEvent.click(screen.getByText(tr("config.openai.saveList")));
    await waitFor(() => expect(putNum).toBe(3));

    // ConfigCenter doğrudan key güncelleme başarısızlığı (non-JSON 500 + JSON 400 error)
    cleanup();
    const errSnap = baseSnapshot({
      openaiProviders: {
        items: [ollamaView],
        source: "panel",
        warnings: [],
        allowedRemoteHosts: [],
      },
    });
    let errStep = 0;
    let probeStep = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/settings/openai-providers") {
          errStep++;
          if (errStep === 1) return json({ error: "Kayıt reddedildi" }, 400);
          if (errStep === 2) return json({});
          if (errStep === 3) return new Response("key-500", { status: 500 });
          if (errStep === 4) return json({ error: "Liste reddedildi" }, 400);
          return new Response("no", { status: 500 });
        }
        if (url === "/api/settings/openai-providers/probe") {
          probeStep++;
          return probeStep === 1 ? json({}) : new Response("fail", { status: 502 });
        }
        return json({});
      }),
    );
    renderIn(<ConfigCenter config={errSnap} onConfigChange={() => {}} agentsSlot={<div />} />);
    fireEvent.click(screen.getByRole("tab", { name: tr("config.tab.agents") }));
    const ki = screen.getByLabelText(`ollama ${tr("config.openai.apiKey")}`);
    fireEvent.change(ki, { target: { value: "sk-x" } });
    fireEvent.click(screen.getByText(tr("config.openai.saveKey")));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Kayıt reddedildi"));
    fireEvent.change(ki, { target: { value: "sk-empty-ok" } });
    fireEvent.click(screen.getByText(tr("config.openai.saveKey")));
    await waitFor(() => expect((ki as HTMLInputElement).value).toBe(""));
    fireEvent.change(ki, { target: { value: "sk-key-500" } });
    fireEvent.click(screen.getByText(tr("config.openai.saveKey")));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("500"));
    fireEvent.click(screen.getByText(tr("config.openai.fetchModels")));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    fireEvent.click(screen.getByText(tr("config.openai.saveList")));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Liste reddedildi"));
    fireEvent.click(screen.getByText(tr("config.openai.fetchModels")));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("502"));
    fireEvent.click(screen.getByText(tr("config.openai.saveList")));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("500"));

    // buildProviderPayload kalite varsayılanı ve chat-only olmayan paid dalları
    const customPayload = buildProviderPayload(
      {
        uid: "u",
        i2i: false,
        id: "t",
        label: "T",
        baseUrl: "http://localhost:1",
        enabled: true,
        chat: false,
        t2i: false,
        tts: false,
        video: false,
        chatModelsText: "",
        t2iModel: "",
        ttsModel: "",
        ttsVoice: "",
        videoModel: "",
        billingKind: "paid",
        chatInputUsd: "",
        chatOutputUsd: "",
        t2iUsd: "",
        ttsUsd: "",
        videoUsd: "",
        qualityPrior: "",
        secretConfigured: false,
        secretSource: "none",
      },
      "bad",
    );
    expect(customPayload.qualityPrior).toBe(0.8);
    expect(customPayload.billing).toEqual({ kind: "paid" });
  });

  it("names an unlabelled connection by its id in the pending-model warning", async () => {
    const fetchMock = vi.fn(async () => json({}));
    vi.stubGlobal("fetch", fetchMock);
    renderIn(<OpenAiProvidersSection state={{ ...baseSnapshot().openaiProviders, items: [{ ...ollamaView, label: "" }] }} allowSecrets={true} onSaved={vi.fn()} />);
    fireEvent.change(screen.getByRole("combobox", { name: tr("config.openai.chatModels") }), { target: { value: "bekleyen" } });
    fireEvent.click(screen.getByText(tr("config.openai.saveList")));
    expect((await screen.findByRole("alert")).textContent).toContain(tr("config.openai.pendingModel", { name: "bekleyen", field: tr("config.openai.chatModels"), card: "ollama" }));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses to save while a typed model name is pending, and forgets it when the capability is turned off", async () => {
    const fetchMock = vi.fn(async () => json({ config: baseSnapshot(), models: {} }));
    vi.stubGlobal("fetch", fetchMock);
    renderIn(<OpenAiProvidersSection state={{ ...baseSnapshot().openaiProviders, items: [ollamaView] }} allowSecrets={true} onSaved={vi.fn()} />);
    const box = screen.getByRole("combobox", { name: tr("config.openai.chatModels") });
    fireEvent.change(box, { target: { value: "forgotten-model" } });
    fireEvent.click(screen.getByText(tr("config.openai.saveList")));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("forgotten-model");
    expect(alert.textContent).toContain(tr("config.openai.chatModels"));
    expect(fetchMock).not.toHaveBeenCalled();
    // Kapatılan yeteneğin bekleyen yazısı kaydı engellemez.
    fireEvent.click(screen.getByLabelText(tr("config.openai.cap.chat")));
    fireEvent.click(screen.getByText(tr("config.openai.saveList")));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    // Kutuyu temizlemek de kaydı açar.
    fireEvent.click(screen.getByLabelText(tr("config.openai.cap.chat")));
    const box2 = screen.getByRole("combobox", { name: tr("config.openai.chatModels") });
    fireEvent.change(box2, { target: { value: "x" } });
    fireEvent.change(box2, { target: { value: "" } });
    fireEvent.click(screen.getByText(tr("config.openai.saveList")));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });
});

describe("fiyatsız ücretli kayıt", () => {
  const unpriced = { ...ollamaView, id: "elle", capabilities: { chat: false, t2i: true, tts: false }, models: { t2i: "m" }, billing: { kind: "paid" as const } };

  it("kapalı ve uyarılı görünür; kapalı olarak kaydedilebilir, fiyatsız açılamaz", async () => {
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) => json({ config: baseSnapshot() }));
    vi.stubGlobal("fetch", fetch);
    renderIn(<OpenAiProvidersSection state={{ items: [unpriced], source: "panel", warnings: [], allowedRemoteHosts: [] }} allowSecrets onSaved={() => {}} />);
    expect(screen.getByText(tr("config.openai.needsPrice"))).toBeTruthy();
    const box = screen.getByRole("checkbox", { name: tr("config.openai.enabled") }) as HTMLInputElement;
    expect(box.checked).toBe(false);
    fireEvent.click(screen.getByText(tr("config.openai.saveList")));
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(JSON.parse(String(fetch.mock.calls[0]![1]!.body)).providers[0]).toMatchObject({ id: "elle", enabled: false, billing: { kind: "paid" } });
    fireEvent.click(box);
    fireEvent.click(screen.getByText(tr("config.openai.saveList")));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain(tr("config.openai.badPrice")));
  });
});
