import type { AssetStore } from "@ys/storage";
import { liveLockForKey } from "./lock.ts";
import { ProjectRepo, type WorkState } from "./works.ts";

/**
 * Aynı karakter için (hangi projede olursa olsun) başka bir karakter işi çalışıyor mu? İki iş aynı karta yazıp birbirini bozar.
 * Stüdyo, MCP ve CLI aynı denetimi kullanır. `isBusy` (Stüdyo'nun bellekteki iş kaydı) yoksa yalnız iş kilitlerine bakılır;
 * okunamayan kilit engel sayılmaz.
 */
export async function characterWorkRunning(
  store: AssetStore,
  characterId: string,
  options: { exceptWorkId?: string; isBusy?: (workId: string, work: WorkState) => Promise<boolean> } = {},
): Promise<boolean> {
  const repo = new ProjectRepo(store);
  for (const project of await repo.list()) {
    for (const other of await repo.listWorks(project.id)) {
      if (other.id === options.exceptWorkId || other.kind !== "character" || other.input.characterId !== characterId) continue;
      if (options.isBusy && await options.isBusy(other.id, other)) return true;
      if (await liveLockForKey(store, `${project.id}/${other.id}`, `projects/${project.id}/works/${other.id}/lock`).catch(() => undefined)) return true;
    }
  }
  return false;
}
