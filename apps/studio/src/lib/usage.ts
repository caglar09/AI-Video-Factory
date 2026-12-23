import { workDetailHref } from "./routes";
import "server-only";
import { isShownProject, liveLockForKey, ProjectRepo, workStatus, type WorkState } from "@ys/pipeline/light";
import { getJson, type AssetStore } from "@ys/storage";
import { getJob } from "./server";

export interface WorkUsage {
  key: string;
  href: string;
  title: string;
  kind: string;
  /** İşin birleşik durumu (iş kaydı, çalışan iş ve canlı kilitten türetilir). */
  status?: string;
  /** İşin projesi ve kimliği (iş sayfasına gitmeden silmek için). */
  projectId?: string;
  workId?: string;
}

/** İşin ne ürettiğini anlatan kısa konu: istem, ad ya da konu; yoksa boş. */
export function workSubject(input: Record<string, unknown>): string | undefined {
  const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : undefined);
  const names = Array.isArray(input.names) ? input.names.filter((n): n is string => typeof n === "string" && Boolean(n.trim())).join(", ") : "";
  const recipe = input.model3dRecipe as { title?: unknown } | undefined;
  const subject = text(input.prompt) ?? text(input.topic) ?? text(input.name) ?? text(recipe?.title) ?? (names || undefined) ?? text(input.description);
  return subject && subject.length > 80 ? `${subject.slice(0, 79)}…` : subject;
}

export async function scanWorkUsage(store: AssetStore, matches: (work: { id: string; projectId: string; kind: string; input: Record<string, unknown> }) => boolean, limit = 500) {
  const projects = await new ProjectRepo(store).list();
  const repo = new ProjectRepo(store);
  // Projesiz işin başlığında proje adı yoktur; her proje için bir kez bakılır.
  const names = new Map<string, Promise<string | undefined>>();
  const nameOf = (id: string): Promise<string | undefined> => {
    const project = projects.find((entry) => entry.id === id);
    if (!project) return Promise.resolve(id);
    if (!names.has(id)) names.set(id, repo.listWorks(id).then((works) => (isShownProject(project, works) ? project.name : undefined)));
    return names.get(id)!;
  };
  const keys = (await store.list("projects/")).filter((key) => /^projects\/[^/]+\/works\/[^/]+\/state\.json$/.test(key));
  const selected = keys.slice(0, limit);
  const uses: WorkUsage[] = [];
  // Her seferinde en çok dört küçük iş kaydı belleğe alınır.
  for (let i = 0; i < selected.length; i += 4) {
    const rows = await Promise.all(selected.slice(i, i + 4).map((key) => getJson<{ id: string; projectId: string; kind: string; input: Record<string, unknown> }>(store, key).catch(() => null)));
    for (const work of rows) {
      if (!work || !matches(work)) continue;
      const input = work.input;
      const name = workSubject(input);
      let status: string | undefined;
      if (work.kind !== "video" && typeof (work as { done?: unknown }).done === "object") {
        // Çalışan iş ya da canlı kilit varsa "takıldı" değil "çalışıyor" görünmeli.
        const locked = await liveLockForKey(store, `${work.projectId}/${work.id}`, `projects/${work.projectId}/works/${work.id}/lock`).catch(() => Boolean((work as { activeStage?: unknown }).activeStage));
        const jobStatus = getJob(work.id)?.status;
        status = workStatus(work as unknown as WorkState, { ...(jobStatus === "running" ? { jobStatus } : {}), locked: Boolean(locked) }).status;
      }
      uses.push({ key: `${work.projectId}-${work.id}`, href: workDetailHref(work.projectId, work.id), title: [await nameOf(work.projectId), name || work.id.slice(0, 8)].filter(Boolean).join(" · "), kind: work.kind, projectId: work.projectId, workId: work.id, ...(status ? { status } : {}) });
    }
  }
  return { uses, truncated: keys.length > selected.length };
}
