import "server-only";
import { cardSlotsOf, exhaustedPhotoIndices, WORK_KINDS_BY_ID, type GalleryItem, type WorkKindId } from "@ys/core";
import { CharacterRepository, INBOX_PROJECT_ID, listGallery, STAGES } from "@ys/pipeline/light";
import type { Locale } from "./i18n";
import { workDetailHref } from "./routes";
import { scanJobsCached, type HubSource, type ScanItem } from "./jobs-hub";
import { getJob, repo, store } from "./server";
import { FEED_LIMIT, type FeedData, type FeedFilter, type FeedItem, type FeedOutput } from "./studio-feed-types";

/** Karakter kartının on iki görünümü, kartta görünen sırayla. */
const CARD_ORDER = ["front", "right", "left", "back", "expression-1", "expression-2", "expression-3", "expression-4", "pose-1", "pose-2", "pose-3", "pose-4"];
/** Senaryo kartında gösterilen cümle sayısı (02'deki kartın üç satırı). */
const PREVIEW_LINES = 3;
/** Kartta tutulan çıktı sayısı (ilk resim ve menüdeki indirme için yeter). */
const OUTPUTS = 4;

interface FeedQuery {
  /** Proje kimliği; `projesiz` hiçbir projede olmayan işler. Verilmezse bütün işler. */
  project?: string;
  filter?: FeedFilter;
  /** İçerik türü (video, fotoğraf…); verilmezse hepsi. */
  type?: WorkKindId;
  limit?: number;
}

const inScope = (item: ScanItem, project: string | undefined) =>
  !project || (project === INBOX_PROJECT_ID ? !item.projectIds?.length : Boolean(item.projectIds?.includes(project)));

/**
 * Stüdyo akışı (02): kartlar en yeni önce, en çok `FEED_LIMIT` tane. İşler taramasını paylaşır (aynı 2 saniyelik bellek);
 * yalnız gösterilecek kartlar için galeri, karakter kartı ve senaryo okunur.
 */
export async function loadStudioFeed(locale: Locale, { project, filter = "all", type, limit = FEED_LIMIT }: FeedQuery = {}): Promise<FeedData> {
  const scan = await scanJobsCached(locale);
  const scoped = scan.items.filter((item) => inScope(item, project));
  const matching = scoped
    // Tür ve durum, kart sınırından önce süzülür: yoksa bir türün eski işleri hiç görünmezdi.
    .filter((item) => (filter === "all" || item.cardState === filter) && (!type || item.kind === type))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const shown = matching.slice(0, limit);
  const gallery = shown.some((item) => item.projectId) ? await listGallery(store()).catch(() => [] as GalleryItem[]) : [];
  const byWork = Map.groupBy(gallery, (entry) => entry.source.workId);
  const keyOf = new Map(gallery.map((entry) => [entry.id, entry.key]));
  const items = await Promise.all(shown.map((item) => feedItem(item, scan.sources.get(`${item.projectId ?? ""}/${item.id}`) ?? {}, byWork, keyOf)));
  return { items, truncated: matching.length > limit, empty: scoped.length === 0, running: scoped.some((item) => item.cardState === "running") };
}

async function feedItem(item: ScanItem, { work, episode }: HubSource, byWork: Map<string, GalleryItem[]>, keyOf: Map<string, string>): Promise<FeedItem> {
  const card = item.cardState;
  const outputs: FeedOutput[] = work && item.kind !== "video"
    ? (byWork.get(work.id) ?? []).filter((entry) => entry.source.projectId === work.projectId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .slice(0, OUTPUTS)
      .map((entry) => ({ id: entry.id, key: entry.key, media: entry.media, ...(entry.title ? { title: entry.title } : {}) }))
    : [];
  const base: FeedItem = {
    id: item.id,
    kind: item.kind,
    card,
    title: outputs[0]?.title && card === "done" ? outputs[0].title : item.title,
    ...(item.projectId ? { projectId: item.projectId } : {}),
    projectIds: item.projectIds ?? [],
    ...(item.episodeId ? { episodeId: item.episodeId } : {}),
    createdAt: item.createdAt,
    at: item.at,
    ...(item.stage ? { stage: item.stage } : {}),
    ...(item.gate ? { gate: item.gate } : {}),
    ...(item.error ? { error: item.error } : {}),
    ...(item.failureAction ? { failureAction: item.failureAction } : {}),
    ...(item.failureButton ? { failureButton: item.failureButton } : {}),
    outputs,
    href: item.href,
    ...(item.picture ? { picture: item.picture } : {}),
  };
  // Çizim hakkı dolan fotoğraf işinde "Tekrar dene" aynı hatayı verirdi: ücretli yeni çizim iş sayfasında seçilir.
  if (work?.kind === "photo" && exhaustedPhotoIndices(work.input).length) base.choiceHref = workDetailHref(work.projectId, work.id);
  if (work?.kind === "game-asset") {
    const items = work.items ?? [];
    // Üretim ilk hatada durur: hiç gönderilmemiş öğeler de listeye girer, yoksa iş yeniden "tamamlanmadı" der.
    if (items.some((entry) => entry.status === "failed")) base.retryItems = items.filter((entry) => entry.status === "failed" || entry.status === "pending").map((entry) => entry.index);
    // Süreç çağrı sırasında öldüyse öğe "submitted" kalır: onun da sonucu belirsizdir.
    if (items.some((entry) => entry.status === "unknown" || entry.status === "submitted")) base.unknownResult = true;
  }
  if (card === "running") {
    const stages = episode ? STAGES : WORK_KINDS_BY_ID[item.kind].stages;
    const done = episode?.done ?? work?.done ?? {};
    const job = getJob(item.episodeId ?? item.id);
    base.progress = { done: stages.filter((stage) => done[stage as keyof typeof done]).length, total: stages.length };
    base.startedAt = job?.startedAt ?? episode?.progressStartedAt ?? work?.heartbeatAt ?? base.createdAt;
  }
  if (work?.costRequest && work.waitingFor === "cost") base.costRequest = work.costRequest;
  if (episode?.thumbnail) base.thumbnail = episode.thumbnail;
  const preview = card === "waiting" && item.gate === "script" && item.episodeId ? await scriptPreview(item.episodeId) : undefined;
  if (preview) base.preview = preview;
  const slots = item.kind === "character" && work && typeof work.input.characterId === "string" ? await characterSlots(work.input.characterId, keyOf) : undefined;
  if (slots) base.slots = slots;
  const candidates = card === "waiting" && item.gate === "main" && work && Array.isArray(work.input.mainCandidates) ? work.input.mainCandidates : [];
  const mains = candidates.flatMap((id) => {
    const key = typeof id === "string" ? keyOf.get(id) : undefined;
    return key ? [{ id: id as string, key }] : [];
  });
  if (mains.length) base.mains = mains;
  return base;
}

/** Senaryonun ilk cümleleri; okunamayan bölümde kart önizlemesiz kalır. */
async function scriptPreview(id: string): Promise<string[] | undefined> {
  const state = await repo().load(id).catch(() => null);
  const lines = state?.script?.scenes.flatMap((scene) => scene.narration.split(/(?<=[.!?…])\s+/)).map((line) => line.trim()).filter(Boolean);
  return lines?.length ? lines.slice(0, PREVIEW_LINES) : undefined;
}

/** Karakter kartının on iki kutusu: çizilmiş görünümün dosyası, boş kutuda null. */
async function characterSlots(characterId: string, keyOf: Map<string, string>): Promise<(string | null)[] | undefined> {
  const card = await new CharacterRepository(store()).getIdentityCard(characterId).catch(() => null);
  if (!card) return undefined;
  const slots = new Map(cardSlotsOf(card).map((slot) => [slot.slotId, slot.itemId]));
  return CARD_ORDER.map((slotId) => {
    const id = slots.get(slotId);
    return (id && keyOf.get(id)) ?? null;
  });
}
