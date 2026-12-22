import Link from "next/link";
import type { ReactNode } from "react";
import { CONNECTIONS_HREF, MODELS_HREF } from "../../lib/routes";
import { getI18n } from "../../lib/locale";

const items = [
  [CONNECTIONS_HREF, "shell.settings.connections"], [MODELS_HREF, "shell.settings.models"],
  ["/settings/pricing", "nav.pricing"], ["/settings/costs", "nav.costs"],
  ["/settings/rules", "nav.rules"], ["/settings/lessons", "nav.lessons"],
  ["/settings/dev-tools", "nav.devTools"],
] as const;

export default async function SettingsLayout({ children }: { children: ReactNode }) {
  const { t } = await getI18n();
  return <div className="space-y-6">
    <nav aria-label={t("nav.settings")} className="flex flex-wrap gap-2">
      {items.map(([href, label]) => <Link key={href} href={href} className="btn-ghost kit-focus px-3 py-2">{t(label)}</Link>)}
    </nav>
    {children}
  </div>;
}
