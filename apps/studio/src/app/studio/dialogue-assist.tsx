"use client";

import { useState } from "react";
import { acceptAll, acceptElement, acceptLine, assistBlocker, assistRequest, draftSeconds, proposalOf, undoElement, undoLine, type DraftProposal, type LineProposal, type Step } from "../../lib/dialogue-assist-draft";
import { dialogueView, type DialogueChoices, type DialogueDraft } from "../../lib/dialogue-draft";
import { Dugme } from "../../ui/kit/button";
import { useI18n } from "../locale-provider";
import { IstekKutusu, OneriListesi, useAssist, type AskValues, type ProposalRow } from "./dialogue-proposal";

/*
 * Yeni bölüm formunun yardımcısı: boşken yazdırır, replik varken düzelttirir. Cevap öneri olarak durur; taslak yalnız
 * kabulle (ya da geri almayla) değişir.
 */

export function DiyalogYardimcisi({ value, onChange, choices }: {
  value: DialogueDraft;
  onChange: (value: DialogueDraft) => void;
  choices: DialogueChoices;
}) {
  const { t, locale } = useI18n();
  const assist = useAssist();
  const [open, setOpen] = useState(false);
  const [proposal, setProposal] = useState<DraftProposal>();
  const view = dialogueView(value, choices);
  const mode = view.lines.length ? "revise" : "compose";
  const blocker = assistBlocker(value, choices);
  const nameOf = new Map(view.speakers.map((s) => [s.key, s.name]));
  const close = () => {
    assist.cancel();
    setOpen(false);
    setProposal(undefined);
  };
  const send = async ({ request, seconds, only }: AskValues) => {
    // İstek ekrandaki taslaktan kurulur; cevap gelene dek yazılanlar kabulde ayrıca denetlenir.
    const asked = assistRequest(value, choices, {
      mode, request, noteLang: locale,
      targetSec: mode === "compose" ? seconds : Math.max(5, draftSeconds(value, choices)),
      only,
    });
    const result = await assist.ask(asked.body);
    if (!result) return;
    setProposal(proposalOf(result, asked));
    setOpen(false);
  };
  // Düğmeler yalnız uygulanabilen satırda açıktır: adım her zaman vardır.
  const take = (step: Step) => {
    onChange(step.draft);
    setProposal(step.proposal);
  };

  // Hiç eski replik yoksa yeni replikler sıradan numaralanır; varsa yeninin nereye gireceği yazılır.
  const fresh = !proposal?.lines.some((entry) => entry.old);
  const placeOf = (entry: LineProposal, number: number) => (entry.kind !== "added" || fresh
    ? t("dialogue-assist.line", { n: number })
    : number ? t("dialogue-assist.after", { n: number }) : t("dialogue-assist.atStart"));

  const rowOf = (entry: LineProposal, index: number, number: number): ProposalRow => {
    const said = entry.next ?? entry.old!;
    const speaker = proposal!.names[said.speaker]!;
    return {
      key: `line-${index}`,
      kind: entry.kind as ProposalRow["kind"],
      title: `${placeOf(entry, number)} · ${speaker}`,
      before: entry.kind === "changed" || entry.kind === "removed" ? entry.old!.text : undefined,
      after: entry.kind === "changed" || entry.kind === "added" ? entry.next!.text : entry.kind === "note" ? entry.old!.text : undefined,
      oldNote: entry.next && entry.old && entry.old.note !== entry.next.note ? entry.old.note : undefined,
      note: entry.next && entry.old?.note !== entry.next.note ? entry.next.note : undefined,
      reason: entry.reason,
      applied: entry.applied,
      stale: !(entry.applied ? undoLine : acceptLine)(value, choices, proposal!, index),
    };
  };

  const rows: ProposalRow[] = [];
  if (proposal) {
    let number = 0;
    proposal.lines.forEach((entry, index) => {
      if (entry.old || fresh) number++;
      if (entry.kind !== "unchanged") rows.push(rowOf(entry, index, number));
    });
    proposal.elements.forEach((entry, index) => {
      const { element } = entry;
      rows.push({
        key: `element-${index}`,
        kind: "element",
        title: element.text,
        after: element.items?.join(" · "),
        applied: entry.applied,
        stale: !(entry.applied ? undoElement : acceptElement)(value, proposal, index),
      });
    });
  }
  const at = (key: string) => { const [kind, index] = key.split("-"); return { element: kind === "element", index: Number(index) }; };
  const now = draftSeconds(value, choices);

  return (
    <div data-part="diyalog-yardimcisi" className="flex flex-col gap-2">
      {proposal && (
        <OneriListesi
          rows={rows}
          length={t(now ? "dialogue-assist.length" : "dialogue-assist.lengthFirst", { sec: proposal.seconds, now })}
          onAccept={(key) => { const { element, index } = at(key); take((element ? acceptElement(value, proposal, index) : acceptLine(value, choices, proposal, index))!); }}
          onUndo={(key) => { const { element, index } = at(key); take((element ? undoElement(value, proposal, index) : undoLine(value, choices, proposal, index))!); }}
          onAcceptAll={() => take(acceptAll(value, choices, proposal))}
          onClose={close}
        />
      )}
      {!proposal && open && !blocker && (
        <IstekKutusu
          mode={mode}
          lines={view.lines.map((line, i) => ({ id: line.key, label: `${i + 1}. ${nameOf.get(line.speaker!)}: ${line.text}` }))}
          busy={assist.busy}
          error={assist.error}
          onSend={(values) => void send(values)}
          onClose={close}
        />
      )}
      {!proposal && (!open || Boolean(blocker)) && (
        <>
          <Dugme full disabled={Boolean(blocker)} onClick={() => setOpen(true)}>{t(`dialogue-assist.${mode}`)}</Dugme>
          {blocker && <p className="text-kit-small text-kit-soft">{t(blocker.key, blocker.vars)}</p>}
        </>
      )}
    </div>
  );
}
