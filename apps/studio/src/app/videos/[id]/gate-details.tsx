"use client";

import type { AssetCheck } from "@ys/core";
import { QUALITY_GATE } from "@ys/core/rules";
import { useI18n } from "../../locale-provider";
import { asset } from "../../episodes/[id]/parts";

/** "Neye bakarak çizdi?" (plan §6.6): puanlar, adı bilmeden bakanın gördüğü, referanslar, kusurlar ve kaynaklar. */
export function GateDetails({ check, checkKey }: { check: AssetCheck; checkKey: string }) {
  const { t } = useI18n();
  const tone = (value: number, min: number) => (value >= min ? "" : "text-kit-red");
  return (
    <div className="flex flex-col gap-2 text-kit-small text-kit-soft">
      <p className="flex flex-wrap gap-x-3 tabular-nums">
        <span className={tone(check.recognizable, QUALITY_GATE.recognizableMin[check.kind])}>{t("gate.recognizable", { score: check.recognizable })}</span>
        {check.fidelity !== undefined && <span className={tone(check.fidelity, QUALITY_GATE.fidelityMin)}>{t("gate.fidelity", { score: check.fidelity })}</span>}
        {check.limbs !== undefined && <span className={tone(check.limbs, QUALITY_GATE.limbsMin)}>{t("gate.limbs", { score: check.limbs })}</span>}
        <span>{t("gate.attempts", { n: check.attempts })}</span>
      </p>
      {check.guess && <p>{t("gate.guess", { guess: check.guess })}</p>}
      <div className="grid grid-cols-4 gap-1.5">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={asset(check.rejectedKey ?? checkKey)} alt={check.name} className="aspect-square w-full rounded-lg bg-white object-contain p-1" />
        {check.refs.slice(0, 3).map((ref, i) => (
          <a key={ref} href={check.sources[i]?.url} target="_blank" rel="noreferrer noopener" title={check.sources[i]?.title} className="kit-focus rounded-lg">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={asset(ref)} alt={check.sources[i]?.title ?? ""} className="aspect-square w-full rounded-lg bg-kit-field object-cover" />
          </a>
        ))}
      </div>
      {check.defects.length > 0 && <ul className="list-disc pl-4">{check.defects.slice(0, 4).map((defect) => <li key={defect}>{defect}</li>)}</ul>}
      {check.plan && (
        <div>
          <p className="font-medium text-kit-text">{t("gate.plan")}</p>
          <p>{check.plan.subject}</p>
          {check.plan.cues.length > 0 && <p>{t("gate.planCues", { items: check.plan.cues.join(" · ") })}</p>}
          {check.plan.moved.length > 0 && <p>{t("gate.planMoved", { items: check.plan.moved.join(" · ") })}</p>}
        </div>
      )}
      {check.override?.note && <p>{t("gate.note", { note: check.override.note })}</p>}
      {check.sources.length > 0 && (
        <p className="break-words">
          {t("gate.sources")}{check.query && ` ("${check.query}")`}:{" "}
          {check.sources.map((source, i) => (
            <span key={source.url}>
              {i > 0 && " · "}
              <a className="kit-focus rounded underline" href={source.url} target="_blank" rel="noreferrer noopener">{source.title}</a>
              {source.license && ` (${source.license})`}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}
