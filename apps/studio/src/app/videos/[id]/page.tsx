import { EpisodeScreen } from "../../episodes/[id]/episode-screen";

export const dynamic = "force-dynamic";

export default function VideoPage({ params }: { params: Promise<{ id: string }> }) {
  return EpisodeScreen({ params });
}
