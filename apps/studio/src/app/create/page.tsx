import Link from "next/link";
import { WORK_KINDS_REGISTRY } from "@ys/core";
import type { MessageKey } from "../../lib/i18n";
import { getI18n } from "../../lib/locale";

export default async function CreatePage({ searchParams }: { searchParams: Promise<{ project?: string }> }) {
  const [{ t }, params] = await Promise.all([getI18n(), searchParams]);
  const project = params.project?.trim();
  const suffix = project ? `?project=${encodeURIComponent(project)}` : "";

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">{t("create.title")}</h1>
        <p className="mt-2 text-muted">{t("create.intro")}</p>
      </header>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {WORK_KINDS_REGISTRY.map((kind) => (
          <Link
            key={kind.id}
            href={`/create/${kind.id}${suffix}`}
            className="rounded-xl border border-line bg-panel p-5 transition hover:border-accent"
          >
            <h2 className="font-semibold">{t(`work.kind.${kind.id}.title` as MessageKey)}</h2>
            <p className="mt-2 min-h-12 text-sm text-muted">{t(`work.kind.${kind.id}.description` as MessageKey)}</p>
            <span className="mt-4 inline-block text-sm text-accent">{t("create.open")} →</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
