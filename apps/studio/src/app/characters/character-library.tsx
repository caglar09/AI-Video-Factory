"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { isCardApproved, type SharedCharacter } from "@ys/core";
import { useI18n } from "../locale-provider";

type Entry = SharedCharacter & { identityCard: { status: "draft" | "ready"; approvedAt?: string } | null; cardKey?: string; photoKey?: string };

export function CharacterLibrary({ characters }: { characters: Entry[] }) {
  const { t } = useI18n();
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const shown = useMemo(() => characters.filter((character) => {
    const hasVector = character.source.type === "bank" || Boolean(character.vector);
    return (filter === "all" || filter === "card" && character.identityCard || filter === "video" && hasVector || filter === "drawing" && !hasVector) &&
      (!query.trim() || `${character.name} ${character.description}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  }), [characters, filter, query]);
  return <section className="grid gap-4">
    <div className="flex flex-wrap gap-3">
      <label className="min-w-0 w-full flex-1 text-xs text-muted sm:min-w-48">{t("characters.search")}<input type="search" className="field mt-1" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
      <label className="min-w-0 w-full text-xs text-muted sm:w-auto sm:min-w-48">{t("characters.filter")}<select className="field mt-1" value={filter} onChange={(event) => setFilter(event.target.value)}>
        <option value="all">{t("characters.filter.all")}</option><option value="card">{t("characters.filter.card")}</option><option value="video">{t("characters.filter.video")}</option><option value="drawing">{t("characters.filter.drawing")}</option>
      </select></label>
    </div>
    {!shown.length ? <p className="card text-sm text-muted">{t("characters.empty")}</p> : <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{shown.map((character) => {
      const image = character.vector?.bankKey ?? (character.source.type === "bank" ? character.source.key : undefined);
      const hasVector = Boolean(image);
      const shownImage = character.cardKey ?? image ?? character.photoKey;
      return <Link key={character.id} href={`/characters/${character.id}`} className="card grid gap-3 p-3 transition hover:border-accent">
        {shownImage ? <img src={`/api/assets/${shownImage}`} alt={character.name} className="h-44 w-full rounded bg-panel-2 object-contain" /> : <div className="grid h-44 place-items-center rounded bg-panel-2 text-sm text-muted">{t("characters.noDrawing")}</div>}
        <div><h2 className="font-semibold">{character.name}</h2><p className="line-clamp-2 text-sm text-muted">{character.description}</p></div>
        <div className="flex flex-wrap gap-2 text-xs"><span className="rounded bg-panel-2 px-2 py-1">{t(isCardApproved(character.identityCard) ? "characters.card.ready" : character.identityCard ? "characters.card.draft" : "characters.card.none")}</span><span className="rounded bg-panel-2 px-2 py-1">{t(hasVector ? "characters.video.ready" : "characters.video.missing")}</span></div>
      </Link>;
    })}</div>}
  </section>;
}
