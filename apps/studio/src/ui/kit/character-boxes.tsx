"use client";

import { useId } from "react";
import { useI18n } from "../../app/locale-provider";
import { TikSimgesi, YildizSimgesi } from "./icons";

/** drawn: yalnız çizgi videoda (fotoğraf görünümü yok). ready: kullanıma hazır. incomplete: yalnız önden görünümü var, uyarıyla seçilir. preparing: ilk resmi çiziliyor. failed: kurulamadı. */
export type CharacterBoxState = "ready" | "incomplete" | "preparing" | "failed" | "drawn";
export interface CharacterBox { id: string; name: string; image?: string; state: CharacterBoxState }

const BOX = "kit-focus flex w-[76px] cursor-pointer flex-col items-center gap-1.5 rounded-xl text-center text-kit-tiny aria-disabled:cursor-not-allowed aria-disabled:opacity-40";

/** Yalnız çizimi olan karakter fotoğraf ya da oyun varlığında kullanılamaz: nedeni ve fotoğraf görünümü adımının bağlantısı. */
export function PhotoLookNeeded({ name, onOpen }: { name: string; onOpen: () => void }) {
  const { t } = useI18n();
  return (
    <>
      {t("common.characters.needPhotoLook", { name })}{" "}
      <button type="button" onClick={onOpen} className="kit-focus cursor-pointer rounded font-medium text-kit-accent hover:underline">{t("common.characters.photoLook")}</button>
    </>
  );
}

/**
 * Karakter seçimi. max 1 ise yeni seçim eskisinin yerine geçer; daha fazlaysa sınır dolunca kalanlar kapanır.
 * onComplete, eksik ya da hatalı seçili karakterin kurma ekranını açar. `auto` verilirse seçimi boşaltan kutu ("Senaryo
 * seçsin") çıkar; kimse seçili değilken o seçilidir.
 */
export function KarakterKutulari({ characters, value, max, use, auto, onChange, onNew, onComplete, part }: {
  characters: readonly CharacterBox[];
  value: readonly string[];
  max: number;
  /** Uyarının dili: videoda "çekimler", ötekilerde "resimler". */
  use: "video" | "photo" | "game-asset";
  auto?: string;
  onChange: (ids: string[]) => void;
  onNew: () => void;
  onComplete: (id: string) => void;
  part?: string;
}) {
  const { t } = useI18n();
  const noteId = useId();
  const full = max > 1 && value.length >= max;
  const toggle = (id: string) => {
    if (value.includes(id)) onChange(value.filter((other) => other !== id));
    else if (max === 1) onChange([id]);
    else if (!full) onChange([...value, id]);
  };
  const flagged = characters.filter((c) => value.includes(c.id) && (c.state === "incomplete" || c.state === "failed" || c.state === "drawn"));
  const stateText = { ready: undefined, incomplete: t("common.characters.incomplete"), preparing: t("common.characters.preparing"), failed: t("common.characters.failed"), drawn: t("common.characters.drawn") };
  return (
    <div data-part={part} className="flex flex-col gap-2.5 text-kit text-kit-text">
      <div role="group" aria-label={t("common.characters")} aria-describedby={full ? noteId : undefined} className="flex flex-wrap gap-3">
        {characters.map((character) => {
          const on = value.includes(character.id);
          const state = stateText[character.state];
          const border = on ? "border-2 border-kit-accent" : character.state === "failed" ? "border border-kit-red" : "border border-kit-line";
          return (
            <button key={character.id} type="button" aria-pressed={on} aria-disabled={(full && !on) || undefined} onClick={() => toggle(character.id)} className={`${BOX} ${on ? "text-kit-text" : "text-kit-soft hover:text-kit-text"}`}>
              <span className="relative size-16">
                {character.image
                  ? <img src={character.image} alt="" className={`size-16 rounded-2xl object-cover object-top ${border} ${character.state === "preparing" ? "opacity-50" : ""}`} />
                  : <span aria-hidden="true" className={`flex size-16 items-center justify-center rounded-2xl bg-kit-field text-kit-panel text-kit-soft ${border}`}>{character.name.slice(0, 1)}</span>}
                {on && <span aria-hidden="true" className="absolute -top-[5px] -right-[5px] flex size-5 items-center justify-center rounded-full bg-kit-accent text-kit-on-accent"><TikSimgesi size={12} /></span>}
              </span>
              <span className="w-full break-words">{character.name}</span>
              {state && <span className={character.state === "failed" ? "text-kit-red" : "text-kit-soft"}>{state}</span>}
            </button>
          );
        })}
        {auto && (
          <button type="button" aria-pressed={value.length === 0} onClick={() => onChange([])} className={`${BOX} ${value.length === 0 ? "text-kit-text" : "text-kit-soft hover:text-kit-text"}`}>
            <span aria-hidden="true" className={`flex size-16 items-center justify-center rounded-2xl ${value.length === 0 ? "border-2 border-kit-accent text-kit-accent" : "border border-dashed border-kit-dashed"}`}><YildizSimgesi /></span>
            {auto}
          </button>
        )}
        <button type="button" onClick={onNew} className={`${BOX} text-kit-soft hover:text-kit-text`}>
          <span aria-hidden="true" className="flex size-16 items-center justify-center rounded-2xl border border-dashed border-kit-dashed text-2xl/none">+</span>
          {t("common.characters.new")}
        </button>
      </div>
      {full && <p id={noteId} className="text-kit-small text-kit-soft">{t("common.characters.max", { n: max })}</p>}
      {flagged.map((character) => {
        const failed = character.state === "failed";
        const note = failed ? "common.characters.failedNote" : character.state === "drawn" ? "common.characters.drawnNote" : use === "video" ? "common.characters.frontOnlyVideo" : "common.characters.frontOnly";
        return (
          <p key={character.id} className="text-kit-small text-kit-soft">
            {t(note, { name: character.name })}{" "}
            <button type="button" onClick={() => onComplete(character.id)} className="kit-focus cursor-pointer rounded font-medium text-kit-accent hover:underline">
              {t(failed ? "common.characters.whyFailed" : character.state === "drawn" ? "common.characters.photoLook" : "common.characters.complete")}
            </button>
          </p>
        );
      })}
    </div>
  );
}
