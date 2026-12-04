import { RouteNotFound } from "../../ui/route-not-found";

export default async function EpisodesNotFound() {
  return await RouteNotFound({ backHref: "/videos", backKey: "state.section.episodes" });
}
