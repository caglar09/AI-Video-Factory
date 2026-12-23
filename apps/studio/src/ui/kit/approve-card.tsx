import type { ReactNode } from "react";
import { EylemDugmesi, type KitAction } from "./button";
import { Kart } from "./card";
import { TutarSatiri, type Estimate } from "./cost-line";

/** Yan kolondaki onay kutusu: başlık, kısa açıklama (children), tek ana düğme, tutar ve basınca ne olacağını söyleyen not. */
export function OnayKarti({ title, note, action, cost, children, part }: { title: string; note?: string; action: KitAction; cost?: Estimate; children?: ReactNode; part?: string }) {
  return (
    <Kart part={part}>
      <h2 className="text-[16px]/[23px] font-semibold">{title}</h2>
      {children && <div className="text-kit-soft">{children}</div>}
      <EylemDugmesi action={action} look="primary" size={48} full />
      {cost && <TutarSatiri estimate={cost} />}
      {note && <p className="text-[12px]/[17px] text-kit-soft">{note}</p>}
    </Kart>
  );
}
