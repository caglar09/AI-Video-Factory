import "server-only";
import { cardSlotsOf, CharacterWorkInput, drawingKeyOf, formatText, isCardApproved, isCardUsable, isDrawnCharacter, PhotoLook, type CharacterCardSlot } from "@ys/core";
import {
  attemptsKey, CHARACTER_BANK_ID, CharacterRepository, libraryIdOf, listGallery, listLibraryCharacters, liveLockForKey,
  ProjectRepo, readAttempts, sameSeries, summarizeSeries, workStatus, type WorkState,
} from "@ys/pipeline/light";
import { cardState } from "./card-state";
import type { BuildWork, CharacterBuild, LookBox } from "./character-build-types";
import { FIXED_GROUPS } from "./character-steps";
import type { Locale } from "./i18n";
import { getJob, repo, store } from "./server";
import { explainStoredFailure } from "./work-failure";

/** Karakterin işi: çalışan varsa o, yoksa en son açılan (projesi fark etmez). */
async function characterWork(id: string): Promise<{ work: WorkState; status: ReturnType<typeof workStatus> } | undefined> {
  const storage = store();
  const projects = new ProjectRepo(storage);
  const found: WorkState[] = [];
  for (const project of await projects.list()) {
    // Kaldırılan fotoğraf görünümünün kapatılan işi sayılmaz.
    for (const work of await projects.listWorks(project.id)) if (work.kind === "character" && work.input.characterId === id && !work.input.detachedAt) found.push(work);
  }
  let newest: { work: WorkState; status: ReturnType<typeof workStatus> } | undefined;
  for (const work of found.sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    const lock = await liveLockForKey(storage, `${work.projectId}/${work.id}`, `projects/${work.projectId}/works/${work.id}/lock`).catch(() => undefined);
    const status = workStatus(work, { jobStatus: getJob(work.id)?.status, locked: Boolean(lock) });
    if (status.status === "running") return { work, status };
    newest ??= { work, status };
  }
  return newest;
}

async function describeWork(found: NonNullable<Awaited<ReturnType<typeof characterWork>>>, input: CharacterWorkInput | undefined, candidates: number, usable: boolean, locale: Locale): Promise<BuildWork> {
  const { work, status } = found;
  const state = cardState(work, status.status);
  const gate = status.gate ?? work.waitingFor;
  let error: string | undefined;
  if (state === "error" && work.lastError) {
    const attempts = await readAttempts(store(), attemptsKey({ id: work.id, projectId: work.projectId })).catch(() => null);
    error = explainStoredFailure(work.lastError, attempts, locale).sentence;
  }
  // Ana resim seçilmeden süren iş, adaylar tamamlanana kadar aday çiziyordur.
  const drawingMain = state === "running" && !input?.mainItemId && (input?.mainTarget !== undefined ? candidates < input.mainTarget : !usable);
  return {
    id: work.id, projectId: work.projectId, state, drawingMain,
    ...(input ? { engine: { tier: input.tier, ...(input.providerId ? { providerId: input.providerId } : {}), ...(input.fallbackProviderIds ? { fallbackProviderIds: input.fallbackProviderIds } : {}) } } : {}),
    ...(gate ? { gate } : {}),
    ...(error ? { error } : {}),
    ...(work.waitingFor === "cost" && work.costRequest ? { cost: work.costRequest } : {}),
  };
}

export async function loadCharacterBuild(id: string, locale: Locale): Promise<CharacterBuild | null> {
  const storage = store();
  const repository = new CharacterRepository(storage);
  const character = await repository.get(id);
  if (!character) return null;
  const [card, gallery, photos, library, found, episodes] = await Promise.all([
    repository.getIdentityCard(id),
    listGallery(storage),
    listGallery(storage, { kind: "photo" }),
    listLibraryCharacters(storage),
    characterWork(id),
    repo().summaries().catch(() => ({ episodes: [] })),
  ]);
  const keyOf = new Map(gallery.map((item) => [item.id, item.key]));
  const slots = card ? cardSlotsOf(card) : [];
  const usable = isCardUsable(card);
  // Okunamayan (eski biçimli) iş girdisi ekranı düşürmez: kart yine gösterilir.
  const input = found ? CharacterWorkInput.safeParse(found.work.input).data : undefined;
  // Yeniden açılan işte eski onay kaydı (`approved.review`) kalır: açık olup olmadığını yalnız `done` söyler.
  const open = found && found.work.done.review === undefined;
  // Kutusuz eski iş on bir görselin hepsini çizer.
  const asked = new Set(open && input ? input.slots ?? FIXED_GROUPS.flatMap((g) => [...g.slots]) : []);
  const redraw = new Set(Object.keys((open && input?.redraw) || {}));

  const box = (slotId: string, group: LookBox["group"], drawn: CharacterCardSlot | undefined, custom?: { label: string; description?: string }): LookBox => {
    const image = drawn && keyOf.get(drawn.itemId);
    return {
      slotId, group,
      ...(custom ? { label: custom.label, ...(custom.description ? { description: custom.description } : {}) } : {}),
      ...(drawn ? { itemId: drawn.itemId } : {}),
      ...(image ? { image } : {}),
      reasons: (drawn?.issues ?? []).map((issue) => formatText(locale, issue.text)),
      accepted: Boolean(drawn?.issues?.length && drawn.acceptedAt),
      requested: slotId !== "front" && (redraw.has(slotId) || (asked.has(slotId) && !drawn)),
    };
  };
  const bySlot = new Map(slots.map((slot) => [slot.slotId, slot]));
  const customs = new Map<string, { label: string; description?: string }>(slots.filter((slot) => slot.group === "custom").map((slot) => [slot.slotId, slot]));
  for (const custom of input?.customSlots ?? []) customs.set(custom.slotId, custom);
  const boxes = [
    ...FIXED_GROUPS.flatMap(({ group, slots: ids }) => ids.map((slotId) => box(slotId, group, bySlot.get(slotId)))),
    ...[...customs].sort(([a], [b]) => a.localeCompare(b)).map(([slotId, custom]) => box(slotId, "custom", bySlot.get(slotId), custom)),
  ];

  const shown = new Set(boxes.map((b) => b.slotId));
  const hiddenItems = slots.filter((slot) => !shown.has(slot.slotId)).map((slot) => slot.itemId);

  const frontId = bySlot.get("front")?.itemId;
  const frontKey = frontId ? keyOf.get(frontId) : undefined;
  const front = frontId && frontKey ? { itemId: frontId, image: frontKey } : undefined;
  const candidateIds = [...new Set([...(input?.mainCandidates ?? []), ...(frontId ? [frontId] : [])])];
  const candidates = candidateIds.flatMap((itemId) => (keyOf.has(itemId) ? [{ itemId, image: keyOf.get(itemId)! }] : []));

  const vectorKey = drawingKeyOf(character);
  const legacy = library.find((item) => item.key === vectorKey);
  const bank = getJob(CHARACTER_BANK_ID);
  const drawingHere = bank?.bankForm?.characterId === id;
  const vector = vectorKey ? "ready" : drawingHere && bank!.status === "running" ? "drawing" : "none";
  const photoKey = character.referenceItemIds[0] ? keyOf.get(character.referenceItemIds[0]) : undefined;
  const drawnOnly = isDrawnCharacter(character);
  const image = drawnOnly ? vectorKey : frontKey ?? vectorKey ?? photoKey;

  const known = [...summarizeSeries(episodes.episodes).map((s) => s.name), ...library.flatMap((item) => item.mascotOf)];
  const series = legacy?.mascotOf ?? [];
  const seriesChoices = known.filter((name, i) => known.findIndex((other) => sameSeries(other, name)) === i && !series.some((mine) => sameSeries(mine, name)));

  return {
    ...(hiddenItems.length ? { hiddenItems } : {}),
    id, name: character.name, description: character.description, distinctive: character.distinctive,
    ...(character.stylePack ? { stylePack: character.stylePack } : {}),
    ...(character.lineStyle ? { lineStyle: character.lineStyle } : {}),
    ...(legacy?.role ? { role: legacy.role } : {}),
    drawnOnly,
    photoConfirm: drawnOnly && !PhotoLook.safeParse(found?.work.input.photoLook).success,
    boxes, candidates,
    ...(front ? { front } : {}),
    ...(found ? { work: await describeWork(found, input, (input?.mainCandidates ?? []).length, usable, locale) } : {}),
    hasCard: Boolean(card), usable, approved: isCardApproved(card),
    ...(image ? { image } : {}),
    drawn: Boolean(image && image === vectorKey),
    vector,
    ...(vector === "none" && drawingHere && bank!.status === "error" ? { drawingError: true } : {}),
    ...(legacy && vectorKey ? { libraryId: libraryIdOf(vectorKey) } : {}),
    series, seriesChoices,
    references: character.referenceItemIds,
    referenceChoices: photos.map(({ id: itemId, title }) => ({ id: itemId, ...(title ? { title } : {}) })),
  };
}
