"use client";

import Link from "next/link";
import { useState } from "react";
import type { CastMember } from "../../../lib/cast-members";
import { gateSentence } from "../../../lib/gate-sentence";
import { characterHref } from "../../../lib/routes";
import { withReturn } from "../../../lib/return-to";
import type { CastCards } from "../../../lib/types";
import { Dugme } from "../../../ui/kit/button";
import { Kart } from "../../../ui/kit/card";
import { useI18n } from "../../locale-provider";
import { asset, type Act } from "../../episodes/[id]/parts";
import { GateDetails } from "./gate-details";

/** Kartın alt satırı: nereden geldiği, yoksa ne olduğu ve ilk geçtiği sahne. */
export function useMemberSub(member: CastMember): string {
  const { t } = useI18n();
  if (member.origin) return t(`cast.${member.origin}`);
  const kind = t(`cast.${member.type}`);
  return member.scene ? t("cast.inScene", { kind, n: member.scene }) : kind;
}

export interface CastCardProps {
  member: CastMember;
  videoId: string;
  projectId?: string;
  /** Kimlik kartlı karakterin kaydı (gerçekçi mod). */
  card?: CastCards["cards"][string];
  /** Kadro onaylanmış: hiçbir şey değişmez. */
  locked: boolean;
  busy: boolean;
  act: Act;
  onChange: () => void;
}

/** Kadro kartı (ekran 09). Geçen kartta ek bilgi yoktur; geçmeyende tek neden cümlesi ve iki düğme (plan §6.6). */
export function CastCardView({ member, videoId, projectId, card, locked, busy, act, onChange }: CastCardProps) {
  const { t } = useI18n();
  const sub = useMemberSub(member);
  const [noting, setNoting] = useState(false);
  const [note, setNote] = useState("");
  const [why, setWhy] = useState(false);
  const failed = member.status === "failed";
  const fixed = member.origin === "card";

  const redraw = async (text?: string) => {
    if (await act({ type: "redraw-cast", castId: member.id, ...(text ? { note: text } : {}) })) {
      setNoting(false);
      setNote("");
    }
  };

  return (
    <Kart radius={16} tone={failed ? "error" : "plain"} part={`kadro-${member.id}`}>
      <div className="flex h-[190px] items-center justify-center bg-kit-field">
        {member.status === "choose" ? (
          <div className="grid h-full w-full grid-cols-2 gap-1 p-1">
            {member.candidates.map((candidate, index) => (
              <button
                key={candidate.key}
                type="button"
                disabled={busy || locked}
                aria-label={t("cast.candidate", { name: member.name, n: index + 1 })}
                onClick={() => void act({ type: "select", entityId: member.id, index })}
                className="kit-focus min-h-0 cursor-pointer overflow-hidden rounded-lg border-2 border-transparent enabled:hover:border-kit-accent disabled:cursor-not-allowed"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={asset(candidate.key)} alt="" className="h-full w-full object-cover" />
              </button>
            ))}
          </div>
        ) : member.image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={asset(member.image.key)} alt={member.name} className={`h-full w-full ${member.image.vector ? "bg-white object-contain p-2" : "object-cover"}`} />
        ) : (
          <span className="px-4 text-center text-kit-soft">{t(member.status === "later" ? "cast.later" : "cast.missing")}</span>
        )}
      </div>
      <div className="flex flex-col gap-3 px-4 pt-3.5 pb-4">
        <div>
          <h3 className="text-[15px]/[22px] font-semibold">{member.name}</h3>
          {failed && member.check ? <p className="text-kit-small text-kit-red">{gateSentence(t, member.check)}</p> : <p className="text-kit-small text-kit-soft">{sub}</p>}
          {member.status === "accepted" && <p className="text-kit-small text-kit-accent">{t("cast.accepted")}</p>}
          {member.status === "choose" && <p className="text-kit-small text-kit-soft">{t("cast.pick")}</p>}
        </div>
                {card?.shaky && (
          <p className="text-kit-small text-kit-soft">
            {t("cast.shaky")}{" "}
            <Link className="kit-focus rounded underline" href={withReturn(characterHref(card.characterId), { target: { kind: "cast", videoId }, project: projectId, pick: card.characterId })}>
              {t("cast.completeViews")}
            </Link>
          </p>
        )}
        {!locked && (noting ? (
          <form className="flex flex-col gap-2" onSubmit={(event) => { event.preventDefault(); void redraw(note.trim()); }}>
            <label className="text-kit-small text-kit-soft" htmlFor={`not-${member.id}`}>{t("cast.noteLabel")}</label>
            <textarea
              id={`not-${member.id}`}
              rows={3}
              maxLength={300}
              autoFocus
              value={note}
              placeholder={t("cast.notePlaceholder")}
              onChange={(event) => setNote(event.target.value)}
              className="kit-focus resize-y rounded-xl border border-kit-line bg-kit-field p-3 placeholder:text-kit-dim"
            />
            <div className="flex flex-wrap gap-2">
              <Dugme look="light" size={44} type="submit" disabled={busy || !note.trim()}>{t("cast.send")}</Dugme>
              <Dugme look="ghost" size={44} onClick={() => setNoting(false)}>{t("cast.add.back")}</Dugme>
            </div>
          </form>
        ) : (
          <div className="flex flex-wrap gap-2">
            {failed ? (
              <>
                <Dugme look="light" size={44} disabled={busy} onClick={() => void redraw()}>{t("cast.redraw")}</Dugme>
                <Dugme look="ghost" size={44} disabled={busy} onClick={() => void act({ type: "accept-asset", key: member.checkKey })}>{t("cast.useAnyway")}</Dugme>
              </>
            ) : member.status === "missing" ? (
              <Dugme look="light" size={44} disabled={busy} onClick={() => void redraw()}>{t("cast.redraw")}</Dugme>
            ) : (
              <>
                {(member.status === "ok" || member.status === "accepted") && <Dugme size={44} disabled={busy} onClick={onChange}>{t("cast.change")}</Dugme>}
                {!fixed && <Dugme look="ghost" size={44} disabled={busy} onClick={() => setNoting(true)}>{t("cast.redrawNote")}</Dugme>}
              </>
            )}
          </div>
        ))}
        {failed && member.check && (
          <div>
            <button type="button" aria-expanded={why} onClick={() => setWhy(!why)} className="kit-focus min-h-9 cursor-pointer rounded text-kit-small text-kit-soft underline">{t("cast.why")}</button>
            {why && <GateDetails check={member.check} checkKey={member.checkKey!} />}
          </div>
        )}
      </div>
    </Kart>
  );
}
