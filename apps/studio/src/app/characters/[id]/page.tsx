import { notFound } from "next/navigation";
import Link from "next/link";
import { CharacterRepository, libraryIdOf, ProjectRepo, listGallery } from "@ys/pipeline/light";
import { STYLE_PACKS } from "@ys/core/styles";
import { getJson } from "@ys/storage";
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
  const usedIn: { key: string; href: string; title: string; kind: string }[] = (await Promise.all(projects.map(async (project) => (await projectRepo.listWorks(project.id)).filter((work) => {
    const input = work.input as { characterId?: string; characterIds?: string[] };
    return input.characterId === id || input.characterId === videoId || input.characterIds?.includes(id) || Boolean(videoId && input.characterIds?.includes(videoId));
  }).map((work) => ({ key: `${project.id}-${work.id}`, href: `/projects/${project.id}/works/${work.id}`, title: project.name, kind: work.kind }))))).flat();
  if (videoId) {
    const keys = (await store().list("episodes/")).filter((key) => /^episodes\/[a-z0-9][a-z0-9-]*\/state\.json$/.test(key));
    const episodes = (await Promise.all(keys.map((key) => getJson<{ id: string; input: { topic: string; presenter?: string; bankCast?: string[] } }>(store(), key).catch(() => null)))).filter((episode): episode is { id: string; input: { topic: string; presenter?: string; bankCast?: string[] } } => Boolean(episode && (episode.input.presenter === videoId || episode.input.bankCast?.includes(videoId))));
    usedIn.push(...episodes.map((episode) => ({ key: `episode-${episode.id}`, href: `/episodes/${episode.id}`, title: episode.input.topic, kind: "video" })));
  }
  return <div className="mx-auto grid max-w-5xl gap-5">
    <Link href="/characters" className="w-fit text-sm text-muted underline">{t("characters.back")}</Link>
    <h1 className="text-2xl font-semibold">{character.name}</h1>
    <CharacterDetail character={character} videoId={videoId} card={identityCard} identityItems={identityItems} usedIn={usedIn} packs={STYLE_PACKS.map(({ id: packId, name }) => ({ id: packId, name: name.tr }))} />
  </div>;
}
