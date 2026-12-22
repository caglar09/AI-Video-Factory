import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { getI18n } from "../lib/locale";
import { updateInfo } from "../lib/update";
import { ActiveJobs } from "./active-jobs";
import { JobsIndicator } from "./jobs-indicator";
import { LanguageSwitch, LocaleProvider } from "./locale-provider";
import { NavMenu } from "./nav-menu";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: "AI Video Factory", description: t("app.tagline") };
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const [{ locale, t }, update] = await Promise.all([getI18n(), updateInfo()]);
  return (
    <html lang={locale}>
      <body className="min-h-screen antialiased">
        <LocaleProvider locale={locale}>
          <a
            href="#main"
            className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-xl focus:bg-accent focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-accent-ink"
          >
            {t("nav.skipToContent")}
          </a>
          <header className="border-b border-line">
            <div className="mx-auto flex max-w-screen-2xl items-center justify-between gap-3 px-4 py-3">
              <Link href="/" className="flex min-w-0 items-center gap-2 font-semibold">
                <span className="inline-block h-3 w-3 shrink-0 rounded-full bg-accent" aria-hidden="true" />
                <span className="truncate">AI Video Factory</span>
                <span className="shrink-0 text-xs font-normal text-muted">v{update.current}</span>
              </Link>
              <div className="flex shrink-0 items-center justify-end gap-2 md:gap-3">
                <JobsIndicator />
                <NavMenu />
                <LanguageSwitch />
              </div>
            </div>
          </header>
          <ActiveJobs />
          {update.available && update.latest && (
            <div className="border-b border-accent/40 bg-accent/10">
              <div className="mx-auto flex max-w-screen-2xl flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm">
                <span className="font-medium text-accent">{t("update.available", { latest: update.latest.version, current: update.current })}</span>
                <span className="text-muted">
                  {t("update.how")} <code className="rounded bg-panel-2 px-1.5 py-0.5 text-xs">git pull &amp;&amp; pnpm install &amp;&amp; pnpm studio:build</code>
                </span>
                <a className="ml-auto underline decoration-line hover:text-white" href={update.latest.url} target="_blank" rel="noreferrer noopener">
                  {t("update.notes")}
                </a>
              </div>
            </div>
          )}
          <main id="main" tabIndex={-1} className="mx-auto max-w-screen-2xl px-4 py-8 pb-24 xl:pb-8 focus:outline-none">{children}</main>
        </LocaleProvider>
      </body>
    </html>
  );
}
