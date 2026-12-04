import { RouteNotFound } from "../../ui/route-not-found";

export default async function SettingsNotFound() {
  return await RouteNotFound({ backHref: "/settings/agents", backKey: "state.section.settings" });
}
