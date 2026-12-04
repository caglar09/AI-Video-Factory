"use client";

import { useState } from "react";
import type { LibraryCharacter } from "@ys/pipeline/light";
import { useI18n } from "../locale-provider";
import { CharacterBank, type BankJob } from "./character-bank";
import { CharacterStudio } from "./character-studio";

export function CharacterCreate({ initial, series, initialJob, initialInput, initialProjectId }: { initial: LibraryCharacter[]; series: string[]; initialJob: BankJob | null; initialInput?: Record<string, unknown>; initialProjectId?: string }) {
  const { t } = useI18n();
  const [kind, setKind] = useState<"identity" | "video">("identity");
  return <section className="grid gap-4">
    <div><h2 className="text-xl font-semibold">{t("characters.create")}</h2><p className="mt-1 text-sm text-muted">{t("characters.createHint")}</p></div>
    <div className="flex flex-wrap gap-2" role="group" aria-label={t("characters.createType")}>
      <button type="button" className={kind === "identity" ? "btn-primary px-3 py-2" : "btn px-3 py-2"} aria-pressed={kind === "identity"} onClick={() => setKind("identity")}>{t("characters.create.identity")}</button>
      <button type="button" className={kind === "video" ? "btn-primary px-3 py-2" : "btn px-3 py-2"} aria-pressed={kind === "video"} onClick={() => setKind("video")}>{t("characters.create.video")}</button>
    </div>
    {kind === "identity" ? <CharacterStudio hideList initialInput={initialInput} initialProjectId={initialProjectId} /> : <CharacterBank initial={initial} series={series} initialJob={initialJob} hideList />}
  </section>;
}
