import { LocalizedError, msg, type WordTiming } from "@ys/core";
import { getJson, type AssetStore } from "@ys/storage";
import { EpisodeRepo, newEpisodeState } from "./actions.ts";
import { acquireLock } from "./lock.ts";
import { planScript, type FootageSource } from "./footage.ts";
import type { EpisodeState } from "./state.ts";
import { candidatePlan, candidateWords, type YoutubeState } from "./youtube.ts";

/** Analizin Short bağlarından bölümü hâlâ duranlar: silinen (ya da yarıda kalıp hiç yazılmayan) Short'un adayı yeniden seçilir. */
export async function liveShorts(store: AssetStore, shorts: NonNullable<YoutubeState["shorts"]>): Promise<NonNullable<YoutubeState["shorts"]>> {
  const found = await Promise.all(shorts.map((s) => store.get(`episodes/${s.episodeId}/state.json`)));
  return shorts.filter((_, i) => found[i]);
}

/**
 * Analizin seçilen adaylarından footage Short bölümleri: kaynak kütüphanedeki video (kopyalanmaz), döküm adayın
 * parçalarına düşen kelimeler, kurgu adaydan (özgün ses, anlatım yok, kanca yazısı). `review` değilse senaryo onaylı
 * açılır (çalıştırınca önizleme kapısına kadar gider; CLI'da analiz otomatik onaylıysa render'a); öyleyse kurgu Stüdyo'da
 * düzenlenip onaylanır. Yalnız depoyla çalışır: Stüdyo pipeline'ı (Remotion) yüklemeden çağırır.
 *
 * `request` aynı gönderimin kimliğidir: tekrarında o gönderimde açılmış Short'lar yeniden açılmaz, listede döner.
 * Kimliksiz çağrı (CLI) her seferinde yeni Short açar.
 */
export async function createYoutubeShorts(store: AssetStore, analysisId: string, picks: string[], opts: ShortOptions = {}): Promise<EpisodeState[]> {
  // Aynı anda gelen iki istek aynı bağ listesini okuyup birbirinin Short'unu gizlemesin.
  const release = await acquireLock(store, analysisId);
  try {
    return await createShortsLocked(store, analysisId, picks, opts);
  } finally {
    await release();
  }
}

export interface ShortOptions {
  review?: boolean;
  /** Verilmezse analizin müzik ayarı kalır. */
  music?: boolean;
  request?: string;
}

async function createShortsLocked(store: AssetStore, analysisId: string, picks: string[], opts: ShortOptions): Promise<EpisodeState[]> {
  const repo = new EpisodeRepo(store);
  const analysis = await repo.load(analysisId);
  const yt = analysis.youtube;
  const report = yt?.report;
  if (!analysis.input.youtube || !report || !yt.video || !yt.meta) throw new LocalizedError(msg("err.youtube.noReport"));
  const chosen = picks.map((id) => {
    const c = report.candidates.find((x) => x.id === id);
    if (!c) throw new LocalizedError(msg("err.youtube.candidate", { id }));
    return c;
  });
  const words = yt.transcript?.key ? ((await getJson<WordTiming[]>(store, yt.transcript.key)) ?? []) : [];
  const source: FootageSource = { id: "f1", key: yt.video.key, name: `${yt.meta.title}.mp4`, ext: "mp4", kind: "video", durationMs: yt.video.durationMs, width: yt.video.width, height: yt.video.height, audio: yt.video.audio };
  const now = new Date().toISOString();
  const created: EpisodeState[] = [];
  yt.shorts = await liveShorts(store, yt.shorts ?? []);
  for (const c of chosen) {
    const before = opts.request && yt.shorts.find((s) => s.request === opts.request && s.candidate === c.id);
    if (before) {
      created.push(await repo.load(before.episodeId));
      continue;
    }
    // İncelenecek Short otomatik onaylanmaz (kurgu Stüdyo'da düzenlenir); değilse analizin onay ayarını taşır.
    const { youtube: _youtube, ...base } = analysis.input;
    const state = newEpisodeState({
      ...base,
      topic: c.title || analysis.input.topic,
      targetSec: Math.round(c.durationMs / 1000),
      aiClipRatio: 0,
      width: 1080,
      height: 1920,
      footage: { sources: [source], narration: false, transcribe: false, texts: [] },
      ...(opts.review ? { autoApprove: false } : {}),
      ...(opts.music === undefined ? {} : { music: opts.music }),
      fromYoutube: { analysis: analysis.id, candidate: c.id, url: analysis.input.youtube.url },
    });
    const plan = candidatePlan(c, source);
    // Stüdyo'nun kurgu görünümü için adayın aralığındaki küçük kareler bölüme kopyalanır (analiz silinse de kalsın).
    const frames: { atMs: number; key: string }[] = [];
    for (const f of (yt.frames ?? []).filter((f) => c.segments.some((s) => f.atMs >= s.fromMs && f.atMs < s.toMs))) {
      const bytes = await store.get(f.key);
      if (!bytes) continue;
      const key = `assets/footage/${state.id}/frames/${f.atMs}.jpg`;
      await store.put(key, bytes, "image/jpeg");
      frames.push({ atMs: f.atMs, key });
    }
    state.footageScan = { f1: { frames, words: candidateWords(words, c) } };
    state.footagePlan = plan;
    state.story = { title: c.title, logline: c.why, premise: "", hook: c.hook, beats: [] };
    state.script = planScript(plan);
    // style footage'da boş geçer: bitti sayılmazsa bölüm kapıda "onay bekliyor" yerine "duruyor" görünür.
    state.done = { style: now, story: now, script: now };
    if (!opts.review) state.approvals = { script: now };
    // Bağ bölümden önce yazılır: ikisinin arasında kesilirse tekrar, sahipsiz ve gizli bir Short bırakmaz
    // (bölümü yazılmamış bağ `liveShorts`te düşer).
    yt.shorts.push({ candidate: c.id, episodeId: state.id, ...(opts.request ? { request: opts.request } : {}) });
    await repo.save(analysis);
    await repo.save(state);
    created.push(state);
  }
  return created;
}
