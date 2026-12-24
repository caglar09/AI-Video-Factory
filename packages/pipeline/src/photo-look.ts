import { isDrawnCharacter, isLocalizedError, LocalizedError, msg, WORK_KINDS_BY_ID } from "@ys/core";
import type { AssetStore } from "@ys/storage";
import { characterWorkRunning } from "./character-jobs.ts";
import { CharacterRepository, identityCardKey } from "./characters.ts";
import { acquireLockForKey } from "./lock.ts";
import { ProjectRepo, type WorkState } from "./works.ts";

const failure = (text: ReturnType<typeof msg>, status: number) => Object.assign(new LocalizedError(text), { ysHttpStatus: status });

/**
 * Çizim karakterinin fotoğraf görünümünü kaldırır: kimlik kartını ayırır ve karakterin karakter işlerini kapatır
 * (bekleyen iş onay istemez, hiçbiri karta yeniden yazmaz). Çizim, karakter kaydı ve galeri resimleri durur.
 * İş çalışırken reddeder.
 */
export async function removePhotoLook(
  store: AssetStore,
  characterId: string,
  options: { isBusy?: (workId: string, work: WorkState) => Promise<boolean> } = {},
): Promise<{ closed: number }> {
  const characters = new CharacterRepository(store);
  const character = await characters.get(characterId).catch(() => null);
  if (!character) throw failure(msg("err.character.notFound", { id: characterId }), 404);
  if (!isDrawnCharacter(character)) throw failure(msg("err.character.photoLookDrawingOnly"), 400);

  // İş başlatma kilidiyle aynı: kaldırırken yeni bir çizim başlayamaz.
  let release: () => Promise<void>;
  try {
    release = await acquireLockForKey(store, `character-${characterId}`, `characters/${characterId}/job-start.lock`);
  } catch (error) {
    const key = isLocalizedError(error) ? error.text.key : undefined;
    if (key === "err.lock.busy" || key === "err.lock.contended") throw failure(msg("api.busy"), 409);
    throw error;
  }
  try {
    if (await characterWorkRunning(store, characterId, options)) throw failure(msg("api.busy"), 409);
    const repo = new ProjectRepo(store);
    let closed = 0;
    for (const project of await repo.list()) {
      for (const work of await repo.listWorks(project.id)) {
        if (work.kind !== "character" || work.input.characterId !== characterId || work.input.detachedAt) continue;
        const now = new Date().toISOString();
        work.input.detachedAt = now;
        if (!work.done.review) {
          for (const stage of WORK_KINDS_BY_ID.character.stages) work.done[stage] ??= now;
          delete work.waitingFor;
          delete work.costRequest;
          delete work.lastError;
          delete work.activeStage;
        }
        await repo.saveWork(work);
        closed++;
      }
    }
    await store.delete(identityCardKey(characterId));
    await characters.update(characterId, { identityCardId: undefined });
    return { closed };
  } finally {
    await release().catch(() => undefined);
  }
}
