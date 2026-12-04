"use client";

import { RouteError } from "../../ui/route-states";

export default function CharactersError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <RouteError error={error} reset={reset} backHref="/characters" backKey="state.section.characters" />;
}
