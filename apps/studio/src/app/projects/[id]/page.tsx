import { WORK_KINDS, type WorkKindId } from "@ys/core";
import { listCustomStyles, loadStyleSamples } from "@ys/pipeline/light";
import { notFound } from "next/navigation";
import { getI18n } from "../../../lib/locale";
import { loadProjectScreen } from "../../../lib/project-screen";
import { loadProjectDetail } from "../../../lib/projects";
import { store } from "../../../lib/server";
import { AutoRefresh } from "../../auto-refresh";
import { ProjectView } from "./project-view";
import ProjectTabPage from "./[tab]/page";

export const dynamic = "force-dynamic";

export default async function ProjectDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams?: Promise<Record<string, string | undefined>> }) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (query?.view === "library") return ProjectTabPage({ params: Promise.resolve({ id, tab: "library" }), searchParams });
  const [detail, samples, styles] = await Promise.all([loadProjectDetail(id).catch(() => null), loadStyleSamples(store()), listCustomStyles(store())]);
  if (!detail) notFound();
  const { locale } = await getI18n();
  const { characters, videos, next } = await loadProjectScreen(detail, locale);
  const kind = WORK_KINDS.find((item) => item === query?.kind) as WorkKindId | undefined;
  return <>{detail.summary.running > 0 && <AutoRefresh everyMs={4000} />}<ProjectView detail={detail} initialKind={kind} next={next} characters={characters} videos={videos} picked={query?.characterId} samples={samples} customs={styles.map(({ id, recipe }) => ({ id, name: recipe.name, palette: recipe.palette, realistic: recipe.realistic }))} /></>;
}
