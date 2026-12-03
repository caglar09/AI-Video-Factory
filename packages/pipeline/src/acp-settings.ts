import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { discoverAcp, type AcpSpawn } from "@ys/agents";
import { LocalizedError, msg, type AcpSettings, type ModelSettings } from "@ys/core";
import type { AssetStore } from "@ys/storage";
import { loadAcpSettings, loadModelSettings, saveAcpSettings } from "./settings.ts";

/** Codex'in kendi model önbelleği: köprünün listesinde olmayan yeni modeller de burada bulunur. */
export const codexCachePath = (env: NodeJS.ProcessEnv = process.env) => join(env.CODEX_HOME || join(homedir(), ".codex"), "models_cache.json");

/** Önbellekteki görünür (`visibility: list`) modeller; dosya yok ya da bozuksa boş (keşif bundan dolayı düşmez). */
export async function codexCacheModels(read: (path: string) => Promise<string> = (p) => readFile(p, "utf8")): Promise<{ id: string; name: string }[]> {
  try {
    const raw = JSON.parse(await read(codexCachePath())) as { models?: { slug?: unknown; display_name?: unknown; visibility?: unknown }[] };
    return (raw.models ?? []).flatMap((m) => (m.visibility === "list" && typeof m.slug === "string" ? [{ id: m.slug, name: typeof m.display_name === "string" ? m.display_name : m.slug }] : []));
  } catch {
    return [];
  }
}

/**
 * Tanımlı bir ACP ajanının modellerini, düşünme seviyelerini ve görsel desteğini bulup kaydına yazar (initialize +
 * session/new; istem gönderilmez, kota harcanmaz). Modeller sayfasının "Modelleri bul" düğmesi.
 */
export async function discoverAcpBackend(store: AssetStore, id: unknown, spawn?: AcpSpawn, readCache?: (path: string) => Promise<string>): Promise<{ acp: AcpSettings; models: ModelSettings }> {
  const settings = await loadAcpSettings(store);
  const backend = settings.backends.find((b) => b.id === id);
  if (!backend) throw new LocalizedError(msg("err.acp.unknown", { id: String(id) }));
  let found: Awaited<ReturnType<typeof discoverAcp>>;
  try {
    found = await discoverAcp(backend, spawn);
  } catch (e) {
    throw new LocalizedError(msg("err.acp.discover", { label: backend.label, detail: (e as Error).message.slice(0, 300) }));
  }
  // Codex: köprünün listesine girmeyen modeller, hesabın kendi önbelleğinden elle eklenmiş gibi sayılır.
  const cached = backend.id === "codex" ? (await codexCacheModels(readCache)).filter((c) => !found.models.some((m) => m.id === c.id)) : [];
  const custom = [...backend.custom.filter((c) => !cached.some((m) => m.id === c.id)), ...cached];
  const models = [...found.models, ...custom.filter((c) => !found.models.some((m) => m.id === c.id))];
  const acp = await saveAcpSettings(store, { backends: settings.backends.map((b) => (b.id === backend.id ? { ...b, ...found, custom, models } : b)) });
  return { acp, models: await loadModelSettings(store) };
}
