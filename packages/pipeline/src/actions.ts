import type { FontChoice, ResolvedTypography } from "@ys/core/typography";
import { createHash } from "node:crypto";
import { DIALOGUE_LIMITS, LocalizedError, lookForMotion, msg, narrationOf, reverseAssetId, sideAssetId, VectorAssetMeta, VIDEO_PROJECT_LANGS } from "@ys/core";
import type { ArchiveImage } from "@ys/core";
import { deletePrefix, getJson, putJson, type AssetStore } from "@ys/storage";
import { libraryIdOf, noteCharacterUse } from "./library.ts";
import { readElements } from "./dialogue.ts";
import { readMotionBrief, readShotNote } from "./shot-motion.ts";
import { cleanSeries } from "./series.ts";
import { approvalFor, type SeenCost } from "./cost-approval.ts";
import { acquireLock } from "./lock.ts";
import { saveEpisodeState } from "./draft.ts";
import { readEpisodeSummary, type SummaryList } from "./summaries.ts";
import { recordIntentSource } from "./narration-intent.ts";
import { GATES, motionModeOf, shotInsert, STAGES, type EpisodeInput, type EpisodeState, type Gate, type MotionMode, type ShotImage, type AssetRef, CLAIM_FIX, VIDEO_FIX } from "./state.ts";
import { normalizePlan, planScript, readPlanEdit } from "./footage.ts";

/*
 * İnsan kararları: onay, seçim, düzenleme. Ağır bağımlılık (Remotion, Agent SDK) içermez;
 * Stüdyo bunları doğrudan çağırır, üretim işleri ise ayrı süreçte (CLI/Trigger.dev) çalışır.
 */

export const stateKey = (id: string) => `episodes/${id}/state.json`;

const slug = (s: string) =>
  s
    .toLocaleLowerCase("tr")
    .replaceAll("ı", "i")
    .normalize("NFKD")
    // ç → c + birleşik çengel; işaret silinmezse "bekc-isi" gibi kimlikler çıkıyordu.
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 32) || "bolum";

export function newEpisodeState(input: EpisodeInput): EpisodeState {
  const rand = Math.random().toString(16).slice(2, 8);
  const id = `${new Date().toISOString().slice(0, 10)}-${slug(input.topic)}-${rand}`;
  return { id, createdAt: new Date().toISOString(), input, done: {}, agentCostUsd: 0 };
}

export class EpisodeRepo {
  constructor(private readonly store: AssetStore) {}

  async load(id: string): Promise<EpisodeState> {
    const state = await getJson<EpisodeState>(this.store, stateKey(id));
    if (!state) throw new LocalizedError(msg("err.episode.notFound", { id }));
    return state;
  }

  async save(state: EpisodeState): Promise<void> {
    await saveEpisodeState(this.store, state);
  }

  async summary(id: string) { return (await readEpisodeSummary(this.store, id)).summary; }

  async summaries(rebuild = false): Promise<SummaryList> {
    const keys = (await this.store.list("episodes/")).filter((k) => /^episodes\/[^/]+\/state\.json$/.test(k));
    const result: SummaryList = { episodes: [], notices: [] };
    for (let i = 0; i < keys.length; i += 4) {
      const rows = await Promise.all(keys.slice(i, i + 4).map(async (key) => {
        const id = key.split("/")[1]!;
        let release: (() => Promise<void>) | undefined;
        try {
          if (rebuild) release = await acquireLock(this.store, id);
          const row = await readEpisodeSummary(this.store, id, rebuild);
          return { id, ...row };
        } catch { return { id, summary: undefined, pending: false }; } finally { await release?.(); }
      }));
      for (const row of rows) {
        if (row.summary) result.episodes.push(row.summary);
        if (!row.summary || row.pending) result.notices.push({ id: row.id, reason: row.summary ? "pending" : "unreadable" });
      }
    }
    result.episodes.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
    return result;
  }

  async list(options: { includeTimeline?: boolean } = {}): Promise<EpisodeState[]> {
    const keys = (await this.store.list("episodes/")).filter((k) => k.endsWith("/state.json"));
    const states: (EpisodeState | null)[] = [];
    // Büyük SVG'li durumları aynı anda belleğe doldurma; Studio listeleri timeline'ı tutmaz.
    for (let i = 0; i < keys.length; i += 4) {
      const batch = await Promise.all(keys.slice(i, i + 4).map(async (k) => {
        // Okunamayan (bozuk) tek durum dosyası tüm listeyi düşürmesin.
        const state = await getJson<EpisodeState>(this.store, k).catch(() => null);
        if (!state || options.includeTimeline !== false) return state;
        const { timeline: _timeline, ...summary } = state;
        return summary;
      }));
      states.push(...batch);
    }
    return states
      .filter((s): s is EpisodeState => s !== null)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async update(id: string, fn: (state: EpisodeState) => void): Promise<EpisodeState> {
    const release = await acquireLock(this.store, id);
    try {
      const state = await this.load(id);
      fn(state);
      await this.save(state);
      return state;
    } finally { await release(); }
  }
}

/** Bölümün depodaki kendi dosyaları: inceleme kareleri, efekt ve müzik izleri; durum ve çalışma kilidi en sonda. */
const pendingUploads = (state: EpisodeState | null): string[] =>
  [...(state?.input?.footage?.pending ?? []), ...(state?.input?.motion?.pending ?? [])].map((p) => p.key);

/**
 * Geçici yüklemeleri siler; başka bir bölümün hâlâ beklediği kalır, onu son alan (ya da son silinen) bölüm siler.
 * Çağıran kendi kaydından anahtarı düşürdükten sonra çağırır: aynı anda alan iki bölümden en az biri ötekini
 * beklemiyor görür. Bir bölümün durumu okunamıyorsa hiçbiri silinmez.
 */
export async function releaseUploads(store: AssetStore, keys: string[]): Promise<void> {
  if (!keys.length) return;
  const waiting = new Set<string>();
  for (const file of await store.list("episodes/")) {
    if (!file.endsWith("/state.json")) continue;
    const state = await getJson<EpisodeState>(store, file).catch(() => "unreadable" as const);
    if (state === "unreadable") return;
    for (const key of pendingUploads(state)) waiting.add(key);
  }
  for (const key of keys) if (!waiting.has(key)) await store.delete(key);
}

export const episodePrefixes = (id: string): string[] => [`assets/stills/${id}/`, `assets/sfx/${id}/`, `assets/music/${id}/`, `assets/voice/${id}/`, `assets/footage/${id}/`, `assets/youtube/${id}/`, `assets/motion/${id}/`, `unknown/${id}/`, `episodes/${id}/`];

/**
 * Bölümü depodan siler (yarım kalmış ya da bitmiş); silinen dosya sayısını döner. Durum dosyası en son gider: yarıda
 * kalan silme bölümü listede bırakır, yeniden denenebilir. Ortak kütüphane (onaylı karakterler, nesneler, haritalar) ve
 * içerik adresli üretim önbelleği başka bölümlerin de olduğu için kalır; harcama defteri geçmiş kaydı olarak kalır.
 * Render klasörü (yerel disk) çağıranın işidir.
 */
export async function deleteEpisode(store: AssetStore, id: string, release?: () => Promise<void>): Promise<number> {
  // Henüz alınmamış yüklemeler durum silinmeden okunur; okunamayan durum silmeyi engellemez.
  const waiting = await getJson<EpisodeState>(store, stateKey(id)).then((s) => pendingUploads(s), () => []);
  let n = 0;
  const own = `episodes/${id}/`;
  for (const prefix of episodePrefixes(id)) {
    // Çalışma kilidi tutuluyorsa bölüm klasörü sırayla silinir (aşağıda): önce dosyalar, sonra durum, kilit en son.
    if (release && prefix === own) continue;
    n += await deletePrefix(store, prefix);
  }
  if (release) {
    const lockFile = `${own}run.lock.json`;
    for (const key of await store.list(own)) {
      if (key === stateKey(id) || key === lockFile) continue;
      await store.delete(key);
      n += 1;
    }
    await store.delete(stateKey(id));
    n += 1;
    await release().catch(() => undefined);
    await store.delete(lockFile);
  }
  await releaseUploads(store, waiting);
  return n;
}

/**
 * `stage` yeniden üretilecek: o içeriği onaylayan kapıların onayı (ve bekleyen sorusu) düşer; yapımcı yenisini görmeden
 * geçilmez. Kapıdan sonraki aşamalar (ör. yalnız render) onayı korur. Harcama onayı bir tavandır, ona dokunulmaz.
 */
export function dropApprovalsFrom(state: EpisodeState, stage: (typeof STAGES)[number]): void {
  for (const gate of Object.keys(GATES) as Gate[]) {
    if (STAGES.indexOf(stage) >= STAGES.indexOf(GATES[gate])) continue;
    delete state.approvals?.[gate];
    if (state.waitingFor === gate) delete state.waitingFor;
  }
}

/** Bu aşamadan sonraki tüm aşamaların "bitti" işaretini ve değişecek içeriğin onaylarını kaldırır (yeniden üretilecek). */
export function invalidateFrom(state: EpisodeState, stage: (typeof STAGES)[number]): void {
  for (const s of STAGES.slice(STAGES.indexOf(stage))) delete state.done[s];
  dropApprovalsFrom(state, stage);
}

/** Select or remove an archive insert without destroying the generated frame, vector plan or clip. */
export function setArchiveShot(state: EpisodeState, shotId: string, image?: ArchiveImage): void {
  if (!state.shots?.some((s) => s.id === shotId)) throw new LocalizedError(msg("err.action.noShots"));
  if (image) (state.archives ??= {})[shotId] = image;
  else delete state.archives?.[shotId];
  forgetAccepted(state, [shotId]);
  delete state.timeline;
  delete state.lastError;
  reviewAgain(state);
  invalidateFrom(state, "timeline");
}

/**
 * Çekimin yerine galeri resmi koyar ya da kaldırır (plan §6.4). Çizilmiş kare, klip ve sahne tarifi silinmez; resim
 * kalkınca geri gelir. Baştan resimle planlanmış çekimin karesi hiç çizilmediyse kare aşaması yeniden açılır.
 */
export function setShotImage(state: EpisodeState, shotId: string, image?: ShotImage): void {
  if (!state.shots?.some((s) => s.id === shotId) || !plansShots(state.input)) throw new LocalizedError(msg("err.action.noShots"));
  if (image) {
    (state.shotImages ??= {})[shotId] = image;
    delete state.archives?.[shotId];
  } else delete state.shotImages?.[shotId];
  forgetAccepted(state, [shotId]);
  delete state.timeline;
  delete state.lastError;
  reviewAgain(state);
  const undrawn = motionModeOf(state.input) !== "vector" && !shotInsert(state, shotId) && !state.keyframes?.[shotId];
  invalidateFrom(state, undrawn ? "keyframes" : "timeline");
}

/** Bekleyen harcama sorusunu onaylar; işi sürdürecek komutu döndürür. */
export function approveCost(state: EpisodeState, seen?: SeenCost): string[] {
  // Hareketli çekim listesi bir kez onaylandıysa sonraki tutar soruları (ör. yeniden çizilen kare) onu düşürmez.
  const { clips, clipShots, clipUnpriced } = state.costApproval ?? {};
  // "Hareketi dene" sorusunun onayı yalnız o denemeye aittir; bölümün onayı ona karışmaz.
  const approval = approvalFor(state.waitingFor, state.costRequest, seen, state.costRequest?.trial ? undefined : state.costApproval);
  if (state.costRequest!.trial) state.trialApproval = approval;
  else {
    // Kapsam: bu soruda görülen çekimler; fiyatsız servisler öncekilerle birikir (yoksa iki servis sırayla sordurur).
    const scope = approval.clips
      ? {
          // Soruda görülen çekimler; eski sorularda liste yoktur.
          clipShots: state.costRequest!.shots ?? state.shots!.filter((s) => s.kind === "ai_clip").map((s) => s.id),
          clipUnpriced: [...new Set([...((clips && clipUnpriced) || []), ...state.costRequest!.unknownProviders])],
        }
      : {};
    state.costApproval = { ...(clips ? { clips, clipShots, clipUnpriced } : {}), ...approval, ...scope };
  }
  const retry = state.costRequest!.retry ?? ["episode", "run", state.id];
  delete state.costRequest;
  delete state.waitingFor;
  return retry;
}

/** Onaylayanın o kapıda okuduğu, seçtiği ya da izlediği içeriğin özeti. */
export function approvalDigest(state: EpisodeState, gate: Gate): string {
  const content = gate === "script" ? [state.script, state.footagePlan, state.motionFilm]
    : gate === "concept" ? [state.cast, state.concept?.selected, state.cardCast, state.vectorProps]
      : [state.timeline, state.input.captions !== false];
  return createHash("sha256").update(JSON.stringify(content)).digest("hex");
}

export const gateDigests = (state: EpisodeState): Record<Gate, string> =>
  ({ script: approvalDigest(state, "script"), concept: approvalDigest(state, "concept"), preview: approvalDigest(state, "preview") });

/**
 * Onaylanan içerik görülenle aynı olmalı: eskimiş ekranın onayı 409 döner ve hiçbir şey yazılmaz. Özet vermeyen
 * istemci (CLI, MCP) kilit altındaki güncel kaydı onaylar.
 */
export function requireSeen(state: EpisodeState, gate: Gate, seen: unknown): void {
  if (typeof seen === "string" && seen !== approvalDigest(state, gate)) {
    throw Object.assign(new LocalizedError(msg(`err.approve.${gate}Changed`)), { ysHttpStatus: 409 });
  }
}

export function approve(state: EpisodeState, gate: Gate, seen?: unknown): void {
  if (gate === "script" && !state.script) throw new LocalizedError(msg("err.action.scriptFirst"));
  // Dil değişimi ya da yeniden yazma yarıda kaldıysa kayıttaki metin eskidir: onaylanırsa yenisi okunmadan kadroya geçerdi.
  if (gate === "script" && !state.done.script) throw new LocalizedError(msg("err.action.scriptUnfinished"));
  if (gate === "concept") {
    const missing = missingSelections(state);
    if (missing.length) throw new LocalizedError(msg("err.selection.missing", { ids: missing.join(", ") }));
  }
  // Yarım kalmış değişiklikte izlenen eski taslaktır: yenisi görülmeden önizleme onayı verilemez.
  if (gate === "preview" && state.keptDraft && !state.done.timeline) throw new LocalizedError(msg("err.action.draftPending"));
  requireSeen(state, gate, seen);
  state.approvals = { ...state.approvals, [gate]: new Date().toISOString() };
  if (state.waitingFor === gate) delete state.waitingFor;
}

/**
 * Görüntü değişti (yeniden çizim, notla yeniden oluşturma): önizleme onayı geri alınır, render'dan önce yine durulur
 * (yapımcı yeni çekimleri görmeden render alınmasın).
 */
function reviewAgain(state: EpisodeState): void {
  if (state.approvals) delete state.approvals.preview;
}

/**
 * Yalnız render ayarı değişti (altyazı, efekt, müzik) ve görüntü render edilmiş haliyle duruyor: önizleme kabul
 * edilmiş sayılır, yeniden render kapıda beklemez. Önizleme kapısı sonradan eklendi; eski bölümlerde onay kaydı yok.
 * Render hâlâ geçerli olmalı (done.render): 3D'ye çevrilmiş bölümün (setWorld) eski 2D dosyası onayı geri getirmez.
 */
function keepPreview(state: EpisodeState): void {
  if (state.render && state.done.keyframes && state.done.render && !state.approvals?.preview) state.approvals = { ...state.approvals, preview: new Date().toISOString() };
}

export function revokeApproval(state: EpisodeState, gate: Gate): void {
  if (state.approvals) delete state.approvals[gate];
  invalidateFrom(state, GATES[gate]);
}

export function missingSelections(state: EpisodeState): string[] {
  const ids = [...(state.cast?.characters ?? []), ...(state.cast?.locations ?? [])].map((e) => e.id);
  return ids.filter((id) => !state.concept?.selected[id]);
}

export function selectCandidate(state: EpisodeState, entityId: string, index: number): void {
  const candidate = state.concept?.candidates[entityId]?.[index];
  if (!state.concept || !candidate) throw new LocalizedError(msg("err.action.noCandidate", { id: `${entityId}#${index}` }));
  state.concept.selected[entityId] = candidate;
  // Kart yerine çizilmiş aday seçildiyse kimlik kartı bağı kalkar.
  if (state.cardKeys?.[entityId] && state.cardKeys[entityId] !== candidate.key) {
    delete state.cardCast![entityId];
    delete state.cardKeys[entityId];
  }
  // Referans değişince eski deneme kareleri artık temsil edici değil.
  delete state.concept.previews;
}

/** Onaydan önce anlatım metni düzenlenebilir. */
export function editNarration(state: EpisodeState, sceneId: string, narration: string): void {
  if (state.approvals?.script) throw new LocalizedError(msg("err.action.scriptApproved"));
  const scene = state.script?.scenes.find((s) => s.id === sceneId);
  if (!scene) throw new LocalizedError(msg("err.action.noScene", { id: sceneId }));
  // Replikli sahnede anlatım repliklerden türer: yalnız `editLine` değiştirir.
  if (scene.lines) throw new LocalizedError(msg("err.dialogue.editLines"));
  if (typeof narration !== "string" || !narration.trim() || narration.length > 20_000) throw new LocalizedError(msg("err.edit.invalid"));
  const text = narration.trim();
  if (scene.narration === text) return;
  recordIntentSource(state, scene);
  scene.narration = text;
  // Footage kurgusunda vuruşun anlatımı da güncellenir (elle kurgu düzenlemesi ve "anlatım kazanır" kuralı onu okur).
  const beat = state.footagePlan?.beats.find((b) => b.id === sceneId);
  if (beat) beat.narration = text;
  // Eski ses yeni metni okumaz.
  delete state.voice?.[sceneId];
  delete state.timeline;
  delete state.lastError;
  delete state.waitingFor;
  reviewAgain(state);
  invalidateFrom(state, "voice");
}

/**
 * Onaydan önce bir repliğin metni, açıklaması ya da konuşanı düzenlenir. Sahnenin anlatımı repliklerinden yeniden
 * kurulur (tek yazar burasıdır), böylece onay parmak izi ve ses bu metne bağlı kalır. Yalnız açıklama değişirse ses
 * durur. Değişen replik dışındakiler yeniden üretilmez (ağ geçidi önbelleği).
 */
export function editLine(state: EpisodeState, sceneId: unknown, lineId: unknown, patch: { text?: unknown; note?: unknown; speaker?: unknown; before?: unknown }): void {
  if (state.approvals?.script) throw new LocalizedError(msg("err.action.scriptApproved"));
  const scene = state.script?.scenes.find((s) => s.id === sceneId);
  const line = scene?.lines?.find((l) => l.id === lineId);
  if (!scene || !line) throw new LocalizedError(msg("err.dialogue.noLine", { id: String(lineId) }));
  // Ekrandaki metin bayatsa (başka sekme, CLI, MCP) üstüne yazılmaz.
  if (patch.before !== undefined && patch.before !== line.text) throw new LocalizedError(msg("err.dialogue.lineChanged"));
  const read = (value: unknown, max: number): string | undefined => {
    if (value === undefined) return undefined;
    if (typeof value !== "string" || value.trim().length > max) throw new LocalizedError(msg("err.edit.invalid"));
    return value.trim();
  };
  const text = read(patch.text, DIALOGUE_LIMITS.textMax);
  if (text === "") throw new LocalizedError(msg("err.edit.invalid"));
  const note = read(patch.note, DIALOGUE_LIMITS.noteMax);
  const speaker = read(patch.speaker, DIALOGUE_LIMITS.nameMax);
  if (speaker !== undefined && !state.input.dialogue?.speakers.some((s) => s.id === speaker)) throw new LocalizedError(msg("err.dialogue.noSpeaker", { id: speaker }));
  if (note !== undefined) {
    if (note) line.note = note;
    else delete line.note;
  }
  if ((text === undefined || text === line.text) && (speaker === undefined || speaker === line.speaker)) return;
  line.text = text ?? line.text;
  line.speaker = speaker ?? line.speaker;
  scene.narration = narrationOf(scene.lines!);
  delete state.voice?.[scene.id];
  delete state.timeline;
  delete state.lastError;
  delete state.waitingFor;
  reviewAgain(state);
  invalidateFrom(state, "voice");
}

/**
 * Onaydan önce diyaloğun ekran öğelerini baştan yazar. Öğeler anlatımı, sesi ve çizimi değiştirmez; yalnız kayıt
 * güncellenir. `before` ekranda görülen liste: başka yerden değiştiyse üstüne yazılmaz.
 */
export function setElements(state: EpisodeState, elements: unknown, before?: unknown): void {
  const dialogue = state.input.dialogue;
  if (!dialogue) throw new LocalizedError(msg("err.dialogue.notDialogue"));
  if (state.approvals?.script) throw new LocalizedError(msg("err.action.scriptApproved"));
  if (before !== undefined && JSON.stringify(before) !== JSON.stringify(dialogue.elements ?? [])) throw new LocalizedError(msg("err.dialogue.elementsChanged"));
  const speakers = dialogue.speakers;
  const lineIds = (state.script?.scenes ?? []).map((scene) => scene.lines!.map((line) => line.id));
  const next = readElements(elements, (who) => speakers.find((s) => s.id === who), lineIds);
  if (next.length) dialogue.elements = next;
  else delete dialogue.elements;
}

/**
 * Footage kurgusunu elle düzenler (onaydan önce): vuruş ve parça sırası, silme, aralık, kırpma odağı, kadraj, ses,
 * hava ve yazılar. Kurallar ajanın kurgusundaki gibi uygulanır; vuruşlar yeniden numaralanır, senaryo kurgudan yeniden
 * kurulur, eski zamanlama silinir (kesilmiş parçalar parmak iziyle yeniden kullanılır).
 */
export function editFootagePlan(state: EpisodeState, raw: unknown): void {
  if (state.approvals?.script) throw new LocalizedError(msg("err.action.scriptApproved"));
  if (!state.input.footage || !state.footagePlan) throw new LocalizedError(msg("err.action.scriptFirst"));
  const narrations = Object.fromEntries((state.script?.scenes ?? []).map((s) => [s.id, s.narration]));
  const plan = normalizePlan(readPlanEdit(raw, narrations), state.input.footage, { addMissingTexts: false });
  state.footagePlan = plan;
  state.script = planScript(plan);
  // Onaydan önce ses yoktur; yine de kurgu değişince eski sesler ve zamanlama kullanılmaz.
  delete state.voice;
  delete state.footageCuts;
  delete state.footageCheck;
  delete state.timeline;
  delete state.lastError;
  invalidateFrom(state, "cast");
}

/**
 * Hareketli grafik filmini yönetmene notla yeniden yazdırır (senaryo onayından önce): not saklanır, senaryo aşaması
 * yeniden açılır; yönetmen önceki filmi ve notu görür (motion-stages.ts).
 */
export function remakeFilm(state: EpisodeState, note: string): void {
  if (state.approvals?.script) throw new LocalizedError(msg("err.action.scriptApproved"));
  if (!state.input.motion || !state.motionFilm) throw new LocalizedError(msg("err.action.scriptFirst"));
  const text = note.trim().slice(0, 600);
  if (!text) throw new LocalizedError(msg("err.action.noNote"));
  state.motionNote = text;
  delete state.motionTimed;
  delete state.voice;
  delete state.timeline;
  delete state.lastError;
  invalidateFrom(state, "script");
}

/** Konusundan yazılan video: kendi çekimlerin, grafik film ve YouTube analizinde çekim planı yoktur. */
export const plansShots = (input: EpisodeInput) => !input.footage && !input.motion && !input.youtube;

/**
 * "Notla yeniden yaz" notunu kaydeder (Stüdyo Senaryo durağı, CLI `--note`): senaryo aşaması mevcut senaryoyu bu notla
 * senariste yeniden yazdırır ve notu siler. Boş not eski davranıştır (yalnız kaynaklarla yeniden yazma). Onaylar ve sonraki
 * aşamalar yeniden yazmayı yapan iş açar (`EpisodePipeline.rewriteScript`).
 */
export function setScriptNote(state: EpisodeState, note: unknown): void {
  if (!plansShots(state.input)) throw new LocalizedError(msg("err.action.plainOnly"));
  if (state.input.dialogue) throw new LocalizedError(msg("err.dialogue.fixed"));
  if (!state.script) throw new LocalizedError(msg("err.action.scriptFirst"));
  const text = typeof note === "string" ? note.trim().slice(0, SCRIPT_NOTE_MAX) : "";
  if (text) state.scriptNote = text;
  else delete state.scriptNote;
}

export const SCRIPT_NOTE_MAX = 600;

/**
 * Dil senaryo onayına kadar değişir. Onaydan sonra (ya da otomatik onaylı ve onay kaydı olmayan eski videoda sonraki bir
 * aşama bittiyse) kilitlidir: yoksa bitmiş videoda tek seçim onayları siler, ücretli adımlar baştan yapılırdı. Senaryoyu
 * yeniden açmak (`revokeApproval`) kilidi de açar. İstemci kopyası: Stüdyo `lib/stops.ts` `langLocked`.
 */
export const langLocked = (state: Pick<EpisodeState, "approvals" | "done">): boolean =>
  Boolean(state.approvals?.script) || STAGES.slice(STAGES.indexOf("script") + 1).some((stage) => state.done[stage]);

/**
 * Videonun dilini değiştirir (yalnız senaryo onayına kadar, `langLocked`): hikâye kalır, senaryo yeniden yazılmak üzere
 * açılır. Eski dilin sesi, ajanın bulduğu okunuşlar ve elle anlatım düzeltmeleri gider; elle yazılan okunuşlar
 * (`pronunciationOverrides`) korunur. Dil aynıysa hiçbir şey değişmez ve false döner (çağıran yeniden yazma işi açmaz).
 */
export function setLang(state: EpisodeState, lang: unknown): boolean {
  if (!plansShots(state.input)) throw new LocalizedError(msg("err.action.plainOnly"));
  if (state.input.dialogue) throw new LocalizedError(msg("err.dialogue.fixed"));
  if (typeof lang !== "string" || !(VIDEO_PROJECT_LANGS as readonly string[]).includes(lang)) throw new LocalizedError(msg("err.action.badLang"));
  if (state.input.lang === lang) return false;
  if (langLocked(state)) throw new LocalizedError(msg("err.action.langLocked"));
  state.input.lang = lang;
  state.approvals = {};
  for (const key of ["waitingFor", "costRequest", "scriptDraft", "scriptNote", "narrationEdit", "voice", "voiceProviderId", "voiceSalt", "pronunciations", "pronunciationPlan", "lastError"] as const) delete state[key];
  invalidateFrom(state, "script");
  return true;
}

/** Bekleyen tutar sorusunu siler (sorunun dayandığı seçim değişti); iş yeniden çalışınca güncel tutarla sorulur. */
function dropCostQuestion(state: EpisodeState): void {
  delete state.costRequest;
  if (state.waitingFor === "cost") delete state.waitingFor;
}

/** Hareket seçimi ve notu, kadro onayına kadar. Not verilmezse eskisi kalır, boş yazı siler; çizgiye geçince not da gider. */
export function setMotion(state: EpisodeState, motionMode: MotionMode, aiClipRatio?: number, rawBrief?: unknown): void {
  if (state.approvals?.concept) throw new LocalizedError(msg("err.action.conceptApproved"));
  const supported = motionMode !== "vector" && plansShots(state.input);
  const brief = readMotionBrief(rawBrief, supported);
  if (rawBrief !== undefined || !supported) {
    if (brief) state.input.motionBrief = brief;
    else delete state.input.motionBrief;
  }
  // Ekranda seçili görünüm kutusu üretimle aynı şeyi söylesin.
  if (state.input.look) state.input.look = lookForMotion(state.input.look, motionMode, state.style?.pack ?? state.input.stylePack);
  dropCostQuestion(state);
  // Görsel ve vektör modlarının konsept varlıkları farklıdır (PNG/JPEG ↔ SVG); geçişte konsept yeniden üretilir.
  const wasVector = state.input.motionMode === "vector";
  if (wasVector !== (motionMode === "vector") && state.concept) {
    delete state.concept;
    delete state.castDraw;
    invalidateFrom(state, "concept");
  }
  state.input.motionMode = motionMode;
  if (aiClipRatio !== undefined) state.input.aiClipRatio = aiClipRatio;
}

/**
 * Çekimleri hareketliye ya da sabite çevirir (plan §7.18). Hareketli: klip var olan kareden üretilir; daha önce üretilmişse
 * önbellekten gelir. Sabit: klip kaydı kalkar, harcanan geri gelmez. İkisinde de önizleme yeniden onaylanır. Karesi henüz
 * çizilmemiş, arşiv görseli ya da hazır resmi olan çekim değişmez. Hareketli olup klibi üretilememiş çekim yeniden denenir.
 */
export function setShotMotion(state: EpisodeState, shotIds: unknown, moving: unknown): void {
  const shots = Array.isArray(shotIds) && typeof moving === "boolean" && plansShots(state.input) && motionModeOf(state.input) !== "vector"
    ? [...new Set(shotIds)].map((id) => state.shots?.find((shot) => shot.id === id && state.keyframes?.[shot.id] && !shotInsert(state, shot.id)))
    : [];
  if (!shots.length || shots.some((shot) => !shot)) throw new LocalizedError(msg("err.action.shotMotion"));
  const changed = shots.filter((shot) => (shot!.kind === "ai_clip") !== moving || Boolean(state.clips?.[shot!.id]) !== moving);
  if (!changed.length) return;
  for (const shot of changed) {
    shot!.kind = moving ? "ai_clip" : "still_motion";
    if (!moving) delete state.clips?.[shot!.id];
  }
  forgetAccepted(state, changed.map((shot) => shot!.id));
  delete state.timeline;
  delete state.lastError;
  dropCostQuestion(state);
  reviewAgain(state);
  invalidateFrom(state, moving ? "clips" : "timeline");
}

/** Yeniden çizilen ya da resmi değişen çekim için "Böyle kalsın" kararı geçersizdir. */
function forgetAccepted(state: EpisodeState, ids: string[]): void {
  if (state.acceptedWeak) state.acceptedWeak = state.acceptedWeak.filter((id) => !ids.includes(id));
}

/** "Böyle kalsın" (plan §6.5): satır düzeltilecekler listesinden düşer; onay ve baraj hesabı değişmez. */
export function acceptWeak(state: EpisodeState, id: unknown): void {
  const scenes = (state.script?.scenes ?? []).map((s) => s.id);
  const known = [VIDEO_FIX, ...(state.shots ?? []).map((s) => s.id), ...scenes, ...scenes.map((id) => CLAIM_FIX + id)];
  if (typeof id !== "string" || !known.includes(id)) throw new LocalizedError(msg("err.action.noShots"));
  state.acceptedWeak = [...new Set([...(state.acceptedWeak ?? []), id])];
}

/**
 * Bir sahnenin sesini yeniden okutur (ses bulgusu, plan §6.5). Anlatım aynı kaldığı için çekim planı, kareler ve
 * klipler durur; yalnız çekim zamanları yeni sese göre kurulur (`retimeShots`). Video çıktıktan sonra yapılmaz.
 */
export function revoiceScene(state: EpisodeState, sceneId: unknown): void {
  if (state.done.render) throw new LocalizedError(msg("err.action.rendered"));
  if (typeof sceneId !== "string" || !state.voice?.[sceneId]) throw new LocalizedError(msg("err.action.noScene", { id: String(sceneId) }));
  delete state.voice[sceneId];
  (state.voiceRedraws ??= {})[sceneId] = (state.voiceRedraws[sceneId] ?? 0) + 1;
  forgetAccepted(state, [sceneId]);
  delete state.timeline;
  delete state.lastError;
  dropCostQuestion(state);
  reviewAgain(state);
  if (!state.shots?.length || !plansShots(state.input)) return invalidateFrom(state, "voice");
  state.retime = narrationKey(state);
  // Kare ve klip aşamaları "bitti" kalır: hazır olanlar yeniden üretilmez.
  delete state.done.voice;
  delete state.done.shots;
  invalidateFrom(state, "timeline");
}

/** Çekim planının dayandığı anlatım: değiştiyse eski plan yeni sese yerleştirilemez. */
export const narrationKey = (state: Pick<EpisodeState, "script">): string =>
  JSON.stringify((state.script?.scenes ?? []).map((s) => [s.id, s.narration]));

const SHOT_DIRECTION = "\nShot direction: ";
/** Tarifin sonundaki eski yönlendirmenin yerine yenisi: çelişen iki not birlikte gitmesin. */
const directed = (prompt: string, direction: string) => `${prompt.split(SHOT_DIRECTION)[0]}${SHOT_DIRECTION}${direction}`;

/**
 * Seçilen çekimlerin karelerini (ve varsa kliplerini) siler; sonraki çalıştırmada yeniden çizilir.
 * Her yeniden çizim yeni bir seed alır, yoksa aynı istek önbellekten aynı kareyi döndürürdü. Not, yalnız bu çekimlerin
 * kare ve hareket tarifine eklenir, öncekinin yerine geçer (çizgide yok: orada notla yeniden kurma `replanShots`).
 */
export function redrawShots(state: EpisodeState, shotIds: string[], note?: unknown): void {
  // Footage çekimleri kullanıcının görüntüsüdür: yeniden çizilecek kare yok (kurgu, senaryo onayı geri alınarak değişir).
  if (state.input.footage) throw new LocalizedError(msg("err.action.footage"));
  if (state.input.motion) throw new LocalizedError(msg("err.action.film"));
  const direction = readShotNote(note);
  if (direction && motionModeOf(state.input) === "vector") throw new LocalizedError(msg("err.action.redrawNote"));
  const known = new Set(state.shots?.map((s) => s.id));
  const ids = shotIds.filter((id) => known.has(id));
  if (ids.length === 0) throw new LocalizedError(msg("err.action.noShots"));
  for (const shot of direction ? state.shots! : []) {
    if (!ids.includes(shot.id)) continue;
    shot.imagePrompt = directed(shot.imagePrompt, direction!);
    shot.motionPrompt = directed(shot.motionPrompt, direction!);
  }
  state.redraws ??= {};
  for (const id of ids) {
    state.redraws[id] = (state.redraws[id] ?? 0) + 1;
    delete state.keyframes?.[id];
    delete state.qa?.[id];
    delete state.clips?.[id];
    delete state.archives?.[id];
    delete state.shotImages?.[id];
  }
  forgetAccepted(state, ids);
  delete state.lastError;
  reviewAgain(state);
  invalidateFrom(state, "keyframes");
}

/**
 * Çekimin kare incelemesi (render sonrası inceleme, yoksa render öncesi taslak denetimi): yönetmene "sahnenin N.
 * çekimi" diye gider; numara sahne içindeki sıradır (yeniden planlamada yönetmene gösterilen planla aynı).
 */
function findingsOf(state: EpisodeState, shot: { id: string; sceneId: string }): string[] {
  const review = state.review?.shots[shot.id] ?? state.draftReview?.shots[shot.id];
  if (!review?.issues.length) return [];
  const n = state.shots!.filter((s) => s.sceneId === shot.sceneId).findIndex((s) => s.id === shot.id) + 1;
  return review.issues.map((i) => `- shot ${n} (${review.score}/10): ${i.type}: ${i.detail}`);
}

/**
 * Notla yeniden oluşturma (vektör): seçilen çekimlerin sahnelerine yapımcının notu ve o çekimlerin inceleme bulguları
 * yazılır, üretim kare aşamasından yeniden açılır (render öncesi ya da sonrası). Kare aşaması yalnız bu sahneleri
 * yeniden planlatır; render ve paket yeniden alınır. Bulgu varsa not isteğe bağlıdır (toplu "sorunluları düzelt").
 * Aynı sahneye ikinci istek öncekinin altına eklenir.
 */
export function replanShots(state: EpisodeState, shotIds: string[], note: string): void {
  if (motionModeOf(state.input) !== "vector") throw new LocalizedError(msg("err.action.replanVector"));
  const text = note.trim();
  const allShots = state.shots ?? [];
  const picked = allShots.filter((s) => shotIds.includes(s.id));
  if (!picked.length) throw new LocalizedError(msg("err.action.noShots"));
  const findings = new Map(picked.map((s) => [s.id, findingsOf(state, s)]));
  if (!text && ![...findings.values()].some((f) => f.length)) throw new LocalizedError(msg("err.action.noNote"));
  // Notlu çekimin hazır resmi kalkar; sahnenin öteki resimleri yeni planda yeniden yerleşir.
  for (const shot of picked) delete state.shotImages?.[shot.id];
  forgetAccepted(state, allShots.filter((s) => picked.some((p) => p.sceneId === s.sceneId)).map((s) => s.id));
  state.replans ??= {};
  const at = new Date().toISOString();
  for (const sceneId of new Set(picked.map((s) => s.sceneId))) {
    for (const shot of allShots) if (shot.sceneId === sceneId) delete state.archives?.[shot.id];
    const prev = state.replans[sceneId];
    const shots = picked.filter((s) => s.sceneId === sceneId);
    state.replans[sceneId] = {
      note: [prev?.note, text].filter(Boolean).join("\n"),
      shots: [...new Set([...(prev?.shots ?? []), ...shots.map((s) => s.id)])],
      findings: [...new Set([...(prev?.findings ?? []), ...shots.flatMap((s) => findings.get(s.id)!)])],
      at,
    };
  }
  delete state.lastError;
  reviewAgain(state);
  invalidateFrom(state, "keyframes");
}

/**
 * Anlatıcı sesini değiştirir. Bölüm tek sesle anlatıldığı için tüm sahneler yeniden seslendirilir;
 * zamanlama değiştiği için çekim planı ve sonrası da yeniden üretilir.
 */
export function changeVoice(state: EpisodeState, voiceId: string | undefined): void {
  if (state.done.render) throw new LocalizedError(msg("err.action.rendered"));
  if (state.input.dialogue) throw new LocalizedError(msg("err.dialogue.speakerVoice"));
  state.input.voiceId = voiceId || undefined;
  delete state.input.voiceChoice;
  delete state.voice;
  delete state.voiceProviderId;
  delete state.voiceSalt;
  delete state.lastError;
  invalidateFrom(state, "voice");
}

/** Ekrandan seçilen ses; `providerId` yoksa "Otomatik" (Ayarlar'daki sıra, `voiceId` eskisi gibi yorumlanır). */
export interface VoiceSelection {
  providerId?: string;
  voiceId?: string;
}

/** Sesi değiştirilebilen video: anlatımı olmayan footage ve film ile YouTube analizinde ses yoktur. */
export const voiceChangeable = (input: EpisodeInput): boolean =>
  !input.youtube && input.footage?.narration !== false && input.motion?.narration !== false;

/** Servis değişince eski ses adı taşınmaz: seçim varken `voiceId` silinir, "Otomatik"e dönünce seçim silinir. */
function writeVoice(input: EpisodeInput, { providerId, voiceId }: VoiceSelection): void {
  delete input.voiceChoice;
  delete input.voiceId;
  if (providerId) input.voiceChoice = { providerId, ...(voiceId ? { voiceId } : {}) };
  else if (voiceId) input.voiceId = voiceId;
}

const sameVoice = (input: EpisodeInput, next: VoiceSelection): boolean =>
  input.voiceChoice?.providerId === next.providerId && (input.voiceChoice ? input.voiceChoice.voiceId : input.voiceId) === next.voiceId;

/** Güncel çekim planı var ve bu anlatıma ait: yeni sese yerleştirilebilir (yeniden planlanmaz). */
export const keepsPlan = (state: EpisodeState): boolean =>
  Boolean(state.shots?.length && state.shotPlan && (state.done.shots || state.retime === narrationKey(state)));

/**
 * Videonun sesini seçilen servis, model ve sese çevirir (F: "Sesi değiştir"). Ses aşaması hiç başlamadıysa yalnız
 * seçim kaydedilir ve false döner. Başladıysa bütün sahneler yeniden seslendirilir: çekim planı güncelse kareler ve
 * klipler durur, yalnız zamanlar yeni sese uyar (`retimeShots`); footage ve filmde süreler bilgisayarda yeniden
 * hesaplanır. Önizleme onayı düşer. Videosu çıkmış bölümde de yerinde değişir: eski MP4 ve sürümü kalır, yeni video
 * onayla alınır. Ayrı bir kopya isteniyorsa `voiceCopy`.
 */
export function setVoice(state: EpisodeState, next: VoiceSelection): boolean {
  if (!voiceChangeable(state.input)) throw new LocalizedError(msg("err.action.voiceNone"));
  if (state.input.dialogue) throw new LocalizedError(msg("err.dialogue.speakerVoice"));
  if (sameVoice(state.input, next)) return false;
  writeVoice(state.input, next);
  return revoice(state);
}

/** Diyalogda konuşanın sesini yazar; servis verilmelidir ("Otomatik" yoktur). Aynı sesse false. */
function writeSpeakerVoice(input: EpisodeInput, speaker: unknown, { providerId, voiceId }: VoiceSelection): boolean {
  if (!providerId || speaker === undefined) throw new LocalizedError(msg("err.dialogue.speakerVoice"));
  const found = input.dialogue?.speakers.find((s) => s.id === speaker);
  if (!found) throw new LocalizedError(msg("err.dialogue.noSpeaker", { id: String(speaker) }));
  if (found.voice.providerId === providerId && found.voice.voiceId === voiceId) return false;
  found.voice = { providerId, ...(voiceId ? { voiceId } : {}) };
  return true;
}

/**
 * Bir konuşanın sesini değiştirir (yalnız bu bölümde). `setVoice` gibi: yalnız o konuşanın replikleri yeniden üretilir,
 * kalanlar önbellekten gelir.
 */
export function setSpeakerVoice(state: EpisodeState, speaker: unknown, next: VoiceSelection): boolean {
  return writeSpeakerVoice(state.input, speaker, next) ? revoice(state) : false;
}

/** Ses seçimi değişti: sesi yeniden üretilecek biçimde açar; ses henüz yoksa false. */
function revoice(state: EpisodeState): boolean {
  delete state.voiceProviderId;
  delete state.voiceSalt;
  delete state.lastError;
  dropCostQuestion(state);
  if (state.voice === undefined) return false;
  const keep = plansShots(state.input) && keepsPlan(state);
  forgetAccepted(state, state.script!.scenes.map((s) => s.id));
  delete state.voice;
  delete state.timeline;
  reviewAgain(state);
  if (!keep) invalidateFrom(state, "voice");
  else {
    state.retime = narrationKey(state);
    delete state.done.voice;
    delete state.done.shots;
    invalidateFrom(state, "timeline");
  }
  return true;
}

/** Kopyaya her zaman geçen alanlar (sesten önceki üretim). */
const COPIED = ["style", "story", "script", "scriptNotes", "cast", "cardCast", "concept", "assetChecks", "figurePreviews", "pronunciationOverrides"] as const;
/** Çekim planı güncelse kopyaya geçenler: plan, kareler, klipler ve çizimler. */
const PLANNED = [
  "shotPlan", "shots", "keyframes", "clips", "qa", "refPlans", "redraws", "shotImages", "archives", "vectorProps", "added", "castRounds",
  "cardKeys", "sets", "sideViews", "backgroundViews", "mathBoards", "lint", "draftReview", "replans", "pronunciations", "intentSources",
] as const;

/**
 * "Videoyu yeni sesle kopyala" (K10): yeni bölüm; eski video durur. Çekim planı güncelse kareler ve çizimler kopyaya
 * geçer, yalnız ses ve zamanlar yeniden üretilir. Yalnız konudan yazılan videoda.
 */
export function voiceCopy(source: EpisodeState, next: VoiceSelection, speaker?: unknown): EpisodeState {
  const { input, done } = source;
  if (input.footage || input.youtube || input.motion || !done.concept) throw new LocalizedError(msg("err.action.voiceCopy"));
  const copy = newEpisodeState(structuredClone(input));
  if (input.dialogue) writeSpeakerVoice(copy.input, speaker, next);
  else writeVoice(copy.input, next);
  const keep = keepsPlan(source);
  for (const key of keep ? [...COPIED, ...PLANNED] : COPIED) {
    if (source[key] !== undefined) Object.assign(copy, { [key]: structuredClone(source[key]) });
  }
  for (const stage of STAGES.slice(0, STAGES.indexOf("voice"))) if (done[stage]) copy.done[stage] = done[stage];
  if (keep) {
    for (const stage of ["keyframes", "clips"] as const) if (done[stage]) copy.done[stage] = done[stage];
    copy.retime = narrationKey(copy);
  }
  const at = new Date().toISOString();
  copy.approvals = { script: at, concept: at };
  return copy;
}

/**
 * Kopyaya geçen planın çekim karelerini (`stills`) kopyanın klasörüne alır. Aşaması tamamlanmış sayıldığı için yeniden
 * çıkarılmazlar; kaynağın dosyaları da kaynak video silinince gider. Dosyası olmayan kare atlanır.
 */
export async function copyStills(store: AssetStore, source: EpisodeState, copy: EpisodeState): Promise<void> {
  const stills: Record<string, AssetRef> = {};
  for (const [shotId, ref] of Object.entries(source.stills ?? {})) {
    const bytes = await store.get(ref.key);
    if (!bytes) continue;
    const key = `assets/stills/${copy.id}/${ref.key.split("/").at(-1)}`;
    await store.put(key, bytes, ref.mimeType);
    stills[shotId] = { ...ref, key };
  }
  if (Object.keys(stills).length) copy.stills = stills;
}

// ---------------- kalite kapısında insan kararı ----------------

/** Kaydın sahibi: kimlik; eski kayıtlarda (kimliksiz) kadro adı ya da nesne kimliği olan ad. */
function ownerOf(state: EpisodeState, check: { entityId?: string; name: string }): string | undefined {
  if (check.entityId) return check.entityId;
  const cast = [...(state.cast?.characters ?? []), ...(state.cast?.locations ?? [])].find((e) => e.name === check.name);
  return cast?.id ?? (state.vectorProps?.[check.name] ? check.name : undefined);
}

/**
 * Türeyen görünüş kaydı: yan görünüş ("<karakter>~side") kabul edilince karakter yürürken o çizime döner; ters açı
 * ("<oda>~rev") kabul edilince aynı odada art arda kesmede kullanılır (atama kurgu aşamasında tazelenir). Reddedilince
 * bu bölümde asıl görünüş kalır (paylaşılan kütüphane kaydı ret notuyla işaretlenir; yerinde yeniden çizilmez). Kurgu
 * yenilenir.
 */
function viewOwner(state: EpisodeState, entityId: string, key: string, ok: boolean): boolean {
  const views = entityId.endsWith(sideAssetId("")) ? (state.sideViews ??= {}) : entityId.endsWith(reverseAssetId("")) ? (state.backgroundViews ??= {}) : undefined;
  if (!views) return false;
  views[entityId.slice(0, entityId.lastIndexOf("~"))] = { key, ok };
  reviewAgain(state);
  if (state.done.timeline) invalidateFrom(state, "timeline");
  return true;
}

/** Varlığı sahibine bağlar: kadro varlığı konsepte aday ve seçim olur, nesne çekimlere girer. */
function attach(state: EpisodeState, entityId: string | undefined, key: string): void {
  if (!entityId) return;
  if (viewOwner(state, entityId, key, true)) return;
  const isCast = [...(state.cast?.characters ?? []), ...(state.cast?.locations ?? [])].some((e) => e.id === entityId);
  if (isCast && state.concept) {
    const ref = { key, mimeType: "image/svg+xml" };
    const list = (state.concept.candidates[entityId] ??= []);
    if (!list.some((r) => r.key === key)) list.push(ref);
    state.concept.selected[entityId] = ref;
    return;
  }
  const prop = state.vectorProps?.[entityId];
  if (prop) {
    prop.key = key;
    delete prop.rejected;
    reviewAgain(state);
    // Nesne çizildiyse sahneler zaten onu kullanıyor; yalnız kurgu ve render yenilenir.
    if (state.done.timeline) invalidateFrom(state, "timeline");
  }
}

/** Varlığı sahibinden ayırır; yeniden çizilmesi için ilgili aşama açılır. */
function detach(state: EpisodeState, entityId: string | undefined, key: string): void {
  if (!entityId) return;
  if (viewOwner(state, entityId, key, false)) return;
  const isCast = [...(state.cast?.characters ?? []), ...(state.cast?.locations ?? [])].some((e) => e.id === entityId);
  if (isCast && state.concept) {
    state.concept.candidates[entityId] = (state.concept.candidates[entityId] ?? []).filter((r) => r.key !== key);
    if (state.concept.selected[entityId]?.key === key) delete state.concept.selected[entityId];
    if (state.approvals?.concept) delete state.approvals.concept;
    if (state.done.concept) invalidateFrom(state, "concept");
    return;
  }
  const prop = state.vectorProps?.[entityId];
  if (prop?.key === key) {
    delete prop.key;
    reviewAgain(state);
    if (state.done.keyframes) invalidateFrom(state, "keyframes");
  }
}

/**
 * İnsan, kalite kapısının reddettiği çizimi kabul eder: en iyi deneme kütüphaneye onaylı olarak yazılır ve varlık
 * sahibine bağlanır (kadro → konsept seçimi, nesne → çekimler).
 */
export async function acceptAsset(store: AssetStore, state: EpisodeState, key: string): Promise<void> {
  const check = state.assetChecks?.[key];
  if (!check) throw new LocalizedError(msg("err.action.noGateRecord", { key }));
  const override = { decision: "accepted" as const, at: new Date().toISOString() };
  const next = { ...check, passed: true, override };
  if (check.rejectedKey) {
    const svg = await store.get(check.rejectedKey);
    if (!svg) throw new LocalizedError(msg("err.action.rejectedMissing"));
    const meta = VectorAssetMeta.parse((await getJson(store, `${check.rejectedKey}.json`)) ?? {});
    await store.put(key, svg, "image/svg+xml");
    await putJson(store, `${key}.json`, { ...meta, check: next });
  } else {
    const meta = VectorAssetMeta.parse((await getJson(store, `${key}.json`)) ?? {});
    await putJson(store, `${key}.json`, { ...meta, check: next });
  }
  (state.assetChecks ??= {})[key] = next;
  attach(state, ownerOf(state, check), key);
  // Kapı yüzünden duran aşama artık devam edebilir.
  if (state.lastError?.message.includes("Kalite kapısı")) delete state.lastError;
}

/**
 * İnsan bir çizimi (kapı geçirmiş olsa da) reddeder: kütüphanede kullanılmaz olarak işaretlenir, sahibinden ayrılır;
 * sonraki çalıştırmada not tasarımcıya düzeltme olarak iletilip yeniden çizilir.
 */
export async function rejectAsset(store: AssetStore, state: EpisodeState, key: string, note?: string): Promise<void> {
  const check = state.assetChecks?.[key];
  if (!check) throw new LocalizedError(msg("err.action.noGateRecord", { key }));
  const override = { decision: "rejected" as const, note: note?.trim() || undefined, at: new Date().toISOString() };
  const next = { ...check, passed: false, override };
  // Kütüphaneden tekrar kullanılan karakter: "bu kişi değil" kararı yalnız bu bölümü ilgilendirir; paylaşılan kayıt
  // değişmezse başka bölümler ve seriler onu kullanmaya devam eder. Bu bölümde yeniden çizilir.
  const reused = state.cast?.characters.find((c) => c.reuse && c.reuse === libraryIdOf(key));
  if (reused) {
    delete reused.reuse;
    (state.assetChecks ??= {})[key] = next;
    detach(state, reused.id, key);
    return;
  }
  const meta = await getJson<VectorAssetMeta>(store, `${key}.json`);
  if (meta) await putJson(store, `${key}.json`, { ...meta, check: next });
  (state.assetChecks ??= {})[key] = next;
  detach(state, ownerOf(state, check), key);
}

/**
 * Kadrodaki karaktere kütüphanedeki onaylı bir karakteri atar (Stüdyo → Konsept → "Kütüphaneden kullan"): yeniden
 * çizilmez, aday olarak eklenir ve seçilir.
 */
export async function reuseCharacter(store: AssetStore, state: EpisodeState, castId: string, key: string): Promise<void> {
  const character = state.cast?.characters.find((c) => c.id === castId);
  if (!character || !state.concept) throw new LocalizedError(msg("err.action.notInCast", { id: castId }));
  const meta = VectorAssetMeta.parse((await getJson(store, `${key}.json`)) ?? {});
  if (!meta.identity || !meta.check?.passed || meta.check.override?.decision === "rejected") throw new LocalizedError(msg("err.action.notApproved"));
  if (state.input.realism !== false && meta.check.fidelitySkipped && meta.check.override?.decision !== "accepted") {
    throw new LocalizedError(msg("err.action.realismSkipped"));
  }
  const ref = { key, mimeType: "image/svg+xml" };
  const list = (state.concept.candidates[castId] ??= []);
  if (!list.some((r) => r.key === key)) list.push(ref);
  state.concept.selected[castId] = ref;
  (state.assetChecks ??= {})[key] = { ...meta.check, entityId: castId };
  character.reuse = libraryIdOf(key);
  await noteCharacterUse(store, key, state.id);
}

/** Bölümün serisini değiştirir (boş: seriden çıkar). Üretimi etkilemez; stil zaten seçildiyse değişmez. */
export function setSeries(state: EpisodeState, name: string | undefined): void {
  state.input.series = cleanSeries(name);
}

/** Gerçeklik (referansa sadakat) denetimini bölüm için açar/kapatır; tanınırlık denetimi her zaman açıktır. */
export function setRealism(state: EpisodeState, enabled: boolean): void {
  state.input.realism = enabled;
}

/**
 * Altyazının videoya gömülmesini açar/kapatır. Video zaten render edildiyse render (ve Short) yeniden açılır: devam
 * yalnız onları tekrarlar (Claude çağrısı yok, para harcamaz); eski video yenisi çıkana dek kalır.
 */
export function setCaptions(state: EpisodeState, enabled: boolean): void {
  if ((state.input.captions !== false) === enabled) return;
  state.input.captions = enabled;
  keepPreview(state);
  delete state.done.render;
  delete state.done.short;
}

/**
 * Yazı tipini ya da altyazı görünümünü değiştirir: ses, çizimler ve zamanlar durur; zaman çizelgesine yeni yüzler yazılır,
 * render edilmişse render ve Short yeniden açılır (altyazı anahtarı gibi). `choice` yazı tipi seçimi olarak saklanır.
 */
export function setFonts(state: EpisodeState, choice: FontChoice | undefined, fonts: ResolvedTypography): void {
  if (choice) state.input.fontChoice = choice;
  else delete state.input.fontChoice;
  state.fonts = fonts;
  if (state.timeline) state.timeline.fonts = fonts;
  keepPreview(state);
  delete state.done.render;
  delete state.done.short;
}

/**
 * Kareye kilitli efekt seslerini açar/kapatır. İz timeline aşamasında üretilir: timeline, render ve Short yeniden açılır,
 * devam yalnız bunları tekrarlar (Claude çağrısı yok, para harcamaz); eski video yenisi çıkana dek kalır.
 */
export function setSfx(state: EpisodeState, enabled: boolean): void {
  if ((state.input.sfx !== false) === enabled) return;
  state.input.sfx = enabled;
  keepPreview(state);
  delete state.done.timeline;
  delete state.done.render;
  delete state.done.short;
}

/**
 * Vektör bölümü 3D sahneye çevirir ya da geri alır (28 Kas): senaryo, ses, çizimler ve çekim planı aynı kalır; zaman
 * çizelgesi (figür tarifleri ucuz ajanla orada tamamlanır), render ve Short yeniden açılır. Görüntü baştan değiştiği için
 * önizleme onayı kalkar: uzun render başlamadan yapımcı 3D'yi oynatıcıda görür. Son inceleme de açılır: rozetler ve
 * puanlar 3D kareleri anlatsın. Paket aşaması açılmaz (paketleyici başlığı yeniden yazardı); kapak görseli paket yeniden
 * açılana kadar 2D kalır.
 */
export function setWorld(state: EpisodeState, enabled: boolean): void {
  if (motionModeOf(state.input) !== "vector" || (state.input.world === true) === enabled) return;
  if (enabled) state.input.world = true;
  else delete state.input.world;
  if (state.timeline && Boolean(state.timeline.world) === enabled && state.stats?.timeline?.endedAt) {
    // Önizleme ya da render henüz yeniden üretilmeden karar geri alındıysa mevcut çıktılar hâlâ bu moddadır:
    // tamamlanma işaretlerini ve önizleme onayını geri yükle.
    state.done.timeline = state.stats.timeline.endedAt;
    if (state.render && state.stats.render?.endedAt && Date.parse(state.stats.render.endedAt) >= Date.parse(state.stats.timeline.endedAt)) {
      state.done.render = state.stats.render.endedAt;
      if (state.stats.short?.endedAt && Date.parse(state.stats.short.endedAt) >= Date.parse(state.stats.render.endedAt)) {
        state.done.short = state.stats.short.endedAt;
      }
      if (state.review && state.stats.review?.endedAt && Date.parse(state.stats.review.endedAt) >= Date.parse(state.stats.render.endedAt)) {
        state.done.review = state.stats.review.endedAt;
      }
      keepPreview(state);
    }
    return;
  }
  if (state.approvals) delete state.approvals.preview;
  delete state.done.timeline;
  delete state.done.render;
  delete state.done.short;
  delete state.done.review;
}

/** Dikey Short'u açar/kapatır: yalnız short aşaması yeniden açılır (yerel render, ücretsiz). */
export function setShort(state: EpisodeState, enabled: boolean): void {
  // Açık ama Short çıkmamış (atlanmış ya da düşmüş) ya da yalnız önceki videonun Short'u duran videoda "Short çıkar"
  // aşamayı yeniden açar.
  const missing = !state.short || Boolean(state.render && state.short.at < state.render.at);
  if ((state.input.short !== false) === enabled && !(enabled && missing)) return;
  state.input.short = enabled;
  delete state.done.short;
}

/** Arka plan müziğini açar/kapatır: efekt sesi gibi timeline, render ve Short yeniden açılır (ücretsiz). */
export function setMusic(state: EpisodeState, enabled: boolean): void {
  if ((state.input.music !== false) === enabled) return;
  state.input.music = enabled;
  keepPreview(state);
  delete state.done.timeline;
  delete state.done.render;
  delete state.done.short;
}
