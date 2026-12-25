import { billingOfAdapter, priceKnown } from "@ys/media-gateway";
import { retryUnknownArgs } from "./cli-jobs.ts";
import { claudeCatalogModels } from "./refresh-models.ts";
import { lstatSync } from "node:fs";
import { join } from "node:path";
import { BANK_NOTE_MAX,
  type Billing,
  acpAllowed,
  AGENT_ROLES,
  AgentModelOverrides,
  applyLineStyle,
  approvalCeilingUsd,
  CharacterWorkInput,
  cleanModelSettings,
  DEFAULT_TIER_MODEL,
  formatText,
  formatUsd,
  spendLabel,
  GALLERY_ITEM_ID,
  isLocalizedError,
  LineStyle,
  LocalizedError,
  modelFor,
  Model3dBuildOutput,
  Model3dWorkInput,
  msg,
  openaiChoice,
  openaiSecretKey,
  parseGameAssetProductionInput,
  PhotoWorkInput,
  parsePhotoWorkInput,
  sanitizeSvg,
  STYLE_PACKS,
  stylePackOf,
  usd,
  WORK_KINDS,
  WORK_KINDS_BY_ID,
  acpChoice,
  openaiNeedsPrice,
  openaiUsable,
  type AgentRole,
  type Capability,
  type CostApproval,
  type GalleryItem,
  type MessageLocale,
  type ModelSettings,
  type OpenAiProviderBilling,
  type OpenAiProviderCapabilities,
  type OpenAiProviderModels,
  type WorkKindId, exhaustedPhotoIndices, withExtraPhotoDraw, gameReviewSeen } from "@ys/core";
import { VideoWorkInput } from "@ys/core/video-presets";
import type { ProviderAdapter } from "@ys/media-gateway";
import { getJson, type AssetStore } from "@ys/storage";
import { VectorAssetMeta } from "@ys/core";
import type { EpisodeRepo } from "./actions.ts";
import type { CliJobView } from "./cli-jobs.ts";
import { resolveEffectiveEnv } from "./config.ts";
import { runStatusOf } from "./estimate.ts";
import { FOOTAGE_TYPES, sniffFootage } from "./footage.ts";
import { CHARACTER_BANK_ID, listLibraryCharacters, type LibraryCharacter } from "./library.ts";
import { characterWorkRunning } from "./character-jobs.ts";
import { applyCharacterWorkAction, isCharacterWorkAction, type CharacterWorkAction, type CharacterWorkActionResult } from "./character-work.ts";
import { reopenGameAssetItems } from "./game-asset.ts";
import { approvalFor, seenCost, type SeenCost } from "./cost-approval.ts";
import { appendWorkActivity } from "./work-activity.ts";
import { acquireLockForKey, liveLock, liveLockForKey } from "./lock.ts";
import { checkedModel3dOutput } from "./model3d.ts";
import { rasterizeSvg } from "./reference.ts";
import { loadStyleSamples, type StyleSample } from "./samples.ts";
import { sameSeries } from "./series.ts";
import { ACTIVITY_LIMIT, type EpisodeState } from "./state.ts";
import { summarizeEpisode } from "./summaries.ts";
import {
  enforceMaxBudget,
  imageExtOf,
  importLocalFootageFiles,
  isSafeStoreKey,
  MAX_MCP_IMAGE_BYTES,
  MCP_IMAGE_MIME,
  resolveAllowedOutputDir,
  writeAllowedOutputFile,
} from "./service-paths.ts";
import { allowedAcpCommands, loadAcpSettings, loadAgentSettings, loadSavedModelSettings, saveModelSettings } from "./settings.ts";
import { readDrawing } from "./drawings.ts";
import { INBOX_PROJECT_ID } from "./members.ts";
import {
  getInboxProject,
  listGallery,
  ProjectRepo,
  queryGallery,
  workStatus,
  type GalleryPage,
  type WorkState,
  type WorkStatusInfo,
} from "./works.ts";

export interface BankAddBody {
  name?: unknown;
  description?: unknown;
  role?: unknown;
  pack?: unknown;
  lineStyle?: unknown;
  reference?: unknown;
  referenceImages?: unknown;
  /** Yalnız bu çizim için ajan modeli seçimi (rol → model); panel ayarlarını değiştirmez. */
  agentModels?: unknown;
  /** Var olan stüdyo karakteri: çizim bu kayda bağlanır. */
  characterId?: unknown;
  /** Kullanıcının örnek görselleri (yalnız esin): galeri kayıt kimlikleri, dosya yolu değil. */
  exampleItemIds?: unknown;
}

const MAX_EXAMPLES = 6;

/** Örnek görsel kimliklerini depodaki galeri dosyalarına çevirir; anahtarı istemci veremez. */
async function exampleImages(store: AssetStore, ids: unknown): Promise<{ key: string; mimeType: string }[]> {
  if (ids === undefined) return [];
  if (!Array.isArray(ids) || ids.length > MAX_EXAMPLES || !ids.every((id) => typeof id === "string")) {
    throw Object.assign(new LocalizedError(msg("err.character.referencePayload")), { ysHttpStatus: 400 });
  }
  const gallery = ids.length ? await listGallery(store) : [];
  return ids.map((id) => {
    const item = gallery.find((entry) => entry.id === id);
    if (!item || !/^image\/(png|jpeg|webp)$/.test(item.mimeType)) {
      throw Object.assign(new LocalizedError(msg("err.character.exampleImageMissing", { id })), { ysHttpStatus: 400 });
    }
    return { key: item.key, mimeType: item.mimeType };
  });
}

/** "Notla düzelt": reddedilen banka çizimini son denemesinden sürdüren CLI işini başlatır. */
export async function startBankDrawingFix(
  deps: { store: AssetStore; startJob: (episodeId: string, label: string, args: string[]) => Promise<unknown> },
  body: { id?: unknown; note?: unknown },
): Promise<unknown> {
  const id = typeof body.id === "string" ? body.id : "";
  const drawing = await readDrawing(deps.store, id);
  if (!drawing) throw Object.assign(new LocalizedError(msg("err.bank.drawingNotFound", { id })), { ysHttpStatus: 404 });
  if (drawing.accepted) throw Object.assign(new LocalizedError(msg("err.bank.drawingAccepted")), { ysHttpStatus: 409 });
  if (await liveLock(deps.store, CHARACTER_BANK_ID).catch(() => undefined)) {
    throw Object.assign(new LocalizedError(msg("api.busy")), { ysHttpStatus: 409 });
  }
  const note = typeof body.note === "string" ? body.note.trim() : "";
  if (note.length > BANK_NOTE_MAX) {
    throw Object.assign(new LocalizedError(msg("err.bank.noteTooLong", { length: note.length, max: BANK_NOTE_MAX })), { ysHttpStatus: 400 });
  }
  // `--note=` biçimi: "-" ile başlayan not seçenek sanılmasın.
  return deps.startJob(CHARACTER_BANK_ID, "job.bankFix", ["bank", "fix", id, ...(note ? [`--note=${note}`] : [])]);
}

export interface BankCharacterDetail {
  character: LibraryCharacter;
  meta: VectorAssetMeta | null;
  previewImage?: {
    key: string;
    mimeType: "image/png" | "image/jpeg" | "image/webp";
    data: string;
    byteLength: number;
  };
}

/** Kütüphanedeki onaylı karakterleri isteğe bağlı filtrelerle listeler. */
export async function listBankCharacters(
  store: AssetStore,
  filters: { pack?: string; lineStyle?: string; series?: string; bankOnly?: boolean; q?: string } = {},
): Promise<LibraryCharacter[]> {
  const all = await listLibraryCharacters(store);
  const q = filters.q?.trim().toLowerCase();
  return all.filter((c) => {
    if (filters.pack && c.pack !== filters.pack) return false;
    if (filters.lineStyle && c.lineStyle !== filters.lineStyle) return false;
    if (filters.series && !c.mascotOf.some((s) => sameSeries(s, filters.series!))) return false;
    if (filters.bankOnly && !c.bank) return false;
    if (q && !`${c.id} ${c.name} ${c.description} ${c.role ?? ""}`.toLowerCase().includes(q)) return false;
    return true;
  });
}

/** Tam kimlik, kütüphane anahtarı veya benzersiz (>=6 karakter) önek ile banka karakterini bulur. */
export async function resolveBankCharacter(store: AssetStore, idOrPrefix: string): Promise<LibraryCharacter> {
  const query = idOrPrefix.trim();
  const all = await listLibraryCharacters(store);
  const exact = all.find((c) => c.id === query || c.key === query);
  if (exact) return exact;
  if (query.length >= 6) {
    const matches = all.filter((c) => c.id.startsWith(query));
    if (matches.length === 1) return matches[0]!;
  }
  throw new LocalizedError(msg("err.bank.notFound", { id: idOrPrefix }));
}

async function readCheckedPngOrRaster(
  store: AssetStore,
  character: LibraryCharacter,
  maxBytes: number,
): Promise<BankCharacterDetail["previewImage"]> {
  const maxMb = Number((maxBytes / (1024 * 1024)).toFixed(2));
  if (character.figurePreview) {
    if (!isSafeStoreKey(character.figurePreview)) {
      throw new LocalizedError(msg("mcp.image.badKey", { key: character.figurePreview }));
    }
    const ext = imageExtOf(character.figurePreview);
    const mimeType = MCP_IMAGE_MIME[ext];
    if (!mimeType) {
      throw new LocalizedError(msg("mcp.image.notImage", { key: character.figurePreview }));
    }
    const bytes = await store.get(character.figurePreview);
    if (!bytes) {
      throw new LocalizedError(msg("mcp.image.notFound", { key: character.figurePreview }));
    }
    if (bytes.byteLength > maxBytes) {
      throw new LocalizedError(msg("mcp.image.tooLarge", { key: character.figurePreview, maxMb }));
    }
    if (!sniffFootage(bytes.subarray(0, 16), ext)) {
      throw new LocalizedError(msg("mcp.image.notImage", { key: character.figurePreview }));
    }
    return {
      key: character.figurePreview,
      mimeType,
      data: Buffer.from(bytes).toString("base64"),
      byteLength: bytes.byteLength,
    };
  }

  const svgBytes = await store.get(character.key);
  if (!svgBytes) {
    throw new LocalizedError(msg("mcp.image.notFound", { key: character.key }));
  }
  const style = character.pack ? stylePackOf(character.pack) : undefined;
  const lineStyle = LineStyle.safeParse(character.lineStyle).data;
  const cleanSvg = sanitizeSvg(new TextDecoder().decode(svgBytes));
  const styledSvg = applyLineStyle(cleanSvg, lineStyle ?? style?.lineStyle ?? "outline");
  const raster = await rasterizeSvg(styledSvg);
  if (raster.data.byteLength > maxBytes) {
    throw new LocalizedError(msg("mcp.image.tooLarge", { key: character.key, maxMb }));
  }
  return {
    key: character.key,
    mimeType: "image/png",
    data: Buffer.from(raster.data).toString("base64"),
    byteLength: raster.data.byteLength,
  };
}

/** Banka karakterinin meta bilgilerini ve isteğe bağlı önizleme görselini döndürür. */
export async function getBankCharacterDetail(
  deps: { store: AssetStore; maxImageBytes?: number },
  params: { id: string; includeImage?: boolean },
): Promise<BankCharacterDetail> {
  const character = await resolveBankCharacter(deps.store, params.id);
  const rawMeta = await getJson(deps.store, `${character.key}.json`);
  const parsedMeta = VectorAssetMeta.safeParse(rawMeta);
  const meta = parsedMeta.success ? parsedMeta.data : null;
  const previewImage = params.includeImage
    ? await readCheckedPngOrRaster(deps.store, character, deps.maxImageBytes ?? MAX_MCP_IMAGE_BYTES)
    : undefined;
  return {
    character,
    meta,
    ...(previewImage ? { previewImage } : {}),
  };
}

/**
 * Stüdyo `/api/characters` POST ve MCP `bank_add` için ortak karakter bankası çizim işi başlatıcısı.
 * MCP tarafında `allowReferenceImages: true` ile yalnızca `YS_MCP_ALLOWED_DIRS` içindeki görseller kabul edilir.
 */
export async function startBankCharacterAdd(
  deps: {
    store: AssetStore;
    allowedDirs?: readonly string[];
    startJob: (episodeId: string, label: string, args: string[]) => Promise<unknown>;
    isBankBusy?: () => Promise<boolean>;
  },
  body: BankAddBody,
  options: { allowReferenceImages?: boolean } = {},
): Promise<{ job: unknown; referenceUploads?: { key: string; name: string; size: number }[] }> {
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 80) : "";
  const description = typeof body.description === "string" ? body.description.trim().slice(0, 800) : "";
  if (!name || !description) {
    throw Object.assign(new LocalizedError(msg("api.bank.fields")), { ysHttpStatus: 400 });
  }
  if (typeof body.pack !== "string" || !stylePackOf(body.pack)) {
    throw Object.assign(new LocalizedError(msg("err.bank.badPack", { pack: String(body.pack) })), { ysHttpStatus: 400 });
  }
  const line = body.lineStyle ? LineStyle.safeParse(body.lineStyle) : undefined;
  if (line && !line.success) {
    throw Object.assign(new LocalizedError(msg("api.bank.fields")), { ysHttpStatus: 400 });
  }

  let agentModels: Record<string, string> | undefined;
  if (body.agentModels !== undefined && body.agentModels !== null) {
    const parsed = AgentModelOverrides.safeParse(body.agentModels);
    if (!parsed.success) throw Object.assign(new LocalizedError(msg("api.bank.fields")), { ysHttpStatus: 400 });
    if (Object.keys(parsed.data).length > 0) agentModels = parsed.data;
  }

  // Çizim var olan bir karakter kaydına bağlanır (paneldeki "Foto ve animasyon" ile "Çizgi video" birlikte).
  const characterId = body.characterId === undefined ? undefined : String(body.characterId);
  if (characterId !== undefined && !/^[a-z0-9][a-z0-9-]*$/.test(characterId)) {
    throw Object.assign(new LocalizedError(msg("api.bank.fields")), { ysHttpStatus: 400 });
  }

  const examples = await exampleImages(deps.store, body.exampleItemIds);

  let validatedPaths: string[] | undefined;
  if (options.allowReferenceImages && Array.isArray(body.referenceImages) && body.referenceImages.length > 0) {
    const filePaths = body.referenceImages.filter((item): item is string => typeof item === "string");
    if (filePaths.length !== body.referenceImages.length) {
      throw Object.assign(new LocalizedError(msg("err.character.referencePayload")), { ysHttpStatus: 400 });
    }
    validatedPaths = filePaths;
  }

  // Referans dosyaları depoya kopyalamadan önce banka meşguliyetini doğrula.
  if (deps.isBankBusy && await deps.isBankBusy()) {
    throw Object.assign(new LocalizedError(msg("api.busy")), { ysHttpStatus: 409 });
  }
  if (await liveLock(deps.store, CHARACTER_BANK_ID).catch(() => undefined)) {
    throw Object.assign(new LocalizedError(msg("api.busy")), { ysHttpStatus: 409 });
  }

  let referenceUploads: { key: string; name: string; size: number; mimeType: string }[] = [];
  if (validatedPaths) {
    const imported = await importLocalFootageFiles(deps.store, validatedPaths, deps.allowedDirs ?? [], {
      imagesOnly: true,
      maxCount: 4,
    });
    referenceUploads = imported.map((u) => ({
      key: u.key,
      name: u.name,
      size: u.size,
      mimeType: FOOTAGE_TYPES[u.ext],
    }));
  }

  const opt = (flag: string, v: unknown) => (typeof v === "string" && v.trim() ? [flag, v.trim().slice(0, 200)] : []);
  const cliArgs = [
    "bank",
    "add",
    "--name",
    name,
    "--desc",
    description,
    "--pack",
    body.pack,
    ...opt("--line", line?.data),
    ...opt("--role", body.role),
    ...opt("--reference", body.reference),
    ...opt("--character-id", characterId),
    ...(agentModels ? ["--models", JSON.stringify(agentModels)] : []),
    ...(examples.length ? ["--example-images", JSON.stringify(examples)] : []),
    ...(referenceUploads.length
      ? ["--reference-images", JSON.stringify(referenceUploads.map(({ key, mimeType }) => ({ key, mimeType })))]
      : []),
  ];

  const job = await deps.startJob(CHARACTER_BANK_ID, "job.bankAdd", cliArgs);
  return {
    job,
    ...(referenceUploads.length
      ? { referenceUploads: referenceUploads.map(({ key, name: fileName, size }) => ({ key, name: fileName, size })) }
      : {}),
  };
}

export const GALLERY_QUERY_KINDS = ["all", "photo", "character", "game-asset", "model3d", "video"] as const;
export type GalleryQueryKind = (typeof GALLERY_QUERY_KINDS)[number];

export interface QueryStudioGalleryParams {
  projectId?: string;
  /** Proje kimliği ya da hiçbir projede olmayanlar için "none"; verilirse `projectId`'den önce gelir. */
  project?: string;
  work?: string;
  sort?: string;
  kind?: string;
  characterId?: string;
  stylePack?: string;
  status?: string;
  q?: string;
  from?: string;
  to?: string;
  offset?: number;
  limit?: number;
}

/** Stüdyo `/api/gallery` ve MCP `gallery_list` için ortak galeri sorgulama servisi. */
export async function queryStudioGallery(
  store: AssetStore,
  params: QueryStudioGalleryParams = {},
): Promise<GalleryPage & { nextOffset: number | null }> {
  const kind = (params.kind || "all") as GalleryQueryKind;
  if (!GALLERY_QUERY_KINDS.includes(kind)) {
    throw Object.assign(new LocalizedError(msg("err.work.unknownKind", { kind })), { ysHttpStatus: 400 });
  }
  const limit = Math.min(100, Math.max(1, Number(params.limit) || 24));
  const offset = Math.max(0, Number(params.offset) || 0);
  const projectId = params.project && params.project !== "none" ? params.project : params.projectId || undefined;
  const projectless = params.project === "none" || projectId === INBOX_PROJECT_ID;
  if (!projectless && projectId) {
    const project = await new ProjectRepo(store).get(projectId);
    if (!project || project.deletedAt) {
      throw Object.assign(new LocalizedError(msg("err.work.projectMissing", { id: projectId })), { ysHttpStatus: 404 });
    }
  }
  const sort = params.sort || "new";
  if (sort !== "new" && sort !== "old" && sort !== "name") {
    throw Object.assign(new LocalizedError(msg("api.badJson")), { ysHttpStatus: 400 });
  }
  const page = await queryGallery(store, {
    kinds: kind === "all" ? ["photo", "character", "game-asset", "model3d", "video"] : undefined,
    kind: kind === "all" ? undefined : kind,
    ...(projectless ? { projectless } : { projectId }),
    workId: params.work || undefined,
    sort,
    characterId: params.characterId || undefined,
    stylePack: params.stylePack || undefined,
    status: params.status === "completed" ? "completed" : undefined,
    q: params.q || undefined,
    from: params.from || undefined,
    to: params.to || undefined,
    offset,
    limit,
  });
  return {
    ...page,
    nextOffset: offset + page.items.length < page.total ? offset + page.items.length : null,
  };
}

export interface GalleryImageResult {
  item: GalleryItem;
  key: string;
  mimeType: "image/png" | "image/jpeg" | "image/webp";
  data: string;
  byteLength: number;
}

/**
 * Yalnızca kayıtlı bir galeri öğesine ait PNG/JPEG/WebP görseli doğrular;
 * okumadan önce uzantıyı kontrol eder, boyut tavanını ve magic byte imzasını uygular.
 */
export async function getGalleryImage(
  deps: { store: AssetStore; maxBytes?: number },
  params: { itemId?: string; key?: string; maxBytes?: number },
): Promise<GalleryImageResult> {
  if (!params.itemId && !params.key) {
    throw new LocalizedError(msg("mcp.gallery.missingTarget"));
  }
  const maxBytes = params.maxBytes ?? deps.maxBytes ?? MAX_MCP_IMAGE_BYTES;
  const maxMb = Number((maxBytes / (1024 * 1024)).toFixed(2));
  const all = await listGallery(deps.store);

  let item: GalleryItem | undefined;
  if (params.itemId) {
    if (!GALLERY_ITEM_ID.test(params.itemId)) {
      throw new LocalizedError(msg("err.gallery.notFound", { id: params.itemId }));
    }
    item = all.find((candidate) => candidate.id === params.itemId);
    if (!item) {
      throw new LocalizedError(msg("err.gallery.notFound", { id: params.itemId }));
    }
    if (params.key && item.key !== params.key) {
      throw new LocalizedError(msg("mcp.gallery.badKey", { key: params.key }));
    }
  } else {
    const rawKey = params.key!;
    if (!isSafeStoreKey(rawKey) || !/^gallery\/blobs\/[a-f0-9]{64}\.[a-z0-9]+$/i.test(rawKey)) {
      throw new LocalizedError(msg("mcp.gallery.badKey", { key: rawKey }));
    }
    item = all.find((candidate) => candidate.key === rawKey);
    if (!item) {
      throw new LocalizedError(msg("mcp.gallery.badKey", { key: rawKey }));
    }
  }

  const resolvedKey = item.key;
  const ext = imageExtOf(resolvedKey);
  const mimeType = MCP_IMAGE_MIME[ext];
  if (!mimeType) {
    throw new LocalizedError(msg("mcp.image.notImage", { key: resolvedKey }));
  }
  // Tam nesneyi depodan okumadan önce galeri kaydındaki bayt boyutunu tavanla karşılaştır.
  if (item.bytes > maxBytes) {
    throw new LocalizedError(msg("mcp.image.tooLarge", { key: resolvedKey, maxMb }));
  }

  const bytes = await deps.store.get(resolvedKey);
  if (!bytes) {
    throw new LocalizedError(msg("mcp.image.notFound", { key: resolvedKey }));
  }
  if (bytes.byteLength > maxBytes) {
    throw new LocalizedError(msg("mcp.image.tooLarge", { key: resolvedKey, maxMb }));
  }
  if (!sniffFootage(bytes.subarray(0, 16), ext)) {
    throw new LocalizedError(msg("mcp.image.notImage", { key: resolvedKey }));
  }

  return {
    item,
    key: resolvedKey,
    mimeType,
    data: Buffer.from(bytes).toString("base64"),
    byteLength: bytes.byteLength,
  };
}

export const SUPPORTED_MEDIA_WORK_KINDS = ["photo", "character", "game-asset", "model3d"] as const;
export type SupportedMediaWorkKind = (typeof SUPPORTED_MEDIA_WORK_KINDS)[number];

/** Bir projenin işlerini listeler; isteğe bağlı tür filtresi uygular. */
export async function listProjectWorks(
  store: AssetStore,
  projectId: string,
  kind?: string | null,
): Promise<WorkState[]> {
  const repo = new ProjectRepo(store);
  const project = await repo.get(projectId);
  // Sistem projesi ilk projesiz üretime kadar kayıtsızdır; boş listelenir.
  if ((!project && projectId !== INBOX_PROJECT_ID) || project?.deletedAt) {
    throw Object.assign(new LocalizedError(msg("err.work.projectMissing", { id: projectId })), { ysHttpStatus: 404 });
  }
  if (kind && !WORK_KINDS.includes(kind as WorkKindId)) {
    throw Object.assign(new LocalizedError(msg("api.badJson")), { ysHttpStatus: 400 });
  }
  const works = await repo.listWorks(projectId);
  return kind ? works.filter((work) => work.kind === kind) : works;
}

/** Tüm projelerdeki veya tek bir projedeki işleri birleşik canlı durumlarıyla listeler. */
export async function listWorksWithStatus(
  deps: { store: AssetStore; getJob: (id: string) => CliJobView | undefined },
  filters: { projectId?: string; kind?: string; status?: string } = {},
): Promise<{ work: WorkState; status: WorkStatusInfo; job: CliJobView | null }[]> {
  const repo = new ProjectRepo(deps.store);
  let works: WorkState[];
  if (filters.projectId) {
    works = await listProjectWorks(deps.store, filters.projectId, filters.kind && filters.kind !== "all" ? filters.kind : undefined);
  } else {
    if (filters.kind && filters.kind !== "all" && !WORK_KINDS.includes(filters.kind as WorkKindId)) {
      throw Object.assign(new LocalizedError(msg("err.work.unknownKind", { kind: filters.kind })), { ysHttpStatus: 400 });
    }
    const projects = await repo.list();
    const perProject = await Promise.all(projects.map((p) => repo.listWorks(p.id)));
    works = perProject.flat().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    if (filters.kind && filters.kind !== "all") {
      works = works.filter((w) => w.kind === filters.kind);
    }
  }

  const enriched = await Promise.all(
    works.map(async (work) => {
      const job = deps.getJob(work.id) ?? null;
      const locked = Boolean(
        // Kilit dosyası okunamazsa yalnız bir aşaması açık iş "çalışıyor" sayılır (bitmiş ya da hatalı iş değil).
        await liveLockForKey(deps.store, `${work.projectId}/${work.id}`, `projects/${work.projectId}/works/${work.id}/lock`).catch(
          () => Boolean(work.activeStage),
        ),
      );
      const status = workStatus(work, { jobStatus: job?.status === "running" ? "running" : undefined, locked });
      return { work, status, job };
    }),
  );

  return filters.status ? enriched.filter((item) => item.status.status === filters.status) : enriched;
}

/** `workId` ile iş kaydını bulur (`projectId` verilmezse tüm projelerde arar). */
export async function findWorkById(store: AssetStore, workId: string, projectId?: string): Promise<WorkState> {
  const repo = new ProjectRepo(store);
  if (projectId) {
    const work = await repo.getWork(projectId, workId);
    if (!work) throw Object.assign(new LocalizedError(msg("mcp.work.notFound", { id: workId })), { ysHttpStatus: 404 });
    return work;
  }
  const projects = await repo.list();
  for (const project of projects) {
    const work = await repo.getWork(project.id, workId);
    if (work) return work;
  }
  throw Object.assign(new LocalizedError(msg("mcp.work.notFound", { id: workId })), { ysHttpStatus: 404 });
}

export interface ProjectWorkDetailResult {
  work: WorkState;
  job: CliJobView | null;
  status: WorkStatusInfo;
  activity?: EpisodeState["activity"];
  episodeMissing?: boolean;
}

/** Tek bir üretim işinin canlı durumunu ve bağlı video bölüm özetini okur. */
export async function getProjectWorkDetail(
  deps: { store: AssetStore; episodeRepo: EpisodeRepo; getJob: (id: string) => CliJobView | undefined },
  projectId: string,
  workId: string,
): Promise<ProjectWorkDetailResult | null> {
  const work = await new ProjectRepo(deps.store).getWork(projectId, workId);
  if (!work) return null;
  const job = deps.getJob(workId) ?? null;
  const locked = Boolean(
    await liveLockForKey(deps.store, `${projectId}/${workId}`, `projects/${projectId}/works/${workId}/lock`).catch(() => Boolean(work.activeStage)),
  );
  if (work.kind === "video") {
    const parsed = VideoWorkInput.safeParse(work.input);
    if (parsed.success) {
      const episodeId = parsed.data.episodeId;
      let episode: EpisodeState | null = null;
      try {
        episode = await deps.episodeRepo.load(episodeId);
      } catch (err) {
        if (!(isLocalizedError(err) && err.text.key === "err.episode.notFound")) throw err;
      }
      const episodeJob = deps.getJob(episodeId) ?? job;
      // Bozuk kilit dosyası: bölüm son 15 dakikada canlılık gösterdiyse çalışıyor sayılır (silme kuralıyla aynı).
      const episodeLocked = Boolean(await liveLock(deps.store, episodeId).catch(() => (episode ? runStatusOf(episode).status === "running" : false)));
      const status = workStatus(work, {
        jobStatus: episodeJob?.status === "running" ? "running" : undefined,
        locked: locked || episodeLocked,
        ...(episode ? { episode: summarizeEpisode(episode) } : {}),
      });
      const activity = episode && Array.isArray(episode.activity) ? episode.activity.slice(-ACTIVITY_LIMIT) : [];
      return { work, job: episodeJob, status, activity, episodeMissing: !episode };
    }
  }
  const status = workStatus(work, { jobStatus: job?.status === "running" ? "running" : undefined, locked });
  return { work, job, status };
}

export interface CreateOrResumeWorkDeps {
  store: AssetStore;
  providers: readonly ProviderAdapter[] | (() => readonly ProviderAdapter[]);
  startJob: (workId: string, label: string, args: string[]) => Promise<unknown>;
  isBusy?: (workId: string, work: WorkState) => Promise<boolean>;
}

export interface CreateOrResumeWorkBody {
  input?: unknown;
  workId?: unknown;
  kind?: unknown;
  budgetUsd?: unknown;
  retryItems?: unknown;
  /** Fotoğraf işi: hakkı dolan kare için bir yeni çizim (kullanıcının açık seçimi). */
  newAttempt?: unknown;
  from?: unknown;
  /** Yalnız sürdürürken: başka servis ve rol → model ("Başka modelle dene"). */
  providerId?: unknown;
  agentModels?: unknown;
  /** Yalnız yeni işte: tek kullanıcı gönderiminin kimliği; yinelenen istek aynı işi alır. */
  request?: unknown;
}

const WORK_JOB_LABELS: Record<SupportedMediaWorkKind | "video", string> = {
  photo: "job.photo",
  character: "job.character",
  "game-asset": "job.gameAsset",
  model3d: "job.model3d",
  video: "job.video",
};

function isSupportedMediaWorkKind(kind: unknown): kind is SupportedMediaWorkKind {
  return kind === "photo" || kind === "character" || kind === "game-asset" || kind === "model3d";
}

function validateProviderForWork(
  providers: readonly ProviderAdapter[],
  providerId: string | undefined,
  capabilities: readonly Capability[],
  anyCapability = false,
): void {
  if (!providerId) return;
  const supports = (p: ProviderAdapter) => (anyCapability ? capabilities.some((c) => p.capabilities.includes(c)) : capabilities.every((c) => p.capabilities.includes(c)));
  if (!providers.some((p) => p.id === providerId && supports(p))) {
    throw new LocalizedError(msg("api.provider.unavailable", { provider: providerId }));
  }
}

const dollars = (micros: number | undefined): number | undefined => (micros === undefined ? undefined : micros / 1_000_000);

/** Sınır yazılmışsa azami değeri aşamaz; `requireLimit` (MCP: kimseye sorulamaz) sınırsız işi reddeder. */
function checkWorkLimit(limitUsd: number | undefined, maxBudgetUsd: number | undefined, requireLimit: boolean): void {
  if (limitUsd === undefined && requireLimit) throw new LocalizedError(msg("api.budget.limitRequired"));
  if (limitUsd !== undefined) enforceMaxBudget(limitUsd, maxBudgetUsd);
}

/** Yeni bir Media Studio işi için tüm şema, USD bütçe tavanı ve sağlayıcı kısıtlarını yan etkisiz doğrular. */
export function validateWorkCreateInput(
  kind: SupportedMediaWorkKind,
  projectId: string,
  rawBodyInput: unknown,
  providers: readonly ProviderAdapter[],
  maxBudgetUsd?: number,
  requireLimit = false,
): Record<string, unknown> {
  const rawObj =
    rawBodyInput && typeof rawBodyInput === "object" && !Array.isArray(rawBodyInput)
      ? (rawBodyInput as Record<string, unknown>)
      : {};
  // Harcama onayı iş girdisiyle gelmez; yalnız `approve-cost` eylemi yazar.
  const { costApproval: _approval, ...body } = rawObj;
  const parsedAgentModels = AgentModelOverrides.safeParse(rawObj.agentModels ?? {});
  if (!parsedAgentModels.success) {
    throw new LocalizedError(msg("api.agentModel.invalid", { agent: String(parsedAgentModels.error.issues[0]?.path[0] ?? "?") }));
  }

  if (kind === "character") {
    // İşin kendi yazdığı alanlar (adaylar, yeniden çizim sırası) açılışta verilemez.
    const { mainCandidates: _c, mainTarget: _t, redraw: _r, slotRounds: _s, describe: _d, settledSlots: _x, detachedAt: _a, ...own } = body;
    const input = CharacterWorkInput.parse(own);
    if (input.stylePackId && !stylePackOf(input.stylePackId)) throw new LocalizedError(msg("err.photo.stylePack"));
    checkWorkLimit(input.budgetUsd, maxBudgetUsd, requireLimit);
    // Karakter işi hem yazıdan resim hem referanslı çizer; OpenAI uyumlu sunucularda bu iki yetenek ayrı kimliktedir, biri yeter (öteki adım otomatik seçilir).
    validateProviderForWork(providers, input.providerId, ["t2i", "i2i_multiref"], true);
    return input as Record<string, unknown>;
  }
  if (kind === "game-asset") {
    const input = parseGameAssetProductionInput(body);
    if (input.projectId !== projectId) throw new LocalizedError(msg("err.gameAsset.changed"));
    checkWorkLimit(dollars(input.maxCostMicroUsd), maxBudgetUsd, requireLimit);
    const capability = input.characterIds.length || input.characterId ? "i2i_multiref" : "t2i";
    validateProviderForWork(providers, input.providerId, [capability]);
    return input as Record<string, unknown>;
  }
  if (kind === "model3d") {
    const input = Model3dWorkInput.parse(body);
    if (input.stylePackId && !stylePackOf(input.stylePackId)) throw new LocalizedError(msg("err.model3d.stylePack"));
    return input as Record<string, unknown>;
  }
  const input = parsePhotoWorkInput(body);
  checkWorkLimit(input.budgetUsd, maxBudgetUsd, requireLimit);
  const needI2i = input.characterIds.length || input.characterId || input.referenceItemIds.length;
  validateProviderForWork(providers, input.providerId, [needI2i ? "i2i_multiref" : "t2i"]);
  return input as Record<string, unknown>;
}

/** Sürdürürken istenen servis ve yazı modeli; iş türünün açılışta kabul ettiğiyle aynı kurallar. */
function workModelChoice(
  work: WorkState,
  body: CreateOrResumeWorkBody,
  providers: readonly ProviderAdapter[],
): Record<string, unknown> | undefined {
  const providerId = typeof body.providerId === "string" && body.providerId ? body.providerId : undefined;
  const parsed = AgentModelOverrides.safeParse(body.agentModels ?? {});
  if (!parsed.success) {
    throw new LocalizedError(msg("api.agentModel.invalid", { agent: String(parsed.error.issues[0]?.path[0] ?? "?") }));
  }
  const changesModels = Object.keys(parsed.data).length > 0;
  if (providerId) {
    // Oyun varlığında servis, kayıtlı öğelerin kimliğine girer: değişirse iş bir daha hiç çalışmaz.
    if (work.kind === "game-asset" && work.items?.length && providerId !== work.input.providerId) {
      throw new LocalizedError(msg("err.gameAsset.providerFixed"));
    }
    // 3D modelde resim servisi yoktur.
    if (work.kind === "model3d") throw new LocalizedError(msg("api.provider.unavailable", { provider: providerId }));
    if (work.kind === "character") {
      validateProviderForWork(providers, providerId, ["t2i", "i2i_multiref"], true);
    } else {
      const input = work.input as { characterIds?: unknown[]; characterId?: unknown; referenceItemIds?: unknown[] };
      const refs = Boolean(input.characterIds?.length || input.characterId || input.referenceItemIds?.length);
      validateProviderForWork(providers, providerId, [refs ? "i2i_multiref" : "t2i"]);
    }
  }
  if (!providerId && !changesModels) return undefined;
  return {
    ...(providerId ? { providerId } : {}),
    ...(changesModels ? { agentModels: { ...(work.input.agentModels as Record<string, string> | undefined), ...parsed.data } } : {}),
  };
}

/** İş kaydını kilit altında yeniden okuyup değiştirir; önceki hâli geri alma için döner. */
async function changeWork(store: AssetStore, projectId: string, workId: string, change: (work: WorkState) => void | Promise<void>): Promise<{ before: WorkState; after: WorkState }> {
  const release = await acquireLockForKey(store, `${projectId}/${workId}`, `projects/${projectId}/works/${workId}/lock`)
    .catch((error: Error) => { throw Object.assign(error, { ysHttpStatus: 409 }); });
  try {
    const repo = new ProjectRepo(store);
    const work = await repo.getWork(projectId, workId);
    if (!work) throw Object.assign(new LocalizedError(msg("api.notFound")), { ysHttpStatus: 404 });
    const before = structuredClone(work);
    await change(work);
    await repo.saveWork(work);
    return { before, after: structuredClone(work) };
  } finally {
    await release();
  }
}

/** `changeWork` yazısını geri alır; arada başka biri yazdıysa ya da iş kilitliyse dokunmaz. */
async function restoreWork(store: AssetStore, { before, after }: { before: WorkState; after: WorkState }): Promise<void> {
  await changeWork(store, before.projectId, before.id, (work) => {
    if (JSON.stringify(work) !== JSON.stringify(after)) return;
    const current = work as unknown as Record<string, unknown>;
    for (const key of Object.keys(current)) delete current[key];
    Object.assign(work, before);
  }).catch(() => {});
}

/** Aynı karakter için (hangi projede olursa olsun) başka bir karakter işi çalışıyor mu? İki iş aynı karta yazıp birbirini bozar. */
async function characterJobRunning(deps: CreateOrResumeWorkDeps, characterId: string, exceptWorkId?: string): Promise<boolean> {
  return characterWorkRunning(deps.store, characterId, { ...(exceptWorkId ? { exceptWorkId } : {}), ...(deps.isBusy ? { isBusy: deps.isBusy } : {}) });
}

type StartedProjectWork = { work: WorkState; job: unknown; status: 200 | 201 };

/** Süren gönderimler (depo başına): aynı kimlikli ikinci istek ilkinin sonucunu bekler. */
const pendingRequests = new WeakMap<AssetStore, Map<string, Promise<StartedProjectWork>>>();

/** İş kimliği gönderim kimliğinden türetilir: iş kaydının kendisi "bu gönderim açıldı" bilgisidir. */
async function requestWorkId(projectId: string, request: string): Promise<string> {
  const hash = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${projectId}/${request}`));
  const hex = Array.from(new Uint8Array(hash, 0, 16), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Aynı gönderim kimliğiyle gelen yeni iş isteği tek iş açar: yanıtı kaybolan istek yinelenince ilk iş döner ve ikinci
 * kez başlatılmaz. Başlatılamayan işin kaydı silindiği için aynı kimlik yeniden denenebilir.
 */
async function onceForRequest(
  deps: CreateOrResumeWorkDeps,
  projectId: string,
  request: unknown,
  autoProject: boolean,
  create: (workId: string) => Promise<StartedProjectWork>,
): Promise<StartedProjectWork> {
  if (typeof request !== "string" || !/^[A-Za-z0-9_-]{8,64}$/.test(request)) throw new LocalizedError(msg("api.badJson"));
  const pending = pendingRequests.get(deps.store) ?? new Map<string, Promise<StartedProjectWork>>();
  pendingRequests.set(deps.store, pending);
  const key = JSON.stringify([projectId, request]);
  let running = pending.get(key);
  if (!running) {
    running = (async () => {
      const resolved = autoProject && !projectId ? (await getInboxProject(deps.store)).id : projectId;
      const workId = await requestWorkId(resolved, request);
      const existing = await new ProjectRepo(deps.store).getWork(resolved, workId);
      return existing ? { work: existing, job: null, status: 200 as const } : create(workId);
    })().finally(() => pending.delete(key));
    pending.set(key, running);
  }
  return running;
}

/**
 * Stüdyo `/api/projects/[id]/works` POST ve MCP `work_create` / `work_run` için ortak iş oluşturma ve sürdürme servisi.
 * Varsayılan olarak `startRun: true` (Stüdyo davranışı); MCP oluştururken `startRun: false` geçebilir.
 */
export async function createOrResumeProjectWork(
  deps: CreateOrResumeWorkDeps,
  projectId: string,
  body: CreateOrResumeWorkBody,
  options: { startRun?: boolean; maxBudgetUsd?: number; autoProject?: boolean; requireLimit?: boolean } = {},
): Promise<StartedProjectWork> {
  if (body.request !== undefined && typeof body.workId !== "string") {
    return onceForRequest(deps, projectId, body.request, options.autoProject === true, (workId) => startProjectWork(deps, projectId, body, options, workId));
  }
  return startProjectWork(deps, projectId, body, options);
}

async function startProjectWork(
  deps: CreateOrResumeWorkDeps,
  projectId: string,
  body: CreateOrResumeWorkBody,
  options: { startRun?: boolean; maxBudgetUsd?: number; autoProject?: boolean; requireLimit?: boolean },
  newId?: string,
): Promise<StartedProjectWork> {
  // Karakter işlerinde "başka iş var mı" denetimi ile iş kaydı/başlatma tek adımda olmalı: aynı anda gelen iki istek ikisi de
  // denetimi geçip iki iş açmasın (denemede 11 yerine 22 görsel çizildi). Karakter başına kısa bir kilit tutulur; Stüdyo,
  // MCP `work_create` ve `work_run` hep bu yoldan geçer.
  let characterId: string | undefined;
  if (options.startRun !== false && (body.kind === "character" || typeof body.workId === "string")) {
    if (typeof body.workId === "string") {
      const existing = await new ProjectRepo(deps.store).getWork(options.autoProject && !projectId ? (await getInboxProject(deps.store)).id : projectId, body.workId);
      if (existing?.kind === "character") characterId = String(existing.input.characterId);
    } else {
      const requested = (body.input ?? {}) as Record<string, unknown>;
      if (typeof requested.characterId === "string") characterId = requested.characterId;
    }
  }
  if (!characterId) return createOrResumeProjectWorkUnlocked(deps, projectId, body, options, newId);
  let release: (() => Promise<void>) | undefined;
  try {
    release = await acquireLockForKey(deps.store, `character-${characterId}`, `characters/${characterId}/job-start.lock`);
  } catch (error) {
    const key = isLocalizedError(error) ? error.text.key : undefined;
    if (key === "err.lock.busy" || key === "err.lock.contended") throw Object.assign(new LocalizedError(msg("api.busy")), { ysHttpStatus: 409 });
    throw error;
  }
  try {
    return await createOrResumeProjectWorkUnlocked(deps, projectId, body, options, newId);
  } finally {
    await release().catch(() => undefined);
  }
}

async function createOrResumeProjectWorkUnlocked(
  deps: CreateOrResumeWorkDeps,
  projectId: string,
  body: CreateOrResumeWorkBody,
  options: { startRun?: boolean; maxBudgetUsd?: number; autoProject?: boolean; requireLimit?: boolean },
  newId?: string,
): Promise<StartedProjectWork> {
  const repo = new ProjectRepo(deps.store);
  const resolvedProjectId = options.autoProject && !projectId ? (await getInboxProject(deps.store)).id : projectId;
  const resumeId = typeof body.workId === "string" ? body.workId : undefined;
  const kind: SupportedMediaWorkKind =
    body.kind === "character"
      ? "character"
      : body.kind === "game-asset"
        ? "game-asset"
        : body.kind === "model3d"
          ? "model3d"
          : "photo";

  const availableProviders = typeof deps.providers === "function" ? deps.providers() : deps.providers;
  let work = resumeId ? await repo.getWork(resolvedProjectId, resumeId) : null;

  if (!resumeId) {
    const input = validateWorkCreateInput(kind, resolvedProjectId, body.input, availableProviders, options.maxBudgetUsd, options.requireLimit);
    if (kind === "character" && options.startRun !== false && await characterJobRunning(deps, String(input.characterId))) {
      throw Object.assign(new LocalizedError(msg("api.busy")), { ysHttpStatus: 409 });
    }
    work = await repo.createWork(resolvedProjectId, kind, input, newId);
  }

  if (!work || !isSupportedMediaWorkKind(work.kind)) {
    throw Object.assign(new LocalizedError(msg("api.notFound")), { ysHttpStatus: 404 });
  }

  const retryItems = body.retryItems;
  /** İstek kabul edilirse iş girdisine yazılacak alanlar. */
  const patch: Record<string, unknown> = {};
  if (work.kind === "game-asset") {
    const input = parseGameAssetProductionInput(work.input);
    if (input.projectId !== resolvedProjectId) throw new LocalizedError(msg("err.gameAsset.changed"));
    checkWorkLimit(dollars(input.maxCostMicroUsd), options.maxBudgetUsd, options.requireLimit === true);
    if (
      resumeId &&
      retryItems !== undefined &&
      (!Array.isArray(retryItems) || retryItems.some((index) => !Number.isInteger(index) || index < 0 || index >= input.count))
    ) {
      throw new LocalizedError(msg("err.gameAsset.retryItems"));
    }
  }

  if (resumeId) {
    if (work.kind === "character") {
      const parsed = CharacterWorkInput.parse(work.input);
      checkWorkLimit(parsed.budgetUsd, options.maxBudgetUsd, options.requireLimit === true);
    } else if (work.kind === "model3d") {
      Model3dWorkInput.parse(work.input);
    } else if (work.kind === "photo") {
      const budgetUsd = PhotoWorkInput.shape.budgetUsd.parse(body.budgetUsd !== undefined ? body.budgetUsd : work.input.budgetUsd);
      checkWorkLimit(budgetUsd, options.maxBudgetUsd, options.requireLimit === true);
      // Yazma, isteği geri çevirebilecek bütün denetimlerden sonra ve iş kilidi altında yapılır.
      if (body.budgetUsd !== undefined) patch.budgetUsd = budgetUsd;
    }
  }

  let fromStage: string | undefined;
  if (typeof body.from === "string" && body.from.trim()) {
    const candidate = body.from.trim();
    if (!WORK_KINDS_BY_ID[work.kind].stages.includes(candidate)) {
      throw new LocalizedError(msg("err.work.unknownStage", { stage: candidate }));
    }
    fromStage = candidate;
  }

  const newAttempt = body.newAttempt === true;
  if (newAttempt && (!resumeId || work.kind !== "photo" || !exhaustedPhotoIndices(work.input).length)) {
    throw new LocalizedError(msg("err.photo.noNewAttempt"));
  }
  const workId = work.id;
  let forgetUnknown = false;
  const applyPatch = (current: WorkState) => {
    current.input = { ...current.input, ...patch };
    // Hakkı dolan kareye kullanıcının seçtiği bir çizim daha verilir; sayaç sıfırlanmaz.
    if (newAttempt) current.input = withExtraPhotoDraw(current.input);
    if (forgetUnknown) delete current.input.unknownDraws;
  };
  const changes = () => newAttempt || forgetUnknown || Object.keys(patch).length > 0;

  if (options.startRun === false) {
    if (changes()) work = (await changeWork(deps.store, resolvedProjectId, workId, applyPatch)).after;
    return { work, job: null, status: resumeId ? 200 : 201 };
  }

  // İnceleme bekleyen işte yalnız "Yeniden çiz" (seçili öğeler) iş başlatır.
  const redraws = work.kind === "game-asset" && Array.isArray(retryItems) && retryItems.length > 0 ? (retryItems as number[]) : [];
  if (work.kind === "game-asset" && work.waitingFor === "review" && !work.approved.review && !(resumeId && redraws.length)) {
    return { work, job: null, status: 200 };
  }

  if (deps.isBusy && await deps.isBusy(work.id, work)) {
    throw Object.assign(new LocalizedError(msg("api.busy")), { ysHttpStatus: 409 });
  }
  // Yeniden deneme yolu da: aynı karakter için başka bir iş sürüyorsa bu iş başlamaz.
  if (work.kind === "character" && resumeId && await characterJobRunning(deps, String(work.input.characterId), work.id)) {
    throw Object.assign(new LocalizedError(msg("api.busy")), { ysHttpStatus: 409 });
  }
  const locked = await liveLockForKey(
    deps.store,
    `${resolvedProjectId}/${work.id}`,
    `projects/${resolvedProjectId}/works/${work.id}/lock`,
  ).catch(() => undefined);
  if (locked) {
    throw Object.assign(new LocalizedError(msg("api.busy")), { ysHttpStatus: 409 });
  }

  // "Başka modelle dene": seçim, iş başlamadan hemen önce ve yalnız sürdürürken yazılır (yeni işin seçimi girdisindedir).
  if (resumeId) Object.assign(patch, workModelChoice(work, body, availableProviders));

  // "Devam et": sonucu bilinmeyen çizimi yeniden (ücretli) göndermek kullanıcının kararıdır; hata bunu yazar.
  forgetUnknown = Boolean(resumeId) && work.kind === "character" && Boolean(work.input.unknownDraws);

  // Başlatılamayan istek iz bırakmaz: yazılanlar (bütçe, model, ek çizim, yeniden çizim, belirsiz çizim işareti) geri alınır.
  const reopen = Boolean(resumeId) && redraws.length > 0 && work.waitingFor === "review";
  let written: { before: WorkState; after: WorkState } | undefined;
  if (resumeId && (changes() || reopen)) {
    written = await changeWork(deps.store, resolvedProjectId, workId, applyPatch);
    if (reopen) {
      await reopenGameAssetItems(deps.store, resolvedProjectId, workId, redraws);
      written.after = (await repo.getWork(resolvedProjectId, workId)) ?? written.after;
    }
    work = written.after;
  }

  try {
    const args = [work.kind, "run", resolvedProjectId, work.id];
    if (work.kind === "game-asset" && Array.isArray(retryItems)) {
      for (const index of retryItems) args.push("--retry-item", String(index));
    }
    if (fromStage) args.push("--from", fromStage);
    // Fotoğraf işinde "Devam et" (ve "Yeniden çiz") sonucu bilinmeyen isteği yeniden gönderir.
    if (work.kind === "photo" && resumeId) args.push(...(await retryUnknownArgs(deps.store, work.id)));
    const job = await deps.startJob(work.id, WORK_JOB_LABELS[work.kind], args);
    return { work, job, status: resumeId ? 200 : 201 };
  } catch (error) {
    if (!resumeId) await repo.deleteWork(resolvedProjectId, work.id);
    if (written) await restoreWork(deps.store, written);
    if (error instanceof Error) Object.assign(error, { ysHttpStatus: 409 });
    throw error;
  }
}

/** Stüdyo `/api/projects/[id]/works/[workId]` POST ve MCP `work_approve` için ortak onay / yeniden kurma servisi. */
export async function handleProjectWorkAction(
  deps: {
    store: AssetStore;
    getJob: (id: string) => CliJobView | undefined;
    startJob: (workId: string, label: string, args: string[]) => Promise<unknown>;
  },
  projectId: string,
  workId: string,
  body: { approve?: unknown; action?: unknown; usd?: unknown; indices?: unknown; [field: string]: unknown },
): Promise<{ work: WorkState; job?: unknown }> {
  const repo = new ProjectRepo(deps.store);
  const current = await repo.getWork(projectId, workId);
  if (!current) {
    throw Object.assign(new LocalizedError(msg("api.notFound")), { ysHttpStatus: 404 });
  }

  if (body.action === "approve-cost") {
    if (!isSupportedMediaWorkKind(current.kind)) {
      throw Object.assign(new LocalizedError(msg("err.work.unsupportedActionKind", { kind: current.kind })), { ysHttpStatus: 400 });
    }
    if (deps.getJob(workId)?.status === "running") {
      throw Object.assign(new LocalizedError(msg("api.busy")), { ysHttpStatus: 409 });
    }
    const work = await approveWorkCost(deps.store, projectId, workId, seenCost(body));
    try {
      const job = await deps.startJob(work.id, WORK_JOB_LABELS[current.kind], [work.kind, "run", projectId, work.id]);
      return { work, job };
    } catch (error) {
      // Onay kayıtlı kalır: "Devam et" yeniden sormadan sürdürür.
      if (error instanceof Error) Object.assign(error, { ysHttpStatus: 409 });
      throw error;
    }
  }

  if (current.kind === "character" && isCharacterWorkAction(body.action)) {
    return runCharacterWorkAction(deps, current, body as CharacterWorkAction);
  }

  if (body.action === "approve-items" && current.kind === "game-asset") {
    return approveGameAssetItems(deps, projectId, workId, body.indices, body.seen);
  }

  if (body.action !== undefined && current.kind !== "model3d") {
    throw Object.assign(new LocalizedError(msg("err.work.unsupportedActionKind", { kind: current.kind })), { ysHttpStatus: 400 });
  }

  if (current.kind === "model3d") {
    if (body.action !== "approve" && body.action !== "rebuild") {
      throw Object.assign(new LocalizedError(msg("err.model3d.unknownAction", { action: String(body.action ?? "") })), { ysHttpStatus: 400 });
    }
    if (deps.getJob(workId)?.status === "running") {
      throw Object.assign(new LocalizedError(msg("api.busy")), { ysHttpStatus: 409 });
    }

    if (body.action === "approve") {
      // Denetim ve yazım tek kilit altında, tek yazımda: arada başka biri yazamaz, eski nesne geri yazılmaz.
      const { after } = await changeWork(deps.store, projectId, workId, async (work) => {
        const stored = Model3dBuildOutput.safeParse(work.input.model3dOutput);
        if (typeof body.fileKey === "string" && (!stored.success || stored.data.fileKey !== body.fileKey)) {
          throw Object.assign(new LocalizedError(msg("err.model3d.changed")), { ysHttpStatus: 409 });
        }
        await checkedModel3dOutput(deps.store, work.input.model3dOutput);
        const now = new Date().toISOString();
        work.approved.preview ??= now;
        work.done.review = now;
        work.stats.review = (work.stats.review ?? 0) + 1;
        delete work.waitingFor;
        delete work.lastError;
        delete work.stoppedAt;
        appendWorkActivity(work, { at: now, stage: "review", level: "info", text: msg("log.model3d.approved") });
      });
      return { work: after, job: deps.getJob(workId) ?? null };
    }

    const written = await changeWork(deps.store, projectId, workId, (work) => {
      delete work.done.plan;
      delete work.done.build;
      delete work.done.review;
      delete work.approved.preview;
      delete work.waitingFor;
      delete work.lastError;
      delete work.input.model3dRecipe;
      delete work.input.model3dOutput;
    });
    try {
      const job = await deps.startJob(current.id, "job.model3d", ["model3d", "run", projectId, current.id]);
      return { work: written.after, job };
    } catch (error) {
      // İş başlamadı: önceki onay ve çıktı geri gelir.
      await restoreWork(deps.store, written);
      if (error instanceof Error) Object.assign(error, { ysHttpStatus: 409 });
      throw error;
    }
  }

  if (current.kind !== "game-asset") {
    throw Object.assign(new LocalizedError(msg("api.notFound")), { ysHttpStatus: 404 });
  }
  if (body.approve !== "review") {
    throw Object.assign(new LocalizedError(msg("err.work.unknownStage", { stage: String(body.approve) })), { ysHttpStatus: 400 });
  }
  if (deps.getJob(workId)?.status === "running") {
    throw Object.assign(new LocalizedError(msg("api.busy")), { ysHttpStatus: 409 });
  }

  const release = await acquireLockForKey(deps.store, `${projectId}/${workId}`, `projects/${projectId}/works/${workId}/lock`);
  try {
    const work = await repo.getWork(projectId, workId);
    if (!work || work.kind !== "game-asset") {
      throw Object.assign(new LocalizedError(msg("api.notFound")), { ysHttpStatus: 404 });
    }
    if (work.waitingFor !== "review") {
      throw Object.assign(new LocalizedError(msg("err.gameAsset.notWaiting")), { ysHttpStatus: 409 });
    }
    requireSeenReview(work, body.seen);
    work.approved.review = new Date().toISOString();
    delete work.waitingFor;
    // Toptan onay: bütün öğeler girer.
    for (const item of work.items ?? []) delete item.excluded;
    await repo.saveWork(work);
    return { work };
  } finally {
    await release();
  }
}

/**
 * İş kilidi altında: onaylanan görseller ekranda görülenlerle aynı olmalı, yoksa 409 döner ve hiçbir şey yazılmaz.
 * Liste göndermeyen istemci (CLI, MCP) güncel kaydı onaylar.
 */
function requireSeenReview(work: WorkState, seen: unknown): void {
  if (typeof seen === "string" && seen !== gameReviewSeen(work.items ?? [])) {
    throw Object.assign(new LocalizedError(msg("err.gameAsset.reviewChanged")), { ysHttpStatus: 409 });
  }
}

/** Öğe öğe onay (§6.13): yalnız `indices` tek sayfaya girer; kalanların kaydı ve dosyaları durur. İş ayrıca sürdürülür. */
async function approveGameAssetItems(
  deps: { store: AssetStore; getJob: (id: string) => CliJobView | undefined },
  projectId: string,
  workId: string,
  indices: unknown,
  seen: unknown,
): Promise<{ work: WorkState }> {
  if (!Array.isArray(indices) || indices.some((index) => !Number.isInteger(index))) {
    throw Object.assign(new LocalizedError(msg("err.gameAsset.selection")), { ysHttpStatus: 400 });
  }
  if (!indices.length) throw Object.assign(new LocalizedError(msg("err.gameAsset.noneSelected")), { ysHttpStatus: 400 });
  if (deps.getJob(workId)?.status === "running") throw busyError();
  const repo = new ProjectRepo(deps.store);
  const release = await acquireLockForKey(deps.store, `${projectId}/${workId}`, `projects/${projectId}/works/${workId}/lock`);
  try {
    const work = await repo.getWork(projectId, workId);
    if (!work || work.kind !== "game-asset") throw Object.assign(new LocalizedError(msg("api.notFound")), { ysHttpStatus: 404 });
    const items = work.items ?? [];
    // Yeniden çizim yarıda kaldıysa iş inceleme beklemez; hazır öğeler yine de onaylanır.
    const ready = (item: (typeof items)[number] | undefined) => Boolean(item?.transparencyKey) && (item!.status === "review" || item!.status === "done");
    if (work.approved.review || work.done.export || (work.waitingFor !== "review" && !items.some(ready))) {
      throw Object.assign(new LocalizedError(msg("err.gameAsset.notWaiting")), { ysHttpStatus: 409 });
    }
    requireSeenReview(work, seen);
    const picked = new Set(indices as number[]);
    for (const index of picked) {
      if (!ready(items.find((candidate) => candidate.index === index))) throw Object.assign(new LocalizedError(msg("err.gameAsset.selection")), { ysHttpStatus: 400 });
    }
    for (const item of items) {
      if (picked.has(item.index)) delete item.excluded;
      else item.excluded = true;
    }
    const now = new Date().toISOString();
    work.approved.review = now;
    // Yeni çizim istenmez: sürdürülen iş üretimi ve zemin silmeyi atlar.
    work.done.generate ??= now;
    work.done.transparency ??= now;
    delete work.waitingFor;
    delete work.costRequest;
    delete work.lastError;
    await repo.saveWork(work);
    return { work };
  } finally {
    await release();
  }
}

/**
 * Karakter işi eylemi (§7.4): karakter başına başlatma kilidi, sonra iş kilidi altında uygulanır; çizim gereken eylemde iş
 * süreci başlatılır. Aynı anda gelen ikinci istek 409 alır, çalışan iş değiştirilmez. Kusurlu görünümü kabul etmek
 * (`accept-slot`) yalnız kartı değiştirir (yazım karşılaştırmalıdır): çizim sürerken de yapılır, iş kaydı yazılmaz.
 */
async function runCharacterWorkAction(
  deps: { store: AssetStore; getJob: (id: string) => CliJobView | undefined; startJob: (workId: string, label: string, args: string[]) => Promise<unknown> },
  current: WorkState,
  body: CharacterWorkAction,
): Promise<Omit<CharacterWorkActionResult, "run"> & { job?: unknown }> {
  const characterId = String(current.input.characterId);
  if (body.action === "accept-slot") {
    const { run: _run, ...accepted } = await applyCharacterWorkAction(deps.store, current, body);
    return accepted;
  }
  const releaseStart = await lockOr409(deps.store, `character-${characterId}`, `characters/${characterId}/job-start.lock`);
  try {
    if (deps.getJob(current.id)?.status === "running") throw busyError();
    if (await characterWorkRunning(deps.store, characterId, { exceptWorkId: current.id, isBusy: async (workId) => deps.getJob(workId)?.status === "running" })) throw busyError();
    // Bu işin kilidi tutuluyorsa iş çalışıyordur: eylem 409 alır.
    const releaseWork = await lockOr409(deps.store, `${current.projectId}/${current.id}`, `projects/${current.projectId}/works/${current.id}/lock`);
    let result: Awaited<ReturnType<typeof applyCharacterWorkAction>>;
    try {
      const work = await new ProjectRepo(deps.store).getWork(current.projectId, current.id);
      if (!work) throw Object.assign(new LocalizedError(msg("api.notFound")), { ysHttpStatus: 404 });
      result = await applyCharacterWorkAction(deps.store, work, body);
      await new ProjectRepo(deps.store).saveWork(result.work);
    } finally {
      await releaseWork();
    }
    const { run, ...applied } = result;
    if (!run) return applied;
    try {
      const job = await deps.startJob(result.work.id, WORK_JOB_LABELS.character, ["character", "run", result.work.projectId, result.work.id]);
      return { ...applied, job };
    } catch (error) {
      // Eylem kayıtlı kalır: "Devam et" aynı yerden sürdürür.
      if (error instanceof Error) Object.assign(error, { ysHttpStatus: 409 });
      throw error;
    }
  } finally {
    await releaseStart();
  }
}

const busyError = () => Object.assign(new LocalizedError(msg("api.busy")), { ysHttpStatus: 409 });

/** Kilidi alır; tutuluyorsa 409. Okunamayan kilit dosyası olduğu gibi yükselir. */
async function lockOr409(store: AssetStore, owner: string, key: string): Promise<() => Promise<void>> {
  try {
    return await acquireLockForKey(store, owner, key);
  } catch (error) {
    if (isLocalizedError(error) && (error.text.key === "err.lock.busy" || error.text.key === "err.lock.contended")) throw busyError();
    throw error;
  }
}

/** Bir üretim işinin bekleyen harcama sorusunu onaylar (iş kilidi altında); işi başlatmaz. */
export async function approveWorkCost(store: AssetStore, projectId: string, workId: string, seen?: SeenCost): Promise<WorkState> {
  const repo = new ProjectRepo(store);
  const release = await acquireLockForKey(store, `${projectId}/${workId}`, `projects/${projectId}/works/${workId}/lock`);
  try {
    const work = await repo.getWork(projectId, workId);
    if (!work) throw Object.assign(new LocalizedError(msg("api.notFound")), { ysHttpStatus: 404 });
    const approval = approvalFor(work.waitingFor, work.costRequest, seen, work.input.costApproval as CostApproval | undefined);
    work.input = { ...work.input, costApproval: approval };
    delete work.costRequest;
    delete work.waitingFor;
    appendWorkActivity(work, {
      at: approval.at,
      stage: "generate",
      level: "info",
      text: msg("log.cost.approved", { usd: spendLabel(usd(approval.usd), !approval.usd && Boolean(approval.unpriced)), ceiling: spendLabel(usd(approvalCeilingUsd(approval.usd)), !approval.usd && Boolean(approval.unpriced)) }),
    });
    await repo.saveWork(work);
    return work;
  } finally {
    await release();
  }
}

export interface WorkOutputsResult {
  projectId: string;
  workId: string;
  kind: WorkKindId;
  galleryItems: GalleryItem[];
  model3dOutput: Record<string, unknown> | null;
  photoOutputs: unknown[] | null;
  atlas: {
    atlasId: string | null;
    manifestKey: string | null;
    sheetKey: string | null;
    previewKey: string | null;
  } | null;
  exported?: {
    atlasId: string;
    directory: string;
    files: string[];
  };
}

/**
 * Bir üretim işinin galeri çıktılarını ve tür bazlı çıktı özetlerini döndürür.
 * `exportDir` verilirse yalnızca onaylı `game-asset` atlas dosyalarını `YS_MCP_ALLOWED_DIRS` içine yazar.
 */
export async function getWorkOutputs(
  deps: { store: AssetStore; allowedDirs?: readonly string[] },
  params: { workId: string; projectId?: string; exportDir?: string; overwrite?: boolean },
): Promise<WorkOutputsResult> {
  const work = await findWorkById(deps.store, params.workId, params.projectId);
  const galleryItems = (await listGallery(deps.store, { sourceProjectId: work.projectId, kind: work.kind })).filter(
    (item) => item.source.workId === work.id,
  );

  const atlas =
    work.kind === "game-asset"
      ? {
          atlasId: typeof work.input.atlasId === "string" ? work.input.atlasId : null,
          manifestKey: typeof work.input.atlasManifestKey === "string" ? work.input.atlasManifestKey : null,
          sheetKey: typeof work.input.atlasSheetKey === "string" ? work.input.atlasSheetKey : null,
          previewKey: typeof work.input.atlasPreviewKey === "string" ? work.input.atlasPreviewKey : null,
        }
      : null;

  let exported: WorkOutputsResult["exported"];
  if (params.exportDir !== undefined) {
    if (work.kind !== "game-asset") {
      throw new LocalizedError(msg("err.work.unsupportedActionKind", { kind: work.kind }));
    }
    if (!work.approved.review || !work.done.atlas || !atlas?.atlasId) {
      throw new LocalizedError(msg("err.gameAsset.atlasApproval"));
    }
    const files = [
      ["manifest.json", atlas.manifestKey],
      ["sheet.png", atlas.sheetKey],
      ["preview.png", atlas.previewKey],
    ] as const;
    const loaded: { name: string; bytes: Uint8Array }[] = [];
    for (const [name, key] of files) {
      if (!key) throw new LocalizedError(msg("err.gameAsset.atlasMissing"));
      const bytes = await deps.store.get(key);
      if (!bytes) throw new LocalizedError(msg("err.gameAsset.atlasMissing"));
      loaded.push({ name, bytes });
    }
    const resolvedDir = await resolveAllowedOutputDir(params.exportDir, deps.allowedDirs ?? []);
    if (!params.overwrite) {
      for (const file of loaded) {
        const candidatePath = join(resolvedDir, file.name);
        let exists = false;
        try {
          lstatSync(candidatePath);
          exists = true;
        } catch {
          exists = false;
        }
        if (exists) {
          throw new LocalizedError(msg("mcp.files.exists", { path: candidatePath }));
        }
      }
    }
    const writtenPaths: string[] = [];
    for (const file of loaded) {
      writtenPaths.push(await writeAllowedOutputFile(resolvedDir, file.name, file.bytes, { overwrite: params.overwrite }));
    }
    exported = { atlasId: atlas.atlasId, directory: resolvedDir, files: writtenPaths };
  }

  return {
    projectId: work.projectId,
    workId: work.id,
    kind: work.kind,
    galleryItems,
    model3dOutput:
      work.kind === "model3d" && work.input.model3dOutput && typeof work.input.model3dOutput === "object"
        ? (work.input.model3dOutput as Record<string, unknown>)
        : null,
    photoOutputs:
      work.kind === "photo" && Array.isArray(work.input.photoOutputs) ? work.input.photoOutputs : null,
    atlas,
    ...(exported ? { exported } : {}),
  };
}

export interface StylePackSummaryItem {
  id: string;
  name: string;
  names: { tr: string; en: string };
  group: string;
  /** Gerçekçi görünümde seçilebilir. */
  realistic: boolean;
  artStyle: string;
  lineStyle: string;
  texture: string;
  figure: string | null;
  palette: string[];
  sample: {
    characterKey: string | null;
    backgroundKey: string | null;
    figureKey: string | null;
    source: StyleSample["source"];
    at: string;
  } | null;
}

/** Tüm stil paketlerini kimlik, ad ve varsa örnek görsel anahtarlarıyla listeler (ücretsiz). */
export async function listStylePacksWithSamples(
  store: AssetStore,
  locale: MessageLocale = "en",
): Promise<StylePackSummaryItem[]> {
  const samples = await loadStyleSamples(store);
  return STYLE_PACKS.map((pack) => {
    const sample = samples[pack.id];
    return {
      id: pack.id,
      name: pack.name[locale],
      names: pack.name,
      group: pack.group,
      realistic: pack.realistic === true,
      artStyle: pack.artStyle,
      lineStyle: pack.lineStyle,
      texture: pack.texture,
      figure: pack.figure ?? null,
      palette: [...pack.palette],
      sample: sample
        ? {
            characterKey: sample.character ?? null,
            backgroundKey: sample.background ?? null,
            figureKey: sample.figure ?? null,
            source: sample.source,
            at: sample.at,
          }
        : null,
    };
  });
}

export interface ModelSettingsSummary {
  models: ModelSettings;
  effectiveDefaults: Record<AgentRole, string>;
  roles: AgentRole[];
  availableChoices: string[];
}

/** Ajan başına model seçimlerini, geçerli varsayılanları ve seçilebilir model kataloğunu döndürür. */
export async function getModelSettingsSummary(store: AssetStore): Promise<ModelSettingsSummary> {
  const agentSettings = await loadAgentSettings(store);
  const roles = Object.keys(AGENT_ROLES) as AgentRole[];
  const effectiveDefaults = Object.fromEntries(
    roles.map((role) => [role, modelFor(role, DEFAULT_TIER_MODEL[AGENT_ROLES[role]], agentSettings.models)]),
  ) as Record<AgentRole, string>;
  const availableChoices = [
    ...(await claudeCatalogModels(store)).map((m) => m.id),
    ...agentSettings.acp.flatMap((b) => b.models.map((m) => acpChoice(b.id, m.id))),
    ...agentSettings.openaiProviders
      .filter((p) => openaiUsable(p) && Boolean(p.capabilities.chat))
      .flatMap((p) => p.models.chat!.map((m) => openaiChoice(p.id, m))),
  ];
  return {
    models: agentSettings.roleModels,
    effectiveDefaults,
    roles,
    availableChoices,
  };
}

/** Stüdyo `/api/settings/models` PUT ile aynı doğrulamayla model seçimlerini kaydeder. */
export async function updateModelSettingsForService(
  store: AssetStore,
  raw: unknown,
  options: { merge?: boolean; keepUnavailable?: boolean; revision?: string } = {},
): Promise<{ models: ModelSettings; ignoredKeys: string[] }> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw Object.assign(new LocalizedError(msg("api.badJson")), { ysHttpStatus: 400 });
  }
  const incoming = raw as Record<string, unknown>;
  const settings = await loadAgentSettings(store);
  const accepted = options.keepUnavailable ? cleanModelSettings(incoming) : cleanModelSettings(incoming, settings.acp, settings.openaiProviders);
  const current = options.merge ? await loadSavedModelSettings(store) : {};
  const saved = await saveModelSettings(store, { ...current, ...accepted }, { keepUnavailable: true, ...(options.revision === undefined ? {} : { revision: options.revision }) });
  const ignoredKeys = Object.keys(incoming).filter((k) => accepted[k as keyof ModelSettings] !== incoming[k]);
  return { models: saved, ignoredKeys };
}

export interface SafeOpenAiProviderSummary {
  id: string;
  label: string;
  baseUrl: string;
  enabled: boolean;
  capabilities: OpenAiProviderCapabilities;
  models: OpenAiProviderModels;
  billing: OpenAiProviderBilling;
  qualityPrior: number;
  hasKey: boolean;
  /** Yalnız fiyatsız "ücretli" kayıtta: kapalıdır ve ne yapılacağını söyler. */
  needsPrice?: true;
  warning?: string;
}

export interface SafeAcpBackendSummary {
  id: string;
  label: string;
  models: { id: string; name: string; unverified?: boolean }[];
  efforts: string[];
  custom: { id: string; name: string; unverified?: boolean }[];
  images: boolean;
  allowed: boolean;
}

export interface ProvidersSettingsSummary {
  openaiProviders: SafeOpenAiProviderSummary[];
  acpBackends: SafeAcpBackendSummary[];
  mediaProviders: {
    id: string;
    local: boolean;
    billing: Billing;
    priceKnown: boolean;
    capabilities: readonly string[];
    verified: boolean;
  }[];
  readOnly: {
    secretsEditable: false;
    acpWritable: false;
  };
}

/**
 * OpenAI uyumlu sağlayıcıları, ACP arka uçlarını ve medya sağlayıcılarını gizli anahtar değeri olmadan döndürür.
 * Yalnızca `hasKey: boolean` bilgisi paylaşılır; MCP üzerinden anahtar veya ACP ayarı değiştirilemez.
 */
export async function getProvidersSettingsSummary(deps: {
  store: AssetStore;
  rootDir: string;
  baseEnv?: Readonly<Record<string, string | undefined>>;
  dotenv?: Readonly<Record<string, string>>;
  dotenvLoadedKeys?: ReadonlySet<string>;
  providers: readonly ProviderAdapter[];
}): Promise<ProvidersSettingsSummary> {
  const effective = await resolveEffectiveEnv({
    store: deps.store,
    rootDir: deps.rootDir,
    baseEnv: deps.baseEnv,
    dotenv: deps.dotenv,
    dotenvLoadedKeys: deps.dotenvLoadedKeys,
  });
  const [{ backends }, allowedCmds] = await Promise.all([loadAcpSettings(deps.store), Promise.resolve(allowedAcpCommands())]);

  return {
    openaiProviders: effective.openaiProviders.map((p) => ({
      id: p.id,
      label: p.label,
      baseUrl: p.baseUrl,
      enabled: openaiUsable(p),
      ...(openaiNeedsPrice(p) ? { needsPrice: true as const, warning: formatText("en", msg("api.config.openaiNeedsPrice", { id: p.id })) } : {}),
      capabilities: p.capabilities,
      models: p.models,
      billing: p.billing,
      qualityPrior: p.qualityPrior,
      hasKey: Boolean(effective.env[openaiSecretKey(p.id)]?.trim()),
    })),
    acpBackends: backends.map((b) => ({
      id: b.id,
      label: b.label,
      models: b.models.map((m) => ({ ...m })),
      efforts: [...b.efforts],
      custom: b.custom.map((c) => ({ ...c })),
      images: b.images,
      allowed: acpAllowed(b, allowedCmds),
    })),
    mediaProviders: deps.providers.map((p) => ({
      id: p.id,
      local: p.local,
      billing: billingOfAdapter(p),
      // false: servis fiyat bildirmiyor; tutar ve harcama tavanı bu servise uygulanamaz.
      priceKnown: priceKnown(p.price),
      capabilities: p.capabilities,
      verified: p.verified ?? false,
    })),
    readOnly: {
      secretsEditable: false,
      acpWritable: false,
    },
  };
}
