import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LocalizedError, msg } from "@ys/core";
import { wavFile } from "@ys/video/sfx";
import { runMediaTool } from "@ys/video/tools";

/*
 * Replik seslerini tek sahne sesine birleştirir. ffmpeg yalnız çözer (mp3, wav… → 16 bit mono); kırpma, ses düzeyi ve
 * birleştirme koddadır. Servisler aynı ayarla çok farklı düzeyde ses veriyor (deneme: tepede 16 dB fark), bu yüzden
 * her replik aynı konuşma düzeyine getirilir; kazanç sabittir (dinamik sıkıştırma yok, pompalama olmaz).
 */

export const JOIN = {
  rate: 44_100,
  /** İki replik arasındaki duraklama (kırpılan baş ve son sessizliklerin yerine). */
  gapMs: 220,
  /** Konuşulan kısımların hedef RMS düzeyi ve tepe sınırı (dBFS). */
  targetDb: -20,
  peakDb: -1.5,
  maxGainDb: 18,
  /** Bunun altındaki 10 ms'lik dilim sessizliktir. */
  floorDb: -45,
  /** Kırpınca konuşmanın önünde ve arkasında bırakılan pay. */
  leadMs: 60,
  tailMs: 120,
} as const;

const samplesOf = (ms: number) => Math.round((ms / 1000) * JOIN.rate);
export const msOfSamples = (n: number) => Math.round((n / JOIN.rate) * 1000);
const db = (v: number) => (v > 0 ? 20 * Math.log10(v) : -Infinity);

/** 16 bit mono WAV'ın örnekleri ("data" bloğu; öbür bloklar atlanır). */
export function pcmOfWav(bytes: Uint8Array): Int16Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
  for (let at = 12; at + 8 <= bytes.length; ) {
    const size = view.getUint32(at + 4, true);
    if (tag(at) === "data") {
      const n = Math.floor(Math.min(size, bytes.length - at - 8) / 2);
      const out = new Int16Array(n);
      for (let i = 0; i < n; i++) out[i] = view.getInt16(at + 8 + i * 2, true);
      return out;
    }
    at += 8 + size + (size % 2);
  }
  throw new LocalizedError(msg("err.media.probe", { output: "wav" }));
}

/** Ses dosyasını birleştirme biçimine çözer. */
export async function decodePcm(bytes: Uint8Array, ext: string): Promise<Int16Array> {
  const dir = await mkdtemp(join(tmpdir(), "ys-line-"));
  const input = join(dir, `line.${ext}`);
  const output = join(dir, "line.pcm.wav");
  try {
    await writeFile(input, bytes);
    await runMediaTool("ffmpeg", ["-y", "-v", "error", "-i", input, "-ac", "1", "-ar", String(JOIN.rate), "-c:a", "pcm_s16le", "-f", "wav", output]);
    return pcmOfWav(new Uint8Array(await readFile(output)));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Baş ve son sessizliği kırpar, konuşulan düzeyi hedefe getirir. `trimmedMs`: baştan atılan süre (kelime zamanları için). */
export function levelLine(samples: Int16Array): { samples: Int16Array; trimmedMs: number; gainDb: number } {
  const frame = samplesOf(10);
  let first = -1;
  let last = -1;
  let energy = 0;
  let voiced = 0;
  for (let i = 0, at = 0; at < samples.length; i++, at += frame) {
    let sum = 0;
    const end = Math.min(samples.length, at + frame);
    for (let j = at; j < end; j++) sum += (samples[j]! / 32768) ** 2;
    if (db(Math.sqrt(sum / (end - at))) < JOIN.floorDb) continue;
    if (first < 0) first = at;
    last = end;
    energy += sum;
    voiced += end - at;
  }
  // Tamamen sessiz dosya olduğu gibi kalır: ses düzeyi ölçülemez.
  if (first < 0) return { samples, trimmedMs: 0, gainDb: 0 };
  const from = Math.max(0, first - samplesOf(JOIN.leadMs));
  const to = Math.min(samples.length, last + samplesOf(JOIN.tailMs));
  const part = samples.subarray(from, to);
  let peak = 0;
  for (const v of part) peak = Math.max(peak, Math.abs(v) / 32768);
  const wanted = JOIN.targetDb - db(Math.sqrt(energy / voiced));
  const gainDb = Math.max(-JOIN.maxGainDb, Math.min(wanted, JOIN.maxGainDb, JOIN.peakDb - db(peak)));
  const gain = 10 ** (gainDb / 20);
  const out = new Int16Array(part.length);
  for (let i = 0; i < part.length; i++) out[i] = Math.max(-32768, Math.min(32767, Math.round(part[i]! * gain)));
  return { samples: out, trimmedMs: msOfSamples(from), gainDb };
}

/** Replikleri aralarında `gapMs` sessizlikle birleştirir; `offsetsMs[i]` i'inci repliğin başladığı an. */
export function joinLines(lines: readonly Int16Array[], gapMs: number = JOIN.gapMs): { wav: Uint8Array; offsetsMs: number[]; durationMs: number } {
  const gap = samplesOf(gapMs);
  const total = lines.reduce((n, l) => n + l.length, 0) + gap * Math.max(0, lines.length - 1);
  const out = new Int16Array(total);
  const offsetsMs: number[] = [];
  let at = 0;
  for (const line of lines) {
    offsetsMs.push(msOfSamples(at));
    out.set(line, at);
    at += line.length + gap;
  }
  return { wav: wavFile(out, JOIN.rate), offsetsMs, durationMs: msOfSamples(total) };
}
