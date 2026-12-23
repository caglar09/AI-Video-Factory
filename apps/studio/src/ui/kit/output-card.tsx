"use client";

import Link from "next/link";
import { useI18n } from "../../app/locale-provider";
import { Kart } from "./card";
import { TikSimgesi } from "./icons";
import { Menu, type MenuItem } from "./menu";
import { setGalleryDrag, type RefItem } from "./reference-drop";

/** `contain`: resim kırpılmadan sığdırılır (oyun varlığı, çizim); `placeholder`: resmi olmayan çıktının yerine yazı (F24). */
export interface OutputItem { id: string; title: string; sub: string; href: string; image?: string; contain?: boolean; placeholder?: string }

/** Bitmiş bir çıktı. Resim sonucu açar; seçim kutusu Boşluk ile de çalışır, Shift basılıysa aralık seçimi için extend gelir. */
export function CiktiKarti({ item, selectable = false, selected = false, onSelect, menu, part, drag }: {
  item: OutputItem;
  selectable?: boolean;
  selected?: boolean;
  onSelect?: (id: string, extend: boolean) => void;
  menu?: readonly MenuItem[];
  part?: string;
  /** Verilirse resim panelin örnek resim alanına sürüklenebilir (F9, ReferansAlani). */
  drag?: RefItem;
}) {
  const { t } = useI18n();
  return (
    <Kart radius={16} tone={selected ? "attention" : "plain"} part={part}>
      {/* Seçili kartın kenarı 2 px görünür ama yerleşimi oynatmaz. */}
      {selected && <span aria-hidden="true" className="pointer-events-none absolute inset-0 z-10 rounded-[15px] border border-kit-accent" />}
      <Link href={item.href} aria-label={t("common.output.open", { name: item.title })} onDragStart={drag ? (event) => setGalleryDrag(event, drag) : undefined} className="kit-focus block h-[200px] overflow-hidden rounded-t-[15px] bg-kit-field -outline-offset-2!">
        {item.image ? <img src={item.image} alt="" loading="lazy" className={`size-full ${item.contain ? "object-contain p-2" : "object-cover"}`} />
          : item.placeholder && <span className="flex size-full items-center justify-center text-kit-small text-kit-soft">{item.placeholder}</span>}
      </Link>
      {selectable && (
        <button type="button" aria-pressed={selected} aria-label={t("common.output.pick", { name: item.title })} onClick={(event) => onSelect?.(item.id, event.shiftKey)} className="kit-focus absolute top-2 left-2 z-10 size-11 cursor-pointer rounded-xl p-2">
          <span className={`flex size-[26px] items-center justify-center rounded-lg border ${selected ? "border-kit-accent bg-kit-accent text-kit-on-accent" : "border-kit-text bg-kit-ground/60"}`}>{selected && <TikSimgesi />}</span>
        </button>
      )}
      <div className="flex items-start gap-2 px-3.5 pt-3 pb-3.5">
        <div className="min-w-0 flex-1">
          <div className="font-medium break-words">{item.title}</div>
          <div className="text-kit-small text-kit-soft">{item.sub}</div>
        </div>
        {menu && menu.length > 0 && <Menu items={menu} />}
      </div>
    </Kart>
  );
}
