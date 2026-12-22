import { CHARACTER_BANK_ID, CharacterRepository, listGallery, listLibraryCharacters, summarizeSeries } from "@ys/pipeline/light";
import { getI18n } from "../../lib/locale";
import { getJob, repo, store } from "../../lib/server";
import { CharacterLibrary } from "./character-library";
import { CharacterCreate } from "./character-create";

export const dynamic = "force-dynamic";

// İki eski kaynağı tek kütüphane listesinde birleştir.
export default async function CharactersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const photo = typeof query.photo === "string" ? query.photo : undefined;
  const characterRepo = new CharacterRepository(store());
  const [characters, list, { t }, shared] = await Promise.all([listLibraryCharacters(store()), repo().summaries(), getI18n(), characterRepo.list()]);
  const gallery = await listGallery(store()).catch(() => []);
  const keyOf = new Map(gallery.map((item) => [item.id, item.key]));
  // Kartta, çizim yoksa kimlik kartının ön yüzü ya da ilk örnek fotoğraf gösterilir (boş kutu yerine).
  const unified = await Promise.all(shared.map(async (character) => {
    const identityCard = await characterRepo.getIdentityCard(character.id);
    const previewId = identityCard?.views.front ?? identityCard?.views.side ?? character.referenceItemIds[0];
    const previewKey = previewId ? keyOf.get(previewId) : undefined;
    return { ...character, identityCard, ...(previewKey ? { previewKey } : {}) };
  }));
  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("characters.title")}</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">{t("characters.intro")}</p>
      </div>
      <CharacterLibrary characters={unified} />
      <CharacterCreate collapsible defaultOpen={query.new === "1" || Boolean(photo)} photoId={photo} initial={characters} series={summarizeSeries(list.episodes).map((s) => s.name)} initialJob={getJob(CHARACTER_BANK_ID) ?? null} />
    </div>
  );
}
