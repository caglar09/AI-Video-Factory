"use client";

import Link from "next/link";
import { useI18n } from "../app/locale-provider";

/** `project`: yeni üretimin açılacağı proje; çıktının kaynak projesi silinmiş olabilir. */
export function MediaReuseActions({ item, project: home }: { item: { id: string; media: string; source: { kind: string; projectId: string }; characterIds: string[]; tags: string[] }; project: string }) {
  const { t } = useI18n();
  const project = encodeURIComponent(home);
  const ref = encodeURIComponent(item.id);
  const characters = item.characterIds.map((id) => `characterId=${encodeURIComponent(id)}`).join("&");
  return <div className="flex flex-wrap gap-3 text-xs">
    {item.media === "image" && <>
      <Link className="text-accent underline" href={`/create/photo?project=${project}&ref=${ref}`}>{t("gallery.useInPhoto")}</Link>
      <Link className="text-accent underline" href={`/create/video?kind=footage&project=${project}&ref=${ref}`}>{t("gallery.useInVideo")}</Link>
      <Link className="text-accent underline" href={`/create/model3d?project=${project}&ref=${ref}`}>{t("gallery.useInModel3d")}</Link>
    </>}
    {item.media === "image" && item.source.kind === "photo" && <Link className="text-accent underline" href={`/characters?new=1&photo=${ref}`}>{t("gallery.makeCharacter")}</Link>}
    {item.media === "image" && item.source.kind === "character" && item.tags.includes("identity-card") && characters && <Link className="text-accent underline" href={`/create/game-asset?project=${project}&${characters}`}>{t("gallery.useInGameAsset")}</Link>}
  </div>;
}
