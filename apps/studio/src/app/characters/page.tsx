import { listRejectedDrawings } from "@ys/pipeline/light";
import { redirect } from "next/navigation";
import { loadCharacterLibrary } from "../../lib/character-library";
import { drawingSentence } from "../../lib/drawing-reasons";
import { drawingPicture } from "../../lib/drawing-screen";
import { translator } from "../../lib/i18n";
import { getLocale } from "../../lib/locale";
import { characterDrawingHref, newCharacterHref, type NewCharacterQuery } from "../../lib/routes";
import { store } from "../../lib/server";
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
  const locale = await getLocale();
  const t = translator(locale);
  const [characters, drawings] = await Promise.all([loadCharacterLibrary(locale), listRejectedDrawings(store()).catch(() => [])]);
  // Kapıdan geçemeyen çizim karakter değildir: kartlara ve seçicilere karışmaz, yalnız kendi sayfasına bağlanır.
  const rejected = drawings.map((drawing) => ({ id: drawing.id, name: drawing.name, href: characterDrawingHref(drawing.id), picture: drawingPicture(drawing), reason: drawingSentence(t, drawing.check) }));
  return <CharactersView characters={characters} rejected={rejected} />;
}
