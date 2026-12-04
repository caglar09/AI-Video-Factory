"use client";

import { RouteError } from "../../ui/route-states";

export default function LibraryError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <RouteError error={error} reset={reset} backHref="/library" backKey="state.section.library" />;
}
