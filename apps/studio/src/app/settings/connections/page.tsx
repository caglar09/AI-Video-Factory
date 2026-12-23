import { loadAgentSettings } from "@ys/pipeline/light";
import { getStudioConfigSnapshot } from "../../../lib/config-api";
import { todaysHealth } from "../../../lib/connection-health";
import { getLocale } from "../../../lib/locale";
import { store } from "../../../lib/server";
import { ConnectionsView } from "./connections-view";

export const dynamic = "force-dynamic";

/** Bağlantılar (17). `?service=` bir denemenin servis kimliğidir (`fal:flux-dev`, `openai:omni`); satırı vurgulu ve odakta açılır. */
export default async function ConnectionsPage({ searchParams }: { searchParams: Promise<{ service?: string | string[] }> }) {
  const [{ service: asked }, locale, { acp }] = await Promise.all([searchParams, getLocale(), loadAgentSettings(store())]);
  const service = Array.isArray(asked) ? asked[0] : asked;
  const config = getStudioConfigSnapshot(locale);
  return <ConnectionsView key={service} initialConfig={config} initialAcp={acp} initialHealth={await todaysHealth(config, locale)} service={service} />;
}
