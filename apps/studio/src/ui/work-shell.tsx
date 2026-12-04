import type { FormHTMLAttributes, ReactNode } from "react";

/** Araç ve üretim ayrıntıları için ortak sayfa kabuğu (tek main landmark layout.tsx içindedir). */
export function WorkShell({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`mx-auto max-w-6xl space-y-6 ${className}`}>{children}</div>;
}

/** Oluşturma formlarının ortak kart düzeni. */
export function ToolForm({ children, className = "", ...props }: FormHTMLAttributes<HTMLFormElement>) {
  return <form className={`card grid content-start gap-5 ${className}`} {...props}>{children}</form>;
}

/** Üretim çıktısını ortak kart biçiminde gösterir. */
export function OutputCard({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <article className={`card ${className}`}>{children}</article>;
}

/** Boş içerik için kısa açıklama ve isteğe bağlı eylem sunar. */
export function EmptyState({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return <div className="rounded-xl border border-dashed border-line p-5 text-sm text-muted"><p>{children}</p>{action && <div className="mt-3">{action}</div>}</div>;
}
