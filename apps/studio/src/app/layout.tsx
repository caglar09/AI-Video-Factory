import type { Metadata } from "next";
import type { ReactNode } from "react";
import { getI18n } from "../lib/locale";
import { updateInfo } from "../lib/update";
import { ActiveJobs } from "./active-jobs";
import { LocaleProvider } from "./locale-provider";
import { MainFrame } from "./main-frame";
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
          <NavMenu update={update.available} />
          <ActiveJobs />
          <MainFrame>{children}</MainFrame>
        </LocaleProvider>
      </body>
    </html>
  );
}
