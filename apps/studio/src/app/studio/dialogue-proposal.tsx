"use client";

import type { DialogueAssistRequest, DialogueAssistResult } from "@ys/pipeline/light";
import { useEffect, useId, useRef, useState } from "react";
import type { MessageKey } from "../../lib/i18n";
import { Dugme } from "../../ui/kit/button";
import { Secenek } from "../../ui/kit/choice-group";
import { useI18n } from "../locale-provider";

/*
 * Diyalog yardımcısının iki durakta da aynı olan yüzü: istek kutusu ve öneri listesi. Ne yazılacağına, nereye
 * yazılacağına çağıran karar verir.
 */

/** Tek uçuşta bir istek; vazgeçilen isteğin cevabı yok sayılır. */
export function useAssist() {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const running = useRef<AbortController>(undefined);
  useEffect(() => () => running.current?.abort(), []);
  const ask = async (body: DialogueAssistRequest): Promise<DialogueAssistResult | undefined> => {
    if (running.current) return undefined;
    const own = (running.current = new AbortController());
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/dialogue/assist", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: own.signal });
      const data = (await res.json().catch(() => ({}))) as DialogueAssistResult & { error?: string };
      if (own.signal.aborted) return undefined;
      if (res.ok && data.suggestions) return data;
      setError(data.error ?? t("dialogue-assist.failed"));
    } catch {
      if (!own.signal.aborted) setError(t("dialogue-assist.failed"));
    } finally {
      if (running.current === own) {
        running.current = undefined;
        setBusy(false);
      }
    }
    return undefined;
  };
  const cancel = () => {
    running.current?.abort();
    running.current = undefined;
    setBusy(false);
    setError("");
  };
  return { busy, error, ask, cancel };
}

const FIELD = "kit-focus w-full rounded-xl border border-kit-line bg-kit-field px-3 text-kit-text placeholder:text-kit-dim";

export interface AskValues { request: string; seconds: number; only?: string[] }

export function IstekKutusu({ mode, lines, busy, error, hint, onSend, onClose }: {
  mode: "compose" | "revise";
  /** Düzeltmede seçilebilecek replikler. */
  lines: readonly { id: string; label: string }[];
  busy: boolean;
  error: string;
  hint?: string;
  onSend: (values: AskValues) => void;
  /** Bekleyen isteği de bırakır. */
  onClose: () => void;
}) {
  const { t } = useI18n();
  const id = useId();
  const [request, setRequest] = useState("");
  const [seconds, setSeconds] = useState("30");
  const [scope, setScope] = useState<"all" | "some">("all");
  const [picked, setPicked] = useState<string[]>([]);
  const length = Number(seconds);
  const only = lines.filter((line) => picked.includes(line.id)).map((line) => line.id);
  const problem: MessageKey | undefined = mode === "compose" && !(length >= 5 && length <= 1800) ? "dialogue-assist.need.seconds"
    : scope === "some" && !only.length ? "dialogue-assist.need.selection" : undefined;
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => field.current?.focus(), []);

  return (
    <div data-part="yardim-istegi" className="flex flex-col gap-3 rounded-2xl border border-kit-line p-3">
      <div className="flex flex-col gap-2">
        <label htmlFor={id} className="font-medium">{t(`dialogue-assist.request.${mode}`)}</label>
        <textarea ref={field} id={id} rows={3} maxLength={10_000} value={request} readOnly={busy} placeholder={t(`dialogue-assist.example.${mode}`)} onChange={(event) => setRequest(event.target.value)} className={`${FIELD} block resize-y py-3 text-kit/[21px]`} />
      </div>
      {mode === "compose" && (
        <label className="flex flex-col gap-2">
          <span className="font-medium">{t("dialogue-assist.seconds")}</span>
          <input type="number" inputMode="numeric" min={5} max={1800} value={seconds} readOnly={busy} onChange={(event) => setSeconds(event.target.value)} className={`${FIELD} min-h-11`} />
        </label>
      )}
      {mode === "revise" && lines.length > 1 && (
        <div className="flex flex-col gap-2">
          <div className="font-medium">{t("dialogue-assist.scope")}</div>
          <Secenek label={t("dialogue-assist.scope")} value={scope} onChange={setScope} options={[{ value: "all", label: t("dialogue-assist.scope.all") }, { value: "some", label: t("dialogue-assist.scope.some") }]} />
          {scope === "some" && (
            <ul className="flex max-h-60 flex-col overflow-y-auto">
              {lines.map((line) => (
                <li key={line.id}>
                  <label className="flex min-h-9 cursor-pointer items-start gap-3 py-1.5 text-kit-small">
                    <input type="checkbox" className="kit-focus mt-0.5 size-4 flex-none accent-(--color-kit-accent)" checked={picked.includes(line.id)} disabled={busy} onChange={(event) => setPicked(event.target.checked ? [...picked, line.id] : picked.filter((one) => one !== line.id))} />
                    <span className="min-w-0 break-words">{line.label}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {hint && <p className="text-kit-small text-kit-soft">{hint}</p>}
      <p className="text-kit-tiny text-kit-soft">{t("dialogue-assist.cost")}</p>
      {problem && <p className="text-kit-small text-kit-soft">{t(problem)}</p>}
      {error && <p role="alert" className="text-kit-small text-kit-red">{error}</p>}
      <p role="status" className="text-kit-small text-kit-soft">{busy ? t("dialogue-assist.waiting") : ""}</p>
      <div className="flex flex-wrap gap-2">
        <Dugme look="primary" size={40} busy={busy} disabled={!request.trim() || Boolean(problem)} onClick={() => onSend({ request, seconds: length, ...(scope === "some" ? { only } : {}) })}>{t("dialogue-assist.send")}</Dugme>
        <Dugme look="ghost" size={40} onClick={onClose}>{t("common.cancel")}</Dugme>
      </div>
    </div>
  );
}

export interface ProposalRow {
  key: string;
  kind: "changed" | "added" | "removed" | "note" | "element";
  /** "3. replik · Walt" gibi; düğmelerin okunan adında da kullanılır. */
  title: string;
  before?: string;
  after?: string;
  oldNote?: string;
  note?: string;
  reason?: string;
  applied: boolean;
  /** Uygulanamıyor ya da geri alınamıyor: satır sonradan değişti. */
  stale: boolean;
  /** Kayıt sürerken düğmeler kapalıdır. */
  busy?: boolean;
}

export function OneriListesi({ rows, length, hint, onAccept, onUndo, onAcceptAll, onClose }: {
  rows: readonly ProposalRow[];
  length: string;
  hint?: string;
  onAccept: (key: string) => void;
  onUndo: (key: string) => void;
  onAcceptAll: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const heading = useRef<HTMLHeadingElement>(null);
  // Cevap gelince klavye ve ekran okuyucu listeye geçer.
  useEffect(() => heading.current?.focus(), []);
  const open = rows.filter((row) => !row.applied && !row.stale);
  const working = rows.some((row) => row.busy);

  return (
    <section data-part="oneri" aria-label={t("dialogue-assist.title")} className="flex flex-col gap-3 rounded-2xl border border-kit-accent p-3">
      <h3 ref={heading} tabIndex={-1} className="kit-focus rounded font-semibold">{t("dialogue-assist.title")}</h3>
      {rows.length ? <p className="text-kit-small text-kit-soft">{length}</p> : <p>{t("dialogue-assist.none")}</p>}
      {hint && <p className="text-kit-small text-kit-soft">{hint}</p>}
      {/* Listenin üstünde: uzun bir öneride "Hepsini kabul" ekranın altında kalmasın. */}
      <div className="flex flex-wrap gap-2">
        {rows.length > 0 && <Dugme look="primary" size={40} disabled={working || !open.length} onClick={onAcceptAll}>{t("dialogue-assist.acceptAll")}</Dugme>}
        <Dugme look="ghost" size={40} disabled={working} onClick={onClose}>{t(rows.some((row) => row.applied) || !rows.length ? "dialogue-assist.close" : "dialogue-assist.discard")}</Dugme>
      </div>
      <ol className="flex flex-col gap-2">
        {rows.map((row) => (
          <li key={row.key} data-part="oneri-satiri" data-kind={row.kind} className="flex flex-col gap-1.5 rounded-xl border border-kit-line bg-kit-field p-2.5">
            <p className="flex flex-wrap items-center justify-between gap-2 text-kit-small">
              <span className="min-w-0 font-semibold break-words">{row.title}</span>
              <span className={`rounded-full border px-2 text-kit-tiny ${row.kind === "removed" ? "border-kit-red text-kit-red" : "border-kit-accent text-kit-accent"}`}>{t(`dialogue-assist.kind.${row.kind}`)}</span>
            </p>
            {row.before !== undefined && (
              <p className="text-kit-small break-words text-kit-soft"><span className="font-medium">{t("dialogue-assist.old")}: </span><span className={row.kind === "removed" ? "line-through" : ""}>{row.before}</span></p>
            )}
            {row.after !== undefined && (
              /* Yalnız not önerisinde söz değişmez; "Yeni" etiketi değişti sanılmasına yol açardı. */
              <p className="break-words">{row.kind !== "note" && <span className="text-kit-small font-medium text-kit-soft">{t("dialogue-assist.new")}: </span>}{row.after}</p>
            )}
            {row.oldNote && <p className="text-kit-small break-words text-kit-soft"><span className="font-medium">{t("dialogue-assist.oldNote")}: </span>{row.oldNote}</p>}
            {row.note && <p className="border-l-2 border-kit-line pl-2 text-kit-small break-words text-kit-soft"><span className="font-medium">{t("dialogue-assist.note")}: </span>{row.note}</p>}
            {row.reason && <p className="text-kit-tiny break-words text-kit-soft">{row.reason}</p>}
            {row.stale && <p role="status" className="text-kit-small text-kit-accent">{t("dialogue-assist.stale")}</p>}
            <div className="flex flex-wrap items-center gap-2">
              {row.applied
                ? <>
                    <span role="status" className="text-kit-small text-kit-soft">{t("dialogue-assist.applied")}</span>
                    <Dugme size={36} busy={row.busy} disabled={working || row.stale} label={t("dialogue-assist.undoNamed", { what: row.title })} onClick={() => onUndo(row.key)}>{t("dialogue-assist.undo")}</Dugme>
                  </>
                : <Dugme size={36} busy={row.busy} disabled={working || row.stale} label={t("dialogue-assist.acceptNamed", { what: row.title })} onClick={() => onAccept(row.key)}>{t("dialogue-assist.accept")}</Dugme>}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
