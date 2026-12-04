import { RouteNotFound } from "../../ui/route-not-found";

export default async function CreateNotFound() {
  return await RouteNotFound({ backHref: "/create", backKey: "state.section.create" });
}
