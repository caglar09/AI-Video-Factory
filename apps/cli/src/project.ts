import { resolve } from "node:path";
import { backupStore } from "@ys/pipeline";
import { INBOX_PROJECT_ID, isProjectDeleteMode, ProjectRepo, updateLinks, type MemberType } from "@ys/pipeline/light";
import { deleteProjectById, EpisodeRepo, getProjectDeleteImpact } from "@ys/pipeline/service";
import type { AssetStore } from "@ys/storage";

export interface ProjectCommandDeps {
  store: AssetStore;
  /** Silinen videoların render klasörleri. */
  workDir: string;
  print: (line: string) => void;
}

export interface ProjectOptions {
  mode?: string;
  work?: string[];
  item?: string[];
  character?: string;
}

const USAGE = "Kullanım: project list | project link|unlink <proje> [--work id]... [--item id]... [--character id] | project delete <proje> --mode keep|with-works";

/** `ys project …`: proje listesi, üyelik ve kipli silme. */
export async function projectCommand(deps: ProjectCommandDeps, sub: string | undefined, projectId: string | undefined, options: ProjectOptions): Promise<void> {
  const projects = new ProjectRepo(deps.store);
  if (sub === "list") {
    for (const project of await projects.list()) {
      if (project.deletedAt || project.id === INBOX_PROJECT_ID) continue;
      deps.print(`${project.id}  ${project.name}`);
    }
    return;
  }
  if (!projectId || (sub !== "link" && sub !== "unlink" && sub !== "delete")) throw new Error(USAGE);

  if (sub !== "delete") {
    const targets = [
      ...(options.work ?? []).map((id) => ({ type: "work" as MemberType, id })),
      ...(options.item ?? []).map((id) => ({ type: "item" as MemberType, id })),
      ...(options.character ? [{ type: "character" as MemberType, id: options.character }] : []),
    ];
    if (targets.length === 0) throw new Error("En az bir --work, --item ya da --character gerekli");
    const results = await updateLinks(deps.store, { targets, ...(sub === "link" ? { add: [projectId] } : { remove: [projectId] }) });
    for (const result of results) deps.print(`${result.type} ${result.id}: ${result.projects.join(", ") || "projesiz"}`);
    return;
  }

  const serviceDeps = {
    store: deps.store,
    repo: new EpisodeRepo(deps.store),
    workDirOf: (id: string) => resolve(deps.workDir, id),
    forgetJob: () => {},
    // CLI'nin kendi iş listesi yoktur; çalışan iş kilitten ve canlılık damgasından anlaşılır.
    isBusy: async (_id: string, _state: unknown, fileStatus: string) => fileStatus === "running",
    getJob: () => undefined,
  };
  if (!isProjectDeleteMode(options.mode)) {
    const impact = await getProjectDeleteImpact(serviceDeps, projectId);
    if (!impact) throw new Error(`Proje bulunamadı ya da silinemez: ${projectId}`);
    deps.print(`"${impact.project.name}" projesi için --mode gerekli; hiçbir şey silinmedi.`);
    deps.print(`  --mode keep        ${impact.keep.moved} üretim silinmez, "Projesiz üretimler"e geçer`);
    deps.print(`  --mode with-works  ${impact.withWorks.deleted} üretim kalıcı olarak silinir, ${impact.withWorks.shared} üretim başka projede ya da bir karakterde kullanıldığı için kalır`);
    process.exitCode = 1;
    return;
  }
  const result = await deleteProjectById(serviceDeps, projectId, options.mode);
  deps.print(options.mode === "keep"
    ? `Proje silindi; ${result.moved} üretim korundu.`
    : `Proje silindi; ${result.deleted} üretim silindi, ${result.kept} üretim başka projede ya da bir karakterde kullanıldığı için kaldı.`);
}

/** `ys backup`: kayıtları `.data/backups` altına yedekler ve neyin alınmadığını söyler. */
export async function backupCommand(store: AssetStore, dir: string, print: (line: string) => void): Promise<void> {
  const result = await backupStore(store, dir);
  print(`Yedek: ${result.file} (${result.files} dosya, ${(result.bytes / 1024 / 1024).toFixed(1)} MB)`);
  print(`Alınmadı: gizli dosyalar (secrets.json, .env) ve görsel/ses/video/3D dosyaları (${result.excludedMedia} dosya). Onları ayrıca saklayın.`);
}
