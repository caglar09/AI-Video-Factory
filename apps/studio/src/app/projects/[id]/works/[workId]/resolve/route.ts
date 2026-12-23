import { CharacterRepository, listGallery, ProjectRepo } from "@ys/pipeline/light";
import { redirect } from "next/navigation";
import { isMissingEpisode } from "../../../../../../lib/api";
import { characterHref, jobHref, resultHref, videoHref, workDetailHref } from "../../../../../../lib/routes";
import { repo, store } from "../../../../../../lib/server";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string; workId: string }> }) {
  const { id, workId } = await params;
  const storage = store();
  const work = await new ProjectRepo(storage).getWork(id, workId).catch(() => null);
  // Silinmiş ya da bozuk adres: boş yanıt yerine iş sayfasının "bulunamadı" ekranı.
  if (!work) redirect(workDetailHref(id, workId));
  if (work.kind === "video" && typeof work.input.episodeId === "string") {
    const episode = await repo().load(work.input.episodeId).catch((error: unknown) => {
      if (!isMissingEpisode(error)) throw error;
      return null;
    });
    if (episode) redirect(videoHref(episode.id));
  }
  if (work.kind === "character" && typeof work.input.characterId === "string") {
    const character = await new CharacterRepository(storage).get(work.input.characterId);
    if (character) redirect(characterHref(character.id));
  }
  const outputs = await listGallery(storage, { sourceProjectId: id, workId, sort: "old" });
  // 3D model yeniden kurulunca yeni GLB yazılır: sonuç sayfası (onay orada, F11) işin güncel modelini açar.
  const current = (work.input.model3dOutput as { galleryItemId?: unknown } | undefined)?.galleryItemId;
  const output = (work.kind === "model3d" ? outputs.find((item) => item.id === current) ?? outputs.at(-1) : undefined) ?? outputs[0];
  redirect(output ? resultHref(output.id) : jobHref({ job: workId }));
}
