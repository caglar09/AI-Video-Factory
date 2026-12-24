"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import type { CharacterEntry } from "../../lib/character-library-types";
import { newCharacterHref } from "../../lib/routes";
import { Dugme } from "../../ui/kit/button";
import { BosDurum } from "../../ui/kit/empty";
import { AramaSimgesi } from "../../ui/kit/icons";
import { Bildirim } from "../../ui/kit/toast";
import { useI18n } from "../locale-provider";
import { CharacterCard, matchesQuery } from "./character-library";

/** Son kartın üç kişi çizimi (05): yan, ön, yan. */
function People() {
  const side = <><path d="M22 22a12 12 0 0 1 23-4l5 7-4 2v5q-2 4-9 3A12 12 0 0 1 22 22z" /><path d="M16 64c0-17 6-26 16-26 9 0 13 9 13 26z" /></>;
  return (
    <span aria-hidden="true" className="flex gap-1">
      <svg width="48" height="48" viewBox="0 0 64 64" fill="#55555e"><g transform="matrix(-1 0 0 1 64 0)">{side}</g></svg>
      <svg width="48" height="48" viewBox="0 0 64 64" fill="#8a8a95"><circle cx="32" cy="22" r="12" /><path d="M10 64c1-18 9-26 22-26s21 8 22 26z" /></svg>
      <svg width="48" height="48" viewBox="0 0 64 64" fill="#55555e">{side}</svg>
    </span>
  );
}

export interface RejectedEntry {
  id: string;
  name: string;
  href: string;
  picture: string;
  reason: string;
}

/** Kalite kontrolünden geçemeyen çizimler: küçük bir sıra; dokununca çizimin sayfası açılır. */
function Rejected({ entries }: { entries: readonly RejectedEntry[] }) {
  const { t } = useI18n();
  if (!entries.length) return null;
  return (
    <section data-part="reddedilen-cizimler" aria-labelledby="rejected-drawings" className="flex flex-col gap-2">
      <h2 id="rejected-drawings" className="text-[15px]/[22px] font-semibold">{t("characters.lib.rejected", { n: String(entries.length) })}</h2>
      <ul className="flex gap-3 overflow-x-auto pb-1">
        {entries.map((entry) => (
          <li key={entry.id} className="flex-none">
            <Link href={entry.href} className="kit-focus flex w-[280px] items-center gap-3 rounded-2xl border border-kit-line bg-kit-card p-2.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={entry.picture} alt="" className="size-14 flex-none rounded-lg bg-white object-contain" />
              <span className="min-w-0">
                <span className="block truncate font-medium" title={entry.name}>{entry.name}</span>
                <span className="line-clamp-2 text-kit-small text-kit-soft">{entry.reason}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Karakterler ekranı (05): yalnız kütüphane. Arama, "Yeni karakter" ve her karakter için tek kart; son kart yeni karakter kurar.
 * Oluşturma formları bu sayfada değildir: kurma akışı `newCharacterHref` ile araç ekranında açılır.
 */
export function CharactersView({ characters, rejected = [] }: { characters: readonly CharacterEntry[]; rejected?: readonly RejectedEntry[] }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<string>();
  const lock = useRef(false);
  const [toast, setToast] = useState<{ text: string; id: number }>();
  const shown = useMemo(() => characters.filter((entry) => matchesQuery(entry, query, t, locale)), [characters, query, t, locale]);
  const shownRejected = rejected.filter((entry) => entry.name.toLocaleLowerCase(locale).includes(query.trim().toLocaleLowerCase(locale)));

  // "Devam et": yarım kalan işi aynı girdiyle sürdürür; tıklama başına tek istek.
  async function resume(entry: CharacterEntry) {
    const work = entry.summary.work!;
    if (lock.current) return;
    lock.current = true;
    setBusy(entry.id);
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(work.projectId)}/works`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ workId: work.id }) });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || String(response.status));
      }
      router.refresh();
    } catch (error) {
      setToast((old) => ({ text: t("characters.lib.resumeFailed", { reason: (error as Error).message }), id: (old?.id ?? 0) + 1 }));
    } finally {
      lock.current = false;
      setBusy(undefined);
    }
  }

  return (
    <div data-part="karakterler" className="mx-auto flex w-full max-w-[1240px] flex-col gap-6 text-kit text-kit-text sm:px-6">
      <div data-part="karakter-basligi" className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="flex-[1_1_300px]">
          <h1 data-part="baslik" className="text-kit-title font-semibold tracking-[-0.02em]">{t("characters.lib.title")}</h1>
          <p className="text-[15px]/[22px] text-kit-soft">{t("characters.lib.sub")}</p>
        </div>
        <div className="relative min-w-[200px] flex-[0_1_280px]">
          <span className="pointer-events-none absolute top-[13px] left-3 text-kit-soft"><AramaSimgesi /></span>
          <input data-part="arama" type="search" aria-label={t("characters.lib.search")} placeholder={t("characters.lib.search")} value={query} onChange={(event) => setQuery(event.target.value)} className="kit-focus box-border min-h-11 w-full rounded-xl border border-kit-line bg-kit-card pr-3 pl-10 text-kit-text placeholder:text-kit-dim" />
        </div>
        <Dugme look="primary" href={newCharacterHref()} part="yeni-karakter">{t("characters.lib.new")}</Dugme>
      </div>
      <Rejected entries={shownRejected} />
      {query.trim() && !shown.length && !shownRejected.length && <BosDurum text={t("characters.lib.noMatch")} />}
      {!characters.length && <p className="text-kit-soft">{t("characters.lib.empty")}</p>}
      <div data-part="karakter-kartlari" className="grid grid-cols-[repeat(auto-fill,minmax(270px,1fr))] gap-[18px]">
        {shown.map((entry) => <CharacterCard key={entry.id} entry={entry} busy={busy === entry.id} onResume={(item) => void resume(item)} />)}
        <Link href={newCharacterHref()} data-part="yeni-karakter-karti" className="kit-focus box-border flex min-h-[260px] flex-col items-center justify-center gap-3.5 rounded-2xl border border-dashed border-kit-dashed p-6 text-center">
          <People />
          <span>
            <span className="block text-[17px]/[25px] font-semibold">{t("characters.lib.newCard")}</span>
            <span className="text-kit-soft">{t("characters.lib.newCardHint")}</span>
          </span>
        </Link>
      </div>
      <Bildirim text={toast?.text} id={toast?.id} onClose={() => setToast(undefined)} />
    </div>
  );
}
