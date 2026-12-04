import "server-only";
import { ProjectRepo } from "@ys/pipeline/light";
import { getJson, type AssetStore } from "@ys/storage";

export interface WorkUsage {
  key: string;
  href: string;
  title: string;
  kind: string;
}

export async function scanWorkUsage(store: AssetStore, matches: (work: { id: string; projectId: string; kind: string; input: Record<string, unknown> }) => boolean, limit = 500) {
  const projects = await new ProjectRepo(store).list();
  const names = new Map(projects.map((project) => [project.id, project.name]));
  const keys = (await store.list("projects/")).filter((key) => /^projects\/[^/]+\/works\/[^/]+\/state\.json$/.test(key));
  const selected = keys.slice(0, limit);
  const uses: WorkUsage[] = [];
  // Her seferinde en çok dört küçük iş kaydı belleğe alınır.
  for (let i = 0; i < selected.length; i += 4) {
    const rows = await Promise.all(selected.slice(i, i + 4).map((key) => getJson<{ id: string; projectId: string; kind: string; input: Record<string, unknown> }>(store, key).catch(() => null)));
    for (const work of rows) {
      if (!work || !matches(work)) continue;
      const input = work.input;
      const name = typeof input.name === "string" ? input.name : typeof input.topic === "string" ? input.topic : undefined;
      uses.push({ key: `${work.projectId}-${work.id}`, href: `/projects/${work.projectId}/works/${work.id}`, title: `${names.get(work.projectId) ?? work.projectId} · ${work.kind}${name ? ` · ${name}` : ""} · ${work.id.slice(0, 8)}`, kind: work.kind });
    }
  }
  return { uses, truncated: keys.length > selected.length };
}
