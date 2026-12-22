"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { LibraryCharacter } from "@ys/pipeline/light";
import { useI18n } from "../locale-provider";
import { CharacterBank, type BankDraft, type BankJob } from "./character-bank";
import { CharacterStudio } from "./character-studio";

/**
 * Yeni karakter oluşturma. `collapsible`: Karakterler sayfasında form "Yeni karakter" düğmesinin arkasındadır
 * (sayfa yalnız kütüphane olur). Gerçekçi görünüm kaydı oluşunca karakterin kendi sayfası açılır; üretim ve onay orada.
 */
export function CharacterCreate({ initial, series, initialJob, initialInput, initialProjectId, collapsible = false, defaultOpen = false, photoId, initialKind = "identity", bankDraft }: { initial: LibraryCharacter[]; series: string[]; initialJob: BankJob | null; initialInput?: Record<string, unknown>; initialProjectId?: string; collapsible?: boolean; defaultOpen?: boolean; photoId?: string; initialKind?: "identity" | "video"; bankDraft?: BankDraft }) {
  const { t } = useI18n();
  const router = useRouter();
  const [open, setOpen] = useState(!collapsible || defaultOpen);
  const [kind, setKind] = useState<"identity" | "video">(initialKind);
  if (!open) return <div><button type="button" className="btn-primary px-4 py-2" onClick={() => setOpen(true)}>{t("characters.new")}</button></div>;
  return <section className="grid gap-4">
    <div><h2 className="text-xl font-semibold">{t("characters.create")}</h2><p className="mt-1 text-sm text-muted">{t("characters.createHint")}</p></div>
    <div className="flex flex-wrap gap-2" role="group" aria-label={t("characters.createType")}>
      <button type="button" className={kind === "identity" ? "btn-primary px-3 py-2" : "btn px-3 py-2"} aria-pressed={kind === "identity"} onClick={() => setKind("identity")}>{t("characters.create.identity")}</button>
      <button type="button" className={kind === "video" ? "btn-primary px-3 py-2" : "btn px-3 py-2"} aria-pressed={kind === "video"} onClick={() => setKind("video")}>{t("characters.create.video")}</button>
    </div>
    {kind === "identity"
      ? <CharacterStudio hideList={!initialInput?.characterId} initialInput={initialInput} initialProjectId={initialProjectId} photoId={photoId} onCreated={(id, referenceFailed) => router.push(`/characters/${encodeURIComponent(id)}${referenceFailed ? "?referenceFailed=1" : ""}`)} />
      : <>{photoId && <p role="status" className="text-xs text-muted">{t("characters.photoNeedsRealistic")}</p>}<CharacterBank initial={initial} series={series} initialJob={initialJob} hideList draft={bankDraft} /></>}
  </section>;
}
