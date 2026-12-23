import { getI18n } from "../../lib/locale";
import { loadProjectsView } from "../../lib/projects";
import { ProjectsView } from "./projects-view";

export const dynamic = "force-dynamic";

/** Projeler (12): kaldığın proje, öteki projeler ve "Projesiz üretimler". Süren iş varken ekran kendini yeniler. */
export default async function ProjectsPage() {
  const { locale } = await getI18n();
  return <ProjectsView {...await loadProjectsView(locale)} />;
}
