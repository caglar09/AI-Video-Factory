"use client";

import { useEffect, useRef, useState } from "react";
import { EylemDugmesi, type KitAction } from "./button";

const SHOW_MS = 8000;

/**
 * Altta kısa bildirim ("Kaydedildi", "Geri al"). Sayfada hep durur, metin gelince görünür; ekran okuyucu ancak böyle duyar.
 * 8 saniye sonra onClose çağrılır; üstünde durulurken ya da odak içindeyken süre işlemez.
 */
export function Bildirim({ text, action, onClose }: { text: string | undefined; action?: KitAction; onClose: () => void }) {
  const [held, setHeld] = useState(false);
  // Ekran arada yeniden çizilse de (iş durumu yoklaması) süre baştan başlamaz.
  const latest = useRef(onClose);
  useEffect(() => { latest.current = onClose; });
  useEffect(() => {
    if (!text) { setHeld(false); return; }
    if (held) return;
    const timer = setTimeout(() => latest.current(), SHOW_MS);
    return () => clearTimeout(timer);
  }, [text, held]);
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-4 bottom-6 z-50 flex justify-center max-[1100px]:bottom-24">
      {text && (
        <div onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)} className="pointer-events-auto flex items-center gap-3 rounded-[14px] border border-kit-line-strong bg-kit-field py-2 pr-2 pl-4 text-kit text-kit-text shadow-xl">
          <span className="py-1.5">{text}</span>
          {action && <EylemDugmesi action={action} look="ghost" size={36} />}
        </div>
      )}
    </div>
  );
}
