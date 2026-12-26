import { useVoice } from "@ys/pipeline";
import { applyModelChoice, createNormalEpisode, dispatchEpisodeAction, EpisodeRepo, listVersions, versionNumber, withCliCancellation } from "@ys/pipeline/service";
import { withUnknownRetry } from "@ys/media-gateway";
import { clashesWithRealistic, inputForLook, LineStyle, LocalizedError, msg, STYLE_AUTO, STYLE_CUSTOM, STYLE_PACK_IDS, VideoLook } from "@ys/core";
import { liveLock } from "@ys/pipeline/light";
import { readFontChoice } from "@ys/pipeline/fonts";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { askedLabel, BudgetTier, DRAFT_REVIEW, formatUsd, spendLabel, trText, usd } from "@ys/core";
import {
  approvalDigest,
  approve,
  discardChange,
  approveCost,
  describeScene,
  draftBelow,
  EpisodePipeline,
  estimateWordTimings,
  readMotionBrief,
  readSceneImages,
  selectCandidate,
  STAGES,
  youtubeInput,
  type EpisodeState,
  type MotionMode,
  type Stage,
} from "@ys/pipeline";
import { isSeriesName, leftOutMascots, listSeries, liveShorts, shakyCardWarning } from "@ys/pipeline/light";
import type { ProviderAdapter } from "@ys/media-gateway";
import type { AssetStore } from "@ys/storage";

const run = promisify(execFile);

export interface EpisodeArgs {
  /** `run`: klip servisi, rol → model (JSON) ve doğrulama için bağlı servisler. */
  provider?: string;
  models?: string;
  providers?: readonly ProviderAdapter[];
  topic?: string;
  lang?: string;
  minutes?: string;
  tier?: string;
  budget?: string;
  clips?: string;
  style?: string;
  voice?: string;
  copy?: boolean;
  until?: string;
  from?: string;
  only?: string;
  motion?: string;
  /** Görünüm: hareket, stil ve kare denetiminin varsayılanını seçer; `--motion` verilirse o kazanır. */
  look?: string;
  /** Hareket notu: hangi çekimler hareketli olsun, nasıl hareket etsin (Çizgi dışında). */
  motionBrief?: string;
  manual?: boolean;
  noQa?: boolean;
  noRealism?: boolean;
  sideViews?: boolean;
  /** 3D sahne (yalnız vektör modunda). */
  world?: boolean;
  noReverseViews?: boolean;
  noSetDressing?: boolean;
  noCaptions?: boolean;
  /** Karakter bankasından sunucu ve kadroya eklenecekler (virgüllü). */
  presenter?: string;
  with?: string;
  /** Kimlik kartı hazır karakterler (virgüllü karakter kimlikleri; gerçekçi modlar). */
  card?: string;
  /** Videoda sahne olacak hazır resimler: `<galeri kimliği>` ya da `<galeri kimliği>=<nerede kullanılsın>`. */
  sceneImage?: string[];
  stylePack?: string;
  series?: string;
  line?: string;
  gate?: string;
  pick?: string;
  /** Alt komutun üçüncü konumsal değeri (set-lang: dil). */
  value?: string;
  /** rewrite-script ve redraw: yapımcı notu. */
  note?: string;
  /** redraw: virgüllü çekim kimlikleri; `moving` "on" hareketli, "off" sabit yapar (yeniden çizmeden). */
  shots?: string;
  moving?: string;
  vertical?: boolean;
  short?: boolean;
  /** Footage modu: kaynak video ve resim yolları, Short süresi (sn), yazılar. */
  footage?: string[];
  sec?: string;
  overlay?: string[];
  noNarration?: boolean;
  noTranscribe?: boolean;
  /** YouTube analizi: adres, aday sayısı, Short süresi (sn); adaylardan Short: kimlikler (virgüllü), inceleme, müzik. */
  youtube?: string;
  count?: string;
  min?: string;
  max?: string;
  candidates?: string;
  review?: boolean;
  noMusic?: boolean;
  headingFont?: string;
  captionFont?: string;
  captionLook?: string;
  retryUnknown?: boolean;
  /** approve: görülen içeriğin özeti (`show` yazar); içerik değiştiyse onay reddedilir. */
  seen?: string;
  /** preview: deneme kareleri yerine tek deneme klibi. */
  trial?: boolean;
  /** add-cast: ad, tarif ve kayıtlı karakter (kimlik kartı kimliği ya da kütüphane anahtarı). */
  name?: string;
  desc?: string;
  character?: string;
  /** Hareketli grafik filmi: marka renkleri ve görsel yolları (logo, ekran görüntüsü); anlatım isteğe bağlı. */
  film?: boolean;
  color?: string[];
  asset?: string[];
  narration?: boolean;
  /** Hazır diyalog dosyası (JSON): `{topic?, lang?, speakers, scenes|lines, elements?}`. */
  dialogue?: string;
  /** voice: diyalogda sesi değişen konuşan. */
  speaker?: string;
}

const parseStage = (s: string | undefined): Stage | undefined => {
  if (s === undefined) return undefined;
  if (!(STAGES as readonly string[]).includes(s)) throw new Error(`Geçersiz aşama: ${s} (${STAGES.join(", ")})`);
  return s as Stage;
};

export async function episodeCommand(
  pipeline: EpisodePipeline,
  sub: string | undefined,
  id: string | undefined,
  args: EpisodeArgs,
  store?: AssetStore,
): Promise<void> {
  switch (sub) {
    case "versions": {
      if (!id) throw new Error("Kullanım: episode versions <id>");
      if (!store) throw new Error("depo gerekli");
      console.log(JSON.stringify(await listVersions(store, await new EpisodeRepo(store).load(id)), null, 2));
      return;
    }
    case "restore-version":
    case "pin-version":
    case "unpin-version": {
      if (!id || !args.value) throw new Error(`Kullanım: episode ${sub} <id> <sürüm>`);
      if (!store) throw new Error("depo gerekli");
      await dispatchEpisodeAction({
        store,
        repo: new EpisodeRepo(store),
        isBusy: async () => Boolean(await liveLock(store, id)),
        /* v8 ignore next -- bu üç işlem iş başlatmaz */
        startJob: async () => {},
        /* v8 ignore next -- bu üç işlem iş iptal etmez */
        cancelJob: () => {},
      }, id, { type: sub, version: args.value });
      return;
    }
    case "audit-voice": {
      if (!id) throw new Error("bölüm kimliği gerekli");
      const state = await pipeline.auditVoice(id);
      printSummary(state);
      console.log(`Konuşma denetimi: ${state.voiceAudit!.status}, ${state.voiceAudit!.findingsCount} bulgu`);
      if (state.voiceAudit?.status !== "complete") throw new Error("Konuşma denetimi tamamlanamadı; rapordaki atlanan ve başarısız kontrolleri inceleyin.");
      return;
    }
    case "redraw": {
      const shotIds = (args.shots ?? "").split(",").map((s) => s.trim()).filter(Boolean);
      const usage = "Kullanım: episode redraw <id> --shots s1-sh1,s2-sh1 [--note \"...\" | --moving on|off]";
      if (!id || !shotIds.length || (args.moving !== undefined && (!["on", "off"].includes(args.moving) || args.note !== undefined))) throw new Error(usage);
      if (!store) throw new Error("depo gerekli");
      // Stüdyo ve MCP ile aynı eylem; iş ayrı süreç yerine burada koşar. Çalışan iş varsa kayıt değiştirilmeden reddedilir.
      await dispatchEpisodeAction({
        store,
        repo: new EpisodeRepo(store),
        isBusy: async () => Boolean(await liveLock(store, id)),
        startJob: async () => printSummary(await withCliCancellation((signal) => pipeline.run(id, { signal }))),
        /* v8 ignore next -- arayüz istiyor; bu komut hiç "cancel" eylemi yollamaz */
        cancelJob: () => {},
      }, id, args.moving === undefined
        ? { type: "redraw", shotIds, note: args.note }
        : { type: "set-shot-motion", shotIds, moving: args.moving === "on" });
      return;
    }
    case "use-voice": {
      // Stüdyo'nun hazır ses işi: sürümün sesine geçer; TTS ve ajan çağrılmaz, render başlamaz.
      if (!id) throw new Error("Kullanım: episode use-voice <id> <sürüm>");
      if (!store) throw new Error("depo gerekli");
      printSummary(await useVoice({ store, log: (text) => console.log(trText(text)) }, id, versionNumber(args.value)));
      return;
    }
    case "voice": {
      if (!id || !args.value) throw new Error("Kullanım: episode voice <id> <ses servisi|auto> [--voice <ses kimliği>] [--speaker <konuşan>] [--copy]  (servisler: pnpm ys providers)");
      if (!store) throw new Error("depo gerekli");
      const result = await dispatchEpisodeAction({
        store,
        repo: new EpisodeRepo(store),
        isBusy: async () => Boolean(await liveLock(store, id)),
        startJob: async (episodeId) => printSummary(await withCliCancellation((signal) => pipeline.run(episodeId, { signal }))),
        /* v8 ignore next -- arayüz istiyor; bu komut hiç "cancel" eylemi yollamaz */
        cancelJob: () => {},
        providers: args.providers,
      }, id, { type: args.copy ? "copy-voice" : "set-voice", providerId: args.value === "auto" ? "" : args.value, voiceId: args.voice, speaker: args.speaker });
      for (const copy of result.ids ?? []) console.log(copy);
      return;
    }
    case "redraw-cast":
    case "add-cast": {
      if (!id || !args.value) throw new Error('Kullanım: episode redraw-cast <id> <kadro kimliği> [--note "..."] | episode add-cast <id> person|place|thing --name "..." --desc "..." | episode add-cast <id> character --character <kimlik ya da kütüphane anahtarı>');
      if (!store) throw new Error("depo gerekli");
      const saved = args.character?.startsWith("library/") ? { key: args.character } : { characterId: args.character };
      // Stüdyo ve MCP ile aynı eylem; yalnız istenen üye çizilir ve iş konseptte durur.
      await dispatchEpisodeAction({
        store,
        repo: new EpisodeRepo(store),
        isBusy: async () => Boolean(await liveLock(store, id)),
        startJob: async () => printSummary(await withCliCancellation((signal) => pipeline.run(id, { until: "concept", signal }))),
        /* v8 ignore next -- arayüz istiyor; bu komut hiç "cancel" eylemi yollamaz */
        cancelJob: () => {},
      }, id, sub === "redraw-cast"
        ? { type: "redraw-cast", castId: args.value, note: args.note }
        : { type: "add-cast", kind: args.value, name: args.name, description: args.desc, ...saved });
      return;
    }
    case "rewrite-script": {
      if (!id) throw new Error("bölüm kimliği gerekli");
      printSummary(await withCliCancellation((signal) => pipeline.rewriteScript(id, signal, args.note)));
      return;
    }
    case "set-lang": {
      if (!id || !args.value) throw new Error("Kullanım: episode set-lang <id> <dil>");
      const lang = args.value;
      printSummary(await withCliCancellation((signal) => pipeline.setLang(id, lang, signal)));
      return;
    }
    case "compare-style": {
      if (!id) throw new Error("bölüm kimliği gerekli");
      const state = await pipeline.compareStyle(id);
      printSummary(state);
      if (state.render?.styleComparison?.status !== "complete") throw new Error("Stil karşılaştırması tamamlanamadı; rapor ayrıntılarına bakın.");
      return;
    }
    case "audit": {
      if (!id) throw new Error("bölüm kimliği gerekli");
      const state = await pipeline.auditRender(id, args.short ? "short" : "main");
      printSummary(state);
      if ((args.short ? state.short : state.render)?.audit?.status !== "complete") throw new Error("Video denetimi tamamlanamadı; bölümdeki denetim ayrıntılarına bakın.");
      return;
    }
    case "shorts": {
      if (!id || !args.candidates?.trim()) throw new Error("Kullanım: episode shorts <analiz kimliği> --candidates c1,c2 [--review] [--no-music]");
      const picks = args.candidates.split(",").map((s) => s.trim()).filter(Boolean);
      const created = await pipeline.createYoutubeShorts(id, picks, { review: args.review === true, ...(args.noMusic ? { music: false } : {}) });
      for (const s of created) console.log(s.id);
      // İncelemesiz Short'lar hemen üretilir (sırayla: kesim ve render makineyi paylaşır).
      if (!args.review) for (const s of created) printSummary(await withCliCancellation((signal) => pipeline.run(s.id, { signal })));
      return;
    }
    case "new": {
      const picked = { heading: args.headingFont?.trim() || undefined, body: args.captionFont?.trim() || undefined, captionLook: args.captionLook };
      // Yalnız katalog adları geçer; yanlış ad bölüm yaratılmadan reddedilir.
      const fontChoice = picked.heading || picked.body || picked.captionLook ? readFontChoice(picked) : undefined;
      const fonts = fontChoice ? { fontChoice } : {};
      if (fontChoice && args.youtube) throw new Error("--youtube ile yazı tipi seçilemez");
      // Hareket notu ve sahne resimleri çekim planına gider; bu üç türde plan yoktur.
      if (args.youtube || args.film || args.footage?.length) {
        readMotionBrief(args.motionBrief, false);
        if (args.sceneImage?.length) throw new LocalizedError(msg("api.sceneImages.unsupported"));
      }
      if (args.dialogue) {
        if (args.youtube || args.film || args.footage?.length) throw new Error("--dialogue başka bir kaynakla birlikte verilemez");
        if (!store) throw new Error("depo gerekli");
        // Replikler dosyadan aynen alınır; Stüdyo ve MCP ile aynı denetim.
        const file = JSON.parse(await readFile(args.dialogue, "utf8")) as { topic?: unknown; lang?: unknown };
        // --series kayıtlı bir serinin adıysa kurulumu kopyalanır; değilse yalnız seri adıdır.
        const record = args.series ? (await listSeries(store)).find((s) => s.id === args.series || isSeriesName(s, args.series)) : undefined;
        const created = await createNormalEpisode(
          /* v8 ignore next -- startRun false: iş başlatılmaz */
          { store, repo: new EpisodeRepo(store), providers: args.providers ?? [], startJob: async () => {} },
          {
            topic: args.topic ?? file.topic,
            lang: args.lang ?? file.lang,
            dialogue: file,
            tier: args.tier ?? "economy",
            ...limit(args.budget),
            motionMode: args.motion,
            look: args.look,
            stylePack: args.stylePack,
            series: args.series,
            ...(record ? { seriesId: record.id } : {}),
            vertical: args.vertical || undefined,
            captions: args.noCaptions ? false : undefined,
            qa: !args.noQa,
            ...fonts,
          },
          { startRun: false, autoApprove: !args.manual },
        );
        console.log(created.id);
        return;
      }
      if (args.youtube) {
        const state = await pipeline.createYoutube({
          topic: args.topic?.trim() || "YouTube",
          lang: args.lang ?? "tr",
          targetSec: 60,
          tier: BudgetTier.parse(args.tier ?? "economy"),
          ...limit(args.budget),
          aiClipRatio: 0,
          autoApprove: !args.manual,
          captions: !args.noCaptions,
          qa: !args.noQa,
          youtube: youtubeInput({
            url: args.youtube,
            count: args.count === undefined ? undefined : positive("--count", args.count),
            minSec: args.min === undefined ? undefined : positive("--min", args.min),
            maxSec: args.max === undefined ? undefined : positive("--max", args.max),
            transcribe: !args.noTranscribe,
          }),
          width: 1080,
          height: 1920,
          fps: 30,
        });
        console.log(state.id);
        return;
      }
      if (args.film) {
        if (!args.topic?.trim()) throw new Error("--topic gerekli (filmin brifi)");
        const state = await pipeline.createMotion(
          {
            topic: args.topic.trim(),
            lang: args.lang ?? "tr",
            targetSec: Math.round(positive("--sec", args.sec ?? 30)),
            tier: BudgetTier.parse(args.tier ?? "economy"),
            ...limit(args.budget),
            aiClipRatio: 0,
            voiceId: args.voice,
            autoApprove: !args.manual,
            captions: !args.noCaptions,
            qa: !args.noQa,
            motion: { colors: (args.color ?? []).map((c) => c.trim()).filter(Boolean), images: [], narration: args.narration === true },
            ...fonts,
            width: args.vertical ? 1080 : 1920,
            height: args.vertical ? 1920 : 1080,
            fps: 30,
          },
          (args.asset ?? []).map((path) => ({ name: path, path })),
        );
        console.log(state.id);
        return;
      }
      if (args.footage?.length) {
        const sec = positive("--sec", args.sec ?? 30);
        const state = await pipeline.createFootage(
          {
            topic: args.topic?.trim() || "Short",
            lang: args.lang ?? "tr",
            targetSec: Math.round(sec),
            tier: BudgetTier.parse(args.tier ?? "economy"),
            ...limit(args.budget),
            aiClipRatio: 0,
            voiceId: args.voice,
            autoApprove: !args.manual,
            captions: !args.noCaptions,
            qa: !args.noQa,
            ...fonts,
            footage: { sources: [], narration: !args.noNarration, transcribe: !args.noTranscribe, texts: (args.overlay ?? []).map((t) => t.trim()).filter(Boolean) },
            width: 1080,
            height: 1920,
            fps: 30,
          },
          args.footage.map((path) => ({ name: path, path })),
        );
        console.log(state.id);
        return;
      }
      if (!args.topic) throw new Error("--topic gerekli");
      const minutes = positive("--minutes", args.minutes ?? 3);
      const clips = Number(args.clips ?? 0);
      if (!Number.isFinite(clips) || clips < 0 || clips > 1) throw new Error("--clips 0 ile 1 arasında olmalı");
      const { motionMode, ...look } = lookInput(args, clips);
      const sceneImages = args.sceneImage?.length ? await readSceneImages(store!, args.sceneImage.map(parseSceneImage), true) : undefined;
      const state = await pipeline.create({
        topic: args.topic,
        lang: args.lang ?? "tr",
        targetSec: Math.round(minutes * 60),
        tier: BudgetTier.parse(args.tier ?? "economy"),
        ...limit(args.budget),
        ...look,
        motionMode,
        styleHint: args.style,
        voiceId: args.voice,
        autoApprove: !args.manual,
        realism: !args.noRealism,
        sideViews: args.sideViews === true,
        ...(args.world === true && motionMode === "vector" ? { world: true } : {}),
        reverseViews: !args.noReverseViews,
        setDressing: !args.noSetDressing,
        captions: !args.noCaptions,
        presenter: args.presenter?.trim() || undefined,
        bankCast: args.with ? args.with.split(",").map((s) => s.trim()).filter(Boolean) : undefined,
        cardCharacters: args.card ? args.card.split(",").map((s) => s.trim()).filter(Boolean) : undefined,
        ...(sceneImages ? { sceneImages } : {}),
        lineStyle: args.line ? LineStyle.parse(args.line) : undefined,
        ...fonts,
        series: args.series?.trim() || undefined,
        width: args.vertical ? 1080 : 1920,
        height: args.vertical ? 1920 : 1080,
        fps: 30,
      });
      for (const warning of store ? [await shakyCardWarning(store, { characterIds: state.input.cardCharacters }), await leftOutMascots(store, state.input)] : []) {
        if (warning) console.error(trText(warning));
      }
      console.log(state.id);
      return;
    }
    case "preview": {
      if (!id) throw new Error("bölüm kimliği gerekli");
      printSummary(await withUnknownRetry(args.retryUnknown === true, () => args.trial ? pipeline.motionTrial(id) : pipeline.previewConcept(id)));
      return;
    }
    case "approve": {
      if (!id || (args.gate !== "script" && args.gate !== "concept" && args.gate !== "preview")) throw new Error("Kullanım: episode approve <id> script|concept|preview");
      if (!store) throw new Error("depo gerekli");
      const gate = args.gate;
      const state = await new EpisodeRepo(store).update(id, (current) => approve(current, gate, args.seen));
      printSummary(state);
      return;
    }
    case "discard-change": {
      if (!id) throw new Error("Kullanım: episode discard-change <id>");
      if (!store) throw new Error("depo gerekli");
      printSummary(await discardChange(store, id));
      return;
    }
    case "approve-cost": {
      if (!id) throw new Error("Kullanım: episode approve-cost <id>");
      if (!store) throw new Error("depo gerekli");
      let asked: EpisodeState["costRequest"];
      let retry: string[] = [];
      await new EpisodeRepo(store).update(id, (state) => { asked = state.costRequest; retry = approveCost(state); });
      console.log(`Harcama onaylandı: ${askedText(asked!)}  →  pnpm ys ${retry.join(" ")}`);
      return;
    }
    case "select": {
      const [entityId, index] = (args.pick ?? "").split("=");
      if (!id || !entityId || index === undefined) throw new Error("Kullanım: episode select <id> <varlık>=<sıra>  (örn. c1=2)");
      if (!store) throw new Error("depo gerekli");
      const state = await new EpisodeRepo(store).update(id, (current) => selectCandidate(current, entityId, Number(index)));
      printSummary(state);
      return;
    }
    case "run": {
      if (!id) throw new Error("bölüm kimliği gerekli");
      // `--provider` (klip servisi) ve `--models` (rol → model) sürdürmeden önce bölümün kendi seçimine yazılır.
      if (args.provider || args.models) {
        if (!store) throw new Error("depo gerekli");
        let agentModels: unknown;
        try { agentModels = args.models ? JSON.parse(args.models) : undefined; } catch { throw new LocalizedError(msg("api.badJson")); }
        await applyModelChoice({ repo: new EpisodeRepo(store), providers: args.providers }, id, { providerId: args.provider, agentModels });
      }
      // Sonucu bilinmeyen (ücretlendirilmiş olabilecek) istek yalnız açıkça istenince yeniden gönderilir.
      const state = await withUnknownRetry(args.retryUnknown === true, () => withCliCancellation((signal) => pipeline.run(id, {
        signal,
        until: parseStage(args.until),
        from: parseStage(args.from),
        only: parseStage(args.only),
      })));
      printSummary(state);
      return;
    }
    case "show": {
      if (!id) throw new Error("bölüm kimliği gerekli");
      const state = await pipeline.load(id);
      // Silinmiş Short'un adayı "üretildi" görünmesin.
      if (store && state.youtube?.shorts) state.youtube.shorts = await liveShorts(store, state.youtube.shorts);
      printSummary(state);
      return;
    }
    default:
      throw new Error("Kullanım: episode new|run|show|preview|redraw|approve|approve-cost|discard-change|select|voice|use-voice|audit|shorts");
  }
}

/** `<galeri kimliği>=<not>`; not isteğe bağlıdır ve içinde "=" olabilir. */
function parseSceneImage(raw: string) {
  const [itemId, ...note] = raw.split("=");
  return { itemId: itemId!.trim(), ...(note.length ? { note: note.join("=") } : {}) };
}

/** `--budget` isteğe bağlıdır: verilmezse ücretli adımdan önce bir kez onay istenir. */
const limit = (raw: string | undefined) => (raw === undefined ? {} : { budgetUsd: positive("--budget", raw) });

/** `--look`, `--motion`, `--clips`, `--style-pack` ve `--motion-brief`i üretim girdisine çevirir; `--look` yoksa bugünkü ayarlar. */
function lookInput(args: EpisodeArgs, clips: number) {
  const motionMode = parseMotion(args.motion);
  const stylePack = parseStylePack(args.stylePack);
  const look = args.look === undefined ? undefined : VideoLook.options.find((l) => l === args.look);
  if (args.look !== undefined && !look) throw new Error(`--look ${VideoLook.options.join("|")}`);
  if (look === "realistic" && clashesWithRealistic(stylePack)) throw new LocalizedError(msg("api.video.lookStyle"));
  const input = look
    ? inputForLook(look, { motionMode, aiClipRatio: args.clips === undefined ? undefined : clips, stylePack, qa: !args.noQa })
    : { motionMode, aiClipRatio: clips, stylePack, qa: !args.noQa };
  const motionBrief = readMotionBrief(args.motionBrief, input.motionMode !== "vector");
  return { ...input, ...(motionBrief ? { motionBrief } : {}) };
}

function parseMotion(m: string | undefined): MotionMode | undefined {
  if (m === undefined) return undefined;
  if (m !== "animated" && m !== "mixed" && m !== "still" && m !== "vector") throw new Error("--motion animated|mixed|still|vector");
  return m;
}

/** Videodaki yer: d:ss ya da s:dd:ss. */
const clock = (ms: number) => {
  const sec = Math.round(ms / 1000);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = String(sec % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
};

/** Sorulan tutar; tamamı fiyat bildirmeyen servisteyse "$0" yazılmaz. */
const askedText = (request: NonNullable<EpisodeState["costRequest"]>) => askedLabel(request);

function printSummary(s: EpisodeState): void {
  console.log(`Bölüm:   ${s.id}`);
  console.log(`Konu:    ${s.input.topic} (${s.input.lang}, ${s.input.targetSec} sn, ${s.input.tier}, ${s.input.motionMode ?? "mixed"})`);
  if (s.story) console.log(`Başlık:  ${s.story.title}`);
  console.log(`Aşamalar: ${STAGES.map((st) => (s.done[st] ? `✓${st}` : `·${st}`)).join(" ")}`);
  if (s.waitingFor === "cost" && s.costRequest) {
    const { clips, clipUpperUsd } = s.costRequest;
    console.log(`⏸ Harcama onayı bekleniyor: ${clips ? `${clips.shots} çekim, ${clips.moving} hareketli, ` : ""}yaklaşık ${askedText(s.costRequest)}  →  pnpm ys episode approve-cost ${s.id}`);
    if (clipUpperUsd !== undefined) console.log(`  Hareketli çekimler bu tutarda yok, çekimler belli olunca ayrıca sorulur: en çok ${formatUsd(usd(clipUpperUsd))}`);
  }
  else if (s.waitingFor) {
    console.log(`⏸ Onay bekleniyor: ${s.waitingFor}  →  pnpm ys episode approve ${s.id} ${s.waitingFor}`);
    if (s.waitingFor === "script" || s.waitingFor === "concept" || s.waitingFor === "preview") console.log(`  Yalnız bu içeriği onaylamak için: --seen ${approvalDigest(s, s.waitingFor)}`);
  }
  if (s.keptDraft) console.log(`↩ Son çalışan taslak${s.keptDraft.rendered ? " ve videosu" : ""} saklı; değişiklikten vazgeçmek için  →  pnpm ys episode discard-change ${s.id}`);
  // Otomatik onaylı bölüm de barajı geçemeyen sahne varken render'da durur: hangi sahnelerin tuttuğu yazılır.
  const below = s.waitingFor === "preview" ? draftBelow(s) : [];
  if (below.length) {
    const scenes = below.map((b) => `${b.sceneId} (${b.worst === null ? "denetlenemedi" : `en kötü ${b.worst}/10`}${b.worst !== null && b.unreviewed ? `, ${b.unreviewed} kare denetlenemedi` : ""})`);
    console.log(`  ${DRAFT_REVIEW.passAtLeast} barajını geçemeyen sahneler: ${scenes.join(", ")}`);
  }
  if (s.cast) {
    for (const e of [...s.cast.characters, ...s.cast.locations]) {
      const n = s.concept?.candidates[e.id]?.length ?? 0;
      const sel = s.concept?.selected[e.id];
      const idx = sel ? s.concept!.candidates[e.id]!.findIndex((c) => c.key === sel.key) : -1;
      console.log(`  ${e.id} ${e.name}: ${n} aday${idx >= 0 ? `, seçili #${idx}` : ""}`);
    }
  }
  if (s.input.motionBrief) console.log(`Hareket notu: ${s.input.motionBrief}${s.shotPlan?.motionReason ? `  →  ${s.shotPlan.motionReason}` : ""}`);
  if (s.input.sceneImages) console.log(`Hazır resim: ${s.input.sceneImages.length}${s.shotImages ? `  →  ${Object.keys(s.shotImages).join(", ")}` : ""}`);
  if (s.shots) console.log(`Çekim:   ${s.shots.length} (${Object.keys(s.keyframes ?? {}).length} keyframe, ${Object.keys(s.clips ?? {}).length} klip)`);
  const report = s.youtube?.report;
  if (report) {
    console.log(`Analiz:  ${report.scenes.length} sahne, ${report.cuts.length} kesim önerisi, ${report.candidates.length} Short adayı`);
    for (const c of report.candidates) {
      const parts = c.segments.map((p) => `${clock(p.fromMs)}–${clock(p.toMs)}`).join(", ");
      const made = s.youtube!.shorts?.find((x) => x.candidate === c.id)?.episodeId;
      console.log(`  ${c.id} [${c.score}/10] ${c.title} (${Math.round(c.durationMs / 1000)} sn: ${parts})${made ? ` → ${made}` : ""}`);
    }
    if (report.candidates.length) console.log(`  Short üret: pnpm ys episode shorts ${s.id} --candidates ${report.candidates[0]!.id}`);
  }
  const film = s.motionTimed ?? s.motionFilm;
  if (film) {
    const sec = (film.scenes.reduce((n, x) => n + x.beats, 0) * 60) / film.bpm;
    console.log(`Film:    ${film.scenes.length} sahne, ${film.bpm} BPM, ${sec.toFixed(1)} sn; ritim: ${film.sections.map((x) => `${x.name} ${x.bars}`).join(" · ")}`);
    for (const x of film.scenes) console.log(`  ${x.id} ${x.beats} vuruş ${x.transition}/${x.camera}${x.illustrative ? " [temsili veri]" : ""}: ${describeScene(x)}`);
    for (const i of s.motionLint ?? []) console.log(`  ⚠ ${i.kind}${i.sceneId ? ` ${i.sceneId}` : ""} @${i.atSec}s: ${i.detail}`);
  }
  console.log(`Ajan maliyeti: $${s.agentCostUsd.toFixed(4)}`);
  if (s.render) console.log(`Video:   ${s.render.path}`);
}

/**
 * API'ye para ödemeden Remotion hattını uçtan uca dener: FFmpeg ile test görselleri ve ses üretir,
 * sahte bir senaryo/çekim planı kurar, timeline + render aşamalarını gerçek olarak çalıştırır.
 */
export async function renderDemo(pipeline: EpisodePipeline, store: AssetStore): Promise<void> {
  const tmp = await mkdtemp(join(tmpdir(), "ys-demo-"));
  try {
    const scenes = [
      { id: "s1", text: "Bir zamanlar, sisli bir ormanın derinliklerinde küçük bir tilki yaşardı." },
      { id: "s2", text: "Her sabah güneş doğarken, ağaçların arasından yeni bir macera ararken yola çıkardı." },
    ];
    const sources = ["testsrc2", "mandelbrot", "life=s=320x180:mold=10:ratio=0.5:death_color=#203040"];

    const keyframes: EpisodeState["keyframes"] = {};
    for (const [i, src] of sources.entries()) {
      const out = join(tmp, `kf${i}.png`);
      await run("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", `${src}`, "-frames:v", "1", "-vf", "scale=1920:1080", out]);
      const key = `demo/kf${i}.png`;
      await store.put(key, new Uint8Array(await readFile(out)), "image/png");
      keyframes[`shot${i}`] = { key, mimeType: "image/png" };
    }

    const voice: EpisodeState["voice"] = {};
    for (const [i, scene] of scenes.entries()) {
      const out = join(tmp, `v${i}.mp3`);
      const durationSec = 4 + i;
      await run("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", `sine=frequency=${330 + i * 110}:duration=${durationSec}`, "-q:a", "4", out]);
      const key = `demo/voice-${scene.id}.mp3`;
      await store.put(key, new Uint8Array(await readFile(out)), "audio/mpeg");
      const durationMs = durationSec * 1000;
      voice[scene.id] = { key, mimeType: "audio/mpeg", durationMs, words: estimateWordTimings(scene.text, durationMs), estimatedTiming: true };
    }

    const state = await pipeline.create({
      topic: "render demo",
      lang: "tr",
      targetSec: 10,
      tier: "ultra",
      budgetUsd: 0,
      aiClipRatio: 0,
      width: 1920,
      height: 1080,
      fps: 30,
    });
    const s1End = 4000;
    const total = s1End + 400 + 5000 + 400;
    Object.assign(state, {
      script: {
        scenes: scenes.map((s) => ({ id: s.id, beatId: "b1", narration: s.text, visualIntent: "", emotion: "calm", location: "forest" })),
      },
      voice,
      shots: [
        { id: "shot0", sceneId: "s1", kind: "still_motion", startMs: 0, endMs: 2200, description: "", imagePrompt: "", motionPrompt: "", camera: "push_in" },
        { id: "shot1", sceneId: "s1", kind: "still_motion", startMs: 2200, endMs: s1End + 400, description: "", imagePrompt: "", motionPrompt: "", camera: "pan_right" },
        { id: "shot2", sceneId: "s2", kind: "still_motion", startMs: s1End + 400, endMs: total, description: "", imagePrompt: "", motionPrompt: "", camera: "pull_out" },
      ],
      keyframes,
      clips: {},
    } satisfies Partial<EpisodeState>);
    // Kadro/konsept boş ve onaylı: API'siz demo hiçbir ajan ya da görsel çağrısı yapmadan render'a gider.
    Object.assign(state, { cast: { characters: [], locations: [] }, concept: { candidates: {}, selected: {} } });
    state.approvals = { script: "demo", concept: "demo" };
    for (const st of ["style", "story", "script", "cast", "concept", "voice", "shots", "keyframes", "clips"] as const) state.done[st] = "demo";
    await pipeline.save(state);

    printSummary(await pipeline.run(state.id, { until: "render" }));
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

function parseStylePack(v: string | undefined): string {
  if (!v) return STYLE_AUTO;
  if (v === STYLE_AUTO || v === STYLE_CUSTOM || STYLE_PACK_IDS.includes(v)) return v;
  throw new Error(`--style-pack auto|custom|${STYLE_PACK_IDS.join("|")}`);
}

/** Sayı bayrağı: "2,5" ya da "$5" gibi girdiler NaN olup bütçe tavanını kaldırıyordu. */
export function positive(flag: string, v: string | number): number {
  const n = Number(typeof v === "string" ? v.replace(",", ".") : v);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`${flag} pozitif bir sayı olmalı (ör. 2.5)`);
  return n;
}
