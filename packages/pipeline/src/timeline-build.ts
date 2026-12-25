import { createHash } from "node:crypto";
import { errorText, msg, reverseAssetId, sanitizeSvg, sideAssetId, stripBackdrop, svgSize, VectorAssetMeta, LocalizedError, type Text, type Timeline, type VectorAsset } from "@ys/core";
import { getJson, type AssetStore } from "@ys/storage";
import { MUSIC_RATE, musicTrack } from "@ys/video/music";
import { scoreTrack } from "@ys/video/score";
import { mixSfx, sfxEvents, wavFile } from "@ys/video/sfx";
import { boardAccent, cleanMath, MATH_VERSION, renderBoard } from "./manim.ts";
import { withSets } from "./set-dressing.ts";
import { motionModeOf, type EpisodeState } from "./state.ts";
import { buildTimeline } from "./timing.ts";
import { assignReverseViews } from "./variety.ts";
import { figureFinishOf } from "./world-mode.ts";

/*
 * Kurgu aşamasının yerel yarısı: eldeki ses, çekim planı ve çizimlerden zaman çizelgesini kurar; ajan ve ücretli servis
 * çağırmaz. Pipeline'ın timeline aşaması ve hazır sese geçiş (version-actions.ts) aynı yolu kullanır, böylece aynı ses
 * aynı taslağı verir.
 */

export interface BuildContext {
  store: AssetStore;
  log: (text: Text) => void;
}

export const sideKeyOf = (frontKey: string) => frontKey.replace(/\.svg$/, ".side.svg");
/** Arka planın ters açısının kütüphane anahtarı: asıl çiziminden türer (aynı oda → aynı ters açı). */
export const reverseKeyOf = (key: string) => key.replace(/\.svg$/, ".reverse.svg");

/** Arka planın asıl çizimi: kadrodaki mekânın seçimi ya da yönetmenin istediği ek arka plan (harita/bayrak değil). */
export function backgroundKeyOf(state: EpisodeState, id: string): string | undefined {
  const selected = state.concept?.selected[id]?.key;
  if (selected) return selected;
  const p = state.vectorProps?.[id];
  return p?.kind === "background" && !p.map && !p.flag ? p.key : undefined;
}

/** Ters açısı kullanılabilir arka planlar: kapıdan geçmiş (ya da insanın kabul ettiği) ve asıl çizimi değişmemiş. */
export function readyViews(state: EpisodeState): Set<string> {
  return new Set(
    Object.entries(state.backgroundViews ?? {}).flatMap(([id, v]) => {
      const key = backgroundKeyOf(state, id);
      return v.ok && key && v.key === reverseKeyOf(key) ? [id] : [];
    }),
  );
}

/** Aynı odada art arda gelen çekimlere ters açıyı atar (hazır olanlarla); değişen çekim sayısı günlüğe. */
export function reverseShots(ctx: BuildContext, state: EpisodeState): void {
  const n = assignReverseViews(state.shots ?? [], readyViews(state));
  if (n) ctx.log(msg("log.shots.reversed", { n }));
}

async function bytesOf(store: AssetStore, key: string): Promise<Uint8Array> {
  const bytes = await store.get(key);
  if (!bytes) throw new LocalizedError(msg("err.store.missing", { key }));
  return bytes;
}

/** Timeline'a gömülecek SVG'ler: seçili karakter/mekân varlıkları ve çizilmiş nesneler. */
export async function readVectorAssets(store: AssetStore, state: EpisodeState): Promise<Record<string, VectorAsset>> {
  const out: Record<string, VectorAsset> = {};
  const add = async (id: string, kind: VectorAsset["kind"], key: string) => {
    const clean = sanitizeSvg(new TextDecoder().decode(await bytesOf(store, key)));
    const size = svgSize(clean);
    const meta = VectorAssetMeta.parse((await getJson(store, `${key}.json`)) ?? {});
    // Figür tarifi yalnız figürlü pakette ya da 3D sahnede kullanılır: kütüphanedeki karakterin başka bir 3D bölümden
    // kalan tarifi 2D bölümü 3D'ye çevirmez.
    if (!figureFinishOf(state)) delete meta.figure;
    // Kütüphanedeki eski varlıklar da zeminsiz gömülsün (yeniden çizdirmeden).
    out[id] = { id, kind, svg: kind === "background" || meta.exact ? clean : stripBackdrop(clean, size), ...size, meta };
  };
  const selected = state.concept?.selected ?? {};
  for (const c of state.cast?.characters ?? []) if (selected[c.id]) await add(c.id, "character", selected[c.id]!.key);
  // Yan görünüşler (yürürken render bunlara döner); seçimi değişmiş karakterin eski yan çizimi kullanılmaz.
  for (const [id, side] of Object.entries(state.sideViews ?? {})) {
    if (side.ok && selected[id] && side.key === sideKeyOf(selected[id]!.key)) await add(sideAssetId(id), "character", side.key);
  }
  for (const l of state.cast?.locations ?? []) if (selected[l.id]) await add(l.id, "background", selected[l.id]!.key);
  for (const [id, p] of Object.entries(state.vectorProps ?? {})) if (p.key) await add(id, p.kind ?? "prop", p.key);
  // Ters açılar (aynı odada art arda kesmede karşı taraf); asıl çizimi değişmiş odanınki kullanılmaz.
  for (const id of readyViews(state)) await add(reverseAssetId(id), "background", state.backgroundViews![id]!.key);
  return out;
}

/**
 * Manim tahtaları (yerel, ücretsiz): tarif + süre + renkten türeyen anahtarla kütüphanede tutulur. İzinsiz LaTeX adımı
 * atılır; Manim yoksa ya da render düşerse çekim tahtasız sürer (bölüm durmaz). `boardDir`: çalışma klasörü (hash'ten).
 */
export async function mathBoards(ctx: BuildContext, state: EpisodeState, boardDir: (hash: string) => string): Promise<void> {
  const boards: Record<string, string> = {};
  /* v8 ignore next -- timeline aşaması stil ve çekimlerden sonra gelir */
  const accent = boardAccent(state.style?.palette ?? []);
  for (const shot of state.shots ?? []) {
    if (!shot.vector?.math) continue;
    const { spec, dropped } = cleanMath(shot.vector.math);
    for (const step of dropped) ctx.log(msg("log.math.unsafe", { shot: shot.id, step: step.slice(0, 80) }));
    const sec = (shot.endMs - shot.startMs) / 1000;
    const hash = createHash("sha256").update(JSON.stringify({ v: MATH_VERSION, spec, sec: sec.toFixed(2), accent })).digest("hex").slice(0, 32);
    const key = `library/math/${hash}.webm`;
    if (await ctx.store.get(key)) {
      boards[shot.id] = key;
      ctx.log(msg("log.math.fromLibrary", { shot: shot.id }));
      continue;
    }
    try {
      // Çalışma klasörü sonra silinir: adı modelden gelen çekim kimliğinden değil hash'ten (yol aşımı olmasın).
      const bytes = await renderBoard(spec, sec, accent, boardDir(hash));
      await ctx.store.put(key, bytes, "video/webm");
      boards[shot.id] = key;
      ctx.log(msg("log.math.done", { shot: shot.id, sec: sec.toFixed(1) }));
    } catch (e) {
      ctx.log(msg("log.math.skipped", { shot: shot.id, error: errorText(e) }));
    }
  }
  state.mathBoards = boards;
}

/**
 * Kareye kilitli efekt sesleri: animasyonlardan çıkarılan olaylar koddan sentezlenip tek ize karışır (API yok) ve
 * timeline'a "sfx" sesi olarak eklenir. Olay yoksa iz eklenmez.
 */
export async function soundEffects(ctx: BuildContext, state: EpisodeState, timeline: Timeline): Promise<void> {
  const events = sfxEvents(timeline);
  if (!events.length) return;
  const bytes = wavFile(mixSfx(events, timeline.durationInFrames, timeline.fps));
  const key = `assets/sfx/${state.id}/${createHash("sha256").update(bytes).digest("hex").slice(0, 16)}.wav`;
  await ctx.store.put(key, bytes, "audio/wav");
  timeline.audio.push({ role: "sfx", assetUrl: key, fromFrame: 0, durationInFrames: timeline.durationInFrames, volume: 0.8 });
  ctx.log(msg("log.sfx.done", { n: events.length, kb: Math.round(bytes.length / 1024) }));
}

/**
 * Arka plan müziği: koddan sentezlenir (API yok), bölümleri çekimlerin renk havasından gelir, anlatımda kısılmış
 * olarak tek ize yazılır ve timeline'a "music" sesi olarak eklenir.
 */
export async function music(ctx: BuildContext, state: EpisodeState, timeline: Timeline): Promise<void> {
  // Hareketli grafik filmi kendi temposunda ve ritim çizelgesinde çalar (motion-film/score.ts).
  const { samples, sections } = timeline.motion ? scoreTrack(timeline, state.id) : (({ samples, sections }) => ({ samples, sections: sections.map((s) => s.mood) }))(musicTrack(timeline, state.id));
  const bytes = wavFile(samples, MUSIC_RATE);
  const key = `assets/music/${state.id}/${createHash("sha256").update(bytes).digest("hex").slice(0, 16)}.wav`;
  await ctx.store.put(key, bytes, "audio/wav");
  timeline.audio.push({ role: "music", assetUrl: key, fromFrame: 0, durationInFrames: timeline.durationInFrames, volume: 1 });
  ctx.log(msg("log.music.done", { n: sections.length, moods: sections.join(" → "), kb: Math.round(bytes.length / 1024) }));
}

/** Zaman çizelgesi, set parçaları, efekt ve müzik: hepsi hazır olmadan duruma yazılmaz. */
export async function composeTimeline(ctx: BuildContext, state: EpisodeState, vector: Record<string, VectorAsset>): Promise<Timeline> {
  const timeline = withSets(buildTimeline(state, (key) => key, vector), state);
  if (motionModeOf(state.input) === "vector" && state.input.sfx !== false) await soundEffects(ctx, state, timeline);
  if (state.input.music !== false) await music(ctx, state, timeline);
  return timeline;
}
