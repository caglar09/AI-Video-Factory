import sharp from "sharp";

// Zemine 12'den yakın pikseller silinir; 64'ten uzaktaki pembe-mor ayrıntılar korunur.
const CHROMA_KEY_RANGE = { transparent: 12, opaque: 64 } as const;

export async function processGameAssetImage(bytes: Uint8Array, options: { size: number; backgroundColor: string; backgroundMode?: "auto" | "chroma-key" }): Promise<{ png: Uint8Array; usedChromaKey: boolean; issues: string[] }> {
  if (!Number.isInteger(options.size) || options.size < 1 || options.size > 2048 || !/^#[0-9a-f]{6}$/i.test(options.backgroundColor) || (options.backgroundMode !== undefined && options.backgroundMode !== "auto" && options.backgroundMode !== "chroma-key")) throw new Error("Invalid image processing options");
  const background = [1, 3, 5].map((offset) => Number.parseInt(options.backgroundColor.slice(offset, offset + 2), 16));
  const decoded = await sharp(bytes, { limitInputPixels: 16_000_000, animated: false }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const data = decoded.data;
  let minimumAlpha = 255;
  for (let i = 3; i < data.length; i += 4) if (data[i]! < minimumAlpha) minimumAlpha = data[i]!;
  const hasRealAlpha = options.backgroundMode !== "chroma-key" && minimumAlpha < 255;
  if (!hasRealAlpha) {
    for (let i = 0; i < data.length; i += 4) {
      const distance = Math.sqrt(background.reduce((sum, component, channel) => sum + (data[i + channel]! - component) ** 2, 0));
      const alpha = Math.max(0, Math.min(255, Math.round((distance - CHROMA_KEY_RANGE.transparent) * 255 / (CHROMA_KEY_RANGE.opaque - CHROMA_KEY_RANGE.transparent))));
      data[i + 3] = alpha;
      if (alpha > 0 && alpha < 255) {
        for (let channel = 0; channel < 3; channel++) data[i + channel] = Math.max(0, Math.min(255, Math.round((data[i + channel]! * 255 - background[channel]! * (255 - alpha)) / alpha)));
      }
    }
  }
  const png = await sharp(data, { raw: { width: decoded.info.width, height: decoded.info.height, channels: 4 } }).resize(options.size, options.size, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
  const pixels = await sharp(png).ensureAlpha().raw().toBuffer();
  let visible = 0, transparent = 0, border = 0, borderOpaque = 0, halo = 0, edges = 0;
  for (let y = 0; y < options.size; y++) for (let x = 0; x < options.size; x++) {
    const i = (y * options.size + x) * 4;
    const alpha = pixels[i + 3]!;
    if (alpha > 16) visible++;
    if (alpha < 16) transparent++;
    if (x === 0 || y === 0 || x === options.size - 1 || y === options.size - 1) { border++; if (alpha > 32) borderOpaque++; }
    if (alpha > 16 && alpha < 240) {
      edges++;
      // Bu kaba eşik decontamination sonrası görünür saçakları bulur; karmaşık kenarları kullanıcı inceler.
      if (Math.sqrt(background.reduce((sum, component, channel) => sum + (pixels[i + channel]! - component) ** 2, 0)) < 45) halo++;
    }
  }
  const issues: string[] = [];
  if (visible < options.size * options.size * 0.01) issues.push("low-alpha");
  if (!transparent || borderOpaque > border * 0.2) issues.push("background");
  if (edges && halo / edges > 0.1) issues.push("halo");
  return { png, usedChromaKey: !hasRealAlpha, issues };
}
