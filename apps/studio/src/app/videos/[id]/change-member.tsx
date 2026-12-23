"use client";

import type { CastMember } from "../../../lib/cast-members";
import type { EpisodeResponse } from "../../../lib/types";
import { Pencere } from "../../../ui/kit/dialog";
import { useI18n } from "../../locale-provider";
import { asset, type Act } from "../../episodes/[id]/parts";
import { savedChoices } from "./add-cast";
import { GateDetails } from "./gate-details";

/** Kartın "Değiştir" penceresi: öbür adaylar, (kişide) kütüphane ve seçili çizimin denetim ayrıntısı. */
export function ChangeMember({ data, member, busy, act, onClose }: { data: EpisodeResponse; member: CastMember; busy: boolean; act: Act; onClose: () => void }) {
  const { t } = useI18n();
  const vector = data.state.input.motionMode === "vector";
  const selected = data.state.concept?.selected[member.id]?.key;
  const others = member.candidates.map((candidate, index) => ({ candidate, index })).filter(({ candidate }) => candidate.key !== selected);
  const own = new Set(member.candidates.map((candidate) => candidate.key));
  const saved = member.type === "person" ? savedChoices(data, vector).filter((choice) => !own.has(choice.value)) : [];
  const picture = (value: string) => (vector ? data.library.find((item) => item.key === value)?.key : data.castCards?.options.find((item) => item.id === value)?.image);
  const choose = async (action: Record<string, unknown>) => {
    if (await act(action)) onClose();
  };
  const tile = "kit-focus flex cursor-pointer flex-col gap-1 overflow-hidden rounded-xl border border-kit-line bg-kit-field p-1.5 text-kit-small enabled:hover:border-kit-accent disabled:cursor-not-allowed disabled:opacity-40";

  return (
    <Pencere open size="large" title={t("cast.changeTitle", { name: member.name })} onClose={onClose} part="degistir-penceresi">
      {others.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="font-semibold">{t("cast.otherCandidates")}</h3>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-2">
            {others.map(({ candidate, index }) => (
              <button key={candidate.key} type="button" className={tile} disabled={busy} aria-label={t("cast.candidate", { name: member.name, n: index + 1 })} onClick={() => void choose({ type: "select", entityId: member.id, index })}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={asset(candidate.key)} alt="" className="aspect-square w-full rounded-lg object-contain" />
              </button>
            ))}
          </div>
        </section>
      )}
      {saved.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="font-semibold">{t("cast.fromLibrary")}</h3>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-2">
            {saved.map((choice) => (
              <button key={choice.value} type="button" className={tile} disabled={busy} onClick={() => void choose({ type: "reuse-character", castId: member.id, ...(vector ? { key: choice.value } : { characterId: choice.value }) })}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {picture(choice.value) && <img src={asset(picture(choice.value)!)} alt="" className="aspect-square w-full rounded-lg object-contain" />}
                <span>{choice.name}</span>
              </button>
            ))}
          </div>
        </section>
      )}
      {others.length === 0 && saved.length === 0 && <p className="text-kit-soft">{t("cast.nothingElse")}</p>}
      {member.check && <GateDetails check={member.check} checkKey={member.checkKey!} />}
    </Pencere>
  );
}
