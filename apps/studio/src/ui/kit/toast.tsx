"use client";

import { useEffect, useRef, useState, type Ref } from "react";
import { createPortal } from "react-dom";
import { EylemDugmesi, type KitAction } from "./button";
import { useToastPlace } from "./open-dialogs";

const SHOW_MS = 8000;

/** Bildirimin canlı bölgesi. Metin gelmeden önce sayfada durmalıdır; ekran okuyucu ancak böyle duyar. */
export function BildirimYeri({ ref }: { ref?: Ref<HTMLDivElement> }) {
  return <div ref={ref} role="status" aria-live="polite" className="pointer-events-none fixed inset-x-4 bottom-6 z-50 flex justify-center max-[1100px]:bottom-24" />;
}

/**
 * Altta kısa bildirim ("Kaydedildi", "Geri al"). Sayfada hep durur, metin gelince görünür; pencere açıkken onun içinde çizilir.
 * 8 saniye sonra onClose çağrılır; üstünde durulurken ya da odak içindeyken süre işlemez.
 * Aynı metin art arda gösterilebiliyorsa her gösterimde yeni bir id verilir (sayaç); süre ancak böyle baştan başlar.
 */
export function Bildirim({ text, id, action, onClose }: { text: string | undefined; id?: string | number; action?: KitAction; onClose: () => void }) {
  const [held, setHeld] = useState(false);
  const [own, setOwn] = useState<HTMLElement | null>(null);
  const place = useToastPlace() ?? own;
  // Ekran arada yeniden çizilse de (iş durumu yoklaması) süre baştan başlamaz.
  const latest = useRef(onClose);
  useEffect(() => { latest.current = onClose; });
  // Kutu kalkınca ya da başka yere taşınınca "üstünden çekildi" olayı gelmez.
  useEffect(() => { if (!text) setHeld(false); }, [text]);
  useEffect(() => setHeld(false), [place]);
  useEffect(() => {
    if (!text || held) return;
    const timer = setTimeout(() => latest.current(), SHOW_MS);
    return () => clearTimeout(timer);
  }, [text, id, held]);
  return (
    <>
      <BildirimYeri ref={setOwn} />
      {text && place && createPortal(
        <div onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)} className="pointer-events-auto flex items-center gap-3 rounded-[14px] border border-kit-line-strong bg-kit-field py-2 pr-2 pl-4 text-kit text-kit-text shadow-xl">
          {/* Aynı cümle yeniden gelince öğe yenilenir ki ekran okuyucu bir daha okusun; düğmenin odağı bozulmaz. */}
          <span key={id} className="py-1.5">{text}</span>
          {action && <EylemDugmesi action={action} look="ghost" size={36} />}
        </div>,
        place,
      )}
    </>
  );
}
