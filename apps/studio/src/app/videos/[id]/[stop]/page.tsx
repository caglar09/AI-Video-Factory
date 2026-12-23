import { notFound, redirect } from "next/navigation";
import { videoStopHref } from "../../../../lib/routes";
import { currentStop, isStopId, stopStatus } from "../../../../lib/stops";
import { loadVideoPage } from "../../../../lib/video-page";
import { VideoShell } from "../video-shell";

export const dynamic = "force-dynamic";

/** Video durağı ya da Ayrıntı. Türde olmayan ya da henüz açılmayan durak etkin durağa döner (yönlendirme 307). */
export default async function VideoStopPage({ params }: { params: Promise<{ id: string; stop: string }> }) {
  const { id, stop } = await params;
  if (stop !== "details" && !isStopId(stop)) notFound();
  const page = await loadVideoPage(id);
  if (!page) notFound();
  if (stop !== "details" && stopStatus(page.state, stop, page.status) === "locked") redirect(videoStopHref(id, currentStop(page.state, page.status)));
  return <VideoShell key={`${id}:${stop}`} id={id} stop={stop} projectName={page.projectName} projectId={page.projectId} />;
}
