import { notFound } from "next/navigation";
import Link from "next/link";
import { CharacterRepository, libraryIdOf, listGallery } from "@ys/pipeline/light";
import { characterStylePackOptions } from "../../../lib/character-style-packs";
import { getI18n } from "../../../lib/locale";
import { store } from "../../../lib/server";
import { CharacterDetail } from "./character-detail";

export const dynamic = "force-dynamic";

// Sayfa hızlı açılsın; kullanım bilgisi ayrıntı bileşeninde isteğe bağlı yüklenir.
// Karakterin temsilleri tek kayıttan okunur, galeri yalnız kart görselleri için taranır.
export default async function CharacterPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams?: Promise<{ referenceFailed?: string }> }) {
  const query = (await searchParams) ?? {};
  const [{ id }, { t, locale }, repository] = await Promise.all([params, getI18n(), Promise.resolve(new CharacterRepository(store()))]);
  const character = await repository.get(id);
  if (!character) notFound();
  const identityCard = await repository.getIdentityCard(id);
  const gallery = await listGallery(store(), { characterId: id });
  const referenceItems = (await listGallery(store(), { kind: "photo" })).map(({ id: itemId, title }) => ({ id: itemId, title }));
  const identityIds = new Set(identityCard ? [identityCard.views.front, identityCard.views.side, identityCard.views.back, ...identityCard.expressions.map((item) => item.itemId), ...identityCard.poses.map((item) => item.itemId)].filter((item): item is string => Boolean(item)) : []);
  const identityItems = gallery.filter((item) => identityIds.has(item.id));
  const videoId = character.source.type === "bank" ? character.id : character.vector ? libraryIdOf(character.vector.bankKey) : undefined;
  return <div className="mx-auto grid max-w-5xl gap-5">
    <Link href="/characters" className="w-fit text-sm text-muted underline">{t("characters.back")}</Link>
    <h1 className="text-2xl font-semibold">{character.name}</h1>
    <CharacterDetail character={character} videoId={videoId} card={identityCard} identityItems={identityItems} referenceItems={referenceItems} usedIn={[]} usageUrl={`/api/characters/studio/${encodeURIComponent(id)}/usage`} packs={characterStylePackOptions(locale)} notice={query.referenceFailed ? "referenceFailed" : undefined} />
  </div>;
}
