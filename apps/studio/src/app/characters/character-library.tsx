"use client";

import Link from "next/link";
import type { CharacterEntry, CharacterSummary } from "../../lib/character-library-types";
import { characterBuildHref, characterHref, jobHref, toolHref, workDetailHref } from "../../lib/routes";
import { Dugme } from "../../ui/kit/button";
import { Menu, type MenuItem } from "../../ui/kit/menu";
import { useI18n } from "../locale-provider";

type Translate = ReturnType<typeof useI18n>["t"];
type Tone = "green" | "blue" | "yellow" | "red" | "gray";

const TONES: Record<Tone, string> = { green: "text-kit-green", blue: "text-kit-blue", yellow: "text-kit-accent", red: "text-kit-red", gray: "text-kit-soft" };
const DOTS: Record<Tone, string> = { green: "bg-kit-green", blue: "bg-kit-blue", yellow: "bg-kit-accent", red: "bg-kit-red", gray: "bg-kit-soft" };

/** "Foto, animasyon" satırının yazısı ve rengi. Eksik kartta kaç görünümün eksik olduğu yazılır. */
export function photoStatus(summary: CharacterSummary, t: Translate): { text: string; tone: Tone } {
  switch (summary.photo) {
    case "ready": return { text: t("characters.lib.photo.ready"), tone: "green" };
    case "incomplete": return summary.missing > 0
      ? { text: t("characters.lib.photo.missing", { n: String(summary.missing) }), tone: "yellow" }
      : { text: t("characters.lib.photo.unapproved"), tone: "yellow" };
    case "running": return { text: t("characters.lib.photo.running"), tone: "blue" };
    case "waiting": return { text: t("characters.lib.photo.waiting"), tone: "yellow" };
    case "failed": return { text: t("characters.lib.photo.failed"), tone: "red" };
    case "stopped": return { text: t("characters.lib.photo.stopped"), tone: "gray" };
    default: return { text: t("characters.lib.photo.none"), tone: "gray" };
  }
}

/** "Çizgi video" satırının yazısı ve rengi. */
export function vectorStatus(summary: CharacterSummary, t: Translate): { text: string; tone: Tone } {
  if (summary.vector === "ready") return { text: t("characters.lib.vector.ready"), tone: "green" };
  if (summary.vector === "drawing") return { text: t("characters.lib.vector.drawing"), tone: "blue" };
  return { text: t("characters.lib.vector.none"), tone: "gray" };
}

/** Karakterin ana eylemi ve yanındaki ikinci bağlantı (05). Ana eylem en çok bir tanedir. */
export type CardPrimary = { type: "resume" } | { type: "continue"; href: string } | { type: "use" };
export function cardActions(entry: CharacterEntry): { primary?: CardPrimary; secondary?: { id: "why" | "job" | "addLook"; href: string } } {
  const { summary } = entry;
  const work = summary.work;
  const canUse = summary.usable || summary.vector === "ready";
  // Yarım kalan iş aynı girdiyle sürer; onay bekleyen iş beklediği adımı açar.
  const primary: CardPrimary | undefined = work?.state === "error" || work?.state === "stopped" ? { type: "resume" }
    : work?.state === "waiting" ? { type: "continue", href: workDetailHref(work.projectId, work.id) }
      : canUse ? { type: "use" } : undefined;
  if (work?.state === "error") return { primary, secondary: { id: "why", href: jobHref({ job: work.id }) } };
  if (work?.state === "running") return { ...(primary ? { primary } : {}), secondary: { id: "job", href: jobHref({ job: work.id }) } };
  // Yalnız çizgi çizimi olan ya da eksik görünümlü karakterde foto görünümü akışı.
  const addLook = !work && ((summary.vector === "ready" && !summary.usable) || (summary.photo === "incomplete" && summary.missing > 0));
  return { ...(primary ? { primary } : {}), ...(addLook ? { secondary: { id: "addLook", href: characterBuildHref(entry.id) } } : {}) };
}

/** "Kullan" menüsü: karakter seçili gelen araçlar. Fotoğraf ve oyun varlığı önden görünüm ister; videoda çizgi çizimi de yeter, panel görünümü karaktere göre açar. */
export function useItems(entry: CharacterEntry, t: Translate): MenuItem[] {
  const { summary } = entry;
  // Kapalı öğe menüde görünür ama basılamaz (adresi kullanılmaz).
  return [
    { label: t("characters.lib.use.video"), href: toolHref("video", { characterId: entry.id }), disabled: !summary.usable && !summary.videoId },
    { label: t("characters.lib.use.photo"), href: toolHref("photo", { characterId: entry.id }), disabled: !summary.usable },
    { label: t("characters.lib.use.gameAsset"), href: toolHref("game-asset", { characterId: entry.id }), disabled: !summary.usable },
    { label: t("characters.lib.use.model3d"), href: toolHref("model3d", { characterId: entry.id }) },
  ];
}

/**
 * Arama: her sözcük ad, tarif, rol ya da seride geçmeli. "foto", "çizgi" ve "eksik" (EN "photo", "drawn", "missing") süzgeç
 * sözcükleridir: gerçekçi görünümü olanlar, çizgi çizimi olanlar, foto satırı hazır olmayanlar (§5 karakter süzgeçleri).
 */
export function matchesQuery(entry: CharacterEntry, query: string, t: Translate, locale: string): boolean {
  const words = query.toLocaleLowerCase(locale).split(/\s+/).filter(Boolean);
  const text = [entry.name, entry.description, entry.role ?? "", ...(entry.series ?? [])].join(" ").toLocaleLowerCase(locale);
  const keyword: Record<string, boolean> = {
    [t("characters.lib.keyword.photo")]: entry.summary.usable,
    [t("characters.lib.keyword.vector")]: entry.summary.vector === "ready",
    [t("characters.lib.keyword.missing")]: entry.summary.photo !== "ready",
  };
  return words.every((word) => keyword[word] ?? text.includes(word));
}

function StatusRow({ label, status }: { label: string; status: { text: string; tone: Tone } }) {
  return (
    <div className="flex justify-between gap-3 border-t border-kit-line py-[11px]">
      <span>{label}</span>
      <span className={`inline-flex items-center gap-2 text-kit-small ${TONES[status.tone]}`}>
        <span aria-hidden="true" className={`size-2 flex-none rounded-full ${DOTS[status.tone]}`} />
        {status.text}
      </span>
    </div>
  );
}

/** Tek karakter kartı (05): resim 260 px, ad, kısa tanım, iki durum satırı ve duruma göre eylemler. */
export function CharacterCard({ entry, busy, onResume }: { entry: CharacterEntry; busy?: boolean; onResume: (entry: CharacterEntry) => void }) {
  const { t } = useI18n();
  const { summary } = entry;
  const { primary, secondary } = cardActions(entry);
  const sub = entry.description || entry.role;
  return (
    <article data-part="karakter-karti" className="flex flex-col overflow-hidden rounded-2xl border border-kit-line bg-kit-card">
      <Link href={characterHref(entry.id)} aria-label={t("characters.lib.open", { name: entry.name })} className="kit-focus block h-[260px] overflow-hidden bg-kit-field">
        {summary.image
          ? <img src={`/api/assets/${summary.image}`} alt="" className={summary.drawn ? "size-full bg-[#202024] object-contain" : "size-full object-cover object-[50%_8%]"} />
          : <span className="flex size-full items-center justify-center text-kit-soft">{t("characters.lib.noImage")}</span>}
      </Link>
      <div className="flex flex-1 flex-col gap-3.5 px-[18px] pt-4 pb-[18px]">
        <div className="min-w-0">
          <h2 className="truncate text-[17px]/[25px] font-semibold text-kit-text" title={entry.name}>{entry.name}</h2>
          {sub && <p className="line-clamp-1 text-kit text-kit-soft" title={sub}>{sub}</p>}
        </div>
        <div>
          <StatusRow label={t("characters.lib.row.photo")} status={photoStatus(summary, t)} />
          <StatusRow label={t("characters.lib.row.vector")} status={vectorStatus(summary, t)} />
        </div>
        {(primary || secondary) && (
          <div className="mt-auto flex flex-wrap gap-2">
            {primary?.type === "resume" && <Dugme look="light" busy={busy} onClick={() => onResume(entry)}>{t("characters.lib.action.resume")}</Dugme>}
            {primary?.type === "continue" && <Dugme look="light" href={primary.href}>{t("characters.lib.action.resume")}</Dugme>}
            {primary?.type === "use" && <Menu label={t("characters.lib.use.label", { name: entry.name })} trigger={{ text: t("characters.lib.action.use") }} items={useItems(entry, t)} />}
            {secondary && <Dugme look="ghost" href={secondary.href}>{t(`characters.lib.action.${secondary.id}`)}</Dugme>}
          </div>
        )}
      </div>
    </article>
  );
}
