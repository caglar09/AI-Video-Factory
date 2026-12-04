import { notFound } from "next/navigation";
import Link from "next/link";
import { CharacterRepository, libraryIdOf, ProjectRepo, listGallery } from "@ys/pipeline/light";
import { STYLE_PACKS } from "@ys/core/styles";
import { getI18n } from "../../../lib/locale";
import { store } from "../../../lib/server";
import { CharacterDetail } from "./character-detail";

export const dynamic = "force-dynamic";

export default async function CharacterPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, { t }, repository] = await Promise.all([params, getI18n(), Promise.resolve(new CharacterRepository(store()))]);
  const character = await repository.get(id);
  if (!character) notFound();
  const identityCard = await repository.getIdentityCard(id);
  const gallery = await listGallery(store(), { characterId: id });
  const identityIds = new Set(identityCard ? [identityCard.views.front, identityCard.views.side, identityCard.views.back, ...identityCard.expressions.map((item) => item.itemId), ...identityCard.poses.map((item) => item.itemId)].filter((item): item is string => Boolean(item)) : []);
  const identityItems = gallery.filter((item) => identityIds.has(item.id));
  const videoId = character.source.type === "bank" ? character.id : character.vector ? libraryIdOf(character.vector.bankKey) : undefined;
  const projectRepo = new ProjectRepo(store());
  const projects = await projectRepo.list();
  const usedIn = (await Promise.all(projects.map(async (project) => (await projectRepo.listWorks(project.id)).filter((work) => {
    const input = work.input as { characterId?: string; characterIds?: string[] };
    return input.characterId === id || input.characterId === videoId || input.characterIds?.includes(id) || Boolean(videoId && input.characterIds?.includes(videoId));
  }).map((work) => ({ projectId: project.id, projectName: project.name, workId: work.id, kind: work.kind }))))).flat();
  return <div className="mx-auto grid max-w-5xl gap-5">
    <Link href="/characters" className="w-fit text-sm text-muted underline">{t("characters.back")}</Link>
    <h1 className="text-2xl font-semibold">{character.name}</h1>
    <CharacterDetail character={character} videoId={videoId} card={identityCard} identityItems={identityItems} usedIn={usedIn} packs={STYLE_PACKS.map(({ id: packId, name }) => ({ id: packId, name: name.tr }))} />
  </div>;
}
