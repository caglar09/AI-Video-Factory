import { attemptsKey, openAttempts } from "./attempts.ts";
import { observeAttempts } from "./attempt-events.ts";
import { costRequestOf } from "./cost-approval.ts";
import { CostApprovalRequiredError } from "@ys/media-gateway";
import { spendLabel, GalleryItem, GalleryMedia, GALLERY_ITEM_ID, isLocalizedError, LocalizedError, msg, safeErrorText, stylePackOf, trText, usd, VideoProjectDefaultsPatch, VideoWorkInput, WORK_KINDS, WORK_KINDS_BY_ID, type Capability, type CostRequest, type GameAssetItemState, type Micros, type Msg, type Text, type WorkKindId, type VideoProjectDefaults } from "@ys/core";
import type { AssetStore } from "@ys/storage";
import { customStyleIdOf, STYLE_CUSTOM } from "@ys/core/styles";
import { deleteEpisode } from "./actions.ts";
import { CharacterRepository, keepFirstStyle, withCharacterStyle, withPhotoLook } from "./characters.ts";
import { STALL_AFTER_MS } from "./estimate.ts";
import { acquireLock, acquireLockForKey, liveLock } from "./lock.ts";
import { grantsMembership, INBOX_PROJECT_ID, isAutoVideoProject, isShownProject, isItemMember, isWorkMember, membershipIndex, readMembers, readProjectRecords, withMembershipLock, type Members } from "./members.ts";
import type { WorkActivityEntry } from "./state.ts";
import { summaryGate, summaryStatus, type EpisodeSummary } from "./summaries.ts";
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

export { isAutoVideoProject };

/** `inbox`: projesiz üretimlerin durduğu tek sistem projesi (`projects/projesiz`). */
export type ProjectKind = "auto-video" | "standard" | "inbox";

export interface Project {
  id: string;
  name: string;
  createdAt: string;
  kind?: ProjectKind;
  defaults?: VideoProjectDefaults;
  defaultStylePackId?: string;
  defaultCharacterIds?: string[];
  /** Kapak resmi: projenin üyesi bir galeri resminin kimliği. Yoksa ya da artık üye değilse kart son resimlerin kolajını gösterir. */
  cover?: string;
  /** Kip seçilerek silindi: listelerde görünmez, kalan dosyaları yerinde durur. */
  deletedAt?: string;
}

/**
 * Projenin varsayılanları, alan alan denetlenmiş: elle düzenlenmiş ya da yedekten dönmüş kayıttaki bozuk alan yok
 * sayılır, ötekiler geçerli kalır. Yazarken bozuk değer zaten reddedilir (`PATCH /api/projects/<id>`).
 */
export function projectDefaults(project: Project | null | undefined) {
  const saved = (project?.defaults ?? {}) as Record<string, unknown>;
  const { lang, voiceId, aspect, look } = VideoProjectDefaultsPatch.shape;
  const characterIds: unknown = project?.defaultCharacterIds;
  const customStyleId = customStyleIdOf(project?.defaultStylePackId);
  return {
    lang: lang.safeParse(saved.lang).data,
    voiceId: voiceId.safeParse(saved.voiceId).data,
    aspect: aspect.safeParse(saved.aspect).data,
    look: look.safeParse(saved.look).data,
    stylePack: customStyleId ? STYLE_CUSTOM : stylePackOf(project?.defaultStylePackId)?.id,
    ...(customStyleId ? { customStyleId } : {}),
    characterIds: Array.isArray(characterIds) ? characterIds.filter((id): id is string => typeof id === "string" && ID_PATTERN.test(id)) : undefined,
  };
}

/** Kullanıcıya gösterilen proje: sistem projesi ve silinmişler listelenmez. */
export const isListedProject = (project: Project): boolean => grantsMembership(project);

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
  stoppedAt?: string;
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

  async update(id: string, patch: { name?: string; kind?: ProjectKind | null; defaultStylePackId?: string | null; defaultCharacterIds?: string[]; defaults?: VideoProjectDefaults; cover?: string | null }): Promise<Project | null> {
    validateId(id);
    const current = await this.get(id);
    if (!current) return null;
    if (current.kind === "inbox" && (patch.name !== undefined || patch.kind !== undefined)) throw new LocalizedError(msg("err.project.inbox"));
    const name = patch.name !== undefined ? patch.name.trim() : current.name;
    if (!name) throw new LocalizedError(msg("api.project.name"));
    const kind = patch.kind === null ? undefined : patch.kind ?? current.kind;
    const next: Project = {
      ...current,
      name,
      ...(patch.kind === null ? { kind: undefined } : kind ? { kind } : {}),
      ...(patch.defaultStylePackId !== undefined ? patch.defaultStylePackId ? { defaultStylePackId: patch.defaultStylePackId } : { defaultStylePackId: undefined } : {}),
      ...(patch.defaults !== undefined ? { defaults: { ...current.defaults, ...patch.defaults } } : {}),
      ...(patch.defaultCharacterIds !== undefined ? { defaultCharacterIds: patch.defaultCharacterIds } : {}),
      ...(patch.cover !== undefined ? { cover: patch.cover ?? undefined } : {}),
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

  /** `id` verilirse (gönderim kimliğinden türetilen) kayıt yalnız yoksa yazılır: aynı kimlikle ikinci iş açılamaz. */
  async createWork(projectId: string, kind: WorkKindId, input: Record<string, unknown> = {}, id?: string): Promise<WorkState> {
    validateId(projectId);
    if (!WORK_KINDS.includes(kind)) throw new LocalizedError(msg("err.work.unknownKind", { kind: String(kind) }));
    // Sistem projesi ilk projesiz üretimde açılır (API, CLI ve MCP aynı yoldan geçer).
    const project = projectId === INBOX_PROJECT_ID ? await getInboxProject(this.store) : await this.get(projectId);
    if (!project || project.deletedAt) throw new LocalizedError(msg("err.work.projectMissing", { id: projectId }));
    if (kind === "video") {
      const parsed = VideoWorkInput.safeParse(input);
      if (!parsed.success) throw new LocalizedError(msg("err.video.workInput"));
      input = parsed.data;
    }
    // Stüdyo, CLI ve MCP karakter işini buradan açar. Okunamayan kimlik karakterin aşamasında hata verir.
    if (kind === "character") {
      const character = await new CharacterRepository(this.store).get(String(input.characterId)).catch(() => null);
      input = withPhotoLook(character, await withCharacterStyle(this.store, character, input));
      await keepFirstStyle(this.store, character, input);
    }
    // Yeni işin istem kuralı burada sabitlenir (istemciden gelen değer geçmez); eski işler alanı taşımaz.
    if (kind === "character" || kind === "game-asset") input = { ...input, plainGround: true };
    const work: WorkState = { id: id ?? randomId(), projectId, kind, createdAt: new Date().toISOString(), input, done: {}, approved: {}, stats: {} };
    if (id === undefined) await putJson(this.store, workKey(projectId, work.id), work);
    else {
      if (!this.store.compareAndSwap) throw new LocalizedError(msg("err.lock.unsupported"));
      const bytes = new TextEncoder().encode(JSON.stringify(work));
      if (!await this.store.compareAndSwap(workKey(projectId, id), null, bytes, "application/json")) throw new LocalizedError(msg("api.busy"));
    }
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

  async delete(id: string, mode: ProjectDeleteMode, opts?: DeleteProjectOptions): Promise<ProjectDeleteResult> {
    return deleteProject(this.store, id, mode, opts);
  }
}

/**
 * Projesiz üretimlerin sistem projesi; ilk projesiz üretimde oluşur. "Yalnız yoksa yaz" atomik olduğu için
 * aynı anda gelen ilk istekler de aynı kaydı alır.
 */
export async function getInboxProject(store: AssetStore): Promise<Project> {
  const repo = new ProjectRepo(store);
  const existing = await repo.get(INBOX_PROJECT_ID);
  if (existing) return existing;
  if (!store.compareAndSwap) throw new LocalizedError(msg("err.lock.unsupported"));
  const project: Project = { id: INBOX_PROJECT_ID, name: "Projesiz", createdAt: new Date().toISOString(), kind: "inbox" };
  await store.compareAndSwap(projectKey(INBOX_PROJECT_ID), null, new TextEncoder().encode(JSON.stringify(project)), "application/json");
  return (await repo.get(INBOX_PROJECT_ID))!;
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
      (await listGallery(store, { sourceProjectId: defaultProjectId })).length === 0) {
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
  result.createdDefault = !projects.some((project) => project.id === INBOX_PROJECT_ID);
  result.linkedEpisodes = unlinked.filter((_, index) => !locks[index]).length;
  result.skippedEpisodeIds = unlinked.filter((_, index) => Boolean(locks[index]));
  result.skippedEpisodes = result.skippedEpisodeIds.length;
  result.markedProjects = toMark.length;
  if (options.dryRun) return result;

  result.linkedEpisodes = 0;
  result.skippedEpisodes = 0;
  result.skippedEpisodeIds = [];
  // Geri alma yalnız bu aracın açtığı varsayılan projeyi siler: önceki bir uygulama "Genel"i açtıysa kayıt onda kalır,
  // elle açılmış bir proje ise asla sahiplenilmez.
  const defaultId = manifest.createdDefaultIntent ? manifest.createdDefaultProjectId
    : result.createdDefault ? INBOX_PROJECT_ID : manifest.createdDefaultProjectId;
  const nextManifest: ProjectMigrationRecord = {
    addedWorks: [...manifest.addedWorks],
    markedProjects: [...manifest.markedProjects],
    ...(defaultId ? { createdDefaultProjectId: defaultId } : {}),
    ...(result.createdDefault || manifest.createdDefaultIntent ? { createdDefaultIntent: true } : {}),
  };
  await putJson(store, projectMigrationKey, nextManifest);
  const inbox = await getInboxProject(store);
  nextManifest.createdDefaultProjectId ??= inbox.id;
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
        id: randomId(), projectId: inbox.id, kind: "video", createdAt: new Date().toISOString(),
        input: { episodeId, migration: "phase7", projectCreatedForEpisode: false }, done: {}, approved: {}, stats: {},
      };
      nextManifest.addedWorks.push({ projectId: inbox.id, workId: work.id });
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

export type GalleryInput = Omit<GalleryItem, "id" | "key" | "bytes" | "createdAt">;

export interface GalleryIndexItem {
  id: string;
  kind: WorkKindId;
  projectId: string;
  workId: string;
  media: GalleryMedia;
  /** Ada göre sıralama için: başlık, yoksa istem. */
  name: string;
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
  /** Üyeliğe göre süzer; "projesiz" kimliği `projectless` ile aynıdır. */
  projectId?: string;
  /** Hiçbir projeye üye olmayan çıktılar. */
  projectless?: boolean;
  /** Kaydın üretildiği klasör. İşin kendi çıktısını arayan kod bunu kullanır: projeden çıkarmak onu etkilemez. */
  sourceProjectId?: string;
  workId?: string;
  sort?: "new" | "old" | "name";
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
const GALLERY_INDEX_VERSION = 2;
const GALLERY_INDEX_RETRIES = 25;
/** İndeks kurulurken aynı anda okunan kayıt sayısı: hepsi birden açılırsa büyük galeride okuma hatası üretir. */
const GALLERY_INDEX_READS = 32;
const galleryJson = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));

function normalizedSearch(value: string): string {
  return value.toLocaleLowerCase("tr").replaceAll("ı", "i");
}

function galleryIndexItem(item: GalleryItem): GalleryIndexItem {
  return {
    id: item.id,
    kind: item.source.kind,
    projectId: item.source.projectId,
    workId: item.source.workId,
    media: item.media,
    name: (item.title ?? item.prompt ?? "").trim().slice(0, 200),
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
    typeof item.projectId === "string" && typeof item.workId === "string" && GalleryMedia.safeParse(item.media).success &&
    typeof item.name === "string" && Array.isArray(item.characterIds) && item.characterIds.every((id) => typeof id === "string") &&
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

/**
 * Depo okuma hatası kurulumu durdurur: eksik liste kaydedilirse o çıktılar bir daha görünmez. Yalnız bozuk ya da
 * geçersiz kayıt atlanıp günlüğe yazılır; listelendikten sonra silinen kayıt zaten yoktur.
 */
async function buildGalleryIndex(store: AssetStore): Promise<GalleryIndex> {
  const keys = (await store.list("gallery/items/")).filter((key) => key.endsWith(".json"));
  const read = async (key: string): Promise<GalleryIndexItem | null> => {
    const bytes = await store.get(key).catch((error: unknown) => {
      throw Object.assign(new LocalizedError(msg("err.gallery.indexRead")), { cause: error });
    });
    if (!bytes) return null;
    const parsed = GalleryItem.safeParse(parseJson(bytes));
    if (parsed.success) return galleryIndexItem(parsed.data);
    console.warn(`[gallery] invalid record skipped: ${key}`);
    return null;
  };
  const items: GalleryIndexItem[] = [];
  for (let at = 0; at < keys.length; at += GALLERY_INDEX_READS) {
    const batch = await Promise.all(keys.slice(at, at + GALLERY_INDEX_READS).map(read));
    items.push(...batch.filter((item): item is GalleryIndexItem => item !== null));
  }
  return { version: GALLERY_INDEX_VERSION, items };
}

function parseJson(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  } catch {
    return undefined;
  }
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

/** Çıktının adını değiştirir (Stüdyo kartının "Adını değiştir" seçeneği). Boş ad reddedilir, ad en çok 120 karakter. */
export async function renameGalleryItem(store: AssetStore, id: string, title: string): Promise<GalleryItem> {
  if (!GALLERY_ITEM_ID.test(id)) throw new LocalizedError(msg("err.gallery.notFound", { id }));
  const name = title.trim().slice(0, GALLERY_TITLE_MAX);
  if (!name) throw new LocalizedError(msg("err.gallery.titleEmpty"));
  const parsed = GalleryItem.safeParse(await getJson<unknown>(store, `gallery/items/${id}.json`).catch(() => null));
  if (!parsed.success) throw new LocalizedError(msg("err.gallery.notFound", { id }));
  const item = { ...parsed.data, title: name };
  await updateGalleryItem(store, item);
  return item;
}

/** Çıktı adının üst sınırı. */
export const GALLERY_TITLE_MAX = 120;

/** Galeride bir dosyanın içeriğe göre adresi. */
export async function galleryBlobKey(bytes: Uint8Array, mimeType: string): Promise<string> {
  const hash = Array.from(new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", bytes.slice().buffer as ArrayBuffer))).map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const extension = ({ "image/jpeg": "jpg", "image/svg+xml": "svg", "model/gltf-binary": "glb", "video/mp4": "mp4", "audio/mpeg": "mp3" } as Record<string, string>)[mimeType] ?? mimeType.split("/").at(-1)?.replace(/[^a-z0-9]/gi, "").toLowerCase();
  return `gallery/blobs/${hash}.${extension || "bin"}`;
}

export async function addGalleryItem(store: AssetStore, bytes: Uint8Array, meta: GalleryInput): Promise<GalleryItem> {
  validateId(meta.source.projectId);
  validateId(meta.source.workId);
  const key = await galleryBlobKey(bytes, meta.mimeType);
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

const memberOf = (entry: GalleryIndexItem) => ({ id: entry.id, source: { projectId: entry.projectId, workId: entry.workId } });

async function scopedGalleryItems(store: AssetStore, items: GalleryIndexItem[], filter: GalleryFilter): Promise<GalleryIndexItem[]> {
  const own = items.filter((item) =>
    (!filter.sourceProjectId || item.projectId === filter.sourceProjectId) &&
    (!filter.workId || item.workId === filter.workId));
  if (filter.projectless || filter.projectId === INBOX_PROJECT_ID) {
    const index = await membershipIndex(store);
    return own.filter((item) => index.itemProjects(memberOf(item)).length === 0);
  }
  if (!filter.projectId) return own;
  const project = await getJson<Project>(store, projectKey(filter.projectId)) ?? { id: filter.projectId };
  const members = await readMembers(store, filter.projectId);
  return own.filter((item) => isItemMember(project, members, memberOf(item)));
}

/**
 * Süzgece uyan indeks satırları, sıralı ve kayıt okumadan (Kütüphane bunları videolar ve karakterlerle kendisi
 * birleştirir, kaydı yalnız gösterdiği sayfa için okur). Seçenek listeleri süzgeçten önceki kümeden çıkar.
 */
export async function galleryEntries(store: AssetStore, filter: GalleryFilter = {}): Promise<{ entries: GalleryIndexItem[]; characterIds: string[]; styles: string[] }> {
  for (const id of [filter.projectId, filter.sourceProjectId, filter.workId]) if (id) validateId(id);
  const index = await readGalleryIndex(store);
  const scoped = await scopedGalleryItems(store, index.items, filter);
  const characterIds = [...new Set(scoped.flatMap((item) => item.characterIds))].sort();
  const styles = [...new Set(scoped.flatMap((item) => item.style ? [item.style] : []))].sort();
  const query = filter.q ? normalizedSearch(filter.q.trim()) : undefined;
  const entries = scoped.filter((item) =>
    (!filter.kind || item.kind === filter.kind) &&
    (!filter.kinds || filter.kinds.includes(item.kind)) &&
    (!filter.characterId || item.characterIds.includes(filter.characterId)) &&
    (!filter.stylePack || item.style === filter.stylePack) &&
    (!filter.status || item.status === filter.status) &&
    (!filter.from || item.createdAt >= filter.from) &&
    (!filter.to || item.createdAt.slice(0, 10) <= filter.to) &&
    (!query || item.searchText.includes(query))
  ).sort((a, b) => {
    if (filter.sort === "old") return a.createdAt.localeCompare(b.createdAt);
    return (filter.sort === "name" ? a.name.localeCompare(b.name, "tr") : 0) || b.createdAt.localeCompare(a.createdAt);
  });
  return { entries, characterIds, styles };
}

/** Verilen kimliklerin galeri kayıtları, aynı sırayla; okunamayan ya da kimliği uymayan kayıt atlanır. */
export async function readGalleryItems(store: AssetStore, ids: readonly string[]): Promise<GalleryItem[]> {
  const records = await Promise.all(ids.map((id) => !GALLERY_ITEM_ID.test(id) ? null : getJson<unknown>(store, `gallery/items/${id}.json`).then((value) => {
    const parsed = GalleryItem.safeParse(value);
    return parsed.success && parsed.data.id === id ? parsed.data : null;
  }).catch(() => null)));
  return records.filter((item): item is GalleryItem => item !== null);
}

export async function queryGallery(store: AssetStore, filter: GalleryFilter = {}): Promise<GalleryPage> {
  const { entries, characterIds, styles } = await galleryEntries(store, filter);
  const offset = Math.max(0, Math.floor(filter.offset ?? 0));
  const limit = filter.limit === undefined ? 24 : Math.max(1, Math.floor(filter.limit));
  const items = await readGalleryItems(store, entries.slice(offset, offset + limit).map((entry) => entry.id));
  return { items, total: entries.length, offset, limit, characterIds, styles };
}

export async function listGallery(store: AssetStore, filter: GalleryFilter = {}): Promise<GalleryItem[]> {
  return (await queryGallery(store, { ...filter, limit: filter.limit ?? Number.MAX_SAFE_INTEGER })).items;
}

/** İşin referans seçebileceği çıktılar: projesinde görünenler ve kendi klasöründekiler. Projesiz iş hepsinden seçer. */
export async function referenceGallery(store: AssetStore, projectId: string): Promise<GalleryItem[]> {
  if (projectId === INBOX_PROJECT_ID) return listGallery(store);
  const [own, linked] = await Promise.all([listGallery(store, { sourceProjectId: projectId }), listGallery(store, { projectId })]);
  return [...own, ...linked];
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
      if (es.status === "waiting") return { status: "waiting", stage: es.stage, gate: summaryGate(opts.episode, es) };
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

export interface ProjectKindCounts {
  works: number;
  outputs: number;
  running: number;
  waiting: number;
  error: number;
  done: number;
}

/** Proje kartındaki resim: galeri resmi (`id`) ya da videonun küçük resmi (`episodeId`). `key` dosyanın depo anahtarıdır. */
export interface ProjectImage {
  key: string;
  id?: string;
  episodeId?: string;
  title?: string;
}

/** Proje kartının kolajı en yeni bu kadar resimden kurulur (plan F22 adım 1). */
export const PROJECT_IMAGES = 4;
/** Kapakta ve kolajda gösterilebilen çıktılar; 3D modelin resmi sunucuda çizilir (`model3d-thumb.ts`). */
const isPicture = (item: Pick<GalleryItem, "media">) => item.media === "image" || item.media === "svg" || item.media === "model3d";

export interface ProjectSummary {
  project: Project;
  /** En yeni resimler (galeri resimleri ve videoların küçük resimleri), en çok `PROJECT_IMAGES`. */
  images: ProjectImage[];
  /** Seçilmiş kapak; kayıttaki resim artık projede değilse yoktur ve kart kolajı gösterir. */
  cover?: ProjectImage;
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
  /** Projenin klasöründeki işler; otomatik proje tanıması üyelikle gelen işlere bakmaz. Verilmezse `works`. */
  homeWorks?: readonly WorkState[];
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
  const pictures: (ProjectImage & { at: string })[] = [];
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
    if (episode?.thumbnail) pictures.push({ key: episode.thumbnail, episodeId: episode.id, ...(episode.title ? { title: episode.title } : {}), at: episode.render?.at ?? episode.createdAt });
  }

  // Bir karakterin birçok resmi vardır: karakter sayacı resimleri değil karakterleri sayar. Kimliği olmayan eski kayıt işine göre sayılır.
  const characters = new Set<string>();
  for (const item of projectGallery) {
    if (item.source.kind === "character") for (const id of item.characterIds.length ? item.characterIds : [`work:${item.source.workId}`]) characters.add(id);
    else byKind[item.source.kind].outputs++;
    totalOutputs++;
    considerOutput(item.createdAt);
    if (isPicture(item)) pictures.push({ key: item.key, id: item.id, ...(item.title ? { title: item.title } : {}), at: item.createdAt });
  }
  byKind.character.outputs = characters.size;
  const images = pictures.sort((a, b) => b.at.localeCompare(a.at)).slice(0, PROJECT_IMAGES).map(({ at: _at, ...image }) => image);
  const coverItem = project.cover ? projectGallery.find((item) => item.id === project.cover && isPicture(item)) : undefined;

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
    images,
    ...(coverItem ? { cover: { key: coverItem.key, id: coverItem.id, ...(coverItem.title ? { title: coverItem.title } : {}) } } : {}),
    autoVideo: isAutoVideoProject(project, opts.homeWorks ?? works),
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

/** Projede üyelik kuralına göre görünen işler; bağlanan işler başka projenin klasöründe durabilir. */
export async function projectMemberWorks(store: AssetStore, project: Project): Promise<WorkState[]> {
  const [records, members] = await Promise.all([new ProjectRepo(store).list(), readMembers(store, project.id)]);
  return (await worksOfProjects(store, records)).flat().filter((work) => isWorkMember(project, members, work));
}

export interface ProjectOverview {
  projects: ProjectSummary[];
  /** Hiçbir projede görünmeyen üretimler; hiç yoksa ve sistem projesi açılmamışsa `null`. */
  inbox: ProjectSummary | null;
  loose: { works: WorkState[]; items: GalleryItem[] };
}

/** Proje başına okumalar aynı anda en çok bu kadar yürür; yüz projede depoya yüzlerce eşzamanlı okuma gitmez (plan F22 riskleri). */
export const PROJECT_READS = 4;

/** Sırayı koruyarak, aynı anda en çok `limit` tane çalıştırır. */
async function inBatchesOf<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  for (let start = 0; start < items.length; start += limit) {
    results.push(...await Promise.all(items.slice(start, start + limit).map(fn)));
  }
  return results;
}

async function worksOfProjects(store: AssetStore, projects: readonly Project[]): Promise<WorkState[][]> {
  const repo = new ProjectRepo(store);
  return inBatchesOf(projects, PROJECT_READS, (project) => repo.listWorks(project.id));
}

/** Proje ve "Projesiz üretimler" özetlerini üyeliğe göre, tek galeri taramasıyla toplar. */
export async function projectOverview(store: AssetStore, opts: ProjectSummariesOptions = {}): Promise<ProjectOverview> {
  const [records, gallery] = await Promise.all([new ProjectRepo(store).list(), listGallery(store)]);
  const homeWorks = await worksOfProjects(store, records);
  const works = homeWorks.flat();
  const rows = await inBatchesOf(records.map((project, index) => ({ project, index })), PROJECT_READS, async ({ project, index }) => {
    if (!isListedProject(project)) return null;
    const members = await readMembers(store, project.id);
    return {
      project,
      home: homeWorks[index]!,
      works: works.filter((work) => isWorkMember(project, members, work)),
      items: gallery.filter((item) => isItemMember(project, members, item)),
    };
  });
  const listed = rows.filter((row) => row !== null);
  // Eski gizli otomatik proje listede yoktur; videosu projesizdir.
  const visible = listed.filter((row) => isShownProject(row.project, row.home));
  const projects = visible.map((row) => summarizeProject(row.project, row.works, row.items, { ...opts, homeWorks: row.home }));
  const inWorks = new Set(visible.flatMap((row) => row.works));
  const inItems = new Set(visible.flatMap((row) => row.items));
  const looseWorks = works.filter((work) => !inWorks.has(work));
  const looseItems = gallery.filter((item) => !inItems.has(item));
  const record = records.find((project) => project.id === INBOX_PROJECT_ID);
  const loose = { works: looseWorks.sort((a, b) => b.createdAt.localeCompare(a.createdAt)), items: looseItems };
  if (!record && !looseWorks.length && !looseItems.length) return { projects, inbox: null, loose };
  const inbox = record ?? { id: INBOX_PROJECT_ID, name: "Projesiz", createdAt: new Date(0).toISOString(), kind: "inbox" as const };
  return { projects, inbox: summarizeProject(inbox, looseWorks, looseItems, opts), loose };
}

/** Listelenen projelerin özetleri. */
export async function projectSummaries(store: AssetStore, opts: ProjectSummariesOptions = {}): Promise<ProjectSummary[]> {
  return (await projectOverview(store, opts)).projects;
}

/**
 * Projenin kapağını seçer ya da (`null`) kolaja döner. Kapak, projede görünen bir resim olmalıdır (galeri resmi, SVG ya da 3D model);
 * başka projenin ya da hiç olmayan kaydın kimliği reddedilir. Sistem projesinin ("Projesiz") kapağı yoktur.
 */
export async function setProjectCover(store: AssetStore, id: string, cover: string | null): Promise<Project | null> {
  const repo = new ProjectRepo(store);
  const project = await repo.get(id);
  if (!project || project.deletedAt) return null;
  if (project.kind === "inbox") throw new LocalizedError(msg("err.project.inbox"));
  if (cover !== null) {
    const item = GALLERY_ITEM_ID.test(cover) ? (await listGallery(store, { projectId: id })).find((entry) => entry.id === cover) : undefined;
    if (!item || !isPicture(item)) throw new LocalizedError(msg("api.project.cover"));
  }
  return repo.update(id, { cover });
}

export type ProjectDeleteMode = "keep" | "with-works";
export const PROJECT_DELETE_MODES: readonly ProjectDeleteMode[] = ["keep", "with-works"];
export const isProjectDeleteMode = (value: unknown): value is ProjectDeleteMode => PROJECT_DELETE_MODES.includes(value as ProjectDeleteMode);

/** Kilidi alınmış bölüm: `remove` siler, silmeye geçilmediyse `release` kilidi bırakır. */
export interface EpisodeClaim {
  remove(): Promise<void>;
  release(): Promise<void>;
}

export interface DeleteProjectOptions {
  /**
   * Silinecek bölümün kilidini alır; Stüdyo, CLI ve MCP render klasörünü de temizleyen kendi yolunu verir. Bütün
   * bölümler alınmadan hiçbiri silinmez.
   */
  claimEpisode?: (episodeId: string) => Promise<EpisodeClaim>;
}

export interface ProjectDeleteResult {
  mode: ProjectDeleteMode;
  /** `keep`: projesize geçen (ya da başka projede kalan) üretim sayısı. */
  moved: number;
  /** `with-works`: kalıcı silinen üretim sayısı. */
  deleted: number;
  /** `with-works`: başka projede ya da bir karakterde kullanıldığı için kalan üretim sayısı. */
  kept: number;
}

interface ProjectDeletePlan {
  /** Projede görünen işler ve çıktılar. */
  memberWorks: WorkState[];
  memberItems: GalleryItem[];
  /** `with-works` ile silinecekler. */
  works: WorkState[];
  items: GalleryItem[];
  episodeIds: string[];
  /** Okunamayan karakter dosyaları; hangi görselleri kullandıkları bilinmez. */
  unreadable: string[];
  /** Üretim = bir iş ve çıktıları (işi silinmiş çıktılar da bir üretim sayılır). */
  total: number;
  kept: number;
}

const episodeOf = (work: WorkState): string | undefined =>
  work.kind === "video" && typeof work.input.episodeId === "string" ? work.input.episodeId : undefined;

const GALLERY_IDS = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/**
 * Karakter dosyalarında adı geçen galeri görselleri. Karakter ortak bir kayıttır ve proje silinince silinmez;
 * görselleri gidince kartı bozulurdu, bu yüzden hiçbir kipte silinmez. Alan adlarına bakılmaz: kart yeni alan
 * kazanınca ya da kayıt şemaya uymayınca da kullanılan görsel korunur.
 */
async function characterImages(store: AssetStore): Promise<{ used: Set<string>; unreadable: string[] }> {
  const used = new Set<string>();
  const unreadable: string[] = [];
  const prefix = "library/characters/";
  for (const key of (await store.list(prefix)).filter((candidate) => candidate.endsWith(".json"))) {
    try {
      const value: unknown = JSON.parse(new TextDecoder().decode((await store.get(key))!));
      for (const [id] of JSON.stringify(value).matchAll(GALLERY_IDS)) used.add(id);
    } catch {
      unreadable.push(key.slice(prefix.length));
    }
  }
  return { used, unreadable: unreadable.sort() };
}

async function planProjectDelete(store: AssetStore, project: Project): Promise<ProjectDeletePlan> {
  const records = await readProjectRecords(store);
  const [works, gallery, own, others] = await Promise.all([
    worksOfProjects(store, records).then((lists) => lists.flat()),
    listGallery(store),
    readMembers(store, project.id),
    Promise.all(records.filter((other) => other.id !== project.id && grantsMembership(other))
      .map(async (other) => ({ project: other, members: await readMembers(store, other.id) }))),
  ]);
  const characters = await characterImages(store);
  const memberWorks = works.filter((work) => isWorkMember(project, own, work));
  const memberItems = gallery.filter((item) => isItemMember(project, own, item));
  const doomedWorks = memberWorks.filter((work) => !others.some((other) => isWorkMember(other.project, other.members, work)));
  const doomedItems = memberItems.filter((item) => !characters.used.has(item.id) && !others.some((other) => isItemMember(other.project, other.members, item)));
  const doomed = new Set(doomedWorks);
  const doomedItemSet = new Set(doomedItems);
  const liveEpisodes = new Set(works.filter((work) => !doomed.has(work)).flatMap((work) => episodeOf(work) ?? []));
  const unit = (projectId: string, workId: string) => `${projectId}/${workId}`;
  const all = new Set([
    ...memberWorks.map((work) => unit(work.projectId, work.id)),
    ...memberItems.map((item) => unit(item.source.projectId, item.source.workId)),
  ]);
  const surviving = new Set([
    ...memberWorks.filter((work) => !doomed.has(work)).map((work) => unit(work.projectId, work.id)),
    ...memberItems.filter((item) => !doomedItemSet.has(item)).map((item) => unit(item.source.projectId, item.source.workId)),
  ]);
  return {
    memberWorks,
    memberItems,
    works: doomedWorks,
    items: doomedItems,
    episodeIds: [...new Set(doomedWorks.flatMap((work) => episodeOf(work) ?? []))].filter((id) => !liveEpisodes.has(id)),
    unreadable: characters.unreadable,
    total: all.size,
    kept: surviving.size,
  };
}

/** Kilit hatası: çalışan iş varsa `api.busy`, bozuk kilit dosyası silmeyi engellemez. */
function assertNotBusy(error: unknown): void {
  const key = isLocalizedError(error) ? error.text.key : undefined;
  if (key === "err.lock.busy" || key === "err.lock.contended") throw Object.assign(new LocalizedError(msg("api.busy")), { ysHttpStatus: 409 });
  if (key !== "err.lock.invalid") throw error;
}

async function claimStoredEpisode(store: AssetStore, id: string): Promise<EpisodeClaim> {
  let release: (() => Promise<void>) | undefined;
  try {
    release = await acquireLock(store, id);
  } catch (error) {
    assertNotBusy(error);
  }
  return {
    remove: async () => void await deleteEpisode(store, id, release),
    release: async () => release?.(),
  };
}

/** İçinde kayıt kalmamış projenin klasörünü kaldırır; proje kaydı en son silinir. */
export async function removeEmptyProject(store: AssetStore, id: string): Promise<void> {
  for (const key of await store.list(projectPrefixes(id)[0]!)) if (key !== projectKey(id)) await store.delete(key);
  await store.delete(projectKey(id));
}

async function deleteWorksAndOutputs(store: AssetStore, plan: ProjectDeletePlan, opts: DeleteProjectOptions): Promise<void> {
  const releases: (() => Promise<void>)[] = [];
  const workPrefix = (work: WorkState) => `projects/${work.projectId}/works/${work.id}/`;
  try {
    // Önce bütün iş ve bölüm kilitleri: biri çalışıyorsa hiçbir şey silinmeden durulur.
    for (const work of plan.works) {
      try {
        releases.push(await acquireLockForKey(store, `${work.projectId}/${work.id}`, `${workPrefix(work)}lock`));
      } catch (error) {
        assertNotBusy(error);
      }
    }
    const claim = opts.claimEpisode ?? ((id: string) => claimStoredEpisode(store, id));
    const episodes: EpisodeClaim[] = [];
    for (const id of plan.episodeIds) {
      const claimed = await claim(id);
      episodes.push(claimed);
      releases.push(() => claimed.release());
    }
    for (const episode of episodes) await episode.remove();
    for (const item of plan.items) await deleteGalleryItem(store, item.id);
    for (const work of plan.works) {
      const stateKey = workKey(work.projectId, work.id);
      const lockKey = `${workPrefix(work)}lock`;
      for (const key of await store.list(workPrefix(work))) if (key !== stateKey && key !== lockKey) await store.delete(key);
      await store.delete(stateKey);
      // Kilit en son silinir: kayıt durdukça bu işe ikinci bir süreç giremez. Silinmeyen işin kilidine dokunulmaz.
      await store.delete(lockKey);
    }
  } finally {
    for (const release of releases) await release().catch(() => undefined);
  }
}

/**
 * Projeyi siler; kip zorunludur ve varsayılanı yoktur. `keep` yalnız kayda `deletedAt` yazar. `with-works` başka
 * projede kullanılmayan işleri, çıktıları ve videoları siler; klasörde bir şey kalırsa kayıt `deletedAt` ile durur.
 * Silme boyunca bağ kilidi tutulur.
 */
export async function deleteProject(store: AssetStore, id: string, mode: ProjectDeleteMode, opts: DeleteProjectOptions = {}): Promise<ProjectDeleteResult> {
  if (!isProjectDeleteMode(mode)) throw Object.assign(new LocalizedError(msg("err.project.deleteMode")), { ysHttpStatus: 400 });
  validateId(id);
  return withMembershipLock(store, () => deleteLockedProject(store, id, mode, opts));
}

async function deleteLockedProject(store: AssetStore, id: string, mode: ProjectDeleteMode, opts: DeleteProjectOptions): Promise<ProjectDeleteResult> {
  const project = await new ProjectRepo(store).get(id);
  if (!project || project.deletedAt) throw Object.assign(new LocalizedError(msg("err.work.projectMissing", { id })), { ysHttpStatus: 404 });
  if (project.kind === "inbox") throw Object.assign(new LocalizedError(msg("err.project.inbox")), { ysHttpStatus: 400 });
  const plan = await planProjectDelete(store, project);
  const markDeleted = () => putJson(store, projectKey(id), { ...project, deletedAt: new Date().toISOString() });
  if (mode === "keep") {
    await markDeleted();
    return { mode, moved: plan.total, deleted: 0, kept: 0 };
  }
  if (plan.unreadable.length) {
    throw Object.assign(new LocalizedError(msg("err.project.characterUnreadable", { files: plan.unreadable.join(", ") })), { ysHttpStatus: 409 });
  }
  await deleteWorksAndOutputs(store, plan, opts);
  // Kaydı zaten kaybolmuş indeks satırları da temizlenir.
  for (const entry of (await readGalleryIndex(store)).items.filter((item) => item.projectId === id)) {
    if (!(await store.get(`gallery/items/${entry.id}.json`))) await deleteGalleryItem(store, entry.id);
  }
  const prefix = projectPrefixes(id)[0]!;
  const remaining = (await store.list(`${prefix}works/`)).some((key) => key.endsWith("/state.json")) ||
    (await listGallery(store, { sourceProjectId: id })).length > 0;
  if (remaining) await markDeleted();
  else await removeEmptyProject(store, id);
  return { mode, moved: 0, deleted: plan.total - plan.kept, kept: plan.kept };
}

export interface ProjectDeleteImpact {
  project: Project;
  worksCount: number;
  galleryItemsCount: number;
  videoWorksCount: number;
  episodeIds: string[];
  hasRunningWork: boolean;
  keep: { moved: number };
  withWorks: { deleted: number; shared: number };
}

/** Silme penceresinin sayıları; silmeyle aynı plandan hesaplanır. Proje yoksa ya da silinemiyorsa `null`. */
export async function projectDeleteImpact(
  store: AssetStore,
  id: string,
  opts: { runningWorkIds?: ReadonlySet<string>; lockedWorkIds?: ReadonlySet<string>; episodes?: readonly EpisodeSummary[]; now?: number } = {},
): Promise<ProjectDeleteImpact | null> {
  const repo = new ProjectRepo(store);
  const project = await repo.get(id);
  if (!project || !isListedProject(project)) return null;
  const plan = await planProjectDelete(store, project);
  const episodesById = new Map((opts.episodes ?? []).map((episode) => [episode.id, episode]));
  const hasRunningWork = [...plan.memberWorks, ...await repo.listWorks(id)].some((work) => {
    const episodeId = episodeOf(work);
    return workStatus(work, {
      jobStatus: opts.runningWorkIds?.has(work.id) ? "running" : undefined,
      locked: opts.lockedWorkIds?.has(work.id),
      episode: episodeId ? episodesById.get(episodeId) : undefined,
      now: opts.now,
    }).status === "running";
  });
  return {
    project,
    worksCount: plan.memberWorks.length,
    galleryItemsCount: plan.memberItems.length,
    videoWorksCount: plan.memberWorks.filter((work) => work.kind === "video").length,
    episodeIds: [...new Set(plan.memberWorks.flatMap((work) => episodeOf(work) ?? []))],
    hasRunningWork,
    keep: { moved: plan.total },
    withWorks: { deleted: plan.total - plan.kept, shared: plan.kept },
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
/**
 * Aşamanın içinden kullanıcıyı bekleme (ör. karakter işinin `main`, `views`, `review` durakları). Aşama bitmiş sayılmaz;
 * iş `waitingFor` ile durur, eylem ya da "Devam et" aynı aşamayı yeniden açar. Ürün tanımındaki kapılardan ayrıdır:
 * yalnız o işin bu kez beklediğini söyler.
 */
export class WorkGateWait extends Error {
  constructor(readonly gate: string) {
    super(`waiting: ${gate}`);
    this.name = "WorkGateWait";
  }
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
    const attempts = await openAttempts(store, attemptsKey(state));
    if (state.stoppedAt) {
      delete state.stoppedAt;
      await putJson(store, workKey(state.projectId, state.id), state);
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
        for (const item of state.items ?? []) delete item.excluded;
      }
    }
    const selected = opts.only ? [opts.only] : opts.from ? stages.slice(stages.indexOf(opts.from)) : stages;
    for (const stage of selected) {
      if (state.done[stage]) {
        if (opts.until === stage) break;
        continue;
      }
      if (opts.signal?.aborted) {
        state.stoppedAt = new Date().toISOString();
        await putJson(store, workKey(state.projectId, state.id), state);
        throw opts.signal.reason ?? new LocalizedError(msg("err.work.cancelled"));
      }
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
        await observeAttempts(attempts, stage, () => run(state, { signal: opts.signal, log: emit, touch }));
        // İptal edilen aşama sessizce dönse de bitmiş sayılmaz: ara sonuçlar kayıtlıdır, devam edince tamamlanır.
        opts.signal?.throwIfAborted();
        await attempts.settle();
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
        await attempts.settle();
        await drainPersist();
        const failed = Date.now();
        const failedAt = new Date(failed).toISOString();
        const durationMs = failed - started;
        delete state.activeStage;
        if (opts.signal?.aborted) {
          state.stoppedAt = failedAt;
          attempts.add({ stage, durationMs, outcome: "stopped" });
          await attempts.settle();
          await putJson(store, workKey(state.projectId, state.id), state);
          throw error;
        }
        if (error instanceof WorkGateWait) {
          state.waitingFor = error.gate;
          state.heartbeatAt = failedAt;
          appendWorkActivity(state, { at: failedAt, stage, level: "info", text: msg("log.work.waitingGate", { gate: gateMsg(error.gate) }) });
          await putJson(store, workKey(state.projectId, state.id), state);
          return state;
        }
        if (error instanceof CostApprovalRequiredError) {
          const calls = Math.max(1, module.paidCalls?.(state) ?? 1);
          state.costRequest = costRequestOf(error, { usd: (error.estimateMicros * calls) / 1_000_000, unknownProviders: [], stage });
          state.waitingFor = "cost";
          appendWorkActivity(state, {
            at: failedAt,
            stage,
            level: "info",
            text: msg("log.cost.waiting", { usd: spendLabel(usd(state.costRequest.usd), !state.costRequest.usd && state.costRequest.unknownProviders.length > 0), provider: state.costRequest.providerId }),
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

