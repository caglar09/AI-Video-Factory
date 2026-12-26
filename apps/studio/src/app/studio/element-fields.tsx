"use client";

import { DIALOGUE_LIMITS } from "@ys/core/dialogue";
import type { ElementDraft, ElementKind } from "../../lib/dialogue-draft";
import { Dugme } from "../../ui/kit/button";
import { SecimKutusu } from "../../ui/kit/select-box";
import { useI18n } from "../locale-provider";
import { YaziAlani } from "./video-fields";

/* Ekranda gösterilecek tek öğenin alanları. Yeni bölüm formu ve Senaryo durağı aynı kutuyu kullanır. */

const KINDS: readonly ElementKind[] = ["", "card", "strip", "list", "label"];

export function OgeAlanlari({ n, element, speakers, lines, disabled, onChange, onRemove }: {
  n: number;
  element: ElementDraft;
  speakers: readonly { key: string; name: string }[];
  lines: readonly { key: string; text: string }[];
  disabled?: boolean;
  onChange: (patch: Partial<ElementDraft>) => void;
  onRemove: () => void;
}) {
  const { t } = useI18n();
  return (
    <fieldset disabled={disabled} className="m-0 flex min-w-0 flex-col gap-2 rounded-2xl border border-kit-line p-3">
      <legend className="sr-only">{t("dialogue-new.element", { n })}</legend>
      <YaziAlani label={t("dialogue-new.elementText")} rows={2} maxLength={DIALOGUE_LIMITS.elementTextMax} value={element.text} onChange={(text) => onChange({ text })} />
      <SecimKutusu label={t("dialogue-new.elementKind")} value={element.kind} onChange={(kind) => onChange({ kind: kind as ElementKind })}>
        {KINDS.map((kind) => <option key={kind} value={kind}>{t(`dialogue-new.kind.${kind || "auto"}`)}</option>)}
      </SecimKutusu>
      {(element.kind === "list" || (element.kind === "" && element.items !== "")) && <YaziAlani label={t("dialogue-new.elementItems")} rows={3} value={element.items} onChange={(items) => onChange({ items })} />}
      <SecimKutusu label={t("dialogue-new.elementSpeaker")} value={element.speaker} onChange={(speaker) => onChange({ speaker })}>
        <option value="">{t("dialogue-new.elementNobody")}</option>
        {speakers.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}
      </SecimKutusu>
      <SecimKutusu label={t("dialogue-new.elementLine")} value={lines.some((l) => l.key === element.line) ? element.line : ""} onChange={(line) => onChange({ line })}>
        <option value="">{t("dialogue-new.elementAnyTime")}</option>
        {lines.map((line, i) => <option key={line.key} value={line.key}>{t("dialogue-new.elementLineN", { n: i + 1, text: line.text.slice(0, 40) })}</option>)}
      </SecimKutusu>
      <YaziAlani label={t("dialogue-new.elementNote")} maxLength={DIALOGUE_LIMITS.noteMax} value={element.note} onChange={(note) => onChange({ note })} />
      <Dugme look="ghost" size={36} label={t("dialogue-new.removeElement", { n })} onClick={onRemove}>{t("dialogue-new.remove")}</Dugme>
    </fieldset>
  );
}
