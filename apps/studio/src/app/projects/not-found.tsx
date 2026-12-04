import { RouteNotFound } from "../../ui/route-not-found";

export default async function ProjectsNotFound() {
  return await RouteNotFound({ backHref: "/projects", backKey: "state.section.projects" });
}
