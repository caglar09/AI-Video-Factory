"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useI18n } from "../../app/locale-provider";
import type { CardState } from "../../lib/card-state";
import { Dugme, type ButtonLook } from "./button";
import { Menu, type MenuItem } from "./menu";
import { setGalleryDrag, type RefItem } from "./reference-drop";

/**
 * Kartın eylemi. `href` verilirse bağlantıdır; verilmezse basınca `onAction(id)` çağrılır. Eylem adları (F10 devir notu):
 * `stop` Durdur, `resume` Devam et, `retry` Tekrar dene; bağlantılar `log`, `why`, `use`, `open` ve beklenen işin adı.
 */
export interface JobCardAction { id: string; label: string; href?: string; look?: ButtonLook }

/** Kartın üst bölümü (220 px): ilerleme, resim, metin (senaryo), karakter görünümleri ya da boş. */
export type JobCardVisual =
  | { type: "progress"; label: string; value?: number }
  | { type: "image"; src: string; href: string; name: string; drag?: RefItem; contain?: boolean; /** Saydam zeminli çizim: koyu çizgiler görünsün diye beyaz zemin. */ paper?: boolean }
  | { type: "text"; lines: readonly string[] }
  | { type: "slots"; images: readonly (string | null)[]; name: string }
  | { type: "blank" };

export interface CardView {
  id: string;
  state: CardState;
  title: string;
  /** Başlığın altındaki tek satır: tür ve süre, beklenen onay ya da hatanın cümlesi. */
  sub: string;
  /** Kartın kendisine (resim, başlık, boş alan) basınca gidilen detay sayfası. */
  href?: string;
  visual: JobCardVisual;
  primary?: JobCardAction;
  secondary?: JobCardAction;
  menu?: readonly MenuItem[];
  /** Kartın içinde gösterilecek ek bölüm (harcama onayı kartı). */
  extra?: ReactNode;
}

const SUB_TONE: Record<CardState, string> = { running: "text-kit-soft", waiting: "text-kit-accent", stopped: "text-kit-soft", error: "text-kit-red", done: "text-kit-soft" };

/**
 * İş kartı (§8.2 IsKarti, 02 ve 13): beş durumun hepsi tek bileşende. Yükseklikler sabit (görsel 220 px), yerleşim kaymaz.
 * `busy` sürmekte olan eylemin kimliğidir: o düğme kilitlenir, kart ikinci tıklamayı göndermez.
 */
export function IsKarti({ card, onAction, busy, part }: { card: CardView; onAction: (id: string) => void; busy?: string; part?: string }) {
  const { primary, secondary } = card;
  const button = (action: JobCardAction, look: ButtonLook) => action.href
    ? <Dugme size={40} look={action.look ?? look} href={action.href}>{action.label}</Dugme>
    : <Dugme size={40} look={action.look ?? look} busy={busy === action.id} disabled={Boolean(busy) && busy !== action.id} onClick={() => onAction(action.id)}>{action.label}</Dugme>;
  return (
    <article data-part={part} aria-label={card.title} className={`relative flex flex-col overflow-hidden rounded-2xl border bg-kit-card text-kit text-kit-text ${card.state === "waiting" ? "border-kit-accent" : "border-kit-line"}`}>
      {/* Başlık bağlantısı varken resim ayrı bir sekme durağı olmaz. */}
      <Visual visual={card.visual} tabbable={!card.href} />
      <div className="flex flex-1 flex-col gap-2.5 px-4 pt-3.5 pb-4">
        <div className="min-w-0">
          <div title={card.title} className="truncate font-semibold">
            {/* Bağlantının alanı bütün karta yayılır (`after`): düğmeler içine gömülmez, üstte kalır. */}
            {card.href
              ? <Link href={card.href} className="outline-none after:absolute after:inset-0 after:rounded-2xl focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-kit-accent">{card.title}</Link>
              : card.title}
          </div>
          <div className={`text-kit-small ${SUB_TONE[card.state]}`}>{card.sub}</div>
        </div>
        {card.extra && <div className="relative z-10">{card.extra}</div>}
        {(primary || secondary || card.menu?.length) && (
          <div className="relative z-10 mt-auto flex flex-wrap items-center gap-2 self-start has-[[aria-expanded=true]]:z-30">
            {primary && button(primary, "secondary")}
            {secondary && button(secondary, "ghost")}
            {card.menu && card.menu.length > 0 && <Menu items={card.menu} />}
          </div>
        )}
      </div>
    </article>
  );
}

function Visual({ visual, tabbable }: { visual: JobCardVisual; tabbable: boolean }) {
  const { t } = useI18n();
  const box = "h-[220px] flex-none bg-kit-field";
  if (visual.type === "progress") {
    const value = visual.value === undefined ? undefined : Math.round(Math.min(1, Math.max(0, visual.value)) * 100);
    return (
      <div className={`${box} flex flex-col items-center justify-center gap-3.5 px-4 text-center`}>
        <div role="progressbar" aria-label={visual.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} className="h-1.5 w-[180px] max-w-full overflow-hidden rounded-full bg-kit-line">
          <div className="h-1.5 bg-kit-blue" style={{ width: `${value ?? 0}%` }} />
        </div>
        <div className="text-kit-blue">{visual.label}</div>
      </div>
    );
  }
  if (visual.type === "image") {
    return (
      <Link href={visual.href} tabIndex={tabbable ? undefined : -1} aria-label={t("common.output.open", { name: visual.name })} onDragStart={visual.drag ? (event) => setGalleryDrag(event, visual.drag!) : undefined} className={`kit-focus relative z-10 block overflow-hidden ${box} -outline-offset-2!`}>
        <img src={visual.src} alt="" loading="lazy" className={`size-full ${visual.contain ? "object-contain" : "object-cover object-[50%_24%]"} ${visual.paper ? "bg-white" : ""}`} />
      </Link>
    );
  }
  if (visual.type === "text") {
    const tones = ["text-kit-text", "text-kit-soft", "text-kit-dim"];
    return (
      <div className={`${box} flex flex-col gap-2.5 overflow-hidden px-5 py-[18px] text-[15px]/[23px]`}>
        {visual.lines.map((line, index) => <p key={index} className={tones[Math.min(index, tones.length - 1)]}>{line}</p>)}
      </div>
    );
  }
  if (visual.type === "slots") {
    return (
      <ul aria-label={visual.name} className={`${box} grid grid-cols-6 content-center gap-2 p-5`}>
        {visual.images.map((image, index) => (
          <li key={index} className="aspect-[3/4] overflow-hidden rounded-md bg-kit-line">
            {image && <img src={image} alt="" loading="lazy" className="size-full object-cover object-top" />}
          </li>
        ))}
      </ul>
    );
  }
  return <div className={box} />;
}
