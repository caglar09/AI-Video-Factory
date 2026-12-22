import type { ReactNode } from "react";

const TONES = { plain: "border-kit-line", attention: "border-kit-accent", error: "border-kit-red" } as const;

/** Kart çatısı. 18: yan kolon kutuları (iç boşluk 20). 16: ızgaradaki resimli kartlar (iç boşluk yok, taşan kesilir). */
export function Kart({ children, radius = 18, tone = "plain", part }: { children: ReactNode; radius?: 16 | 18; tone?: keyof typeof TONES; part?: string }) {
  const shape = radius === 18 ? "flex flex-col gap-4 rounded-[18px] p-5" : "relative overflow-hidden rounded-2xl";
  return <div data-part={part} className={`border bg-kit-card text-kit text-kit-text ${TONES[tone]} ${shape}`}>{children}</div>;
}
