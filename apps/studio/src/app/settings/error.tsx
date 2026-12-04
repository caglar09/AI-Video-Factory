"use client";

import { RouteError } from "../../ui/route-states";

export default function SettingsError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <RouteError error={error} reset={reset} backHref="/settings/agents" backKey="state.section.settings" />;
}
