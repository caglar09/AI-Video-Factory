"use client";

import { useSyncExternalStore } from "react";

/** Açık pencerelerin bildirim yerleri, açılış sırasıyla. Pencere açıkken sayfanın kalanına basılamaz; bildirim en üstteki pencereye taşınır. */
let places: readonly HTMLElement[] = [];
const listeners = new Set<() => void>();
const set = (next: readonly HTMLElement[]) => {
  places = next;
  listeners.forEach((listener) => listener());
};

/** Pencere açılınca çağrılır; dönen işlev kapanınca kaydı siler. */
export function addToastPlace(place: HTMLElement): () => void {
  set([...places, place]);
  return () => set(places.filter((other) => other !== place));
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

/** En üstteki pencerenin bildirim yeri; açık pencere yoksa undefined. */
export const useToastPlace = (): HTMLElement | undefined => useSyncExternalStore(subscribe, () => places.at(-1), () => undefined);
