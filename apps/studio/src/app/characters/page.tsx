import { CHARACTER_BANK_ID, listLibraryCharacters, summarizeSeries } from "@ys/pipeline/light";
import { getI18n } from "../../lib/locale";
import { getJob, repo, store } from "../../lib/server";
import { CharacterBank } from "./character-bank";
import { CharacterStudio } from "./character-studio";

export const dynamic = "force-dynamic";

export default async function CharactersPage() {
  const [characters, list, { t }] = await Promise.all([listLibraryCharacters(store()), repo().summaries(), getI18n()]);
  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("bank.title")}</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">{t("bank.intro")}</p>
      </div>
      <CharacterBank initial={characters} series={summarizeSeries(list.episodes).map((s) => s.name)} initialJob={getJob(CHARACTER_BANK_ID) ?? null} />
      <CharacterStudio />
    </div>
  );
}
