"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import type { CharacterBuild } from "../../../lib/character-build-types";
import { DeleteWorkButton } from "../../../ui/delete-work-button";
import { Dugme } from "../../../ui/kit/button";
import { useI18n } from "../../locale-provider";
import { FIELD } from "../../studio/panel-common";
import { postTo, useActions } from "./actions";

/** Onay sayfasının altı: seri yüzü, örnek fotoğraflar, üretim işleri ve kullanıldığı yerler. */

interface Use { key: string; href: string; title: string; kind: string; status?: string; projectId?: string; workId?: string }

function Section({ title, children, part }: { title: string; children: ReactNode; part?: string }) {
  return (
    <section data-part={part} aria-label={title} className="flex flex-col gap-3 rounded-[18px] border border-kit-line bg-kit-card p-5">
      <h2 className="font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function SeriesFace({ build }: { build: CharacterBuild }) {
  const { t } = useI18n();
  const { busy, error, run } = useActions();
  const [name, setName] = useState("");
  const set = (series: string, on: boolean) => run(() => postTo("/api/characters/mascot", { id: build.libraryId, series, on }));
  return (
    <Section title={t("character-build.series.title")} part="seri-yuzu">
      <p className="text-kit-soft">{t(build.libraryId ? "character-build.series.hint" : "character-build.series.needsDrawing")}</p>
      {build.libraryId && (
        <>
          {build.series.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {build.series.map((series) => (
                <li key={series} className="flex items-center gap-1 rounded-xl border border-kit-line pl-3">
                  <span className="break-words">{series}</span>
                  <button type="button" aria-label={t("character-build.series.remove", { name: series })} disabled={busy} onClick={() => void set(series, false)} className="kit-focus flex size-10 cursor-pointer items-center justify-center rounded-lg text-kit-soft hover:text-kit-text">✕</button>
                </li>
              ))}
            </ul>
          )}
          <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); if (name.trim()) void set(name.trim(), true).then((ok) => { if (ok) setName(""); }); }}>
            <label className="flex flex-[1_1_240px] flex-col gap-2 font-medium">
              {t("character-build.series.name")}
              <input value={name} list="seri-adlari" maxLength={80} autoComplete="off" onChange={(event) => setName(event.target.value)} className={`${FIELD} min-h-11 py-2 font-normal`} />
            </label>
            <datalist id="seri-adlari">{build.seriesChoices.map((series) => <option key={series} value={series} />)}</datalist>
            <Dugme type="submit" busy={busy} disabled={!name.trim()}>{t("character-build.series.add")}</Dugme>
          </form>
        </>
      )}
      {error && <p role="alert" className="text-kit-red">{error}</p>}
    </Section>
  );
}

function References({ build }: { build: CharacterBuild }) {
  const { t } = useI18n();
  const [references, setReferences] = useState(build.references);
  const [itemId, setItemId] = useState("");
  const [error, setError] = useState("");
  const add = () => {
    setError("");
    void postTo(`/api/characters/studio/${encodeURIComponent(build.id)}/references`, { itemId })
      .then(() => { setReferences((items) => [...new Set([...items, itemId])]); setItemId(""); })
      .catch(() => setError(t("characters.referenceFailed")));
  };
  const titleOf = (id: string) => build.referenceChoices.find((item) => item.id === id)?.title ?? id;
  return (
    <Section title={t("characters.references")}>
      {build.referenceChoices.length ? (
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex min-w-0 flex-[1_1_240px] flex-col gap-2 font-medium">
            {t("characters.addReference")}
            <select className={`${FIELD} min-h-11 py-2 font-normal`} value={itemId} onChange={(event) => setItemId(event.target.value)}>
              <option value="">{t("characters.chooseReference")}</option>
              {build.referenceChoices.filter((item) => !references.includes(item.id)).map((item) => <option key={item.id} value={item.id}>{item.title ?? item.id}</option>)}
            </select>
          </label>
          <Dugme disabled={!itemId} onClick={add}>{t("characters.addReference")}</Dugme>
        </div>
      ) : (
        <p className="text-kit-soft">{t("characters.referenceEmpty")}</p>
      )}
      {references.length > 0 && <ul className="flex flex-wrap gap-2">{references.map((id) => <li key={id} className="rounded-lg border border-kit-line px-2 py-1 text-kit-small break-words">{titleOf(id)}</li>)}</ul>}
      {error && <p role="alert" className="text-kit-red">{error}</p>}
    </Section>
  );
}

/** Kullanım listesi sayfa açıldıktan sonra istenir; sayfa onu beklemez. */
function Usage({ usageUrl, work }: { usageUrl: string; work: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const [uses, setUses] = useState<Use[]>([]);
  const [jobs, setJobs] = useState<Use[]>([]);
  const [state, setState] = useState<"loading" | "failed" | "ready">("loading");
  const [truncated, setTruncated] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void fetch(usageUrl)
      .then(async (response) => {
        const body = (await response.json()) as { uses?: Use[]; jobs?: Use[]; truncated?: boolean };
        if (!response.ok) throw new Error("usage");
        if (cancelled) return;
        setUses(body.uses ?? []);
        setJobs(body.jobs ?? []);
        setTruncated(Boolean(body.truncated));
        setState("ready");
      })
      .catch(() => { if (!cancelled) setState("failed"); });
    return () => { cancelled = true; };
  }, [usageUrl, work]);

  const link = "kit-focus rounded text-kit-accent underline";
  return (
    <>
      {jobs.length > 0 && (
        <Section title={t("characters.jobs")}>
          <ul className="flex flex-col gap-2">
            {jobs.map((item) => (
              <li key={item.key} className="flex flex-wrap items-center gap-2">
                <Link className={link} href={item.href}>{item.title}{item.status ? ` · ${t(`work.status.${item.status}` as never)}` : ""} · {t("characters.jobLog")}</Link>
                {item.projectId && item.workId && (
                  <DeleteWorkButton
                    projectId={item.projectId}
                    workId={item.workId}
                    title={item.title}
                    running={item.status === "running"}
                    kind={item.kind}
                    onDeleted={() => { setJobs((current) => current.filter((job) => job.key !== item.key)); router.refresh(); }}
                  />
                )}
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section title={t("characters.usedIn")}>
        {state === "loading" ? <p role="status" className="text-kit-soft">{t("characters.usageLoading")}</p>
          : state === "failed" ? <p role="alert" className="text-kit-red">{t("characters.usageFailed")}</p>
            : uses.length ? (
              <ul className="flex flex-col gap-2">{uses.map((item) => <li key={item.key}><Link className={link} href={item.href}>{item.title} · {t(`work.kind.${item.kind}.title` as never)}</Link></li>)}</ul>
            ) : <p className="text-kit-soft">{t("characters.usedInEmpty")}</p>}
        {truncated && <p role="status" className="text-kit-small text-kit-soft">{t("characters.usageTruncated")}</p>}
      </Section>
    </>
  );
}

export function CharacterExtras({ build, usageUrl }: { build: CharacterBuild; usageUrl: string }) {
  return (
    <>
      <SeriesFace build={build} />
      <References build={build} />
      <Usage usageUrl={usageUrl} work={`${build.work?.id} ${build.work?.state}`} />
    </>
  );
}
