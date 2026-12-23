"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { MessageKey } from "../../lib/i18n";
import { CONNECTIONS_HREF, MCP_HREF, MODELS_HREF } from "../../lib/routes";
import type { UpdateInfo } from "../../lib/update";
import { useI18n } from "../locale-provider";

/** Bağlantılar dışındaki sayfalar uzman ayarıdır; içerikleri aynen kalır (F26), Görev modelleri'ni F27 yeniler. */
const ADVANCED: readonly (readonly [href: string, label: MessageKey])[] = [
  [MODELS_HREF, "shell.settings.models"],
  [MCP_HREF, "shell.settings.mcp"],
  ["/settings/pricing", "nav.pricing"],
  ["/settings/costs", "nav.costs"],
  ["/settings/rules", "nav.rules"],
  ["/settings/lessons", "nav.lessons"],
  ["/settings/dev-tools", "nav.devTools"],
];

const UPDATE_COMMAND = "git pull && pnpm install && pnpm studio:build";

/** Ayarlar'ın sol menüsü (17): sayfalar, altında çalışan sürüm ve varsa yeni sürüm bildirimi. */
export function SettingsMenu({ version, latest }: { version: string; latest?: UpdateInfo["latest"] }) {
  const { t } = useI18n();
  const path = usePathname();
  const item = (href: string, label: MessageKey) => {
    const on = path === href;
    return (
      <Link
        key={href}
        href={href}
        aria-current={on ? "page" : undefined}
        className={`kit-focus flex min-h-11 items-center rounded-xl px-3.5 ${on ? "bg-kit-field font-semibold text-kit-text" : "text-kit-soft hover:text-kit-text"}`}
      >
        {t(label)}
      </Link>
    );
  };
  return (
    <div data-part="ayar-menusu" className="flex min-w-0 flex-[1_1_200px] flex-col gap-[18px] text-kit max-[820px]:basis-full max-[820px]:gap-2.5 min-[821px]:max-w-60">
      <nav aria-label={t("nav.settings")} className="flex flex-col gap-0.5 max-[820px]:flex-row max-[820px]:flex-wrap">
        {item(CONNECTIONS_HREF, "shell.settings.connections")}
        <p className="px-3.5 pt-[18px] pb-1.5 text-kit-small text-kit-soft max-[820px]:w-full max-[820px]:pt-1.5 max-[820px]:pb-0">{t("shell.settings.advanced")}</p>
        {ADVANCED.map(([href, label]) => item(href, label))}
      </nav>
      <div className="flex flex-col gap-2 px-3.5 text-kit-small text-kit-soft">
        <p data-part="surum">{t("shell.version", { version })}</p>
        {latest && (
          <div data-part="yeni-surum" className="flex flex-col items-start gap-1.5">
            <p className="font-semibold text-kit-accent">{t("shell.update", { version: latest.version })}</p>
            <p>{t("shell.update.how")}</p>
            <code className="rounded-lg bg-kit-field px-2 py-1 text-kit-tiny break-words text-kit-text">{UPDATE_COMMAND}</code>
            <a href={latest.url} target="_blank" rel="noreferrer noopener" className="kit-focus rounded underline hover:text-kit-text">{t("shell.update.notes")}</a>
          </div>
        )}
      </div>
    </div>
  );
}
