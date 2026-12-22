import { CONNECTIONS_HREF } from "../../lib/routes";
import { RouteNotFound } from "../../ui/route-not-found";

export default async function SettingsNotFound() {
  return await RouteNotFound({ backHref: CONNECTIONS_HREF, backKey: "state.section.settings" });
}
