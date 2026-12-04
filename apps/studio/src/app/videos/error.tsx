"use client";

import { RouteError } from "../../ui/route-states";

export default function VideosError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <RouteError error={error} reset={reset} backHref="/videos" backKey="state.section.videos" />;
}
