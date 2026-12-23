"use client";

import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

const GAP = 6;

/**
 * Açılan listeyi düğmesinin yanına, ekrana sabitleyerek koyar; taşanı kesen kartın ya da pencerenin içinde de tam görünür.
 * Altta yer yetmezse ve üstte daha çok yer varsa yukarı açılır, sığmazsa kendi içinde kayar (kutuda `fixed` ve `overflow` olmalı).
 * Sayfa kayınca ya da pencere boyu değişince onMove çağrılır; verilmezse liste düğmesini izler.
 */
export function usePopup(open: boolean, button: RefObject<HTMLElement | null>, popup: RefObject<HTMLElement | null>, align: "left" | "right", onMove?: () => void): void {
  const place = useRef(() => {
    const at = button.current!.getBoundingClientRect();
    const box = popup.current!;
    box.style.maxHeight = "";
    const own = box.getBoundingClientRect();
    const under = window.innerHeight - at.bottom - 2 * GAP;
    const over = at.top - 2 * GAP;
    const below = own.height <= under || under >= over;
    box.style.top = below ? `${at.bottom + GAP}px` : "auto";
    box.style.bottom = below ? "auto" : `${window.innerHeight - at.top + GAP}px`;
    box.style.maxHeight = `${Math.max(0, below ? under : over)}px`;
    box.style.left = `${Math.max(GAP, align === "right" ? at.right - own.width : Math.min(at.left, window.innerWidth - own.width - GAP))}px`;
  });
  useLayoutEffect(() => { if (open) place.current(); }, [open]);
  useEffect(() => {
    if (!open) return;
    const moved = onMove ?? place.current;
    const onScroll = (event: Event) => { if (!popup.current!.contains(event.target as Node)) moved(); };
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", moved);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", moved);
    };
  }, [open, onMove, popup]);
}
