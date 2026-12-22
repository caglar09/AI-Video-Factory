"use client";

import { toolHref } from "../lib/routes";
import Link from "next/link";
import { useI18n } from "../app/locale-provider";

/** `project`: yeni üretimin açılacağı proje; çıktının kaynak projesi silinmiş olabilir. */
export function MediaReuseActions({ item, project: home }: { item: { id: string; media: string; source: { kind: string; projectId: string }; characterIds: string[]; tags: string[] }; project: string }) {
  const { t } = useI18n();
  const ref = encodeURIComponent(item.id);
  return <div className="flex flex-wrap gap-3 text-xs">
    {item.media === "image" && <>
      <Link className="text-accent underline" href={toolHref("photo", { project: home, ref: item.id })}>{t("gallery.useInPhoto")}</Link>
      <Link className="text-accent underline" href={toolHref("video", { kind: "footage", project: home, ref: item.id })}>{t("gallery.useInVideo")}</Link>
      <Link className="text-accent underline" href={toolHref("model3d", { project: home, ref: item.id })}>{t("gallery.useInModel3d")}</Link>
    </>}
    {item.media === "image" && item.source.kind === "photo" && <Link className="text-accent underline" href={`/characters?new=1&photo=${ref}`}>{t("gallery.makeCharacter")}</Link>}
    {item.media === "image" && item.source.kind === "character" && item.tags.includes("identity-card") && item.characterIds.length > 0 && <Link className="text-accent underline" href={toolHref("game-asset", new URLSearchParams([["project", home], ...item.characterIds.map((id) => ["characterId", id])]))}>{t("gallery.useInGameAsset")}</Link>}
  </div>;
}
