"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import type { AttemptRecord, Stage, WorkActivityEntry } from "@ys/pipeline/light";
import { providerText } from "../../../lib/text";
import { spentText } from "../../../lib/limit";
import type { EpisodeResponse } from "../../../lib/types";
import { AttemptTable, TechnicalLog } from "../../../ui/kit/attempts";
import { Dugme } from "../../../ui/kit/button";
import { useI18n } from "../../locale-provider";
import { ActivityTab } from "../../episodes/[id]/activity";
import { CostsTab } from "../../episodes/[id]/costs-panel";
import { modeOf, STAGE_GROUPS, StatusIcon, stageKey, type Act } from "../../episodes/[id]/parts";
import { UsagePanel } from "../../library/[itemId]/usage-panel";
import { Facts, Review, Sources } from "./video-facts";

type Logs = { attempts: AttemptRecord[] | null; activity: WorkActivityEntry[] };

/** Ayrıntı sayfasının denemeleri ve teknik logu İşler ekranındaki uçtan gelir (§7.9); her girişte bir kez okunur. */
function useLogs(id: string, key: string) {
  const [logs, setLogs] = useState<Logs>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void fetch(`/api/jobs/logs?job=${encodeURIComponent(id)}`, { cache: "no-store", signal: controller.signal })
      .then(async (res) => { if (!res.ok) throw new Error("logs"); setLogs((await res.json()) as Logs); setFailed(false); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [id, key]);
  return { logs, failed };
}

function Section({ title, open, children, part }: { title: string; open?: boolean; children: ReactNode; part: string }) {
  return (
    <details open={open} data-part={part} className="rounded-[18px] border border-kit-line bg-kit-card p-5">
      <summary className="kit-focus cursor-pointer rounded text-[16px]/[23px] font-semibold">{title}</summary>
      <div className="mt-4 grid min-w-0 gap-4">{children}</div>
    </details>
  );
}

/** Seri adı: tıklayınca serinin videoları; kalemle değiştirilir (eski üst bilgiden taşındı; yeni yeri §6.9, F20). */
function SeriesRow({ series, busy, act }: { series?: string; busy: boolean; act: Act }) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(series ?? "");
  if (editing) {
    return (
      <form className="flex flex-wrap items-center gap-2" onSubmit={async (event) => { event.preventDefault(); if (await act({ type: "set-series", series: value })) setEditing(false); }}>
        <input autoFocus aria-label={t("series.inputLabel")} className="field w-full sm:w-64" value={value} maxLength={80} placeholder={t("series.placeholder")} onChange={(event) => setValue(event.target.value)} />
        <Dugme type="submit" size={40} look="primary" busy={busy}>{t("series.save")}</Dugme>
        <Dugme size={40} look="ghost" onClick={() => setEditing(false)}>{t("gate.cancel")}</Dugme>
      </form>
    );
  }
  return (
    <p className="flex flex-wrap items-center gap-3">
      {series ? <Link className="kit-focus rounded text-kit-accent" href={`/videos?series=${encodeURIComponent(series)}`}>{t("series.label", { name: series })}</Link> : <span className="text-kit-soft">{t("series.none")}</span>}
      <Dugme size={36} look="ghost" onClick={() => setEditing(true)}>{t("series.edit")}</Dugme>
    </p>
  );
}

/**
 * Ayrıntı ve log (§6.18): Adımlar (14 aşama, süre, model, tutar; altında bütün maliyet tablosu), Denemeler, Teknik log
 * (kopyala, indir; aşamaya göre süzülen günlük) ve Künye (kimlik, ayarlar, seri, senaryo notları, dersler, inceleme,
 * kullanım). Burada iç adlar serbesttir.
 */
export function Details({ data, busy, act }: { data: EpisodeResponse; busy: boolean; act: Act }) {
  const { t, fmt, locale } = useI18n();
  const { state, status, progress } = data;
  const [stage, setStage] = useState<Stage>();
  const { logs, failed } = useLogs(state.id, `${state.activity?.length ?? 0}:${status.status}`);
  const actual = new Map(data.actual.byStage.map((group) => [group.key, group]));
  const rows = data.estimates[modeOf(state.input)].rows;
  const words = state.script?.scenes.reduce((n, scene) => n + scene.narration.split(/\s+/).filter(Boolean).length, 0) ?? 0;
  const chars = state.script?.scenes.reduce((n, scene) => n + scene.narration.length, 0) ?? 0;
  // Aşamanın modeli: son günlük satırındaki model ya da servis; yoksa tahmindeki servis.
  const modelOf = (s: Stage) => {
    const line = state.activity?.findLast((entry) => entry.stage === s && (entry.model || entry.provider));
    if (line) return line.model ?? line.provider;
    const row = rows.find((r) => r.stage === s);
    return row?.providerId ? providerText(locale, row) : undefined;
  };
  const stateOf = (s: Stage) => (state.done[s] ? "done" : status.stage === s && status.status !== "idle" ? status.status : "pending") as Parameters<typeof StatusIcon>[0]["status"];

  return (
    <main className="mx-auto box-border flex w-full max-w-[1360px] flex-col gap-4 px-6 pt-7 pb-10 text-kit max-[1100px]:px-4">
      <Section title={t("video-stops.details.steps")} open part="adimlar">
        <ol className="grid gap-1">
          {STAGE_GROUPS.flatMap((group) => group.stages).map((s) => {
            const stat = state.stats?.[s];
            const cost = actual.get(s);
            const now = stateOf(s);
            const seconds = now === "running" && stat ? (Date.now() - Date.parse(stat.startedAt)) / 1000 : stat?.durationMs !== undefined ? stat.durationMs / 1000 : undefined;
            const step = progress && progress.stage === s && progress.total > 0 ? progress : undefined;
            return (
              <li key={s} className="grid grid-cols-[24px_minmax(120px,1.2fr)_minmax(64px,.6fr)_minmax(0,1.6fr)_minmax(80px,.8fr)] items-center gap-3 border-b border-kit-line py-2 last:border-b-0 max-[700px]:grid-cols-[24px_1fr] max-[700px]:gap-y-0.5">
                <StatusIcon status={now} />
                <span className={now === "pending" ? "text-kit-soft" : ""}>{t(stageKey(s))}{step && <span className="ml-2 text-kit-small text-kit-soft">{step.done}/{step.total}</span>}</span>
                <span className="text-kit-soft tabular-nums max-[700px]:col-start-2">{seconds !== undefined ? fmt.duration(seconds) : "—"}</span>
                <span className="truncate text-kit-soft max-[700px]:col-start-2" title={modelOf(s)}>{modelOf(s) ?? "—"}</span>
                <span className="text-right tabular-nums max-[700px]:col-start-2 max-[700px]:text-left">{cost && (cost.micros || cost.unpriced) ? spentText(t, fmt.usd, cost.micros / 1_000_000, cost.unpriced) : "—"}</span>
              </li>
            );
          })}
        </ol>
        <h3 className="font-semibold">{t("video-stops.details.costs")}</h3>
        <CostsTab data={data} />
      </Section>

      {state.shots?.length ? (
        <Section title={t("video-stops.details.shots")} part="cekimler">
          <ol className="grid gap-1 text-kit-small">
            {state.shots.map((shot, index) => {
              const refs = state.refPlans?.[shot.id];
              const fields = [
                `${fmt.duration(shot.startMs / 1000)}–${fmt.duration(shot.endMs / 1000)}`,
                shot.camera,
                shot.ambience && shot.ambience !== "none" ? t("video-stops.details.effect", { name: shot.ambience }) : "",
                refs ? `${t(`video-stops.details.refs.${refs.mode}`, { sent: refs.sent, limit: refs.limit })}: ${refs.items.join(", ")}` : "",
              ];
              return (
                <li key={shot.id} className="border-b border-kit-line py-1.5 break-words last:border-b-0">
                  <span className="font-medium tabular-nums">#{index + 1}</span> <span className="text-kit-soft">{fields.filter(Boolean).join(" · ")}</span>
                </li>
              );
            })}
          </ol>
        </Section>
      ) : null}

      <Section title={t("video-stops.details.attempts")} part="denemeler">
        {failed ? <p role="alert" className="text-kit-red">{t("video-stops.details.logsFailed")}</p> : logs ? <AttemptTable attempts={logs.attempts} activity={logs.activity} running={data.status.status === "running"} /> : <p className="text-kit-soft">{t("common.loading")}</p>}
      </Section>

      <Section title={t("video-stops.details.log")} part="teknik-log">
        {logs && <TechnicalLog attempts={logs.attempts} activity={logs.activity} running={data.status.status === "running"} downloadHref={`/api/jobs/logs?job=${encodeURIComponent(state.id)}&download=1`} />}
        <h3 className="font-semibold">{t("video-stops.details.activity")}</h3>
        <ActivityTab activity={state.activity ?? []} job={data.job} stage={stage} onStage={setStage} />
      </Section>

      <Section title={t("video-stops.details.about")} part="kunye">
        <SeriesRow series={state.input.series} busy={busy} act={act} />
        {state.script && <p className="text-kit-soft">{t("video-stops.details.scriptStats", { scenes: state.script.scenes.length, words: fmt.number(words), chars: fmt.number(chars) })}</p>}
        <div className="grid gap-4 lg:grid-cols-2">
          <Facts data={data} />
          <Review data={data} />
        </div>
        <Sources data={data} />
        <UsagePanel episodeId={state.id} />
      </Section>
    </main>
  );
}
