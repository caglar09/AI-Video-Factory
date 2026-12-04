"use client";

import { RouteError } from "../../ui/route-states";

export default function CreateError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <RouteError error={error} reset={reset} backHref="/create" backKey="state.section.create" />;
}
