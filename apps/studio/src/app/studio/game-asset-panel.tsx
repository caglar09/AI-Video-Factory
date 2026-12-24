"use client";

import { STYLE_AUTO, STYLE_CUSTOM, stylePackOf } from "@ys/core/styles";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useI18n } from "../locale-provider";
import { useDraft, withPickedCharacter } from "../../lib/drafts";
import { limitOf } from "../../lib/limit";
import { withReturn } from "../../lib/return-to";
import { characterHref, toolHref } from "../../lib/routes";
import { GelismisBolum } from "../../ui/kit/advanced";
import { KarakterKutulari, PhotoLookNeeded } from "../../ui/kit/character-boxes";
import { Secenek } from "../../ui/kit/choice-group";
import type { Failure } from "../../ui/kit/failure-line";
import { KapatSimgesi } from "../../ui/kit/icons";
import { ModelSecici } from "../../ui/kit/model-select";
import { StilPenceresi, type CustomStyleOption } from "../../ui/kit/style-picker";
import { AracPaneli } from "../../ui/kit/tool-panel";
import { characterStyleOf, Alan, FIELD, postJson, SinirAlani, useEstimate, refsSentence } from "./panel-common";
import type { StartedWork } from "./photo-panel";
import type { GameAssetPrefill, GameAssetValues, StudioCharacter, StudioProject } from "./types";

/** Kodun sınırları (`GameAssetInput`): en çok 30 resim, 4 karakter. */
export const GAME_MAX_COUNT = 30;
const GAME_MAX_CHARACTERS = 4;
const NAME_MAX = 120;
/** Stil çipleri; geri kalanı "Hepsi" penceresinde. */
const QUICK_STYLES = ["pixel", "watercolor", "comic-pop"] as const;
const TYPES = ["icon", "item", "tile", "ui"] as const;

const namesOf = (values: GameAssetValues) => values.names.map((name) => name.trim()).filter(Boolean);
/** Üretilecek resim sayısı: her öğeden `perItem` tane (adlar sırayla döner). */
export const gameCount = (values: GameAssetValues) => namesOf(values).length * Math.max(1, Math.trunc(Number(values.perItem)) || 1);
const packOf = (style: string) => (style !== STYLE_AUTO && stylePackOf(style) ? style : undefined);
/** Boş ya da bozuk sayı alanı varsayılanı verir. */
const whole = (value: string, fallback: number) => (value.trim() && Number.isFinite(Number(value)) ? Math.trunc(Number(value)) : fallback);

/** İş girdisi: eski oyun varlığı formunun alanları. Serbest stil tarifi yazıldıysa stil çipinin yerine geçer. */
export function gameAssetInput(values: GameAssetValues, project: string | undefined) {
  const text = values.styleText.trim();
  const pack = packOf(values.style);
  const limit = limitOf(values.limit);
  return {
    projectId: project ?? "projesiz",
    assetType: values.assetType,
    names: namesOf(values),
    description: values.description.trim(),
    count: gameCount(values),
    atlasSize: whole(values.sheetSize, 2048),
    padding: whole(values.padding, 2),
    extrude: whole(values.extrude, 0),
    size: whole(values.size, 256),
    ...(text ? { styleDescription: text } : values.style === STYLE_CUSTOM && values.customStyleId ? { customStyleId: values.customStyleId } : pack ? { styleLockId: pack } : {}),
    ...(values.characterIds[0] ? { characterId: values.characterIds[0] } : {}),
    characterIds: values.characterIds,
    backgroundColor: values.background,
    ...(limit !== undefined ? { maxCostMicroUsd: Math.round(limit * 1_000_000) } : {}),
    ...(values.model ? { providerId: values.model } : {}),
    ...(values.model && values.backups.length ? { fallbackProviderIds: values.backups } : {}),
  };
}

export interface GameAssetPanelProps {
  project?: string;
  projects: readonly StudioProject[];
  characters: readonly StudioCharacter[];
  customs?: readonly CustomStyleOption[];
  prefill?: GameAssetPrefill;
  onPrefilled?: () => void;
  onStarted: (work: StartedWork) => void;
  onClose?: () => void;
}

/** Oyun varlığı paneli (04, §6.13): önde yalnız öğeler, tür ve stil; geri kalanı Gelişmiş'te. */
export function GameAssetPanel({ project, projects, characters, customs = [], prefill, onPrefilled, onStarted, onClose }: GameAssetPanelProps) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const current = projects.find((p) => p.id === project);
  const known = useMemo(() => new Set(characters.map((c) => c.id)), [characters]);
  const defaults = useMemo<GameAssetValues>(() => ({
    names: [],
    assetType: "icon",
    style: current?.defaultCustomStyleId ? STYLE_CUSTOM : current?.defaultStylePackId && stylePackOf(current.defaultStylePackId) ? current.defaultStylePackId : STYLE_AUTO,
    customStyleId: current?.defaultCustomStyleId ?? "",
    styleText: "",
    perItem: "1",
    characterIds: (current?.defaultCharacterIds ?? []).filter((id) => characters.some((c) => c.id === id && c.usable)).slice(0, GAME_MAX_CHARACTERS),
    background: "#ff00ff",
    description: "",
    size: "256",
    padding: "2",
    extrude: "0",
    sheetSize: "2048",
    limit: "",
    model: "",
    backups: [],
  }), [current, characters]);
  const draft = useDraft("game-asset", project, defaults);
  const values = draft.values;
  const set = (patch: Partial<GameAssetValues>) => draft.set(patch);

  const applied = useRef(false);
  useEffect(() => {
    if (!draft.ready || applied.current) return;
    applied.current = true;
    const fill = prefill?.values ?? {};
    let ids = fill.characterIds ?? values.characterIds;
    for (const pick of prefill?.picks ?? []) ids = withPickedCharacter(ids, pick, { max: GAME_MAX_CHARACTERS, known }).ids;
    if (prefill) {
      set({ ...fill, characterIds: ids });
      onPrefilled?.();
    }
  }, [draft.ready]);

  const selected = values.characterIds.filter((id) => known.has(id));
  const names = namesOf(values);
  const count = gameCount({ ...values, characterIds: selected });
  // Serbest stil tarifi de kullanıcının kendi seçimidir.
  const own = values.styleText.trim() ? undefined : characterStyleOf(values, defaults, characters, selected);
  const styled: GameAssetValues = own ? { ...values, ...own } : values;
  const pack = packOf(styled.style);

  const [entry, setEntry] = useState("");
  const add = (text: string) => {
    const fresh = text.split(/[,\r\n]+/).map((name) => name.trim().slice(0, NAME_MAX)).filter(Boolean);
    if (fresh.length) set({ names: [...names, ...fresh].slice(0, GAME_MAX_COUNT) });
    setEntry("");
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    add(entry);
  };

  const [styles, setStyles] = useState(false);
  const [createdStyles, setCreatedStyles] = useState<CustomStyleOption[]>([]);
  const chips = QUICK_STYLES.map((id) => stylePackOf(id)!);
  const extra = pack && !chips.some((chip) => chip.id === pack) ? stylePackOf(pack) : undefined;

  const estimate = useEstimate(count
    ? JSON.stringify({ kind: "game-asset", count, characterIds: selected, providerId: values.model, ...(values.model && values.backups.length ? { fallbackProviderIds: values.backups } : {}), agentModels: {} })
    : undefined);

  const broken = characters.find((c) => selected.includes(c.id) && !c.usable);
  const blocked = !names.length ? t("panels.game.needItems")
    : count > GAME_MAX_COUNT ? t("panels.game.tooMany", { n: count, max: GAME_MAX_COUNT })
      : !pack && !(styled.style === STYLE_CUSTOM && styled.customStyleId) && !values.styleText.trim() ? t("panels.game.needStyle")
        : broken ? broken.state === "drawn" ? <PhotoLookNeeded name={broken.name} onOpen={() => goComplete(broken.id)} /> : t("studio.photo.cantUse", { name: broken.name })
          : estimate.tooManyRefs ? refsSentence(estimate.tooManyRefs, t) : undefined;

  const [failure, setFailure] = useState<Failure>();
  const sending = useRef(false);
  async function submit() {
    if (sending.current || blocked) return;
    sending.current = true;
    setFailure(undefined);
    try {
      const sent = await postJson<{ work?: StartedWork }>(`/api/projects/${encodeURIComponent(project ?? "projesiz")}/works`, { kind: "game-asset", input: gameAssetInput({ ...styled, characterIds: selected }, project) });
      if (!sent.ok || !sent.body.work) {
        setFailure({ sentence: sent.body.error || t("panels.game.failed"), action: sent.status >= 500 ? "retry" : "wait" });
        return;
      }
      onStarted({ ...sent.body.work, title: new Intl.ListFormat(locale, { type: "conjunction" }).format(names.slice(0, 3)) });
    } catch {
      setFailure({ sentence: t("panels.game.failed"), action: "retry" });
    } finally {
      sending.current = false;
    }
  }

  const back = { target: { kind: "tool" as const, tool: "game-asset" as const }, ...(project ? { project } : {}) };
  const goComplete = (id: string) => router.push(withReturn(`${characterHref(id)}/build`, { ...back, pick: id }));
  const chip = (id: string, label: string) => (
    <button key={id} type="button" aria-pressed={styled.style === id && !values.styleText.trim()} onClick={() => set({ style: id, styleText: "", styleChosen: true })} className={`kit-focus min-h-11 cursor-pointer rounded-xl border px-3.5 ${styled.style === id && !values.styleText.trim() ? "border-kit-accent bg-kit-selected text-kit-accent" : "border-kit-line bg-kit-field text-kit-soft hover:text-kit-text"}`}>
      {label}
    </button>
  );

  return (
    <AracPaneli
      title={t("panels.game.title")}
      submitLabel={count ? t("panels.game.submit", { n: count }) : t("panels.game.submitNone")}
      onSubmit={submit}
      disabled={Boolean(blocked)}
      blocked={blocked}
      cost={estimate.cost}
      note={estimate.failed ? t("common.cost.failed") : estimate.missing && !estimate.tooManyRefs ? t("studio.photo.noService") : t("panels.game.note")}
      failure={failure}
      onFailureAction={() => submit()}
      draftUnsaved={draft.unsaved}
      staleDraft={draft.stale ? { onReload: draft.reload } : undefined}
      onClose={onClose}
    >
      <div data-part="ogeler" className="flex flex-col gap-2.5">
        <div className="flex justify-between gap-2">
          <label htmlFor="yeni-oge" className="font-medium">{t("panels.game.items")}</label>
          <span className="text-kit-soft">{t("panels.game.itemCount", { n: names.length })}</span>
        </div>
        {names.length > 0 && (
          <ul className="flex flex-wrap gap-2">
            {names.map((name, index) => (
              <li key={`${index}-${name}`} className="flex min-h-9 items-center gap-1 rounded-xl border border-kit-line bg-kit-field pr-1 pl-3">
                <span className="break-all">{name}</span>
                <button type="button" aria-label={t("panels.game.removeItem", { name })} onClick={() => set({ names: names.filter((_, i) => i !== index) })} className="kit-focus flex size-7 cursor-pointer items-center justify-center rounded-lg text-kit-soft hover:text-kit-text">
                  <KapatSimgesi />
                </button>
              </li>
            ))}
          </ul>
        )}
        <input
          id="yeni-oge"
          type="text"
          autoComplete="off"
          value={entry}
          placeholder={t("panels.game.newItem")}
          onChange={(event) => (event.target.value.includes(",") ? add(event.target.value) : setEntry(event.target.value))}
          onPaste={(event) => {
            const text = event.clipboardData.getData("text");
            if (!/[,\r\n]/.test(text)) return;
            event.preventDefault();
            add(`${entry}${text}`);
          }}
          onKeyDown={onKeyDown}
          onBlur={() => add(entry)}
          className={`${FIELD} min-h-11 py-2`}
        />
      </div>

      <div className="flex flex-col gap-2.5">
        <div className="font-medium">{t("panels.game.use")}</div>
        <Secenek label={t("panels.game.use")} value={values.assetType} onChange={(assetType) => set({ assetType })} options={TYPES.map((type) => ({ value: type, label: t(`panels.game.type.${type}`) }))} />
      </div>

      <div data-part="stil" className="flex flex-col gap-2.5">
        <div className="font-medium">{t("panels.game.style")}</div>
        <div role="group" aria-label={t("panels.game.style")} className="flex flex-wrap gap-2">
          {chips.map((item) => chip(item.id, item.name[locale]))}
          {extra && chip(extra.id, extra.name[locale])}
          <button type="button" onClick={() => setStyles(true)} className="kit-focus min-h-11 cursor-pointer rounded-xl border border-dashed border-kit-dashed px-3.5 text-kit-soft hover:text-kit-text">{t("panels.game.allStyles")}</button>
        </div>
        {styled.style === STYLE_CUSTOM && styled.customStyleId && <p className="text-kit-tiny text-kit-soft">{[...createdStyles, ...customs].find((style) => style.id === styled.customStyleId)?.name ?? t("tools.style.custom")}</p>}
        {own && <p className="text-kit-tiny text-kit-soft">{t("tools.style.fromCharacter")}</p>}
        {values.styleText.trim() && <p className="text-kit-tiny text-kit-soft">{t("panels.game.styleFromText")}</p>}
        <StilPenceresi open={styles} value={{ stylePack: styled.style, customStyleId: styled.customStyleId }} customs={[...createdStyles, ...customs.filter((style) => !createdStyles.some((item) => item.id === style.id))]} onCreated={(style) => { setCreatedStyles((list) => [style, ...list]); router.refresh(); }} onPick={(pick) => set({ style: pick.stylePack, customStyleId: pick.customStyleId ?? "", styleText: "", styleChosen: true })} onClose={() => setStyles(false)} />
      </div>

      <div className="flex flex-col gap-1">
        <div className="font-medium">{t("panels.game.result")}</div>
        <p className="text-kit-small text-kit-soft">{t("panels.game.resultText")}</p>
      </div>

      <GelismisBolum summary={values.model ? t("studio.photo.modelPicked", { name: values.model }) : t("studio.photo.modelAuto")} part="gelismis">
        <Alan label={t("panels.game.perItem")} value={values.perItem} onChange={(perItem) => set({ perItem })} />
        <div className="flex flex-col gap-2.5">
          <div className="font-medium">{t("panels.game.character")}</div>
          <KarakterKutulari
            characters={characters}
            value={selected}
            max={GAME_MAX_CHARACTERS}
            use="game-asset"
            onChange={(characterIds) => set({ characterIds })}
            onNew={() => router.push(withReturn(toolHref("character"), back))}
            onComplete={goComplete}
          />
        </div>
        <div className="flex items-center justify-between gap-3">
          <label htmlFor="zemin-rengi" className="font-medium">{t("panels.game.background")}</label>
          <input id="zemin-rengi" type="color" value={values.background} onChange={(event) => set({ background: event.target.value })} className="kit-focus h-11 w-16 cursor-pointer rounded-xl border border-kit-line bg-kit-field p-1" />
        </div>
        <Alan label={t("panels.game.description")} value={values.description} rows={3} maxLength={2000} onChange={(description) => set({ description })} />
        <Alan label={t("panels.game.styleText")} value={values.styleText} rows={3} hint={t("panels.game.styleTextHint")} onChange={(styleText) => set({ styleText })} />
        <ModelSecici capability={selected.length ? "i2i_multiref" : "t2i"} label={t("studio.photo.drawModel")} value={{ model: values.model, backups: values.backups }} onChange={(next) => set({ model: next.model, backups: next.backups })} hint={t("studio.photo.backupNote")} />
        <SinirAlani value={values.limit} onChange={(limit) => set({ limit })} services={estimate.unknown} />
        <fieldset className="m-0 flex flex-col gap-3 border-0 p-0">
          <legend className="mb-2 font-medium">{t("panels.game.layout")}</legend>
          <Alan label={t("panels.game.itemSize")} value={values.size} onChange={(size) => set({ size })} />
          <Alan label={t("panels.game.sheetSize")} value={values.sheetSize} hint={t("advanced.panels.game.sheetSize")} onChange={(sheetSize) => set({ sheetSize })} />
          <Alan label={t("panels.game.spacing")} value={values.padding} hint={t("advanced.panels.game.spacing")} onChange={(padding) => set({ padding })} />
          <Alan label={t("panels.game.edge")} value={values.extrude} hint={t("advanced.panels.game.edge")} onChange={(extrude) => set({ extrude })} />
        </fieldset>
      </GelismisBolum>
    </AracPaneli>
  );
}
