import { GalleryItem, LocalizedError, msg, VideoWorkInput, WORK_KINDS, WORK_KINDS_BY_ID, type GameAssetItemState, type GalleryMedia, type WorkKindId } from "@ys/core";
import type { AssetStore } from "@ys/storage";
import { acquireLockForKey } from "./lock.ts";

const putJson = (store: AssetStore, key: string, value: unknown) => store.put(key, new TextEncoder().encode(JSON.stringify(value)), "application/json");
async function getJson<T>(store: AssetStore, key: string): Promise<T | null> {
  const bytes = await store.get(key);
  return bytes ? JSON.parse(new TextDecoder().decode(bytes)) as T : null;
}
const ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
function validateId(id: string): void {
  if (typeof id !== "string" || !ID_PATTERN.test(id)) throw new LocalizedError(msg("err.work.invalidId", { id: String(id) }));
}

export interface Project {
  id: string;
  name: string;
  createdAt: string;
}

export interface WorkState {
  id: string;
  projectId: string;
  kind: WorkKindId;
  createdAt: string;
  input: Record<string, unknown>;
  done: Record<string, string>;
  approved: Record<string, string>;
  waitingFor?: string;
  lastError?: { stage: string; message: string; at: string };
  stats: Record<string, number>;
  items?: GameAssetItemState[];
  paidImageCostMicroUsd?: number;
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

  async create(name: string): Promise<Project> {
    const project = { id: makeId(name), name: name.trim(), createdAt: new Date().toISOString() };
    await putJson(this.store, projectKey(project.id), project);
    return project;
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

export async function deleteProject(store: AssetStore, id: string): Promise<number> {
  validateId(id);
  let count = 0;
  const galleryKeys = (await store.list("gallery/items/")).filter((key) => key.endsWith(".json"));
  for (const key of galleryKeys) {
    const item = await getJson<{ source?: { projectId?: string } }>(store, key).catch(() => null);
    if (item?.source?.projectId === id) {
      await store.delete(key);
      count++;
    }
  }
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

export async function addGalleryItem(store: AssetStore, bytes: Uint8Array, meta: GalleryInput): Promise<GalleryItem> {
  validateId(meta.source.projectId);
  validateId(meta.source.workId);
  const hash = Array.from(new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", bytes.slice().buffer as ArrayBuffer))).map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const extension = ({ "image/jpeg": "jpg", "image/svg+xml": "svg", "model/gltf-binary": "glb", "video/mp4": "mp4", "audio/mpeg": "mp3" } as Record<string, string>)[meta.mimeType] ?? meta.mimeType.split("/").at(-1)?.replace(/[^a-z0-9]/gi, "").toLowerCase();
  const key = `gallery/blobs/${hash}.${extension || "bin"}`;
  const item = GalleryItem.parse({ ...meta, id: randomId(), key, bytes: bytes.byteLength, createdAt: new Date().toISOString() });
  if (!(await store.get(key))) await store.put(key, bytes, meta.mimeType);
  await putJson(store, `gallery/items/${item.id}.json`, item);
  return item;
}

export async function listGallery(store: AssetStore, filter: { kind?: WorkKindId; projectId?: string; characterId?: string } = {}) {
  if (filter.projectId) validateId(filter.projectId);
  const keys = (await store.list("gallery/items/")).filter((key) => key.endsWith(".json"));
  const items: (GalleryItem | null)[] = await Promise.all(keys.map((key) => getJson<unknown>(store, key).then((value) => value ? GalleryItem.parse(value) : null).catch(() => null)));
  return items.filter((item): item is NonNullable<typeof item> => !!item &&
    (!filter.kind || item.source.kind === filter.kind) &&
    (!filter.projectId || item.source.projectId === filter.projectId) &&
    (!filter.characterId || item.characterIds.includes(filter.characterId))
  ).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export type WorkStageFn = (state: WorkState, opts: { signal?: AbortSignal }) => Promise<void>;
export interface WorkModule { kind: WorkKindId; stages: Record<string, WorkStageFn> }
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
    if (latest) {
      if (latest.projectId !== state.projectId || latest.id !== state.id || latest.kind !== state.kind) {
        throw new LocalizedError(msg("err.work.stateMismatch"));
      }
      const current = state as unknown as Record<string, unknown>;
      for (const key of Object.keys(current)) delete current[key];
      Object.assign(state, latest);
    }
    if (opts.from) {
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
        state.waitingFor = gate;
        await putJson(store, workKey(state.projectId, state.id), state);
        return state;
      }
      const run = module.stages[stage];
      if (!run) throw new LocalizedError(msg("err.work.missingStage", { stage }));
      try {
        await run(state, { signal: opts.signal });
        state.done[stage] = new Date().toISOString();
        state.stats[stage] = (state.stats[stage] ?? 0) + 1;
        delete state.lastError;
        delete state.waitingFor;
        await putJson(store, workKey(state.projectId, state.id), state);
      } catch (error) {
        state.lastError = { stage, message: error instanceof Error ? error.message : String(error), at: new Date().toISOString() };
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

