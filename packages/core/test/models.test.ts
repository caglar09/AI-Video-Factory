import { describe, expect, it } from "vitest";
import { resetRuntimeEnv, setRuntimeEnv } from "../src/runtime-env.ts";
import { acpAllowed, acpChoice, acpCommandLine, AGY_BACKEND, AgentModelOverrides, CODEX_BACKEND, OPENCODE_BACKEND, cleanAcpSettings, cleanModelSettings, modelFor, openaiChoice, resolveBareChatModel, tierModel, parseAcpChoice, parseOpenAiChoice } from "../src/models.ts";

describe("ajan model seçimi", () => {
  it("iş girdisindeki ajan seçimlerini yalnız rol ve model kataloğuyla kabul eder", () => {
    expect(AgentModelOverrides.parse({ "model3d-designer": "claude-haiku-5-5" })).toEqual({ "model3d-designer": "claude-haiku-5-5" });
    expect(AgentModelOverrides.parse({ "model3d-designer": "acp:agy:gemini-4-neon" })).toEqual({ "model3d-designer": "acp:agy:gemini-4-neon" });
    expect(AgentModelOverrides.safeParse({ "unknown-role": "claude-haiku-5-5" }).success).toBe(false);
    expect(AgentModelOverrides.safeParse({ "model3d-designer": "gpt-custom" }).success).toBe(false);
  });
  it("bilinmeyen ajan ve model atılır", () => {
    expect(cleanModelSettings({ "asset-gate": "claude-sonnet-5-5", "no-such-agent": "claude-opus-5-5", screenwriter: "gpt-x" })).toEqual({
      "asset-gate": "claude-sonnet-5-5",
    });
    expect(cleanModelSettings("bozuk")).toEqual({});
  });

  it("önce tam ad, sonra ön ek, yoksa ajanın varsayılanı", () => {
    const s = cleanModelSettings({ "vector-designer:prop": "claude-opus-5-5", "asset-planner": "claude-haiku-5-5" });
    expect(modelFor("vector-designer:prop", "claude-sonnet-5-5", s)).toBe("claude-opus-5-5");
    expect(modelFor("asset-planner:character", "claude-sonnet-5-5", s)).toBe("claude-haiku-5-5");
    expect(modelFor("vector-designer:background", "claude-sonnet-5-5", s)).toBe("claude-sonnet-5-5");
    expect(modelFor("asset-gate", "claude-haiku-5-5", undefined)).toBe("claude-haiku-5-5");
  });

  it("ACP seçimi: biçim, tanımlı ajan ve keşfedilmiş model", () => {
    expect(acpChoice("agy", "gemini-4-neon")).toBe("acp:agy:gemini-4-neon");
    expect(parseAcpChoice("acp:agy:gemini-3.8-flash")).toEqual({ backend: "agy", model: "gemini-3.8-flash" });
    expect(parseAcpChoice("claude-opus-5-5")).toBeUndefined();
    expect(parseAcpChoice("acp:Bad Id:m")).toBeUndefined();
    expect(parseAcpChoice("acp:agy:bad model")).toBeUndefined();
    const raw = { "youtube-analyst": "acp:agy:m1", "youtube-curator": "acp:agy:gone", packager: "acp:other:m1", screenwriter: "acp:x" };
    // Ajanlar verilmezse biçimi doğru her seçim kalır.
    expect(cleanModelSettings(raw)).toEqual({ "youtube-analyst": "acp:agy:m1", "youtube-curator": "acp:agy:gone", packager: "acp:other:m1" });
    const agy = { ...AGY_BACKEND, models: [{ id: "m1", name: "M1" }] };
    expect(cleanModelSettings(raw, [agy])).toEqual({ "youtube-analyst": "acp:agy:m1" });
  });

  it("ACP ayarları: geçersiz, yinelenen ve fazlası atılır; kabuk karakteri reddedilir", () => {
    expect(cleanAcpSettings(undefined)).toEqual({ backends: [] });
    expect(cleanAcpSettings({ backends: "x" })).toEqual({ backends: [] });
    const ok = { id: "agy", label: "A", command: "C:\\tools\\agy.exe", args: ["acp", "--sandbox"] };
    const allowed = [acpCommandLine(ok), "a|b"];
    const out = cleanAcpSettings({ backends: [ok, { ...ok, label: "dup" }, { ...ok, id: "evil", args: ["acp & calc"] }, { ...ok, id: "x2", command: "a|b" }, null] }, allowed);
    expect(out.backends).toEqual([{ ...ok, models: [], custom: [], efforts: [], images: false }]);
    expect(cleanAcpSettings({ backends: Array.from({ length: 12 }, (_, i) => ({ ...ok, id: `b${i}` })) }, allowed).backends).toHaveLength(10);
  });

  it("çalıştırma izni: hazır tanım birebir, yoksa sunucunun izin listesi; izin atlatan bayrak asla", () => {
    expect(acpAllowed(AGY_BACKEND)).toBe(true);
    expect(acpAllowed(CODEX_BACKEND)).toBe(true);
    expect(acpAllowed(OPENCODE_BACKEND)).toBe(true);
    expect(acpAllowed({ command: "opencode", args: ["acp", "--port", "1"] })).toBe(false);
    expect(parseAcpChoice("acp:opencode:openrouter/x-ai/grok:free")).toEqual({ backend: "opencode", model: "openrouter/x-ai/grok:free" });
    expect(acpAllowed({ command: "npx", args: ["-y", "@zed-industries/codex-acp@9.9.9"] })).toBe(false);
    expect(acpAllowed({ command: "agy", args: ["acp", "--sandbox"] })).toBe(false);
    expect(acpAllowed({ command: "agy", args: ["chat"] })).toBe(false);
    expect(acpAllowed({ command: "evil.exe", args: [] })).toBe(false);
    expect(acpAllowed({ command: "claude-code-acp", args: [] }, ["claude-code-acp"])).toBe(true);
    // Yalnız komut adı yetmez: argümanlar da birebir.
    expect(acpAllowed({ command: "npx", args: ["-y", "evil-pkg"] }, ["npx"])).toBe(false);
    expect(acpAllowed({ command: "npx", args: ["-y", "@zed-industries/claude-code-acp"] }, ["npx  -y @zed-industries/claude-code-acp "])).toBe(true);
    for (const flag of ["--dangerously-skip-permissions", "--yolo", "--auto-approve", "--allow-all-tools", "--no-sandbox", "--trust"])
      expect(acpAllowed({ command: "claude-code-acp", args: [flag] }, ["claude-code-acp"]), flag).toBe(false);
    expect(cleanAcpSettings({ backends: [AGY_BACKEND, { ...AGY_BACKEND, id: "x", command: "rm" }] }).backends.map((b) => b.id)).toEqual(["agy"]);
  });

  it("OpenAI seçimi: biçim, etkin ve chat yetenekli örnek filtresi", () => {
    expect(openaiChoice("local", "qwen2.5:7b")).toBe("openai:local:qwen2.5:7b");
    expect(parseOpenAiChoice("openai:local:qwen2.5:7b")).toEqual({ instanceId: "local", model: "qwen2.5:7b" });
    expect(parseOpenAiChoice("openai:ollama:qwen:7b")).toEqual({ instanceId: "ollama", model: "qwen:7b" });
    expect(parseOpenAiChoice("openai:ollama:llama3.1:8b")).toEqual({ instanceId: "ollama", model: "llama3.1:8b" });
    expect(parseOpenAiChoice("openai:Bad_Id:m")).toBeUndefined();
    expect(parseOpenAiChoice("openai:onlyonecolon")).toBeUndefined();
    expect(AgentModelOverrides.parse({ "model3d-designer": "openai:local:qwen2.5:7b" })).toEqual({
      "model3d-designer": "openai:local:qwen2.5:7b",
    });

    const raw = {
      director: "openai:local:qwen2.5:7b",
      screenwriter: "openai:local:missing-model",
      packager: "openai:disabled:m1",
      pronouncer: "openai:nochat:m1",
    };
    expect(cleanModelSettings(raw)).toEqual(raw);
    const providers = [
      {
        id: "local",
        label: "Local",
        baseUrl: "http://localhost:11434",
        enabled: true,
        capabilities: { chat: true },
        models: { chat: ["qwen2.5:7b"] },
        billing: { kind: "free" as const },
        qualityPrior: 0.8,
      },
      {
        id: "disabled",
        label: "Disabled",
        baseUrl: "http://localhost:1234",
        enabled: false,
        capabilities: { chat: true },
        models: { chat: ["m1"] },
        billing: { kind: "free" as const },
        qualityPrior: 0.8,
      },
      {
        id: "nochat",
        label: "NoChat",
        baseUrl: "http://localhost:20128",
        enabled: true,
        capabilities: { t2i: true },
        models: { t2i: "flux" },
        billing: { kind: "free" as const },
        qualityPrior: 0.8,
      },
    ];
    expect(cleanModelSettings(raw, undefined, providers)).toEqual({
      director: "openai:local:qwen2.5:7b",
    });
  });
});

describe("sınıf modeli ve yalın model adı", () => {
  const inst = (id: string, chat: string[], enabled = true) => ({ id, label: id, baseUrl: "http://x", enabled, capabilities: { chat: true }, models: { chat }, billing: { kind: "free" }, qualityPrior: 0.8 }) as never;
  it("tierModel env değişkenini okur, yoksa varsayılanı verir", () => {
    resetRuntimeEnv();
    expect(tierModel("fast")).toBe("claude-sonnet-5-5");
    setRuntimeEnv({ YS_MODEL_FAST: "cx/gpt-6.1-terra" });
    expect(tierModel("fast")).toBe("cx/gpt-6.1-terra");
    resetRuntimeEnv();
  });
  it("yalın adı yalnız tek bir etkin örnek sunuyorsa openai seçimine çevirir", () => {
    const list = [inst("omni", ["cx/a"]), inst("off", ["cx/b"], false), inst("o2", ["cx/c"]), inst("o3", ["cx/c"])];
    expect(resolveBareChatModel("cx/a", list)).toBe("openai:omni:cx/a");
    expect(resolveBareChatModel("cx/b", list)).toBe("cx/b");
    expect(resolveBareChatModel("cx/c", list)).toBe("cx/c");
    expect(resolveBareChatModel("cx/a")).toBe("cx/a");
    expect(resolveBareChatModel("claude-opus-5-5", list)).toBe("claude-opus-5-5");
    expect(resolveBareChatModel("claude-next", [inst("n", ["claude-next"])])).toBe("claude-next");
    expect(resolveBareChatModel("openai:omni:cx/a", list)).toBe("openai:omni:cx/a");
    expect(resolveBareChatModel("acp:agy:m", list)).toBe("acp:agy:m");
  });
});
