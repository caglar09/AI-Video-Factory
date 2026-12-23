import { projectHref, toolHref, toolsHref } from "../../../lib/routes";
import { WORK_KINDS_BY_ID, type WorkKindId, isCardApproved, isCardShaky, isCardUsable, type CharacterIdentityCard } from "@ys/core";
import { stylePackOf } from "@ys/core/styles";
import { VideoWorkInput } from "@ys/core/video-presets";
import { CHARACTER_BANK_ID, CharacterRepository, INBOX_PROJECT_ID, ProjectRepo, listLibraryCharacters, loadStyleSamples, summarizeSeries } from "@ys/pipeline/light";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { MessageKey } from "../../../lib/i18n";
import { getI18n } from "../../../lib/locale";
import { getJob, repo, store } from "../../../lib/server";
import { CharacterCreate } from "../../characters/character-create";
import { FootageForm } from "../../footage-form";
import { GameAssetForm } from "../../game-asset-form";
import { Model3dForm } from "../../model3d-form";
import { MotionForm } from "../../motion-form";
import { NewEpisodeForm } from "../../new-episode-form";
import { PhotoForm } from "../../photo-form";
import { YoutubeForm } from "../../youtube-form";

export const dynamic = "force-dynamic";

const statusOf = (card: CharacterIdentityCard | null | undefined) => (card ? (isCardApproved(card) ? "ready" as const : "draft" as const) : undefined);

function videoTabHref(kind: string | undefined, project: string | undefined): string {
  const query = new URLSearchParams();
  if (kind) query.set("kind", kind);
  if (project) query.set("project", project);
  return toolHref("video", query);
}

export default async function CreateKindPage({
  params,
  searchParams,
}: {
  params: Promise<{ kind: string }>;
  searchParams: Promise<{ series?: string; kind?: string; characterId?: string; project?: string; ref?: string; fromWork?: string; photo?: string; name?: string; description?: string; role?: string; pack?: string; lineStyle?: string; reference?: string }>;
}) {
  const { kind: rawKind } = await params;
  if (!Object.hasOwn(WORK_KINDS_BY_ID, rawKind)) notFound();
  const kind = rawKind as WorkKindId;
  const [query, { t }] = await Promise.all([searchParams, getI18n()]);
  const wanted = query.project?.trim() || undefined;
  const fromWork = query.fromWork?.trim() || undefined;
  const sourceWork = wanted && fromWork ? await new ProjectRepo(store()).getWork(wanted, fromWork).catch(() => null) : null;
  // Silinmiş ya da olmayan proje formlara ve bağlantılara taşınmaz, ekran projesiz açılır; kaynak işin girdisi yine okunur.
  const live = wanted === INBOX_PROJECT_ID || (wanted !== undefined && await new ProjectRepo(store()).get(wanted).then((record) => record !== null && !record.deletedAt, () => false));
  const project = live ? wanted : undefined;
  const sourceInput = sourceWork?.kind === kind ? sourceWork.input : undefined;
  const sourceVideoInput = kind === "video" ? VideoWorkInput.safeParse(sourceInput) : undefined;
  const sourceEpisode = sourceVideoInput?.success ? await repo().load(sourceVideoInput.data.episodeId).catch(() => null) : null;
  const backHref = project ? projectHref(project) : toolsHref();
  const backLabel = project ? t("projects.open") : t("create.back");

  if (kind === "video") {
    const storage = store();
    const characters = new CharacterRepository(storage);
    const [list, library, samples, shared] = await Promise.all([
      repo().summaries(),
      listLibraryCharacters(storage),
      loadStyleSamples(storage),
      characters.list(),
    ]);
    const series = summarizeSeries(list.episodes.filter((e) => e.input.topic !== "render demo"));
    const bank = await Promise.all(
      library
        .filter((c) => c.pack && stylePackOf(c.pack))
        .map(async (character) => {
          const record = shared.find(
            (item) => item.vector?.bankKey === character.key || (item.source.type === "bank" && item.source.key === character.key),
          );
          const card = record ? await characters.getIdentityCard(record.id) : null;
          return { ...character, identityCardStatus: statusOf(card) };
        }),
    );
    const drawingNeeded = await Promise.all(
      shared
        .filter((character) => character.source.type === "studio" && !character.vector)
        .map(async (character) => ({
          id: character.id,
          name: character.name,
          description: character.description,
          identityCardStatus: statusOf(await characters.getIdentityCard(character.id)),
        })),
    );
    const cardOptions = (
      await Promise.all(
        shared.map(async (character) => {
          const card = await characters.getIdentityCard(character.id);
          const draft = !isCardApproved(card);
          return { id: character.id, name: character.name, usable: isCardUsable(card), draft, partial: !draft && isCardShaky(card!) };
        }),
      )
    )
      .filter((c) => c.usable)
      .map(({ id, name, draft, partial }) => ({ id, name, ...(draft ? { draft: true } : {}), ...(partial ? { partial: true } : {}) }));
    const footage = query.kind === "footage";
    const youtube = query.kind === "youtube";
    const motion = query.kind === "motion";
    const topic = query.kind === "topic";
    const video = !footage && !youtube && !motion && !topic;
    const tab = (on: boolean) => `rounded-lg px-3 py-1.5 text-sm ${on ? "bg-accent/15 text-accent" : "text-muted hover:text-white"}`;
    const headingKey: MessageKey = footage ? "footage.title" : youtube ? "youtube.title" : motion ? "film.title" : video ? "video.title" : "form.title";
    const subtitleKey: MessageKey = footage ? "footage.subtitle" : youtube ? "youtube.subtitle" : motion ? "film.subtitle" : video ? "video.subtitle" : "form.subtitle";

    return (
      <div className="grid gap-6">
        <div className="grid gap-1">
          <Link href={backHref} className="flex w-fit items-center gap-1 text-sm text-muted hover:text-white">
            <ArrowLeft size={14} /> {backLabel}
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">{t(headingKey)}</h1>
          <p className="text-sm text-muted">{t(subtitleKey)}</p>
          <nav className="mt-2 flex flex-wrap gap-2">
            <Link href={videoTabHref(undefined, project)} className={tab(video)} aria-current={video ? "page" : undefined}>
              {t("work.kind.video.title")}
            </Link>
            <Link href={videoTabHref("topic", project)} className={tab(topic)} aria-current={topic ? "page" : undefined}>
              {t("footage.tab.topic")}
            </Link>
            <Link href={videoTabHref("footage", project)} className={tab(footage)} aria-current={footage ? "page" : undefined}>
              {t("footage.tab.footage")}
            </Link>
            <Link href={videoTabHref("youtube", project)} className={tab(youtube)} aria-current={youtube ? "page" : undefined}>
              {t("youtube.tab")}
            </Link>
            <Link href={videoTabHref("motion", project)} className={tab(motion)} aria-current={motion ? "page" : undefined}>
              {t("film.tab")}
            </Link>
          </nav>
        </div>
        {footage ? (
          <FootageForm projectId={project} />
        ) : youtube ? (
          <YoutubeForm projectId={project} />
        ) : motion ? (
          <MotionForm projectId={project} />
        ) : (
          <NewEpisodeForm
            video={video}
            projectId={project}
            series={series}
            initialSeries={query.series || sourceEpisode?.input.series || undefined}
            initialPresenter={query.characterId || (sourceVideoInput?.success ? sourceVideoInput.data.characterIds?.[0] : undefined)}
            initialTopic={sourceEpisode?.input.topic}
            initialVideoInput={sourceVideoInput?.success ? sourceVideoInput.data : undefined}
            initialMotionMode={sourceEpisode?.input.motionMode}
            bank={bank}
            drawingNeeded={drawingNeeded}
            cardOptions={cardOptions}
            samples={samples}
          />
        )}
      </div>
    );
  }

  if (kind === "character") {
    const storage = store();
    const [library, list] = await Promise.all([listLibraryCharacters(storage), repo().summaries()]);
    return (
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link href={backHref} className="flex w-fit items-center gap-1 text-sm text-muted hover:text-white">
            <ArrowLeft size={14} /> {backLabel}
          </Link>
          <Link href="/characters" className="text-sm text-accent hover:underline">
            {t("characters.back")} →
          </Link>
        </div>
        <header>
          <h1 className="text-2xl font-semibold tracking-tight">{t("work.kind.character.title")}</h1>
          <p className="mt-1 text-sm text-muted">{t("work.kind.character.description")}</p>
        </header>
        <CharacterCreate
          initial={library}
          series={summarizeSeries(list.episodes).map((s) => s.name)}
          initialJob={getJob(CHARACTER_BANK_ID) ?? null}
          initialInput={sourceInput}
          initialProjectId={project}
          photoId={query.photo || undefined}
          initialKind={query.kind === "video" ? "video" : "identity"}
          // Başarısız çizgi çiziminin bağlantısı formu aynı alanlarla açar (eski `/characters?kind=video&…`).
          bankDraft={query.kind === "video" ? { name: query.name, description: query.description, role: query.role, pack: query.pack, lineStyle: query.lineStyle, reference: query.reference } : undefined}
        />
      </div>
    );
  }

  if (kind === "photo") {
    return (
      <div className="mx-auto max-w-5xl space-y-4">
        <Link href={backHref} className="flex w-fit items-center gap-1 text-sm text-muted hover:text-white">
          <ArrowLeft size={14} /> {backLabel}
        </Link>
        <PhotoForm initialInput={sourceInput} initialProjectId={project} />
      </div>
    );
  }

  if (kind === "model3d") {
    return (
      <div className="mx-auto max-w-5xl space-y-4">
        <Link href={backHref} className="flex w-fit items-center gap-1 text-sm text-muted hover:text-white">
          <ArrowLeft size={14} /> {backLabel}
        </Link>
        <Model3dForm initialInput={sourceInput} initialProjectId={project} />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <Link href={backHref} className="flex w-fit items-center gap-1 text-sm text-muted hover:text-white">
        <ArrowLeft size={14} /> {backLabel}
      </Link>
      <GameAssetForm initialInput={sourceInput} initialProjectId={project} />
    </div>
  );
}
