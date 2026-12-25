import { describe, expect, it } from "vitest";
import {
  AGENT_ROLES,
  cleanRouting,
  EMPTY_ROUTING,
  llmBilling,
  fallbackChain,
  llmFallbacks,
  routingView,
  MODEL_TASKS,
  mediaOrder,
  resolveRole,
  routedModels,
  taskById,
  taskOfCapability,
  taskOfRole,
  TASK_GROUPS,
  TOOL_IDS,
  type AgentRole,
  type ModelTask,
  type OpenAiProviderConfig,
  type RoutingSettings,
} from "../src/index.ts";

const openai = (id: string, kind: "free" | "paid", models = ["m1"]): OpenAiProviderConfig => ({
  id,
  label: id,
  baseUrl: "http://localhost:1",
  enabled: true,
  capabilities: { chat: true },
  models: { chat: models },
  billing: kind === "free" ? { kind: "free" } : { kind: "paid" },
  qualityPrior: 0.8,
});

describe("görev tablosu", () => {
  it("her ajan rolü tam bir göreve bağlıdır", () => {
    for (const role of Object.keys(AGENT_ROLES) as AgentRole[]) {
      const owners = MODEL_TASKS.filter((t) => t.kind === "llm" && (t.roles as readonly string[]).includes(role));
      expect(owners, role).toHaveLength(1);
      expect(taskOfRole(role).id).toBe(owners[0]!.id);
    }
  });

  it("görev kimlikleri tektir ve görevler yalnız tanımlı araçları gösterir", () => {
    expect(new Set(MODEL_TASKS.map((t) => t.id)).size).toBe(MODEL_TASKS.length);
    for (const task of MODEL_TASKS) for (const tool of task.tools) expect(TOOL_IDS, task.id).toContain(tool);
    expect(taskById("yok")).toBeUndefined();
  });

  it("her görev tam bir ekran grubundadır; tasarımda görünenler öndedir (§6.16)", () => {
    const of = (group: string, front: boolean) => (MODEL_TASKS as readonly ModelTask[]).filter((t) => t.group === group && Boolean(t.front) === front).map((t) => t.id);
    expect(TASK_GROUPS).toEqual(["text", "check", "media"]);
    expect(TASK_GROUPS.flatMap((g) => [...of(g, true), ...of(g, false)])).toHaveLength(MODEL_TASKS.length);
    expect(of("text", true)).toEqual(["story", "script", "cast"]);
    expect(of("text", false)).toEqual(["style", "pronounce", "drawing", "shot-plan", "package", "footage-edit", "youtube-analysis", "motion-film", "model3d"]);
    expect(of("check", true)).toEqual(["asset-check", "frame-review"]);
    expect(of("check", false)).toEqual([]);
    expect(of("media", true)).toEqual(["image", "image-ref", "speech"]);
    expect(of("media", false)).toEqual(["transcribe", "clip"]);
  });

  it("üretim yeteneği medya görevine çözülür", () => {
    expect(taskOfCapability("t2i")?.id).toBe("image");
    expect(taskOfCapability("tts")?.id).toBe("speech");
    expect(taskOfCapability("music")).toBeUndefined();
  });
});

describe("cleanRouting", () => {
  it("bilinmeyen görev, geçersiz ve yinelenen modeli atar", () => {
    const clean = cleanRouting({
      tasks: {
        script: { models: ["claude-opus-5-5", "claude-opus-5-5", "bilinmeyen"], allowPaidFallback: true },
        nope: { models: ["claude-opus-5-5"] },
        story: { models: [] },
        package: "bozuk",
      },
    });
    expect(clean).toEqual({ tasks: { script: { models: ["claude-opus-5-5"], allowPaidFallback: true } } });
    expect(cleanRouting(null)).toEqual(EMPTY_ROUTING);
    expect(cleanRouting({ tasks: 3 })).toEqual(EMPTY_ROUTING);
  });

  it("ACP ve OpenAI uyumlu seçimleri verilen listelere göre doğrular", () => {
    const known = { acp: [{ id: "agy", models: [{ id: "g1" }] }], openaiProviders: [openai("omni", "free", ["gpt-5"])] };
    const raw = { tasks: { script: { models: ["acp:agy:g1", "acp:agy:yok", "openai:omni:gpt-5", "openai:omni:yok", "openai:diger:gpt-5"] } } };
    expect(cleanRouting(raw, known).tasks.script?.models).toEqual(["acp:agy:g1", "openai:omni:gpt-5"]);
    // Liste verilmezse biçim geçerli olan kalır.
    expect(cleanRouting(raw).tasks.script?.models).toHaveLength(5);
  });

  it("bağlantısız ana model ücretli veya fiyatı bilinmeyen yedeği yükseltmez", () => {
    const providers = [openai("paid", "paid"), { ...openai("unknown", "free"), billing: { kind: "unknown" as const } }, openai("free", "free")];
    const route = { models: ["acp:gone:x", "openai:paid:m1", "openai:unknown:m1", "openai:free:m1"], allowPaidFallback: false };
    const known = { acp: [], openaiProviders: providers };
    expect(cleanRouting({ tasks: { script: route } }, known).tasks.script?.models).toEqual(["openai:free:m1"]);
    expect(cleanRouting({ tasks: { script: { ...route, allowPaidFallback: true } } }, known).tasks.script?.models).toEqual(route.models.slice(1));
    expect(cleanRouting({ tasks: { script: { ...route, models: ["openai:paid:m1", "openai:unknown:m1"] } } }, known).tasks.script?.models).toEqual(["openai:paid:m1"]);
    expect(llmFallbacks({ tasks: { script: { ...route, models: ["claude-opus-5-5", "openai:unknown:m1", "openai:free:m1"] } } }, providers).screenwriter).toEqual(["openai:free:m1"]);
    expect(cleanRouting({ tasks: { script: route } }).tasks.script?.models).toEqual(route.models);
  });

  it("medya sırasında o an bağlı olmayan servis de kalır", () => {
    expect(cleanRouting({ tasks: { image: { models: ["a", "kapali:b"] } } }).tasks.image?.models).toEqual(["a", "kapali:b"]);
  });
});

describe("LLM yönlendirme", () => {
  const routing: RoutingSettings = {
    tasks: {
      script: { models: ["claude-opus-5-5", "openai:paid:m1", "acp:agy:g1", "openai:free:m1"], allowPaidFallback: false },
    },
  };
  const providers = [openai("paid", "paid"), openai("free", "free")];

  it("ücret türünü bulur", () => {
    expect(llmBilling("claude-opus-5-5")).toBe("subscription");
    expect(llmBilling("acp:agy:g1")).toBe("subscription");
    expect(llmBilling("openai:free:m1", providers)).toBe("free");
    expect(llmBilling("openai:paid:m1", providers)).toBe("paid");
    expect(llmBilling("openai:yok:m1", providers)).toBe("paid");
    expect(llmBilling("openai:paid:m1")).toBe("paid");
  });

  it("birincil model göreve bağlı rollere dağılır, ajan özel seçimi ezer", () => {
    const models = routedModels(routing, { screenwriter: "claude-haiku-5-5" });
    expect(models.screenwriter).toBe("claude-haiku-5-5");
    expect(models["script-doctor"]).toBe("claude-opus-5-5");
    expect(models.packager).toBeUndefined();
    expect(routedModels(EMPTY_ROUTING, {})).toEqual({});
  });

  it("yedek zincirinde ücretli yedek varsayılan olarak çıkar", () => {
    // Ajana ayrı model seçmek yedekleri kaldırmaz: zincir görevindir.
    const chains = llmFallbacks(routing, providers);
    expect(chains["script-doctor"]).toEqual(["acp:agy:g1", "openai:free:m1"]);
    expect(chains.screenwriter).toEqual(["acp:agy:g1", "openai:free:m1"]);
    const allowed = llmFallbacks({ tasks: { script: { ...routing.tasks.script!, allowPaidFallback: true } } }, providers);
    expect(allowed.screenwriter).toEqual(["openai:paid:m1", "acp:agy:g1", "openai:free:m1"]);
    expect(llmFallbacks({ tasks: { script: { models: ["claude-opus-5-5"], allowPaidFallback: false } } }, providers)).toEqual({});
    // Medya görevi LLM zincirine karışmaz.
    expect(llmFallbacks({ tasks: { image: { models: ["a", "b"], allowPaidFallback: true } } })).toEqual({});
  });

  it("etkin birincil model yedeklerden çıkar; ekran özeti de aynı listeyi verir", () => {
    const chain: RoutingSettings = { tasks: { script: { models: ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"], allowPaidFallback: false } } };
    const roleModels = { screenwriter: "claude-sonnet-5-5" } as const;
    expect(resolveRole("screenwriter", { routing: chain, roleModels })).toMatchObject({ model: "claude-sonnet-5-5", fallbacks: ["claude-haiku-5-5"] });
    expect(resolveRole("screenwriter", { routing: chain, roleModels: {}, jobModels: { screenwriter: "claude-haiku-5-5" } }).fallbacks).toEqual(["claude-sonnet-5-5"]);
    // Çıplak model adı ile `openai:` biçimi aynı modeldir.
    expect(fallbackChain("openai:free:m1", ["m1", "claude-haiku-5-5", "claude-haiku-5-5"], providers.filter((p) => p.id === "free"))).toEqual(["claude-haiku-5-5"]);

    const roles = Object.fromEntries((taskById("script") as { roles: readonly string[] }).roles.map((r) => [r, "claude-sonnet-5-5"]));
    const view = routingView({ routing: chain, roleModels: roles, providers: [] });
    expect(view.find((t) => t.id === "script")).toMatchObject({ model: "claude-sonnet-5-5", fallbacks: ["claude-haiku-5-5"] });
    // Etkin model (bağlantısı kopan seçimin yerine geçen) de listeden çıkar.
    const effective = Object.fromEntries(Object.keys(roles).map((r) => [r, "claude-haiku-5-5"]));
    const replaced = routingView({ routing: chain, roleModels: roles, effectiveModels: effective, providers: [] });
    expect(replaced.find((t) => t.id === "script")).toMatchObject({ model: "claude-haiku-5-5", fallbacks: ["claude-sonnet-5-5"] });
  });

  it("çözümleme önceliği: bu iş > ajan > görev > varsayılan", () => {
    const base = { routing, roleModels: { "script-doctor": "claude-haiku-5-5" } as const, openaiProviders: providers };
    expect(resolveRole("screenwriter", { ...base, jobModels: { screenwriter: "claude-fable-5-2" } })).toMatchObject({ source: "job", model: "claude-fable-5-2" });
    expect(resolveRole("script-doctor", base)).toMatchObject({ source: "role", model: "claude-haiku-5-5" });
    expect(resolveRole("screenwriter", base)).toMatchObject({ source: "task", model: "claude-opus-5-5", fallbacks: ["acp:agy:g1", "openai:free:m1"] });
    expect(resolveRole("packager", base)).toMatchObject({ source: "default", model: "claude-sonnet-5-5", fallbacks: [] });
    expect(resolveRole("packager", { routing: EMPTY_ROUTING, roleModels: {} }).source).toBe("default");
    const noChain = resolveRole("story-architect", { routing: { tasks: { story: { models: ["claude-opus-5-5"], allowPaidFallback: false } } }, roleModels: {} });
    expect(noChain).toMatchObject({ source: "task", fallbacks: [] });
  });
});

describe("medya yönlendirme", () => {
  const billingOf = (id: string) => (id.startsWith("paid") ? "paid" : "free");
  const routing: RoutingSettings = { tasks: { image: { models: ["paid:a", "paid:b", "free:c"], allowPaidFallback: false } } };

  it("birincil ücretli olsa da kalır, ücretli yedekler süzülür", () => {
    expect(mediaOrder(routing, "t2i", billingOf)).toEqual(["paid:a", "free:c"]);
    expect(mediaOrder({ tasks: { image: { ...routing.tasks.image!, allowPaidFallback: true } } }, "t2i", billingOf)).toEqual(["paid:a", "paid:b", "free:c"]);
  });

  it("sırasız (Otomatik) görevde 'ücretli yedeklere geç' seçimi saklanır; sıra yazılınca ya da kapalıyken saklanmaz", () => {
    const clean = (image: object) => cleanRouting({ tasks: { image } }).tasks.image;
    expect(clean({ models: [], allowPaidFallback: false, autoPaidFallback: true })).toEqual({ models: [], allowPaidFallback: false, autoPaidFallback: true });
    expect(clean({ models: [], allowPaidFallback: false, autoPaidFallback: false })).toBeUndefined();
    expect(clean({ models: [], allowPaidFallback: false })).toBeUndefined();
    expect(clean({ models: ["fal:a"], allowPaidFallback: false, autoPaidFallback: true })).toEqual({ models: ["fal:a"], allowPaidFallback: false });
  });

  it("yönlendirme yoksa otomatik seçim (undefined)", () => {
    expect(mediaOrder(EMPTY_ROUTING, "t2i", billingOf)).toBeUndefined();
    expect(mediaOrder(routing, "music", billingOf)).toBeUndefined();
  });
});

describe("routingView", () => {
  const providers = [
    { id: "a", capabilities: ["t2i" as const], billing: "free" as const, local: true },
    { id: "b", capabilities: ["t2i" as const], billing: "paid" as const, local: false },
  ];
  it("reports defaults, task routes, mixed roles and media order", async () => {
    const empty = routingView({ routing: { tasks: {} }, roleModels: {}, providers });
    expect(empty.find((t) => t.id === "story")!.source).toBe("default");
    expect(empty.find((t) => t.id === "image")).toMatchObject({ model: null, source: "auto" });
    const routed = routingView({
      routing: { tasks: { story: { models: ["claude-sonnet-5-5", "claude-haiku-5-5"], allowPaidFallback: false }, image: { models: ["a", "b", "ghost"], allowPaidFallback: true } } },
      roleModels: { "scene-critic": "claude-haiku-5-5" },
      providers,
    });
    expect(routed.find((t) => t.id === "story")).toMatchObject({ model: "claude-sonnet-5-5", source: "task", fallbacks: ["claude-haiku-5-5"] });
    expect(routed.find((t) => t.id === "image")).toMatchObject({ model: "a", source: "task", fallbacks: ["b"], billing: "free" });
    const unknown = routingView({ routing: { tasks: { image: { models: ["a", "ghost"], allowPaidFallback: false } } }, roleModels: {}, providers });
    expect(unknown.find((t) => t.id === "image")).toMatchObject({ model: "a", fallbacks: [] });
    const effective = routingView({ routing: { tasks: {} }, roleModels: {}, effectiveModels: { "story-architect": "missing:story" as never }, providers });
    expect(effective.find((t) => t.id === "story")).toMatchObject({ model: "missing:story", billing: null });
    const picked = routingView({ routing: { tasks: {} }, roleModels: {}, effectiveModels: { "story-architect": "missing:story" as never }, jobModels: { "story-architect": "claude-haiku-5-5" }, providers });
    expect(picked.find((t) => t.id === "story")?.model).toBe("claude-haiku-5-5");
    const mixed = routingView({ routing: { tasks: {} }, roleModels: { "scene-critic": "claude-opus-5-5" }, providers });
    expect(mixed.find((t) => t.id === "frame-review")).toMatchObject({ mixed: true, model: null });
  });
});
