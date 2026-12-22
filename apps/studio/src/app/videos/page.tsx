import type { LibraryParams } from "../../lib/library";
import { VideosScreen } from "./videos-screen";

export const dynamic = "force-dynamic";

export default function VideosPage({ searchParams }: { searchParams: Promise<LibraryParams> }) {
  return VideosScreen({ searchParams });
}
