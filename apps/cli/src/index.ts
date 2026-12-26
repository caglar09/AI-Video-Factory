import type { AssetStore } from "@ys/storage";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import {
  type CostApproval,
  AgentModelOverrides,
  BudgetTier,
  Capability,
  CharacterWorkInput,
  GameAssetInput as GameAssetInputSchema,
  Model3dWorkInput,
  NewCharacter,
  parseGameAssetProductionInput,
  parsePhotoWorkInput,
  PhotoWorkInput,
  Quality,
  setRuntimeEnv,
  STYLE_PACKS,
  formatUsd,
  trText,
  usd,
  askedLabel, markUnpriced,
  spendLabel,
  UNPRICED_LABEL,
} from "@ys/core";
import { createDb, DbCostLedger } from "@ys/db";
import {
  createProvidersFromEnv,
  JsonlLedger,
  MediaGateway,
  type AspectRatio,
  type CostLedger,
  type GenerationRequest,
  type RefInput,
  type RunOptions,
  unpricedCalls,
  CostApprovalRequiredError,
  withUnknownRetry,
} from "@ys/media-gateway";
import { backfillLibraryIdentities, curateLessons, EpisodePipeline, listLibraryCharacters, loadLessons, saveLessons } from "@ys/pipeline";
import { approveWorkCost, EpisodeRepo, episodeSpendLimits, withCliCancellation } from "@ys/pipeline/service";
import { acquireLockForKey, applyCharacterWorkAction, characterWorkRunning, CharacterRepository, CharacterWorkModule, type CharacterWorkAction, createMediaRouting, listCustomStyles, GameAssetWorkModule, jobLog, loadDotenvInto, Model3dWorkModule, PhotoWorkModule, ProjectRepo, reopenGameAssetItems, resolveEffectiveEnv, runWork, shakyCardWarning } from "@ys/pipeline/light";
import { createStoreFromEnv } from "@ys/storage";
import { isLocalizedError, LocalizedError, msg } from "@ys/core/messages";
import { seriesCommand } from "./series.ts";
import { dialogueCommand } from "./dialogue.ts";
import { bankCommand } from "./bank.ts";
import { samplesCommand } from "./styles.ts";
import { episodeCommand, positive, renderDemo } from "./episode.ts";
import { surviveBrokenPipe } from "./pipes.ts";
import { doctorCommand } from "./doctor.ts";
import { skillsCommand } from "./skills.ts";
import { avfSkillsCommand } from "./avf-skills.ts";
import { photoAgentDependencies } from "./photo-agent.ts";
import { characterAgentDependencies } from "./character-agent.ts";
import { model3dAgentDependencies } from "./model3d-agent.ts";
import { backupCommand, projectCommand } from "./project.ts";

const LEDGER_FILE = ".data/ledger.jsonl";
const WORK_DIR = ".data/episodes";
const BACKUP_DIR = ".data/backups";

const HELP = `AI Video Factory CLI

Kullanım: pnpm ys <komut> [seçenekler]

Komutlar:
  providers                         Etkin ve atlanan sağlayıcıları listeler
  log <id> [--errors]                İşin veya videonun redakte deneme kaydı (JSON)
  doctor [--json] [--check-local]    Yerel araçları ve ayarları inceler; üretim yapmaz
  backup                            Kayıtları .data/backups altına tar.gz yedekler (secrets.json, .env ve medya alınmaz)
  project list                      Projeler
  project link|unlink <proje> [--work id]... [--item id]... [--character id]
                                    İşi, çıktıyı ya da karakteri projeye ekler/çıkarır; dosya silinmez
  project delete <proje> --mode keep|with-works
                                    keep: üretimler projesize geçer; with-works: başka projede ve karakterde olmayanlar kalıcı silinir
  skills [list]                     Kodlama oturumları için 3D skill'leri ve MCP sunucusunun durumu
  skills install [araç...]          Eksikleri ~/.claude'a kurar (tüm projeler; Claude Code, ücretsiz). Ayrıntı: docs/3D_REFERENCES.md
  skills avf [list|install] [--agent claude,codex,opencode,antigravity|all] [--project] [--dir yol]
                                    Bu uygulamanın kendi skills/ klasörünü seçilen ajanların skill dizinine kurar (ücretsiz)
  plan   --cap <yetenek> [--ref yol]...  Para harcamadan router sıralamasını gösterir
  image  --prompt "..." [--ref yol]...
  photo new <proje> --prompt "..." [--budget <USD>] [--dry-run] [--mode variations|batch] [--count 3] [--batch-prompt "..."]... [--character id] [--ref itemId]... [--custom-style-id id]
  character list | create --name "..." --desc "..." | new <proje> --character <id> [--budget <USD>] [--slot id]... [--custom-style-id id] [--photo-look drawing|realistic] | run <proje> <iş>
                                    --slot verilirse adım adım: iki ana resim adayı, sonra yalnız seçilen kutular, sonra onay
                                    Çizim karakterinde --photo-look şart: fotoğraf görünümünü resim servisi üretir (ücretli olabilir)
  character edit <karakter> [--name "..."] [--desc "..."]  Adı ve tarifi değiştirir (çizilmiş görseller kalır)
  character select <proje> <iş> --item <aday>       Ana resmi seçer (önden görünüm)
  character views <proje> <iş> --slot right --slot back...  Yalnız seçilen kutuları çizer
  character redraw <proje> <iş> [--slot id]... [--note "..."]  Kutuyu yeniden çizer (eski resim galeride kalır);
                                    --slot yoksa iki yeni ana resim adayı çizer
  character add-view <proje> <iş> --label "at üstünde" [--desc "profilden"]  Özel görünüm ekler ve çizer
  character accept <proje> <iş> --slot id           Kusurlu görünümü olduğu gibi kabul eder
  character run <proje> <iş> [--retry-unknown]      Karakter işini sürdürür; sonucu bilinmeyen ücretli çizim
                                    yalnız --retry-unknown ile yeniden gönderilir
  character approve <proje> <iş>                    Kartı onaylar (eksik setle de; önden görünüm şart)
  photo run <proje> <iş> [--retry-unknown]  Stüdyo işi veya önceden oluşturulan fotoğraf işini sürdürür
  episode run|preview <id> --retry-unknown  Sonucu bilinmeyen ücretli isteği yeniden gönderir
  model3d new <proje> --prompt "..." [--style-pack <id> | --custom-style-id id] [--approve]
  model3d run|approve <proje> <iş>    3D model işini sürdürür veya önizleme kapısını onaylar
  game-asset new <proje> --asset-name "iksir" --style "piksel sanat" | --custom-style-id id [--max-cost-usd 2] [--count 30] [--dry-run]
  game-asset run <proje> <iş> [--retry-item 0]  Oyun varlığı işini sürdürür; belirsiz öğeler yalnız açık seçilince denenir
  game-asset export <proje> <iş> [--output-dir atlas-klasörü]  Onaylı atlas dosyalarını yerel diske indirir
  video  --image yol --prompt "..." [--last yol] [--duration 5]
  tts    --text "..." [--voice id] [--lang tr]
  sfx    --prompt "..." [--duration 3]
  music  --prompt "..." [--duration 60]
  cost   [--episode id]             Maliyet defteri özeti
  version                           Çalışan sürüm
  styles [--custom]                 Hazır veya kaydedilmiş kendi stillerin
  styles samples [stil...]         Video aracının stil önizlemeleri: videolardan alınır, eksikler çizilir
                                    (Claude + kapı, stil başına ~$0.2–0.3; tamamlanmış stil atlanır)
  library [--backfill]              Kütüphanedeki karakterler; --backfill eski videolardan kimlik yazar (ücretsiz)
  bank [list]                       Çizgi görünümü olan karakterler (videolarda ve bankada çizilen onaylı karakterler)
  bank import <dosya.svg> --name ".." --desc ".." --pack <stil> [--line ..] [--role ..] [--height 1.7]
              [--voice-service <servis> --lang-voice tr=<kimlik>]...: hazır iskeletli çizimi kalite kapısından alır
  bank voice <kimlik> --lang <dil> (--voice-service <servis> [--voice <kimlik>] | --remove)
  bank add --name "..." --desc "..." --pack <stil> [--line ...] [--role "sunucu"] [--reference "..."]
  bank fix <çizim> [--note "..."]   Kapıdan geçemeyen çizimi son denemesinden, notla yeniden çizer
                                    Konudan bağımsız karakter çizer ve kapıdan geçirir (Claude, ~$0.15–0.35)
  bank mascot <kimlik> --series "Seri" [--remove]   Serinin maskotu: serinin her bölümüne kendiliğinden girer
  dialogue write|revise --file istek.json [--note "istek"] [--lang tr] [--sec 30] [--series id]
                                    Diyalog önerisi JSON çıktısı (episode new --dialogue ile kullanılır)
  series [list]                     Kayıtlı seri kurulumları (kadro, sesler, görünüm, dil, en boy, mekân)
  series show <seri>                kurulum, kadro (çıkarılanlarla) ve bölümler; <seri> ad ya da kimlik
  series new --file kurulum.json    {"name":"..","cast":[{"characterId":"<banka kimliği>","name":"..",
                                    "voices":{"tr":{"providerId":"..","voiceId":".."}}}],"lang":"tr","aspect":"9:16",
                                    "setting":"..","captions":true,"format":{"tempo":"normal|relaxed|brisk"}}
  series edit <seri> --file d.json  yalnız verilen alanlar değişir; listede olmayan oyuncu pasif olur, sesi saklanır
  series delete <seri>              yalnız kurulum kaydı silinir; bölümler ve karakterler kalır

  episode new --topic "..." [--lang tr] [--minutes 3] [--tier economy] [--budget 10]
              [--clips 0.2] [--style "..."] [--voice id] [--vertical]
  episode new --footage a.mp4 --footage b.jpg [--sec 30] [--topic "kısa bilgi"] [--overlay "yazı"]...
              [--no-narration] [--no-transcribe] [--no-qa: kadraj denetimi kapalı] [--voice id] [--lang tr]
                                    Kendi videonla resimlerinden dikey Short (15–180 sn): AI kurgu, anlatım,
                                    konuşma dökümü (ElevenLabs Scribe), altyazı, ekran yazıları, müzik, efekt
  episode new --youtube <adres> [--count 6] [--min 20] [--max 60] [--lang tr] [--no-transcribe]
                                    YouTube videosunu indirir (yt-dlp), sahne sahne analiz eder; kesilecek yerler ve
                                    Short adayları (episode run <id> ile çalışır; model: Stüdyo → Ayarlar → Görev modelleri, ACP de olur)
  episode new --dialogue diyalog.json [--topic ".."] [--lang tr] [--vertical] [--budget 10] [--manual]
                                    hazır diyalog: {"speakers":[{"name":"..","character":"<banka kimliği>",
                                    "voice":{"providerId":"..","voiceId":".."}}],"lines":[{"speaker":"..","text":"..","note":".."}]}
                                    isteğe bağlı "elements": [{"text":"..","kind":"card","scene":"s1","line":"l1"}] (videoda aynen görünür)
                                    (1-4 konuşan; replikler aynen kullanılır; voice yoksa karakterin o dildeki varsayılan sesi)
                                    --series <kayıtlı seri>: kadro, ses ve ayarlar kurulumdan kopyalanır; "speakers" gerekmez
  episode new --film --topic "brif" [--sec 30] [--vertical] [--color "#ff4f1f"]... [--asset logo.png]... [--narration]
              [--voice id] [--lang tr] [--no-qa: kare denetimi kapalı]
                                    Hareketli grafik filmi (10–180 sn): insan figürü ve çizim yok; kinetik yazı, veri,
                                    diyagram, kart montajı, parçacık alanı, 3D nesne; vuruşa oturan müzik ve efekt
                                    (yönetmen ajanı tek çağrı; anlatım yalnız --narration ile, TTS ücretli)
  episode shorts <id> --candidates c1,c2 [--review: kurguyu Stüdyo'da düzenleyip onayla] [--no-music]
                                    Analizin adaylarından dikey Short bölümleri (incelemesizse hemen üretilir)
  episode run <id> [--until <aşama>] [--from <aşama>] [--only <aşama>]
              aşamalar: style story script voice shots keyframes clips timeline render
                                    [--provider <klip servisi>] [--models <rol→model JSON>]: bölüme yazılır, sonra sürer
  episode show <id>
  episode voice <id> <ses servisi|auto> [--voice <ses kimliği>] [--speaker <konuşan>: diyalogda] [--copy]
                                    videonun sesini değiştirir (servisler: ys providers): çekim planı ve çizimler durur,
                                    zamanlar yeni sese uyar; video yerinde değişir, --copy ayrı kopya açar
  episode redraw <id> --shots s1-sh1,s2-sh1 [--note "..." | --moving on|off]
                                    seçilen çekimleri yeniden çizer (not: Animasyon/Gerçekçi, en çok 300 karakter) ya da
                                    çizmeden hareketli/sabit yapar; ardından üretim sürer (yeni resim ve klip ücretli olabilir)
  episode rewrite-script <id> [--note "..."]
                                    kaynaklarla yalnız senaryoyu yeniden yaz (Claude kullanımı); --note ile mevcut
                                    senaryodan başlar ve notu uygular, onaylar yeniden açılır
  episode set-lang <id> <dil>       dili değiştir (tr, en, es, pt-BR, de, fr, ar, hi, ja, id): hikâye kalır, senaryo yeni
                                    dilde yazılır ve senaryo onayında durur; elle anlatım düzeltmeleri gider;
                                    senaryo onaylandıktan sonra dil değişmez
  episode approve <id> script|concept|preview [--seen <özet>]
  episode approve-cost <id>          sınırsız bölümde sorulan ücretli tutarı onaylar
  episode discard-change <id>        uygulanmamış değişiklikten vazgeçer: son çalışan taslağa döner (üretim başlatmaz)
  episode use-voice <id> <sürüm>     o sürümdeki hazır sese geçer (ücretsiz; render başlamaz)
  episode versions <id>              sürümleri ve hazır sesleri listeler
  episode restore-version|pin-version|unpin-version <id> <sürüm>
  photo|character|game-asset approve-cost <proje> <iş>
  episode select <id> <varlık>=<sıra>      örn. c1=2 (konsept adayı seç)
  episode preview <id> [--trial]    seçilen referanslarla deneme kareleri (--trial: tek deneme klibi)
  episode redraw-cast <id> <kadro kimliği> [--note "..."]   yalnız o kişiyi, yeri ya da eşyayı yeniden çizer
  episode add-cast <id> person|place|thing --name "..." --desc "..."   eksik kişi, yer ya da eşya ekler
  episode add-cast <id> character --character <kimlik kartlı karakter ya da kütüphane anahtarı>
  episode audit <id>                mevcut videoyu ücretsiz denetle (yeniden render yok)
    episode audit-voice <id>          mevcut konuşma kayıtlarını müzikten bağımsız denetle
  episode compare-style <id>        mevcut videoyu kaydedilmiş referansla karşılaştır
              new için: [--motion animated|mixed|still|vector] [--manual: onaylarda dur] [--no-qa: kare kontrolü kapalı] [--no-realism: gerçeklik denetimi kapalı] [--side-views: yürüyen karakterlere yan görünüş] [--world: 3D sahne, vektör modunda; karakterler 3D figür, kamera hareketli] [--no-reverse-views: odalara ters açı çizilmez] [--no-set-dressing: odalara set eşyası konmaz] [--no-captions: altyazı videoya gömülmez, yalnız .srt] [--line outline|flat|sketch|ink]
              [--heading-font <ad> --caption-font <ad> --caption-look plain|bold]  yazı tipleri (Google Fonts kataloğundan; verilmezse planlayıcı seçer; --footage ve --film ile de)
              [--series "Seri adı"] [--style-pack auto|custom|<stil>]  (stiller: pnpm ys styles)
              [--look animation|drawing|realistic]  hareket, stil ve kare denetiminin varsayılanı (Animasyon: önemli anlar, Çizgi: vektör, Gerçekçi: her çekim hareketli); --motion verilirse o kazanır
              [--motion-brief "yalnız yolculuk sahneleri hareketli olsun"]  en çok 300 karakter, vektörde yok; ücretli klipten önce tutar ayrıca sorulur
              [--presenter <banka kimliği>] [--with <kimlik,kimlik>]  bankadan sunucu/karakter (vektör; bölüm onların stiline geçer)
              [--card <karakter,karakter>]      gerçekçi görünümü hazır ya da en az ön görünüşü olan taslak karakterler (gerçekçi modlar: still|mixed|animated; her karede kart görselleri referans)
              [--scene-image <galeri kimliği>[=nerede kullanılsın]]...   videoda olduğu gibi sahne olacak hazır resim, en çok 6
  render-demo                       API'siz yerel Remotion testi (FFmpeg görselleri)
  lessons [--curate]                Orkestratörün ders defteri; --curate benzer kuralları birleştirir (Claude çağırır, ~$0.01)

Ortak seçenekler:
  --tier ultra|economy|standard|premium   (varsayılan: economy)
  --quality draft|standard|hero           (varsayılan: standard)
  --aspect 16:9|9:16|1:1
  --episode <id>  --budget <usd>  --allow-unpriced <servis>  --no-cache  --no-local
  --provider <id>                         Sadece bu sağlayıcıyı kullan
`;

const MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".mp4": "video/mp4",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
};

async function loadRef(path: string, role: RefInput["role"]): Promise<RefInput> {
  const mimeType = MIME[extname(path).toLowerCase()];
  if (!mimeType) throw new Error(`Desteklenmeyen dosya türü: ${path}`);
  return { role, bytes: new Uint8Array(await readFile(path)), mimeType };
}

async function ensurePreviewApproved(repo: ProjectRepo, work: { projectId: string; id: string; kind: "model3d"; createdAt: string; input: Record<string, unknown>; done: Record<string, string>; approved: Record<string, string>; stats: Record<string, number> }, approve: boolean): Promise<void> {
  if (!approve) return;
  work.approved.preview ??= new Date().toISOString();
  await repo.saveWork(work);
}

/**
 * `--episode` ile verilen bölümün sınırı ya da onayı; bölüm okunamazsa boş (ücretli çağrı yapılmaz). `clips`: klip
 * çağrısı; hareket notlu bölümde klipler ayrıca onaylanmadıysa o da boştur.
 */
async function episodeLimits(store: AssetStore, episodeId: string | undefined, clips: boolean): Promise<ReturnType<typeof episodeSpendLimits>> {
  if (!episodeId) return {};
  const state = await new EpisodeRepo(store).load(episodeId).catch(() => undefined);
  return state ? episodeSpendLimits(state, clips) : {};
}

/** Sınır yazılmamış ücretli iş durduysa nasıl onaylanacağını söyler (JSON çıktısını bozmamak için stderr). */
function printCostWait(command: string, work: { projectId: string; id: string; waitingFor?: string; costRequest?: { usd: number; unknownProviders: string[] } }): void {
  if (work.waitingFor !== "cost" || !work.costRequest) return;
  console.error(`⏸ Harcama onayı bekleniyor: yaklaşık ${askedLabel(work.costRequest)}  →  pnpm ys ${command} approve-cost ${work.projectId} ${work.id}`);
}

function createLedger(): CostLedger {
  if (process.env.LEDGER === "db" && process.env.DATABASE_URL) {
    return new DbCostLedger(createDb(process.env.DATABASE_URL));
  }
  return new JsonlLedger(LEDGER_FILE);
}

async function main(): Promise<void> {
  const { dotenv, loadedKeys } = loadDotenvInto(".env", process.env);

  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      cap: { type: "string" },
      prompt: { type: "string" },
      negative: { type: "string" },
      text: { type: "string" },
      voice: { type: "string" },
      copy: { type: "boolean", default: false },
      lang: { type: "string" },
      image: { type: "string" },
      last: { type: "string" },
      ref: { type: "string", multiple: true },
      duration: { type: "string" },
      aspect: { type: "string" },
      seed: { type: "string" },
      tier: { type: "string", default: "economy" },
      quality: { type: "string", default: "standard" },
      episode: { type: "string" },
      budget: { type: "string" },
      "allow-unpriced": { type: "string" },
      provider: { type: "string" },
      "no-cache": { type: "boolean", default: false },
      "no-local": { type: "boolean", default: false },
      topic: { type: "string" },
      minutes: { type: "string" },
      clips: { type: "string" },
      style: { type: "string" },
      until: { type: "string" },
      from: { type: "string" },
      only: { type: "string" },
      motion: { type: "string" },
      look: { type: "string" },
      "motion-brief": { type: "string" },
      manual: { type: "boolean", default: false },
      "no-qa": { type: "boolean", default: false },
      "no-realism": { type: "boolean", default: false },
      "side-views": { type: "boolean", default: false },
      world: { type: "boolean", default: false },
      "no-captions": { type: "boolean", default: false },
      "no-reverse-views": { type: "boolean", default: false },
      "no-set-dressing": { type: "boolean", default: false },
      presenter: { type: "string" },
      with: { type: "string" },
      card: { type: "string" },
      "scene-image": { type: "string", multiple: true },
      name: { type: "string" },
      desc: { type: "string" },
      slot: { type: "string", multiple: true },
      note: { type: "string" },
      trial: { type: "boolean", default: false },
      seen: { type: "string" },
      shots: { type: "string" },
      moving: { type: "string" },
      label: { type: "string" },
      character: { type: "string" },
      distinctive: { type: "string", multiple: true },
      pack: { type: "string" },
      role: { type: "string" },
      reference: { type: "string" },
      "reference-images": { type: "string" },
      "example-images": { type: "string" },
      models: { type: "string" },
      "character-id": { type: "string" },
      remove: { type: "boolean", default: false },
      curate: { type: "boolean", default: false },
      line: { type: "string" },
      "heading-font": { type: "string" },
      "caption-font": { type: "string" },
      "caption-look": { type: "string" },
      "style-pack": { type: "string" },
      "custom-style-id": { type: "string" },
      "photo-look": { type: "string" },
      custom: { type: "boolean", default: false },
      series: { type: "string" },
      backfill: { type: "boolean", default: false },
      vertical: { type: "boolean", default: false },
      short: { type: "boolean", default: false },
      footage: { type: "string", multiple: true },
      sec: { type: "string" },
      overlay: { type: "string", multiple: true },
      "no-narration": { type: "boolean", default: false },
      "no-transcribe": { type: "boolean", default: false },
      youtube: { type: "string" },
      count: { type: "string" },
      mode: { type: "string" },
      work: { type: "string", multiple: true },
      item: { type: "string", multiple: true },
      size: { type: "string" },
      "batch-prompt": { type: "string", multiple: true },
      "asset-name": { type: "string", multiple: true },
      "asset-type": { type: "string" },
      "atlas-size": { type: "string" },
      padding: { type: "string" },
      extrude: { type: "string" },
      "output-dir": { type: "string" },
      agent: { type: "string" },
      project: { type: "boolean", default: false },
      dir: { type: "string" },
      "style-lock-id": { type: "string" },
      "background-color": { type: "string" },
      "max-cost-usd": { type: "string" },
      "retry-item": { type: "string", multiple: true },
      "retry-unknown": { type: "boolean" },
      "dry-run": { type: "boolean", default: false },
      "style-lock": { type: "boolean", default: false },
      improve: { type: "boolean", default: false },
      min: { type: "string" },
      max: { type: "string" },
      candidates: { type: "string" },
      review: { type: "boolean", default: false },
      "no-music": { type: "boolean", default: false },
      film: { type: "boolean", default: false },
      dialogue: { type: "string" },
      file: { type: "string" },
      speaker: { type: "string" },
      "voice-service": { type: "string" },
      "lang-voice": { type: "string", multiple: true },
      height: { type: "string" },
      color: { type: "string", multiple: true },
      asset: { type: "string", multiple: true },
      narration: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
      // "--version" seçenek olarak tanımlı değilse parseArgs "Unknown option" ile düşüyordu.
      version: { type: "boolean", default: false },
      json: { type: "boolean", default: false },
      errors: { type: "boolean", default: false },
      "check-local": { type: "boolean", default: false },
      approve: { type: "boolean", default: false },
    },
  });

  const command = values.version ? "version" : positionals[0];
  if (!command || values.help) {
    console.log(HELP);
    return;
  }

  if (command === "doctor") {
    const store = createStoreFromEnv(process.env);
    const effective = await resolveEffectiveEnv({
      store,
      rootDir: process.cwd(),
      baseEnv: process.env,
      dotenv,
      dotenvLoadedKeys: loadedKeys,
    });
    setRuntimeEnv(effective.env, undefined, { rootDir: process.cwd(), dotenv, dotenvLoadedKeys: loadedKeys });
    process.exitCode = await doctorCommand({ json: values.json, checkLocal: values["check-local"] });
    return;
  }

  if (command === "skills") {
    process.exitCode =
      positionals[1] === "avf"
        ? await avfSkillsCommand(positionals[2], { agent: values.agent, project: values.project, dir: values.dir })
        : await skillsCommand(positionals[1], positionals.slice(2));
    return;
  }

  if (command === "log") {
    const id = positionals[1];
    const result = id && await jobLog(createStoreFromEnv(process.env), id, undefined, values.errors);
    if (!result) throw new LocalizedError(msg("err.work.recordMissing"));
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  // Yedek ve proje komutları sağlayıcıları ve ayar çözümünü gerektirmez.
  if (command === "backup") {
    await backupCommand(createStoreFromEnv(process.env), BACKUP_DIR, (line) => console.log(line));
    return;
  }
  if (command === "project") {
    await projectCommand({ store: createStoreFromEnv(process.env), workDir: WORK_DIR, print: (line) => console.log(line) }, positionals[1], positionals[2], {
      mode: values.mode,
      work: values.work,
      item: values.item,
      character: values.character,
    });
    return;
  }

  const store = createStoreFromEnv(process.env);
  const effective = await resolveEffectiveEnv({
    store,
    rootDir: process.cwd(),
    baseEnv: process.env,
    dotenv,
    dotenvLoadedKeys: loadedKeys,
  });
  setRuntimeEnv(effective.env, undefined, { rootDir: process.cwd(), dotenv, dotenvLoadedKeys: loadedKeys });
  const { providers, skipped } = createProvidersFromEnv(effective.env, undefined, undefined, undefined, {
    providers: effective.openaiProviders,
    warnings: effective.openaiProviderWarnings,
  });
  const ledger = createLedger();

  if (command === "version") {
    const { version } = JSON.parse(await readFile("package.json", "utf8")) as { version?: string };
    console.log(`AI Video Factory v${version ?? "0.0.0"}`);
    return;
  }

  if (command === "library") {
    if (values.backfill) console.log(`${await backfillLibraryIdentities(store)} karaktere kimlik yazıldı`);
    for (const c of await listLibraryCharacters(store)) {
      console.log(`${c.id.slice(0, 8)}  ${c.name.padEnd(28)} ${(c.pack ?? "özel").padEnd(18)} ${c.lineStyle.padEnd(8)} ${c.episodes.length} bölüm`);
    }
    return;
  }

  if (command === "styles" && positionals[1] === "samples") {
    const log = (m: string) => console.error(m);
    const gateway = new MediaGateway({ providers, store, ledger, routing: createMediaRouting(store, providers), log: (m) => log(`  · ${m}`) });
    const pipeline = new EpisodePipeline({ gateway, store, ledger, workDir: WORK_DIR, log, agentDeps: { log } });
    return samplesCommand({ pipeline, print: (l) => console.log(l) }, positionals.slice(2));
  }

  if (command === "styles") {
    if (values.custom) {
      for (const style of await listCustomStyles(createStoreFromEnv(process.env))) console.log(`${style.id} ${style.recipe.name}`);
      return;
    }
    for (const p of STYLE_PACKS) console.log(`${p.id.padEnd(18)} ${p.name.tr} · ${p.lineStyle} · ${p.suits}`);
    return;
  }

  if (command === "providers") {
    console.log("Etkin sağlayıcılar:");
    for (const p of providers) {
      const price = p.price.unit === "free" ? "ücretsiz" : p.price.unit === "unknown" ? "fiyat bildirmiyor" : `$${p.price.usd} ${p.price.unit}`;
      console.log(`  ${p.id.padEnd(28)} q=${p.qualityPrior.toFixed(2)}  ${price.padEnd(26)} ${p.capabilities.join(", ")}`);
    }
    console.log("\nAtlananlar:");
    for (const s of skipped) console.log(`  ${trText(s)}`);
    return;
  }

  if (command === "cost") {
    if (!(ledger instanceof JsonlLedger)) {
      console.log(values.episode ? spendLabel(await ledger.spent(values.episode), unpricedCalls(await ledger.list(values.episode), values.episode)) : "--episode gerekli (LEDGER=db)");
      return;
    }
    const entries = (await ledger.all()).filter((e) => !values.episode || e.episodeId === values.episode);
    const byProvider = new Map<string, { n: number; micros: number; hits: number; unpriced: number }>();
    for (const e of entries) {
      const row = byProvider.get(e.providerId) ?? { n: 0, micros: 0, hits: 0, unpriced: 0 };
      row.n++;
      if (e.cacheHit) row.hits++;
      else {
        row.micros += e.estimateMicros;
        if (e.priceKnown === false) row.unpriced++;
      }
      byProvider.set(e.providerId, row);
    }
    let total = 0;
    let unpriced = 0;
    for (const [id, r] of byProvider) {
      total += r.micros;
      unpriced += r.unpriced;
      console.log(`  ${id.padEnd(28)} ${String(r.n).padStart(4)} çağrı  ${String(r.hits).padStart(4)} önbellek  ${spendLabel(r.micros, r.unpriced)}`);
    }
    console.log(`  ${"TOPLAM".padEnd(28)} ${spendLabel(total, unpriced)}`);
    return;
  }

  if (command === "lessons") {
    // Orkestratörün ders defteri: listele; --curate ile benzer kuralları birleştir (ucuz model, ~$0.01).
    const store = createStoreFromEnv(process.env);
    const book = await loadLessons(store);
    if (values.curate) {
      await curateLessons(book, {
        force: true,
        deps: { log: (m: string) => console.error(m) },
        onCall: async (target, res, before) => {
          await ledger.record({
          at: new Date().toISOString(),
          stage: "review",
          providerId: `claude:${res.model}`,
          capability: "llm",
          estimateMicros: usd(res.costUsd),
          cacheHit: false,
            requestHash: `lessons:${target}`,
            durationMs: res.durationMs,
          });
          console.error(`${target}: ${before} → ${res.data.rules.length} kural`);
        },
      });
      await saveLessons(store, book);
    }
    for (const target of ["director", "designer", "script"] as const) {
      console.log(`\n${target}:`);
      for (const l of book.lessons.filter((x) => x.target === target).sort((a, b) => b.count - a.count)) {
        console.log(`  [${l.count}] ${l.rule}`);
      }
    }
    return;
  }

  if (command === "dialogue") {
    await dialogueCommand({ store: createStoreFromEnv(process.env), ledger, print: (line) => console.log(line) }, positionals[1], values);
    return;
  }

  if (command === "series") {
    await seriesCommand({ store: createStoreFromEnv(process.env), providers, print: (line) => console.log(line) }, positionals[1], positionals[2], { file: values.file });
    return;
  }

  if (command === "bank") {
    const store = createStoreFromEnv(process.env);
    const log = (m: string) => console.error(m);
    const gateway = new MediaGateway({ providers, store, ledger, routing: createMediaRouting(store, providers), log: (m) => log(`  · ${m}`) });
    // --models: yalnız bu çizim için ajan modeli seçimi (JSON rol → model); Studio'nun karakter formu gönderir.
    let models: Record<string, string> | undefined;
    if (values.models) {
      let raw: unknown;
      try { raw = JSON.parse(values.models); } catch { throw new LocalizedError(msg("api.badJson")); }
      const parsed = AgentModelOverrides.safeParse(raw);
      if (!parsed.success) throw new LocalizedError(msg("api.badJson"));
      models = parsed.data;
    }
    const pipeline = new EpisodePipeline({ gateway, store, ledger, workDir: WORK_DIR, log, agentDeps: { log, ...(models ? { models } : {}) } });
    return bankCommand(
      { pipeline, store, providers, print: (l) => console.log(l) },
      positionals[1],
      positionals[2],
      {
        ...values,
        referenceImages: values["reference-images"],
        exampleImages: values["example-images"],
        characterId: values["character-id"],
        voiceService: values["voice-service"],
        langVoice: values["lang-voice"],
        agentModels: models,
      },
    );
  }

  if (command === "episode" || command === "render-demo") {
    const store = createStoreFromEnv(process.env);
    const log = (m: string) => console.error(m);
    const gateway = new MediaGateway({ providers, store, ledger, routing: createMediaRouting(store, providers), log: (m) => log(`  · ${m}`) });
    const pipeline = new EpisodePipeline({ gateway, store, ledger, workDir: WORK_DIR, log, agentDeps: { log } });
    if (command === "render-demo") return renderDemo(pipeline, store);
    return episodeCommand(pipeline, positionals[1], positionals[2], {
      ...values,
      providers,
      noQa: values["no-qa"],
      noRealism: values["no-realism"],
      sideViews: values["side-views"],
      noCaptions: values["no-captions"],
      noReverseViews: values["no-reverse-views"],
      noSetDressing: values["no-set-dressing"],
      noNarration: values["no-narration"],
      copy: values.copy,
      noTranscribe: values["no-transcribe"],
      noMusic: values["no-music"],
      headingFont: values["heading-font"],
      captionFont: values["caption-font"],
      captionLook: values["caption-look"],
      retryUnknown: values["retry-unknown"],
      seen: values.seen,
      stylePack: values["style-pack"],
      motionBrief: values["motion-brief"],
      sceneImage: values["scene-image"],
      gate: positionals[3],
      pick: positionals[3],
      value: positionals[3],
      minutes: values.minutes,
      lang: values.lang,
    }, store);
  }

  if (command === "model3d") {
    const store = createStoreFromEnv(process.env);
    const repo = new ProjectRepo(store);
    const runModel3d = async (projectId: string, workId: string | undefined, approveFlag: boolean) => {
      const state = workId ? await repo.getWork(projectId, workId) : null;
      if (workId && !state) throw new Error(`3D model işi bulunamadı: ${workId}`);
      if (state && state.kind !== "model3d") throw new Error("Bu iş 3D model işi değil");
      const input = Model3dWorkInput.parse(state?.input ?? { prompt: values.prompt, stylePackId: values["style-pack"], customStyleId: values["custom-style-id"] });
      const work = state ?? await repo.createWork(projectId, "model3d", input);
      await ensurePreviewApproved(repo, work as Parameters<typeof ensurePreviewApproved>[1], approveFlag);
      const agentDeps = await model3dAgentDependencies(store, ledger, work.id, console.error);
      const completed = await withCliCancellation((signal) => runWork(store, work, Model3dWorkModule({ store, ...agentDeps, log: console.error }), { from: values.from, signal }));
      console.log(JSON.stringify({ projectId, workId: completed.id, done: completed.done, waitingFor: completed.waitingFor, output: completed.input.model3dOutput }, null, 2));
    };
    const sub = positionals[1];
    if (sub === "run") {
      if (!positionals[2] || !positionals[3]) throw new Error("Kullanım: model3d run <proje> <iş>");
      await runModel3d(positionals[2], positionals[3], values.approve);
    } else if (sub === "approve") {
      if (!positionals[2] || !positionals[3]) throw new Error("Kullanım: model3d approve <proje> <iş>");
      await runModel3d(positionals[2], positionals[3], true);
    } else if (sub === "new") {
      if (!positionals[2]) throw new Error("Kullanım: model3d new <proje> --prompt ...");
      await runModel3d(positionals[2], undefined, values.approve);
    } else {
      throw new Error("Kullanım: model3d new <proje> ... | model3d run <proje> <iş> | model3d approve <proje> <iş>");
    }
    return;
  }

  const tier = BudgetTier.parse(values.tier);
  const quality = Quality.parse(values.quality);
  const durationSec = values.duration ? Number(values.duration) : undefined;
  const base = {
    quality,
    providerId: values.provider,
    prompt: values.prompt,
    negativePrompt: values.negative,
    aspectRatio: values.aspect as AspectRatio | undefined,
    seed: values.seed ? Number(values.seed) : undefined,
    durationSec,
  };

  let req: GenerationRequest;
  switch (command) {
    case "plan": {
      const refs = await Promise.all((values.ref ?? []).map((p) => loadRef(p, "character")));
      const cap = Capability.parse(values.cap);
      // Referans görselleri verildiğinde t2i seçilmiş olsa bile i2i_multiref olarak planla.
      req = { ...base, capability: refs.length && cap === "t2i" ? "i2i_multiref" : cap, text: values.text, voiceId: values.voice, ...(refs.length ? { refs } : {}) };
      break;
    }
    case "image": {
      const refs = await Promise.all((values.ref ?? []).map((p) => loadRef(p, "character")));
      req = { ...base, capability: refs.length ? "i2i_multiref" : "t2i", refs };
      break;
    }
    case "video": {
      if (!values.image) throw new Error("--image gerekli");
      const refs = [await loadRef(values.image, "first_frame")];
      if (values.last) refs.push(await loadRef(values.last, "last_frame"));
      req = { ...base, capability: values.last ? "first_last_frame" : "i2v", refs };
      break;
    }
    case "tts":
      if (!values.text) throw new Error("--text gerekli");
      req = { ...base, capability: "tts", text: values.text, voiceId: values.voice, language: values.lang };
      break;
    case "sfx":
      req = { ...base, capability: "sfx" };
      break;
    case "music":
      req = { ...base, capability: "music" };
      break;
    case "photo":
      req = { ...base, capability: "t2i" };
      break;
    case "character":
      req = { ...base, capability: "t2i" };
      break;
    case "game-asset":
      req = { ...base, capability: "t2i" };
      break;
    default:
      throw new Error(`Bilinmeyen komut: ${command}\n\n${HELP}`);
  }

  const routingStore = createStoreFromEnv(process.env);
  const gateway = new MediaGateway({
    providers,
    store: routingStore,
    routing: createMediaRouting(routingStore, providers),
    ledger,
    log: (m) => console.error(`· ${m}`),
  });

  if (positionals[1] === "approve-cost" && (command === "photo" || command === "character" || command === "game-asset")) {
    const [, , projectId, workId] = positionals;
    if (!projectId || !workId) throw new Error(`Kullanım: ${command} approve-cost <proje> <iş>`);
    const approved = await approveWorkCost(createStoreFromEnv(process.env), projectId, workId);
    const approval = approved.input.costApproval as CostApproval;
    console.log(`Harcama onaylandı: ${askedLabel({ usd: approval.usd, unknownProviders: approval.unpriced ?? [] })}  →  pnpm ys ${command} run ${projectId} ${workId}`);
    return;
  }

  if (command === "photo") {
    const store = createStoreFromEnv(process.env);
    const repo = new ProjectRepo(store);
    const mode = values.mode ?? "single";
    const runPhoto = async (projectId: string, workId?: string) => {
      const state = workId ? await repo.getWork(projectId, workId) : null;
      if (workId && !state) throw new Error(`Fotoğraf işi bulunamadı: ${workId}`);
      if (state && state.kind !== "photo") throw new Error("Bu iş fotoğraf işi değil");
      const input = parsePhotoWorkInput(state?.input ?? {
        mode,
        prompt: values.prompt,
        batchPrompts: values["batch-prompt"] ?? [],
        count: values.count ? Number(values.count) : undefined,
        aspectRatio: values.aspect,
        sizePreset: values.size,
        stylePackId: values["style-pack"],
        customStyleId: values["custom-style-id"],
        styleLock: values["style-lock"],
        improvePrompt: values.improve,
        tier: values.tier,
        quality: values.quality,
        providerId: values.provider,
        characterId: values.character,
        referenceItemIds: values.ref ?? [],
        budgetUsd: values.budget ? positive("--budget", values.budget) : undefined,
      });
      const warning = await shakyCardWarning(store, input);
      if (warning) console.error(trText(warning));
      if (!state && values["dry-run"]) {
        const hasRefs = Boolean(input.characterId || input.characterIds.length || input.referenceItemIds.length);
        const count = input.mode === "batch" ? input.batchPrompts.length : input.mode === "variations" ? input.count : 1;
        const refCount = new Set([...input.characterIds, ...(input.characterId ? [input.characterId] : [])]).size + input.referenceItemIds.length;
        const plan = gateway.plan(
          {
            capability: hasRefs ? "i2i_multiref" : "t2i",
            quality: input.quality,
            prompt: input.prompt || input.batchPrompts[0],
            aspectRatio: input.aspectRatio,
            ...(hasRefs ? { refs: Array.from({ length: Math.max(1, refCount) }, () => ({ role: "character" as const, bytes: new Uint8Array(), mimeType: "image/png" })) } : {}),
          },
          { tier: input.tier, useLocal: !values["no-local"], allow: input.providerId ? [input.providerId] : undefined },
        );
        console.log(JSON.stringify({ projectId, count, capability: hasRefs ? "i2i_multiref" : "t2i", estimateMicroUsd: plan[0] && plan[0].adapter.price?.unit !== "unknown" ? plan[0].estimateMicros * count : null, ...(plan[0]?.adapter.price?.unit === "unknown" ? { priceKnown: false, price: UNPRICED_LABEL.tr } : {}), providers: plan.map(({ adapter, estimateMicros }) => ({ id: adapter.id, perItemMicroUsd: adapter.price?.unit === "unknown" ? null : estimateMicros })) }, null, 2));
        return;
      }
      const work = state ?? await repo.createWork(projectId, "photo", input);
      const agentDeps = await photoAgentDependencies(store, ledger, work.id, console.error);
      const qualityDeps = await characterAgentDependencies(store, ledger, work.id, console.error);
      const completed = await withUnknownRetry(values["retry-unknown"] === true, () => withCliCancellation((signal) => runWork(store, work, PhotoWorkModule({
        store,
        gateway,
        ...agentDeps,
        onQualityResult: qualityDeps.onAgentResult,
        onQualityFailure: qualityDeps.onAgentFailure,
      }), { from: values.from, signal })));
      console.log(JSON.stringify({ projectId, workId: completed.id, done: completed.done, waitingFor: completed.waitingFor, costRequest: markUnpriced(completed.costRequest), outputs: markUnpriced(completed.input.photoOutputs) }, null, 2));
      printCostWait("photo", completed);
    };
    if (positionals[1] === "run") {
      if (!positionals[2] || !positionals[3]) throw new Error("Kullanım: photo run <proje> <iş>");
      await runPhoto(positionals[2], positionals[3]);
    } else if (positionals[1] === "new") {
      if (!positionals[2]) throw new Error("Kullanım: photo new <proje> --prompt ...");
      await runPhoto(positionals[2]);
    } else throw new Error("Kullanım: photo new <proje> ... | photo run <proje> <iş>");
    return;
  }

  if (command === "game-asset") {
    const store = createStoreFromEnv(process.env);
    const repo = new ProjectRepo(store);
    const makeInput = (projectId: string) => {
      return parseGameAssetProductionInput(GameAssetInputSchema.parse({
      projectId,
      assetType: values["asset-type"] ?? "icon",
      names: values["asset-name"],
      description: values.desc ?? "",
      count: values.count ? Number(values.count) : undefined,
      styleLockId: values["style-lock-id"],
      customStyleId: values["custom-style-id"],
      styleDescription: values.style,
      characterId: values.character,
      negativePrompt: values.negative ?? "",
      providerId: values.provider,
      size: values.size ? Number(values.size) : undefined,
      backgroundColor: values["background-color"] ?? "#ff00ff",
      atlasSize: values["atlas-size"] ? Number(values["atlas-size"]) : undefined,
      padding: values.padding ? Number(values.padding) : undefined,
      extrude: values.extrude ? Number(values.extrude) : undefined,
      maxCostMicroUsd: values["max-cost-usd"] ? usd(positive("--max-cost-usd", values["max-cost-usd"])) : undefined,
    }));
    };
    const run = async (projectId: string, workId?: string, only?: "atlas" | "export", quiet = false) => {
      const existing = workId ? await repo.getWork(projectId, workId) : null;
      if (workId && (!existing || existing.kind !== "game-asset")) throw new Error(`Oyun varlığı işi bulunamadı: ${workId}`);
      const input = existing ? parseGameAssetProductionInput(existing.input) : makeInput(projectId);
      // Atlas ve dışa aktarma görsel üretmez: uyarı yalnız üretimde.
      const warning = only ? undefined : await shakyCardWarning(store, input);
      if (warning) console.error(trText(warning));
      const gateway = new MediaGateway({ providers, store, ledger, routing: createMediaRouting(store, providers), log: (m) => console.error(`· ${m}`) });
      if (!existing && values["dry-run"]) {
        const hasRefs = Boolean(input.characterId || input.characterIds.length);
        const plan = gateway.plan({ capability: hasRefs ? "i2i_multiref" : "t2i", quality: "standard", ...(input.providerId ? { providerId: input.providerId } : {}), prompt: input.description }, { tier: "economy", useLocal: true, allow: input.providerId ? [input.providerId] : undefined });
        console.log(JSON.stringify({ projectId, count: input.count, assetType: input.assetType, styleLockId: input.styleLockId, styleDescription: input.styleDescription, maxCostMicroUsd: input.maxCostMicroUsd, estimateMicroUsd: plan[0] && plan[0].adapter.price?.unit !== "unknown" ? plan[0].estimateMicros * input.count : null, ...(plan[0]?.adapter.price?.unit === "unknown" ? { priceKnown: false, price: UNPRICED_LABEL.tr } : {}), providers: plan.map(({ adapter, estimateMicros }) => ({ id: adapter.id, perItemMicroUsd: adapter.price?.unit === "unknown" ? null : estimateMicros })) }, null, 2));
        return;
      }
      const state = existing ?? await repo.createWork(projectId, "game-asset", input);
      const retryItems = values["retry-item"]?.map((index) => {
        const parsed = Number(index);
        if (!Number.isInteger(parsed) || parsed < 0) throw new Error("--retry-item sıfır veya daha büyük bir öğe indeksi olmalı");
        if (parsed >= input.count) throw new LocalizedError(msg("err.gameAsset.retryItems"));
        return parsed;
      });
      // İnceleme bekleyen işte `--retry-item` o öğeleri yeniden çizer.
      if (retryItems?.length && !only) await reopenGameAssetItems(store, projectId, state.id, retryItems);
      const completed = await withCliCancellation((signal) => runWork(store, state, GameAssetWorkModule({ store, gateway, retryItems }), { only, from: only ? undefined : values.from, signal }));
      if (!quiet) console.log(JSON.stringify({ projectId, workId: completed.id, done: completed.done, waitingFor: completed.waitingFor, costRequest: markUnpriced(completed.costRequest), items: markUnpriced(completed.items), paidImageCostMicroUsd: completed.items?.some((item) => item.priceKnown === false) && !completed.paidImageCostMicroUsd ? null : completed.paidImageCostMicroUsd }, null, 2));
      printCostWait("game-asset", completed);
      return completed;
    };
    if (positionals[1] === "new" && positionals[2]) await run(positionals[2]);
    else if ((positionals[1] === "run" || positionals[1] === "export") && positionals[2] && positionals[3]) {
      const exporting = positionals[1] === "export";
      const completed = (await run(positionals[2], positionals[3], exporting ? "atlas" : undefined, exporting))!;
      switch (positionals[1]) {
        case "export": {
          if (!completed.done.atlas || typeof completed.input.atlasId !== "string") throw new LocalizedError(msg("err.gameAsset.atlasApproval"));
          const exported = (await run(positionals[2], positionals[3], "export", true))!;
          const directory = resolve(values["output-dir"] ?? `atlas-${exported.input.atlasId}`);
          await mkdir(directory, { recursive: true });
          const files = [["manifest.json", exported.input.atlasManifestKey], ["sheet.png", exported.input.atlasSheetKey], ["preview.png", exported.input.atlasPreviewKey]] as const;
          for (const [name, key] of files) {
            if (typeof key !== "string") throw new LocalizedError(msg("err.gameAsset.atlasMissing"));
            const bytes = await store.get(key);
            if (!bytes) throw new LocalizedError(msg("err.gameAsset.atlasMissing"));
            await writeFile(join(directory, name), bytes);
          }
          console.log(JSON.stringify({ atlasId: exported.input.atlasId, downloads: files.map(([name]) => join(directory, name)) }, null, 2));
          break;
        }
        case "run": break;
      }
    }
    else throw new Error("Kullanım: game-asset new <proje> --asset-name ... --style ... [--max-cost-usd ...] [--dry-run] | game-asset run <proje> <iş> [--retry-item n] | game-asset export <proje> <iş> [--output-dir atlas-klasörü]");
    return;
  }

  if (command === "character") {
    const store = createStoreFromEnv(process.env);
    const repo = new ProjectRepo(store);
    const characters = new CharacterRepository(store);
    if (positionals[1] === "list") {
      console.log(JSON.stringify(await characters.list(), null, 2));
      return;
    }
    if (positionals[1] === "create") {
      const character = await characters.create(NewCharacter.parse({ name: values.name, description: values.desc, distinctive: values.distinctive ?? [] }));
      console.log(JSON.stringify(character, null, 2));
      return;
    }
    if (positionals[1] === "edit") {
      if (!positionals[2] || (values.name === undefined && values.desc === undefined)) throw new Error("Kullanım: character edit <karakter> [--name \"...\"] [--desc \"...\"]");
      const character = await characters.update(positionals[2], { ...(values.name === undefined ? {} : { name: values.name }), ...(values.desc === undefined ? {} : { description: values.desc }) });
      console.log(JSON.stringify(character, null, 2));
      return;
    }
    const runCharacter = async (projectId: string, workId?: string) => {
      const state = workId ? await repo.getWork(projectId, workId) : null;
      if (workId && (!state || state.kind !== "character")) throw new Error(`Karakter işi bulunamadı: ${workId}`);
      const input = state ? CharacterWorkInput.parse(state.input) : CharacterWorkInput.parse({ characterId: values.character, customStyleId: values["custom-style-id"], budgetUsd: values.budget ? positive("--budget", values.budget) : undefined, tier: values.tier, providerId: values.provider, photoLook: values["photo-look"], ...(values.slot ? { slots: values.slot } : {}) });
      // Denetim ile iş kilidi ayrı adımlardı: aynı anda verilen iki komut ikisi de denetimi geçebiliyordu. Karakter başına
      // bir çalıştırma kilidi önce alınır, iş bitince (hata olsa da) bırakılır. Stüdyo/MCP'nin `job-start.lock` dosyası kullanılmaz.
      const characterId = input.characterId;
      const release = await acquireLockForKey(store, `character-${characterId}`, `characters/${characterId}/run.lock`).catch((error: unknown) => {
        // Depo okuma hatası gibi LocalizedError olmayan durumlar testte üretilemez; olduğu gibi yükselir.
        /* v8 ignore next */
        const key = isLocalizedError(error) ? error.text.key : undefined;
        throw key === "err.lock.busy" || key === "err.lock.contended" ? new Error("Bu karakter için başka bir iş sürüyor; bitmesini bekleyin.") : error;
      });
      try {
        if (await characterWorkRunning(store, characterId, state ? { exceptWorkId: state.id } : {})) throw new Error("Bu karakter için başka bir iş sürüyor; bitmesini bekleyin.");
        const work = state ?? await repo.createWork(projectId, "character", input);
        // Sonucu bilinmeyen (ücretlendirilmiş olabilecek) çizim yalnız açıkça istenince yeniden gönderilir.
        if (values["retry-unknown"] && work.input.unknownDraws) {
          delete work.input.unknownDraws;
          await repo.saveWork(work);
        }
        const agentDeps = await characterAgentDependencies(store, ledger, work.id, console.error);
        const completed = await withCliCancellation((signal) => runWork(store, work, CharacterWorkModule({ store, gateway, ...agentDeps }), { from: values.from, only: values.only, signal }));
        console.log(JSON.stringify({ projectId, workId: completed.id, done: completed.done, waitingFor: completed.waitingFor, costRequest: markUnpriced(completed.costRequest), identityCard: markUnpriced(await characters.getIdentityCard(characterId)) }, null, 2));
        printCostWait("character", completed);
      } finally {
        await release();
      }
    };
    /**
     * Karakter eylemleri: iş kilidi altında sırayla uygulanır, iş bir kez kaydedilir (biri hata verirse hiçbiri
     * yazılmaz); çizim gereken eylemde iş bu süreçte sürdürülür.
     */
    const characterAction = async (projectId: string, workId: string, body: CharacterWorkAction, then?: (first: Awaited<ReturnType<typeof applyCharacterWorkAction>>) => CharacterWorkAction) => {
      const state = await repo.getWork(projectId, workId);
      if (!state || state.kind !== "character") throw new Error(`Karakter işi bulunamadı: ${workId}`);
      // Kabul yalnız kartı değiştirir: çizim sürerken de yapılır, iş kaydı yazılmaz (Stüdyo ile aynı kural).
      if (body.action === "accept-slot") return applyCharacterWorkAction(store, state, body);
      if (await characterWorkRunning(store, String(state.input.characterId), { exceptWorkId: state.id })) throw new Error("Bu karakter için başka bir iş sürüyor; bitmesini bekleyin.");
      const release = await acquireLockForKey(store, `${projectId}/${workId}`, `projects/${projectId}/works/${workId}/lock`).catch((error: unknown) => {
        // Depo okuma hatası gibi LocalizedError olmayan durumlar testte üretilemez; olduğu gibi yükselir.
        /* v8 ignore next */
        const key = isLocalizedError(error) ? error.text.key : undefined;
        throw key === "err.lock.busy" || key === "err.lock.contended" ? new Error("Bu iş şu an çalışıyor; bitmesini bekleyin.") : error;
      });
      let applied: Awaited<ReturnType<typeof applyCharacterWorkAction>>;
      try {
        const latest = (await repo.getWork(projectId, workId))!;
        applied = await applyCharacterWorkAction(store, latest, body);
        if (then) applied = await applyCharacterWorkAction(store, applied.work, then(applied));
        await repo.saveWork(applied.work);
      } finally {
        await release();
      }
      return applied;
    };
    const ids = () => {
      const [, sub, projectId, workId] = positionals;
      if (!projectId || !workId) throw new Error(`Kullanım: character ${sub} <proje> <iş>`);
      return { projectId, workId };
    };
    const sub = positionals[1];
    if (sub === "select" || sub === "views" || sub === "redraw" || sub === "add-view" || sub === "accept" || sub === "approve") {
      const { projectId, workId } = ids();
      const slots = values.slot ?? [];
      if (sub === "add-view") {
        // Eklenen kutu çizim isteğiyle birlikte yazılır: çizim isteği reddedilirse (ör. ana resim yok) kutu da kalmaz.
        await characterAction(projectId, workId, { action: "add-slot", label: values.label, description: values.desc }, (added) => ({ action: "generate-slots", slots: [added.slotId] }));
        await runCharacter(projectId, workId);
        return;
      }
      const body: CharacterWorkAction =
        sub === "select" ? { action: "select-main", itemId: values.item?.[0] }
        : sub === "views" ? { action: "generate-slots", slots }
        : sub === "redraw" ? (slots.length ? { action: "redraw-slots", slots, note: values.note } : { action: "redraw-main", note: values.note })
        : sub === "accept" ? { action: "accept-slot", slotId: slots[0], itemId: values.item?.[0] }
        : { action: "approve" };
      const applied = await characterAction(projectId, workId, body);
      if (applied.run) await runCharacter(projectId, workId);
      else console.log(JSON.stringify({ projectId, workId, done: applied.work.done, waitingFor: applied.work.waitingFor, accepted: applied.accepted, approved: applied.approved, identityCard: markUnpriced(await characters.getIdentityCard(String(applied.work.input.characterId))) }, null, 2));
      return;
    }
    if (positionals[1] === "run") {
      if (!positionals[2] || !positionals[3]) throw new Error("Kullanım: character run <proje> <iş>");
      await runCharacter(positionals[2], positionals[3]);
    } else if (positionals[1] === "new") {
      if (!positionals[2] || !values.character) throw new Error("Kullanım: character new <proje> --character <id> [--budget <USD>]");
      await runCharacter(positionals[2]);
    } else throw new Error("Kullanım: character list | create --name ... --desc ... | edit <karakter> | new <proje> --character <id> [--budget <USD>] [--slot id]... [--photo-look drawing|realistic] | run <proje> <iş> | select|views|redraw|add-view|accept|approve <proje> <iş> | approve-cost <proje> <iş>");
    return;
  }
  const limits = values.budget
    ? { budgetCapMicros: usd(positive("--budget", values.budget)) }
    : await episodeLimits(store, values.episode, command === "video");
  const run: RunOptions = {
    policy: {
      tier,
      useLocal: !values["no-local"],
      allow: values.provider ? [values.provider] : undefined,
    },
    episodeId: values.episode,
    stage: `cli:${command}`,
    // Bölüm verilmişse sınır bölümün defterine, verilmemişse bu tek çağrının tutarına uygulanır. --budget yoksa
    // bölümün kendi sınırı ya da onayı geçerlidir.
    ...limits,
    // Fiyat bildirmeyen servis yalnız adıyla onaylanınca çağrılır (--budget onu durduramaz).
    ...(values["allow-unpriced"] ? { approvedUnpriced: [values["allow-unpriced"]] } : {}),
    noCache: values["no-cache"],
  };

  if (command === "plan") {
    const ranked = gateway.plan(req, run.policy);
    if (ranked.length === 0) console.log("Uygun sağlayıcı yok.");
    ranked.forEach((r, i) =>
      console.log(`${i + 1}. ${r.adapter.id.padEnd(28)} ~${spendLabel(r.estimateMicros, r.adapter.price?.unit === "unknown").padEnd(10)} skor=${r.score.toFixed(2)}`),
    );
    return;
  }

  const result = await gateway.generate(req, run);
  console.log(
    JSON.stringify(
      {
        provider: result.providerId,
        cost: spendLabel(result.costMicros, result.priceKnown === false),
        cacheHit: result.cacheHit,
        files: result.files.map((f) => f.uri),
        words: result.words?.length,
      },
      null,
      2,
    ),
  );
}

/**
 * İş bitince süreç kesin kapanır: açık kalan tarayıcı (Remotion), DB bağlantısı ya da zamanlayıcı süreci canlı tutup
 * Stüdyo'ya işi "çalışıyor" gösteriyordu (30 Eki). Çıkmadan önce stdout/stderr boşaltılır.
 */
async function exit(code: number): Promise<never> {
  await Promise.all([process.stdout, process.stderr].map((s) => new Promise<void>((r) => s.write("", () => r()))));
  process.exit(code);
}

surviveBrokenPipe(process.stdout, process.stderr);

main()
  .then(() => exit(Number(process.exitCode ?? 0)))
  .catch(async (e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    if (e instanceof CostApprovalRequiredError) {
      console.error(e.unknownProviders.includes(e.providerId) && !e.estimateMicros
        ? `Fiyat bildirmeyen servisi onaylamak için komuta --allow-unpriced ${e.providerId} ekleyin.`
        : "Onay vermek için komuta --budget <USD> ekleyin (ya da sınırı/onayı olan bölümü --episode ile verin).");
    }
    await exit(1);
  });
