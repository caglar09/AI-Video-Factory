"use client";

import { CONNECTIONS_HREF } from "../../lib/routes";
import { RouteError } from "../../ui/route-states";

export default function SettingsError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <RouteError error={error} reset={reset} backHref={CONNECTIONS_HREF} backKey="state.section.settings" />;
}
