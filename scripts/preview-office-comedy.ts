import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import * as core from "../packages/core/src/index.ts";
import { renderStills } from "../packages/video/src/render.ts";

// Çevrimdışı çizimler ve gerçek sahne kodu; servis ya da bölüm verisi kullanılmaz.
const output = resolve(process.argv[2]!);
const normal = process.argv.includes("--normal");
const portrait = process.argv.includes("--portrait");
const publicDir = process.env.AVF_OFFICE_PUBLIC!;
if (!output || !publicDir) throw new Error("Output and AVF_OFFICE_PUBLIC are required");
await mkdir(output, { recursive: true });
await mkdir(publicDir, { recursive: true });
const root = resolve("packages/video/test/fixtures/office-comedy");
const read = async (name: string) => core.sanitizeSvg(await readFile(join(root, name + ".svg"), "utf8"));
const normalSource = await readFile("packages/video/scripts/preview-vector.ts", "utf8");
const normalSvg = /const character = `([\s\S]*?)`;/u.exec(normalSource)?.[1];
if (!normalSvg) throw new Error("Normal character fixture not found");
const character = async (id: string, name: string) => {
  const svg = normal ? core.sanitizeSvg(normalSvg) : await read(id);
  const pivots = normal ? core.RIG.pivots : core.BIG_HEAD_RIG.pivots;
  return core.VectorAsset.parse({ id, kind: "character", svg: core.weldLimbs(svg, "outline", pivots), width: 400, height: 800,
    meta: { ...(normal ? {} : { proportion: "bigHead" }), realHeight: 1.7, grounded: true, check: { kind: "character", name, recognizable: 10, passed: true } } });
};
const prop = (id: string, svg: string, w: number, h: number, meta: object) => core.VectorAsset.parse({ id, kind: "prop", svg: core.sanitizeSvg(svg), width: w, height: h, meta });
const assets = {
  editor: await character("editor", "Deniz"), manager: await character("manager", "Selin"),
  room: core.VectorAsset.parse({ id: "room", kind: "background", svg: await read("office"), width: 1920, height: 1080, meta: { floorY: 710 } }),
  desk: prop("desk", '<svg viewBox="0 0 800 360"><path d="M20 32H780V94H20Z" fill="#b97658" stroke="#20243f" stroke-width="10"/><path d="M75 94H725V350H75Z" fill="#875168" stroke="#20243f" stroke-width="10"/><path d="M95 130H705" stroke="#c88a70" stroke-width="6"/></svg>', 800, 360, { realHeight: .75, grounded: true, surface: .93 }),
  chair: prop("chair", '<svg viewBox="0 0 240 400"><rect x="28" y="20" width="184" height="230" rx="38" fill="#ad6970" stroke="#20243f" stroke-width="10"/><rect x="10" y="220" width="220" height="55" rx="15" fill="#835269" stroke="#20243f" stroke-width="10"/><path d="M75 275V390M165 275V390" stroke="#20243f" stroke-width="16"/></svg>', 240, 400, { realHeight: .95, grounded: true, surface: .49 }),
  keyboard: prop("keyboard", '<svg viewBox="0 0 300 90"><rect x="5" y="5" width="290" height="80" rx="12" fill="#3b4864" stroke="#20243f" stroke-width="8"/><path d="M34 28H266M34 46H266M34 64H266" stroke="#97a6ad" stroke-width="7" stroke-dasharray="12 6"/></svg>', 300, 90, { realHeight: .1, grounded: false }),
  mug: prop("mug", '<svg viewBox="0 0 150 180"><path d="M112 45 Q153 42 145 92 Q142 116 111 114" fill="none" stroke="#20243f" stroke-width="10"/><path d="M18 20H115L108 158Q66 174 25 158Z" fill="#f3d692" stroke="#20243f" stroke-width="9"/><path d="M34 55H98" stroke="#d47b5f" stroke-width="7"/></svg>', 150, 180, { realHeight: .2, grounded: false }),
  phone: prop("phone", '<svg viewBox="0 0 90 170"><rect x="6" y="6" width="78" height="158" rx="16" fill="#3b4864" stroke="#20243f" stroke-width="9"/><rect x="16" y="22" width="58" height="118" rx="6" fill="#57b894"/><circle cx="45" cy="152" r="6" fill="#f4e7ce"/></svg>', 90, 170, { realHeight: .17, grounded: false }),
  board: prop("board", '<svg viewBox="0 0 400 280"><rect x="5" y="5" width="390" height="270" rx="10" fill="#e7e1cf" stroke="#20243f" stroke-width="10"/><path d="M55 195L120 150L195 170L260 95L335 115" fill="none" stroke="#268b83" stroke-width="13"/></svg>', 400, 280, { realHeight: 1, grounded: false, writable: true }),
};
const action = (type: string) => ({ type, start: 0, end: 1 });
const shots = [
  { name: "standing", layers: [{ asset: "editor", x: 960, depth: .3 }] },
  { name: "talking", layers: [{ asset: "manager", x: 960, depth: .3, anims: [action("talk")] }] },
  { name: "explaining", layers: [{ asset: "editor", x: 960, depth: .3, anims: [action("explain")] }] },
  { name: "thinking", layers: [{ asset: "editor", x: 960, depth: .3, anims: [action("think")] }] },
  { name: "typing", layers: [{ asset: "desk", x: 960, depth: .22 }, { asset: "editor", x: 960, depth: .3, anims: [action("typing")] }, { asset: "keyboard", x: 960, on: 0 }] },
  { name: "sitting", layers: [{ asset: "chair", x: 960, depth: .3 }, { asset: "manager", x: 960, on: 0, anims: [action("sit")] }] },
  { name: "pointing", layers: [{ asset: "editor", x: 700, depth: .3, anims: [{ ...action("point"), target: 1 }] }, { asset: "board", x: 1180, y: 680, height: 460 }] },
  { name: "surprised", layers: [{ asset: "manager", x: 960, depth: .3, expression: "surprised", anims: [action("surprised")] }] },
  { name: "holding", layers: [{ asset: "editor", x: 960, depth: .3 }, { asset: "mug", x: 1000, heldBy: 0 }] },
  { name: "phone", layers: [{ asset: "manager", x: 960, depth: .3, anims: [action("talk")] }, { asset: "phone", x: 1000, heldBy: 0 }] },
  { name: "walking", layers: [{ asset: "editor", x: 800, depth: .3, anims: [{ ...action("walk"), toX: 1100 }] }], camera: { zoomFrom: 1.6, zoomTo: 1.6 } },
  { name: "closeup", layers: [{ asset: "manager", x: 960, depth: .3, anims: [action("talk")] }], camera: { zoomFrom: 2, zoomTo: 2 } },
  { name: "two-person", layers: [{ asset: "editor", x: 790, depth: .3, anims: [action("talk")] }, { asset: "manager", x: 1130, depth: .3 }] },
];
const preview = process.argv.includes("--preview");
// Stil penceresi resmi: yazısız, altyazısız, iki kişiye yaklaşmış tek kare.
const chosen = preview ? [{ name: "office-comedy", layers: shots.at(-1)!.layers, camera: { zoomFrom: 1.55, zoomTo: 1.55 } }] : portrait ? [shots.at(-1)!] : shots;
const duration = 150;
const timeline = core.Timeline.parse({ episodeId: normal ? "normal-comparison" : "office-comedy-fixture", lang: "tr", fps: 30,
  width: portrait ? 1080 : 1920, height: portrait ? 1920 : 1080, durationInFrames: chosen.length * duration,
  palette: ["#20243f", "#513b68", "#238c87", "#df8557", "#f4c76a", "#f4e7ce"], lineStyle: "outline", texture: "none", vectorAssets: assets,
  visuals: chosen.map((shot, i) => ({ shotId: shot.name === "thinking" ? "think-1" : `office-${i}`, kind: "motion_graphic", assetUrl: "", fromFrame: i * duration, durationInFrames: duration,
    vector: core.VectorShot.parse({ background: "room", layers: shot.layers, camera: shot.camera ?? { zoomFrom: 1, zoomTo: 1 }, texts: [{ text: ["talking", "sitting", "surprised", "closeup"].includes(shot.name) ? "Selin" : "Deniz", x: 960, y: 220, style: "label" }].slice(0, preview ? 0 : 1) }) })),
  audio: [], captions: preview ? [] : chosen.flatMap((_, i) => [{ text: "Birlikte çözeriz.", startMs: i * 5000, endMs: i * 5000 + 4500 }]),
  speech: chosen.flatMap((_, i) => [{ text: "Merhaba", startMs: i * 5000, endMs: i * 5000 + 4500 }]),
});
await writeFile(join(output, normal ? "normal-timeline.json" : portrait ? "portrait-timeline.json" : "office-timeline.json"), JSON.stringify(timeline, null, 2));
const frames = Object.fromEntries(chosen.map((s, i) => [portrait && !preview ? "portrait-two-person" : s.name, i * duration + 75]));
console.log(await renderStills({ timeline, publicDir, frames, outDir: output, onWait: (pid) => console.log(`Waiting for render ${pid}`) }));
