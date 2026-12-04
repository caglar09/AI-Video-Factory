import { RouteNotFound } from "../../ui/route-not-found";

export default async function LibraryNotFound() {
  return await RouteNotFound({ backHref: "/library", backKey: "state.section.library" });
}
