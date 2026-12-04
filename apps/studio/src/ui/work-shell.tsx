import type { FormHTMLAttributes, ReactNode } from "react";

export function WorkShell({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <main className={`mx-auto max-w-6xl space-y-6 px-4 py-8 ${className}`}>{children}</main>;
}

export function ToolForm({ children, className = "", ...props }: FormHTMLAttributes<HTMLFormElement>) {
  return <form className={`card grid content-start gap-5 ${className}`} {...props}>{children}</form>;
}

export function OutputCard({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <article className={`card ${className}`}>{children}</article>;
}

export function EmptyState({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return <div className="rounded-xl border border-dashed border-line p-5 text-sm text-muted"><p>{children}</p>{action && <div className="mt-3">{action}</div>}</div>;
}
