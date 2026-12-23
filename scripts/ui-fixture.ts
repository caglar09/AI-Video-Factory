import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { basename, dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { CharacterIdentityCard, GalleryItem, Model3dRecipe, SharedCharacter, Timeline, VectorAssetMeta, type WorkKindId } from "../packages/core/src/index.ts";
import { exportModel3dGlb } from "../packages/pipeline/src/model3d-glb.ts";
import { acquireLockForKey, newEpisodeState, ProjectRepo, queryGallery, saveEpisodeSnapshot, type EpisodeState, type Project, type WorkState } from "../packages/pipeline/src/light.ts";
import { FsAssetStore, putJson, type AssetStore } from "../packages/storage/src/index.ts";

/**
 * Yeni arayüzün denendiği örnek kök: `node_modules/.bin/tsx scripts/ui-fixture.ts <klasör> [--hold] [--now <ISO tarih>]`.
 * Kayıtlar tasarımdaki adları taşır, kimlikleri sabittir (`FIXTURE`). Yapay zekâ ya da medya servisi çağrılmaz.
 * Yalnız boş ya da daha önce bu betiğin kurduğu klasöre yazar; gerçek `.data`ya dokunmaz.
 */

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const IMAGES = join(REPO, "docs", "yeni-arayuz", "html", "resimler");
/** Klasörü bu betiğin kurduğunu gösterir; olmayan dolu klasöre yazılmaz. */
export const FIXTURE_MARKER = ".ys-ornek-kok";
/** Stüdyo CLI'yi, becerileri ve fontları kök klasörün altında arar. `.env` ve `secrets.json` hiç bağlanmaz. */
export const LINKED = ["apps", "packages", "node_modules", "skills", "package.json"] as const;

const uuid = (group: number, n: number) => `0000000${group}-0000-4000-8000-${String(n).padStart(12, "0")}`;
const hex32 = (name: string) => createHash("sha256").update(name).digest("hex").slice(0, 32);

/** Örnek kayıtların sabit kimlikleri: testler ve ekran denemeleri bunlarla adres kurar. */
export const FIXTURE = {
  projects: { evliya: "ornek-evliya", sky: "ornek-gokyuzu", portrait: "ornek-portre", general: "ornek-genel", inbox: "projesiz" },
  episodes: { dream: "ornek-evliyanin-ruyasi", sky: "ornek-gokyuzu-neden-mor-degil" },
  characters: { evliya: "ornek-karakter-evliya", mira: "ornek-karakter-mira", john: hex32("ornek-john") },
  works: {
    dreamVideo: uuid(1, 1), galata: uuid(1, 2), courtyard: uuid(1, 3), greyPortrait: uuid(1, 4), evliyaLooks: uuid(1, 5),
    skyVideo: uuid(1, 6), bottle: uuid(1, 7), icons: uuid(1, 8), miraLooks: uuid(1, 9), stool: uuid(1, 10),
    teapot: uuid(1, 11), cup: uuid(1, 12),
  },
  items: {
    courtyard: uuid(2, 1), greyPortrait: uuid(2, 2), teapot: uuid(2, 3), cup: uuid(2, 4), gold: uuid(2, 5), key: uuid(2, 6),
    potion: uuid(2, 7), stool: uuid(2, 8), evliyaFront: uuid(2, 9),
    miraViews: [uuid(2, 11), uuid(2, 12), uuid(2, 13)], miraFaces: [uuid(2, 21), uuid(2, 22), uuid(2, 23), uuid(2, 24)], miraPoses: [uuid(2, 31), uuid(2, 32), uuid(2, 33), uuid(2, 34)],
  },
} as const;

/** Yolun gerçek yeri. Hedef henüz yoksa var olan en yakın üst klasör çözülür, kalanı eklenir; bağın arkasındaki gerçek veri böyle görünür. */
function realPath(path: string): string {
  const entry = lstatSync(path, { throwIfNoEntry: false });
  if (!entry) return join(realPath(dirname(path)), basename(path));
  if (entry.isSymbolicLink() && !existsSync(path)) throw new Error(`Hedefi olmayan kopuk bağ, yazılmadı: ${path}`);
  return realpathSync.native(path);
}

/** Yazılabilir kökü döndürür; gerçek veri olabilecek her yerde açık bir cümleyle durur. */
export function fixtureRoot(path: string | undefined): string {
  if (!path) throw new Error("Örnek kök klasörünü yaz: tsx scripts/ui-fixture.ts <boş klasör>");
  const wanted = resolve(path);
  const root = realPath(wanted);
  // macOS diskinde ".DATA" ile ".data" aynı klasördür.
  if ([wanted, root].some((p) => p.toLowerCase().split(sep).includes(".data"))) throw new Error(`Bu gerçek veri klasörü olabilir, yazılmadı: ${root}`);
  if (existsSync(root)) {
    if (!lstatSync(root).isDirectory()) throw new Error(`Klasör değil: ${root}`);
    if (readdirSync(root).length && !existsSync(join(root, FIXTURE_MARKER))) throw new Error(`Klasör boş değil ve örnek kök olarak kurulmamış, yazılmadı: ${root}`);
    const data = lstatSync(join(root, ".data"), { throwIfNoEntry: false });
    if (data?.isSymbolicLink()) throw new Error(`.data bir bağ, gerçek veriye gidebilir; yazılmadı: ${root}`);
  }
  return root;
}

/** JPEG'in piksel ölçüsü (ilk SOF bölümü). */
export function jpegSize(bytes: Uint8Array): { width: number; height: number } {
  for (let i = 2; i + 9 < bytes.length; ) {
    const marker = bytes[i + 1]!;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { height: bytes[i + 5]! * 256 + bytes[i + 6]!, width: bytes[i + 7]! * 256 + bytes[i + 8]! };
    i += 2 + bytes[i + 2]! * 256 + bytes[i + 3]!;
  }
  throw new Error("JPEG ölçüsü okunamadı");
}

const image = (name: string) => new Uint8Array(readFileSync(join(IMAGES, `${name}.jpg`)));

interface ItemSpec { id: string; kind: WorkKindId; projectId: string; workId: string; title: string; at: string; characterIds?: string[]; stylePack?: string; prompt?: string; tags?: string[] }

async function putItem(store: AssetStore, spec: ItemSpec, bytes: Uint8Array, file: { media: "image"; mimeType: string; ext: string; width: number; height: number } | { media: "model3d"; mimeType: string; ext: string }): Promise<GalleryItem> {
  const { ext, ...meta } = file;
  const key = `gallery/blobs/${createHash("sha256").update(bytes).digest("hex")}.${ext}`;
  const item = GalleryItem.parse({
    id: spec.id, ...meta, key, bytes: bytes.byteLength, title: spec.title, prompt: spec.prompt ?? spec.title, characterIds: spec.characterIds ?? [], stylePack: spec.stylePack,
    source: { kind: spec.kind, projectId: spec.projectId, workId: spec.workId, stage: "generate" }, tags: [spec.kind, ...(spec.tags ?? [])], createdAt: spec.at,
  });
  await store.put(key, bytes, file.mimeType);
  await putJson(store, `gallery/items/${item.id}.json`, item);
  return item;
}

const putPhoto = (store: AssetStore, spec: ItemSpec, name: string) => {
  const bytes = image(name);
  return putItem(store, spec, bytes, { media: "image", mimeType: "image/jpeg", ext: "jpg", ...jpegSize(bytes) });
};

/** Örnek kökü kurar (varsa `.data`sını yeniden yazar) ve kökün yolunu döndürür. */
export async function buildFixture(path: string | undefined, now = new Date()): Promise<string> {
  const root = fixtureRoot(path);
  await mkdir(root, { recursive: true });
  await writeFile(join(root, FIXTURE_MARKER), "Bu klasörü scripts/ui-fixture.ts kurdu; içeriği her çalıştırmada yeniden yazılır.\n");
  await rm(join(root, ".data"), { recursive: true, force: true });
  for (const name of LINKED) {
    const link = join(root, name);
    await rm(link, { force: true });
    await symlink(join(REPO, name), link);
  }

  const store = new FsAssetStore(join(root, ".data", "assets"));
  const repo = new ProjectRepo(store);
  const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();
  const { projects: p, episodes: e, characters: c, works: w, items: i } = FIXTURE;
  const pack = "ottoman-miniature";

  const projects: Project[] = [
    { id: p.evliya, name: "Evliya Çelebi", createdAt: ago(60 * 48), kind: "standard", defaultStylePackId: pack, defaultCharacterIds: [c.evliya, c.mira] },
    { id: p.sky, name: "Gökyüzü neden mavi?", createdAt: ago(60 * 72), kind: "standard" },
    { id: p.portrait, name: "Portre", createdAt: ago(60 * 96), kind: "standard" },
    { id: p.general, name: "Genel", createdAt: ago(60 * 120), kind: "standard" },
    { id: p.inbox, name: "Projesiz", createdAt: ago(60 * 120), kind: "inbox" },
  ];
  for (const project of projects) await putJson(store, `projects/${project.id}/project.json`, project);
  // Aynı çıktı iki projede: avlu fotoğrafı "Genel"e de bağlıdır.
  await putJson(store, `projects/${p.general}/members.json`, { version: 1, added: [{ type: "item", id: i.courtyard, at: ago(80) }], removed: [] });

  // ---- karakterler: biri yarım, biri hazır, biri yalnız çizgi çizimli ----
  const person = (id: string, name: string, description: string) => SharedCharacter.parse({ id, name, description, distinctive: [], source: { type: "studio" }, referenceItemIds: [], identityCardId: `${id}-kart`, createdAt: ago(60 * 47), updatedAt: ago(60) });
  await putJson(store, `library/characters/${c.evliya}/character.json`, person(c.evliya, "Evliya Çelebi", "Osmanlı seyyahı, 60 yaşlarında"));
  await putJson(store, `library/characters/${c.mira}/character.json`, person(c.mira, "Mira Test", "Bilim öğretmeni, 40'lı yaşlarda"));
  const cardOf = (id: string, rest: object) => CharacterIdentityCard.parse({ id: `${id}-kart`, characterId: id, expressions: [], poses: [], createdAt: ago(60 * 47), updatedAt: ago(60), ...rest });
  await putJson(store, `library/characters/${c.evliya}/identity-card.json`, cardOf(c.evliya, { status: "draft", views: { front: i.evliyaFront } }));
  const named = (ids: readonly string[], labels: readonly string[], kind: string) => ids.map((itemId, n) => ({ id: `${kind}-${n + 1}`, label: labels[n]!, itemId }));
  const faces = ["happy", "sad", "angry", "surprised"], poses = ["standing", "walking", "sitting", "gesturing"];
  await putJson(store, `library/characters/${c.mira}/identity-card.json`, cardOf(c.mira, {
    status: "ready", views: { front: i.miraViews[0], side: i.miraViews[1], back: i.miraViews[2] }, expressions: named(i.miraFaces, faces, "expression"), poses: named(i.miraPoses, poses, "pose"),
  }));
  const john = `library/vector/character/${c.john}.svg`;
  await store.put(john, new TextEncoder().encode(JOHN_SVG));
  await putJson(store, `${john}.json`, VectorAssetMeta.parse({
    realHeight: 1.75, check: { kind: "character", name: "John Tyndall", recognizable: 9, fidelity: 8, limbs: 8, passed: true },
    identity: { name: "John Tyndall", description: "Victoria dönemi fizikçisi", pack: "paper-cutout", artStyle: "flat", lineStyle: "flat", role: "scientist", bank: true, episodes: [e.sky] },
  }));

  // ---- galeri ----
  const evliyaItem = { projectId: p.evliya, characterIds: [c.evliya], stylePack: pack };
  await putPhoto(store, { id: i.courtyard, kind: "photo", workId: w.courtyard, title: "Avluda Evliya Çelebi", at: ago(90), ...evliyaItem }, "evliya-avlu");
  await putPhoto(store, { id: i.greyPortrait, kind: "photo", workId: w.greyPortrait, title: "Portre, gri fon", at: ago(60 * 20), ...evliyaItem }, "evliya-portre");
  await putPhoto(store, { id: i.evliyaFront, kind: "character", workId: w.evliyaLooks, title: "Evliya Çelebi, önden", at: ago(50), tags: ["front"], ...evliyaItem }, "evliya-portre");
  const mira = async (ids: readonly string[], files: readonly string[], labels: readonly string[]) => {
    for (const [n, id] of ids.entries()) await putPhoto(store, { id, kind: "character", projectId: p.portrait, workId: w.miraLooks, title: `Mira Test, ${labels[n]}`, at: ago(60 * 30 + n), characterIds: [c.mira], tags: [labels[n]!] }, `mira-${files[n]}`);
  };
  // Görsel dosyalarında sıra ters: y1 arkadan, y3 önden.
  await mira(i.miraViews, ["y3", "y2", "y1"], ["front", "side", "back"]);
  await mira(i.miraFaces, ["i1", "i2", "i3", "i4"], faces);
  await mira(i.miraPoses, ["p1", "p2", "p3", "p4"], poses);
  await putPhoto(store, { id: i.teapot, kind: "photo", projectId: p.inbox, workId: w.teapot, title: "Kırmızı demlik", at: ago(60 * 26) }, "demlik");
  await putPhoto(store, { id: i.cup, kind: "photo", projectId: p.inbox, workId: w.cup, title: "Mavi kupa", at: ago(60 * 27) }, "kupa");
  const icons = [[i.gold, "Altın", "altin"], [i.key, "Demir anahtar", "anahtar"], [i.potion, "Can iksiri", "iksir"]] as const;
  const iconItems = [];
  for (const [n, [id, title, file]] of icons.entries()) iconItems.push(await putPhoto(store, { id, kind: "game-asset", projectId: p.sky, workId: w.icons, title, at: ago(60 * 40 + n), tags: [`index:${n}`, "type:icon", "qc:pass"] }, file));
  const recipe = stoolRecipe();
  const glb = await exportModel3dGlb(recipe);
  const stool = await putItem(store, { id: i.stool, kind: "model3d", projectId: p.portrait, workId: w.stool, title: recipe.title, at: ago(60 * 24 * 6) }, glb, { media: "model3d", mimeType: "model/gltf-binary", ext: "glb" });

  // ---- işler ----
  const done = (stages: readonly string[], at: string) => Object.fromEntries(stages.map((stage) => [stage, at]));
  const work = (id: string, projectId: string, kind: WorkKindId, at: string, input: Record<string, unknown>, rest: Partial<WorkState> = {}) =>
    putJson(store, `projects/${projectId}/works/${id}/state.json`, { id, projectId, kind, createdAt: at, input, done: {}, approved: {}, stats: {}, ...rest } satisfies WorkState);
  const photo = (prompt: string, over: object = {}) => ({ mode: "single", prompt, count: 1, aspectRatio: "16:9", ...over });
  const photoDone = (at: string) => ({ done: done(["brief", "prompt", "generate", "review"], at) });
  await work(w.dreamVideo, p.evliya, "video", ago(120), { episodeId: e.dream });
  await work(w.courtyard, p.evliya, "photo", ago(95), photo("Avluda Evliya Çelebi", { characterIds: [c.evliya], stylePackId: pack }), photoDone(ago(90)));
  await work(w.greyPortrait, p.evliya, "photo", ago(60 * 20), photo("Portre, gri fon", { characterIds: [c.evliya], aspectRatio: "1:1" }), photoDone(ago(60 * 20)));
  await work(w.galata, p.evliya, "photo", ago(1), photo("Evliya Çelebi, Galata Kulesi'nin önünde not defterine yazıyor. Akşam ışığı.", { characterIds: [c.evliya], stylePackId: pack }), {
    done: done(["brief", "prompt"], ago(1)), activeStage: "generate", heartbeatAt: now.toISOString(),
  });
  await work(w.evliyaLooks, p.evliya, "character", ago(70), { characterId: c.evliya, budgetUsd: 3 }, {
    done: done(["brief", "identity", "references"], ago(65)),
    lastError: { stage: "generate", message: "Kontrol servisi cevap vermedi.", at: ago(50), provider: "cli-image:codex", model: "claude-sonnet-5-5" },
    activity: [
      { at: ago(66), stage: "generate", level: "warn", msg: "Tek örnek resim alıyor, fazlası gönderildi (HTTP 400)", provider: "openai-i2i:omniroute:cinf/seedream-5.5", durationMs: 5_000 },
      { at: ago(63), stage: "generate", level: "info", msg: "Resim çizildi", provider: "cli-image:codex", durationMs: 166_000 },
      { at: ago(54), stage: "review", level: "error", msg: "Kontrol modeli cevap vermedi", model: "claude-sonnet-5-5", durationMs: 546_000 },
      { at: ago(53), stage: "review", level: "error", msg: "Kontrol modeli cevap vermedi", model: "acp:codex:gpt-6.1-terra", durationMs: 21_000 },
    ],
  });
  await work(w.skyVideo, p.sky, "video", ago(60 * 71), { episodeId: e.sky });
  await work(w.bottle, p.sky, "photo", ago(60 * 5), photo("Cam şişe"), { done: done(["brief", "prompt"], ago(60 * 5)), lastError: { stage: "generate", message: "Resim servisine bağlanılamadı", at: ago(60 * 5) } });
  await work(w.icons, p.sky, "game-asset", ago(60 * 41), { projectId: p.sky, assetType: "icon", names: icons.map(([, title]) => title), styleDescription: "Piksel", maxCostMicroUsd: 1_000_000 }, {
    done: done(["brief", "prompt", "generate", "transparency", "review", "atlas", "export"], ago(60 * 40)), approved: { review: ago(60 * 40) },
    items: iconItems.map((item, index) => ({ index, idempotencyKey: `game-asset:${w.icons}:${index}:${"0".repeat(64)}`, status: "done" as const, paidImageCostMicroUsd: 0, outputKey: item.key, outputMimeType: item.mimeType, transparencyKey: item.key, transparencyStatus: "ready" })),
  });
  await work(w.miraLooks, p.portrait, "character", ago(60 * 31), { characterId: c.mira, budgetUsd: 3 }, { done: done(["brief", "identity", "references", "generate", "review"], ago(60 * 30)) });
  await work(w.stool, p.portrait, "model3d", ago(60 * 24 * 6), {
    prompt: recipe.title, model3dRecipe: recipe, model3dOutput: { fileKey: stool.key, mimeType: "model/gltf-binary", bytes: glb.byteLength, partsCount: recipe.parts.length, groups: [], galleryItemId: stool.id },
  }, { done: done(["plan", "build", "review"], ago(60 * 24 * 6)), approved: { preview: ago(60 * 24 * 6) } });
  await work(w.teapot, p.inbox, "photo", ago(60 * 26), photo("Kırmızı demlik"), photoDone(ago(60 * 26)));
  await work(w.cup, p.inbox, "photo", ago(60 * 27), photo("Mavi kupa"), photoDone(ago(60 * 27)));

  // ---- videolar: biri senaryo onayında, biri bitmiş ----
  for (const state of await episodes(store, ago, root)) await saveEpisodeSnapshot(store, state);

  await repo.list();
  await queryGallery(store);
  return root;
}

const SCRIPT: Record<string, string[]> = {
  [FIXTURE.episodes.dream]: [
    "1611'de İstanbul'da, Unkapanı'nda bir çocuk doğdu. Adı Evliya'ydı.",
    "Bir gece rüyasında \"şefaat\" diyecekti. Dili sürçtü, \"seyahat\" dedi.",
    "O günden sonra yol hiç bitmedi.",
  ],
  [FIXTURE.episodes.sky]: ["Güneş ışığı bütün renkleri taşır.", "Hava, mavi ışığı kırmızıdan daha çok dağıtır.", "Mor daha da çok dağılır ama gözümüz ona az duyarlıdır."],
};

async function episodes(store: AssetStore, ago: (minutes: number) => string, root: string): Promise<EpisodeState[]> {
  const { dream, sky } = FIXTURE.episodes;
  const base = (id: string, topic: string, title: string, minutes: number, pack: string): EpisodeState => {
    const scenes = SCRIPT[id]!.map((narration, n) => ({ id: `s${n + 1}`, beatId: `b${n + 1}`, narration, visualIntent: "The scene the narration describes", emotion: "calm", location: "Istanbul" }));
    return {
      ...newEpisodeState({ topic, lang: "tr", targetSec: 60, tier: "economy", aiClipRatio: 0, budgetUsd: 1, width: 1920, height: 1080, fps: 30, motionMode: "still", stylePack: pack }),
      id, createdAt: ago(minutes),
      story: { title, logline: topic, premise: topic, hook: scenes[0]!.narration, beats: scenes.map((s) => ({ id: s.beatId, purpose: "rising", summary: s.narration, retentionHook: "", approxSec: 6 })) },
      script: { scenes },
    };
  };
  const waiting = base(dream, "Evliya Çelebi'nin rüyası", "Evliya'nın rüyası", 120, "ottoman-miniature");
  waiting.done = { style: ago(118), story: ago(116), script: ago(114) };
  waiting.waitingFor = "script";

  const finished = base(sky, "Gökyüzü neden mor değil?", "Gökyüzü neden mor değil?", 60 * 71, "paper-cutout");
  const bytes = image("gokyuzu");
  const at = ago(60 * 70);
  finished.done = { style: at, story: at, script: at, cast: at, concept: at, voice: at, shots: at, keyframes: at, clips: at, timeline: at, render: at, package: at, short: at, review: at };
  finished.approvals = { script: at, concept: at, preview: at };
  finished.shots = SCRIPT[sky]!.map((narration, n) => ({ id: `s${n + 1}-sh1`, sceneId: `s${n + 1}`, kind: "still_motion", startMs: n * 6_000, endMs: (n + 1) * 6_000, description: narration, imagePrompt: narration, motionPrompt: "", camera: "push_in" }));
  finished.keyframes = {};
  for (const shot of finished.shots) {
    const key = `assets/stills/${sky}/${shot.id}.jpg`;
    await store.put(key, bytes, "image/jpeg");
    finished.keyframes[shot.id] = { key, mimeType: "image/jpeg" };
  }
  // Kadro durağı (F18) kartlarını gösterebilsin diye küçük bir kadro; resimler örnek görsellerdir.
  const picture = async (name: string, file: string) => {
    const key = `assets/stills/${sky}/kadro-${name}.jpg`;
    await store.put(key, image(file), "image/jpeg");
    return { key, mimeType: "image/jpeg" };
  };
  finished.cast = {
    characters: [
      { id: "c1", name: "John Tyndall", kind: "person", role: "fizikçi", visualDescription: "Victoria dönemi fizikçisi", scenes: ["s1", "s2"] },
      { id: "c2", name: "Cam şişe", kind: "object", role: "deney", visualDescription: "içinde dumanlı su olan cam şişe", scenes: ["s2"] },
    ],
    locations: [{ id: "l1", name: "Gökyüzü", visualDescription: "gün batımında açık gökyüzü", scenes: ["s1", "s3"] }],
  };
  finished.concept = { candidates: {}, selected: { c1: await picture("c1", "john"), c2: await picture("c2", "demlik"), l1: await picture("l1", "gokyuzu") } };

  // Oynatıcılar gerçek dosya ister: zaman çizelgesi (Önizleme) ile küçük video ve altyazı (Bitti).
  finished.timeline = Timeline.parse({
    episodeId: sky,
    lang: "tr",
    durationInFrames: 540,
    audio: [],
    visuals: finished.shots.map((shot, n) => ({
      shotId: shot.id, assetUrl: finished.keyframes![shot.id]!.key, kind: "still_motion", fromFrame: n * 180, durationInFrames: 180,
      motion: { type: "ken_burns", zoomFrom: 1, zoomTo: 1.1, panX: 0 },
    })),
  });
  const renderDir = join(root, ".data", "episodes", sky);
  await mkdir(renderDir, { recursive: true });
  await writeFile(join(renderDir, `${sky}.mp4`), Buffer.from(TINY_MP4, "base64"));
  await writeFile(join(renderDir, `${sky}.srt`), SCRIPT[sky]!.map((text, n) => `${n + 1}\n00:00:${String(n * 6).padStart(2, "0")},000 --> 00:00:${String((n + 1) * 6).padStart(2, "0")},000\n${text}\n`).join("\n"));
  // Denetim kaydı olmadan Bitti ekranı denetimi kendisi başlatır; örnekte denetlenecek gerçek video yoktur.
  finished.render = { path: join(renderDir, `${sky}.mp4`), at, audit: { status: "complete", at, findingsCount: 0, findings: [], checks: [], reportKey: `episodes/${sky}/render-audits/report.json` } };
  finished.package = { title: "Gökyüzü neden mor değil?", thumbnailText: "Neden mor değil?", description: "Işık, hava ve gözümüz.", tags: ["bilim"], at };
  return [waiting, finished];
}

/** 18 saniyelik, 160×90, sessiz H.264 (gokyuzu.jpg'den ffmpeg ile bir kez üretildi). */
const TINY_MP4 = "AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAOxbW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAARlAAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAwB0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAARlAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAALaDQABaAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAEZQAACAAAABAAAAAAJ4bWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAABAAAAEgABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAACI21pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAeNzdGJsAAAAy3N0c2QAAAAAAAAAAQAAALthdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAKAAWgBIAAAASAAAAAAAAAABDExhdmMgbGlieDI2NAAAAAAAAAAAAAAAAAAAAAAAAAAAGP//AAAAQWF2Y0MBZAAM/+EAI2dkAAyscgRCjfk/8PrQ2+bgQEC0oAAAAwAgAAADAEHihTCMAQAHaOhDgxLIsP34+AAAAAAQcGFzcAAAHBcAABigAAAAFGJ0cnQAAAAAAAAEWwAAAAAAAAAYc3R0cwAAAAAAAAABAAAAEgAAQAAAAAAUc3RzcwAAAAAAAAABAAAAAQAAAFhjdHRzAAAAAAAAAAkAAAABAACAAAAAAAEAAoAAAAAAAQABAAAAAAADAAAAAAAAAAQAAEAAAAAAAQACQAAAAAABAAEAAAAAAAMAAAAAAAAAAwAAQAAAAAAcc3RzYwAAAAAAAAABAAAAAQAAABIAAAABAAAAXHN0c3oAAAAAAAAAAAAAABIAAAjWAAAAFwAAAA8AAAAQAAAAEAAAABAAAAANAAAADQAAAA0AAAANAAAAEwAAAA0AAAANAAAADQAAAA0AAAANAAAADQAAAA0AAAAUc3RjbwAAAAAAAAABAAAD4QAAAD11ZHRhAAAANW1ldGEAAAAAAAAAIWhkbHIAAAAAAAAAAG1kaXJhcHBsAAAAAAAAAAAAAAAACGlsc3QAAAAIZnJlZQAACdZtZGF0AAACrwYF//+r3EXpvebZSLeWLNgg2SPu73gyNjQgLSBjb3JlIDE2NSByMzIyMiBiMzU2MDVhIC0gSC4yNjQvTVBFRy00IEFWQyBjb2RlYyAtIENvcHlsZWZ0IDIwMDMtMjAyNSAtIGh0dHA6Ly93d3cudmlkZW9sYW4ub3JnL3gyNjQuaHRtbCAtIG9wdGlvbnM6IGNhYmFjPTEgcmVmPTE2IGRlYmxvY2s9MTowOjAgYW5hbHlzZT0weDM6MHgxMzMgbWU9dW1oIHN1Ym1lPTEwIHBzeT0xIHBzeV9yZD0xLjAwOjAuMDAgbWl4ZWRfcmVmPTEgbWVfcmFuZ2U9MjQgY2hyb21hX21lPTEgdHJlbGxpcz0yIDh4OGRjdD0xIGNxbT0wIGRlYWR6b25lPTIxLDExIGZhc3RfcHNraXA9MSBjaHJvbWFfcXBfb2Zmc2V0PS0yIHRocmVhZHM9MyBsb29rYWhlYWRfdGhyZWFkcz0xIHNsaWNlZF90aHJlYWRzPTAgbnI9MCBkZWNpbWF0ZT0xIGludGVybGFjZWQ9MCBibHVyYXlfY29tcGF0PTAgY29uc3RyYWluZWRfaW50cmE9MCBiZnJhbWVzPTggYl9weXJhbWlkPTIgYl9hZGFwdD0yIGJfYmlhcz0wIGRpcmVjdD0zIHdlaWdodGI9MSBvcGVuX2dvcD0wIHdlaWdodHA9MiBrZXlpbnQ9MTAwIGtleWludF9taW49MSBzY2VuZWN1dD00MCBpbnRyYV9yZWZyZXNoPTAgcmNfbG9va2FoZWFkPTYwIHJjPWNyZiBtYnRyZWU9MSBjcmY9MzguMCBxY29tcD0wLjYwIHFwbWluPTAgcXBtYXg9NjkgcXBzdGVwPTQgaXBfcmF0aW89MS40MCBhcT0xOjEuMDAAgAAABh9liIEAAh/Ko3+UwSlw6bhn5Xiovq7EGzYlVasAcRte68zFlN3eTboCZRqlul0FMYt7KLD2wrwAH6r9oVFepQbHTebegnyK6F0yWTLinrB7MCFb8KCcaKxu3s2HNareQFfoIIOPj1DOYkbFhxzYQOc6s+FlsMFNZWUAswqiXtI+y0+rUDHALhi4vICqDg0xEMJ3LQ6yaHqVszOdvWyj8oQjtbZopp93ljDmAmjPyoiitJkElgIw5DU/rWIocOyvbezE39JQoMXUzl8+kFOYTxWQTBFOmg61R1snu3+1BcCKng+Xb3vihiUDoDYx1FpDxHEOr/PJGmOyW40rSe2nN0g1flda2mZQ9+ydwIvkAVqQ4mjKlfvfDgVOf9iEfM653vL2ljaEM6CgRVYSmzh8k0TiQa/M26lisb6OGD/JQV43EuHqU6PKLV2MyFG/1SEIE4SMgzQ3g5ldceCyqsiCufXvt/75Lv7HZUqvOv7gEx4NQzmudpOm72mIvmoQkN7jSVhpIib/I3WZK5bJxvPhZvskbWTOtlyaKKZ87RAPJ6i88T7RUZmdBtKi2xQIZYo16eI1+EQHR6uWFqqjZM9d4hJaXRxAeRFco5b5YlAS0k1x4VFWJzU0iNvchaHfZa8WDwUtLjL/T9WhcJNyaNbAGlLAHoGHaMaNiHeTAi3Z+avODdb53biUexlYLB3/h5HCav+b6hstebh3gQhqkA15cqKpRYX22P/KsHNu6ZopZdZM2ozpbhHDdsBp15VFm2XaUiGY6mQ8WIUDFMmDtfzprUkhC5kmPsXgnLjxVlNv0pUDUNNwL+wNqp1eVb41J1ggesDwcs+eNLwSrWgITte6oCDOjEs1NRwVi7ldG9fIOoPzOIf67FNam23iSfdN7DrCnsudEcDdpDqASjqe0li1/58Hw+m9fjnnOwIePxpFouSo/NoK/sd5jHOi+l8lkeaOPFBtPXQ6QkZjhjdPm+a57akJmMAxCFvC4kT/+5HkddNaq2d1v/Kq4jZyAGmlJ3eaoxAHFhIFDTrgb8NOdAmUE0eaC+j7SxrD14KZY9KGaoumyVjmynesnekNfAwWpmZXG+HhEqYuzN40OOajdGXOTEvi2dIiZyeABWMa4ZruEroR3OqpZ46LVLjKBpEHPAqA3gpxTTBbbaaovXkfeOXsVibnoHjSJ89FvRdDPU6H4hP/NiwSf7EoCrbvnPJJoIcVaZVuJIb0kaNFRxyce0ENJhCBjiDpS/qD880zvei4Od5NNmS/AzR5y/QVWRH2dcP17x3GZahO4GJ6PKsTZOlZgWDHg8XSlDjjw7CSVpBzK/zmCRgzdqXZd866vKXdhFuwPA9xdGHFcj49opRdBfxHASMPdnpg11tAoPLhx/uifnWR8yJUP8HTAF1EqCiA8pnLiNvgtXYZWlpHQNYgzBZNho+KySVmfNBpag542O0MM3BwfQgIP0I3cvDiSJUtYOoDoWShKRR8TX6xOAv9Rpajoe88lbyVPO9VwgEu7cobzz+4n0rOHP3u+PVKBs8NF5B/38tAX99sWP2p2jscZmqMyEd1ZlH4ZGHwis+20LCRZbJzliW1Z1sNuZ6bu/vU5Je3KGJW2r0hTJlv7FzYHkW9dvD6A/0QA14gGk/5QMm1q/MhGnwa9yIbCgn3NgQYiwZo3Vvz8Txo+pCG2H3uLl6QRy18iqK8l1ejx0wAbQ8n0L/TASkZqScN9Z+QFGVpJ4cF3KZDbVsaQCqqqpY/NFkP1nltqqCFK/4Hl6WZNyjn8FKsdPe9h6iekt0/9ZLbZafviMg1d36vDidu21bTF6gOX7Cwf+NOTFKx5vFz5B0yf/Z0aYAhKP/L+84k/KHHdEClJ6jcsbOCyCtGKJ5BsrNc+boX5uiXYm3Tf0uDMKQaWPNeuMIDrUy/Q0NPe04cjW3UFiZm91wgA9XelsH/HGRhC8IrB9w1dK5xkknW9w8XxIPl9lfkgYwPY0wRonGlMqhI7AL9+f8rMsZbJQkEQgnvWPbtr1RWL/UZsg6HXZpd80ujpH+WY6AtM8AcW6dNkB6AV72WpstcnDuo8d/pZtZjIg1tvFaLzP0IopwO+JKd8pLnAAAAE0GaCS2Id/8ADF7HYeok9Qz6N6QAAAALQZ4QhxDPHXSc52EAAAAMAZ4YJohH/ymxHZNwAAAADAGeGEaIR/8psR2TcQAAAAwBnhhmiEf/KbEdk3EAAAAJAZ4YrUhH/xdxAAAACQGeGM1IR/8XcQAAAAkBnhjtSEf/F3AAAAAJAZ4ZDUhH/xdwAAAAD0GaGik1AgLRMpgQjwC2gQAAAAlBniGtxDP/EJAAAAAJAZ4pTaIR/xdwAAAACQGeKW2iEf8XcQAAAAkBnimNohH/F3EAAAAJAZ4pzJIR/xdxAAAACQGeKeySEf8XcAAAAAkBnioMkhH/F3A=";

function stoolRecipe() {
  const part = (name: string, kind: "cylinder", position: [number, number, number], scale: [number, number, number]) => ({
    name, kind, position: { x: position[0], y: position[1], z: position[2] }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: scale[0], y: scale[1], z: scale[2] }, color: "#a8713d", roughness: 0.8, metalness: 0,
  });
  return Model3dRecipe.parse({
    title: "Üç ayaklı tabure", summary: "Ahşap, üç ayaklı tabure",
    parts: [part("seat", "cylinder", [0, 1, 0], [1, 0.12, 1]), part("leg-1", "cylinder", [0.3, 0.5, 0], [0.1, 1, 0.1]), part("leg-2", "cylinder", [-0.2, 0.5, 0.3], [0.1, 1, 0.1]), part("leg-3", "cylinder", [-0.2, 0.5, -0.3], [0.1, 1, 0.1])],
  });
}

const JOHN_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 800"><g id="body"><path d="M120 330q80-50 160 0l20 270H100z" fill="#3b4252"/><path d="M170 310h60l-30 90z" fill="#ece7db"/></g><g id="leg-l"><path d="M125 600h65v170h-65z" fill="#2b2f3a"/></g><g id="leg-r"><path d="M210 600h65v170h-65z" fill="#2b2f3a"/></g><g id="head"><circle cx="200" cy="220" r="78" fill="#e2b894"/><path d="M125 205q10-80 75-78t75 78q-30-40-75-40t-75 40z" fill="#6b5a4a"/><path d="M140 250q60 90 120 0v40q-60 60-120 0z" fill="#8a7a68"/></g></svg>`;

/** Sürüyor görünen iş için kilidi bu süreçte tutar; bırakınca iş "Durdu" görünür. */
export async function holdRunning(root: string, beatMs = 60_000): Promise<() => Promise<void>> {
  const store = new FsAssetStore(join(root, ".data", "assets"));
  const repo = new ProjectRepo(store);
  const { projects: { evliya }, works: { galata } } = FIXTURE;
  const release = await acquireLockForKey(store, `${evliya}/${galata}`, `projects/${evliya}/works/${galata}/lock`);
  const beat = async () => {
    const state = await repo.getWork(evliya, galata);
    // saveWork sürmekte olan aşamada canlılık kaydını yeniler; 15 dakika sonra "Durdu" görünmesin.
    if (state) await repo.saveWork(state);
  };
  await beat();
  const timer = setInterval(() => void beat(), beatMs);
  return async () => {
    clearInterval(timer);
    await release();
  };
}

/** Komut satırı: klasör, `--hold` ve `--now <ISO tarih>` (`--now=…` de olur; önce/sonra görüntülerinde tarihler aynı kalsın diye). */
export function fixtureArgs(args: readonly string[]): { path?: string; now: Date; hold: boolean } {
  const paths: string[] = [];
  let now = new Date();
  let hold = false;
  const rest = args.flatMap((arg) => (arg.startsWith("--now=") ? ["--now", arg.slice("--now=".length)] : [arg]));
  while (rest.length) {
    const arg = rest.shift()!;
    if (arg === "--hold") hold = true;
    else if (arg === "--now") {
      const at = rest.shift();
      if (!at || at.startsWith("--")) throw new Error("--now bir tarih ister: --now 2026-12-22T09:00:00Z");
      now = new Date(at);
      if (Number.isNaN(now.getTime())) throw new Error(`Tarih okunamadı: ${at}`);
    } else if (arg.startsWith("--")) throw new Error(`Bilinmeyen seçenek: ${arg}`);
    else paths.push(arg);
  }
  if (paths.length > 1) throw new Error(`Tek klasör yaz: ${paths.join(", ")}`);
  return { path: paths[0], now, hold };
}

if (process.argv[1] && basename(process.argv[1]) === "ui-fixture.ts") {
  try {
    const { path, now, hold } = fixtureArgs(process.argv.slice(2));
    const root = await buildFixture(path, now);
    console.log(`Örnek kök hazır: ${root}`);
    // env -i: kabuktaki servis anahtarları örnek Stüdyo'ya geçmesin.
    console.log(`Stüdyo: cd apps/studio && env -i HOME="$HOME" PATH="$PATH" YS_UPDATE_CHECK=0 YS_ROOT="${root}" node node_modules/next/dist/bin/next start -p 3201 -H 127.0.0.1`);
    if (hold) {
      const release = await holdRunning(root);
      console.log("Süren iş tutuluyor; bırakmak için Ctrl+C.");
      process.once("SIGINT", () => void release().then(() => process.exit(0)));
      process.once("SIGTERM", () => void release().then(() => process.exit(0)));
    }
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
