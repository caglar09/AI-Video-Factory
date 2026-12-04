import { RouteNotFound } from "../../ui/route-not-found";

export default async function CharactersNotFound() {
  return await RouteNotFound({ backHref: "/characters", backKey: "state.section.characters" });
}
