import { describe, expect, it } from "vitest";
import { buildModelCatalog, modelsFor, splitMediaId } from "../src/model-catalog.ts";
import { normalizeOpenAiProvider } from "../src/openai-providers.ts";

const omni = normalizeOpenAiProvider({
  id: "omni", label: "OmniRoute", baseUrl: "http://localhost:20128/v1", enabled: true,
  capabilities: { chat: true, t2i: true }, models: { chat: ["gpt-x"], t2i: "flux" }, billing: { kind: "free" },
});
const off = normalizeOpenAiProvider({
  id: "off", label: "Kapalı", baseUrl: "http://localhost:1/v1", enabled: false,
  capabilities: { chat: true }, models: { chat: ["m"] }, billing: { kind: "free" },
});

const paid = normalizeOpenAiProvider({
  id: "cloud", label: "Bulut", baseUrl: "https://api.openai.com/v1", enabled: true,
  capabilities: { chat: true, t2i: true, i2i: true, tts: true, video: true },
  models: { chat: ["c"], t2i: "i", tts: "t", ttsVoice: "v", video: "vid" },
  billing: { kind: "paid", chatInputPer1M: 1, chatOutputPer1M: 2, t2iPerImage: 1, ttsPer1kChars: 1, videoPerSec: 1 },
}, { allowedRemoteHosts: ["api.openai.com"] } as never);

describe("OpenAI uyumlu yetenek eşlemesi", () => {
  it("i2i ve video yeteneklerini üretim adlarına çevirir, uzak sunucuyu yerel saymaz", () => {
    const cat = buildModelCatalog({ acp: [], openaiProviders: [paid], media: [] });
    const p = cat.providers.find((x) => x.id === "openai:cloud")!;
    expect(p.capabilities).toEqual(["llm", "t2i", "i2i_multiref", "tts", "i2v"]);
    expect(p.local).toBe(false);
    expect(p.billing).toBe("paid");
  });
});

describe("model kataloğu", () => {
  const cat = buildModelCatalog({
    acp: [{ id: "agy", label: "Antigravity", command: "agy", args: ["acp"], models: [{ id: "g4", name: "Gemini 4" }] } as never, { id: "empty", label: "Boş", command: "x", args: [], models: [] } as never],
    openaiProviders: [omni, off],
    media: [
      { id: "fal:flux-dev", capabilities: ["t2i"], billing: "paid", local: false },
      { id: "fal:seedream", capabilities: ["t2i", "i2i_multiref"], billing: "paid", local: false },
      { id: "openai:omni:flux", capabilities: ["t2i"], billing: "free", local: true },
      { id: "elevenlabs:tts", capabilities: ["tts"], billing: "paid", local: false },
      { id: "mystery", capabilities: ["stt"], billing: "paid", local: false },
    ],
  });

  it("sağlayıcıları türleriyle ve model sayılarıyla listeler", () => {
    const byId = Object.fromEntries(cat.providers.map((p) => [p.id, p]));
    expect(byId.claude!.kind).toBe("claude");
    expect(byId["acp:agy"]!.modelCount).toBe(1);
    expect(byId["acp:empty"]!.ready).toBe(false);
    expect(byId["openai:omni"]!.local).toBe(true);
    expect(byId["openai:omni"]!.capabilities).toEqual(["llm", "t2i"]);
    expect(byId["openai:omni"]!.probe).toEqual({ type: "openai", instanceId: "omni" });
    expect(byId["openai:off"]!.ready).toBe(false);
    expect(byId.fal!.modelCount).toBe(2);
    expect(byId.fal!.capabilities).toEqual(["t2i", "i2i_multiref"]);
    expect(byId.elevenlabs!.probe).toEqual({ type: "target", target: "elevenlabs" });
    expect(byId.mystery!.label).toBe("mystery");
  });

  it("kapalı sağlayıcının sohbet modelleri kataloğa girmez", () => {
    expect(cat.models.some((m) => m.providerId === "openai:off")).toBe(false);
    expect(modelsFor(cat, "llm").some((m) => m.id === "openai:omni:gpt-x" || m.id.startsWith("openai:omni:"))).toBe(true);
    expect(modelsFor(cat, "t2i").map((m) => m.id)).toEqual(["fal:flux-dev", "fal:seedream", "openai:omni:flux"]);
  });

  it("medya kimliğini böler", () => {
    expect(splitMediaId("openai-i2i:omni:edit", [omni])).toMatchObject({ group: "openai:omni", label: "OmniRoute", name: "edit", instanceId: "omni" });
    expect(splitMediaId("openai:ghost:m")).toMatchObject({ label: "ghost" });
    expect(splitMediaId("gemini:veo")).toMatchObject({ label: "Google Gemini", name: "veo" });
  });
});

describe("canlı Claude listesi", () => {
  it("verilen Claude modelleri yedek listenin yerine kullanılır; yeni claude-… kimliği geçerlidir", async () => {
    const { buildModelCatalog } = await import("../src/model-catalog.ts");
    const { isClaudeModel, cleanModelSettings } = await import("../src/models.ts");
    const cat = buildModelCatalog({ acp: [], openaiProviders: [], media: [], claude: [{ id: "claude-opus-5-6", name: "claude-opus-5-6 (Opus)" }] });
    expect(cat.models.map((m) => m.id)).toEqual(["claude-opus-5-6"]);
    expect(cat.providers[0]!.modelCount).toBe(1);
    expect(buildModelCatalog({ acp: [], openaiProviders: [], media: [] }).models.length).toBeGreaterThan(1);
    expect(isClaudeModel("claude-opus-5-6")).toBe(true);
    expect(isClaudeModel("gpt-5.4")).toBe(false);
    expect(cleanModelSettings({ packager: "claude-opus-5-6", "scene-critic": "gpt-5.4" })).toEqual({ packager: "claude-opus-5-6" });
  });
});
