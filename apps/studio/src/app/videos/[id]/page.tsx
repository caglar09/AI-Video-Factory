import { notFound } from "next/navigation";
import { videoStopHref } from "../../../lib/routes";
import { currentStop } from "../../../lib/stops";
import { loadVideoPage } from "../../../lib/video-page";
import { VideoEntry } from "./video-entry";

export const dynamic = "force-dynamic";

/** `/videos/<id>` etkin durağa gider; eski sekme karması (`#costs` gibi) varsa onun durağına (karma sunucuya gelmez). */
export default async function VideoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const page = await loadVideoPage(id);
  if (!page) notFound();
  return <VideoEntry id={id} href={videoStopHref(id, currentStop(page.state, page.status))} />;
}
