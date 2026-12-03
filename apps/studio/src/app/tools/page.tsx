import Link from "next/link";
import { WORK_KINDS_REGISTRY } from "@ys/core";
import { getI18n } from "../../lib/locale";
import type { MessageKey } from "../../lib/i18n";

export default async function ToolsPage() {
  const { t } = await getI18n();
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header><h1 className="text-2xl font-semibold">{t("tools.title")}</h1><p className="mt-2 text-muted">{t("tools.intro")}</p></header>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {WORK_KINDS_REGISTRY.map((kind) => (
          <Link key={kind.id} href={kind.legacyHref ?? `/tools/${kind.id}`} className="rounded-xl border border-line bg-panel p-5 transition hover:border-accent">
            <div className="flex items-start justify-between gap-3">
              <h2 className="font-semibold">{t(`work.kind.${kind.id}.title` as MessageKey)}</h2>
              <span className="rounded-full border border-line px-2 py-0.5 text-xs text-muted">{t(`tools.status.${kind.status}` as MessageKey)}</span>
            </div>
            <p className="mt-3 min-h-12 text-sm text-muted">{t(`work.kind.${kind.id}.description` as MessageKey)}</p>
            <span className="mt-4 inline-block text-sm text-accent">{t(kind.legacyHref ? "tools.newEpisode" : "tools.open")} →</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
