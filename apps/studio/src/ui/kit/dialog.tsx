"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { useI18n } from "../../app/locale-provider";
import { KapatSimgesi } from "./icons";
import { addToastPlace } from "./open-dialogs";
import { BildirimYeri } from "./toast";

const SIZES = { small: "w-[460px]", large: "w-[1000px]" } as const;
const FOCUSABLE = "a[href], summary, button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]";

/** Tab ilk ve son durakta pencerenin içinde döner. Seçenek grubunun seçili olmayan düğmeleri (tabindex -1) ve görünmeyenler durak değildir. */
function trap(event: KeyboardEvent) {
  if (event.key !== "Tab" || event.defaultPrevented) return;
  const stops = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.tabIndex >= 0 && el.checkVisibility({ visibilityProperty: true }));
  const [from, to] = event.shiftKey ? [stops[0], stops.at(-1)] : [stops.at(-1), stops[0]];
  if (document.activeElement !== from) return;
  event.preventDefault();
  to!.focus();
}

interface PencereProps {
  title: string;
  onClose: () => void;
  size?: keyof typeof SIZES;
  children: ReactNode;
  part?: string;
  /** Başlığın altındaki açıklama satırı. */
  sub?: string;
  /** Başlıkla "Kapat" arasına giren öğe (stil penceresinin araması). */
  tools?: ReactNode;
  /** Pencere ortada değil, üstten 40 px aşağıda açılır (14. ekran); boy değişince yeri oynamaz. */
  top?: boolean;
  titlePart?: string;
}

/**
 * Pencere. Esc, "Kapat" ve dışarı basma onClose çağırır; açık kalıp kalmayacağına çağıran karar verir. Kapanınca odak açan düğmeye döner.
 * İlk odak "Kapat"tadır; başka öğe isteniyorsa ona data-autofocus yazılır. `sub`, `tools`, `top`, `titlePart` F9'da
 * stil penceresi için eklendi.
 */
export function Pencere({ open, ...rest }: PencereProps & { open: boolean }) {
  return open ? <Acik {...rest} /> : null;
}

function Acik({ title, onClose, size = "small", children, part, sub, tools, top = false, titlePart }: PencereProps) {
  const { t } = useI18n();
  const id = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    const opener = document.activeElement as HTMLElement | null;
    dialog.showModal();
    const removePlace = addToastPlace(place.current!);
    // Tarayıcı olayı: içeri taşınan bildirim React ağacında pencerenin altında değildir.
    dialog.addEventListener("keydown", trap);
    dialog.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    return () => {
      removePlace();
      dialog.close();
      opener?.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onCancel={(event) => {
        // İçerideki dosya seçicinin "cancel" olayı da buraya kabarır.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        onClose();
      }}
      // Tarayıcı ikinci Esc'te pencereyi sormadan kapatabilir; ekran durumu geride kalmasın.
      onClose={(event) => { if (event.target === event.currentTarget && !event.currentTarget.open) onClose(); }}
      onPointerDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
      className={`${SIZES[size]} ${top ? "mx-auto mt-10 mb-auto max-h-[calc(100dvh-56px)] max-[1100px]:mt-4" : "m-auto max-h-[calc(100dvh-32px)]"} max-w-[calc(100vw-32px)] no-scrollbar overflow-y-auto overscroll-contain rounded-[22px] border border-kit-line-strong bg-kit-card p-0 text-kit text-kit-text backdrop:bg-black/60`}
    >
      {/* Boşluk içteki kutudadır: doğrudan dialog'a basmak yalnız dışarı basmak demektir. */}
      <div data-part={part} className="flex flex-col gap-[18px] p-6 max-[1100px]:p-4">
        <div className={`flex justify-between gap-3 ${tools ? "flex-wrap items-center" : "items-start"}`}>
          <div className={tools ? "flex-[1_1_260px] max-[639px]:min-w-0 max-[639px]:flex-[1_1_0]" : undefined}>
            <h2 id={id} data-part={titlePart} className="text-[22px]/8 font-semibold tracking-[-.02em]">{title}</h2>
            {sub && <p className="text-kit text-kit-soft">{sub}</p>}
          </div>
          {/* Dar ekranda araçlar alt satıra iner; "Kapat" başlığın yanında kalır. */}
          {tools && <div className="contents max-[639px]:order-last max-[639px]:block max-[639px]:basis-full [&>label]:block">{tools}</div>}
          <button type="button" aria-label={t("common.close")} onClick={onClose} className={`kit-focus flex size-11 flex-none cursor-pointer items-center justify-center rounded-xl text-kit-soft hover:text-kit-text ${tools ? "" : "-my-1.5"}`}><KapatSimgesi /></button>
        </div>
        {children}
      </div>
      <BildirimYeri ref={place} />
    </dialog>
  );
}
