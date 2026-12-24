"use client";

import { BANK_NOTE_MAX } from "@ys/core";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { drawingScores } from "../../../../lib/drawing-reasons";
import type { DrawingView as Drawing } from "../../../../lib/drawing-screen";
import { studioHref } from "../../../../lib/routes";
import { Dugme } from "../../../../ui/kit/button";
import { NotAlani } from "../../../../ui/kit/note-box";
import { useVisiblePoll } from "../../../../ui/use-work-poll";
import { useI18n } from "../../../locale-provider";

export function DrawingView({ data }: { data: Drawing }) {
  const { t } = useI18n();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useVisiblePoll(async () => router.refresh(), data.fixing, data.id);

  async function send(body: { action: "accept" | "fix"; note?: string }) {
    const response = await fetch(`/api/characters/drawings/${encodeURIComponent(data.id)}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (!response.ok) throw new Error(((await response.json().catch(() => ({}))) as { error?: string }).error ?? t("common.actionFailed"));
    router.refresh();
  }
  const accept = async () => {
    setBusy(true);
    setError("");
    try {
      await send({ action: "accept" });
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const { check } = data;
  return (
    <div className="flex flex-wrap">
      <div data-part="sonuc-resmi" className="flex min-w-0 flex-[999_1_480px] flex-col gap-4 px-6 pt-5 pb-6">
        <div><Dugme look="ghost" href={studioHref()}>{t("drawing.back")}</Dugme></div>
        <div className="flex flex-1 justify-center rounded-[18px] bg-white p-5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={data.picture} alt={t("drawing.picture", { name: data.name })} className="max-h-[70vh] min-h-[280px] w-full object-contain" />
        </div>
      </div>
      <aside data-part="yan-panel" className="flex w-full flex-col gap-5 border-t border-kit-line p-6 min-[1100px]:w-auto min-[1100px]:max-w-[460px] min-[1100px]:flex-[1_1_400px] min-[1100px]:border-t-0 min-[1100px]:border-l">
        <div className="flex flex-col gap-0.5">
          <h1 data-part="baslik" className="text-[22px] leading-8 font-semibold tracking-[-0.02em] [overflow-wrap:anywhere]">{data.name}</h1>
          <p className="text-kit-small text-kit-soft">{t("drawing.kind")}</p>
        </div>
        {data.accepted ? (
          <div className="flex flex-col items-start gap-3 rounded-[14px] bg-kit-field p-4">
            <p role="status" className="font-medium text-kit-green">{t("drawing.accepted")}</p>
            <Dugme look="primary" size={48} href={data.characterHref}>{t("drawing.open")}</Dugme>
          </div>
        ) : (
          <>
            <div data-part="neden" className="flex flex-col gap-2 rounded-[14px] bg-kit-field p-4">
              <h2 className="text-[15px]/[22px] font-semibold text-kit-red">{t("drawing.rejected.title")}</h2>
              <p className="text-kit-soft">{t("drawing.rejected.sub")}</p>
              {check ? (
                <>
                  <dl className="flex flex-col gap-1">
                    {drawingScores(check).map(({ kind, score, min }) => (
                      <div key={kind} className="flex flex-wrap justify-between gap-x-3">
                        <dt>{t(`drawing.score.${kind}`)}</dt>
                        <dd className={`tabular-nums ${score < min ? "text-kit-red" : "text-kit-soft"}`}>{t("drawing.score.value", { score, min })}</dd>
                      </div>
                    ))}
                  </dl>
                  {check.guess && <p className="text-kit-soft [overflow-wrap:anywhere]">{t("drawing.guess", { guess: check.guess })}</p>}
                  {check.defects.length > 0 && (
                    <div className="flex flex-col gap-1 text-kit-small text-kit-soft">
                      <p className="font-medium text-kit-text">{t("drawing.defects")}</p>
                      <ul className="list-disc pl-4 [overflow-wrap:anywhere]">{check.defects.map((defect) => <li key={defect}>{defect}</li>)}</ul>
                    </div>
                  )}
                  <p className="text-kit-small text-kit-soft">{t("drawing.attempts", { n: check.attempts })}</p>
                </>
              ) : <p className="text-kit-soft">{t("drawing.legacy")}</p>}
            </div>
            {data.fixing && <p role="status" className="text-kit-blue">{t("drawing.fixing")}</p>}
            {data.fixFailed && <p role="alert" className="text-kit-red">{t("drawing.fixFailed")}</p>}
            <div className="flex flex-col gap-1.5">
              <Dugme look="primary" size={48} full busy={busy} disabled={data.fixing} onClick={() => void accept()}>{t("drawing.accept")}</Dugme>
              <p className="text-kit-tiny text-kit-soft">{t("drawing.accept.hint")}</p>
              {error && <p role="alert" className="text-kit-small text-kit-red">{error}</p>}
            </div>
            <div className="flex flex-col gap-1.5">
              <NotAlani part="not" max={BANK_NOTE_MAX} label={t("drawing.fix.label")} placeholder={t("drawing.fix.placeholder")} submitLabel={t("drawing.fix.submit")} allowEmpty disabled={data.fixing || busy} onSubmit={(note) => send({ action: "fix", note })} />
              <p className="text-kit-tiny text-kit-soft">{t("drawing.fix.hint")}</p>
            </div>
          </>
        )}
        {data.notes.length > 0 && (
          <div className="flex flex-col gap-1 text-kit-small text-kit-soft">
            <p className="font-medium text-kit-text">{t("drawing.notes")}</p>
            <ul className="list-disc pl-4 [overflow-wrap:anywhere]">{data.notes.map((note, i) => <li key={i}>{note}</li>)}</ul>
          </div>
        )}
        <div className="flex flex-col gap-1 text-kit-small text-kit-soft">
          <p className="font-medium text-kit-text">{t("drawing.description")}</p>
          <p className="[overflow-wrap:anywhere]">{data.description}</p>
        </div>
      </aside>
    </div>
  );
}
