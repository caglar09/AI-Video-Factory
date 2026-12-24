"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import type { CharacterBuild } from "../../../lib/character-build-types";
import { buildStops, returnKind } from "../../../lib/character-steps";
import { returnHref, type ReturnRequest } from "../../../lib/return-to";
import { DurakCizgisi } from "../../../ui/kit/stop-rail";
import { useVisiblePoll } from "../../../ui/use-work-poll";
import { useI18n } from "../../locale-provider";

/** Süren bir çizim var mı: varsa sayfa sık yenilenir. */
export const isDrawing = (build: CharacterBuild): boolean => build.work?.state === "running" || build.vector === "drawing";

/** 06 ve 07'nin ortak çatısı: başlık, adım çizgisi, dönüş bağlantısı ve süren işte canlı yenileme. */
export function CharacterShell({ build, active, ret, children }: { build: CharacterBuild; active: "describe" | "main" | "views" | "approve"; ret?: ReturnRequest; children: ReactNode }) {
  const { t } = useI18n();
  const router = useRouter();
  useVisiblePoll(async () => router.refresh(), isDrawing(build), build.id);
  // Yalnız çizgi çizimi olan karakterin kurulacak adımı yoktur; çizim karakterinin sayfasında da adım çizgisi yoktur.
  const stepped = !(build.drawnOnly && active === "approve") && (build.hasCard || Boolean(build.work) || build.vector !== "ready");
  return (
    <div className="min-h-full bg-kit-ground pb-24 text-kit text-kit-text xl:pb-0">
      {stepped ? (
        <DurakCizgisi kind="character" title={build.name} sub={t(build.approved || active === "approve" ? "character-build.sub" : "character-build.newSub")} stops={buildStops(build, t, ret)} active={active} />
      ) : (
        <div className="border-b border-kit-line">
          <div className="mx-auto max-w-[1360px] px-6 py-3.5 max-[1100px]:px-4">
            <h1 className="text-[20px]/[29px] font-semibold tracking-[-.02em] break-words">{build.name}</h1>
            <div className="text-[13px]/[19px] text-kit-soft">{t("character-build.sub")}</div>
          </div>
        </div>
      )}
      {ret && (
        <div className="mx-auto max-w-[1360px] px-6 pt-4 max-[1100px]:px-4">
          <Link href={returnHref(ret, build.id)} data-part="donus" className="kit-focus inline-flex min-h-11 items-center gap-2 rounded-lg text-kit-soft hover:text-kit-text">
            <span aria-hidden="true">←</span>{t(`character-build.return.${returnKind(ret)}`)}
          </Link>
        </div>
      )}
      {children}
    </div>
  );
}
