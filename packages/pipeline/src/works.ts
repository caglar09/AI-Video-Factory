import { costRequestOf } from "./cost-approval.ts";
import { CostApprovalRequiredError } from "@ys/media-gateway";
import { formatUsd, GalleryItem, GALLERY_ITEM_ID, isLocalizedError, LocalizedError, msg, safeErrorText, trText, usd, VideoWorkInput, WORK_KINDS, WORK_KINDS_BY_ID, type Capability, type CostRequest, type GameAssetItemState, type Micros, type Msg, type Text, type WorkKindId } from "@ys/core";
import type { AssetStore } from "@ys/storage";
import { STALL_AFTER_MS } from "./estimate.ts";
import { acquireLock, acquireLockForKey, liveLock } from "./lock.ts";
import type { WorkActivityEntry } from "./state.ts";
import { summaryStatus, type EpisodeSummary } from "./summaries.ts";
import { appendWorkActivity, gateMsg, stageMsg } from "./work-activity.ts";

const WORK_LOG_FLUSH_MS = 2_000;
const putJson = (store: AssetStore, key: string, value: unknown) => store.put(key, new TextEncoder().encode(JSON.stringify(value)), "application/json");
async function getJson<T>(store: AssetStore, key: string): Promise<T | null> {
  const bytes = await store.get(key);
  return bytes ? JSON.parse(new TextDecoder().decode(bytes)) as T : null;
}
const ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
function validateId(id: string): void {
  if (typeof id !== "string" || !ID_PATTERN.test(id)) throw new LocalizedError(msg("err.work.invalidId", { id: String(id) }));
}

export type ProjectKind = "auto-video" | "standard";

export interface Project {
  id: string;
  name: string;
  createdAt: string;
  kind?: ProjectKind;
  defaultStylePackId?: string;
  defaultCharacterIds?: string[];
}

const projectMigrationKey = "projects/.migrations/phase7.json";
const projectMigrationLockKey = "projects/.migrations/phase7.lock";
const projectMigrationLockId = "phase7-migration";
interface ProjectMigrationRecord {
  addedWorks: { projectId: string; workId: string }[];
  markedProjects: string[];
  createdDefaultProjectId?: string;
  createdDefaultIntent?: boolean;
}

export interface EpisodeMigrationResult {
  createdDefault: boolean;
  linkedEpisodes: number;
  markedProjects: number;
  skippedEpisodes: number;
  skippedEpisodeIds: string[];
  removedWorks: number;
  restoredProjects: number;
  removedDefault: boolean;
}

export interface WorkError {
  stage: string;
  message: string;
  text?: Msg;
  at: string;
  provider?: string;
  model?: string;
}

export interface WorkState {
  id: string;
  projectId: string;
  kind: WorkKindId;
  createdAt: string;
  input: Record<string, unknown>;
  done: Record<string, string>;
  approved: Record<string, string>;
  /** Onay kapısı ya da "cost" (harcama onayı; yeni bir kapı değildir). */
  waitingFor?: string;
  /** Sorulan ve henüz onaylanmamış tutar; onay `input.costApproval` olarak yazılır. */
  costRequest?: CostRequest;
  /** Çalışmakta olan aşama (çökmüş/takılmış işi tanımak için; bitince veya durunca temizlenir). */
  activeStage?: string;
  /** İşin son canlılık kaydı (takılma eşiği kontrolü). */
  heartbeatAt?: string;
  lastError?: WorkError;
  /** Son günlük satırları (en yeni sonda, en çok 400). */
  activity?: WorkActivityEntry[];
  stats: Record<string, number>;
  items?: GameAssetItemState[];
  paidImageCostMicroUsd?: number;
  /** Toplamda fiyatı bilinmeyen harcama var: tutar "$0" diye gösterilmez. */
  priceKnown?: false;
}

export const projectPrefixes = (id: string): string[] => {
  validateId(id);
  return [`projects/${id}/`];
};
const projectKey = (id: string) => `projects/${id}/project.json`;
const workKey = (projectId: string, workId: string) => `projects/${projectId}/works/${workId}/state.json`;
const randomId = () => globalThis.crypto.randomUUID();
const makeId = (name: string) => `${new Date().toISOString().slice(0, 10)}-${name.toLocaleLowerCase("tr").normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32) || "proje"}-${randomId().slice(0, 6)}`;

export class ProjectRepo {
  constructor(private readonly store: AssetStore) {}

  async create(name: string, opts?: { kind?: ProjectKind }): Promise<Project> {
    const project: Project = {
      id: makeId(name),
      name: name.trim(),
      createdAt: new Date().toISOString(),
      ...(opts?.kind ? { kind: opts.kind } : {}),
    };
    await putJson(this.store, projectKey(project.id), project);
    return project;
  }

  async update(id: string, patch: { name?: string; kind?: ProjectKind | null; defaultStylePackId?: string | null; defaultCharacterIds?: string[] }): Promise<Project | null> {
    validateId(id);
    const current = await this.get(id);
    if (!current) return null;
    const name = patch.name !== undefined ? patch.name.trim() : current.name;
    if (!name) throw new LocalizedError(msg("api.project.name"));
    const kind = patch.kind === null ? undefined : patch.kind ?? current.kind;
    const next: Project = {
      ...current,
      name,
      ...(patch.kind === null ? { kind: undefined } : kind ? { kind } : {}),
      ...(patch.defaultStylePackId !== undefined ? patch.defaultStylePackId ? { defaultStylePackId: patch.defaultStylePackId } : { defaultStylePackId: undefined } : {}),
      ...(patch.defaultCharacterIds !== undefined ? { defaultCharacterIds: patch.defaultCharacterIds } : {}),
    };
    await putJson(this.store, projectKey(id), next);
    return next;
  }

  async get(id: string): Promise<Project | null> {
    validateId(id);
    return getJson<Project>(this.store, projectKey(id));
  }

  async list(): Promise<Project[]> {
    const keys = (await this.store.list("projects/")).filter((key) => /^projects\/[^/]+\/project\.json$/.test(key));
    const projects = await Promise.all(keys.map((key) => getJson<Project>(this.store, key).catch(() => null)));
    return projects.filter((project): project is Project => project !== null).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async createWork(projectId: string, kind: WorkKindId, input: Record<string, unknown> = {}): Promise<WorkState> {
    validateId(projectId);
    if (!WORK_KINDS.includes(kind)) throw new LocalizedError(msg("err.work.unknownKind", { kind: String(kind) }));
    if (!(await this.get(projectId))) throw new LocalizedError(msg("err.work.projectMissing", { id: projectId }));
    if (kind === "video") {
      const parsed = VideoWorkInput.safeParse(input);
      if (!parsed.success) throw new LocalizedError(msg("err.video.workInput"));
      input = parsed.data;
    }
    const work: WorkState = { id: randomId(), projectId, kind, createdAt: new Date().toISOString(), input, done: {}, approved: {}, stats: {} };
    await putJson(this.store, workKey(projectId, work.id), work);
    return work;
  }

  async getWork(projectId: string, workId: string): Promise<WorkState | null> {
    validateId(projectId);
    validateId(workId);
    return getJson<WorkState>(this.store, workKey(projectId, workId));
  }

  async deleteWork(projectId: string, workId: string): Promise<void> {
    validateId(projectId);
    validateId(workId);
    await this.store.delete(workKey(projectId, workId));
  }

  async saveWork(state: WorkState): Promise<void> {
    validateId(state.projectId);
    validateId(state.id);
    if (state.activeStage) state.heartbeatAt = new Date().toISOString();
    await putJson(this.store, workKey(state.projectId, state.id), state);
  }

  async listWorks(projectId: string): Promise<WorkState[]> {
    validateId(projectId);
    const keys = (await this.store.list(`projects/${projectId}/works/`)).filter((key) => key.endsWith("/state.json"));
    const works = await Promise.all(keys.map((key) => getJson<WorkState>(this.store, key).catch(() => null)));
    return works.filter((work): work is WorkState => work !== null).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async delete(id: string): Promise<number> {
    return deleteProject(this.store, id);
  }
}

async function findOrCreateGeneralProject(store: AssetStore): Promise<Project> {
  const repo = new ProjectRepo(store);
  return (await repo.list()).find((project) => project.name.trim().toLocaleLowerCase("tr") === "genel") ?? repo.create("Genel");
}

/** Varsayılan projeyi aynı kilitle oluşturur; eşzamanlı episode istekleri aynı projeyi alır. */
export async function getOrCreateGeneralProject(store: AssetStore): Promise<Project> {
  const release = await acquireLockForKey(store, projectMigrationLockId, projectMigrationLockKey);
  try { return await findOrCreateGeneralProject(store); }
  finally { await release(); }
}

/** Projesiz eski videolara yalnız work meta kaydı ekler; bölüm dosyalarına dokunmaz. */
export async function migrateEpisodes(store: AssetStore, options: { dryRun?: boolean; rollback?: boolean } = {}): Promise<EpisodeMigrationResult> {
  if (options.dryRun && !options.rollback) return migrateEpisodesUnlocked(store, options);
  const release = await acquireLockForKey(store, projectMigrationLockId, projectMigrationLockKey);
  try { return await migrateEpisodesUnlocked(store, options); }
  finally { await release(); }
}

async function migrationEpisodeLock(store: AssetStore, episodeId: string): Promise<"running" | "invalid" | undefined> {
  try { return await liveLock(store, episodeId) ? "running" : undefined; }
  catch (error) {
    if (isLocalizedError(error) && error.text.key === "err.lock.invalid") return "invalid";
    throw error;
  }
}

async function migrateEpisodesUnlocked(store: AssetStore, options: { dryRun?: boolean; rollback?: boolean }): Promise<EpisodeMigrationResult> {
  const repo = new ProjectRepo(store);
  const manifestBytes = await store.get(projectMigrationKey);
  const manifest = manifestBytes ? JSON.parse(new TextDecoder().decode(manifestBytes)) as ProjectMigrationRecord : { addedWorks: [], markedProjects: [] };
  const result: EpisodeMigrationResult = { createdDefault: false, linkedEpisodes: 0, markedProjects: 0, skippedEpisodes: 0, skippedEpisodeIds: [], removedWorks: 0, restoredProjects: 0, removedDefault: false };

  if (options.rollback) {
    if (!manifestBytes) return result;
    for (const work of manifest.addedWorks) {
      if ((await repo.getWork(work.projectId, work.workId))?.input.migration === "phase7") {
        await repo.deleteWork(work.projectId, work.workId);
        result.removedWorks++;
      }
    }
    for (const projectId of manifest.markedProjects) {
      if ((await repo.get(projectId))?.kind === "auto-video") {
        await repo.update(projectId, { kind: null });
        result.restoredProjects++;
      }
    }
    const defaultProjectId = manifest.createdDefaultIntent
      ? manifest.createdDefaultProjectId ?? (await repo.list()).find((project) => project.name.trim().toLocaleLowerCase("tr") === "genel")?.id
      : undefined;
    if (defaultProjectId && await repo.get(defaultProjectId) &&
      (await store.list(`projects/${defaultProjectId}/`)).filter((key) => key !== projectKey(defaultProjectId)).length === 0 &&
      (await listGallery(store, { projectId: defaultProjectId })).length === 0) {
      await store.delete(projectKey(defaultProjectId));
      result.removedDefault = true;
    }
    await store.delete(projectMigrationKey);
    return result;
  }

  const projects = await repo.list();
  const projectWorks = await Promise.all(projects.map(async (project) => [project, await repo.listWorks(project.id)] as const));
  const toMark = projectWorks.filter(([project, works]) => !project.kind && isAutoVideoProject(project, works)).map(([project]) => project.id);
  const episodes = (await store.list("episodes/")).filter((key) => /^episodes\/[^/]+\/state\.json$/.test(key));
  const linkedIds = new Set(projectWorks.flatMap(([, works]) => works.filter((work) => work.kind === "video").map((work) => work.input.episodeId).filter((id): id is string => typeof id === "string")));
  const unlinked = episodes.map((key) => key.split("/")[1]!).filter((id) => !linkedIds.has(id));
  const locks = await Promise.all(unlinked.map((id) => migrationEpisodeLock(store, id)));
  result.createdDefault = !projects.some((project) => project.name.trim().toLocaleLowerCase("tr") === "genel");
  result.linkedEpisodes = unlinked.filter((_, index) => !locks[index]).length;
  result.skippedEpisodeIds = unlinked.filter((_, index) => Boolean(locks[index]));
  result.skippedEpisodes = result.skippedEpisodeIds.length;
  result.markedProjects = toMark.length;
  if (options.dryRun) return result;

  result.linkedEpisodes = 0;
  result.skippedEpisodes = 0;
  result.skippedEpisodeIds = [];
  const nextManifest: ProjectMigrationRecord = {
    addedWorks: [...manifest.addedWorks],
    markedProjects: [...manifest.markedProjects],
    ...(manifest.createdDefaultProjectId ? { createdDefaultProjectId: manifest.createdDefaultProjectId } : {}),
    ...(result.createdDefault || manifest.createdDefaultIntent ? { createdDefaultIntent: true } : {}),
  };
  await putJson(store, projectMigrationKey, nextManifest);
  const general = projects.find((project) => project.name.trim().toLocaleLowerCase("tr") === "genel") ?? await repo.create("Genel");
  nextManifest.createdDefaultProjectId ??= general.id;
  await putJson(store, projectMigrationKey, nextManifest);
  for (const projectId of toMark) {
    if (!nextManifest.markedProjects.includes(projectId)) nextManifest.markedProjects.push(projectId);
    await putJson(store, projectMigrationKey, nextManifest);
    await repo.update(projectId, { kind: "auto-video" });
  }
  for (const [index, episodeId] of unlinked.entries()) {
    if (locks[index]) {
      result.skippedEpisodes++;
      result.skippedEpisodeIds.push(episodeId);
      continue;
    }
    let release: (() => Promise<void>) | undefined;
    try {
      release = await acquireLock(store, episodeId);
      const work: WorkState = {
        id: randomId(), projectId: general.id, kind: "video", createdAt: new Date().toISOString(),
        input: { episodeId, migration: "phase7", projectCreatedForEpisode: false }, done: {}, approved: {}, stats: {},
      };
      nextManifest.addedWorks.push({ projectId: general.id, workId: work.id });
      await putJson(store, projectMigrationKey, nextManifest);
      await repo.saveWork(work);
      result.linkedEpisodes++;
    } catch (error) {
      if (isLocalizedError(error) && error.text.key === "err.lock.busy") {
        result.skippedEpisodes++;
        result.skippedEpisodeIds.push(episodeId);
      } else throw error;
    } finally {
      await release?.();
    }
  }
  result.markedProjects = toMark.length;
  return result;
}

export async function deleteProject(store: AssetStore, id: string): Promise<number> {
  validateId(id);
  let count = 0;
  const galleryItems = (await readGalleryIndex(store)).items.filter((item) => item.projectId === id);
  for (const item of galleryItems) if (await deleteGalleryItem(store, item.id)) count++;
  const prefix = projectPrefixes(id)[0]!;
  const keys = await store.list(prefix);
  const metadata = projectKey(id);
  for (const key of keys) {
    if (key !== metadata) {
      await store.delete(key);
      count++;
    }
  }
  if (keys.includes(metadata)) {
    await store.delete(metadata);
    count++;
  }
  return count;
}

export type GalleryInput = Omit<GalleryItem, "id" | "key" | "bytes" | "createdAt">;

export interface GalleryIndexItem {
  id: string;
  kind: WorkKindId;
  projectId: string;
  characterIds: string[];
  style?: string;
  status: string;
  createdAt: string;
  title?: string;
  searchText: string;
}

export interface GalleryIndex {
  version: number;
  items: GalleryIndexItem[];
}

export interface GalleryFilter {
  kind?: WorkKindId;
  kinds?: readonly WorkKindId[];
  projectId?: string;
  characterId?: string;
  stylePack?: string;
  status?: string;
  q?: string;
  from?: string;
  to?: string;
  offset?: number;
  limit?: number;
}

export interface GalleryPage {
  items: GalleryItem[];
  total: number;
  offset: number;
  limit: number;
  characterIds: string[];
  styles: string[];
}

const GALLERY_INDEX_KEY = "gallery/index.json";
const GALLERY_INDEX_VERSION = 1;
const GALLERY_INDEX_RETRIES = 25;
const galleryJson = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));

function normalizedSearch(value: string): string {
  return value.toLocaleLowerCase("tr").replaceAll("ı", "i");
}

function galleryIndexItem(item: GalleryItem): GalleryIndexItem {
  return {
    id: item.id,
    kind: item.source.kind,
    projectId: item.source.projectId,
    characterIds: item.characterIds,
    ...(item.stylePack ? { style: item.stylePack } : {}),
    status: "completed",
    createdAt: item.createdAt,
    ...(item.title ? { title: item.title } : {}),
    searchText: normalizedSearch([item.title, item.prompt, item.providerId, ...item.tags].filter(Boolean).join(" ")),
  };
}

function validGalleryIndexItem(value: unknown): value is GalleryIndexItem {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<GalleryIndexItem>;
  return typeof item.id === "string" && GALLERY_ITEM_ID.test(item.id) &&
    typeof item.kind === "string" && WORK_KINDS.includes(item.kind as WorkKindId) &&
    typeof item.projectId === "string" && Array.isArray(item.characterIds) && item.characterIds.every((id) => typeof id === "string") &&
    (item.style === undefined || typeof item.style === "string") && typeof item.status === "string" &&
    typeof item.createdAt === "string" && (item.title === undefined || typeof item.title === "string") && typeof item.searchText === "string";
}

function parseGalleryIndex(bytes: Uint8Array | null): GalleryIndex | undefined {
  if (!bytes) return undefined;
  try {
    const value = JSON.parse(new TextDecoder().decode(bytes)) as Partial<GalleryIndex>;
    return value.version === GALLERY_INDEX_VERSION && Array.isArray(value.items) && value.items.every(validGalleryIndexItem)
      ? { version: GALLERY_INDEX_VERSION, items: value.items }
      : undefined;
  } catch {
    return undefined;
  }
}

async function buildGalleryIndex(store: AssetStore): Promise<GalleryIndex> {
  const keys = (await store.list("gallery/items/")).filter((key) => key.endsWith(".json"));
  const records = await Promise.all(keys.map(async (key) => {
    try {
      const value = await getJson<unknown>(store, key);
      const parsed = GalleryItem.safeParse(value);
      return parsed.success ? galleryIndexItem(parsed.data) : null;
    } catch {
      return null;
    }
  }));
  return { version: GALLERY_INDEX_VERSION, items: records.filter((item): item is GalleryIndexItem => item !== null) };
}

/** İndeksi eksikse veya sürümü eskidiyse tek CAS yazımıyla yeniden kurar. */
async function readGalleryIndex(store: AssetStore): Promise<GalleryIndex> {
  const compareAndSwap = store.compareAndSwap;
  if (!compareAndSwap) throw new LocalizedError(msg("err.gallery.indexUnavailable"));
  for (let attempt = 0; attempt < GALLERY_INDEX_RETRIES; attempt++) {
    const current = await store.get(GALLERY_INDEX_KEY);
    const index = parseGalleryIndex(current);
    if (index) return index;
    const rebuilt = await buildGalleryIndex(store);
    const written = await compareAndSwap.call(store, GALLERY_INDEX_KEY, current, galleryJson(rebuilt), "application/json");
    if (written) return rebuilt;
  }
  throw new LocalizedError(msg("err.gallery.indexBusy"));
}

async function mutateGalleryIndex(store: AssetStore, update: (index: GalleryIndex) => GalleryIndex): Promise<GalleryIndex> {
  const compareAndSwap = store.compareAndSwap;
  if (!compareAndSwap) throw new LocalizedError(msg("err.gallery.indexUnavailable"));
  for (let attempt = 0; attempt < GALLERY_INDEX_RETRIES; attempt++) {
    const current = await store.get(GALLERY_INDEX_KEY);
    const index = parseGalleryIndex(current) ?? await buildGalleryIndex(store);
    const next = update(index);
    const written = await compareAndSwap.call(store, GALLERY_INDEX_KEY, current, galleryJson(next), "application/json");
    if (written) return next;
  }
  throw new LocalizedError(msg("err.gallery.indexBusy"));
}

function upsertGalleryIndexItem(index: GalleryIndex, item: GalleryIndexItem): GalleryIndex {
  return { version: GALLERY_INDEX_VERSION, items: [...index.items.filter((current) => current.id !== item.id), item] };
}

export async function deleteGalleryItem(store: AssetStore, id: string): Promise<boolean> {
  if (!GALLERY_ITEM_ID.test(id)) throw new LocalizedError(msg("err.gallery.notFound", { id }));
  const key = `gallery/items/${id}.json`;
  const existed = (await store.get(key)) !== null;
  await mutateGalleryIndex(store, (index) => ({ ...index, items: index.items.filter((item) => item.id !== id) }));
  try {
    await store.delete(key);
  } catch (error) {
    if (existed) {
      const value = await getJson<unknown>(store, key).catch(() => null);
      const parsed = GalleryItem.safeParse(value);
      if (parsed.success) await mutateGalleryIndex(store, (index) => upsertGalleryIndexItem(index, galleryIndexItem(parsed.data)));
    }
    throw error;
  }
  return existed;
}

export async function updateGalleryItem(store: AssetStore, value: GalleryItem): Promise<void> {
  const item = GalleryItem.parse(value);
  const key = `gallery/items/${item.id}.json`;
  if (!(await store.get(key))) throw new LocalizedError(msg("err.gallery.notFound", { id: item.id }));
  await putJson(store, key, item);
  await mutateGalleryIndex(store, (index) => upsertGalleryIndexItem(index, galleryIndexItem(item)));
}

export async function addGalleryItem(store: AssetStore, bytes: Uint8Array, meta: GalleryInput): Promise<GalleryItem> {
  validateId(meta.source.projectId);
  validateId(meta.source.workId);
  const hash = Array.from(new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", bytes.slice().buffer as ArrayBuffer))).map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const extension = ({ "image/jpeg": "jpg", "image/svg+xml": "svg", "model/gltf-binary": "glb", "video/mp4": "mp4", "audio/mpeg": "mp3" } as Record<string, string>)[meta.mimeType] ?? meta.mimeType.split("/").at(-1)?.replace(/[^a-z0-9]/gi, "").toLowerCase();
  const key = `gallery/blobs/${hash}.${extension || "bin"}`;
  const item = GalleryItem.parse({ ...meta, id: randomId(), key, bytes: bytes.byteLength, createdAt: new Date().toISOString() });
  if (!(await store.get(key))) await store.put(key, bytes, meta.mimeType);
  const itemKey = `gallery/items/${item.id}.json`;
  await putJson(store, itemKey, item);
  try {
    await mutateGalleryIndex(store, (index) => upsertGalleryIndexItem(index, galleryIndexItem(item)));
  } catch (error) {
    await store.delete(itemKey);
    throw error;
  }
  return item;
}

export async function queryGallery(store: AssetStore, filter: GalleryFilter = {}): Promise<GalleryPage> {
  if (filter.projectId) validateId(filter.projectId);
  const index = await readGalleryIndex(store);
  const scoped = index.items.filter((item) => !filter.projectId || item.projectId === filter.projectId);
  const characterIds = [...new Set(scoped.flatMap((item) => item.characterIds))].sort();
  const styles = [...new Set(scoped.flatMap((item) => item.style ? [item.style] : []))].sort();
  const query = filter.q ? normalizedSearch(filter.q.trim()) : undefined;
  const matching = scoped.filter((item) =>
    (!filter.kind || item.kind === filter.kind) &&
    (!filter.kinds || filter.kinds.includes(item.kind)) &&
    (!filter.characterId || item.characterIds.includes(filter.characterId)) &&
    (!filter.stylePack || item.style === filter.stylePack) &&
    (!filter.status || item.status === filter.status) &&
    (!filter.from || item.createdAt >= filter.from) &&
    (!filter.to || item.createdAt.slice(0, 10) <= filter.to) &&
    (!query || item.searchText.includes(query))
  ).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const offset = Math.max(0, Math.floor(filter.offset ?? 0));
  const limit = filter.limit === undefined ? 24 : Math.max(1, Math.floor(filter.limit));
  const selected = matching.slice(offset, offset + limit);
  const records = await Promise.all(selected.map((entry) => getJson<unknown>(store, `gallery/items/${entry.id}.json`).then((value) => {
    const parsed = GalleryItem.safeParse(value);
    return parsed.success && parsed.data.id === entry.id ? parsed.data : null;
  }).catch(() => null)));
  return { items: records.filter((item): item is GalleryItem => item !== null), total: matching.length, offset, limit, characterIds, styles };
}

export async function listGallery(store: AssetStore, filter: GalleryFilter = {}): Promise<GalleryItem[]> {
  return (await queryGallery(store, { ...filter, limit: filter.limit ?? Number.MAX_SAFE_INTEGER })).items;
}

export type WorkStatusId = "draft" | "running" | "waiting" | "error" | "stalled" | "done";

export interface WorkStatusInfo {
  status: WorkStatusId;
  stage?: string;
  gate?: string;
}

/** Tek işin birleşik durumu; video işleri bağlı bölüm özetinden türetilir. */
export function workStatus(
  work: WorkState,
  opts: {
    jobStatus?: "running" | "done" | "error";
    locked?: boolean;
    episode?: EpisodeSummary;
    now?: number;
  } = {},
): WorkStatusInfo {
  if (work.kind === "video") {
    if (opts.jobStatus === "running" || opts.locked) {
      const stage = opts.episode ? summaryStatus(opts.episode, opts.now).stage : undefined;
      return { status: "running", ...(stage ? { stage } : {}) };
    }
    if (opts.episode) {
      const es = summaryStatus(opts.episode, opts.now);
      if (es.status === "idle") return { status: "draft", stage: es.stage };
      if (es.status === "waiting") return { status: "waiting", stage: es.stage, gate: opts.episode.waitingFor };
      return { status: es.status, stage: es.stage };
    }
    if (work.lastError) return { status: "error", stage: work.lastError.stage };
    if (work.waitingFor) return { status: "waiting", gate: work.waitingFor };
    if (work.done.render || work.done.review) return { status: "done" };
    return { status: "draft" };
  }
  const stages = WORK_KINDS_BY_ID[work.kind].stages;
  const now = opts.now ?? Date.now();
  const heartbeat = work.heartbeatAt ? Date.parse(work.heartbeatAt) : NaN;
  if (opts.jobStatus === "running" || opts.locked) {
    const stage = work.activeStage ?? stages.find((s) => !work.done[s]);
    if (Number.isFinite(heartbeat) && now - heartbeat > STALL_AFTER_MS) {
      return { status: "stalled", stage };
    }
    return { status: "running", stage };
  }
  if (work.lastError) return { status: "error", stage: work.lastError.stage };
  if (work.waitingFor) return { status: "waiting", gate: work.waitingFor };
  // Aşama başladı ama ne bir Studio işi ne de canlı kilit var: işlem ölmüş (kapanan terminal, çöken süreç).
  // Zaman aşımını beklemeden "durdu" gösterilir; yoksa iş 15 dakika "Taslak" görünür ve kaybolur.
  if (work.activeStage) return { status: "stalled", stage: work.activeStage };
  const next = stages.find((s) => !work.done[s]);
  return next ? { status: "draft", stage: next } : { status: "done" };
}

/** Video ön ayarının açtığı gizli otomatik proje mi (eski kayıtlar work üzerinden tanınır). */
export function isAutoVideoProject(project: Project, works: readonly WorkState[]): boolean {
  if (project.kind === "auto-video") return true;
  if (project.kind === "standard") return false;
  return works.length > 0 && works.every((work) => work.kind === "video" && work.input.projectCreatedForEpisode === true);
}

export interface ProjectKindCounts {
  works: number;
  outputs: number;
  running: number;
  waiting: number;
  error: number;
  done: number;
}

export interface ProjectSummary {
  project: Project;
  autoVideo: boolean;
  totalWorks: number;
  totalOutputs: number;
  running: number;
  waiting: number;
  error: number;
  done: number;
  byKind: Record<WorkKindId, ProjectKindCounts>;
  lastOutputAt?: string;
  lastActivityAt: string;
  /** `unpriced`: fiyatı bilinmeyen çağrı sayısı; tutarlar onları kapsamaz. */
  cost: { mediaMicros: number; agentMicros: number; totalMicros: number; unpriced?: number };
}

export interface CostEntryLike {
  episodeId?: string;
  projectId?: string;
  workId?: string;
  capability: Capability;
  estimateMicros: Micros;
  cacheHit: boolean;
  priceKnown?: false;
}

export interface ProjectSummariesOptions {
  episodes?: readonly EpisodeSummary[];
  costs?: readonly CostEntryLike[];
  runningWorkIds?: ReadonlySet<string>;
  lockedWorkIds?: ReadonlySet<string>;
  now?: number;
}

/** Tek bir projenin tür sayaçlarını, durum özetini, son çıktı tarihini ve maliyetlerini hesaplar. */
export function summarizeProject(
  project: Project,
  works: readonly WorkState[],
  projectGallery: readonly GalleryItem[],
  opts: ProjectSummariesOptions = {},
): ProjectSummary {
  const episodesById = new Map((opts.episodes ?? []).map((episode) => [episode.id, episode]));
  const costs = opts.costs ?? [];
  const byKind = Object.fromEntries(
    WORK_KINDS.map((kind) => [kind, { works: 0, outputs: 0, running: 0, waiting: 0, error: 0, done: 0 }]),
  ) as Record<WorkKindId, ProjectKindCounts>;

  let running = 0;
  let waiting = 0;
  let error = 0;
  let done = 0;
  let totalOutputs = 0;
  let lastOutputAt: string | undefined;
  const considerOutput = (at: string) => {
    if (!lastOutputAt || at > lastOutputAt) lastOutputAt = at;
  };

  const workIds = new Set<string>();
  const episodeIds = new Set<string>();
  for (const work of works) {
    workIds.add(work.id);
    const episodeId = work.kind === "video" && typeof work.input.episodeId === "string" ? work.input.episodeId : undefined;
    if (episodeId) episodeIds.add(episodeId);
    const episode = episodeId ? episodesById.get(episodeId) : undefined;
    const st = workStatus(work, {
      jobStatus: opts.runningWorkIds?.has(work.id) ? "running" : undefined,
      locked: opts.lockedWorkIds?.has(work.id),
      episode,
      now: opts.now,
    });
    const counts = byKind[work.kind];
    counts.works++;
    if (st.status === "running") { counts.running++; running++; }
    else if (st.status === "waiting") { counts.waiting++; waiting++; }
    else if (st.status === "error" || st.status === "stalled") { counts.error++; error++; }
    else if (st.status === "done") { counts.done++; done++; }
    if (episode?.render) {
      byKind.video.outputs++;
      totalOutputs++;
      considerOutput(episode.render.at);
    }
  }

  for (const item of projectGallery) {
    byKind[item.source.kind].outputs++;
    totalOutputs++;
    considerOutput(item.createdAt);
  }

  let mediaMicros = 0;
  let agentMicros = 0;
  let unpriced = 0;
  for (const entry of costs) {
    if (entry.cacheHit) continue;
    const matches =
      entry.projectId === project.id ||
      (entry.workId !== undefined && workIds.has(entry.workId)) ||
      (entry.episodeId !== undefined && (workIds.has(entry.episodeId) || episodeIds.has(entry.episodeId)));
    if (!matches) continue;
    if (entry.capability === "llm") agentMicros += entry.estimateMicros;
    else mediaMicros += entry.estimateMicros;
    if (entry.priceKnown === false) unpriced++;
  }

  const dates = [project.createdAt, ...(lastOutputAt ? [lastOutputAt] : []), ...works.map((work) => work.createdAt)];
  const lastActivityAt = dates.reduce((latest, candidate) => (candidate > latest ? candidate : latest));

  return {
    project,
    autoVideo: isAutoVideoProject(project, works),
    totalWorks: works.length,
    totalOutputs,
    running,
    waiting,
    error,
    done,
    byKind,
    ...(lastOutputAt ? { lastOutputAt } : {}),
    lastActivityAt,
    cost: { mediaMicros, agentMicros, totalMicros: mediaMicros + agentMicros, ...(unpriced ? { unpriced } : {}) },
  };
}

/** Tüm projelerin tür sayaçlarını, durum özetlerini, son çıktı tarihini ve maliyetlerini tek galeri taramasıyla toplar. */
export async function projectSummaries(store: AssetStore, opts: ProjectSummariesOptions = {}): Promise<ProjectSummary[]> {
  const repo = new ProjectRepo(store);
  const [projects, gallery] = await Promise.all([repo.list(), listGallery(store)]);
  const worksByProject = await Promise.all(projects.map((project) => repo.listWorks(project.id)));
  const galleryByProject = new Map<string, GalleryItem[]>();
  for (const item of gallery) {
    const bucket = galleryByProject.get(item.source.projectId);
    if (bucket) bucket.push(item);
    else galleryByProject.set(item.source.projectId, [item]);
  }
  return projects.map((project, index) => summarizeProject(project, worksByProject[index]!, galleryByProject.get(project.id) ?? [], opts));
}

export interface ProjectDeleteImpact {
  project: Project;
  worksCount: number;
  galleryItemsCount: number;
  videoWorksCount: number;
  episodeIds: string[];
  hasRunningWork: boolean;
}

/** Proje silinmeden önce etki özetini (üretimler, galeri kayıtları, bağlı videolar ve çalışan iş durumu) hesaplar. */
export async function projectDeleteImpact(
  store: AssetStore,
  id: string,
  opts: { runningWorkIds?: ReadonlySet<string>; lockedWorkIds?: ReadonlySet<string>; episodes?: readonly EpisodeSummary[]; now?: number } = {},
): Promise<ProjectDeleteImpact | null> {
  const repo = new ProjectRepo(store);
  const project = await repo.get(id);
  if (!project) return null;
  const [works, gallery] = await Promise.all([repo.listWorks(id), listGallery(store, { projectId: id })]);
  const episodeIds = [...new Set(works.filter((w) => w.kind === "video" && typeof w.input.episodeId === "string").map((w) => String(w.input.episodeId)))];
  const episodesById = new Map((opts.episodes ?? []).map((episode) => [episode.id, episode]));
  const hasRunningWork = works.some((work) => {
    const episode = work.kind === "video" && typeof work.input.episodeId === "string" ? episodesById.get(work.input.episodeId) : undefined;
    return workStatus(work, {
      jobStatus: opts.runningWorkIds?.has(work.id) ? "running" : undefined,
      locked: opts.lockedWorkIds?.has(work.id),
      episode,
      now: opts.now,
    }).status === "running";
  });
  return {
    project,
    worksCount: works.length,
    galleryItemsCount: gallery.length,
    videoWorksCount: works.filter((w) => w.kind === "video").length,
    episodeIds,
    hasRunningWork,
  };
}

export interface WorkStageLogInput {
  level?: WorkActivityEntry["level"];
  stage?: string;
  text: Text;
  provider?: string;
  model?: string;
  durationMs?: number;
  costMicros?: number;
}
export interface WorkStageOptions {
  signal?: AbortSignal;
  log?: (entry: WorkStageLogInput) => void;
  touch?: () => Promise<void>;
}
export type WorkStageFn = (state: WorkState, opts: WorkStageOptions) => Promise<void>;
export interface WorkModule {
  kind: WorkKindId;
  stages: Record<string, WorkStageFn>;
  /** Kalan ücretli çağrı sayısı (duran çağrı dahil): harcama onayında sorulacak tutar bununla çarpılır. */
  paidCalls?: (state: WorkState) => number;
}
export interface RunWorkOptions { until?: string; only?: string; from?: string; signal?: AbortSignal }

export async function runWork(store: AssetStore, state: WorkState, module: WorkModule, opts: RunWorkOptions = {}): Promise<WorkState> {
  validateId(state.projectId);
  validateId(state.id);
  if (!WORK_KINDS.includes(state.kind)) throw new LocalizedError(msg("err.work.unknownKind", { kind: String(state.kind) }));
  if (state.kind !== module.kind) throw new LocalizedError(msg("err.work.moduleMismatch"));
  const kind = WORK_KINDS_BY_ID[state.kind];
  if (kind.status !== "ready") throw new LocalizedError(msg("err.work.notReady", { kind: state.kind }));
  const stages = kind.stages;
  for (const stage of [opts.until, opts.only, opts.from]) if (stage && !stages.includes(stage)) throw new LocalizedError(msg("err.work.unknownStage", { stage }));
  const release = await acquireLockForKey(store, `${state.projectId}/${state.id}`, `projects/${state.projectId}/works/${state.id}/lock`);
  try {
    const latest = await getJson<WorkState>(store, workKey(state.projectId, state.id));
    // Kilit alındığında kayıt yoksa iş silinmiştir (ya da hiç kaydedilmemiştir): sessizce yeniden yazılmaz.
    if (!latest) throw new LocalizedError(msg("err.work.recordMissing"));
    {
      if (latest.projectId !== state.projectId || latest.id !== state.id || latest.kind !== state.kind) {
        throw new LocalizedError(msg("err.work.stateMismatch"));
      }
      const current = state as unknown as Record<string, unknown>;
      for (const key of Object.keys(current)) delete current[key];
      Object.assign(state, latest);
    }
    if (opts.from) {
      delete state.activeStage;
      for (const stage of stages.slice(stages.indexOf(opts.from))) delete state.done[stage];
      if (state.kind === "game-asset" && ["generate", "transparency", "review"].includes(opts.from)) {
        delete state.approved.review;
        delete state.input.atlasId;
        delete state.input.atlasManifestKey;
        delete state.input.atlasSheetKey;
        delete state.input.atlasPreviewKey;
      }
    }
    const selected = opts.only ? [opts.only] : opts.from ? stages.slice(stages.indexOf(opts.from)) : stages;
    for (const stage of selected) {
      if (state.done[stage]) {
        if (opts.until === stage) break;
        continue;
      }
      if (opts.signal?.aborted) throw opts.signal.reason ?? new LocalizedError(msg("err.work.cancelled"));
      const gate = Object.entries(kind.gates).find(([, target]) => Array.isArray(target) ? target.includes(stage) : target === stage)?.[0];
      if (gate && !state.approved[gate]) {
        const wasWaiting = state.waitingFor === gate;
        state.waitingFor = gate;
        delete state.activeStage;
        const now = new Date().toISOString();
        state.heartbeatAt = now;
        if (!wasWaiting) {
          appendWorkActivity(state, { at: now, stage, level: "info", text: msg("log.work.waitingGate", { gate: gateMsg(gate) }) });
        }
        await putJson(store, workKey(state.projectId, state.id), state);
        return state;
      }
      const run = module.stages[stage];
      if (!run) throw new LocalizedError(msg("err.work.missingStage", { stage }));
      const started = Date.now();
      const startedAt = new Date(started).toISOString();
      state.activeStage = stage;
      delete state.lastError;
      delete state.waitingFor;
      delete state.costRequest;
      appendWorkActivity(state, { at: startedAt, stage, level: "stage", text: msg("log.work.stageStart", { stage: stageMsg(stage) }) });
      await putJson(store, workKey(state.projectId, state.id), state);

      let lastPersistedAt = started;
      let flushTimer: ReturnType<typeof setTimeout> | undefined;
      let writeChain: Promise<void> = Promise.resolve();
      const flushNow = (): Promise<void> => {
        if (flushTimer !== undefined) {
          clearTimeout(flushTimer);
          flushTimer = undefined;
        }
        lastPersistedAt = Date.now();
        // Kilit altındaki ara yazmaları seri kuyruğa alır; geçici hata sonraki yazmayı bozmaz.
        writeChain = writeChain
          .then(async () => { await putJson(store, workKey(state.projectId, state.id), state); })
          .catch(() => undefined);
        return writeChain;
      };
      const schedulePersist = (immediate: boolean) => {
        const elapsed = Date.now() - lastPersistedAt;
        if (immediate || elapsed >= WORK_LOG_FLUSH_MS) {
          void flushNow();
          return;
        }
        if (flushTimer === undefined) {
          flushTimer = setTimeout(() => {
            flushTimer = undefined;
            void flushNow();
          }, WORK_LOG_FLUSH_MS - elapsed);
        }
      };
      const drainPersist = async () => {
        if (flushTimer !== undefined) {
          await flushNow();
          return;
        }
        await writeChain;
      };

      const emit = (entry: WorkStageLogInput) => {
        appendWorkActivity(state, {
          stage: entry.stage ?? stage,
          level: entry.level ?? "info",
          text: entry.text,
          provider: entry.provider,
          model: entry.model,
          durationMs: entry.durationMs,
          costMicros: entry.costMicros,
        });
        const isGate = typeof entry.text !== "string" && entry.text.key === "log.work.waitingGate";
        schedulePersist(entry.level === "error" || isGate);
      };
      const touch = async () => {
        state.heartbeatAt = new Date().toISOString();
        await flushNow();
      };

      try {
        await run(state, { signal: opts.signal, log: emit, touch });
        await drainPersist();
        const ended = Date.now();
        const endedAt = new Date(ended).toISOString();
        const durationMs = ended - started;
        state.done[stage] = endedAt;
        state.stats[stage] = (state.stats[stage] ?? 0) + 1;
        delete state.activeStage;
        delete state.lastError;
        delete state.waitingFor;
        appendWorkActivity(state, {
          at: endedAt,
          stage,
          level: "stage",
          durationMs,
          text: msg("log.work.stageDone", { stage: stageMsg(stage), sec: Math.max(0, Math.round(durationMs / 1000)) }),
        });
        await putJson(store, workKey(state.projectId, state.id), state);
      } catch (error) {
        await drainPersist();
        const failed = Date.now();
        const failedAt = new Date(failed).toISOString();
        const durationMs = failed - started;
        delete state.activeStage;
        if (error instanceof CostApprovalRequiredError) {
          const calls = Math.max(1, module.paidCalls?.(state) ?? 1);
          state.costRequest = costRequestOf(error, { usd: (error.estimateMicros * calls) / 1_000_000, unknownProviders: [] });
          state.waitingFor = "cost";
          appendWorkActivity(state, {
            at: failedAt,
            stage,
            level: "info",
            text: msg("log.cost.waiting", { usd: formatUsd(usd(state.costRequest.usd)), provider: state.costRequest.providerId }),
          });
          await putJson(store, workKey(state.projectId, state.id), state);
          return state;
        }
        const safe = safeErrorText(error, 160);
        const message = trText(safe);
        // appendWorkActivity aşama başlangıcında state.activity dizisini oluşturmuş olur.
        const lastErrorLog = state.activity!.slice().reverse().find((a) => a.stage === stage && a.level === "error");
        const errorModel = error instanceof Error && "model" in error && typeof (error as { model?: unknown }).model === "string"
          ? String((error as { model?: unknown }).model)
          : undefined;
        const provider = lastErrorLog?.provider;
        const model = errorModel ?? lastErrorLog?.model;
        state.lastError = {
          stage,
          message,
          ...(typeof safe === "string" ? {} : { text: safe }),
          at: failedAt,
          ...(provider ? { provider } : {}),
          ...(model ? { model } : {}),
        };
        appendWorkActivity(state, {
          at: failedAt,
          stage,
          level: "error",
          durationMs,
          ...(provider ? { provider } : {}),
          ...(model ? { model } : {}),
          text: typeof safe === "string" ? msg("gw.text", { text: safe }) : safe,
        });
        await putJson(store, workKey(state.projectId, state.id), state);
        throw error;
      }
      if (opts.until === stage) break;
    }
    return state;
  } finally {
    await release();
  }
}

