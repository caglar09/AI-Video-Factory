import { dashboardErrorDetails } from "../lib/dashboard-error.ts";

export function WorkErrorDetails({ error, label }: { error: string; label: string }) {
  return (
    <details className="card min-w-0 border-bad/40 text-sm text-bad">
      <summary className="cursor-pointer font-medium">{label}</summary>
      <pre role="alert" className="mt-2 whitespace-pre-wrap break-words font-sans [overflow-wrap:anywhere]">{dashboardErrorDetails(error)}</pre>
    </details>
  );
}
