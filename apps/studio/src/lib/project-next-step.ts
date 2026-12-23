import "server-only";
import { missingSlots } from "@ys/core";
import { CharacterRepository, isCharacterMember, readMembers } from "@ys/pipeline/light";
import { nextStep } from "./next-step";
import type { ProjectDetail } from "./projects";
import { repo, store } from "./server";

/** Öneri için yalnız projedeki üyeler ve okunabilen video kayıtları kullanılır. */
export async function projectNextStep(detail: ProjectDetail) {
  const { project } = detail.summary;
  const pending = detail.works.some(({ work, status }) => status.status === "waiting" || status.status === "error" || status.status === "stalled" || Boolean(work.stoppedAt));
  if (pending) return;
  const members = await readMembers(store(), project.id);
  const characters = await Promise.all(detail.characters.filter(({ id }) => isCharacterMember(project, members, id)).map(async (character) => {
    const card = await new CharacterRepository(store()).getIdentityCard(character.id).catch(() => null);
    return { ...character, incomplete: !card || missingSlots(card, "full").length > 0 };
  }));
  const videoWorks = detail.works.filter(({ work }) => work.kind === "video");
  const states = await Promise.all(videoWorks.map(({ work }) => typeof work.input.episodeId === "string" ? repo().load(work.input.episodeId).catch(() => null) : null));
  const videos = videoWorks.map(({ work }, index) => {
    const state = states[index];
    return { id: typeof work.input.episodeId === "string" ? work.input.episodeId : work.id, finishedAt: state?.render?.at, hasShort: Boolean(state?.short), series: state?.input.series };
  });
  const used = new Set(states.flatMap((state) => state?.input.sceneImages?.map((image) => image.itemId) ?? []));
  const photos = detail.gallery.filter((item) => item.source.kind === "photo" && item.media === "image").map((item) => ({ id: item.id, used: used.has(item.id) }));
  return nextStep({ projectId: project.id, pending, works: detail.works.length, characters, videos, photos });
}
