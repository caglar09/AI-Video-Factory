import Link from "next/link";
import { getI18n } from "../../lib/locale";
import { newSeriesHref, seriesHref } from "../../lib/routes";
import { loadCastCharacters, loadSeriesList } from "../../lib/series-screen";
import { Dugme } from "../../ui/kit/button";
import { BosDurum } from "../../ui/kit/empty";

export const dynamic = "force-dynamic";

/** Seriler: kayıtlı kurulumlar ve yalnız adı olan eski seriler. */
export default async function SeriesPage() {
  const { t, locale } = await getI18n();
  const [{ series, nameOnly }, characters] = await Promise.all([loadSeriesList(), loadCastCharacters()]);
  const byId = new Map(characters.map((c) => [c.id, c]));
  const names = new Intl.DisplayNames([locale], { type: "language" });
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{t("series.title")}</h1>
          <p className="text-kit-small text-kit-soft">{t("series.sub")}</p>
        </div>
        <Dugme look="primary" href={newSeriesHref()}>{t("series.new")}</Dugme>
      </header>
      {series.length === 0 && <BosDurum text={t("series.empty")} action={{ label: t("series.new"), href: newSeriesHref() }} />}
      {series.length > 0 && (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {series.map(({ record, episodes }) => (
            <li key={record.id}>
              <Link href={seriesHref(record.id)} className="kit-focus flex h-full flex-col gap-3 rounded-[18px] border border-kit-line bg-kit-card p-5 hover:border-kit-dashed">
                <span className="text-base font-semibold break-words">{record.name}</span>
                <span className="flex gap-2">
                  {record.cast.filter((m) => m.active).map((m) => (
                    <span key={m.characterId} className="flex w-16 flex-col items-center gap-1 text-kit-tiny">
                      <span className="h-20 w-16 overflow-hidden rounded-xl bg-kit-field">
                        {byId.get(m.characterId) && <img src={byId.get(m.characterId)!.image} alt="" className="size-full object-cover object-top" />}
                      </span>
                      <span className="w-full truncate text-center">{m.name}</span>
                    </span>
                  ))}
                </span>
                <span className="text-kit-small text-kit-soft">{[names.of(record.lang), t(`series.aspect.${record.aspect}`), t("series.episodes.count", { n: episodes })].join(" · ")}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {nameOnly.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="font-semibold">{t("series.nameOnly.title")}</h2>
          <p className="text-kit-small text-kit-soft">{t("series.nameOnly.hint")}</p>
          <ul className="flex flex-col gap-2">
            {nameOnly.map(({ name, episodes }) => (
              <li key={name} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-kit-line bg-kit-card px-4 py-3">
                <span className="min-w-0 break-words">{name} <span className="text-kit-small text-kit-soft">{t("series.episodes.count", { n: episodes })}</span></span>
                <Dugme size={36} href={newSeriesHref(name)}>{t("series.nameOnly.setUp")}</Dugme>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
