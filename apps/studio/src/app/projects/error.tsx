"use client";

import { RouteError } from "../../ui/route-states";

export default function ProjectsError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <RouteError error={error} reset={reset} backHref="/projects" backKey="state.section.projects" />;
}
