"use client";

import { useEffect, type RefObject } from "react";

/** Açık menü ya da listede dışarı basılınca haber verir. */
export function useOutsidePress(ref: RefObject<HTMLElement | null>, open: boolean, onPress: () => void): void {
  useEffect(() => {
    if (!open) return;
    const listen = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) onPress();
    };
    document.addEventListener("pointerdown", listen);
    return () => document.removeEventListener("pointerdown", listen);
  }, [ref, open, onPress]);
}
