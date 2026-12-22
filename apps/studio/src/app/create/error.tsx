"use client";

import { toolsHref } from "../../lib/routes";
import { RouteError } from "../../ui/route-states";

export default function CreateError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <RouteError error={error} reset={reset} backHref={toolsHref()} backKey="state.section.create" />;
}
