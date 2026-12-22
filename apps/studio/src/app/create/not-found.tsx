import { toolsHref } from "../../lib/routes";
import { RouteNotFound } from "../../ui/route-not-found";

export default async function CreateNotFound() {
  return await RouteNotFound({ backHref: toolsHref(), backKey: "state.section.create" });
}
