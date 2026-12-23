import { z } from "zod";
import { AGENT_ROLES, DEFAULT_TIER_MODEL, isClaudeModel, parseAcpChoice, parseOpenAiChoice, type AgentRole, type ModelSettings } from "./models.ts";
import { openaiUsable, type OpenAiProviderConfig } from "./openai-providers.ts";
import type { Capability } from "./schemas.ts";

/**
 * Görev tablosu: model seçimini iç ajan adlarıyla değil "bu adımda ne oluyor" diye anlatır (docs: ARAC-AKIS-HARITASI).
 * Her ajan rolü tam bir göreve bağlıdır (test denetler); medya görevleri üretim yeteneğine bağlanır.
 * Görünen adlar ve açıklamalar Stüdyo sözlüğünde (`task.<id>.name|what`, `cap.<yetenek>.name|what`).
 */
export const TOOL_IDS = ["video", "photo", "character", "game-asset", "model3d", "footage", "youtube", "motion"] as const;
export type ToolId = (typeof TOOL_IDS)[number];

/** Görev modelleri ekranındaki üç bölüm (§6.16). */
export const TASK_GROUPS = ["text", "check", "media"] as const;
export type TaskGroup = (typeof TASK_GROUPS)[number];

/** `front`: bölümde doğrudan görünen görev; ötekiler "Diğer işler" altında. */
export type ModelTask = { id: string; group: TaskGroup; front?: boolean; tools: readonly ToolId[] } & (
  | { kind: "llm"; roles: readonly AgentRole[]; vision?: boolean }
  | { kind: "media"; capabilities: readonly Capability[] }
);

export const MODEL_TASKS = [
  { id: "style", group: "text", kind: "llm", roles: ["style-picker", "style-analyst", "art-director"], tools: ["video", "photo"] },
  { id: "story", group: "text", front: true, kind: "llm", roles: ["story-architect"], tools: ["video"] },
  { id: "script", group: "text", front: true, kind: "llm", roles: ["screenwriter", "script-doctor"], tools: ["video"] },
  { id: "cast", group: "text", front: true, kind: "llm", roles: ["casting-director", "likeness-analyst"], tools: ["video"], vision: true },
  { id: "pronounce", group: "text", kind: "llm", roles: ["pronouncer"], tools: ["video"] },
  {
    id: "drawing",
    group: "text",
    kind: "llm",
    roles: ["vector-designer:character", "vector-designer:background", "vector-designer:prop", "vector-designer:redraw", "asset-planner", "figure-designer", "prop-physics", "set-dresser"],
    tools: ["video"],
    vision: true,
  },
  { id: "asset-check", group: "check", front: true, kind: "llm", roles: ["asset-guess", "asset-gate"], tools: ["video", "character"], vision: true },
  { id: "shot-plan", group: "text", kind: "llm", roles: ["director", "vector-director"], tools: ["video"], vision: true },
  { id: "frame-review", group: "check", front: true, kind: "llm", roles: ["scene-critic", "frame-inspector", "identity-checker", "film-critic", "footage-inspector", "lesson-curator"], tools: ["video", "footage", "motion"], vision: true },
  { id: "package", group: "text", kind: "llm", roles: ["packager"], tools: ["video"] },
  { id: "footage-edit", group: "text", kind: "llm", roles: ["footage-editor"], tools: ["footage"], vision: true },
  { id: "youtube-analysis", group: "text", kind: "llm", roles: ["youtube-analyst", "youtube-curator"], tools: ["youtube"], vision: true },
  { id: "motion-film", group: "text", kind: "llm", roles: ["motion-director"], tools: ["motion"] },
  { id: "model3d", group: "text", kind: "llm", roles: ["model3d-designer"], tools: ["model3d"] },
  { id: "image", group: "media", front: true, kind: "media", capabilities: ["t2i"], tools: ["video", "photo", "character", "game-asset"] },
  { id: "image-ref", group: "media", front: true, kind: "media", capabilities: ["i2i_multiref"], tools: ["video", "photo", "character", "game-asset"] },
  { id: "speech", group: "media", front: true, kind: "media", capabilities: ["tts_timestamps", "tts"], tools: ["video", "footage", "motion"] },
  { id: "transcribe", group: "media", kind: "media", capabilities: ["stt"], tools: ["footage", "youtube"] },
  { id: "clip", group: "media", kind: "media", capabilities: ["i2v"], tools: ["video"] },
] as const satisfies readonly ModelTask[];

export type ModelTaskId = (typeof MODEL_TASKS)[number]["id"];
export const MODEL_TASK_IDS = MODEL_TASKS.map((t) => t.id) as ModelTaskId[];

export const taskById = (id: string): ModelTask | undefined => (MODEL_TASKS as readonly ModelTask[]).find((t) => t.id === id);

/** Ajan rolünün görevi (her rol tam bir göreve bağlıdır). */
export function taskOfRole(role: AgentRole): ModelTask {
  return (MODEL_TASKS as readonly ModelTask[]).find((t) => t.kind === "llm" && t.roles.includes(role))!;
}

/** Üretim yeteneğinin medya görevi (kullanılmayan yetenekler için undefined). */
export const taskOfCapability = (capability: Capability): ModelTask | undefined =>
  (MODEL_TASKS as readonly ModelTask[]).find((t) => t.kind === "media" && t.capabilities.includes(capability));

/** Terim sözlüğü: Stüdyo'da `cap.<id>.name|what` anahtarlarıyla sade dille açıklanır. */
export const CAPABILITY_TERMS = ["llm", "vision", "t2i", "i2i_multiref", "i2v", "tts", "tts_timestamps", "stt"] as const;

/** Bir adımın modeli: göreve bağlı (`task`) ya da yerel kod (`task` yok, model gerekmez). */
export interface FlowStep {
  key: string;
  task?: ModelTaskId;
  /** Yalnız bazı ayarlarda çalışan adım. */
  optional?: boolean;
}

/** Araç akışları (sade adlar `flow.<araç>.<adım>.name|what`). */
export const TOOL_FLOWS: Record<ToolId, readonly FlowStep[]> = {
  video: [
    { key: "style", task: "style" },
    { key: "story", task: "story" },
    { key: "script", task: "script" },
    { key: "cast", task: "cast" },
    { key: "concept", task: "drawing" },
    { key: "check", task: "asset-check" },
    { key: "voice", task: "speech" },
    { key: "shots", task: "shot-plan" },
    { key: "keyframes", task: "image", optional: true },
    { key: "clips", task: "clip", optional: true },
    { key: "identity", task: "frame-review", optional: true },
    { key: "review", task: "frame-review" },
    { key: "package", task: "package" },
    { key: "render" },
  ],
  photo: [{ key: "prompt", task: "style", optional: true }, { key: "image", task: "image" }, { key: "reference", task: "image-ref", optional: true }],
  character: [{ key: "image", task: "image" }, { key: "reference", task: "image-ref", optional: true }, { key: "check", task: "asset-check" }],
  "game-asset": [{ key: "image", task: "image" }, { key: "reference", task: "image-ref", optional: true }, { key: "transparency" }, { key: "atlas" }],
  model3d: [{ key: "design", task: "model3d" }, { key: "glb" }],
  footage: [{ key: "transcribe", task: "transcribe", optional: true }, { key: "edit", task: "footage-edit" }, { key: "cut" }, { key: "check", task: "frame-review" }, { key: "voice", task: "speech", optional: true }],
  youtube: [{ key: "download" }, { key: "transcribe", task: "transcribe", optional: true }, { key: "analyze", task: "youtube-analysis" }],
  motion: [{ key: "direct", task: "motion-film" }, { key: "check", task: "frame-review" }, { key: "voice", task: "speech", optional: true }, { key: "render" }],
};

// ---------- Yönlendirme ayarları ----------

export const TaskRoute = z.object({
  /** Sıralı model listesi: ilki birincil, gerisi yedek. LLM'de `claude-*`, `acp:*`, `openai:*`; medyada sağlayıcı kimliği. */
  models: z.array(z.string().min(1).max(200)).max(5),
  /** Yedek modeller ücretliyse de denensin mi (varsayılan kapalı; birincil her zaman kullanılır). */
  allowPaidFallback: z.boolean().default(false),
  /** Sıra yazılmamış (otomatik) medya görevinde ücretli ve fiyatı bilinmeyen yedekler de denensin mi; yoksa kapalı. */
  autoPaidFallback: z.boolean().optional(),
});
export type TaskRoute = z.infer<typeof TaskRoute>;
export type RoutingSettings = { tasks: Partial<Record<ModelTaskId, TaskRoute>> };

export const EMPTY_ROUTING: RoutingSettings = { tasks: {} };

export interface RoutingKnown {
  /** Verilirse LLM seçimleri bu listelerde olmalı. */
  acp?: readonly { id: string; models: readonly { id: string }[] }[];
  openaiProviders?: readonly OpenAiProviderConfig[];
}

function llmModelKnown(model: string, known: RoutingKnown): boolean {
  if (isClaudeModel(model)) return true;
  const acp = parseAcpChoice(model);
  if (acp) return !known.acp || known.acp.some((b) => b.id === acp.backend && b.models.some((m) => m.id === acp.model));
  const openai = parseOpenAiChoice(model);
  if (openai) {
    return !known.openaiProviders || known.openaiProviders.some((p) => p.id === openai.instanceId && openaiUsable(p) && Boolean(p.capabilities.chat) && Boolean(p.models.chat?.includes(openai.model)));
  }
  return false;
}

/** Bilinmeyen görev, geçersiz ya da yinelenen model sessizce atılır (eski/bozuk dosya çalışmayı bozmaz). */
export function cleanRouting(raw: unknown, known: RoutingKnown = {}): RoutingSettings {
  const tasks = raw && typeof raw === "object" ? (raw as { tasks?: unknown }).tasks : undefined;
  const out: RoutingSettings = { tasks: {} };
  if (!tasks || typeof tasks !== "object") return out;
  for (const [id, value] of Object.entries(tasks as Record<string, unknown>)) {
    const task = taskById(id);
    const parsed = TaskRoute.safeParse(value);
    if (!task || !parsed.success) continue;
    const models: string[] = [];
    for (const [index, model] of parsed.data.models.entries()) {
      const available = task.kind !== "llm" || llmModelKnown(model, known);
      const runtime = known.acp !== undefined || known.openaiProviders !== undefined;
      const ok = available && (task.kind !== "llm" || !runtime || index === 0 || parsed.data.allowPaidFallback || llmFallbackAllowed(model, known.openaiProviders));
      if (ok && !models.includes(model)) models.push(model);
    }
    const auto = task.kind === "media" && !parsed.data.models.length && parsed.data.autoPaidFallback === true;
    if (models.length || auto) {
      out.tasks[id as ModelTaskId] = { models, allowPaidFallback: parsed.data.allowPaidFallback, ...(auto ? { autoPaidFallback: true } : {}) };
    }
  }
  return out;
}

/** Listedeki bütün modelleri kaybolmuş bir yazı görevinin modeli; ajan çağrısı bununla açık hata verir. */
export const MISSING_MODEL_PREFIX = "missing:";

/** Sırası yazılmış ama hiçbir modeli kalmamış yazı görevleri: varsayılan modele düşülmez. */
export function missingLlmTasks(raw: unknown, clean: RoutingSettings): ModelTaskId[] {
  const tasks = raw && typeof raw === "object" ? (raw as { tasks?: unknown }).tasks : undefined;
  if (!tasks || typeof tasks !== "object") return [];
  return Object.entries(tasks as Record<string, unknown>).flatMap(([id, value]) => {
    const parsed = TaskRoute.safeParse(value);
    const task = taskById(id);
    return task?.kind === "llm" && parsed.success && parsed.data.models.length && !clean.tasks[id as ModelTaskId] ? [id as ModelTaskId] : [];
  });
}

/** `unknown`: servis fiyat bildirmiyor; yedeklerde ücretli gibi süzülür. */
export type Billing = "free" | "subscription" | "paid" | "unknown";

/** Ücretli yedek izni yokken yalnız ücretsiz ve abonelikli servis yedek olur (yazı ve medya aynı kural). */
export const freeToFallback = (billing: Billing): boolean => billing === "free" || billing === "subscription";

/** LLM seçiminin ücret türü: Claude ve ACP abonelik sayılır; OpenAI uyumlu örnek kendi faturalamasına göre. */
export function llmBilling(model: string, openaiProviders: readonly OpenAiProviderConfig[] = []): Billing {
  const openai = parseOpenAiChoice(model);
  if (!openai) return "subscription";
  const provider = openaiProviders.find((p) => p.id === openai.instanceId);
  return provider?.billing.kind ?? "paid";
}

/** Ücretli veya fiyatı bilinmeyen yazı modelleri yalnız izinle yedek olur. */
export function llmFallbackAllowed(model: string, providers: readonly OpenAiProviderConfig[] = []): boolean {
  return freeToFallback(llmBilling(model, providers));
}

/** Görevlerin birincil modeli ajan rollerine dağıtılır; ajan başına açık seçim (models.json) görevi ezer. */
export function routedModels(routing: RoutingSettings, roleModels: ModelSettings): ModelSettings {
  const out: ModelSettings = {};
  for (const task of MODEL_TASKS) {
    const primary = task.kind === "llm" ? routing.tasks[task.id]?.models[0] : undefined;
    if (!primary || task.kind !== "llm") continue;
    for (const role of task.roles) out[role] = primary as ModelSettings[AgentRole];
  }
  return { ...out, ...roleModels };
}

/**
 * Ajan rolünün yedek zinciri (birincilden sonra). Ücretli ve fiyatı bilinmeyen yedekler `allowPaidFallback` kapalıyken çıkar.
 * Ajan başına açık seçim yalnız asıl modeli değiştirir; görevin yedekleri aynen denenir.
 */
export function llmFallbacks(
  routing: RoutingSettings,
  openaiProviders: readonly OpenAiProviderConfig[] = [],
): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const task of MODEL_TASKS) {
    if (task.kind !== "llm") continue;
    const route = routing.tasks[task.id];
    if (!route) continue;
    const chain = route.models.slice(1).filter((m) => route.allowPaidFallback || llmFallbackAllowed(m, openaiProviders));
    if (!chain.length) continue;
    for (const role of task.roles) out[role] = chain;
  }
  return out;
}

export interface MediaRouteOrder {
  /** Sağlayıcı kimlikleri; ilki birincil, gerisi yedek. */
  order: string[];
}

/** Yeteneğin ait olduğu görevin kayıtlı yönlendirmesi. */
export function routeOfCapability(routing: RoutingSettings, capability: Capability): TaskRoute | undefined {
  const task = taskOfCapability(capability);
  return task ? routing.tasks[task.id as ModelTaskId] : undefined;
}

/** Medya görevinin sağlayıcı sırası (ücretli ve fiyatı bilinmeyen yedekler süzülmüş); yönlendirme yoksa undefined: otomatik seçim. */
export function mediaOrder(
  routing: RoutingSettings,
  capability: Capability,
  billingOf: (providerId: string) => Billing,
): string[] | undefined {
  const route = routeOfCapability(routing, capability);
  if (!route?.models.length) return undefined;
  return route.models.filter((id, i) => i === 0 || route.allowPaidFallback || freeToFallback(billingOf(id)));
}

// ---------- Çözümleme (arayüz ve üretim aynı fonksiyonu kullanır) ----------

export type ModelSource = "job" | "role" | "task" | "default";

export interface ResolvedRole {
  role: AgentRole;
  model: string;
  source: ModelSource;
  fallbacks: string[];
}

/** Ajan rolünün kullanılacak modeli: bu iş → ajan özel → görev → varsayılan seviye. */
export function resolveRole(
  role: AgentRole,
  input: { jobModels?: ModelSettings; roleModels: ModelSettings; routing: RoutingSettings; openaiProviders?: readonly OpenAiProviderConfig[] },
): ResolvedRole {
  const fallbacks = llmFallbacks(input.routing, input.openaiProviders)[role] ?? [];
  const job = Object.hasOwn(input.jobModels ?? {}, role) ? input.jobModels![role] : undefined;
  if (job) return { role, model: job, source: "job", fallbacks };
  if (Object.hasOwn(input.roleModels, role)) return { role, model: input.roleModels[role]!, source: "role", fallbacks };
  const routed = routedModels(input.routing, {});
  if (Object.hasOwn(routed, role)) return { role, model: routed[role]!, source: "task", fallbacks };
  return { role, model: DEFAULT_TIER_MODEL[AGENT_ROLES[role]], source: "default", fallbacks };
}

// ---------- Arayüz özeti (Stüdyo "Görev yönlendirme" ve araç adım şeridi) ----------

export interface RoutingProviderInfo {
  id: string;
  capabilities: readonly Capability[];
  billing: Billing;
  local: boolean;
}

export interface TaskView {
  id: ModelTaskId;
  kind: "llm" | "media";
  /** Görevin etkin birincil modeli; medyada yönlendirme yoksa null (otomatik seçim). */
  model: string | null;
  source: ModelSource | "auto";
  /** Görevin ajanları farklı modeller kullanıyor (ajan özel seçim): tek bir model gösterilemez. */
  mixed: boolean;
  billing: Billing | null;
  fallbacks: string[];
}

/** Her görevin şu an hangi modelle çalışacağı (üretimle aynı çözümleme). `jobModels` bu işe özel seçimdir. */
export function routingView(input: {
  routing: RoutingSettings;
  roleModels: ModelSettings;
  jobModels?: ModelSettings;
  effectiveModels?: ModelSettings;
  openaiProviders?: readonly OpenAiProviderConfig[];
  providers: readonly RoutingProviderInfo[];
}): TaskView[] {
  const byId = new Map(input.providers.map((p) => [p.id, p]));
  const billingOf = (id: string): Billing => byId.get(id)?.billing ?? "paid";
  return (MODEL_TASKS as readonly ModelTask[]).map((task): TaskView => {
    if (task.kind === "llm") {
      const resolved = task.roles.map((role) =>
        resolveRole(role, { jobModels: input.jobModels, roleModels: input.roleModels, routing: input.routing, openaiProviders: input.openaiProviders }),
      );
      for (const result of resolved) {
        const effective = input.jobModels?.[result.role] ?? input.effectiveModels?.[result.role];
        if (effective) result.model = effective;
      }
      const first = resolved[0]!;
      const mixed = resolved.some((r) => r.model !== first.model);
      return {
        id: task.id as ModelTaskId,
        kind: "llm",
        model: mixed ? null : first.model,
        source: mixed ? "role" : first.source,
        mixed,
        billing: mixed || first.model.startsWith(MISSING_MODEL_PREFIX) ? null : llmBilling(first.model, input.openaiProviders),
        fallbacks: mixed ? [] : first.fallbacks,
      };
    }
    const capability = task.capabilities.find((c) => mediaOrder(input.routing, c, billingOf)?.length) ?? task.capabilities[0]!;
    const order = (mediaOrder(input.routing, capability, billingOf) ?? []).filter((id) => byId.has(id));
    return {
      id: task.id as ModelTaskId,
      kind: "media",
      model: order[0] ?? null,
      source: order.length ? "task" : "auto",
      mixed: false,
      billing: order.length ? billingOf(order[0]!) : null,
      fallbacks: order.slice(1),
    };
  });
}
