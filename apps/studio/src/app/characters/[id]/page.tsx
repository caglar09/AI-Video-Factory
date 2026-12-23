import { notFound } from "next/navigation";
import { loadCharacterBuild } from "../../../lib/character-build";
import { characterStylePackOptions } from "../../../lib/character-style-packs";
import { getI18n } from "../../../lib/locale";
import { readReturn } from "../../../lib/return-to";
import { CharacterExtras } from "./character-extras";
import { LooksView } from "./looks-view";

export const dynamic = "force-dynamic";

// 07: görünüm onayı. Kullanım bilgisi sayfa açıldıktan sonra istenir.
export default async function CharacterPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const query = (await searchParams) ?? {};
  const [{ id }, { locale }] = await Promise.all([params, getI18n()]);
  const build = await loadCharacterBuild(id, locale);
  if (!build) notFound();
  return (
    <LooksView
      build={build}
      ret={readReturn(query)}
      packs={characterStylePackOptions(locale)}
      notice={query.referenceFailed ? "referenceFailed" : undefined}
      extras={<CharacterExtras build={build} usageUrl={`/api/characters/studio/${encodeURIComponent(id)}/usage`} />}
    />
  );
}
