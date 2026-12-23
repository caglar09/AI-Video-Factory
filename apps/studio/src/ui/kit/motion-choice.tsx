"use client";

import type { VideoLook } from "@ys/core/look";
import { useId, useState } from "react";
import { useI18n } from "../../app/locale-provider";
import { Secenek } from "./choice-group";
import { costText, money, type Estimate } from "./cost-line";
import { OkSimgesi } from "./icons";

export type MotionChoice = "animated" | "mixed" | "still";
const CHOICES: readonly MotionChoice[] = ["animated", "mixed", "still"];
/** Sunucudaki sınırla aynı (`MOTION_BRIEF_MAX`). */
const BRIEF_MAX = 300;

/**
 * "Hareketli çekim" satırı ve hareket notu. Satıra basınca seçenekler, tutarlarıyla açılır. Not alanı Gerçekçi'de hep
 * açıktır; Animasyon'da satırla birlikte açılır, yazılmış not hep görünür. Çizgi'de satır yoktur.
 * `estimates` seçenek başına tutardır (`/api/estimate` cevabı); not doluyken tutarlar "en çok"tur.
 */
export function HareketSecici({ look, value, brief, estimates, noService, onChange, part }: {
  look: VideoLook;
  value: MotionChoice;
  brief: string;
  estimates?: Partial<Record<MotionChoice, Estimate>>;
  /** Hareketli çekim servisi bağlı değil. */
  noService?: boolean;
  onChange: (next: { value: MotionChoice; brief: string }) => void;
  part?: string;
}) {
  const { t, locale } = useI18n();
  const id = useId();
  const [open, setOpen] = useState(false);
  if (look === "drawing") return null;
  const noted = brief.trim() !== "";
  const cost = estimates?.[value];
  const hint =
    value === "still"
      ? t("look.motion.off")
      : !noted
        ? t(`look.motion.empty.${value}`)
        : cost?.usd && cost.priceKnown
          ? t("look.motion.upTo", { amount: money(cost.usd, locale) })
          : t("look.motion.later");
  return (
    <div data-part={part} className="flex flex-col gap-2 text-kit">
      <button type="button" aria-expanded={open} aria-controls={`${id}-list`} onClick={() => setOpen(!open)} className="kit-focus flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-lg text-left">
        <span className="font-medium">{t("look.motion")}</span>
        <span className="flex items-center gap-1.5 text-kit-soft">{t(`look.motion.${value}`)}<OkSimgesi /></span>
      </button>
      <div id={`${id}-list`} hidden={!open}>
        <Secenek
          label={t("look.motion")}
          columns={1}
          value={value}
          onChange={(next) => onChange({ value: next, brief })}
          options={CHOICES.map((choice) => {
            const estimate = estimates?.[choice];
            return { value: choice, label: t(`look.motion.${choice}`), hint: estimate && costText({ ...estimate, ceiling: noted && choice !== "still" }, t, locale) };
          })}
        />
      </div>
      {noService && value !== "still" && <p className="text-kit-small text-kit-soft">{t("look.motion.noService")}</p>}
      {(look === "realistic" || open || noted) && (
        <>
          <div className="flex justify-between gap-2">
            <label htmlFor={id} className="font-medium">{t("look.motion.brief")}</label>
            <span className="text-kit-soft">{t("look.motion.optional")}</span>
          </div>
          <textarea
            id={id}
            rows={3}
            maxLength={BRIEF_MAX}
            value={brief}
            placeholder={t("look.motion.example")}
            aria-describedby={`${id}-hint`}
            onChange={(event) => onChange({ value, brief: event.target.value })}
            className="kit-focus min-h-[72px] resize-y rounded-xl border border-kit-line bg-kit-field p-3 leading-[21px] placeholder:text-kit-dim"
          />
          <p id={`${id}-hint`} className="text-kit-small text-kit-soft">{hint}</p>
        </>
      )}
    </div>
  );
}
