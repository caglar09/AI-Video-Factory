import { mkdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import * as core from "../packages/core/src/index.ts";
import { renderStills } from "../packages/video/src/render.ts";

// Yerel örnek çizimler ve gerçek vektör sahnesi: ağ, banka ve bölüm deposu kullanılmaz.
const output = resolve(process.argv[2]!);
if (!process.argv[2]) throw new Error("Output directory is required");
const publicDir = join(output, "public");
await mkdir(publicDir, { recursive: true });
const fixture = resolve("packages/video/test/fixtures/office-comedy");
const svg = async (name: string) => core.sanitizeSvg(await readFile(join(fixture, `${name}.svg`), "utf8"));
const character = async (id: string, source: string, color?: string) => {
  const raw = await svg(source);
  return core.VectorAsset.parse({ id, kind: "character", svg: core.weldLimbs(color ? raw.split("#287e78").join(color) : raw, "outline", core.BIG_HEAD_RIG.pivots), width: 400, height: 800,
    meta: { proportion: "bigHead", realHeight: 1.7, grounded: true, check: { kind: "character", name: id, recognizable: 10, passed: true } } });
};
const assets = {
  a: await character("a", "editor"), b: await character("b", "manager"), c: await character("c", "editor", "#bd6635"),
  room: core.VectorAsset.parse({ id: "room", kind: "background", svg: await svg("office"), width: 1920, height: 1080, meta: { floorY: 710 } }),
};
const duration = 150;
const layouts: { name: string; kind: core.DialogueLayout; members: string[] }[] = [
  { name: "wide-1", kind: "wide", members: ["a"] }, { name: "wide-2", kind: "wide", members: ["a", "b"] },
  { name: "wide-3", kind: "wide", members: ["a", "b", "c"] }, { name: "close", kind: "close", members: ["a"] },
  { name: "split", kind: "split", members: ["a", "b"] }, { name: "card-speaker", kind: "card_speaker", members: ["a"] },
  { name: "full-element", kind: "full_element", members: [] },
];
for (const vertical of [true, false]) {
  const chosen = vertical ? layouts : layouts.filter((s) => ["wide-2", "split", "card-speaker"].includes(s.name));
  const fps = 30;
  const timeline = core.Timeline.parse({ episodeId: `dialogue-layout-${vertical ? "vertical" : "horizontal"}`, lang: "tr", fps,
    width: vertical ? 1080 : 1920, height: vertical ? 1920 : 1080, vertical, durationInFrames: duration * chosen.length,
    palette: ["#20243f", "#513b68", "#238c87", "#df8557", "#f4c76a", "#f4e7ce"], lineStyle: "outline", texture: "none", vectorAssets: assets,
    visuals: chosen.map((entry, i) => ({ shotId: `s${i + 1}-sh1`, kind: "motion_graphic", assetUrl: "", fromFrame: i * duration, durationInFrames: duration,
      vector: core.VectorShot.parse({ dialogueLayout: entry.kind, background: "room", layers: entry.members.map((asset, j) => ({ asset, x: 760 + j * 220, depth: 0.3, anims: [{ type: "talk" }], ...(["wide-2", "close", "split", "card-speaker"].includes(entry.name) && j === 0 ? { say: { text: "Merhaba", start: 0, end: 1 } } : {}) })),
        texts: ["wide-2", "close", "split", "card-speaker"].includes(entry.name) ? [{ text: "Konuşan", style: "label", x: 760, y: 300 }] : [] }) })),
    audio: [], captions: chosen.map((_, i) => ({ text: "Birlikte çözeriz.", startMs: i * 5000, endMs: i * 5000 + 4900 })),
    speech: chosen.flatMap((_, i) => [{ text: "Birlikte", startMs: i * 5000, endMs: i * 5000 + 2400, speaker: "a" }, { text: "çözeriz", startMs: i * 5000 + 2500, endMs: i * 5000 + 4900, speaker: "b" }]),
  });
  const frames = Object.fromEntries(chosen.map((s, i) => [`${vertical ? "portrait" : "landscape"}-${s.name}`, i * duration + 60]));
  console.log(await renderStills({ timeline, publicDir, frames, outDir: output }));
}
