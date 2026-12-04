import { stylePackOf } from "@ys/core/styles";
import { CharacterRepository, listLibraryCharacters, loadStyleSamples, summarizeSeries } from "@ys/pipeline/light";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { getI18n } from "../../../lib/locale";
import { repo, store } from "../../../lib/server";
import { NewEpisodeForm } from "../../new-episode-form";
import { FootageForm } from "../../footage-form";
import { YoutubeForm } from "../../youtube-form";
import { MotionForm } from "../../motion-form";

export const dynamic = "force-dynamic";

/**
 * Yeni bölüm sayfası: form tam genişlikte. "?series=Ad" ile açılırsa ayarlar o serinin son bölümünden dolar;
 * "?kind=footage" kendi görüntünden Short formunu, "?kind=youtube" YouTube videosundan Short analizini açar.
 */
export default async function NewEpisodePage({ searchParams }: { searchParams: Promise<{ series?: string; kind?: string; characterId?: string; project?: string }> }) {
  const characters = new CharacterRepository(store());
  const [list, { t }, params, library, samples, shared] = await Promise.all([repo().summaries(), getI18n(), searchParams, listLibraryCharacters(store()), loadStyleSamples(store()), characters.list()]);
  const series = summarizeSeries(list.episodes.filter((e) => e.input.topic !== "render demo"));
  // Karakter bankasından seçilebilenler: stili bir paketle yeniden kurulabilenler.
  const bank = await Promise.all(library.filter((c) => c.pack && stylePackOf(c.pack)).map(async (character) => {
    const record = shared.find((item) => item.vector?.bankKey === character.key || item.source.type === "bank" && item.source.key === character.key);
    const card = record ? await characters.getIdentityCard(record.id) : null;
    return { ...character, identityCardStatus: card?.status };
  }));
  const drawingNeeded = await Promise.all(shared.filter((character) => character.source.type === "studio" && !character.vector).map(async (character) => ({
    id: character.id,
    name: character.name,
    description: character.description,
    identityCardStatus: (await characters.getIdentityCard(character.id))?.status,
  })));
  const footage = params.kind === "footage";
  const youtube = params.kind === "youtube";
  const motion = params.kind === "motion";
  const video = params.kind === "video";
  const topic = !footage && !youtube && !motion && !video;
  const tab = (on: boolean) => `rounded-lg px-3 py-1.5 text-sm ${on ? "bg-accent/15 text-accent" : "text-muted hover:text-white"}`;
  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <Link href="/" className="flex w-fit items-center gap-1 text-sm text-muted hover:text-white">
          <ArrowLeft size={14} /> {t("form.back")}
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">{t(footage ? "footage.title" : youtube ? "youtube.title" : motion ? "film.title" : video ? "video.title" : "form.title")}</h1>
        <p className="text-sm text-muted">{t(footage ? "footage.subtitle" : youtube ? "youtube.subtitle" : motion ? "film.subtitle" : video ? "video.subtitle" : "form.subtitle")}</p>
        <nav className="mt-2 flex gap-2">
          <Link href="/episodes/new" className={tab(topic)} aria-current={topic ? "page" : undefined}>{t("footage.tab.topic")}</Link>
          <Link href="/episodes/new?kind=footage" className={tab(footage)} aria-current={footage ? "page" : undefined}>{t("footage.tab.footage")}</Link>
          <Link href="/episodes/new?kind=youtube" className={tab(youtube)} aria-current={youtube ? "page" : undefined}>{t("youtube.tab")}</Link>
          <Link href="/episodes/new?kind=motion" className={tab(motion)} aria-current={motion ? "page" : undefined}>{t("film.tab")}</Link>
          <Link href="/episodes/new?kind=video" className={tab(video)} aria-current={video ? "page" : undefined}>{t("work.kind.video.title")}</Link>
        </nav>
      </div>
      {footage ? <FootageForm projectId={params.project} /> : youtube ? <YoutubeForm projectId={params.project} /> : motion ? <MotionForm projectId={params.project} /> : <NewEpisodeForm video={video} projectId={params.project} series={series} initialSeries={params.series || undefined} initialPresenter={params.characterId} bank={bank} drawingNeeded={drawingNeeded} samples={samples} />}
    </div>
  );
}
