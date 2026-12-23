"use client";

import Link from "next/link";
import { Fragment } from "react";
import { useI18n } from "../../app/locale-provider";
import { Dugme } from "./button";
import { TikSimgesi } from "./icons";

/** done: bitmiş durak. href: verilirse durak açılabilir; sırası gelmemiş durağa verilmez. */
export interface Stop { id: string; label: string; done?: boolean; href?: string }

/** Tasarımda karakter adımları 26 px'tir; 44 px'lik basma alanını after verir, satırın boyu değişmez. */
const KINDS = {
  video: { label: "common.stops.video", line: "basis-6 max-w-[72px]", stop: "min-h-11", part: "durak-cizgisi" },
  character: { label: "common.stops.character", line: "basis-5 max-w-14", stop: "relative after:absolute after:inset-x-0 after:-inset-y-[9px]", part: "adim-cizgisi" },
} as const;

/** Başlık ve duraklar. 1100 px altında yalnız etkin durağın adı ve "2/4" kalır. detailsActive: Ayrıntı sayfası açık (F16). */
export function DurakCizgisi({ title, sub, stops, active, kind = "video", detailsHref, detailsActive }: {
  title: string;
  sub?: string;
  stops: readonly Stop[];
  active: string;
  kind?: keyof typeof KINDS;
  detailsHref?: string;
  detailsActive?: boolean;
}) {
  const { t } = useI18n();
  const { label, line, stop: size, part } = KINDS[kind];
  const at = stops.findIndex((stop) => stop.id === active);
  return (
    <div className="border-b border-kit-line bg-kit-ground text-kit text-kit-text">
      <div className="mx-auto flex max-w-[1360px] flex-wrap items-center gap-x-10 gap-y-3 px-6 py-3.5 max-[1100px]:px-4">
        <div className="min-w-0">
          <h1 className="text-[20px]/[29px] font-semibold tracking-[-.02em] break-words">{title}</h1>
          {sub && <div className="text-[13px]/[19px] text-kit-soft">{sub}</div>}
        </div>
        <nav aria-label={t(label)} data-part={part} className="flex flex-[1_1_480px] flex-wrap items-center gap-3.5 max-[1100px]:flex-[1_1_auto]">
          {stops.map((stop, index) => {
            const on = index === at;
            const tone = on ? "font-semibold text-kit-text" : stop.done ? "text-kit-text" : "text-kit-soft";
            const circle = on ? "border-kit-accent bg-kit-accent text-kit-ground" : stop.done ? "border-kit-green bg-kit-green text-kit-ground" : "border-kit-dashed text-kit-soft";
            const className = `flex items-center gap-2.5 ${size} ${tone} ${on ? "" : "max-[1100px]:hidden"}`;
            const body = (
              <>
                <span aria-hidden="true" className={`flex size-[26px] flex-none items-center justify-center rounded-full border text-[13px] font-semibold ${circle}`}>{stop.done && !on ? <TikSimgesi /> : index + 1}</span>
                {stop.label}
                {stop.done && <span className="sr-only">, {t("common.stops.done")}</span>}
              </>
            );
            return (
              <Fragment key={stop.id}>
                {index > 0 && <span aria-hidden="true" className={`h-0.5 shrink grow max-[1100px]:hidden ${line} ${stops[index - 1]!.done ? "bg-kit-green" : "bg-kit-line"}`} />}
                {stop.href
                  ? <Link href={stop.href} aria-current={on ? "step" : undefined} className={`kit-focus rounded-lg ${className}`}>{body}</Link>
                  : <span aria-current={on ? "step" : undefined} className={className}>{body}</span>}
              </Fragment>
            );
          })}
          {at >= 0 && <span className="hidden text-kit-soft max-[1100px]:inline">{at + 1}/{stops.length}</span>}
        </nav>
        {detailsHref && (detailsActive
          ? <span aria-current="page" data-part="ayrinti-baglantisi" className="inline-flex min-h-11 items-center px-2 font-semibold text-kit-text">{t("common.stops.details")}</span>
          : <Dugme look="ghost" href={detailsHref} part="ayrinti-baglantisi">{t("common.stops.details")}</Dugme>)}
      </div>
    </div>
  );
}
