import { CHARACTER_BANK_ID, CharacterRepository, listLibraryCharacters, summarizeSeries } from "@ys/pipeline/light";
import { getI18n } from "../../lib/locale";
import { getJob, repo, store } from "../../lib/server";
import { CharacterLibrary } from "./character-library";
import { CharacterCreate } from "./character-create";

export const dynamic = "force-dynamic";

// İki eski kaynağı tek kütüphane listesinde birleştir.
export default async function CharactersPage() {
  const characterRepo = new CharacterRepository(store());
  const [characters, list, { t }, shared] = await Promise.all([listLibraryCharacters(store()), repo().summaries(), getI18n(), characterRepo.list()]);
  const unified = await Promise.all(shared.map(async (character) => ({ ...character, identityCard: await characterRepo.getIdentityCard(character.id) })));
  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("characters.title")}</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">{t("characters.intro")}</p>
      </div>
      <CharacterLibrary characters={unified} />
      <CharacterCreate initial={characters} series={summarizeSeries(list.episodes).map((s) => s.name)} initialJob={getJob(CHARACTER_BANK_ID) ?? null} />
    </div>
  );
}
