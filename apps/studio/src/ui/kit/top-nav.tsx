"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../../app/locale-provider";
import { LOCALE_COOKIE, LOCALES, type Locale } from "../../lib/i18n";
import { jobHref } from "../../lib/routes";
import { CONNECTIONS_HREF } from "./links";

export type NavId = "studio" | "projects" | "characters" | "library" | "jobs" | "settings";
export interface JobCounts { running: number; waiting: number; failed: number }

const LINKS = [
  { id: "studio", href: "/" },
  { id: "projects", href: "/projects" },
  { id: "characters", href: "/characters" },
  { id: "library", href: "/library" },
  { id: "jobs", href: "/jobs" },
] as const;

const BADGES = [
  { group: "running", look: "bg-kit-badge-blue text-kit-blue" },
  { group: "waiting", look: "bg-kit-badge-yellow text-kit-accent" },
  { group: "failed", look: "bg-kit-badge-red text-kit-red" },
] as const;

const box = (on: boolean) => `rounded-lg border ${on ? "border-kit-line bg-kit-field text-white" : "border-transparent text-kit-soft hover:text-kit-text"}`;

/** Bütün ekranların üst menüsü. Rozetler İşler'i kendi süzgeciyle açar; sıfır olan rozet çizilmez. `update`: yeni sürüm varken Ayarlar'da nokta. */
export function UstMenu({ active, counts, update = false }: { active?: NavId; counts?: JobCounts; update?: boolean }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const header = useRef<HTMLElement>(null);
  const [leftFade, setLeftFade] = useState(false);
  useEffect(() => {
    const element = header.current;
    /* v8 ignore next -- başlık her zaman çizilir; yalnız tür daraltması için. */
    if (!element) return;
    const updateFade = () => setLeftFade(element.scrollLeft > 0);
    element.addEventListener("scroll", updateFade, { passive: true });
    updateFade();
    return () => element.removeEventListener("scroll", updateFade);
  }, []);
  const choose = (next: Locale) => {
    document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
    router.refresh();
  };
  const badges = BADGES.filter(({ group }) => (counts?.[group] ?? 0) > 0);
  return (
    <header ref={header} data-part="ust-menu" className={`relative flex items-center gap-6 overflow-x-auto whitespace-nowrap border-b border-kit-line bg-kit-ground px-5 py-2.5 text-kit text-kit-text after:pointer-events-none after:absolute after:right-0 after:top-0 after:h-full after:w-8 after:bg-gradient-to-l after:from-kit-ground after:to-transparent after:content-[''] ${leftFade ? "before:pointer-events-none before:absolute before:left-0 before:top-0 before:h-full before:w-8 before:bg-gradient-to-r before:from-kit-ground before:to-transparent before:content-['']" : ""}`}>
      <Link href="/" className="kit-focus flex shrink-0 items-center gap-2 rounded text-base/5 font-semibold">
        <span aria-hidden="true" className="size-3 rounded-full bg-kit-accent" />
        {t("common.brand")}
      </Link>
      <nav aria-label={t("common.nav")} data-part="ana-gezinme" className="flex min-w-max flex-auto gap-1">
        {LINKS.map(({ id, href }) => {
          const current = active === id ? ("page" as const) : undefined;
          if (id !== "jobs" || badges.length === 0) {
            return <Link key={id} href={href} aria-current={current} className={`kit-focus px-3.5 py-[9px] ${box(active === id)}`}>{t(`common.nav.${id}`)}</Link>;
          }
          return (
            <span key={id} className={`flex items-center gap-2 pr-3.5 ${box(active === id)}`}>
              <Link href={href} aria-current={current} className="kit-focus rounded-lg py-[9px] pl-3.5">{t("common.nav.jobs")}</Link>
              <span className="flex gap-1 text-kit-tiny">
                {badges.map(({ group, look }) => {
                  const n = counts![group];
                  const name = t(`common.jobs.${group}`, { n });
                  // Rozet küçüktür; basma alanı after ile satır boyuna genişler.
                  return <Link key={group} href={jobHref({ group })} aria-label={name} title={name} className={`kit-focus relative rounded-full px-[7px] py-px after:absolute after:-inset-x-0.5 after:-inset-y-2.5 ${look}`}>{n}</Link>;
                })}
              </span>
            </span>
          );
        })}
      </nav>
      <Link href={CONNECTIONS_HREF} aria-current={active === "settings" ? "page" : undefined} aria-label={update ? t("shell.update.dot") : undefined} className={`kit-focus flex shrink-0 items-center gap-2 px-3.5 py-[9px] ${box(active === "settings")}`}>
        {t("common.nav.settings")}
        {update && <span aria-hidden="true" data-part="yeni-surum" className="size-2 rounded-full bg-kit-accent" />}
      </Link>
      <div role="group" aria-label={t("common.nav.language")} className="flex shrink-0 rounded-lg border border-kit-line text-kit-tiny leading-5">
        {LOCALES.map((l) => (
          <button key={l} type="button" lang={l} aria-pressed={l === locale} onClick={() => choose(l)} className={`kit-focus cursor-pointer px-2.5 py-2 uppercase first:rounded-l-[7px] last:rounded-r-[7px] ${l === locale ? "bg-kit-field text-white" : "text-kit-soft hover:text-kit-text"}`}>
            {l}
          </button>
        ))}
      </div>
    </header>
  );
}
