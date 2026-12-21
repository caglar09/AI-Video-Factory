import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { discoverAcp, type AcpSpawn } from "@ys/agents";
import { AcpModel, LocalizedError, msg, type AcpSettings, type ModelSettings } from "@ys/core";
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
  // Codex: köprü kendi (hesaptan bağımsız) model listesini bildirir ve hesabın kullanamadığı modeller de gelir (ör. ChatGPT
  // hesabında "model_not_found" veren gpt-6.1-terra). Codex'in kendi önbelleği (`models_cache.json`) hesabın gerçekten
  // gördüğü listedir: varsa o esas alınır ve köprünün fazlası atılır. Önbellek yoksa ya da boşsa köprünün listesi kalır;
  // köprü de hiç model bildirmezse önbellek doğrulanmamış (`unverified`) sayılır.
  const cached = backend.id === "codex" ? await codexCacheModels(readCache) : [];
  const bridgeIds = new Set(found.models.map((m) => m.id));
  const rawModels = cached.length > 0
    ? cached.map((m) => ({ ...m, ...(bridgeIds.has(m.id) ? {} : { unverified: true as const }) }))
    : found.models;
  // OpenCode gibi çok sağlayıcılı ajanlar yüzlerce model sunar: geçersiz kimlik ve uzun ad ayıklanır, liste şemanın sınırına
  // (300, elle eklenenler dahil) kırpılır; yoksa kayıt bütünüyle geçersiz sayılıp ajan silinirdi.
  const listed = rawModels
    .map((m) => ({ id: m.id, name: m.name.slice(0, 120), ...("unverified" in m && m.unverified ? { unverified: true } : {}) }))
    .filter((m) => AcpModel.safeParse(m).success);
  const base = listed.slice(0, 300 - backend.custom.length);
  const models = [...base, ...backend.custom.filter((c) => !base.some((m) => m.id === c.id))];
  const acp = await saveAcpSettings(store, { backends: settings.backends.map((b) => (b.id === backend.id ? { ...b, ...found, models, refreshedAt: new Date().toISOString(), refreshError: undefined } : b)) });
  return { acp, models: await loadModelSettings(store) };
}
