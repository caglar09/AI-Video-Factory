"use client";

import { STYLE_AUTO, STYLE_CUSTOM, stylePackOf } from "@ys/core/styles";
import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../locale-provider";
import { useDraft } from "../../lib/drafts";
import { GelismisBolum } from "../../ui/kit/advanced";
import type { Failure } from "../../ui/kit/failure-line";
import { ModelSecici } from "../../ui/kit/model-select";
import { ReferansAlani, refItemOf } from "../../ui/kit/reference-drop";
import { SecimKutusu } from "../../ui/kit/select-box";
import { StilSatiri, type CustomStyleOption } from "../../ui/kit/style-picker";
import { AracPaneli } from "../../ui/kit/tool-panel";
import { Alan, postJson, isProjectStyle } from "./panel-common";
import type { StartedWork } from "./photo-panel";
import type { Model3dPrefill, Model3dValues, StudioCharacter, StudioProject } from "./types";

/** İş girdisi: eski 3D formunun alanları. */
export function model3dInput(values: Model3dValues) {
  const style = values.style !== STYLE_AUTO && stylePackOf(values.style) ? values.style : undefined;
  const reference = values.refs.flatMap((item) => refItemOf(item)?.id ?? [])[0];
  return {
    prompt: values.prompt.trim(),
    ...(style ? { stylePackId: style } : {}),
    ...(values.style === STYLE_CUSTOM && values.customStyleId ? { customStyleId: values.customStyleId } : {}),
    ...(values.characterId ? { characterId: values.characterId } : {}),
    ...(reference ? { referenceItemId: reference } : {}),
    ...(values.designModel ? { agentModels: { "model3d-designer": values.designModel } } : {}),
  };
}

export interface Model3dPanelProps {
  project?: string;
  projects: readonly StudioProject[];
  characters: readonly StudioCharacter[];
  customs?: readonly CustomStyleOption[];
  prefill?: Model3dPrefill;
  onPrefilled?: () => void;
  onStarted: (work: StartedWork) => void;
  onClose?: () => void;
}

/** 3D model paneli (04): nesne tarifi ve isteğe bağlı renk fotoğrafı; stil, karakter rengi ve model Gelişmiş'te. */
export function Model3dPanel({ project, projects, characters, customs, prefill, onPrefilled, onStarted, onClose }: Model3dPanelProps) {
  const { t } = useI18n();
  const current = projects.find((p) => p.id === project);
  const defaults = useMemo<Model3dValues>(() => ({
    prompt: "",
    refs: [],
    style: current?.defaultCustomStyleId ? STYLE_CUSTOM : current?.defaultStylePackId && stylePackOf(current.defaultStylePackId) ? current.defaultStylePackId : STYLE_AUTO,
    customStyleId: current?.defaultCustomStyleId ?? "",
    characterId: "",
    designModel: "",
  }), [current]);
  const draft = useDraft("model3d", project, defaults);
  const values = draft.values;
  const set = (patch: Partial<Model3dValues>) => draft.set(patch, patch.refs ? patch.refs.map((item) => item.id) : undefined);

  const applied = useRef(false);
  useEffect(() => {
    if (!draft.ready || applied.current) return;
    applied.current = true;
    if (!prefill) return;
    set(prefill.values);
    onPrefilled?.();
  }, [draft.ready]);

  const refs = values.refs.flatMap((item) => refItemOf(item) ?? []);
  const characterId = characters.some((c) => c.id === values.characterId) ? values.characterId : "";
  const blocked = values.prompt.trim() ? undefined : t("panels.model3d.needPrompt");

  const [failure, setFailure] = useState<Failure>();
  const sending = useRef(false);
  async function submit() {
    if (sending.current || blocked) return;
    sending.current = true;
    setFailure(undefined);
    try {
      const sent = await postJson<{ work?: StartedWork }>(`/api/projects/${encodeURIComponent(project ?? "projesiz")}/works`, { kind: "model3d", input: model3dInput({ ...values, characterId }) });
      if (!sent.ok || !sent.body.work) {
        setFailure({ sentence: sent.body.error || t("panels.model3d.failed"), action: sent.status >= 500 ? "retry" : "wait" });
        return;
      }
      onStarted(sent.body.work);
    } catch {
      setFailure({ sentence: t("panels.model3d.failed"), action: "retry" });
    } finally {
      sending.current = false;
    }
  }

  return (
    <AracPaneli
      title={t("panels.model3d.title")}
      submitLabel={t("panels.model3d.submit")}
      onSubmit={submit}
      disabled={Boolean(blocked)}
      blocked={blocked}
      note={t("panels.model3d.note")}
      failure={failure}
      onFailureAction={() => submit()}
      draftUnsaved={draft.unsaved}
      staleDraft={draft.stale ? { onReload: draft.reload } : undefined}
      onClose={onClose}
    >
      <Alan label={t("panels.model3d.object")} value={values.prompt} rows={4} maxLength={2000} placeholder={t("panels.model3d.example")} hint={t("panels.model3d.objectHint")} onChange={(prompt) => set({ prompt })} part="tarif" />
      <div className="flex flex-col gap-1.5">
        <ReferansAlani value={refs} max={1} project={project} label={t("panels.model3d.colors")} onChange={(next) => set({ refs: next })} part="ornek-resim" />
        <p className="text-kit-tiny text-kit-soft">{t("panels.model3d.colorsHint")}</p>
      </div>
      <GelismisBolum summary={values.designModel ? t("studio.photo.modelPicked", { name: values.designModel }) : t("studio.photo.modelAuto")} part="gelismis">
        <StilSatiri
          value={{ stylePack: values.style, customStyleId: values.customStyleId }}
          customs={customs}
          onChange={(pick) => set({ style: pick.stylePack, customStyleId: pick.customStyleId ?? "" })}
          allowNone
          noneKind="none"
          hint={isProjectStyle(current, values.style, values.customStyleId) ? t("tools.style.fromProject") : undefined}
        />
        <SecimKutusu label={t("panels.model3d.character")} value={characterId} onChange={(id) => set({ characterId: id })}>
          <option value="">{t("panels.model3d.noCharacter")}</option>
          {characters.map((character) => <option key={character.id} value={character.id}>{character.name}</option>)}
        </SecimKutusu>
        <ModelSecici role="model3d-designer" backups={false} label={t("panels.model3d.designModel")} value={{ model: values.designModel, backups: [] }} onChange={(next) => set({ designModel: next.model })} />
      </GelismisBolum>
    </AracPaneli>
  );
}
