import { redirect } from "next/navigation";
import { loadCharacterLibrary } from "../../lib/character-library";
import { getLocale } from "../../lib/locale";
import { newCharacterHref, type NewCharacterQuery } from "../../lib/routes";
import { CharactersView } from "./characters-view";

export const dynamic = "force-dynamic";

const FORM_FIELDS = ["name", "description", "role", "pack", "lineStyle", "reference"] as const;

/**
 * Karakterler (05): yalnız kütüphane. Eski "formu aç" adresleri (`?new=1`, `?photo=`, başarısız çizimin `?kind=video&name=…`)
 * kurma ekranına aynı alanlarla gider; form bu sayfada değildir.
 */
export default async function CharactersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const field = (key: string) => (typeof query[key] === "string" && query[key] ? (query[key] as string) : undefined);
  if (field("new") === "1" || field("photo") || field("kind") === "video") {
    const form: NewCharacterQuery = { ...(field("photo") ? { photo: field("photo") } : {}), ...(field("kind") === "video" ? { kind: "video" as const } : {}) };
    for (const key of FORM_FIELDS) if (field(key)) form[key] = field(key);
    redirect(newCharacterHref(form));
  }
  const characters = await loadCharacterLibrary(await getLocale());
  return <CharactersView characters={characters} />;
}
