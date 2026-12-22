import { notFound } from "next/navigation";
import { EpisodeScreen } from "../../../episodes/[id]/episode-screen";
import { VIDEO_STOP_TABS } from "../../../../lib/routes";

export const dynamic = "force-dynamic";

export default async function VideoStopPage({ params }: { params: Promise<{ id: string; stop: string }> }) {
  const { id, stop } = await params;
  if (!Object.hasOwn(VIDEO_STOP_TABS, stop)) notFound();
  return EpisodeScreen({ params: Promise.resolve({ id }), initialTab: VIDEO_STOP_TABS[stop as keyof typeof VIDEO_STOP_TABS] });
}
