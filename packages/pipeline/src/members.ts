/**
 * Proje üyeliği (plan §7.2). İş ve galeri kayıtları değişmez; hangi projede göründükleri proje başına
 * `projects/<id>/members.json` dosyasında tutulur. Bu modül `works.ts`'in altında durur (onu yalnız tip olarak içe alır).
 */
import { GALLERY_ITEM_ID, GalleryItem, isLocalizedError, LocalizedError, msg, type Msg } from "@ys/core";
import type { AssetStore } from "@ys/storage";
import { CharacterRepository } from "./characters.ts";
import { acquireLockForKey } from "./lock.ts";
import type { Project, WorkState } from "./works.ts";

/** "Projesiz" sistem projesi: projesiz üretimler bu klasörde durur, üyelik vermez. */
export const INBOX_PROJECT_ID = "projesiz";

export type MemberType = "item" | "work" | "character";
export interface MemberEntry {
  type: MemberType;
  id: string;
  /** Yalnız işlerde: işin klasörünün projesi. */
  projectId?: string;
  at: string;
}
export interface Members {
  version: 1;
  added: MemberEntry[];
  removed: MemberEntry[];
}

export type MemberProject = Pick<Project, "id" | "kind" | "deletedAt" | "defaultCharacterIds">;
export type MemberWork = { id: string; projectId: string };
export type MemberItem = { id: string; source: { projectId: string; workId: string } };
export type MemberTarget = ({ type: "work" } & MemberWork) | ({ type: "item" } & MemberItem) | { type: "character"; id: string };

const PROJECT_ID = /^[a-z0-9][a-z0-9-]*$/;
const PROJECT_RECORD = /^projects\/([a-z0-9][a-z0-9-]*)\/project\.json$/;
const MEMBER_RETRIES = 25;
const LINKS_LOCK_KEY = "projects/.links.lock";
const LINKS_LOCK_WAIT_MS = 10_000;
const LINKS_LOCK_POLL_MS = 50;
const TYPES: readonly string[] = ["item", "work", "character"];
const decode = (bytes: Uint8Array): unknown => JSON.parse(new TextDecoder().decode(bytes));
const encode = (value: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(value));
const failed = (text: Msg, status: number): Error => Object.assign(new LocalizedError(text), { ysHttpStatus: status });

export const membersKey = (projectId: string): string => {
  if (!PROJECT_ID.test(projectId)) throw new LocalizedError(msg("err.work.invalidId", { id: projectId }));
  return `projects/${projectId}/members.json`;
};
export const emptyMembers = (): Members => ({ version: 1, added: [], removed: [] });

/** Sistem projesi ve silinmiş proje hiçbir şeye üyelik vermez. */
export const grantsMembership = (project: MemberProject): boolean => project.kind !== "inbox" && !project.deletedAt;

const has = (list: readonly MemberEntry[], type: MemberType, id: string): boolean => list.some((entry) => entry.type === type && entry.id === id);
const without = (list: readonly MemberEntry[], type: MemberType, id: string): MemberEntry[] => list.filter((entry) => entry.type !== type || entry.id !== id);

export function isWorkMember(project: MemberProject, members: Members, work: MemberWork): boolean {
  if (!grantsMembership(project)) return false;
  if (has(members.added, "work", work.id)) return true;
  return work.projectId === project.id && !has(members.removed, "work", work.id);
}

export function isItemMember(project: MemberProject, members: Members, item: MemberItem): boolean {
  if (!grantsMembership(project)) return false;
  if (has(members.added, "item", item.id)) return true;
  return !has(members.removed, "item", item.id) && isWorkMember(project, members, { id: item.source.workId, projectId: item.source.projectId });
}

export function isCharacterMember(project: MemberProject, members: Members, characterId: string): boolean {
  if (!grantsMembership(project) || has(members.removed, "character", characterId)) return false;
  return has(members.added, "character", characterId) || Boolean(project.defaultCharacterIds?.includes(characterId));
}

function isMember(project: MemberProject, members: Members, target: MemberTarget): boolean {
  if (target.type === "work") return isWorkMember(project, members, target);
  if (target.type === "item") return isItemMember(project, members, target);
  return isCharacterMember(project, members, target.id);
}

const sameList = (a: readonly MemberEntry[], b: readonly MemberEntry[]): boolean => a.length === b.length && a.every((entry, index) => entry === b[index]);
/** Hiçbir liste değişmediyse eski nesneyi döner; böylece boş yazma yapılmaz. */
const changed = (before: Members, added: MemberEntry[], removed: MemberEntry[]): Members =>
  sameList(before.added, added) && sameList(before.removed, removed) ? before : { version: 1, added, removed };

/** Hedefi projeye ekler. Zaten (klasörü ya da işi yoluyla) üyeyse `added`'a yazılmaz. */
export function linkMember(project: MemberProject, members: Members, target: MemberTarget, at: string): Members {
  const removed = without(members.removed, target.type, target.id);
  const cleared: Members = { version: 1, added: members.added, removed };
  if (isMember(project, cleared, target)) return changed(members, members.added, removed);
  const entry: MemberEntry = { type: target.type, id: target.id, ...(target.type === "work" ? { projectId: target.projectId } : {}), at };
  return changed(members, [...members.added, entry], removed);
}

/** Hedefi projeden çıkarır; dosya silinmez. Klasörü ya da işi yoluyla hâlâ üyeyse `removed`'a yazılır. */
export function unlinkMember(project: MemberProject, members: Members, target: MemberTarget, at: string): Members {
  const added = without(members.added, target.type, target.id);
  const cleared: Members = { version: 1, added, removed: members.removed };
  if (!isMember(project, cleared, target)) return changed(members, added, members.removed);
  return changed(members, added, [...members.removed, { type: target.type, id: target.id, at }]);
}

/** Video ön ayarının açtığı gizli proje: yalnız kendiliğinden açılan video işleri varsa (eskiler işlerinden tanınır). */
export function isAutoVideoProject(project: Pick<Project, "id" | "kind">, works: readonly WorkState[]): boolean {
  if (project.kind === "standard" || project.kind === "inbox") return false;
  const auto = works.every((work) => work.kind === "video" && work.input.projectCreatedForEpisode === true);
  return auto && (project.kind === "auto-video" || works.length > 0);
}

/** Listelerde adıyla görünen proje: sistem projesi, silinmiş proje ve eski gizli otomatik proje "projesiz"dir. */
export const isShownProject = (project: MemberProject, works: readonly WorkState[]): boolean => grantsMembership(project) && !isAutoVideoProject(project, works);

function validEntry(value: unknown): value is MemberEntry {
  if (!value || typeof value !== "object") return false;
  const entry = value as Partial<MemberEntry>;
  return TYPES.includes(entry.type as string) && typeof entry.id === "string" && typeof entry.at === "string";
}

/** Bozuk dosya boş sayılmaz: öyle sayılsaydı silme, başka projeye bağlı çıktıyı götürebilirdi. */
function parseMembers(bytes: Uint8Array | null, projectId: string): Members {
  if (!bytes) return emptyMembers();
  try {
    const value = decode(bytes) as Partial<Members>;
    if (value.version === 1 && Array.isArray(value.added) && value.added.every(validEntry) && Array.isArray(value.removed) && value.removed.every(validEntry)) {
      return value as Members;
    }
  } catch {
    // Aşağıdaki hataya düşer.
  }
  throw new LocalizedError(msg("err.members.invalid", { id: projectId }));
}

export async function readMembers(store: AssetStore, projectId: string): Promise<Members> {
  return parseMembers(await store.get(membersKey(projectId)), projectId);
}

/** Galeri indeksiyle aynı kalıp: oku, değiştir, CAS ile yaz; yarışı kaybeden yeniden dener. */
export async function updateMembers(store: AssetStore, projectId: string, update: (members: Members) => Members): Promise<Members> {
  const key = membersKey(projectId);
  if (!store.compareAndSwap) throw new LocalizedError(msg("err.members.unavailable"));
  for (let attempt = 0; attempt < MEMBER_RETRIES; attempt++) {
    const current = await store.get(key);
    const members = parseMembers(current, projectId);
    const next = update(members);
    if (next === members) return members;
    if (await store.compareAndSwap(key, current, encode(next), "application/json")) return next;
  }
  throw new LocalizedError(msg("err.members.busy"));
}

/** Tüm proje kayıtları (silinmişler ve sistem projesi dahil). Okunamayan kayıt atlanmaz, hata olur. */
export async function readProjectRecords(store: AssetStore): Promise<Project[]> {
  const ids = (await store.list("projects/")).flatMap((key) => PROJECT_RECORD.exec(key)?.[1] ?? []);
  return Promise.all(ids.map(async (id) => {
    try {
      return decode((await store.get(`projects/${id}/project.json`))!) as Project;
    } catch {
      throw new LocalizedError(msg("err.members.invalid", { id }));
    }
  }));
}

export interface MembershipIndex {
  workProjects(work: MemberWork): string[];
  itemProjects(item: MemberItem): string[];
  characterProjects(characterId: string): string[];
}

/** Üyelik verebilen projeler ve üyelik dosyaları; bir sorguda çok hedef sınanacaksa bir kez okunur. */
export async function membershipIndex(store: AssetStore): Promise<MembershipIndex> {
  const projects = (await readProjectRecords(store)).filter(grantsMembership);
  const rows = await Promise.all(projects.map(async (project) => ({ project, members: await readMembers(store, project.id) })));
  const where = (target: MemberTarget) => rows.filter(({ project, members }) => isMember(project, members, target)).map(({ project }) => project.id);
  return {
    workProjects: (work) => where({ type: "work", id: work.id, projectId: work.projectId }),
    itemProjects: (item) => where({ type: "item", id: item.id, source: item.source }),
    characterProjects: (id) => where({ type: "character", id }),
  };
}

async function homeWorks(store: AssetStore, projectId: string): Promise<WorkState[]> {
  const keys = (await store.list(`projects/${projectId}/works/`)).filter((key) => key.endsWith("/state.json"));
  return Promise.all(keys.map(async (key) => decode((await store.get(key))!) as WorkState));
}

/** Verilen kimliği depodaki kayda çözer; yoksa 404 taşıyan hata. */
async function resolveTarget(store: AssetStore, type: MemberType, id: string): Promise<MemberTarget> {
  if (type === "item") {
    const bytes = GALLERY_ITEM_ID.test(id) ? await store.get(`gallery/items/${id}.json`) : null;
    const item = bytes ? GalleryItem.safeParse(decode(bytes)) : undefined;
    if (!item?.success) throw failed(msg("err.gallery.notFound", { id }), 404);
    return { type, id, source: item.data.source };
  }
  if (type === "work") {
    const suffix = `/works/${id}/state.json`;
    const key = PROJECT_ID.test(id) ? (await store.list("projects/")).find((candidate) => candidate.endsWith(suffix)) : undefined;
    if (!key) throw failed(msg("mcp.work.notFound", { id }), 404);
    return { type, id, projectId: key.split("/")[1]! };
  }
  if (!PROJECT_ID.test(id) || !(await new CharacterRepository(store).get(id))) throw failed(msg("err.character.notFound", { id }), 404);
  return { type, id };
}

/** Hedefin üye olduğu projeler. Gizli otomatik projeler sayılmaz. */
async function visibleProjectsOf(store: AssetStore, target: MemberTarget): Promise<string[]> {
  const index = await membershipIndex(store);
  const ids = target.type === "work" ? index.workProjects(target) : target.type === "item" ? index.itemProjects(target) : index.characterProjects(target.id);
  if (target.type !== "work") return ids;
  const records = await readProjectRecords(store);
  const hidden = await Promise.all(ids.map(async (id) => isAutoVideoProject(records.find((record) => record.id === id)!, await homeWorks(store, id))));
  return ids.filter((_, at) => !hidden[at]);
}

export async function projectsOf(store: AssetStore, target: { type: MemberType; id: string }): Promise<string[]> {
  return visibleProjectsOf(store, await resolveTarget(store, target.type, target.id));
}

/**
 * "Bu çıktıyla üret" bağlantılarının açılacağı proje: çıktı kaynak projesinde görünüyorsa o, yoksa bağlandığı ilk
 * görünen proje, o da yoksa projesiz. Silinmiş ya da gizli otomatik proje adrese yazılmaz.
 */
export async function itemHomes(store: AssetStore, items: readonly MemberItem[]): Promise<Map<string, string>> {
  const [records, index] = await Promise.all([readProjectRecords(store), membershipIndex(store)]);
  const flags = await Promise.all(records.map(async (project) => isAutoVideoProject(project, await homeWorks(store, project.id))));
  const hidden = new Set(records.filter((_, at) => flags[at]).map((project) => project.id));
  return new Map(items.map((item) => {
    const ids = index.itemProjects(item).filter((id) => !hidden.has(id));
    return [item.id, ids.includes(item.source.projectId) ? item.source.projectId : (ids[0] ?? INBOX_PROJECT_ID)];
  }));
}

export interface LinkRequest {
  targets: { type: MemberType; id: string }[];
  add?: string[];
  remove?: string[];
}
export interface LinkResult {
  type: MemberType;
  id: string;
  projects: string[];
}

/**
 * Bağ değişikliği ve proje silme sırayla çalışır. Silme üyelikleri bir kez okur; o sırada eklenen bağ plana girmez
 * ve bağlanan üretim silinirdi. Kilit meşgulse `waitMs` kadar beklenir.
 */
export async function withMembershipLock<T>(store: AssetStore, run: () => Promise<T>, waitMs = LINKS_LOCK_WAIT_MS): Promise<T> {
  const deadline = Date.now() + waitMs;
  let release: (() => Promise<void>) | undefined;
  while (!release) {
    try {
      release = await acquireLockForKey(store, "links", LINKS_LOCK_KEY);
    } catch (error) {
      const key = isLocalizedError(error) ? error.text.key : undefined;
      if (key !== "err.lock.busy" && key !== "err.lock.contended") throw error;
      if (Date.now() >= deadline) throw failed(msg("err.members.busy"), 409);
      await new Promise((resolve) => setTimeout(resolve, LINKS_LOCK_POLL_MS));
    }
  }
  try {
    return await run();
  } finally {
    await release().catch(() => undefined);
  }
}

/** Dışarıdan gelen isteği denetler (API, MCP ve CLI aynı yoldan geçer). */
function readLinkRequest(raw: unknown): Required<LinkRequest> {
  const invalid = () => failed(msg("err.links.invalid"), 400);
  const value = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const ids = (list: unknown): string[] => {
    if (list === undefined) return [];
    if (!Array.isArray(list) || !list.every((id) => typeof id === "string")) throw invalid();
    return [...new Set(list)];
  };
  const add = ids(value.add);
  const remove = ids(value.remove);
  const targets = value.targets;
  if (!Array.isArray(targets) || targets.length === 0 || add.length + remove.length === 0 || add.some((id) => remove.includes(id))) throw invalid();
  for (const target of targets as Partial<{ type: string; id: unknown }>[]) {
    if (!target || !TYPES.includes(target.type as string) || typeof target.id !== "string") throw invalid();
  }
  return { targets: targets as LinkRequest["targets"], add, remove };
}

/** `POST /api/links`, MCP `links_set` ve `ys project link|unlink`. Dosya silinmez, iş ve çıktı kayıtlarına dokunulmaz. */
export async function updateLinks(store: AssetStore, raw: LinkRequest, opts: { waitMs?: number } = {}): Promise<LinkResult[]> {
  const request = readLinkRequest(raw);
  return withMembershipLock(store, () => writeLinks(store, request), opts.waitMs);
}

async function writeLinks(store: AssetStore, request: Required<LinkRequest>): Promise<LinkResult[]> {
  // Hiçbir şey yazmadan önce tüm projeler ve hedefler doğrulanır.
  const records = new Map((await readProjectRecords(store)).map((project) => [project.id, project]));
  const resolve = (id: string): Project => {
    const project = records.get(id);
    if (!project || project.deletedAt) throw failed(msg("err.work.projectMissing", { id }), 404);
    if (project.kind === "inbox") throw failed(msg("err.links.inbox"), 400);
    return project;
  };
  const changes = [
    ...request.add.map((id) => ({ project: resolve(id), apply: linkMember, adding: true })),
    ...request.remove.map((id) => ({ project: resolve(id), apply: unlinkMember, adding: false })),
  ];
  const targets = await Promise.all(request.targets.map((target) => resolveTarget(store, target.type, target.id)));
  const at = new Date().toISOString();
  for (const { project, apply, adding } of changes) {
    // Elle bir şey eklenen gizli proje artık kullanıcının projesidir; listelerde görünsün.
    if (adding && project.kind !== "standard" && isAutoVideoProject(project, await homeWorks(store, project.id))) {
      await store.put(`projects/${project.id}/project.json`, encode({ ...project, kind: "standard" }), "application/json");
    }
    await updateMembers(store, project.id, (members) => targets.reduce((next, target) => apply(project, next, target, at), members));
  }
  return Promise.all(targets.map(async (target) => ({ type: target.type, id: target.id, projects: await visibleProjectsOf(store, target) })));
}
