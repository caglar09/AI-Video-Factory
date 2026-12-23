// Görev modelleri ekranının saf yarısı (F27, 18): anahtarın üç durumu, görevin sırası ve toplu atama.
import { splitMediaId } from "@ys/core/model-catalog";
import { MODEL_TASKS, type Billing, type ModelTask, type ModelTaskId, type RoutingSettings, type TaskGroup, type TaskView } from "@ys/core/model-tasks";
import { isClaudeModel, parseAcpChoice, parseOpenAiChoice, type AcpBackend, type ModelSettings } from "@ys/core/models";

export interface ModelOption {
  /** Kayda yazılan değer: yazı işinde model seçimi, medyada sağlayıcı kimliği. */
  id: string;
  name: string;
  /** Servisin okunur adı. */
  group: string;
  billing: Billing;
  /** Çıktı başına bilinen fiyat (USD). */
  usd?: number;
  /** Yazı modeli resim okuyamıyorsa false (görüntü isteyen işlerde sunulmaz). */
  vision?: boolean;
}

export interface RoutingSummary {
  /** Kayıtlı yönlendirme: bağlı olmayan servisler de içinde. */
  routing: RoutingSettings;
  /** Alt iş (ajan) başına kayıtlı seçimler. */
  roleModels: ModelSettings;
  llmOptions: ModelOption[];
  mediaOptions: Record<string, ModelOption[]>;
  /** Araç adım şeridinin özeti (`ui/tool-flow.tsx`). */
  tasks: TaskView[];
  claude: { models: { id: string; name: string }[]; refreshedAt?: string; error?: string };
  backends: AcpBackend[];
}

export const TASKS = MODEL_TASKS as readonly ModelTask[];
export const MAX_MODELS = 5;

export const taskId = (task: ModelTask): ModelTaskId => task.id as ModelTaskId;

/** Görevin seçebileceği bağlı modeller. */
export function optionsOf(data: RoutingSummary, task: ModelTask): ModelOption[] {
  if (task.kind === "media") return data.mediaOptions[task.id] ?? [];
  return task.vision ? data.llmOptions.filter((o) => o.vision !== false) : data.llmOptions;
}

/** Claude modelleri listede olmasa da çalışır; diğerleri yalnız bağlı servisin modeliyse. */
export const isConnected = (data: RoutingSummary, task: ModelTask, id: string): boolean =>
  optionsOf(data, task).some((o) => o.id === id) || (task.kind === "llm" && isClaudeModel(id));

/** Bağlı olmayan bir kaydın okunur parçaları (servis listede olmadığı için kimliğinden). */
function partsOfId(task: ModelTask, id: string): { name: string; group?: string } {
  if (task.kind === "media") {
    const s = splitMediaId(id);
    return { name: s.name, group: s.label };
  }
  const acp = parseAcpChoice(id);
  if (acp) return { name: acp.model, group: acp.backend };
  const openai = parseOpenAiChoice(id);
  return openai ? { name: openai.model, group: openai.instanceId } : { name: id };
}

/** Servisin kendisinden başka bir şey söylemeyen model adları. */
const PLAIN_NAMES = ["tts", "stt", "image"];

/**
 * Tablodaki ad: "model (servis)". Claude modeli kimliğiyle, adı bir şey söylemeyen model servisiyle anılır;
 * `own` bu bilgisayarın kendi adlandırılmış servisleridir.
 */
export function modelLabel(data: RoutingSummary, task: ModelTask, id: string, own: Readonly<Record<string, string>>): string {
  if (Object.hasOwn(own, id)) return own[id]!;
  if (isClaudeModel(id)) return id;
  const { name, group } = optionsOf(data, task).find((o) => o.id === id) ?? partsOfId(task, id);
  if (!group) return name;
  const plain = PLAIN_NAMES.includes(name) || group.toLowerCase().split(" ")[0] === name;
  return plain ? group : `${name} (${group})`;
}

export type ModelMark = "offline" | "unknown" | "paid" | "blocked" | "promoted";

/**
 * Sıradaki modelin yanındaki not; `ahead` sırada ondan önce gelenlerdir. Fiyat bildirmeyen servis ücretli sayılmaz;
 * kapalıyken yalnız ücretli yedek atlanır. Yazı işinde önündekilerin hiçbiri bağlı değilse çalışma bu modeli asıl yapar
 * (`cleanRouting` onları düşürür), yedek izni kapalı olsa da para harcar: bu ayrıca söylenir.
 */
export function markOf(data: RoutingSummary, task: ModelTask, id: string, allowPaid: boolean, ahead: readonly string[] = []): ModelMark | undefined {
  if (!isConnected(data, task, id)) return "offline";
  const billing = optionsOf(data, task).find((o) => o.id === id)?.billing;
  if (billing === "unknown") return "unknown";
  if (billing !== "paid") return undefined;
  if (!ahead.length || allowPaid) return "paid";
  // Çalışma görüntü okuma şartına bakmadan düşürür; bu yüzden süzülmemiş listeye bakılır.
  const gone = (m: string) => !isClaudeModel(m) && !data.llmOptions.some((o) => o.id === m);
  return task.kind === "llm" && ahead.every(gone) ? "promoted" : "blocked";
}

export type PaidState = "on" | "off" | "mixed";

/** Tek anahtarın durumu: sırası yazılı görevlerin izni ve sırasız medya görevlerinin otomatik yedek izni. */
export function paidState(routing: RoutingSettings): PaidState {
  const flags: boolean[] = [];
  for (const task of TASKS) {
    const route = routing.tasks[taskId(task)];
    if (route?.models.length) flags.push(route.allowPaidFallback);
    else if (task.kind === "media") flags.push(route?.autoPaidFallback === true);
  }
  if (flags.every(Boolean)) return "on";
  return flags.some(Boolean) ? "mixed" : "off";
}

/** Anahtarı her görev için yazar. */
export function setAllPaid(routing: RoutingSettings, on: boolean): RoutingSettings {
  const tasks = { ...routing.tasks };
  for (const task of TASKS) {
    const id = taskId(task);
    const route = tasks[id];
    if (route?.models.length) tasks[id] = { models: route.models, allowPaidFallback: on };
    else if (task.kind === "media" && on) tasks[id] = { models: [], allowPaidFallback: false, autoPaidFallback: true };
    else delete tasks[id];
  }
  return { tasks };
}

/** Anahtarın değiştireceği görev sayısı. */
export function paidChanges(routing: RoutingSettings, on: boolean): number {
  const next = setAllPaid(routing, on);
  return TASKS.filter((task) => JSON.stringify(routing.tasks[taskId(task)]) !== JSON.stringify(next.tasks[taskId(task)])).length;
}

/** Görevin yeni sırası; ücretli yedek izni eskisinden (sıra yeni yazılıyorsa anahtardan) gelir. Boş liste sırayı kaldırır. */
export function setOrder(routing: RoutingSettings, task: ModelTask, models: readonly string[]): RoutingSettings {
  const id = taskId(task);
  const old = routing.tasks[id];
  const allow = old?.models.length ? old.allowPaidFallback : task.kind === "media" ? old?.autoPaidFallback === true : paidState(routing) === "on";
  const tasks = { ...routing.tasks };
  if (models.length) tasks[id] = { models: [...models], allowPaidFallback: allow };
  else if (task.kind === "media" && allow) tasks[id] = { models: [], allowPaidFallback: false, autoPaidFallback: true };
  else delete tasks[id];
  return { tasks };
}

/** Asıl modeli değiştirir, yedekler kalır. "Otomatik" (boş) bütün sırayı kaldırır. */
export const withMain = (models: readonly string[], main: string): string[] => (main ? [main, ...models.slice(1).filter((m) => m !== main)] : []);

/** Bölümdeki görevlerden en az birinin seçebileceği modeller. */
export function groupOptions(data: RoutingSummary, group: TaskGroup): { task: ModelTask; option: ModelOption }[] {
  const out = new Map<string, { task: ModelTask; option: ModelOption }>();
  for (const task of TASKS.filter((t) => t.group === group)) {
    for (const option of optionsOf(data, task)) if (!out.has(option.id)) out.set(option.id, { task, option });
  }
  return [...out.values()];
}

export interface GroupAssignment {
  routing: RoutingSettings;
  roleModels: ModelSettings;
  applied: ModelTaskId[];
  /** Bu modeli kullanamayan görevler; olduğu gibi kalır. */
  skipped: ModelTaskId[];
  /** Yazılı sırası değişen görev sayısı. */
  orders: number;
  /** Silinen alt iş seçimi sayısı. */
  roles: number;
}

/** "Hepsine aynı modeli ver": uygun görevlerin asıl modeli olur, alt iş seçimleri silinir. Boş model: otomatiğe döner. */
export function assignGroup(data: RoutingSummary, group: TaskGroup, model: string): GroupAssignment {
  let routing = data.routing;
  const roleModels = { ...data.roleModels };
  const out: Pick<GroupAssignment, "applied" | "skipped" | "orders" | "roles"> = { applied: [], skipped: [], orders: 0, roles: 0 };
  for (const task of TASKS.filter((t) => t.group === group)) {
    const id = taskId(task);
    if (model && !optionsOf(data, task).some((o) => o.id === model)) {
      out.skipped.push(id);
      continue;
    }
    out.applied.push(id);
    const before = routing.tasks[id]?.models ?? [];
    const next = withMain(before, model);
    if (next.join("\n") !== before.join("\n")) {
      if (before.length) out.orders++;
      routing = setOrder(routing, task, next);
    }
    if (task.kind !== "llm") continue;
    for (const role of task.roles) {
      if (!roleModels[role]) continue;
      delete roleModels[role];
      out.roles++;
    }
  }
  return { routing, roleModels, ...out };
}
