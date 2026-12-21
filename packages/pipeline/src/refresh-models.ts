import { discoverClaudeModels, type AcpSpawn, type ClaudeModelEntry } from "@ys/agents";
import { MODEL_CHOICES } from "@ys/core";
import { getJson, putJson, type AssetStore } from "@ys/storage";
import { discoverAcpBackend } from "./acp-settings.ts";
import { loadAcpSettings, loadModelSettings, loadRoutingSettings, saveAcpSettings } from "./settings.ts";

const CLAUDE_KEY = "settings/claude-models.json";

/** Claude Code'dan en son çekilen modeller (`settings/claude-models.json`). */
export interface ClaudeModelsRecord {
  models: ClaudeModelEntry[];
  refreshedAt?: string;
  error?: string;
}

export async function loadClaudeModels(store: AssetStore): Promise<ClaudeModelsRecord> {
  const raw = await getJson<Partial<ClaudeModelsRecord>>(store, CLAUDE_KEY).catch(() => undefined);
  const models = Array.isArray(raw?.models) ? raw.models.filter((m): m is ClaudeModelEntry => !!m && typeof m.id === "string" && typeof m.name === "string").slice(0, 50) : [];
  return {
    models,
    ...(typeof raw?.refreshedAt === "string" ? { refreshedAt: raw.refreshedAt } : {}),
    ...(typeof raw?.error === "string" ? { error: raw.error } : {}),
  };
}

/** Katalogun göstereceği Claude listesi: canlı çekilen varsa o, yoksa yerleşik yedek liste. */
export async function claudeCatalogModels(store: AssetStore): Promise<ClaudeModelEntry[]> {
  const rec = await loadClaudeModels(store);
  return rec.models.length > 0 ? rec.models : MODEL_CHOICES.map((id) => ({ id, name: id }));
}

export interface RefreshReportItem {
  /** "claude" ya da ACP ajan kimliği. */
  id: string;
  label: string;
  ok: boolean;
  /** Başarısızsa liste son bilinen (önbellek) olarak kaldı. */
  source: "live" | "cache" | "builtin";
  count: number;
  error?: string;
  /** Bu yenilemeden sonra listede olmadığı için düşen kayıtlı seçimler (ajan ya da görev yönlendirmesi). */
  removed?: string[];
}

export interface RefreshDeps {
  discoverClaude?: () => Promise<ClaudeModelEntry[]>;
  spawn?: AcpSpawn;
  readCache?: (path: string) => Promise<string>;
  now?: () => Date;
}

const short = (e: unknown) => (e as Error).message.slice(0, 300);

/**
 * Her CLI'ın güncel modellerini çeker (Claude Code + tanımlı ACP ajanları: Codex, Antigravity…). İstem göndermez.
 * Bir CLI listelemeyi başaramazsa (kurulu değil, oturum yok, zaman aşımı) kayıtlı son liste korunur ve nedeni kaydedilir;
 * hiç liste yoksa Claude için yerleşik yedek kullanılır. Ajanlar sırayla işlenir: ayar dosyasına yarış olmasın.
 */
export async function refreshAllModels(store: AssetStore, deps: RefreshDeps = {}): Promise<RefreshReportItem[]> {
  const before = await selectedModels(store);
  const report = await refreshLists(store, deps);
  const after = new Set(await selectedModels(store));
  const gone = before.filter((m) => !after.has(m));
  return report.map((r) => {
    const removed = gone.filter((m) => (r.id === "claude" ? m.startsWith("claude-") : m.startsWith(`acp:${r.id}:`)));
    return removed.length ? { ...r, removed } : r;
  });
}

/** Ajan başına ve görev yönlendirmesindeki kayıtlı LLM seçimleri (listede olmayanlar okunurken zaten süzülür). */
async function selectedModels(store: AssetStore): Promise<string[]> {
  const [models, routing] = await Promise.all([loadModelSettings(store), loadRoutingSettings(store)]);
  return [...new Set([...Object.values(models), ...Object.values(routing.tasks).flatMap((t) => t?.models ?? [])])];
}

async function refreshLists(store: AssetStore, deps: RefreshDeps): Promise<RefreshReportItem[]> {
  const now = () => (deps.now ?? (() => new Date()))().toISOString();
  const claude = (async (): Promise<RefreshReportItem> => {
    const prev = await loadClaudeModels(store);
    try {
      const models = await (deps.discoverClaude ?? (() => discoverClaudeModels()))();
      if (models.length === 0) throw new Error("no models reported");
      await putJson(store, CLAUDE_KEY, { models, refreshedAt: now() } satisfies ClaudeModelsRecord);
      return { id: "claude", label: "Claude Code", ok: true, source: "live", count: models.length };
    } catch (e) {
      await putJson(store, CLAUDE_KEY, { ...prev, error: short(e) } satisfies ClaudeModelsRecord);
      return { id: "claude", label: "Claude Code", ok: false, source: prev.models.length > 0 ? "cache" : "builtin", count: prev.models.length || MODEL_CHOICES.length, error: short(e) };
    }
  })();
  const acp = (async (): Promise<RefreshReportItem[]> => {
    const out: RefreshReportItem[] = [];
    for (const b of (await loadAcpSettings(store)).backends) {
      try {
        const { acp: saved } = await discoverAcpBackend(store, b.id, deps.spawn, deps.readCache);
        out.push({ id: b.id, label: b.label, ok: true, source: "live", count: saved.backends.find((x) => x.id === b.id)?.models.length ?? 0 });
      } catch (e) {
        const cur = await loadAcpSettings(store);
        await saveAcpSettings(store, { backends: cur.backends.map((x) => (x.id === b.id ? { ...x, refreshError: short(e) } : x)) });
        out.push({ id: b.id, label: b.label, ok: false, source: "cache", count: b.models.length, error: short(e) });
      }
    }
    return out;
  })();
  const [c, a] = await Promise.all([claude, acp]);
  return [c, ...a];
}
