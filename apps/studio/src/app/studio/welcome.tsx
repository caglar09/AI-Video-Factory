"use client";

import Link from "next/link";
import type { MouseEvent, ReactNode } from "react";
import type { VideoSource } from "./types";
import type { ToolId } from "../../ui/kit/icons";
import { useI18n } from "../locale-provider";
import { toolHref } from "../../lib/routes";
import { buttonClass } from "../../ui/kit/button";

/** Örnek resimler tasarımın kendi resimleridir (`docs/yeni-arayuz/html/resimler`, `public/studio`). */
const IMAGE = (name: string) => `/studio/${name}.jpg`;

function Example({ href, title, sub, wide, onClick, children }: { href: string; title: string; sub: string; wide?: boolean; onClick?: (event: MouseEvent) => void; children: ReactNode }) {
  return (
    <Link href={href} onClick={onClick} className={`kit-focus flex flex-col overflow-hidden rounded-[18px] border border-kit-line bg-kit-card text-kit-text hover:border-kit-line-strong ${wide ? "col-span-2 max-[700px]:col-span-1" : ""}`}>
      <span className="block overflow-hidden bg-kit-field">{children}</span>
      <span className="flex flex-col gap-1 px-[18px] pt-4 pb-[18px]">
        <span className="text-base/[23px] font-semibold">{title}</span>
        <span className="text-kit-soft">{sub}</span>
      </span>
    </Link>
  );
}

/**
 * İlk açılış (01): beş hazır örnek ve "Elinde hazır video mu var?" satırı. Örneğe basmak yalnız aracı açar ve alanları
 * doldurur, hiçbir şey başlamaz. Beş aracın hepsi aynı sayfada açılır.
 */
export function Welcome({ project, onPhotoExample, onVideo, onTool }: { project?: string; onPhotoExample: () => void; onVideo: (source: VideoSource) => void; onTool: (tool: ToolId) => void }) {
  const { t } = useI18n();
  const query = (more: Record<string, string> = {}) => ({ ...more, ...(project ? { project } : {}) });
  // Yeni sekmede açma tuşları bağlantıya kalır.
  const here = (open: () => void) => (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    open();
  };
  const small = "h-[150px]";
  return (
    <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-[26px]">
      <div className="flex flex-col gap-1.5">
        <h1 data-part="baslik" className="text-[34px]/[49px] font-semibold tracking-[-0.02em] text-kit-text">{t("studio.welcome.title")}</h1>
        <p className="text-base/[23px] text-kit-soft">{t("studio.welcome.sub")}</p>
      </div>
      <div data-part="ornek-kartlari" className="grid grid-cols-3 gap-4 max-[700px]:grid-cols-1">
        <Example wide href={toolHref("video", query({ source: "topic", example: "1" }))} onClick={here(() => onVideo("topic"))} title={t("studio.example.video.title")} sub={t("studio.example.video.sub")}>
          <span className="block h-[216px]"><img src={IMAGE("gokyuzu")} alt="" className="size-full object-cover object-[30%_100%]" /></span>
        </Example>
        <Example href={toolHref("photo", query({ example: "1" }))} onClick={here(onPhotoExample)} title={t("studio.example.photo.title")} sub={t("studio.example.photo.sub")}>
          <span className="block h-[216px]"><img src={IMAGE("demlik")} alt="" className="size-full object-cover object-[50%_55%]" /></span>
        </Example>
        <Example href={toolHref("character", query())} onClick={here(() => onTool("character"))} title={t("studio.example.character.title")} sub={t("studio.example.character.sub")}>
          <span className={`grid grid-cols-4 ${small}`}>
            {["mira-y3", "mira-y2", "mira-y1", "mira-i1"].map((name) => <img key={name} src={IMAGE(name)} alt="" className="size-full object-cover object-[50%_20%]" />)}
          </span>
        </Example>
        <Example href={toolHref("game-asset", query({ example: "1" }))} onClick={here(() => onTool("game-asset"))} title={t("studio.example.game.title")} sub={t("studio.example.game.sub")}>
          <span className={`flex items-center justify-center gap-2.5 ${small}`}>
            {["altin", "anahtar", "iksir"].map((name) => <img key={name} src={IMAGE(name)} alt="" className="size-[92px] object-cover" />)}
          </span>
        </Example>
        <Example href={toolHref("model3d", query({ example: "1" }))} onClick={here(() => onTool("model3d"))} title={t("studio.example.model.title")} sub={t("studio.example.model.sub")}>
          <span className={`flex justify-center bg-[#0f0f12] ${small}`}><img src={IMAGE("tabure")} alt="" className="h-[150px] w-[170px] object-cover" /></span>
        </Example>
      </div>
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="mr-1.5 text-kit-soft">{t("studio.welcome.ready")}</span>
        {(["footage", "youtube", "motion"] as const).map((source) => (
          <Link key={source} href={toolHref("video", query({ source }))} onClick={here(() => onVideo(source))} className={`${buttonClass("secondary", 44)} whitespace-nowrap`}>{t(`studio.welcome.${source}`)}</Link>
        ))}
      </div>
    </div>
  );
}
