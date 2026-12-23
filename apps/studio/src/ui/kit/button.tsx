import Link from "next/link";
import type { ReactNode, Ref } from "react";

export type ButtonLook = "primary" | "secondary" | "light" | "ghost";
export type ButtonSize = 36 | 40 | 44 | 48;

const LOOKS: Record<ButtonLook, string> = {
  primary: "border-kit-accent bg-kit-accent px-4 font-semibold text-kit-on-accent hover:brightness-110",
  secondary: "border-kit-line bg-kit-field px-4 text-kit-text hover:border-kit-dashed",
  light: "border-kit-text bg-kit-text px-4 font-semibold text-kit-ground hover:brightness-95",
  ghost: "border-transparent bg-transparent px-2 text-kit-soft hover:text-kit-text",
};
const SIZES: Record<ButtonSize, string> = { 36: "min-h-9", 40: "min-h-10", 44: "min-h-11", 48: "min-h-12" };

/** Düğme görünümü; dosya seçme etiketi gibi button olmayan öğeler de kullanabilir. */
export function buttonClass(look: ButtonLook, size: ButtonSize, full = false): string {
  return `kit-focus inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl border text-center text-kit transition disabled:cursor-not-allowed disabled:opacity-40 ${LOOKS[look]} ${SIZES[size]} ${full ? "w-full" : ""}`;
}

/** Bir kartın ya da satırın tek eylemi: gidilecek adres ya da basınca yapılacak iş. */
export type KitAction = { label: string; busy?: boolean; disabled?: boolean } & ({ href: string; onClick?: never } | { onClick: () => void; href?: never });

export interface DugmeProps {
  children: ReactNode;
  look?: ButtonLook;
  size?: ButtonSize;
  full?: boolean;
  /** Verilirse düğme değil bağlantı çizilir. */
  href?: string;
  onClick?: () => void;
  type?: "button" | "submit";
  /** İş sürerken: basılamaz, ekran okuyucuya "meşgul" denir. */
  busy?: boolean;
  disabled?: boolean;
  part?: string;
  ref?: Ref<HTMLButtonElement>;
  /** Pencere açılınca odak bu düğmeye gelir (`Pencere`'nin data-autofocus kuralı; F22 silme penceresinin "Vazgeç"i). */
  autofocus?: boolean;
  /** Ekran okuyucuya okunan ad: aynı düğme her satırda varsa hangi satırın olduğu ("Codex: dene", F26). */
  label?: string;
}

export function Dugme({ children, look = "secondary", size = 44, full, href, onClick, type = "button", busy = false, disabled = false, part, ref, autofocus, label }: DugmeProps) {
  const className = buttonClass(look, size, full);
  // Kapalı bağlantı olmaz: basılamayan eylem her zaman kapalı düğmedir.
  if (href && !disabled && !busy) return <Link href={href} aria-label={label} className={className} data-part={part}>{children}</Link>;
  return (
    <button ref={ref} type={type} onClick={onClick} disabled={disabled || busy} aria-busy={busy || undefined} aria-label={label} className={className} data-part={part} data-autofocus={autofocus || undefined}>
      {children}
    </button>
  );
}

/** KitAction'ı düğme ya da bağlantı olarak çizer. */
export function EylemDugmesi({ action, ...rest }: { action: KitAction } & Pick<DugmeProps, "look" | "size" | "full" | "part">) {
  return <Dugme {...rest} href={action.href} onClick={action.onClick} busy={action.busy} disabled={action.disabled}>{action.label}</Dugme>;
}
