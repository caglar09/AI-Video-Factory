import { mkdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import * as core from "../packages/core/src/index.ts";
import { renderEpisode, renderStills } from "../packages/video/src/render.ts";
import { dialogueClip } from "./preview-dialogue-clip.ts";

// Yerel çizimler ve gerçek vektör sahnesi: ağ, banka ve bölüm deposu kullanılmaz.
// Kullanım: tsx scripts/preview-dialogue-layouts.ts <çıktı> [kadro klasörü: june.svg, walt.svg] [clip]
// clip: macOS `say` sesleriyle iki konuşanlı kısa video (deneme.mp4); yerleşim ve zaman çizelgesi üretim koduyla kurulur.
if (!process.argv[2]) throw new Error("Output directory is required");
const output = resolve(process.argv[2]);
const castDir = process.argv[3] ? resolve(process.argv[3]) : undefined;
const publicDir = join(output, "public");
await mkdir(publicDir, { recursive: true });
const fixture = resolve("packages/video/test/fixtures/office-comedy");
const svg = async (path: string) => core.sanitizeSvg(await readFile(path, "utf8"));
/** Kadro klasöründeki çizimler hazır (eklemleri kaynaklı); test çizimleri burada kaynaklanır. */
const character = async (id: string, name: string, file: string, color?: string) => {
  const local = castDir ? join(castDir, `${file}.svg`) : undefined;
  const raw = await svg(local ?? join(fixture, `${file === "june" ? "editor" : "manager"}.svg`));
  const drawing = local ? raw : core.weldLimbs(color ? raw.split("#287e78").join(color) : raw, "outline", core.BIG_HEAD_RIG.pivots);
  return core.VectorAsset.parse({ id, kind: "character", svg: drawing, width: 400, height: 800,
    meta: { proportion: "bigHead", realHeight: 1.7, grounded: true, check: { kind: "character", name, recognizable: 10, passed: true } } });
};
const extra = core.weldLimbs((await svg(join(fixture, "editor.svg"))).split("#287e78").join("#bd6635"), "outline", core.BIG_HEAD_RIG.pivots);
const assets = {
  a: await character("a", "June", "june"),
  b: await character("b", "Walt", "walt"),
  c: core.VectorAsset.parse({ id: "c", kind: "character", svg: extra, width: 400, height: 800, meta: { proportion: "bigHead", realHeight: 1.7, grounded: true } }),
  room: core.VectorAsset.parse({ id: "room", kind: "background", svg: await svg(join(fixture, "office.svg")), width: 1920, height: 1080, meta: { floorY: 710 } }),
};
const duration = 90;
type Shown = Pick<core.TimelineElement, "kind" | "text" | "items" | "owner">;
interface Entry { name: string; kind: core.DialogueLayout; members: ("a" | "b" | "c")[]; bubble?: boolean; label?: boolean; elements?: Shown[] }
const card: Shown = { kind: "card", text: "Small steps every day beat one big plan that never starts.", owner: "June" };
const strip: Shown = { kind: "strip", text: "The deadline moved to Friday" };
const list: Shown = { kind: "list", text: "Before Friday", items: ["Finish the draft", "Ask Walt for numbers", "Book the room", "Send the invite"] };
const label: Shown = { kind: "label", text: "Monday, 09:00" };
const layouts: Entry[] = [
  { name: "wide-1", kind: "wide", members: ["a"], label: true },
  { name: "wide-2", kind: "wide", members: ["a", "b"], label: true },
  { name: "wide-3", kind: "wide", members: ["a", "c", "b"] },
  { name: "close", kind: "close", members: ["a"] },
  { name: "close-bubble", kind: "close", members: ["b"], bubble: true },
  { name: "split", kind: "split", members: ["a", "b"], label: true },
  { name: "card-speaker", kind: "card_speaker", members: ["a"] },
  { name: "full-element", kind: "full_element", members: [] },
  // Ekran öğeli kareler (zaman çizelgesinin verdiği yerleşimlerle).
  { name: "el-wide-1-strip", kind: "wide", members: ["a"], label: true, elements: [strip] },
  { name: "el-wide-2-card", kind: "wide", members: ["a", "b"], label: true, elements: [card] },
  { name: "el-wide-2-list", kind: "wide", members: ["a", "b"], elements: [list] },
  { name: "el-wide-3-label", kind: "wide", members: ["a", "c", "b"], elements: [label] },
  { name: "el-card-list", kind: "card_speaker", members: ["a"], label: true, elements: [list] },
  { name: "el-card-two", kind: "card_speaker", members: ["b"], bubble: true, elements: [strip, card] },
  { name: "el-full-card", kind: "full_element", members: [], elements: [card] },
  { name: "el-full-list", kind: "full_element", members: [], elements: [list] },
];
const names = { a: "June", b: "Walt", c: "Ada" };
const fps = 30;
if (process.argv[4] === "clip") {
  const timeline = await dialogueClip({ publicDir, assets: { c1: { ...assets.a, id: "c1" }, c2: { ...assets.b, id: "c2" }, room: assets.room }, fps });
  console.log(await renderEpisode({ timeline, publicDir, outputPath: join(output, "deneme.mp4"), concurrency: 2 }));
  process.exit(0);
}
for (const vertical of [true, false]) {
  const timeline = core.Timeline.parse({ episodeId: `dialogue-layout-${vertical ? "vertical" : "horizontal"}`, lang: "en", fps,
    width: vertical ? 1080 : 1920, height: vertical ? 1920 : 1080, vertical, durationInFrames: duration * layouts.length,
    palette: ["#20243f", "#513b68", "#238c87", "#df8557", "#f4c76a", "#f4e7ce"], lineStyle: "outline", texture: "none", vectorAssets: assets,
    visuals: layouts.map((entry, i) => ({ shotId: `s${i + 1}-sh1`, kind: "motion_graphic", assetUrl: "", fromFrame: i * duration, durationInFrames: duration,
      vector: core.VectorShot.parse({ dialogueLayout: entry.kind, background: "room", ...(entry.elements ? { elementRoom: true } : {}),
        layers: entry.members.map((asset, j) => ({ asset, x: 760 + j * 220, depth: 0.3, anims: [{ type: "talk" }], ...(entry.bubble && j === 0 ? { say: { text: "Good morning!", start: 0, end: 1 } } : {}) })),
        texts: entry.label ? entry.members.map((asset, j) => ({ text: names[asset], style: "label", x: 760 + j * 220, y: 300 })) : [] }) })),
    elements: layouts.flatMap((entry, i) => (entry.elements ?? []).map((element, lane) => ({ ...element, id: `e${i + 1}-${lane}`, fromFrame: i * duration, durationInFrames: duration, lane, lanes: entry.elements!.length }))),
    audio: [], captions: layouts.map((_, i) => ({ text: "We can fix this together, I promise.", startMs: i * 3000, endMs: i * 3000 + 2900 })),
    speech: layouts.flatMap((_, i) => [{ text: "We", startMs: i * 3000, endMs: i * 3000 + 1400, speaker: "a" }, { text: "can", startMs: i * 3000 + 1500, endMs: i * 3000 + 2900, speaker: "b" }]),
  });
  const frames = Object.fromEntries(layouts.map((s, i) => [`${vertical ? "portrait" : "landscape"}-${s.name}`, i * duration + 45]));
  console.log(await renderStills({ timeline, publicDir, frames, outDir: join(output, "kareler") }));
}
