import "server-only";
import { GalleryItem, GALLERY_ITEM_ID, gameReviewSeen, isUploadItem } from "@ys/core";
import { stylePackOf } from "@ys/core/styles";
import { CharacterRepository, itemHomes, listGallery, liveLockForKey, ProjectRepo, projectsOf, type WorkState } from "@ys/pipeline/light";
import { getJson } from "@ys/storage";
import type { GameReview, GameTile, ResultCost, ResultData, ResultKind, ResultThumb } from "../app/library/[itemId]/result-types";
import { isMissingEpisode } from "./api";
import { videoHref } from "./routes";
import { getJob, repo, store } from "./server";
import { workErrorSummaryText } from "./work-failure";
import type { Locale } from "./i18n";

/** Servis kimliğinin ekrandaki adı ("omniroute:seedream-5.5" → OmniRoute). OpenAI uyumlu örneklerde örneğin adı. */
const SERVICE_NAMES: Record<string, string> = { omniroute: "OmniRoute", "omniroute-i2i": "OmniRoute", fal: "fal", elevenlabs: "ElevenLabs", voyslity: "VoysLity", gemini: "Gemini", "cli-image": "Codex", comfy: "ComfyUI" };

export function serviceOf(providerId: string): string {
  const [head = providerId, second] = providerId.split(":");
  return head === "openai" && second ? second : SERVICE_NAMES[head] ?? head;
}

/** Maliyet satırı: fiyatı bildirmeyen servise sayı yazılmaz (§10.6); sıfır tutar yerelse ya da abonelikse öyle söylenir. */
export function costOf(item: Pick<GalleryItem, "providerId" | "costMicros" | "priceKnown">): ResultCost | undefined {
  if (!item.providerId) return undefined;
  if (item.priceKnown === false) return { kind: "unknown", service: serviceOf(item.providerId) };
  if (item.costMicros === undefined) return undefined;
  const head = item.providerId.split(":")[0];
  const paidBy = head === "local" ? "local" as const : head === "cli-image" ? "subscription" as const : undefined;
  return { kind: "known", micros: item.costMicros, ...(item.costMicros === 0 && paidBy ? { paidBy } : {}) };
}

const text = (value: unknown): string | undefined => (typeof value === "string" && value.trim() ? value.trim() : undefined);

/** İşin yazdığı tarif; toplu fotoğrafta bu sonucun kendi satırı. */
export function workPrompt(work: Pick<WorkState, "kind" | "input">, item: Pick<GalleryItem, "tags">): string | undefined {
  const input = work.input;
  if (work.kind === "photo" && input.mode === "batch" && Array.isArray(input.batchPrompts)) {
    const index = Number(item.tags.find((tag) => tag.startsWith("photo-index:"))?.slice("photo-index:".length));
    return text(input.batchPrompts[index]);
  }
  if (work.kind === "game-asset") return text(input.description) ?? (Array.isArray(input.names) ? text(input.names.join(", ")) : undefined);
  return text(input.prompt) ?? text(input.description) ?? text((input.model3dRecipe as { summary?: unknown } | undefined)?.summary);
}

const kindOf = (item: GalleryItem): ResultKind =>
  item.media === "model3d" ? "model3d"
    : item.source.kind === "game-asset" ? "game-asset"
      : item.media === "image" && item.source.kind === "character" ? "character"
        : item.media === "image" ? "photo" : "other";

const thumbOf = (item: GalleryItem, untitled: string): ResultThumb => ({ id: item.id, key: item.key, title: item.title ?? untitled, media: item.media });

/** Oyun varlığının öğeleri: her sıradan bir kutu, işlenmiş (saydam) resim varsa o; tabaka ve önizleme kutu değildir. */
export function gameTiles(items: readonly GalleryItem[], untitled: string): GameTile[] {
  const byIndex = new Map<string, GalleryItem>();
  for (const item of items) {
    if (item.source.stage === "atlas") continue;
    const index = item.tags.find((tag) => tag.startsWith("index:")) ?? item.id;
    const known = byIndex.get(index);
    // Yeniden çizilen öğede son işlenmiş resim görünür (liste eskiden yeniye).
    if (!known || item.source.stage === "transparency" || known.source.stage !== "transparency") byIndex.set(index, item);
  }
  return [...byIndex.entries()]
    .sort(([a], [b]) => (Number(a.slice(6)) || 0) - (Number(b.slice(6)) || 0))
    .map(([, item]) => ({ ...thumbOf(item, untitled), review: item.tags.includes("qc:review") }));
}

async function readItem(itemId: string): Promise<GalleryItem | null> {
  if (!GALLERY_ITEM_ID.test(itemId)) return null;
  const parsed = GalleryItem.safeParse(await getJson<unknown>(store(), `gallery/items/${itemId}.json`).catch(() => null));
  return parsed.success && parsed.data.id === itemId ? parsed.data : null;
}

/** Kütüphaneden açılan video çıktısı videonun kendi sayfasına gider (§6.17); videosu silinmişse sayfa burada kalır. */
async function videoTarget(item: GalleryItem, work: WorkState | null): Promise<string | undefined> {
  if (item.source.kind !== "video" || typeof work?.input.episodeId !== "string") return undefined;
  const episode = await repo().load(work.input.episodeId).catch((error: unknown) => {
    if (!isMissingEpisode(error)) throw error;
    return null;
  });
  return episode ? videoHref(episode.id) : undefined;
}

/**
 * Oyun varlığının incelemesi: onay bekliyorsa ya da bir öğesi yeniden çiziliyorsa öğeler iş kaydından okunur. Onaylanıp
 * biten işte yoktur (ızgara galeriden çizilir).
 */
export function gameReview(work: WorkState): GameReview | undefined {
  if (work.approved.review || work.done.export || !work.items?.length) return undefined;
  const names = Array.isArray(work.input.names) ? work.input.names.filter((name): name is string => typeof name === "string") : [];
  return {
    items: work.items.map((item) => ({
      index: item.index,
      name: names[item.index % Math.max(1, names.length)] ?? String(item.index + 1),
      issues: item.transparencyIssues ?? [],
      unfinished: !item.transparencyKey || (item.status !== "review" && item.status !== "done"),
      ...(item.transparencyKey ? { key: item.transparencyKey } : {}),
      ...(item.outputKey ? { original: item.outputKey } : {}),
    })),
    seen: gameReviewSeen(work.items),
    waiting: work.waitingFor === "review",
    // Yeniden çizim yarıda kaldıysa hazır öğeler yine de onaylanabilir.
    approvable: work.waitingFor === "review" || work.items.some((item) => Boolean(item.transparencyKey) && (item.status === "review" || item.status === "done")),
    ...(work.lastError ? { error: { message: work.lastError.message, ...(work.lastError.text ? { text: work.lastError.text } : {}) } } : {}),
    ...(work.waitingFor === "cost" && work.costRequest ? { cost: work.costRequest } : {}),
  };
}

/** İş şu an çalışıyor mu: süreç ya da iş kilidi. */
async function workRunning(work: WorkState): Promise<boolean> {
  const locked = Boolean(await liveLockForKey(store(), `${work.projectId}/${work.id}`, `projects/${work.projectId}/works/${work.id}/lock`).catch(() => Boolean(work.activeStage)));
  return locked || getJob(work.id)?.status === "running";
}

/**
 * Sonuç ekranının verisi (03, §6.17). Kayıt yoksa `null`; video çıktısında `redirect`. İş, proje ya da karakter
 * okunamazsa sayfa yine açılır: o satırlar gizlenir (kaynağı silinmiş çıktı hata vermez).
 */
export async function loadResult(itemId: string, untitled: string, locale: Locale = "tr"): Promise<{ redirect: string } | { data: ResultData } | null> {
  const item = await readItem(itemId);
  if (!item) return null;
  const storage = store();
  const projectRepo = new ProjectRepo(storage);
  const upload = isUploadItem(item);
  const work = upload ? null : await projectRepo.getWork(item.source.projectId, item.source.workId).catch(() => null);
  const target = await videoTarget(item, work);
  if (target) return { redirect: target };

  const kind = kindOf(item);
  const [homes, projectIds, siblings, records] = await Promise.all([
    itemHomes(storage, [item]).catch(() => new Map<string, string>()),
    projectsOf(storage, { type: "item", id: item.id }).catch(() => [] as string[]),
    upload ? Promise.resolve([item]) : listGallery(storage, { sourceProjectId: item.source.projectId, workId: item.source.workId, sort: "old" }).catch(() => [item]),
    projectRepo.list().catch(() => []),
  ]);
  const names = new Map(records.map((project) => [project.id, project.name]));
  // Çıktının üretildiği proje önde, kalanlar bağlandıkları sırayla.
  const projects = [...projectIds].sort((a, b) => Number(b === item.source.projectId) - Number(a === item.source.projectId)).flatMap((id) => (names.has(id) ? [{ id, name: names.get(id)! }] : []));

  const characterRepo = new CharacterRepository(storage);
  const characters = (await Promise.all(item.characterIds.map(async (id) => {
    const character = await characterRepo.get(id).catch(() => null);
    return character ? [{ id: character.id, name: character.name }] : [];
  }))).flat();

  // Küçük resimler: aynı işin resimleri; tek sonuçta son resimler (oyun varlığı ve 3D'de ızgara ya da gösterici yeter).
  // Dizin kaydı henüz yazmamış olabilir: açılan kayıt listede yoksa sona eklenir.
  const pool = siblings.some((entry) => entry.id === item.id) ? siblings : [...siblings, item];
  const same = pool.filter((entry) => entry.media === item.media && entry.source.stage !== "atlas");
  let thumbs: ResultThumb[] = [];
  let recent = false;
  if (kind === "photo" || kind === "character") {
    if (same.length > 1) thumbs = same.map((entry) => thumbOf(entry, untitled));
    else {
      const latest = await listGallery(storage, { sort: "new", limit: 24 }).catch(() => [] as GalleryItem[]);
      const others = latest.filter((entry) => entry.media === "image" && entry.id !== item.id && entry.source.kind !== "game-asset").slice(0, 3);
      if (others.length) { thumbs = [item, ...others].map((entry) => thumbOf(entry, untitled)); recent = true; }
    }
  }
  // Sıra küçük resimlerin içindedir (tasarımda "1 / 4").
  const position = thumbs.length > 1 ? { n: thumbs.findIndex((entry) => entry.id === item.id) + 1, total: thumbs.length } : undefined;

  const original = work ? workPrompt(work, item) : undefined;
  const promptText = original ?? text(item.prompt);
  const improved = original && text(item.prompt) && text(item.prompt) !== original ? text(item.prompt) : undefined;
  const cost = costOf(item);
  const pack = stylePackOf(item.stylePack);

  let model3d: ResultData["model3d"];
  if (kind === "model3d" && work) {
    const running = await workRunning(work);
    // Eski bir kurulumun GLB'si açıldıysa onay sorulmaz: onay işin güncel modelinedir.
    const current = (work.input.model3dOutput as { galleryItemId?: unknown } | undefined)?.galleryItemId;
    model3d = { waiting: work.waitingFor === "preview" && !work.done.review && (current === undefined || current === item.id), running };
  }
  let game: ResultData["game"];
  if (kind === "game-asset") {
    const review = work ? gameReview(work) : undefined;
    // Ayrı PNG'ler (ZIP): öğe öğe onayda dışarıda bırakılanlar girmez.
    const left = new Set((work?.items ?? []).filter((entry) => entry.excluded).map((entry) => `index:${entry.index}`));
    const zip = gameTiles(pool.filter((entry) => !entry.tags.some((tag) => left.has(tag))), untitled).map((tile) => tile.id);
    game = { tiles: gameTiles(pool, untitled), zip, sheet: pool.some((entry) => entry.tags.includes("atlas:sheet")), preview: Boolean(work?.input.atlasPreviewKey), running: work ? await workRunning(work) : false, ...(work?.lastError ? { failure: workErrorSummaryText(work.lastError, locale) } : {}), ...(review ? { review } : {}) };
  }

  const data: ResultData = {
    id: item.id,
    kind,
    media: item.media,
    key: item.key,
    mimeType: item.mimeType,
    ...(item.width ? { width: item.width } : {}),
    ...(item.height ? { height: item.height } : {}),
    ...(item.title ? { title: item.title } : {}),
    createdAt: item.createdAt,
    sourceKind: item.source.kind,
    upload,
    home: homes.get(item.id) ?? item.source.projectId,
    projects,
    ...(item.stylePack ? { style: item.stylePack, ...(pack ? { styleName: pack.name } : {}) } : {}),
    ...(item.providerId ? { model: { label: item.providerId.split(":").at(-1)!, id: item.providerId } } : {}),
    ...(cost ? { cost } : {}),
    characters,
    ...(item.parentId ? { parentId: item.parentId } : {}),
    ...(item.video ? { video: item.video } : {}),
    thumbs,
    recent,
    ...(position ? { position } : {}),
    ...(work ? { work: { projectId: work.projectId, id: work.id } } : {}),
    ...(promptText ? { prompt: { text: promptText, ...(improved ? { improved } : {}) } } : {}),
    ...(model3d ? { model3d } : {}),
    ...(game ? { game } : {}),
  };
  return { data };
}
