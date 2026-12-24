"use client";

import { CARD_EXPRESSIONS, CARD_POSES, type AgentRole, type ModelChoice } from "@ys/core";
import { STYLE_AUTO, STYLE_CUSTOM, stylePackOf } from "@ys/core/styles";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../locale-provider";
import { useDraft } from "../../lib/drafts";
import type { MessageKey } from "../../lib/i18n";
import { limitOf } from "../../lib/limit";
import { returnHref, type ReturnRequest } from "../../lib/return-to";
import { GelismisBolum } from "../../ui/kit/advanced";
import { Dugme } from "../../ui/kit/button";
import { Secenek } from "../../ui/kit/choice-group";
import type { Failure } from "../../ui/kit/failure-line";
import { ModelSecici } from "../../ui/kit/model-select";
import { ReferansAlani, refItemOf } from "../../ui/kit/reference-drop";
import { SecimKutusu } from "../../ui/kit/select-box";
import { StilSatiri, type CustomStyleOption } from "../../ui/kit/style-picker";
import { Anahtar } from "../../ui/kit/switch";
import { AracPaneli } from "../../ui/kit/tool-panel";
import { Alan, postJson, SinirAlani, useEstimate, isProjectStyle } from "./panel-common";
import { slotName } from "../../lib/character-steps";
import type { StartedWork } from "./photo-panel";
import type { CharacterPrefill, CharacterValues, StudioProject } from "./types";

/** Örnek fotoğraf en çok altı (§4.4). */
export const CHARACTER_MAX_REFS = 6;
const ANGLES = ["right", "left", "back"];
/** Önden görünüm ana resimdir; "tam set" onunla birlikte on iki resimdir (§7.4). */
export const FULL_SLOTS = [...ANGLES, ...CARD_EXPRESSIONS.map((_, i) => `expression-${i + 1}`), ...CARD_POSES.map((_, i) => `pose-${i + 1}`)];
const LINES = ["outline", "flat", "sketch", "ink"] as const;

/** Kutu adları kurma ekranlarıyla ortaktır. */
export { slotName };

export const characterSlots = (values: Pick<CharacterValues, "set" | "slots">): string[] =>
  values.set === "full" ? [...FULL_SLOTS] : values.set === "angles" ? [...ANGLES] : FULL_SLOTS.filter((slot) => values.slots.includes(slot));

/** Ad gerçek kişiye benziyor mu: büyük harfle başlayan iki ya da daha çok sözcük. */
export const looksLikePerson = (name: string) => {
  const words = name.trim().split(/\s+/);
  return words.length > 1 && words.every((word) => /^\p{Lu}/u.test(word));
};

const refIds = (values: CharacterValues) => values.refs.flatMap((item) => refItemOf(item)?.id ?? []);
const packOf = (style: string) => (style !== STYLE_AUTO && stylePackOf(style) ? style : undefined);
const split = (text: string) => text.split(",").map((part) => part.trim()).filter(Boolean);

/** Karakter kaydı (`POST /api/characters/studio`): eski formun alanları, stil ve örnek fotoğraflar. */
export function characterRecord(values: CharacterValues) {
  const style = packOf(values.style);
  const refs = refIds(values);
  return {
    name: values.name.trim(),
    description: values.description.trim(),
    distinctive: split(values.distinctive),
    ...(refs.length ? { referenceItemIds: refs } : {}),
    ...(style ? { stylePack: style } : {}),
    ...(values.style === STYLE_CUSTOM && values.customStyleId ? { customStyleId: values.customStyleId } : {}),
  };
}

/** Görünüm işinin girdisi. `slots` her zaman gider: iş ana resimde durur, adaylar iş kartında seçilir (F6). */
export function characterWorkInput(values: CharacterValues, characterId: string) {
  const style = packOf(values.style);
  const agentModels: Partial<Record<AgentRole, ModelChoice>> = {
    ...(values.gateModel ? { "asset-gate": values.gateModel as ModelChoice } : {}),
    ...(values.guessModel ? { "asset-guess": values.guessModel as ModelChoice } : {}),
  };
  const limit = limitOf(values.limit);
  return {
    characterId,
    slots: characterSlots(values),
    ...(style ? { stylePackId: style } : {}),
    ...(values.style === STYLE_CUSTOM && values.customStyleId ? { customStyleId: values.customStyleId } : {}),
    ...(limit !== undefined ? { budgetUsd: limit } : {}),
    ...(values.model ? { providerId: values.model } : {}),
    ...(values.model && values.backups.length ? { fallbackProviderIds: values.backups } : {}),
    ...(Object.keys(agentModels).length ? { agentModels } : {}),
  };
}

/** Çizgi video çizimi (`POST /api/characters`, CLI `bank add` ile aynı kayıt). `characterId`: aynı kişinin fotoğraf kaydı. */
export function characterDrawing(values: CharacterValues, characterId?: string) {
  const agentModels: Partial<Record<AgentRole, ModelChoice>> = {
    ...(values.planModel ? { "asset-planner": values.planModel as ModelChoice } : {}),
    // Seçilen model kapının kusur listesiyle yapılan yeniden çizimlere de geçer (ayrı rol; 25 Ara).
    ...(values.drawModel ? { "vector-designer:character": values.drawModel as ModelChoice, "vector-designer:redraw": values.drawModel as ModelChoice } : {}),
    ...(values.gateModel ? { "asset-gate": values.gateModel as ModelChoice } : {}),
    ...(values.guessModel ? { "asset-guess": values.guessModel as ModelChoice } : {}),
  };
  return {
    name: values.name.trim(),
    description: [values.description.trim(), ...split(values.distinctive)].filter(Boolean).join(". "),
    role: values.role.trim(),
    pack: packOf(values.style),
    ...(values.lineStyle ? { lineStyle: values.lineStyle } : {}),
    reference: values.reference.trim(),
    ...(characterId ? { characterId } : {}),
    ...(Object.keys(agentModels).length ? { agentModels } : {}),
    // Çizgi çiziminde fotoğraflar yalnız esin olur; sunucu kimlikleri galeriden çözer.
    ...(refIds(values).length ? { exampleItemIds: refIds(values) } : {}),
  };
}

export interface CharacterPanelProps {
  project?: string;
  projects: readonly StudioProject[];
  customs?: readonly CustomStyleOption[];
  prefill?: CharacterPrefill;
  onPrefilled?: () => void;
  onStarted: (work: StartedWork) => void;
  onClose?: () => void;
}

/** Karakter paneli (04, §6.7): ad, tarif, örnek fotoğraf, görünüm seti, stil ve kullanım yeri. */
export function CharacterPanel({ project, projects, customs, prefill, onPrefilled, onStarted, onClose }: CharacterPanelProps) {
  const { t } = useI18n();
  const router = useRouter();
  const current = projects.find((p) => p.id === project);
  const defaults = useMemo<CharacterValues>(() => ({
    name: "",
    description: "",
    distinctive: "",
    refs: [],
    set: "full",
    slots: [...FULL_SLOTS],
    style: current?.defaultCustomStyleId ? STYLE_CUSTOM : current?.defaultStylePackId && stylePackOf(current.defaultStylePackId) ? current.defaultStylePackId : STYLE_AUTO,
    customStyleId: current?.defaultCustomStyleId ?? "",
    photo: true,
    drawn: false,
    role: "",
    reference: "",
    lineStyle: "",
    limit: "",
    model: "",
    backups: [],
    gateModel: "",
    guessModel: "",
    planModel: "",
    drawModel: "",
  }), [current]);
  const draft = useDraft("character", project, defaults);
  const values = draft.values;
  const set = (patch: Partial<CharacterValues>) => draft.set(patch, patch.refs ? patch.refs.map((item) => item.id) : undefined);

  // Adresle gelen dolgu bir kez yazılır. Dönüş isteği (§7.8) panel açık kaldıkça durur: kurulan karakter oraya döner.
  const back = useRef<ReturnRequest | undefined>(undefined);
  // Önceki işin kaydı: kayıt alanları aynı kaldıkça yeni karakter açılmaz.
  const reuse = useRef<{ id: string; key: string } | undefined>(undefined);
  const applied = useRef(false);
  useEffect(() => {
    if (!draft.ready || applied.current) return;
    applied.current = true;
    if (!prefill) return;
    back.current = prefill.returnTo;
    if (prefill.characterId) reuse.current = { id: prefill.characterId, key: JSON.stringify(characterRecord({ ...defaults, ...prefill.values })) };
    if (prefill.values) set(prefill.values);
    onPrefilled?.();
  }, [draft.ready]);

  // "Gerçek kişi" denmişse aranacak ad, adla birlikte değişir.
  const setName = (name: string) => set({ name, ...(values.reference && values.reference === values.name.trim() ? { reference: looksLikePerson(name) ? name.trim() : "" } : {}) });
  const refs = values.refs.flatMap((item) => refItemOf(item) ?? []);
  const slots = characterSlots(values);
  const style = packOf(values.style);
  const estimate = useEstimate(values.photo
    ? JSON.stringify({ kind: "character", slots, referenceItemIds: refIds(values), providerId: values.model, ...(values.model && values.backups.length ? { fallbackProviderIds: values.backups } : {}), agentModels: {} })
    : undefined);

  const blocked = !values.name.trim() ? t("panels.character.needName")
    : !values.photo && !values.drawn ? t("panels.character.needUse")
      : values.photo && !values.description.trim() && !refs.length ? t("panels.character.needLook")
        : values.drawn && !values.description.trim() ? t("panels.character.needDrawnLook")
          : values.drawn && !style ? t(values.style === STYLE_CUSTOM ? "panels.character.customDrawn" : "panels.character.needStyle") : undefined;

  const [failure, setFailure] = useState<Failure>();
  const [notice, setNotice] = useState("");
  const [choosing, setChoosing] = useState(false);
  const sending = useRef(false);
  // Yarıda kalan gönderimde biten adım, kendi girdisi değişmedikçe yinelenmez (ikinci kayıt ya da ücretli iş açılmaz).
  const progress = useRef<{ record?: { key: string; id: string }; work?: string; drawn?: string }>({});

  async function submit() {
    if (sending.current || blocked) return;
    sending.current = true;
    setFailure(undefined);
    setNotice("");
    const step = progress.current;
    const recordKey = JSON.stringify(characterRecord(values));
    let characterId = [reuse.current, step.record].find((made) => made?.key === recordKey)?.id;
    const fail = (sent: { status: number; body: { error?: string } }) => setFailure({ sentence: sent.body.error || t("panels.character.failed"), action: sent.status >= 500 ? "retry" : "wait" });
    try {
      if (values.photo && !characterId) {
        const sent = await postJson<{ character?: { id: string } }>("/api/characters/studio", characterRecord(values));
        if (!sent.ok || !sent.body.character) return fail(sent);
        characterId = sent.body.character.id;
        step.record = { key: recordKey, id: characterId };
      }
      if (values.photo) {
        const input = characterWorkInput(values, characterId!);
        const workKey = JSON.stringify([project, input]);
        if (step.work !== workKey) {
          const sent = await postJson<{ work?: StartedWork }>(`/api/projects/${encodeURIComponent(project ?? "projesiz")}/works`, { kind: "character", input });
          if (!sent.ok || !sent.body.work) return fail(sent);
          step.work = workKey;
          onStarted({ ...sent.body.work, title: values.name.trim() });
        }
      }
      if (values.drawn) {
        const body = characterDrawing(values, characterId);
        const drawnKey = JSON.stringify(body);
        /* v8 ignore else -- çizim adımından sonra hata verebilecek bir adım yoktur (ilerleme dönüşten önce sıfırlanır); koruma ileride eklenecek adımlar içindir. */
        if (step.drawn !== drawnKey) {
          const sent = await postJson("/api/characters", body);
          if (!sent.ok) return fail(sent);
          step.drawn = drawnKey;
        }
      }
      progress.current = {};
      draft.clear();
      if (back.current) router.push(returnHref(back.current, characterId));
      else if (!values.photo) setNotice(t("panels.character.drawingStarted", { name: values.name.trim() }));
    } catch {
      setFailure({ sentence: t("panels.character.failed"), action: "retry" });
    } finally {
      sending.current = false;
    }
  }

  const toggleSlot = (slot: string) => set({ slots: values.slots.includes(slot) ? values.slots.filter((s) => s !== slot) : [...values.slots, slot] });
  const setLabel = t(values.set === "full" ? "panels.character.setFull" : values.set === "angles" ? "panels.character.setAngles" : "panels.character.setCustom", { n: slots.length + 1 });

  return (
    <AracPaneli
      title={t("panels.character.title")}
      submitLabel={t("panels.character.submit")}
      onSubmit={submit}
      disabled={Boolean(blocked)}
      blocked={blocked}
      cost={estimate.cost}
      note={values.photo ? (estimate.failed ? t("common.cost.failed") : estimate.missing ? t("studio.photo.noService") : t("panels.character.note")) : t("panels.character.drawnNote")}
      failure={failure}
      onFailureAction={() => submit()}
      draftUnsaved={draft.unsaved}
      staleDraft={draft.stale ? { onReload: draft.reload } : undefined}
      onClose={onClose}
    >
      <Alan label={t("panels.character.name")} value={values.name} maxLength={80} onChange={setName} part="ad" />
      {values.drawn && looksLikePerson(values.name) && (
        <Anahtar checked={values.reference === values.name.trim()} label={t("panels.character.realPerson")} hint={t("panels.character.realPersonHint")} onChange={(real) => set({ reference: real ? values.name.trim() : "" })} />
      )}
      <Alan label={t("panels.character.look")} value={values.description} rows={4} maxLength={800} placeholder={t("panels.character.lookExample")} hint={refs.length ? t("panels.character.lookFromPhoto") : undefined} onChange={(description) => set({ description })} part="tarif" />
      <div className="flex flex-col gap-1.5">
        <ReferansAlani value={refs} max={CHARACTER_MAX_REFS} project={project} label={t("panels.character.photo")} onChange={(next) => set({ refs: next })} part="ornek-resim" />
        {(values.photo || !values.drawn) && <p className="text-kit-tiny text-kit-soft">{t("panels.character.photoHint")}</p>}
        {values.drawn && <p className="text-kit-tiny text-kit-soft">{t("drawing.examples")}</p>}
      </div>

      {values.photo && (
        <div className="flex flex-col gap-2.5">
          <div className="font-medium">{t("panels.character.views")}</div>
          <div className="flex items-center gap-3 rounded-[14px] bg-kit-field p-3">
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{setLabel}</span>
              <span className="block text-kit-tiny text-kit-soft">{t("panels.character.setSub", { n: slots.length })}</span>
            </span>
            <Dugme size={36} onClick={() => setChoosing(!choosing)}>{t(choosing ? "panels.character.done" : "panels.character.choose")}</Dugme>
          </div>
          {choosing && (
            <div className="flex flex-col gap-2.5">
              <Secenek
                label={t("panels.character.views")}
                value={values.set}
                onChange={(next) => set({ set: next, ...(next === "custom" ? { slots: characterSlots(values) } : {}) })}
                options={[
                  { value: "angles", label: t("panels.character.angles") },
                  { value: "full", label: t("panels.character.full") },
                  { value: "custom", label: t("panels.character.custom") },
                ]}
              />
              {values.set === "custom" && (
                <div role="group" aria-label={t("panels.character.custom")} className="grid grid-cols-2 gap-x-3">
                  {FULL_SLOTS.map((slot) => (
                    <label key={slot} className="flex min-h-9 cursor-pointer items-center gap-2 text-kit-small">
                      <input type="checkbox" checked={values.slots.includes(slot)} onChange={() => toggleSlot(slot)} className="kit-focus size-4" />
                      {t(slotName(slot))}
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <StilSatiri
        value={{ stylePack: values.style, customStyleId: values.customStyleId }}
        customs={customs}
        onCreated={() => router.refresh()}
        onChange={(pick) => set({ style: pick.stylePack, customStyleId: pick.customStyleId ?? "" })}
        allowNone
        noneKind="none"
        characterUse={values.drawn ? "drawing" : "photo"}
        hint={isProjectStyle(current, values.style, values.customStyleId) ? t("tools.style.fromProject") : undefined}
      />

      <div className="flex flex-col gap-1">
        <div className="font-medium">{t("panels.character.where")}</div>
        <Anahtar checked={values.photo} label={t("panels.character.forPhoto")} onChange={(photo) => set({ photo })} />
        <Anahtar checked={values.drawn} label={t("panels.character.forDrawn")} hint={t("panels.character.forDrawnHint")} onChange={(drawn) => set({ drawn })} />
        {notice && <p role="status" className="text-kit-small text-kit-soft">{notice}</p>}
      </div>

      <GelismisBolum summary={values.model ? t("studio.photo.modelPicked", { name: values.model }) : t("studio.photo.modelAuto")} part="gelismis">
        <Alan label={t("panels.character.distinctive")} value={values.distinctive} hint={t("panels.character.distinctiveHint")} onChange={(distinctive) => set({ distinctive })} />
        {values.photo && (
          <ModelSecici capability={refs.length ? "i2i_multiref" : "t2i"} label={t("studio.photo.drawModel")} value={{ model: values.model, backups: values.backups }} onChange={(next) => set({ model: next.model, backups: next.backups })} hint={t("studio.photo.backupNote")} />
        )}
        {values.drawn && (
          <>
            <Alan label={t("panels.character.role")} value={values.role} maxLength={80} placeholder={t("panels.character.roleExample")} onChange={(role) => set({ role })} />
            <Alan label={t("panels.character.reference")} value={values.reference} maxLength={200} hint={t("panels.character.referenceHint")} onChange={(reference) => set({ reference })} />
            <SecimKutusu label={t("panels.character.line")} value={values.lineStyle} onChange={(lineStyle) => set({ lineStyle })}>
              <option value="">{t("panels.character.lineFromStyle")}</option>
              {LINES.map((line) => <option key={line} value={line}>{t(`line.${line}` as MessageKey)}</option>)}
            </SecimKutusu>
          </>
        )}
        {/* Adım modelleri tek yerde; planlayan ve çizen yalnız çizgi görünümünde etkilidir. */}
        {values.drawn && (
          <>
            <ModelSecici role="asset-planner" backups={false} label={t("panels.character.planModel")} hint={t("panels.character.planModelHint", { task: t("task.drawing.name") })} value={{ model: values.planModel, backups: [] }} onChange={(next) => set({ planModel: next.model })} />
            <ModelSecici role="vector-designer:character" backups={false} label={t("panels.character.drawnModel")} hint={t("panels.character.drawnModelHint", { task: t("task.drawing.name") })} value={{ model: values.drawModel, backups: [] }} onChange={(next) => set({ drawModel: next.model })} />
          </>
        )}
        <ModelSecici role="asset-gate" backups={false} label={t("panels.character.gateModel")} hint={t("panels.character.gateModelHint", { task: t("task.asset-check.name") })} value={{ model: values.gateModel, backups: [] }} onChange={(next) => set({ gateModel: next.model })} />
        <ModelSecici role="asset-guess" backups={false} label={t("panels.character.guessModel")} hint={t("panels.character.guessModelHint", { task: t("task.asset-check.name") })} value={{ model: values.guessModel, backups: [] }} onChange={(next) => set({ guessModel: next.model })} />
        {values.photo && <SinirAlani value={values.limit} onChange={(limit) => set({ limit })} services={estimate.unknown} />}
      </GelismisBolum>
    </AracPaneli>
  );
}
