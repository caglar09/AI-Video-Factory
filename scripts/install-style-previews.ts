import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, extname, resolve } from "node:path";
import { STYLE_PACK_IDS } from "../packages/core/src/styles.ts";

/**
 * Stil penceresinin resimlerini kurar: `pnpm styles:previews <klasör>`.
 * Klasördeki her resmin adı ya paket kimliğidir (`noir.png`) ya da sıra numarasıyla başlar (`3. ….jpeg`, aşağıdaki
 * listeye göre). Resimler 640×360 JPEG'e çevrilir, üstverisiz yazılır; asılları depoya girmez. Klasörde olmayan
 * paketin eski resmi kalır, yani tek bir yeni resim de kurulabilir.
 */
const NUMBERED = [
  "flat-explainer", "comic-pop", "noir", "blueprint", "storybook", "kids-cartoon", "chalkboard", "monoline", "nature-doc", "pictogram",
  "anime-cel", "graphite-sketch", "technical-cutaway", "whiteboard", "manga-screentone", "scratchboard", "warm-documentary", "vintage-engraving", "ottoman-miniature", "manuscript",
  "sepia-archive", "gothic", "stained-glass", "byzantine-mosaic", "egyptian-papyrus", "greek-vase", "cave-painting", "botanical-plate", "anatolian-kilim", "cyanotype",
  "terracotta-relief", "paper-cutout", "soft-3d", "clay", "vinyl-toy", "low-poly", "isometric", "frosted-glass", "felt-applique", "embroidery",
  "paper-quilling", "origami", "wood-inlay", "mid-century", "ukiyo-e", "art-deco", "constructivist", "risograph", "linocut", "bauhaus",
  "swiss-poster", "silkscreen-travel", "art-nouveau", "synthwave", "space-sci-fi", "pixel", "cyberpunk", "watercolor", "crayon", "ink-wash",
  "gouache", "oil-impasto", "charcoal", "sand-art", "photoreal-cinematic",
  "chibi", "sticker", "semi-real-portrait", "animated-film-3d", "game-hero-3d", "fantasy-hero", "caricature", "webtoon", "ligne-claire", "rubber-hose", "karagoz-shadow",
];
const SIZE = { width: 640, height: 360 };
/** Tarama ve doku ağırlıklı resimler de bu boyu aşmasın diye kalite sırayla düşürülür. */
const MAX_BYTES = 80 * 1024;
const QUALITIES = [86, 80, 74, 68, 62, 56, 50, 44];

// sharp pipeline paketinin bağımlılığıdır; kök paket yeni bir bağımlılık almasın diye oradan çözülür.
const sharp = createRequire(resolve("packages/pipeline/package.json"))("sharp") as typeof import("../packages/pipeline/node_modules/sharp/lib/index.js");

const idOf = (file: string): string => {
  const number = /^(\d+)\./.exec(file)?.[1];
  const id = number ? NUMBERED[Number(number) - 1] : basename(file, extname(file));
  if (!id || !STYLE_PACK_IDS.includes(id)) throw new Error("Unknown style picture: " + file);
  return id;
};

const source = process.argv[2];
if (!source) throw new Error("Usage: pnpm styles:previews <folder with the pictures>");
const target = resolve("apps/studio/public/style-previews");
const files = (await readdir(resolve(source))).filter((file) => /\.(jpe?g|png|webp)$/i.test(file)).sort();
const seen = new Map<string, string>();
for (const file of files) {
  const id = idOf(file);
  if (seen.has(id)) throw new Error(`Two pictures for ${id}: ${seen.get(id)}, ${file}`);
  seen.set(id, file);
}
await mkdir(target, { recursive: true });
for (const [id, file] of seen) {
  // sharp üstveriyi (EXIF, XMP, C2PA) istenmedikçe yazmaz.
  const image = sharp(resolve(source, file)).rotate().resize({ ...SIZE, fit: "cover" }).flatten({ background: "#000000" });
  let bytes: Buffer | undefined;
  for (const quality of QUALITIES) {
    bytes = await image.clone().jpeg({ quality, mozjpeg: true }).toBuffer();
    if (bytes.length <= MAX_BYTES) break;
  }
  await writeFile(resolve(target, id + ".jpg"), bytes!);
}

const manifest: Record<string, string> = {};
const missing: string[] = [];
let total = 0;
for (const id of STYLE_PACK_IDS) {
  const bytes = await readFile(resolve(target, id + ".jpg")).catch(() => undefined);
  if (!bytes) { missing.push(id); continue; }
  total += bytes.length;
  manifest[id] = createHash("sha256").update(bytes).digest("hex").slice(0, 12);
}
await writeFile(resolve("apps/studio/src/lib/style-previews.ts"), "/** Stil resimleri (public/style-previews/<kimlik>.jpg) ve önbellek sürümleri. `pnpm styles:previews` yazar. */\nexport const STYLE_PREVIEWS: Record<string, string> = " + JSON.stringify(manifest, null, 2) + ";\n");
console.log(`Installed ${seen.size} pictures; ${Object.keys(manifest).length}/${STYLE_PACK_IDS.length} styles have one (${Math.round(total / 1024)} KB).`);
if (missing.length) throw new Error("Styles without a picture: " + missing.join(", "));
