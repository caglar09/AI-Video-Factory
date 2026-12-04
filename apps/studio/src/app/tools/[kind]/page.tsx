import { notFound } from "next/navigation";
import Link from "next/link";
import { WORK_KINDS_BY_ID, type WorkKindId } from "@ys/core";
import { getI18n } from "../../../lib/locale";
import type { MessageKey } from "../../../lib/i18n";
import { GameAssetForm } from "../../game-asset-form";

export default async function WorkKindPage({ params }: { params: Promise<{ kind: string }> }) {
  const { kind: id } = await params;
  if (!Object.hasOwn(WORK_KINDS_BY_ID, id)) notFound();
  const kind = WORK_KINDS_BY_ID[id as WorkKindId];
  const { t } = await getI18n();
  const title = t(`work.kind.${kind.id}.title` as MessageKey);
  if (kind.id === "character") return <article className="mx-auto max-w-3xl space-y-6"><Link href="/tools" className="text-sm text-accent">← {t("tools.title")}</Link><header><h1 className="text-2xl font-semibold">{title}</h1><p className="mt-2 text-muted">{t("tools.character.hint")}</p></header><Link href="/characters" className="btn-primary inline-flex px-4 py-2">{t("tools.character.open")}</Link></article>;
  return (
    <article className="mx-auto max-w-3xl space-y-6">
      <Link href="/tools" className="text-sm text-accent">← {t("tools.title")}</Link>
      <header><div className="flex items-center gap-3"><h1 className="text-2xl font-semibold">{t("tools.detail.title", { name: title })}</h1><span className="rounded-full border border-line px-2 py-0.5 text-xs text-muted">{t(`tools.status.${kind.status}` as MessageKey)}</span></div><p className="mt-2 text-muted">{t(`work.kind.${kind.id}.description` as MessageKey)}</p></header>
      {kind.status === "planned" && <p className="rounded-xl border border-line bg-panel p-4 text-sm">{t("tools.detail.plannedNote")}</p>}
      {kind.id === "game-asset" && <GameAssetForm />}
      {kind.legacyHref && <Link href={kind.legacyHref} className="btn-primary inline-flex px-4 py-2">{t("tools.newEpisode")}</Link>}
      <section><h2 className="mb-3 font-semibold">{t("tools.detail.stages")}</h2><ol className="flex flex-wrap gap-2">{kind.stages.map((stage, index) => <li key={`${stage}-${index}`} className="rounded-lg border border-line bg-panel px-3 py-2 text-sm">{index + 1}. {t(`work.stage.${stage}` as MessageKey)}</li>)}</ol></section>
      <section><h2 className="mb-3 font-semibold">{t("tools.detail.outputs")}</h2><ul className="flex flex-wrap gap-2">{kind.outputs.map((media) => <li key={media} className="rounded-lg border border-line px-3 py-2 text-sm">{t(`work.media.${media}` as MessageKey)}</li>)}</ul></section>
    </article>
  );
}
