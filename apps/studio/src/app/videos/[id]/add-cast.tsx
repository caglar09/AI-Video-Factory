"use client";

import { useState } from "react";
import { CAST_ADD_KINDS, CAST_DESCRIPTION_MAX, CAST_NAME_MAX, scenesNaming, type CastAddKind } from "@ys/core/cast";
import type { EpisodeResponse } from "../../../lib/types";
import { Dugme } from "../../../ui/kit/button";
import { Secenek } from "../../../ui/kit/choice-group";
import { Pencere } from "../../../ui/kit/dialog";
import { SecimKutusu } from "../../../ui/kit/select-box";
import { MetinKutusu } from "../../../ui/kit/text-field";
import { useI18n } from "../../locale-provider";
import type { Act } from "../../episodes/[id]/parts";

type Kind = CastAddKind | "saved";

/** Kadroda henüz olmayan kayıtlı karakterler: çizgide kütüphane çizimi, gerçekçide kullanılabilir kimlik kartı. Konsept varken çağrılır. */
export function savedChoices(data: EpisodeResponse, vector: boolean): { value: string; name: string }[] {
  const { state } = data;
  if (vector) {
    const taken = new Set(Object.values(state.concept!.selected).map((ref) => ref.key));
    return data.library.filter((item) => !taken.has(item.key)).map((item) => ({ value: item.key, name: item.name }));
  }
  const taken = new Set(Object.values(state.cardCast ?? {}));
  return (data.castCards?.options ?? []).filter((item) => !taken.has(item.id)).map((item) => ({ value: item.id, name: item.name }));
}

/** "Eksik bir şey ekle" penceresi (ekran 09): kişi, yer, eşya ya da kayıtlı karakter. */
export function AddCast({ data, vector, busy, act, onClose }: { data: EpisodeResponse; vector: boolean; busy: boolean; act: Act; onClose: () => void }) {
  const { t } = useI18n();
  const [kind, setKind] = useState<Kind>("person");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [saved, setSaved] = useState("");
  /** Senaryoda geçmeyen ad için "yine de ekleyeyim mi?" sorusu açık. */
  const [asked, setAsked] = useState(false);
  const choices = savedChoices(data, vector);
  const picked = choices.find((choice) => choice.value === saved);
  const addedName = kind === "saved" ? picked?.name ?? "" : name.trim();
  const ready = kind === "saved" ? Boolean(picked) : Boolean(addedName && description.trim());

  const submit = async () => {
    if (!asked && scenesNaming(data.state.script!.scenes, addedName).length === 0) return setAsked(true);
    const action = kind === "saved"
      ? { type: "add-cast", kind: "character", ...(vector ? { key: saved } : { characterId: saved }) }
      : { type: "add-cast", kind, name: addedName, description: description.trim() };
    if (await act(action)) onClose();
  };
  const edit = <T,>(set: (value: T) => void) => (value: T) => { setAsked(false); set(value); };

  return (
    <Pencere open title={t("cast.add")} onClose={onClose} part="ekle-penceresi">
      <form className="flex flex-col gap-4" onSubmit={(event) => { event.preventDefault(); if (ready && !busy) void submit(); }}>
        <Secenek<Kind>
          label={t("cast.add.kind")}
          columns={2}
          value={kind}
          onChange={edit(setKind)}
          options={[
            ...CAST_ADD_KINDS.map((value) => ({ value, label: t(`cast.${value}`) })),
            { value: "saved", label: t("cast.add.saved") },
          ]}
        />
        {kind === "saved" ? (
          choices.length ? (
            <SecimKutusu label={t("cast.add.pickSaved")} value={saved} onChange={edit(setSaved)}>
              <option value="">{t("cast.add.choose")}</option>
              {choices.map((choice) => <option key={choice.value} value={choice.value}>{choice.name}</option>)}
            </SecimKutusu>
          ) : <p className="text-kit-soft">{t("cast.add.noSaved")}</p>
        ) : (
          <>
            <MetinKutusu label={t("cast.add.name")} value={name} onChange={edit((value: string) => setName(value.slice(0, CAST_NAME_MAX)))} autofocus />
            <MetinKutusu label={t("cast.add.description")} hint={t("cast.add.descriptionHint")} value={description} onChange={edit((value: string) => setDescription(value.slice(0, CAST_DESCRIPTION_MAX)))} />
          </>
        )}
        {asked && <p role="alert">{t("cast.add.notInScript", { name: addedName })}</p>}
        <div className="flex flex-wrap gap-2">
          <Dugme look="primary" size={44} type="submit" busy={busy} disabled={!ready}>{t(asked ? "cast.add.anyway" : "cast.add.submit")}</Dugme>
          <Dugme look="ghost" size={44} onClick={onClose}>{t("cast.add.back")}</Dugme>
        </div>
      </form>
    </Pencere>
  );
}
