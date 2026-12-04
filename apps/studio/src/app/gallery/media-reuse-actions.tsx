"use client";

import Link from "next/link";
import { useI18n } from "../locale-provider";

export function MediaReuseActions({ item }: { item: { id: string; media: string; source: { kind: string; projectId: string }; characterIds: string[]; tags: string[] } }) {
  const { t } = useI18n();
  const project = encodeURIComponent(item.source.projectId);
  const photo = encodeURIComponent(item.id);
  const characters = item.characterIds.map((id) => `characterId=${encodeURIComponent(id)}`).join("&");
  return <div className="flex flex-wrap gap-3 text-xs">
    {item.media === "image" && item.source.kind === "photo" && <>
      <Link className="text-accent underline" href={`/tools/photo?project=${project}&referenceItemId=${photo}`}>{t("gallery.useInPhoto")}</Link>
      <Link className="text-accent underline" href={`/episodes/new?kind=footage&project=${project}&galleryItemId=${photo}`}>{t("gallery.useInVideo")}</Link>
      <Link className="text-accent underline" href={`/tools/model3d?project=${project}&referenceItemId=${photo}`}>{t("gallery.useInModel3d")}</Link>
    </>}
    {item.media === "image" && item.source.kind === "character" && item.tags.includes("identity-card") && characters && <Link className="text-accent underline" href={`/tools/game-asset?project=${project}&${characters}`}>{t("gallery.useInGameAsset")}</Link>}
  </div>;
}
