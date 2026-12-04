import { notFound } from "next/navigation";
import { repo } from "../../../lib/server";
import { EpisodeView } from "./episode-view";
import { UsagePanel } from "../../library/[itemId]/usage-panel";

export const dynamic = "force-dynamic";

export default async function EpisodePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    await repo().load(id);
  } catch {
    notFound();
  }
  return <><EpisodeView id={id} /><div className="mx-auto max-w-6xl px-4 py-6"><UsagePanel episodeId={id} /></div></>;
}
