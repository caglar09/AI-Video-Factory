import { notFound } from "next/navigation";
import { repo } from "../../../lib/server";
import type { Tab } from "./parts";
import { EpisodeView } from "./episode-view";
import { UsagePanel } from "../../library/[itemId]/usage-panel";

export async function EpisodeScreen({ params, initialTab }: { params: Promise<{ id: string }>; initialTab?: Tab }) {
  const { id } = await params;
  try {
    await repo().load(id);
  } catch {
    notFound();
  }
  return <><EpisodeView id={id} initialTab={initialTab} /><div className="mx-auto max-w-6xl px-4 py-6"><UsagePanel episodeId={id} /></div></>;
}
