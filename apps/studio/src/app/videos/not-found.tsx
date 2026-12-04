import { RouteNotFound } from "../../ui/route-not-found";

export default async function VideosNotFound() {
  return await RouteNotFound({ backHref: "/videos", backKey: "state.section.videos" });
}
