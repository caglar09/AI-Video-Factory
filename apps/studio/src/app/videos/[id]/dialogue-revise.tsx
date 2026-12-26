"use client";

import { DIALOGUE_LIMITS, spokenSeconds, type DialogueElement } from "@ys/core/dialogue";
import { useState } from "react";
import { proposedElement, type ElementProposal } from "../../../lib/dialogue-assist-draft";
import type { ElementDraft } from "../../../lib/dialogue-draft";
import type { EpisodeResponse } from "../../../lib/types";
import { Dugme } from "../../../ui/kit/button";
import type { Act } from "../../episodes/[id]/parts";
import { useI18n } from "../../locale-provider";
import { IstekKutusu, OneriListesi, useAssist, type AskValues, type ProposalRow } from "../../studio/dialogue-proposal";
import type { useElementDrafts } from "./dialogue-elements";
import type { useLineEdits } from "./use-narration";

/*
 * Senaryo durağında yapay zekâya düzelttirme (onaydan önce). Kabul edilen replik her zamanki `edit-line` yolundan,
 * gönderildiği eski sözle (`before`) yazılır; sonradan değişen repliğin üstüne yazılmaz. Bu durakta replik eklenip
 * silinmediği için öyle öneri istenmez. Ekran metni, öğe listesinin taslağına eklenir.
 */

interface Said { text: string; note: string }
interface Change { sceneId: string; lineId: string; n: number; speaker: string; kind: "changed" | "note"; old: Said; next: Said; reason: string; applied: boolean }
interface Proposal { changes: Change[]; elements: ElementProposal[] }

const sameElement = (row: ElementDraft, element: DialogueElement) => {
  const wanted = proposedElement(element);
  return row.text === wanted.text && row.kind === wanted.kind && row.items === wanted.items && !row.speaker && !row.line && !row.note;
};

export function DiyalogDuzelttir({ data, busy, act, lineEdits, elements, seconds }: {
  data: EpisodeResponse;
  busy: boolean;
  act: Act;
  lineEdits: ReturnType<typeof useLineEdits>;
  elements: ReturnType<typeof useElementDrafts>;
  /** Durağın kendi süre tahmini; verilen sözler yerine konmuş haliyle. Kutu ile yan panel aynı sayıyı söyler. */
  seconds: (texts?: ReadonlyMap<string, string>) => number;
}) {
  const { t, locale } = useI18n();
  const assist = useAssist();
  const [open, setOpen] = useState(false);
  const [proposal, setProposal] = useState<Proposal>();
  const [saving, setSaving] = useState<string>();
  const { state } = data;
  const speakers = state.input.dialogue!.speakers;
  const lines = state.script!.scenes.flatMap((scene) => scene.lines!.map((line) => ({ ...line, sceneId: scene.id })));
  const nameOf = (id: string) => speakers.find((s) => s.id === id)?.name ?? id;

  const close = () => {
    assist.cancel();
    setOpen(false);
    setProposal(undefined);
  };
  const send = async ({ request, only }: AskValues) => {
    const kept = elements.rows.filter((row) => row.text.trim()).map((row) => {
      const items = row.items.split("\n").map((item) => item.trim()).filter(Boolean);
      return { text: row.text, ...(row.kind ? { kind: row.kind } : {}), ...(items.length ? { items } : {}) };
    });
    const result = await assist.ask({
      mode: "revise",
      request: request.trim(),
      speakers: speakers.map((s) => ({ id: s.id, name: s.name })),
      lang: state.input.lang,
      noteLang: locale,
      // Yazarın sözcük bütçesi diyalog hızını kullanır: istenen uzunluk şimdiki uzunluktur.
      targetSec: spokenSeconds(lines),
      lines: lines.map(({ id, speaker, text, note }) => ({ id, speaker, text, ...(note ? { note } : {}) })),
      keepLines: true,
      ...(only && only.length < lines.length ? { selectedIds: only } : {}),
      ...(kept.length ? { elements: kept } : {}),
    });
    if (!result) return;
    const changes = result.suggestions.flatMap((suggestion): Change[] => {
      if (suggestion.kind !== "changed" && suggestion.kind !== "note") return [];
      const n = lines.findIndex((line) => line.id === suggestion.line.id);
      const line = lines[n]!;
      const old = { text: line.text, note: line.note ?? "" };
      return [{ sceneId: line.sceneId, lineId: line.id, n: n + 1, speaker: line.speaker, kind: suggestion.kind, old, next: { text: suggestion.line.text, note: suggestion.line.note?.trim() || old.note }, reason: suggestion.reason, applied: false }];
    });
    setProposal({ changes, elements: result.elements.map((element) => ({ id: element.id, element, applied: false })) });
    setOpen(false);
  };

  // Replik beklenen halindeyse yazılır; kaydedilmemiş elle yazı da "değişti" sayılır.
  const fits = (change: Change) => {
    const line = lines.find((one) => one.id === change.lineId);
    const wanted = change.applied ? change.next : change.old;
    if (!line || line.text !== wanted.text || lineEdits.draftOf(line.id, line.text) !== line.text) return false;
    const note = line.note ?? "";
    return lineEdits.noteOf(line.id, note) === note && (change.old.note === change.next.note || note === wanted.note);
  };
  const write = async (index: number): Promise<boolean> => {
    const change = proposal!.changes[index]!;
    const [from, to] = change.applied ? [change.next, change.old] : [change.old, change.next];
    const done = await act({
      type: "edit-line", sceneId: change.sceneId, lineId: change.lineId, before: from.text,
      ...(from.text !== to.text ? { text: to.text } : {}),
      ...(from.note !== to.note ? { note: to.note } : {}),
    });
    if (done) setProposal((current) => current && { ...current, changes: current.changes.map((one, i) => (i === index ? { ...one, applied: !change.applied } : one)) });
    return done;
  };
  const markElement = (index: number, applied: boolean) => setProposal((current) => current && { ...current, elements: current.elements.map((one, i) => (i === index ? { ...one, applied } : one)) });
  const canTake = (entry: ElementProposal) => (entry.applied ? elements.rows.some((row) => sameElement(row, entry.element)) : elements.rows.length < DIALOGUE_LIMITS.elements);
  const toggleElement = (index: number) => {
    const entry = proposal!.elements[index]!;
    const at = elements.rows.findIndex((row) => sameElement(row, entry.element));
    elements.change(entry.applied ? elements.rows.toSpliced(at, 1) : [...elements.rows, proposedElement(entry.element)]);
    markElement(index, !entry.applied);
  };
  const toggle = async (key: string) => {
    const [kind, position] = key.split("-");
    const index = Number(position);
    if (kind === "element") return toggleElement(index);
    setSaving(key);
    try {
      await write(index);
    } finally {
      setSaving(undefined);
    }
  };
  // Sırayla yazılır; biri reddedilirse durur (nedeni `act` gösterir).
  const acceptAll = async () => {
    const rows = [...elements.rows];
    proposal!.elements.forEach((entry, index) => {
      if (entry.applied || rows.length >= DIALOGUE_LIMITS.elements) return;
      rows.push(proposedElement(entry.element));
      markElement(index, true);
    });
    if (rows.length > elements.rows.length) elements.change(rows);
    for (const [index, change] of proposal!.changes.entries()) {
      if (change.applied || !fits(change)) continue;
      setSaving(`line-${index}`);
      const done = await write(index);
      setSaving(undefined);
      if (!done) return;
    }
  };

  const rows: ProposalRow[] = proposal ? [
    ...proposal.changes.map((change, index): ProposalRow => ({
      key: `line-${index}`,
      kind: change.kind,
      title: `${t("dialogue-assist.line", { n: change.n })} · ${nameOf(change.speaker)}`,
      before: change.kind === "changed" ? change.old.text : undefined,
      after: change.next.text,
      oldNote: change.old.note !== change.next.note ? change.old.note : undefined,
      note: change.old.note !== change.next.note ? change.next.note : undefined,
      reason: change.reason,
      applied: change.applied,
      // Kendi kaydımız sürerken ekrandaki metin ara haldedir.
      stale: saving !== `line-${index}` && !fits(change),
      busy: saving === `line-${index}`,
    })),
    ...proposal.elements.map((entry, index): ProposalRow => ({
      key: `element-${index}`,
      kind: "element",
      title: entry.element.text,
      after: entry.element.items?.join(" · "),
      applied: entry.applied,
      stale: !canTake(entry),
      busy: busy && !saving,
    })),
  ] : [];

  return (
    <div data-part="diyalog-duzelttir" className="flex flex-col gap-2">
      {proposal && (
        <OneriListesi
          rows={rows}
          length={t("dialogue-assist.length", { sec: seconds(new Map(proposal.changes.map((change) => [change.lineId, change.next.text]))), now: seconds() })}
          hint={proposal.elements.length ? t("dialogue-assist.elementHint") : undefined}
          onAccept={(key) => void toggle(key)}
          onUndo={(key) => void toggle(key)}
          onAcceptAll={() => void acceptAll()}
          onClose={close}
        />
      )}
      {!proposal && open && (
        <IstekKutusu
          mode="revise"
          lines={lines.map((line, i) => ({ id: line.id, label: `${i + 1}. ${nameOf(line.speaker)}: ${line.text}` }))}
          busy={assist.busy}
          error={assist.error}
          hint={t("dialogue-assist.stopHint")}
          onSend={(values) => void send(values)}
          onClose={close}
        />
      )}
      {!proposal && !open && <div><Dugme size={40} disabled={busy} onClick={() => setOpen(true)}>{t("dialogue-assist.revise")}</Dugme></div>}
    </div>
  );
}
