"use client";

import Link from "next/link";
import { useState } from "react";
import { PhotoLook } from "@ys/core";
import type { CharacterBuild } from "../../../../lib/character-build-types";
import { keepReturn } from "../../../../lib/character-steps";
import type { ReturnRequest } from "../../../../lib/return-to";
import { characterHref, CONNECTIONS_HREF } from "../../../../lib/routes";
import { Dugme } from "../../../../ui/kit/button";
import { costText } from "../../../../ui/kit/cost-line";
import { useI18n } from "../../../locale-provider";
import { useEstimate } from "../../../studio/panel-common";
import { createWork, resumeWork, useActions, workAction } from "../actions";
import { WorkNotice } from "./build-view";

/**
 * Çizim karakterinde fotoğraf görünümü ayrı bir seçimdir: hangi resim servisinin kaç resmi hangi tutara üreteceği
 * yazılır; onaylanmadan hiçbir resim çizdirilmez.
 */
export function PhotoConfirm({ build, ret }: { build: CharacterBuild; ret?: ReturnRequest }) {
  const { t, locale } = useI18n();
  const actions = useActions();
  const [look, setLook] = useState<PhotoLook>("drawing");
  const { front, work } = build;
  // Ana resim yoksa iki aday çizilir; varsa bu adımda resim çizilmez, tutar her yeni görünüm içindir.
  // Ana resim yokken karakterin çizimi de referans olarak gider; referans alan servis yoksa tahmin bunu söyler.
  const { cost, missing, failed, providerId, billing, local, drawingUnused } = useEstimate(JSON.stringify({
    kind: "character",
    ...(front ? { slots: ["right"], mainItemId: front.itemId } : { slots: [], drawingRef: true }),
    referenceItemIds: build.references,
    ...work?.engine,
    agentModels: {},
  }));

  // Bilinmeyen ya da sıfır tutar "ücretsiz" diye yazılmaz; yalnız abonelik ve bu bilgisayar kendi cümlesini alır.
  const price = () => {
    if (failed) return t("common.cost.failed");
    if (!cost) return t("character-build.photo.checking");
    if (!cost.priceKnown) return t("character-build.photo.unknownPrice", { detail: costText(cost, t, locale) });
    if (cost.usd === 0) {
      if (billing === "subscription") return t("common.cost.subscription");
      if (local) return t("common.cost.local");
      return t("character-build.photo.zeroPrice");
    }
    const amount = costText(cost, t, locale);
    return front ? t("character-build.photo.perView", { price: amount }) : amount;
  };

  const confirm = () => void actions.run(() => (work
    ? workAction(work, { action: "confirm-photo-look", look })
    : createWork(ret?.project ?? "projesiz", { characterId: build.id, slots: [], photoLook: look, ...(front ? { mainItemId: front.itemId } : {}) })));

  const rows = [
    ["character-build.photo.service", providerId ?? (missing ? t("character-build.photo.noService") : failed ? "—" : t("character-build.photo.checking"))],
    ["character-build.photo.count", t(front ? "character-build.photo.countViews" : "character-build.photo.countCandidates")],
    ["character-build.photo.price", missing ? "—" : price()],
  ] as const;

  return (
    <div className="mx-auto flex max-w-[720px] flex-col gap-4 px-6 pt-7 pb-8 max-[1100px]:px-4">
      <div data-part="foto-onayi" className="flex flex-col gap-4 rounded-[18px] border border-kit-accent bg-kit-card p-5">
        <div>
          <h2 className="text-[24px]/8 font-semibold tracking-[-.02em]">{t("character-build.photo.title")}</h2>
          <p className="text-kit-soft">{t("character-build.photo.sub", { name: build.name })}</p>
        </div>
        <WorkNotice build={build} busy={actions.busy} onResume={() => void actions.run(() => resumeWork(work!))} />
        <dl>
          {rows.map(([label, value]) => (
            <div key={label} className="flex flex-wrap items-baseline justify-between gap-x-3 border-t border-kit-line py-[11px]">
              <dt>{t(label)}</dt>
              <dd className="min-w-0 text-right text-kit-soft break-words">{value}</dd>
            </div>
          ))}
        </dl>
        {!front && cost && <p data-part="cizim-referansi" className="text-kit-small text-kit-soft">{t(drawingUnused ? "character-build.photo.drawingUnused" : "character-build.photo.drawingSent")}</p>}
        {missing && <Link href={CONNECTIONS_HREF} className="kit-focus text-kit-accent underline">{t("character-build.photo.connections")}</Link>}
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 font-medium">{t("character-build.photo.style")}</legend>
          {PhotoLook.options.map((value) => (
            <label key={value} className="flex min-h-11 cursor-pointer items-center gap-3">
              <input type="radio" name="photo-look" checked={look === value} onChange={() => setLook(value)} className="size-4 accent-kit-accent" />
              {t(`character-build.photo.${value}`)}
            </label>
          ))}
        </fieldset>
        {actions.error && <p role="alert" className="text-kit-red">{actions.error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Dugme look="ghost" href={keepReturn(characterHref(build.id), ret)}>{t("character-build.edit.cancel")}</Dugme>
          <Dugme look="primary" size={48} busy={actions.busy} disabled={!cost || work?.state === "running"} onClick={confirm}>
            {t(front ? "character-build.photo.confirm" : "character-build.photo.confirm2")}
          </Dugme>
        </div>
      </div>
    </div>
  );
}
